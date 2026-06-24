/**
 * DocMind AI — App Controller v3
 */

document.addEventListener("DOMContentLoaded", async () => {

    // ── Auth check ──────────────────────────────────────────
    const currentUser = await requireAuth('login.html');
    if (!currentUser) return;

    // ── Config ──────────────────────────────────────────────
    const BACKEND = 'http://localhost:8000';
    const CONFIG  = { totalFrames: 211, frameDelay: 1000/24, framePrefix: 'ezgif-frame-', frameExtension: '.jpg' };

    const state = {
        frames: [], currentFrame: 0, isPlaying: false,
        theme: 'light', activeChat: false,
        conversationId: null, conversationTitle: 'New Chat',
        settings: { temperature: 0.7, maxTokens: 512, mode: 'balanced' },
        attachment: null,
        userId: currentUser.id,
    };

    // ── DOM ─────────────────────────────────────────────────
    const $ = id => document.getElementById(id);
    const preloader       = $("preloader");
    const preloaderFill   = $("preloader-fill");
    const preloaderText   = $("preloader-text");
    const canvas          = $("bg-canvas");
    const ctx             = canvas.getContext("2d");
    const workspace       = $("workspace");
    const chatMessages    = $("chat-messages");
    const chatInput       = $("chat-input");
    const sendBtn         = $("send-btn");
    const settingsBtn     = $("settings-btn");
    const settingsDrawer  = $("settings-drawer");
    const closeDrawerBtn  = $("close-drawer");
    const tempSlider      = $("temp-slider");
    const tempVal         = $("temp-val");
    const lengthSlider    = $("length-slider");
    const lengthVal       = $("length-val");
    const modeChips       = document.querySelectorAll(".mode-chip");
    const attachBtn       = $("attach-btn");
    const fileInput       = $("file-input");
    const attachPreview   = $("attachment-preview");
    const attachName      = $("attachment-name");
    const attachRemove    = $("attachment-remove");
    const historyPanel    = $("history-panel");
    const docsPanel       = $("docs-panel");
    const backdrop        = $("history-backdrop");
    const historyCloseBtn = $("history-close-btn");
    const docsCloseBtn    = $("docs-close-btn");
    const historyList     = $("history-list");
    const docsList        = $("docs-list");
    const newChatBtn      = $("new-chat-btn");
    const navHistory      = $("nav-history");
    const navDocs         = $("nav-docs");
    const headerHistBtn   = $("header-history-btn");
    const headerDocsBtn   = $("header-docs-btn");
    const themeToggleBtn  = $("theme-toggle");
    const themeIcon       = $("theme-icon");
    const signoutBtn      = $("signout-btn");
    const userChip        = $("user-chip");
    const userEmailShort  = $("user-email-short");
    const chatTitleWrapper = $("chat-title-wrapper");
    const chatTitleDisplay = $("chat-title-display");
    const chatTitleEditBtn = $("chat-title-edit-btn");
    const appLogoText     = $("app-logo-text");

    if (window.lucide) window.lucide.createIcons();

    // ── User info ────────────────────────────────────────────
    userEmailShort.textContent = currentUser.email.split('@')[0];

    // ── Background animation ─────────────────────────────────
    function padZero(n, s) { let r = n+""; while(r.length<s) r="0"+r; return r; }

    function preloadFrames() {
        return new Promise(resolve => {
            let done = 0;
            for (let i = 1; i <= CONFIG.totalFrames; i++) {
                const img = new Image();
                img.src = 'ezgif-652eebf2b56dce0f-jpg/' + CONFIG.framePrefix + padZero(i,3) + CONFIG.frameExtension;
                img.onload = img.onerror = () => {
                    done++;
                    const pct = Math.round(done/CONFIG.totalFrames*100);
                    preloaderFill.style.width = pct + '%';
                    preloaderText.textContent = `Loading animations… ${pct}%`;
                    if (done === CONFIG.totalFrames) resolve();
                };
                state.frames.push(img);
            }
        });
    }

    function resizeCanvas() { canvas.width = window.innerWidth; canvas.height = window.innerHeight; renderFrame(); }

    function renderFrame() {
        const img = state.frames[state.currentFrame];
        if (!img?.complete) return;
        ctx.clearRect(0,0,canvas.width,canvas.height);
        const cr=canvas.width/canvas.height, ir=img.width/img.height;
        let dw,dh,ox,oy;
        if(cr>ir){dw=canvas.width;dh=dw/ir;ox=0;oy=(canvas.height-dh)/2;}
        else{dh=canvas.height;dw=dh*ir;oy=0;ox=(canvas.width-dw)/2;}
        ctx.drawImage(img,ox,oy,dw,dh);
    }

    let lastT=0;
    function animLoop(t) {
        if(!state.isPlaying) return;
        if(!lastT) lastT=t;
        if(t-lastT >= CONFIG.frameDelay) {
            state.currentFrame=(state.currentFrame+1)%CONFIG.totalFrames;
            renderFrame();
            lastT=t-(t-lastT)%CONFIG.frameDelay;
        }
        requestAnimationFrame(animLoop);
    }

    preloadFrames().then(() => {
        setTimeout(() => {
            preloader.style.opacity="0";
            setTimeout(() => {
                preloader.style.display="none";
                state.isPlaying=true; resizeCanvas();
                window.addEventListener("resize", resizeCanvas);
                requestAnimationFrame(animLoop);
            }, 600);
        }, 300);
    });

    // ── Theme ────────────────────────────────────────────────
    themeToggleBtn.addEventListener("click", () => {
        document.body.classList.toggle("dark-mode");
        document.body.classList.toggle("light-mode");
        const dark = document.body.classList.contains("dark-mode");
        state.theme = dark ? 'dark' : 'light';
        themeIcon.setAttribute("data-lucide", dark ? "moon" : "sun");
        if (window.lucide) window.lucide.createIcons();
    });

    // ── Sign out ─────────────────────────────────────────────
    signoutBtn.addEventListener("click", async () => {
        await signOut();
        window.location.href = 'landing.html';
    });

    // ── Chat title rename ────────────────────────────────────
    function showChatTitle(title) {
        state.conversationTitle = title;
        chatTitleDisplay.textContent = title;
        chatTitleWrapper.style.display = 'flex';
        appLogoText.style.display = 'none';
    }

    function hideChatTitle() {
        chatTitleWrapper.style.display = 'none';
        appLogoText.style.display = '';
    }

    chatTitleEditBtn.addEventListener("click", () => startRenameInline());

    chatTitleDisplay.addEventListener("dblclick", () => startRenameInline());

    function startRenameInline() {
        const input = document.createElement("input");
        input.type = "text";
        input.value = state.conversationTitle;
        input.className = "chat-title-input";
        chatTitleWrapper.replaceChild(input, chatTitleDisplay);
        input.focus(); input.select();

        async function commit() {
            const newTitle = input.value.trim() || state.conversationTitle;
            chatTitleWrapper.replaceChild(chatTitleDisplay, input);
            chatTitleDisplay.textContent = newTitle;
            state.conversationTitle = newTitle;
            if (state.conversationId) {
                try {
                    await fetch(`${BACKEND}/api/conversations/${state.conversationId}/rename`, {
                        method: 'PATCH',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ title: newTitle }),
                    });
                } catch (_) {}
            }
        }

        input.addEventListener("keydown", e => { if(e.key==="Enter") { e.preventDefault(); commit(); } if(e.key==="Escape") { chatTitleWrapper.replaceChild(chatTitleDisplay, input); } });
        input.addEventListener("blur", commit);
    }

    // ── History panel ─────────────────────────────────────────
    let activePanelOpen = null;

    function openPanel(panel) {
        if (activePanelOpen && activePanelOpen !== panel) {
            activePanelOpen.style.transform = activePanelOpen === historyPanel ? 'translateX(-100%)' : 'translateX(100%)';
        }
        panel.style.transform = 'translateX(0)';
        backdrop.classList.add("open");
        activePanelOpen = panel;
    }

    function closeAllPanels() {
        historyPanel.style.transform = 'translateX(-100%)';
        docsPanel.style.transform = 'translateX(100%)';
        backdrop.classList.remove("open");
        activePanelOpen = null;
    }

    navHistory.addEventListener("click", () => { openPanel(historyPanel); loadHistory(); });
    headerHistBtn.addEventListener("click", () => { openPanel(historyPanel); loadHistory(); });
    navDocs.addEventListener("click", () => { openPanel(docsPanel); loadDocs(); });
    headerDocsBtn.addEventListener("click", () => { openPanel(docsPanel); loadDocs(); });
    historyCloseBtn.addEventListener("click", closeAllPanels);
    docsCloseBtn.addEventListener("click", closeAllPanels);
    backdrop.addEventListener("click", closeAllPanels);
    newChatBtn.addEventListener("click", () => { closeAllPanels(); startNewChat(); });

    async function loadHistory() {
        historyList.innerHTML = '<div class="history-loading"><div class="typing-dots"><span></span><span></span><span></span></div></div>';
        try {
            const res = await fetch(`${BACKEND}/api/conversations?user_id=${state.userId}`);
            if (!res.ok) throw new Error();
            const convs = await res.json();
            renderHistory(convs);
        } catch {
            historyList.innerHTML = '<div class="history-empty">Could not load history.<br><small>Ensure backend is running.</small></div>';
        }
    }

    function renderHistory(convs) {
        if (!convs.length) { historyList.innerHTML = '<div class="history-empty">No conversations yet.<br>Start a new chat!</div>'; return; }
        historyList.innerHTML = '';
        convs.forEach(conv => {
            const item = document.createElement("div");
            item.className = "history-item" + (conv.id === state.conversationId ? " active" : "");

            const titleEl = document.createElement("div");
            titleEl.className = "history-item-title";
            titleEl.textContent = conv.title || "Untitled";

            const meta = document.createElement("div");
            meta.className = "history-item-meta";
            meta.textContent = relativeTime(new Date(conv.updated_at || conv.created_at)) + (conv.mode ? ` · ${conv.mode}` : '');

            // Rename button
            const renameBtn = document.createElement("button");
            renameBtn.className = "history-delete-btn";
            renameBtn.title = "Rename";
            renameBtn.innerHTML = '<i data-lucide="pencil"></i>';
            renameBtn.addEventListener("click", async e => {
                e.stopPropagation();
                const newName = prompt("Rename conversation:", conv.title || "Untitled");
                if (!newName?.trim()) return;
                try {
                    await fetch(`${BACKEND}/api/conversations/${conv.id}/rename`, {
                        method: 'PATCH', headers: {'Content-Type':'application/json'},
                        body: JSON.stringify({ title: newName.trim() }),
                    });
                    titleEl.textContent = newName.trim();
                    if (conv.id === state.conversationId) { state.conversationTitle = newName.trim(); chatTitleDisplay.textContent = newName.trim(); }
                } catch { alert("Rename failed."); }
            });

            const delBtn = document.createElement("button");
            delBtn.className = "history-delete-btn";
            delBtn.title = "Delete";
            delBtn.innerHTML = '<i data-lucide="trash-2"></i>';
            delBtn.addEventListener("click", async e => {
                e.stopPropagation();
                if (!confirm("Delete this conversation?")) return;
                await fetch(`${BACKEND}/api/conversations/${conv.id}`, { method: 'DELETE' });
                if (conv.id === state.conversationId) startNewChat();
                item.remove();
                if (!historyList.children.length) historyList.innerHTML = '<div class="history-empty">No conversations yet.</div>';
            });

            const actions = document.createElement("div");
            actions.className = "history-item-actions";
            actions.appendChild(renameBtn);
            actions.appendChild(delBtn);

            item.appendChild(titleEl);
            item.appendChild(meta);
            item.appendChild(actions);
            item.addEventListener("click", () => { closeAllPanels(); loadConversation(conv.id, conv.title || "Untitled"); });
            historyList.appendChild(item);
        });
        if (window.lucide) window.lucide.createIcons();
    }

    async function loadConversation(convId, title) {
        try {
            const res = await fetch(`${BACKEND}/api/conversations/${convId}/messages`);
            if (!res.ok) throw new Error();
            const msgs = await res.json();
            startNewChat(false);
            state.conversationId = convId;
            activateChatUI();
            showChatTitle(title);
            msgs.forEach(m => appendBubble(m.role === 'user' ? 'user' : 'bot', m.content));
            scrollToBottom();
        } catch { showSystem("Could not load conversation. Please try again."); }
    }

    // ── Documents panel ───────────────────────────────────────
    async function loadDocs() {
        docsList.innerHTML = '<div class="history-loading"><div class="typing-dots"><span></span><span></span><span></span></div></div>';
        try {
            const res = await fetch(`${BACKEND}/api/documents?user_id=${state.userId}`);
            if (!res.ok) throw new Error();
            const docs = await res.json();
            renderDocs(docs);
        } catch {
            docsList.innerHTML = '<div class="history-empty">Could not load documents.<br><small>Ensure backend is running.</small></div>';
        }
    }

    function renderDocs(docs) {
        if (!docs.length) {
            docsList.innerHTML = '<div class="history-empty">No documents uploaded yet.<br>Use the 📎 button to upload.</div>';
            return;
        }
        docsList.innerHTML = '';
        docs.forEach(doc => {
            const item = document.createElement("div");
            item.className = "history-item";

            const icon = document.createElement("div");
            icon.className = "doc-item-icon";
            icon.innerHTML = '<i data-lucide="file-text"></i>';

            const titleEl = document.createElement("div");
            titleEl.className = "history-item-title";
            titleEl.textContent = doc.filename;

            const meta = document.createElement("div");
            meta.className = "history-item-meta";
            const kb = doc.size_bytes ? `${(doc.size_bytes/1024).toFixed(1)} KB · ` : '';
            meta.textContent = kb + relativeTime(new Date(doc.created_at));

            const useBtn = document.createElement("button");
            useBtn.className = "history-delete-btn";
            useBtn.title = "Load into chat";
            useBtn.innerHTML = '<i data-lucide="corner-down-left"></i>';
            useBtn.addEventListener("click", async e => {
                e.stopPropagation();
                closeAllPanels();
                await loadDocIntoChat(doc.id, doc.filename);
            });

            item.appendChild(icon);
            item.appendChild(titleEl);
            item.appendChild(meta);
            item.appendChild(useBtn);
            item.addEventListener("click", async () => { closeAllPanels(); await loadDocIntoChat(doc.id, doc.filename); });
            docsList.appendChild(item);
        });
        if (window.lucide) window.lucide.createIcons();
    }

    async function loadDocIntoChat(docId, filename) {
        try {
            const res = await fetch(`${BACKEND}/api/documents/${docId}`);
            if (!res.ok) throw new Error();
            const doc = await res.json();
            state.attachment = { documentId: doc.id, filename: doc.filename, extractedText: doc.content, preview: doc.content.slice(0,200).replace(/\n/g,' ') };
            attachName.textContent = doc.filename;
            attachPreview.style.display = "flex";
            if (window.lucide) window.lucide.createIcons();
            activateChatUI();
            appendBubble("bot", `<strong>Document loaded:</strong> ${doc.filename}<br><em>${state.attachment.preview}${doc.content.length > 200 ? "…" : ""}</em>`);
            scrollToBottom();
        } catch { showSystem("Could not load document."); }
    }

    // ── Settings drawer ───────────────────────────────────────
    settingsBtn.addEventListener("click", e => { e.stopPropagation(); settingsDrawer.classList.toggle("open"); });
    closeDrawerBtn.addEventListener("click", () => settingsDrawer.classList.remove("open"));
    document.addEventListener("click", e => {
        if (!settingsDrawer.contains(e.target) && e.target !== settingsBtn && !settingsBtn.contains(e.target))
            settingsDrawer.classList.remove("open");
    });
    tempSlider.addEventListener("input", e => { state.settings.temperature = parseFloat(e.target.value); tempVal.textContent = state.settings.temperature.toFixed(1); });
    lengthSlider.addEventListener("input", e => { state.settings.maxTokens = parseInt(e.target.value); lengthVal.textContent = state.settings.maxTokens; });
    modeChips.forEach(c => c.addEventListener("click", () => { modeChips.forEach(x=>x.classList.remove("active")); c.classList.add("active"); state.settings.mode = c.dataset.mode; }));

    // ── Chat input ────────────────────────────────────────────
    chatInput.addEventListener("input", () => { chatInput.style.height="auto"; chatInput.style.height=Math.min(chatInput.scrollHeight,120)+"px"; });
    chatInput.addEventListener("keydown", e => { if(e.key==="Enter"&&!e.shiftKey){e.preventDefault();handleSend();} });
    sendBtn.addEventListener("click", handleSend);
    document.querySelectorAll(".suggestion-chip").forEach(c => c.addEventListener("click", () => { chatInput.value = c.dataset.prompt; handleSend(); }));

    attachBtn.addEventListener("click", () => fileInput.click());
    fileInput.addEventListener("change", async () => {
        const file = fileInput.files[0]; if (!file) return;
        fileInput.value = "";
        attachName.textContent = `Uploading ${file.name}…`;
        attachPreview.style.display = "flex";
        if (window.lucide) window.lucide.createIcons();
        try {
            const fd = new FormData();
            fd.append("file", file);
            const url = `${BACKEND}/api/upload${state.userId ? '?user_id='+state.userId : ''}`;
            const res = await fetch(url, { method: "POST", body: fd });
            if (!res.ok) { const e=await res.json().catch(()=>({detail:res.statusText})); throw new Error(e.detail||"Upload failed"); }
            const data = await res.json();
            state.attachment = { documentId: data.document_id, filename: data.filename, extractedText: data.extracted_text, preview: data.preview };
            attachName.textContent = data.filename;
            if (window.lucide) window.lucide.createIcons();
            activateChatUI();
            appendBubble("bot", `<strong>File attached:</strong> ${data.filename}<br><em>${data.preview}${data.extracted_text.length>200?"…":""}</em>`);
            scrollToBottom();
        } catch (err) { attachPreview.style.display="none"; state.attachment=null; showSystem(`Upload failed: ${err.message}`); }
    });
    attachRemove.addEventListener("click", () => { state.attachment=null; attachPreview.style.display="none"; });

    function activateChatUI() {
        if (state.activeChat) return;
        state.activeChat = true;
        workspace.classList.add("chat-active");
        chatMessages.classList.add("active");
    }

    function startNewChat(clearId=true) {
        if (clearId) { state.conversationId=null; state.conversationTitle='New Chat'; }
        state.activeChat=false;
        chatMessages.innerHTML="";
        chatMessages.classList.remove("active");
        workspace.classList.remove("chat-active");
        state.attachment=null;
        attachPreview.style.display="none";
        chatInput.value=""; chatInput.style.height="auto";
        hideChatTitle();
    }

    async function handleSend() {
        const text = chatInput.value.trim(); if (!text) return;
        chatInput.value=""; chatInput.style.height="auto";
        settingsDrawer.classList.remove("open");
        activateChatUI();
        appendBubble('user', text);
        scrollToBottom();
        const typingId = appendTyping();
        scrollToBottom();
        try {
            const body = {
                message: text,
                temperature: state.settings.temperature,
                max_tokens: state.settings.maxTokens,
                mode: state.settings.mode,
                conversation_id: state.conversationId || null,
                document_context: state.attachment?.extractedText || null,
                user_id: state.userId,
            };
            const res = await fetch(`${BACKEND}/api/chat`, { method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify(body) });
            if (!res.ok) { const e=await res.json().catch(()=>({detail:`Error ${res.status}`})); throw new Error(e.detail||`Error ${res.status}`); }
            const data = await res.json();
            state.conversationId = data.conversation_id;
            if (!chatTitleWrapper.style.display || chatTitleWrapper.style.display==='none') showChatTitle(text.slice(0,40) + (text.length>40?'…':''));
            if (state.attachment) { state.attachment=null; attachPreview.style.display="none"; }
            removeTyping(typingId);
            appendBubble('bot', data.response);
        } catch (err) {
            removeTyping(typingId);
            let msg = err.message || "Unknown error";
            if (msg.includes("Quota exceeded") || msg.includes("quota") || msg.includes("429")) {
                msg = `<strong>⏳ Rate limit reached:</strong> Wait 1 minute and try again.<br><small><a href="https://ai.dev/rate-limit" target="_blank" style="color:var(--primary)">Check usage</a></small>`;
            } else if (msg.includes("fetch") || msg.includes("Failed to fetch")) {
                msg = '<strong>🔌 Connection error:</strong> Start the backend with <code>uvicorn main:app --reload</code>';
            }
            appendBubble('bot', msg);
        }
        scrollToBottom();
    }

    // ── Message helpers ───────────────────────────────────────
    function fmt(d) { const h=d.getHours()%12||12, m=d.getMinutes(), ap=d.getHours()>=12?'PM':'AM'; return `${h}:${m<10?'0'+m:m} ${ap}`; }

    function appendBubble(sender, html) {
        const wrap = document.createElement("div"); wrap.className = `message ${sender}`;
        const bubble = document.createElement("div"); bubble.className = "msg-bubble";
        bubble.innerHTML = html.replace(/\n\n/g,'<br><br>').replace(/\n/g,'<br>');
        const time = document.createElement("span"); time.className="msg-time"; time.textContent=fmt(new Date());
        wrap.appendChild(bubble); wrap.appendChild(time);
        chatMessages.appendChild(wrap);
    }

    function showSystem(text) { activateChatUI(); appendBubble('bot',`<strong>Note:</strong> ${text}`); scrollToBottom(); }

    function appendTyping() {
        const id='t'+Date.now();
        const wrap=document.createElement("div"); wrap.className="message bot"; wrap.id=id;
        const b=document.createElement("div"); b.className="msg-bubble";
        b.innerHTML='<div class="typing-dots"><span></span><span></span><span></span></div>';
        wrap.appendChild(b); chatMessages.appendChild(wrap); return id;
    }

    function removeTyping(id) { document.getElementById(id)?.remove(); }
    function scrollToBottom() { chatMessages.scrollTop = chatMessages.scrollHeight; }

    function relativeTime(d) {
        const diff=Date.now()-d, m=Math.floor(diff/60000), h=Math.floor(m/60), day=Math.floor(h/24);
        if(m<1) return 'just now'; if(m<60) return `${m}m ago`;
        if(h<24) return `${h}h ago`; if(day<7) return `${day}d ago`;
        return d.toLocaleDateString();
    }
});
