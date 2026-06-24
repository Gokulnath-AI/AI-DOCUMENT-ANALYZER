"""
DocMind AI — Python Backend
FastAPI + Google Gemini 2.5 Flash + Supabase
"""

from fastapi import FastAPI, HTTPException, UploadFile, File
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
from typing import Optional
import traceback, logging, io, csv, os, uuid

from dotenv import load_dotenv
import google.generativeai as genai
from supabase import create_client, Client

load_dotenv()
logging.basicConfig(level=logging.INFO, format="%(levelname)s: %(message)s")

GEMINI_API_KEY  = os.getenv("GEMINI_API_KEY", "")
SUPABASE_URL    = os.getenv("SUPABASE_URL", "")
SUPABASE_ANON_KEY = os.getenv("SUPABASE_ANON_KEY", "")

if not GEMINI_API_KEY:
    logging.warning("GEMINI_API_KEY not set in .env")

genai.configure(api_key=GEMINI_API_KEY)
supabase: Client = create_client(SUPABASE_URL, SUPABASE_ANON_KEY)

app = FastAPI(title="DocMind AI Backend", version="3.0.0")
app.add_middleware(
    CORSMiddleware, allow_origins=["*"], allow_credentials=True,
    allow_methods=["*"], allow_headers=["*"],
)


# ── System prompt ──────────────────────────────────────────
def build_system_prompt(mode: str) -> str:
    mode_guide = {
        "balanced": "Provide thorough, well-structured analysis. Balance depth with clarity.",
        "precise":  "Prioritise factual accuracy and specific data points. Be direct and concise.",
        "creative": "Provide rich narrative analysis with insights and engaging language.",
    }
    instruction = mode_guide.get(mode, mode_guide["balanced"])
    return f"""You are DocMind AI — an expert AI Document Analyzer embedded in a premium document intelligence platform.

## Core Capabilities
- Analyse PDFs, reports, contracts, research papers, financial documents
- Extract key insights, themes, entities, and data points
- Summarise complex documents into clear executive summaries
- Identify risks, opportunities, action items, and critical clauses
- Answer precise questions about uploaded documents

## Output Format (renders as HTML — use ONLY these tags)
For document analysis always structure as:
<strong>📋 Executive Summary</strong><br>[2-3 sentence overview]<br><br>
<strong>🔍 Key Findings</strong><br><ul><li>Finding 1</li><li>Finding 2</li></ul>
<strong>📊 Detailed Analysis</strong><br>[In-depth breakdown]<br><br>
<strong>⚠️ Notable Points / Risks</strong><br><ul><li>Point 1</li></ul>
<strong>✅ Recommendations</strong><br><ol><li>Action 1</li></ol>

Rules:
- Use <strong> for bold, <em> for italics, <br> for line breaks
- Use <ul><li> for bullets, <ol><li> for numbered lists
- NO markdown (**, *, #, backticks) — only HTML tags
- NO wrapping <div> or <html> tags
- For short/conversational questions answer directly but professionally

## Current Mode: {mode.upper()}
{instruction}

Always cite specific details from the provided document."""


# ── Schemas ────────────────────────────────────────────────
class ChatRequest(BaseModel):
    message: str
    temperature: float = 0.7
    max_tokens: int = 512
    mode: str = "balanced"
    conversation_id: Optional[str] = None
    document_context: Optional[str] = None
    user_id: Optional[str] = None

class ChatResponse(BaseModel):
    response: str
    conversation_id: str

class RenameRequest(BaseModel):
    title: str

class UploadResponse(BaseModel):
    document_id: str
    filename: str
    extracted_text: str
    preview: str

class ConfigResponse(BaseModel):
    temperature: dict
    max_tokens: dict
    modes: list
    current_model: str


# ── Routes ─────────────────────────────────────────────────
@app.get("/")
def root():
    return {"status": "DocMind AI backend running", "version": "3.0.0",
            "gemini_configured": bool(GEMINI_API_KEY)}


@app.get("/api/conversations")
async def list_conversations(user_id: Optional[str] = None):
    try:
        q = supabase.table("conversations").select("id, title, mode, created_at, updated_at")
        if user_id:
            q = q.eq("user_id", user_id)
        result = q.order("updated_at", desc=True).limit(50).execute()
        return result.data
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


@app.get("/api/conversations/{conversation_id}/messages")
async def get_messages(conversation_id: str):
    try:
        result = (supabase.table("messages")
                  .select("role, content, created_at")
                  .eq("conversation_id", conversation_id)
                  .order("created_at").execute())
        return result.data
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


@app.patch("/api/conversations/{conversation_id}/rename")
async def rename_conversation(conversation_id: str, body: RenameRequest):
    try:
        supabase.table("conversations").update({"title": body.title[:80]}).eq("id", conversation_id).execute()
        return {"success": True}
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


@app.delete("/api/conversations/{conversation_id}")
async def delete_conversation(conversation_id: str):
    try:
        supabase.table("messages").delete().eq("conversation_id", conversation_id).execute()
        supabase.table("conversations").delete().eq("id", conversation_id).execute()
        return {"success": True}
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


@app.get("/api/documents")
async def list_documents(user_id: Optional[str] = None):
    try:
        q = supabase.table("documents").select("id, filename, size_bytes, created_at")
        if user_id:
            q = q.eq("user_id", user_id)
        result = q.order("created_at", desc=True).limit(50).execute()
        return result.data
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


