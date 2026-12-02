/* Weekly list calendar: weeks, days, task toggle, add-task button. */
(function () {
  'use strict';

  const Store = window.Store;
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

  const MONTHS = ['Январь', 'Февраль', 'Март', 'Апрель', 'Май', 'Июнь', 'Июль', 'Август', 'Сентябрь', 'Октябрь', 'Ноябрь', 'Декабрь'];
  const MONTHS_SHORT = ['янв', 'февр', 'мар', 'апр', 'мая', 'июн', 'июл', 'авг', 'сент', 'окт', 'нояб', 'дек'];
  const WD_SHORT = ['пн', 'вт', 'ср', 'чт', 'пт', 'сб', 'вс'];
  const WD_FULL = ['Понедельник', 'Вторник', 'Среда', 'Четверг', 'Пятница', 'Суббота', 'Воскресенье'];

  const $ = (s, r = document) => r.querySelector(s);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  /* Titles may contain [word](https://...) links; everything else is escaped. */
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
    weeks: $('#weeks'), title: $('#title'),
    prev: $('#prevBtn'), next: $('#nextBtn'),
    toast: $('#toast'), body: document.body, app: $('#app'), gate: $('#gate'),
    fab: $('#fab'), sheet: $('#sheet'), form: $('#addForm'), day: $('#addDay'), date: $('#addDate'), text: $('#addText'), done: $('#addDone'),
    timePick: $('#timePick'), noTime: $('#noTime'), timeHour: $('#timeHour'), timeMin: $('#timeMin')
  };


  const HOURS = Array.from({ length: 24 }, (_, i) => pad(i));
  const MINS = Array.from({ length: 12 }, (_, i) => pad(i * 5));
  const ITEM_H = 44;
  let timeOn = true;

  function fillCol(col, values) {
    col.innerHTML = '<div class="timepick__pad"></div>' +
      values.map(v => '<div class="timepick__item">' + v + '</div>').join('') +
      '<div class="timepick__pad"></div>';
  }
  fillCol(el.timeHour, HOURS);
  fillCol(el.timeMin, MINS);

  function colIndex(col, values) {
    const i = Math.round(col.scrollTop / ITEM_H);
    return Math.max(0, Math.min(values.length - 1, i));
  }
  let applyGen = 0, applying = false;
  function scrollCol(col, values, value) {
    const i = Math.max(0, values.indexOf(value));
    const h = (col.querySelector('.timepick__item') || {}).offsetHeight || ITEM_H;
    applying = true;
    col.scrollTop = i * h;
    requestAnimationFrame(() => { applying = false; });
  }
  function wheelTime() {
    return HOURS[colIndex(el.timeHour, HOURS)] + ':' + MINS[colIndex(el.timeMin, MINS)];
  }
  function setWheelTime(hhmm) {
    const parts = (hhmm || '09:00').split(':');
    let h = Number(parts[0]), m = Math.round(Number(parts[1] || 0) / 5) * 5;
    if (m === 60) { m = 0; h += 1; }
    if (h > 23) h = 23;
    const hh = pad(h), mm = pad(m);
    const gen = ++applyGen;
    const apply = () => {
      if (gen !== applyGen || el.sheet.hidden) return;
      scrollCol(el.timeHour, HOURS, hh);
      scrollCol(el.timeMin, MINS, mm);
    };
    apply();
    [16, 50, 100, 200, 400].forEach(ms => setTimeout(apply, ms));
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(apply);
  }
  function defaultTime(dateIso) {
    if (dateIso !== TODAY_ISO) return '09:00';
    const n = new Date();
    let next = Math.ceil((n.getHours() * 60 + n.getMinutes() + 1) / 30) * 30;
    if (next >= 24 * 60) next = 23 * 60 + 30;
    return pad(Math.floor(next / 60)) + ':' + pad(next % 60);
  }
  function setTimeEnabled(on) {
    timeOn = on;
    el.timePick.classList.toggle('is-off', !on);
    el.noTime.classList.toggle('is-on', !on);
    el.noTime.setAttribute('aria-pressed', String(!on));
  }
  el.noTime.addEventListener('click', () => setTimeEnabled(!timeOn));
  [el.timeHour, el.timeMin].forEach(col => {
    col.addEventListener('scroll', () => { if (!applying) applyGen += 1; }, { passive: true });
    col.addEventListener('touchmove', e => e.stopPropagation(), { passive: true });
    col.addEventListener('wheel', e => e.stopPropagation(), { passive: true });
  });

  function applyData(data) {
    days.clear();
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
    if (!list.length) cls.push('tile--empty');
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


  /* ---------- add task ---------- */
  const GEN = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];
  const dayName = key => { const d = parse(key); return `${d.getDate()} ${GEN[d.getMonth()]}, ${WD_SHORT[wdIndex(d)]}`; };

  function openSheet(key, picked) {
    el.date.value = key;
    el.date.hidden = !!picked;
    el.day.hidden = !picked;
    el.day.textContent = picked ? dayName(key) : 'Новая задача';
    el.text.value = '';
    setTimeEnabled(true);
    el.sheet.hidden = false;
    document.documentElement.classList.add('is-sheet');
    setWheelTime(defaultTime(key));
  }
  function closeSheet() {
    el.sheet.hidden = true;
    document.documentElement.classList.remove('is-sheet');
  }
  el.sheet.addEventListener('click', e => { if (e.target.closest('[data-close]')) closeSheet(); });
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && !el.sheet.hidden) closeSheet(); });

  el.text.addEventListener('focus', () => { setTimeout(() => el.text.scrollIntoView({ block: 'center', behavior: 'smooth' }), 80); });
  el.form.addEventListener('submit', async e => {
    e.preventDefault();
    const date = el.date.value, title = el.text.value.trim(), time = timeOn ? wheelTime() : null;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) { el.date.focus(); return; }
    if (!title) { el.text.focus(); return; }
    el.done.disabled = true;
    try {
      const r = await Store.add(date, title, time);
      if (!days.has(r.date)) days.set(r.date, []);
      days.get(r.date).push(r.task);
      render();
      closeSheet();
    } catch (err) {
      if (err && (err.status === 401 || err.status === 403)) { closeSheet(); showGate(); }
      else toast('Не удалось сохранить. Проверь сеть');
    } finally { el.done.disabled = false; }
  });

  /* Press and hold the button, drag onto a day, release: the day is picked.
     A plain tap opens the form with a date field. Release outside a day cancels. */
  const drag = { id: null, x0: 0, y0: 0, x: 0, y: 0, moving: false, over: null, raf: 0 };
  const rowAt = (x, y) => {
    const hit = document.elementsFromPoint(x, y).find(n => n !== el.fab && n.closest && n.closest('.tile[data-date]'));
    return hit ? hit.closest('.tile[data-date]') : null;
  };
  const setOver = row => {
    if (drag.over === row) return;
    if (drag.over) drag.over.classList.remove('tile--drop');
    drag.over = row;
    if (row) row.classList.add('tile--drop');
  };
  function dragTick() {
    if (!drag.moving) return;
    const edge = 90, h = window.innerHeight;
    if (drag.y < edge) window.scrollBy(0, -Math.ceil(14 * (edge - drag.y) / edge));
    else if (drag.y > h - edge) window.scrollBy(0, Math.ceil(14 * (drag.y - (h - edge)) / edge));
    setOver(rowAt(drag.x, drag.y));
    drag.raf = requestAnimationFrame(dragTick);
  }
  function dragEnd(commit) {
    cancelAnimationFrame(drag.raf);
    const row = drag.over, moved = drag.moving;
    setOver(null);
    el.fab.classList.remove('is-drag');
    el.fab.style.transform = '';
    drag.id = null; drag.moving = false;
    if (!commit) return;
    if (!moved) openSheet(TODAY_ISO, false);
    else if (row) openSheet(row.dataset.date, true);
  }
  el.fab.addEventListener('pointerdown', e => {
    if (drag.id !== null || (e.pointerType === 'mouse' && e.button !== 0)) return;
    drag.id = e.pointerId; drag.x0 = drag.x = e.clientX; drag.y0 = drag.y = e.clientY; drag.moving = false;
    el.fab.setPointerCapture(e.pointerId);
  });
  el.fab.addEventListener('pointermove', e => {
    if (e.pointerId !== drag.id) return;
    drag.x = e.clientX; drag.y = e.clientY;
    if (!drag.moving && Math.hypot(drag.x - drag.x0, drag.y - drag.y0) > 10) {
      drag.moving = true;
      el.fab.classList.add('is-drag');
      drag.raf = requestAnimationFrame(dragTick);
    }
    if (drag.moving) {
      el.fab.style.transform = `translate(${drag.x - drag.x0}px, ${drag.y - drag.y0}px) scale(1.12)`;
      setOver(rowAt(drag.x, drag.y));
    }
  });
  el.fab.addEventListener('pointerup', e => { if (e.pointerId === drag.id) dragEnd(true); });
  el.fab.addEventListener('pointercancel', e => { if (e.pointerId === drag.id) dragEnd(false); });
  el.fab.addEventListener('contextmenu', e => e.preventDefault());

  /* ---------- toast ---------- */
  let toastT;
  function toast(msg) { el.toast.textContent = msg; el.toast.classList.add('is-on'); clearTimeout(toastT); toastT = setTimeout(() => el.toast.classList.remove('is-on'), 2600); }

  /* ---------- boot ---------- */
  function showGate() {
    el.app.hidden = true;
    el.fab.hidden = true;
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
    el.fab.hidden = false;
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
})();
