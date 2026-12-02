/* Напоминания — minimal week view. Access is a secret link (#k=). */
(function () {
  'use strict';

  let DATA = { updatedAt: new Date().toISOString(), days: [], inbox: [] };
  const Store = window.Store;
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

  const MONTHS = ['Январь', 'Февраль', 'Март', 'Апрель', 'Май', 'Июнь', 'Июль', 'Август', 'Сентябрь', 'Октябрь', 'Ноябрь', 'Декабрь'];
  const MONTHS_SHORT = ['янв', 'февр', 'мар', 'апр', 'мая', 'июн', 'июл', 'авг', 'сент', 'окт', 'нояб', 'дек'];
  const WD_SHORT = ['пн', 'вт', 'ср', 'чт', 'пт', 'сб', 'вс'];
  const WD_FULL = ['Понедельник', 'Вторник', 'Среда', 'Четверг', 'Пятница', 'Суббота', 'Воскресенье'];

  const $ = (s, r = document) => r.querySelector(s);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  /* Inline links in titles: [word](https://...), no raw HTML. */
  const LINK_RE = /\[([^\]]+)\]\(([^)]+)\)/g;
  function plainTitle(raw) {
    return String(raw == null ? '' : raw).replace(LINK_RE, '$1');
  }
  function isSafeHttpUrl(url) {
    if (typeof url !== 'string') return false;
    const t = url.trim();
    if (!/^https?:\/\/[^\s<>"'`]+$/i.test(t)) return false;
    try {
      const u = new URL(t);
      return (u.protocol === 'http:' || u.protocol === 'https:') && !u.username && !u.password;
    } catch (e) { return false; }
  }
  function richTitle(raw) {
    const s = String(raw == null ? '' : raw);
    let out = '', last = 0, m;
    LINK_RE.lastIndex = 0;
    while ((m = LINK_RE.exec(s))) {
      out += esc(s.slice(last, m.index));
      const href = m[2].trim();
      if (isSafeHttpUrl(href)) {
        out += '<a class="task__link" href="' + esc(href) + '" target="_blank" rel="noopener noreferrer">' + esc(m[1]) + '</a>';
      } else {
        out += esc(m[0]);
      }
      last = m.index + m[0].length;
    }
    return out + esc(s.slice(last));
  }
  const pad = n => String(n).padStart(2, '0');
  const iso = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const parse = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d, 12); };
  const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
  const wdIndex = d => (d.getDay() + 6) % 7;
  const mondayOf = d => addDays(d, -wdIndex(d));

  const params = new URLSearchParams(location.search);
  const TODAY = /^\d{4}-\d{2}-\d{2}$/.test(params.get('today') || '') ? parse(params.get('today')) : (() => { const n = new Date(); n.setHours(12, 0, 0, 0); return n; })();
  const TODAY_ISO = iso(TODAY);

  const days = new Map();
  const tasksOf = key => days.get(key) || [];
  const state = { anchor: new Date(TODAY) };

  const el = {
    weeks: $('#weeks'), title: $('#title'), subTitle: $('#subTitle'),
    prev: $('#prevBtn'), next: $('#nextBtn'),
    toast: $('#toast'), body: document.body, app: $('#app'), gate: $('#gate')
  };

  function applyData(data) {
    DATA = data; days.clear();
    data.days.forEach(d => days.set(d.date, d.tasks));
  }

  const rangeLabel = (a, b) => `${a.getDate()} ${MONTHS_SHORT[a.getMonth()]} — ${b.getDate()} ${MONTHS_SHORT[b.getMonth()]}`;

  function taskHTML(t) {
    const time = t.time ? `<time>${esc(t.time)}</time>` : '';
    const label = (t.done ? 'Вернуть: ' : 'Выполнено: ') + plainTitle(t.title);
    return `<li><div class="task${t.done ? ' is-done' : ''}" role="button" tabindex="0" data-id="${esc(t.id)}" aria-pressed="${t.done}" aria-label="${esc(label)}"><span class="task__dot" aria-hidden="true"></span><span class="task__body">${time}${richTitle(t.title)}</span></div></li>`;
  }

  function tileHTML(d) {
    const key = iso(d), list = tasksOf(key), wd = wdIndex(d);
    const cls = ['tile'];
    if (key === TODAY_ISO) cls.push('tile--today');
    const tasks = list.length ? `<ul class="tile__tasks">${list.map(taskHTML).join('')}</ul>` : '';
    const label = `${d.getDate()} ${MONTHS[d.getMonth()]}, ${WD_FULL[wd]}${key === TODAY_ISO ? ', сегодня' : ''}${list.length ? ', ' + list.map(t => plainTitle(t.title)).join(', ') : ''}`;
    return `<li><article class="${cls.join(' ')}" data-date="${key}" aria-label="${esc(label)}">
      <header class="tile__head"><span class="tile__num">${d.getDate()}</span><span class="tile__wd">${WD_SHORT[wd]}</span></header>
      ${tasks}
    </article></li>`;
  }

  const WEEKS = 4;
  function render(animDir) {
    const mon = mondayOf(state.anchor);
    const thu = addDays(mon, 3);
    let html = '';
    for (let w = 0; w < WEEKS; w++) {
      const start = addDays(mon, w * 7);
      const end = addDays(start, 6);
      let cards = '';
      for (let i = 0; i < 7; i++) cards += tileHTML(addDays(start, i));
      const label = 'Неделя ' + rangeLabel(start, end);
      html += `<section class="wk" aria-label="${esc(label)}"><h2 class="wk__label">${esc(label)}</h2><ul class="cards">${cards}</ul></section>`;
    }
    el.weeks.innerHTML = html;
    el.title.textContent = MONTHS[thu.getMonth()];
    if (el.subTitle) el.subTitle.hidden = true;
    if (animDir !== undefined && !reduceMotion.matches) {
      el.weeks.animate([{ opacity: 0, transform: `translateX(${animDir * 16}px)` }, { opacity: 1, transform: 'none' }], { duration: 280, easing: 'cubic-bezier(.2,.85,.25,1)' });
    }
  }

  function shift(dir) { state.anchor = addDays(state.anchor, 7 * dir); render(dir); }
  el.prev.addEventListener('click', () => shift(-1));
  el.next.addEventListener('click', () => shift(1));

  function toggleTask(btn) {
    const tile = btn.closest('[data-date]'); if (!tile) return;
    const t = tasksOf(tile.dataset.date).find(x => x.id === btn.dataset.id);
    if (!t) return;
    t.done = !t.done;
    btn.classList.toggle('is-done', t.done);
    btn.setAttribute('aria-pressed', String(t.done));
    const label = (t.done ? 'Вернуть: ' : 'Выполнено: ') + plainTitle(t.title);
    btn.setAttribute('aria-label', label);
    Store.setDone(t.id, t.done).catch(err => {
      t.done = !t.done;
      btn.classList.toggle('is-done', t.done);
      btn.setAttribute('aria-pressed', String(t.done));
      btn.setAttribute('aria-label', (t.done ? 'Вернуть: ' : 'Выполнено: ') + plainTitle(t.title));
      if (err && (err.status === 401 || err.status === 403)) showGate(); else toast('Не удалось сохранить. Проверь сеть');
    });
  }
  el.weeks.addEventListener('click', e => {
    if (e.target.closest('a.task__link')) return;
    const btn = e.target.closest('.task'); if (!btn) return;
    toggleTask(btn);
  });
  el.weeks.addEventListener('keydown', e => {
    if (e.target.closest('a.task__link')) return;
    if (e.key !== 'Enter' && e.key !== ' ') return;
    const btn = e.target.closest('.task'); if (!btn) return;
    e.preventDefault();
    toggleTask(btn);
  });

  /* ---------- toast ---------- */
  let toastT;
  function toast(msg) { el.toast.textContent = msg; el.toast.classList.add('is-on'); clearTimeout(toastT); toastT = setTimeout(() => el.toast.classList.remove('is-on'), 2600); }

  /* ---------- boot ---------- */
  function showGate() {
    el.app.hidden = true;
    el.gate.hidden = false;
    document.title = '';
  }
  async function refreshData(silent) {
    try { applyData(await Store.load()); render(); }
    catch (err) {
      if (err && (err.status === 401 || err.status === 403)) { Store.forget(); showGate(); }
      else if (!silent) toast('Не удалось обновить');
    }
  }
  async function start() {
    el.gate.hidden = true;
    el.app.hidden = false;
    document.title = 'Напоминания';
    el.weeks.innerHTML = '<p class="loading">Загружаю…</p>';
    await refreshData(false);
  }
  document.addEventListener('visibilitychange', () => { if (!document.hidden && !el.app.hidden && Store.mode === 'supabase') refreshData(true); });

  async function boot() {
    const st = await Store.init();
    if (!st.authed) return showGate();
    await start();
  }
  boot();
  window.addEventListener('hashchange', () => { if (/(?:^#|&)k=/.test(location.hash || '')) boot(); });
  window.__proto = { state, render, showGate };
})();
