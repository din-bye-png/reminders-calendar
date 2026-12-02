/* Data access through Supabase RPC (fetch only).
   load()                  -> { days: [{ date, tasks }], inbox }
   setDone(id, bool)       -> saves the checkbox
   add(date, title, time)  -> creates a task, returns it
   forget()                -> clears the saved key */
(function () {
  'use strict';
  const CFG = window.APP_CONFIG;
  const KEY = 'rc.viewer.v1';
  const base = CFG.supabaseUrl.replace(/\/+$/, '');
  const headers = { apikey: CFG.supabaseKey, 'Content-Type': 'application/json', Authorization: 'Bearer ' + CFG.supabaseKey };

  class HttpError extends Error { constructor(status, msg) { super(msg); this.status = status; } }

  const readKey = () => { try { return localStorage.getItem(KEY) || ''; } catch (e) { return ''; } };
  const writeKey = v => { try { v ? localStorage.setItem(KEY, v) : localStorage.removeItem(KEY); } catch (e) {} };
  const forget = () => writeKey('');

  /* The key arrives in the URL fragment (#k=...); it is saved and removed from the address bar. */
  function consumeFragment() {
    const raw = location.hash || '';
    if (raw.length < 4) return;
    const k = new URLSearchParams(raw.slice(1)).get('k');
    if (!k) return;
    writeKey(k);
    history.replaceState(null, '', location.pathname + location.search);
  }

  async function rpc(name, body) {
    const key = readKey();
    if (!key) throw new HttpError(401, 'no key');
    const res = await fetch(base + '/rest/v1/rpc/' + name, {
      method: 'POST', headers, body: JSON.stringify(Object.assign({ p_token: key }, body || {}))
    });
    if (!res.ok) {
      if (res.status === 401 || res.status === 403) { forget(); throw new HttpError(res.status, 'invalid'); }
      let msg = res.statusText; try { const j = await res.json(); msg = j.msg || j.message || msg; } catch (e) {}
      throw new HttpError(res.status, msg);
    }
    return res.status === 204 ? null : res.json().catch(() => null);
  }

  const toTask = r => {
    const t = { id: r.id, title: r.title, done: !!r.done };
    if (r.time) t.time = r.time.slice(0, 5);
    return t;
  };

  const toData = rows => {
    const byDate = new Map(), inbox = [];
    (rows || []).forEach(r => {
      if (!r.date) { inbox.push(toTask(r)); return; }
      if (!byDate.has(r.date)) byDate.set(r.date, []);
      byDate.get(r.date).push(toTask(r));
    });
    return { days: [...byDate].map(([date, tasks]) => ({ date, tasks })), inbox };
  };

  window.Store = {
    async init() { consumeFragment(); return { authed: !!readKey() }; },
    async load() { return toData(await rpc('viewer_list', {})); },
    async setDone(id, val) { await rpc('viewer_set_done', { p_id: id, p_done: !!val }); },
    async add(date, title, time) {
      const r = await rpc('viewer_add', { p_date: date, p_title: title, p_time: time || null });
      if (!r || !r.id) throw new HttpError(500, 'bad response');
      return { date: r.date, task: toTask(r) };
    },
    forget
  };
})();
