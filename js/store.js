/* Data layer. Two interchangeable stores with the same interface:
     init()            → { authed: bool, error?: string }
     load()            → data in the REMINDERS_DATA shape (see data.js)
     setDone(id, bool) → persists the checkbox
     signIn(email) / verify(email, code) / signOut()           (supabase mode only)
   No third-party libraries: GoTrue + PostgREST are called with fetch. */
(function () {
  'use strict';
  const CFG = window.APP_CONFIG || { mode: 'stub' };
  const SESSION_KEY = 'rc.session.v1';
  const STUB_KEY = 'rc.stub.done.v1';

  /* ---------------- stub ---------------- */
  function stubStore() {
    const clone = o => JSON.parse(JSON.stringify(o));
    return {
      mode: 'stub',
      async init() { return { authed: true }; },
      async load() {
        const data = clone(window.REMINDERS_DATA);
        let done = {}; try { done = JSON.parse(localStorage.getItem(STUB_KEY) || '{}'); } catch (e) {}
        data.days.forEach(d => d.tasks.forEach(t => { if (t.id in done) t.done = done[t.id]; }));
        return data;
      },
      async setDone(id, val) {
        let done = {}; try { done = JSON.parse(localStorage.getItem(STUB_KEY) || '{}'); } catch (e) {}
        done[id] = val; localStorage.setItem(STUB_KEY, JSON.stringify(done));
      },
      async signIn() { throw new Error('stub'); }, async verify() { throw new Error('stub'); }, async signOut() {}
    };
  }

  /* ---------------- supabase (fetch only) ---------------- */
  function sbStore() {
    const base = CFG.supabaseUrl.replace(/\/+$/, '');
    const baseHeaders = { apikey: CFG.supabaseKey, 'Content-Type': 'application/json' };
    let session = null;
    try { session = JSON.parse(localStorage.getItem(SESSION_KEY) || 'null'); } catch (e) {}
    const now = () => Math.floor(Date.now() / 1000);
    const save = s => { session = s; s ? localStorage.setItem(SESSION_KEY, JSON.stringify(s)) : localStorage.removeItem(SESSION_KEY); };
    const fromAuth = r => ({ access_token: r.access_token, refresh_token: r.refresh_token, expires_at: r.expires_at || now() + (r.expires_in || 3600) });
    class HttpError extends Error { constructor(status, msg) { super(msg); this.status = status; } }

    async function raw(path, opts = {}, token) {
      const headers = Object.assign({}, baseHeaders, opts.headers || {});
      headers.Authorization = 'Bearer ' + (token || CFG.supabaseKey);
      const res = await fetch(base + path, Object.assign({}, opts, { headers }));
      if (!res.ok) {
        let msg = res.statusText; try { const j = await res.json(); msg = j.msg || j.message || j.error_description || msg; } catch (e) {}
        throw new HttpError(res.status, msg);
      }
      return res.status === 204 ? null : res.json().catch(() => null);
    }
    async function refresh() {
      if (!session || !session.refresh_token) throw new HttpError(401, 'no session');
      try { save(fromAuth(await raw('/auth/v1/token?grant_type=refresh_token', { method: 'POST', body: JSON.stringify({ refresh_token: session.refresh_token }) }))); }
      catch (e) { save(null); throw new HttpError(401, 'session expired'); }
    }
    async function authed(path, opts) {
      if (!session) throw new HttpError(401, 'no session');
      if (session.expires_at - now() < 60) await refresh();
      try { return await raw(path, opts, session.access_token); }
      catch (e) { if (e.status !== 401) throw e; await refresh(); return raw(path, opts, session.access_token); }
    }

    /* Auth return paths (magic link, confirm-signup, OTP):
         #access_token=...&refresh_token=...     implicit
         ?code=...                               PKCE
         ?token_hash=...&type=signup|email|...   token_hash (also accepted in the hash) */
    const cleanUrl = () => history.replaceState(null, '', location.pathname);
    function paramsFromUrl() {
      const q = new URLSearchParams(location.search);
      const h = new URLSearchParams((location.hash || '').replace(/^#/, ''));
      const get = k => q.get(k) || h.get(k);
      return { q, h, get };
    }
    function consumeHashTokens() {
      const { h } = paramsFromUrl();
      if (h.get('access_token') && h.get('refresh_token')) {
        save(fromAuth({ access_token: h.get('access_token'), refresh_token: h.get('refresh_token'), expires_at: Number(h.get('expires_at')) || undefined, expires_in: Number(h.get('expires_in')) || 3600 }));
        cleanUrl(); return { done: true };
      }
      if (h.get('error')) { const m = (h.get('error_description') || h.get('error') || '').replace(/\+/g, ' '); cleanUrl(); return { done: true, error: m }; }
      return { done: false };
    }
    function b64url(bytes) {
      let s = btoa(String.fromCharCode.apply(null, bytes));
      return s.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    }
    async function makePkce() {
      const raw = new Uint8Array(32); crypto.getRandomValues(raw);
      const verifier = b64url(Array.from(raw));
      const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
      sessionStorage.setItem('rc.pkce.v1', verifier);
      return b64url(Array.from(new Uint8Array(digest)));
    }
    async function consumeRedirect() {
      const hashed = consumeHashTokens();
      if (hashed.done) return hashed.error || null;
      const { get } = paramsFromUrl();
      const token_hash = get('token_hash');
      const type = get('type') || 'email';
      const code = get('code');
      if (token_hash) {
        cleanUrl();
        const types = [type, 'signup', 'email', 'magiclink'].filter((t, i, a) => t && a.indexOf(t) === i);
        let last = null;
        for (let i = 0; i < types.length; i++) {
          try { save(fromAuth(await raw('/auth/v1/verify', { method: 'POST', body: JSON.stringify({ type: types[i], token_hash }) }))); return null; }
          catch (e) { last = e; }
        }
        return (last && last.message) || 'Не удалось войти по ссылке';
      }
      if (code) {
        cleanUrl();
        const verifier = sessionStorage.getItem('rc.pkce.v1');
        const body = { auth_code: code };
        if (verifier) body.code_verifier = verifier;
        try {
          save(fromAuth(await raw('/auth/v1/token?grant_type=pkce', { method: 'POST', body: JSON.stringify(body) })));
          sessionStorage.removeItem('rc.pkce.v1');
          return null;
        } catch (e) { return e.message || 'Не удалось войти по ссылке'; }
      }
      return null;
    }

    const toData = rows => {
      const byDate = new Map(), inbox = []; let latest = '';
      rows.forEach(r => {
        if (r.updated_at && r.updated_at > latest) latest = r.updated_at;
        const t = { id: r.id, title: r.title, category: r.category, icon: r.icon, done: !!r.done };
        if (r.short) t.short = r.short; if (r.time) t.time = r.time.slice(0, 5);
        if (!r.date) { if (r.hint) t.hint = r.hint; delete t.done; inbox.push(t); return; }
        if (!byDate.has(r.date)) byDate.set(r.date, []); byDate.get(r.date).push(t);
      });
      return { version: 1, updatedAt: latest || new Date().toISOString(), updatedBy: 'bot', days: [...byDate].map(([date, tasks]) => ({ date, tasks })), inbox };
    };

    return {
      mode: 'supabase',
      async init() {
        const err = await consumeRedirect();
        if (!session) return { authed: false, error: err || undefined };
        try { if (session.expires_at - now() < 60) await refresh(); return { authed: true }; }
        catch (e) { return e.status === 401 ? { authed: false } : { authed: true }; }
      },
      async load() {
        const rows = await authed('/rest/v1/reminders?select=*&order=date.asc.nullslast,sort.asc,time.asc.nullslast', { method: 'GET' });
        return toData(rows || []);
      },
      async setDone(id, val) {
        await authed('/rest/v1/reminders?id=eq.' + encodeURIComponent(id), { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ done: val, updated_by: 'nikita' }) });
      },
      async signIn(email) {
        const redirect = encodeURIComponent(location.origin + location.pathname);
        const challenge = await makePkce();
        await raw('/auth/v1/otp?redirect_to=' + redirect, { method: 'POST', body: JSON.stringify({ email, create_user: true, code_challenge: challenge, code_challenge_method: 's256' }) });
      },
      async verify(email, token) {
        const types = ['email', 'signup', 'magiclink'];
        let last = null;
        for (let i = 0; i < types.length; i++) {
          try { save(fromAuth(await raw('/auth/v1/verify', { method: 'POST', body: JSON.stringify({ type: types[i], email, token }) }))); return; }
          catch (e) { last = e; }
        }
        throw last;
      },
      async signOut() { try { await authed('/auth/v1/logout', { method: 'POST' }); } catch (e) {} save(null); }
    };
  }

  window.Store = CFG.mode === 'supabase' ? sbStore() : stubStore();
})();
