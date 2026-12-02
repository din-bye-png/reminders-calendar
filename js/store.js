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

    /* magic-link return: #access_token=...&refresh_token=... (or #error_description=...) */
    function consumeHash() {
      if (!location.hash || location.hash.length < 2) return null;
      const p = new URLSearchParams(location.hash.slice(1));
      if (p.get('access_token') && p.get('refresh_token')) {
        save(fromAuth({ access_token: p.get('access_token'), refresh_token: p.get('refresh_token'), expires_at: Number(p.get('expires_at')) || undefined, expires_in: Number(p.get('expires_in')) || 3600 }));
        history.replaceState(null, '', location.pathname + location.search); return null;
      }
      if (p.get('error')) { const m = p.get('error_description') || p.get('error'); history.replaceState(null, '', location.pathname + location.search); return m.replace(/\+/g, ' '); }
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
        const err = consumeHash();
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
        await raw('/auth/v1/otp?redirect_to=' + redirect, { method: 'POST', body: JSON.stringify({ email, create_user: true }) });
      },
      async verify(email, token) {
        save(fromAuth(await raw('/auth/v1/verify', { method: 'POST', body: JSON.stringify({ type: 'email', email, token }) })));
      },
      async signOut() { try { await authed('/auth/v1/logout', { method: 'POST' }); } catch (e) {} save(null); }
    };
  }

  window.Store = CFG.mode === 'supabase' ? sbStore() : stubStore();
})();
