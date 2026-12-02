/* Напоминания — minimal week view. Auth + Store flow unchanged. */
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
    toast: $('#toast'), body: document.body, app: $('#app'), auth: $('#auth'), logout: $('#logoutBtn'),
    authForm: $('#authForm'), authEmail: $('#authEmail'), authCode: $('#authCode'), codeRow: $('#codeRow'),
    authBtn: $('#authBtn'), authBack: $('#authBack'), authMsg: $('#authMsg')
  };

  function applyData(data) {
    DATA = data; days.clear();
    data.days.forEach(d => days.set(d.date, d.tasks));
  }

  const rangeLabel = (a, b) => `${a.getDate()} ${MONTHS_SHORT[a.getMonth()]} — ${b.getDate()} ${MONTHS_SHORT[b.getMonth()]}`;

  function taskHTML(t) {
    const time = t.time ? `<time>${esc(t.time)}</time>` : '';
    return `<li><button class="task${t.done ? ' is-done' : ''}" type="button" data-id="${esc(t.id)}" aria-pressed="${t.done}" aria-label="${t.done ? 'Вернуть: ' : 'Выполнено: '}${esc(t.title)}">${time}${esc(t.title)}</button></li>`;
  }

  function tileHTML(d) {
    const key = iso(d), list = tasksOf(key), wd = wdIndex(d);
    const cls = ['tile'];
    if (key === TODAY_ISO) cls.push('tile--today');
    const tasks = list.length ? `<ul class="tile__tasks">${list.map(taskHTML).join('')}</ul>` : '';
    const label = `${d.getDate()} ${MONTHS[d.getMonth()]}, ${WD_FULL[wd]}${key === TODAY_ISO ? ', сегодня' : ''}${list.length ? ', ' + list.map(t => t.title).join(', ') : ''}`;
    return `<li><article class="${cls.join(' ')}" data-date="${key}" aria-label="${esc(label)}">
      <header class="tile__head"><span class="tile__num">${d.getDate()}</span><span class="tile__wd">${WD_SHORT[wd]}</span></header>
      ${tasks}
    </article></li>`;
  }

  function render(animDir) {
    const mon = mondayOf(state.anchor);
    const last = addDays(mon, 13);
    const thu = addDays(mon, 3);
    let html = '';
    for (let w = 0; w < 2; w++) {
      const start = addDays(mon, w * 7);
      let cards = '';
      for (let i = 0; i < 7; i++) cards += tileHTML(addDays(start, i));
      html += `<section class="wk" aria-label="${w ? 'Следующая неделя' : 'Эта неделя'}"><ul class="cards">${cards}</ul></section>`;
    }
    el.weeks.innerHTML = html;
    el.title.textContent = MONTHS[thu.getMonth()];
    el.subTitle.textContent = `Неделя ${rangeLabel(mon, last)}`;
    if (animDir !== undefined && !reduceMotion.matches) {
      el.weeks.animate([{ opacity: 0, transform: `translateX(${animDir * 16}px)` }, { opacity: 1, transform: 'none' }], { duration: 280, easing: 'cubic-bezier(.2,.85,.25,1)' });
    }
  }

  function shift(dir) { state.anchor = addDays(state.anchor, 7 * dir); render(dir); }
  el.prev.addEventListener('click', () => shift(-1));
  el.next.addEventListener('click', () => shift(1));

  el.weeks.addEventListener('click', e => {
    const btn = e.target.closest('.task'); if (!btn) return;
    const tile = btn.closest('[data-date]'); if (!tile) return;
    const t = tasksOf(tile.dataset.date).find(x => x.id === btn.dataset.id);
    if (!t) return;
    t.done = !t.done;
    btn.classList.toggle('is-done', t.done);
    btn.setAttribute('aria-pressed', String(t.done));
    Store.setDone(t.id, t.done).catch(err => {
      t.done = !t.done;
      btn.classList.toggle('is-done', t.done);
      btn.setAttribute('aria-pressed', String(t.done));
      if (err && err.status === 401) showAuth(); else toast('Не удалось сохранить. Проверь сеть');
    });
  });

  /* ---------- toast ---------- */
  let toastT;
  function toast(msg) { el.toast.textContent = msg; el.toast.classList.add('is-on'); clearTimeout(toastT); toastT = setTimeout(() => el.toast.classList.remove('is-on'), 2600); }

  /* ---------- auth + boot ---------- */
  let pendingEmail = '';
  const setMsg = (t, bad) => { el.authMsg.textContent = t || ''; el.authMsg.classList.toggle('is-bad', !!bad); };
  function showAuth(msg) {
    el.app.hidden = true; el.auth.hidden = false;
    resetAuthForm(); setMsg(msg, !!msg);
  }
  const FIXED = (window.APP_CONFIG && window.APP_CONFIG.loginEmail || '').toLowerCase();
  if (FIXED) el.authBack.textContent = 'Отправить ссылку заново';
  function resetAuthForm() { pendingEmail = ''; el.codeRow.hidden = true; el.authBack.hidden = true; el.authEmail.readOnly = !!FIXED; if (FIXED) el.authEmail.value = FIXED; el.authCode.value = ''; el.authBtn.textContent = 'Отправить ссылку'; el.authBtn.disabled = false; }
  el.authForm.addEventListener('submit', async e => {
    e.preventDefault(); el.authBtn.disabled = true;
    try {
      if (!pendingEmail) {
        const email = el.authEmail.value.trim().toLowerCase();
        if (!/^\S+@\S+\.\S+$/.test(email)) { setMsg('Проверь адрес почты', true); return; }
        setMsg('Отправляю…'); await Store.signIn(email);
        pendingEmail = email; el.authEmail.readOnly = true; el.codeRow.hidden = false; el.authBack.hidden = false; el.authBtn.textContent = 'Войти по коду';
        setMsg('Мы отправили ссылку на почту — открой её на этом телефоне');
      } else {
        const code = el.authCode.value.replace(/\s/g, '');
        if (!code) { setMsg('Мы отправили ссылку на почту — открой её на этом телефоне'); return; }
        if (!/^\d{6,8}$/.test(code)) { setMsg('Если в письме есть код, это 6–8 цифр', true); return; }
        setMsg('Проверяю…'); await Store.verify(pendingEmail, code); await start();
      }
    } catch (err) {
      setMsg(err && err.status === 429 ? 'Слишком часто. Подожди минуту и повтори' : pendingEmail ? 'Код не подошёл или устарел' : 'Не получилось отправить письмо. Попробуй ещё раз', true);
    } finally { el.authBtn.disabled = false; }
  });
  el.authBack.addEventListener('click', async () => {
    if (FIXED && pendingEmail) {
      el.authBtn.disabled = true;
      try { setMsg('Отправляю…'); await Store.signIn(pendingEmail); el.authCode.value = ''; setMsg('Мы отправили ссылку на почту — открой её на этом телефоне'); }
      catch (err) { setMsg(err && err.status === 429 ? 'Слишком часто. Подожди минуту и повтори' : 'Не получилось отправить письмо. Попробуй ещё раз', true); }
      finally { el.authBtn.disabled = false; }
      return;
    }
    resetAuthForm(); setMsg(''); el.authEmail.focus();
  });
  el.logout.addEventListener('click', async () => { await Store.signOut(); showAuth('Ты вышел'); });

  async function refreshData(silent) {
    try { applyData(await Store.load()); render(); }
    catch (err) { if (err && err.status === 401) showAuth('Сессия закончилась. Войди снова'); else if (!silent) toast('Не удалось обновить'); }
  }
  async function start() {
    el.auth.hidden = true; el.app.hidden = false;
    el.logout.hidden = Store.mode !== 'supabase';
    el.weeks.innerHTML = '<p class="loading">Загружаю…</p>';
    await refreshData(false);
  }
  document.addEventListener('visibilitychange', () => { if (!document.hidden && !el.app.hidden && Store.mode === 'supabase') refreshData(true); });

  async function boot() {
    const st = await Store.init();
    if (!st.authed) return showAuth(st.error);
    await start();
  }
  boot();
  window.addEventListener('hashchange', () => { if (/access_token=|error=|token_hash=|code=/.test(location.hash)) boot(); });
  window.__proto = { state, render, showAuth };
})();
