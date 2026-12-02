/* Data layer. Two interchangeable stores with the same interface:
     init()            → { authed: bool }
     load()            → data in the REMINDERS_DATA shape (see data.js)
     setDone(id, bool) → persists the checkbox
     forget()          → drop a rejected viewer token from localStorage
   No third-party libraries: PostgREST RPCs are called with fetch.
   Viewer access is a secret in the URL fragment (#k=...), stored locally,
   then stripped from the address bar. */
(function () {
  'use strict';
  const CFG = window.APP_CONFIG || { mode: 'stub' };
  const TOKEN_KEY = 'rc.viewer.v1';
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
      forget() {}
    };
  }

  /* ---------------- supabase (viewer token + RPCs) ---------------- */
  function sbStore() {
    const base = CFG.supabaseUrl.replace(/\/+$/, '');
    const baseHeaders = { apikey: CFG.supabaseKey, 'Content-Type': 'application/json', Authorization: 'Bearer ' + CFG.supabaseKey };
    class HttpError extends Error { constructor(status, msg) { super(msg); this.status = status; } }

    const readToken = () => {
      try { return localStorage.getItem(TOKEN_KEY) || ''; } catch (e) { return ''; }
    };
    const writeToken = t => {
      try { t ? localStorage.setItem(TOKEN_KEY, t) : localStorage.removeItem(TOKEN_KEY); } catch (e) {}
    };
    const forget = () => writeToken('');

    /* #k=<token> — fragment is never sent to the host. Strip it immediately. */
    function consumeFragment() {
      const raw = location.hash || '';
      if (raw.length < 4) return;
      const p = new URLSearchParams(raw.slice(1));
      const k = p.get('k');
      if (!k) return;
      writeToken(k);
      history.replaceState(null, '', location.pathname + location.search);
    }

    async function rpc(name, body) {
      const token = readToken();
      if (!token) throw new HttpError(401, 'no token');
      const res = await fetch(base + '/rest/v1/rpc/' + name, {
        method: 'POST',
        headers: baseHeaders,
        body: JSON.stringify(Object.assign({ p_token: token }, body || {}))
      });
      if (!res.ok) {
        if (res.status === 401 || res.status === 403) { forget(); throw new HttpError(res.status, 'invalid'); }
        let msg = res.statusText; try { const j = await res.json(); msg = j.msg || j.message || msg; } catch (e) {}
        throw new HttpError(res.status, msg);
      }
      return res.status === 204 ? null : res.json().catch(() => null);
    }

    const toData = rows => {
      const byDate = new Map(), inbox = []; let latest = '';
      (rows || []).forEach(r => {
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
        consumeFragment();
        return { authed: !!readToken() };
      },
      async load() {
        return toData(await rpc('viewer_list', {}));
      },
      async setDone(id, val) {
        await rpc('viewer_set_done', { p_id: id, p_done: !!val });
      },
      forget
    };
  }

  window.Store = CFG.mode === 'supabase' ? sbStore() : stubStore();
})();