@app.get("/api/documents/{document_id}")
async def get_document(document_id: str):
    try:
        result = supabase.table("documents").select("*").eq("id", document_id).single().execute()
        return result.data
    except Exception as e:
        raise HTTPException(status_code=404, detail="Document not found")


@app.get("/api/config", response_model=ConfigResponse)
def get_config():
    return ConfigResponse(
        temperature={"min": 0.0, "max": 1.0, "step": 0.1, "default": 0.7},
        max_tokens={"min": 64, "max": 2048, "step": 64, "default": 512},
        modes=["balanced", "precise", "creative"],
        current_model="gemini-2.5-flash",
    )


# ── File Upload ─────────────────────────────────────────────
def _extract_text(filename: str, content: bytes) -> str:
    ext = filename.rsplit(".", 1)[-1].lower() if "." in filename else ""
    if ext == "pdf":
        try:
            import pdfplumber
            with pdfplumber.open(io.BytesIO(content)) as pdf:
                return "\n".join(p.extract_text() or "" for p in pdf.pages).strip()
        except ImportError:
            try:
                import PyPDF2
                reader = PyPDF2.PdfReader(io.BytesIO(content))
                return "\n".join(p.extract_text() or "" for p in reader.pages).strip()
            except ImportError:
                raise HTTPException(422, "Install pdfplumber: pip install pdfplumber")
    if ext == "csv":
        text = content.decode("utf-8", errors="replace")
        return "\n".join(", ".join(row) for row in csv.reader(io.StringIO(text)))
    if ext in ("txt", "md", "json", "xml", "html", "log"):
        return content.decode("utf-8", errors="replace")
    try:
        return content.decode("utf-8", errors="replace")
    except Exception:
        raise HTTPException(422, f"Unsupported file type: .{ext}")


@app.post("/api/upload", response_model=UploadResponse)
async def upload_document(file: UploadFile = File(...), user_id: Optional[str] = None):
    content = await file.read()
    if len(content) > 25 * 1024 * 1024:
        raise HTTPException(413, "File exceeds 25 MB limit.")
    filename = file.filename or "upload"
    extracted = _extract_text(filename, content)
    if not extracted.strip():
        raise HTTPException(422, "Could not extract text from file.")
    try:
        result = supabase.table("documents").insert({
            "filename": filename,
            "content": extracted,
            "size_bytes": len(content),
            **({"user_id": user_id} if user_id else {}),
        }).execute()
        doc_id = result.data[0]["id"]
    except Exception as e:
        logging.warning(f"Supabase doc save failed: {e}")
        doc_id = str(uuid.uuid4())
    return UploadResponse(
        document_id=doc_id, filename=filename,
        extracted_text=extracted, preview=extracted[:200].replace("\n", " ")
    )


# ── Chat ────────────────────────────────────────────────────
@app.post("/api/chat", response_model=ChatResponse)
async def chat(req: ChatRequest):
    if not GEMINI_API_KEY:
        raise HTTPException(503, "Gemini API key not configured.")

    message = req.message
    if req.document_context:
        message = f"[Attached document content]\n{req.document_context[:6000]}\n\n[User question]\n{req.message}"

    # Get or create conversation
    try:
        conv_id = req.conversation_id
        if not conv_id:
            result = supabase.table("conversations").insert({
                "title": req.message[:60],
                "mode": req.mode,
                **({"user_id": req.user_id} if req.user_id else {}),
            }).execute()
            conv_id = result.data[0]["id"]
    except Exception as e:
        logging.error(traceback.format_exc())
        raise HTTPException(500, f"Supabase (conversation): {e}")

    # Load history
    try:
        history = (supabase.table("messages")
                   .select("role, content")
                   .eq("conversation_id", conv_id)
                   .order("created_at").execute()).data or []
    except Exception as e:
        raise HTTPException(500, f"Supabase (history): {e}")

    # Save user message
    try:
        supabase.table("messages").insert({
            "conversation_id": conv_id, "role": "user", "content": req.message
        }).execute()
    except Exception as e:
        raise HTTPException(500, f"Supabase (save msg): {e}")

    # Call Gemini
    try:
        gemini_history = [
            {"role": "user" if m["role"] == "user" else "model", "parts": [m["content"]]}
            for m in history
        ]
        model = genai.GenerativeModel(
            model_name="gemini-2.5-flash",
            system_instruction=build_system_prompt(req.mode),
            generation_config={
                "temperature": max(0.0, min(1.0, req.temperature)),
                "max_output_tokens": max(64, min(2048, req.max_tokens)),
            },
        )
        session = model.start_chat(history=gemini_history)
        ai_text = session.send_message(message).text
    except Exception as e:
        err = str(e)
        logging.error(traceback.format_exc())
        if "RESOURCE_EXHAUSTED" in err or "quota" in err.lower():
            raise HTTPException(429, "Quota exceeded. Wait 1 minute and retry.")
        if "API_KEY_INVALID" in err or "invalid" in err.lower():
            raise HTTPException(401, "Invalid Gemini API key.")
        if "404" in err or "not found" in err.lower():
            raise HTTPException(404, "Gemini model not found.")
        raise HTTPException(500, f"Gemini error: {err[:300]}")

    # Save assistant reply
    try:
        supabase.table("messages").insert({
            "conversation_id": conv_id, "role": "assistant", "content": ai_text
        }).execute()
    except Exception as e:
        logging.warning(f"Could not save reply: {e}")

    return ChatResponse(response=ai_text, conversation_id=conv_id)
