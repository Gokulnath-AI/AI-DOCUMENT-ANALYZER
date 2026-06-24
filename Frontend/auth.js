/**
 * DocMind AI — Supabase Auth Client (shared across all pages)
 */

const SUPABASE_URL = 'https://dcpppekepaykcarvmnrs.supabase.co';
const SUPABASE_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImRjcHBwZWtlcGF5a2NhcnZtbnJzIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODIxMDU1MTMsImV4cCI6MjA5NzY4MTUxM30.pwyY_wXmiXgY_Ix9kVY4V-rJfbhJJPR7aYqMH3CHzrM';

// Supabase client (loaded via CDN — window.supabase)
let _sb = null;
function getSB() {
    if (!_sb) _sb = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
    return _sb;
}

async function getSession() {
    const { data } = await getSB().auth.getSession();
    return data.session;
}

async function getUser() {
    const session = await getSession();
    return session ? session.user : null;
}

async function signInWithEmail(email, password) {
    const { data, error } = await getSB().auth.signInWithPassword({ email, password });
    if (error) throw error;
    return data;
}

async function signUpWithEmail(email, password) {
    const { data, error } = await getSB().auth.signUp({ email, password });
    if (error) throw error;
    return data;
}

async function signOut() {
    await getSB().auth.signOut();
}

async function requireAuth(redirectTo = 'login.html') {
    const user = await getUser();
    if (!user) {
        window.location.href = redirectTo;
        return null;
    }
    return user;
}

async function redirectIfLoggedIn(redirectTo = 'index.html') {
    const user = await getUser();
    if (user) window.location.href = redirectTo;
}
