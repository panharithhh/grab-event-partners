/* Event Partner: organizers ask Grab for in-kind event support, Grab staff review a ranked queue.
   Plain JavaScript, no build step. Data and security live in Supabase (see supabase/schema.sql).
   Text: every English string on screen goes through T(). i18n.js holds the Khmer for each one. */
(() => {
  'use strict';

  const cfg = window.EP_CONFIG || {};
  const app = document.getElementById('app');
  const who = document.getElementById('who');
  const langBox = document.getElementById('lang');

  /* ---------- language ---------- */
  const KM = window.EP_KM || {};
  const N = s => s; // marks English text for i18n.js; T() translates it where it is shown
  function pickLang() {
    try { const s = localStorage.getItem('ep-lang'); if (s === 'en' || s === 'km') return s; } catch (e) { /* storage is blocked */ }
    return /^km\b/i.test(navigator.language || '') ? 'km' : 'en';
  }
  let LANG = pickLang();
  const T = (s, v) => {
    let o = LANG === 'km' && KM[s] ? KM[s] : s;
    if (v) o = o.replace(/\{(\w+)\}/g, (m, k) => (k in v ? String(v[k]) : m));
    return o;
  };
  let redraw = () => {};
  function drawLang() {
    document.documentElement.lang = LANG;
    if (!langBox) return;
    langBox.setAttribute('aria-label', T('Language'));
    langBox.innerHTML =
      '<button type="button" data-lang="en" lang="en" aria-label="English" aria-pressed="' + (LANG === 'en') + '">EN</button>' +
      '<button type="button" data-lang="km" lang="km" aria-label="ភាសាខ្មែរ" aria-pressed="' + (LANG === 'km') + '">ខ្មែរ</button>';
  }
  if (langBox) langBox.addEventListener('click', ev => {
    const b = ev.target.closest('[data-lang]');
    if (!b || b.dataset.lang === LANG) return;
    LANG = b.dataset.lang;
    try { localStorage.setItem('ep-lang', LANG); } catch (e) { /* the choice lasts until the page closes */ }
    drawLang();
    redraw();
  });
  drawLang();

  if (!window.supabase || !cfg.url || !cfg.key) {
    redraw = () => { app.innerHTML = '<section class="band"><div class="wrap narrow"><h1>' + T('The app could not start') + '</h1><p class="meta">' + T('Check your internet connection and reload the page.') + '</p></div></section>'; };
    redraw();
    return;
  }
  const sb = window.supabase.createClient(cfg.url, cfg.key, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false } });
  const RIDE = new URLSearchParams(location.search).get('ride');
  // The organizer's personal link from the Telegram bot: /?p=<code>. The code leaves the address bar at once.
  // This tab keeps it until the device is signed in, so a reload while it waits for Telegram still works.
  let PORTAL = new URLSearchParams(location.search).get('p');
  try { if (PORTAL) sessionStorage.setItem('ep-portal', PORTAL); else PORTAL = sessionStorage.getItem('ep-portal'); } catch (e) { /* storage is blocked: the code stays in memory */ }
  if (new URLSearchParams(location.search).has('p')) history.replaceState(null, '', location.pathname + location.hash);
  // Inside the Telegram Mini App. Telegram adds its launch data to the address when it opens the app, and its
  // script (loaded at the start, only then) gives us Telegram.WebApp. TG stays null in a normal browser.
  let IN_TG = /tgWebAppData=/.test(location.hash);
  try { IN_TG = IN_TG || !!sessionStorage.getItem('__telegram__initParams'); } catch (e) { /* storage is blocked */ }
  let TG = null;
  const S = { user: null, staff: null, me: null, role: null, rules: null, reqs: [], orgs: [], msgs: [], dec: [], chan: null, open: new Set(), loadedAt: 0, ready: false, loading: '', err: null,
    bot: undefined, device: null, deviceCheck: null, devs: [], notice: '', tgNew: null, tgEmail: false };

  /* ---------- helpers ---------- */
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const num = v => Number(v) || 0;
  const fmt = n => Math.round(num(n)).toLocaleString('en-US');
  const money = n => '$' + fmt(n);
  const pad = n => String(n).padStart(2, '0');
  const ymd = d => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  const midnight = d => { const x = new Date(d); x.setHours(0, 0, 0, 0); return x; };
  const today = () => midnight(new Date());
  const inDays = n => { const d = today(); d.setDate(d.getDate() + n); return ymd(d); };
  const parse = s => { const p = String(s || '').slice(0, 10).split('-').map(Number); return new Date(p[0] || 2000, (p[1] || 1) - 1, p[2] || 1); };
  const daysTo = s => Math.round((parse(s) - today()) / 864e5);
  // Khmer day and month names come from i18n.js, because some browsers (Chrome) have no Khmer date data.
  const KD = window.EP_KM_DATE;
  const fdate = s => { const d = parse(s); return LANG === 'km' && KD ? KD.days[d.getDay()] + ' ' + d.getDate() + ' ' + KD.months[d.getMonth()] + ' ' + d.getFullYear() : d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }); };
  const fstamp = iso => { const d = new Date(iso); return LANG === 'km' && KD ? d.getDate() + ' ' + KD.months[d.getMonth()] + ' ' + d.getFullYear() + ', ' + pad(d.getHours()) + ':' + pad(d.getMinutes()) : d.toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }); };
  const joinList = a => (LANG === 'km' && a.length > 1 ? a.slice(0, -1).join(' ') + ' ' + T('and') + ' ' + a[a.length - 1] : a.join(', '));
  const when = d => {
    if (d === 0) return T('today');
    const a = Math.abs(d), w = Math.round(a / 7);
    if (d > 0) return a === 1 ? T('in {n} day', { n: a }) : a < 21 ? T('in {n} days', { n: a }) : T('in {n} weeks', { n: w });
    return a === 1 ? T('{n} day ago', { n: a }) : a < 21 ? T('{n} days ago', { n: a }) : T('{n} weeks ago', { n: w });
  };
  const isUrl = s => /^https?:\/\/\S+$/i.test(String(s || ''));
  const friendly = e => {
    const m = (e && (e.message || e.error_description)) || String(e);
    return /failed to fetch|networkerror|load failed/i.test(m) ? T('No connection. Check your internet and try again.') : T(m);
  };
  // Messages that the server can send. They are listed so that i18n.js has Khmer for them too.
  const SERVER_TEXT = [N('Only Grab staff can change verification'), N('This request is already decided and cannot be changed'), N('Only Grab staff can change review fields')];
  void SERVER_TEXT;
  async function q(promise) { const { data, error } = await promise; if (error) throw error; return data; }
  const loadingHtml = k => { S.loading = k; return '<section class="band"><div class="wrap"><p class="loading">' + esc(T(k)) + '</p></div></section>'; };

  /* ---------- scoring model ---------- */
  const TYPES = [N('Education or university'), N('Concert or festival'), N('Tech or business'), N('Sports'), N('Community market'), N('Car or motor show'), N('Other')];
  const AUD = [[N('Mostly students or young adults'), 5], [N('Young workers, 25 to 35'), 4], [N('Mixed public'), 3], [N('Mostly tourists'), 2], [N('Families who drive together'), 1], [N('Car owners or drivers'), 0]];
  const YNG = [[N('75% or more'), 5], [N('50 to 75%'), 4], [N('25 to 50%'), 2], [N('Less than 25%'), 1]];
  const PARK = [[N('Easy and free'), 0], [N('Limited'), 2], [N('Very hard or none'), 3]];
  const END = [[N('Before 6 pm'), 0], [N('6 to 9 pm'), 1], [N('After 9 pm'), 2]];
  const PRF = [[N('Ticket sales data'), 5], [N('Registration list'), 4], [N('Numbers from a past edition'), 3], [N('Social media interest only'), 1], [N('No proof yet'), 0]];
  const VIS = [[N('Booth on the main walking path'), 2], [N('Stage slot or mention'), 1], [N('Grab logo on posters and tickets'), 1], [N('Grab pickup point at the venue'), 1]];
  const PRO = [[N('QR code on tickets'), 2], [N('QR code in social posts'), 1], [N('QR code on venue signs'), 1], [N('Announcement on stage'), 1]];
  // The four scored questions, in the same order as the weights. Each one earns 0 to 5 points.
  // The last item is the organizer's optional free-text field for that question. It does not change the score.
  const QS = [
    [N('Audience fit'), N('Mostly students or young adults, and 75% or more are under 25'), N('Form: who attends and the age mix. Check photos from past events.'), 'audience_note'],
    [N('Likely mobility demand'), N('Parking is very hard and it ends after 9 pm'), N('Form: parking and end time. Check Google Maps or visit.'), 'travel_note'],
    [N('Measurable value'), N('Ticket sales data, and the QR code on tickets, posts, signs and stage'), N('The proof link before the event. QR scans after it.'), 'measure_note'],
    [N('Brand visibility'), N('Booth on the main path, stage slot, logo and a pickup point'), N('The sponsor package and the site map.'), 'brand_note']
  ];
  const NOTE_MAX = 500;
  const SHORT = [N('short notice'), N('outside the service area'), N('rival ride app sponsor'), N('too few people')];
  const DEF = { weights: [30, 25, 20, 25], review_line: 60, budget: 2000, keep_pct: 50, take_pct: 15, rides_per_rider: 2, max_off: 1.5, min_people: 500, min_weeks: 4 };
  // The organizer's home: one tab each for open requests, chats with Grab and past events.
  // The tab bar: section links, and Refresh on the right. The page has one Refresh, so it lives here.
  const REFRESH_ICON = '<svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true"><path d="M16.5 10a6.5 6.5 0 1 1-1.9-4.6M16.5 3.5v3.6h-3.6" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  const tabBar = links => '<div class="tabs"><div class="wrap"><nav aria-label="' + esc(T('Sections')) + '">' + links + '</nav><button class="btn small ghost" id="refresh" type="button" aria-label="' + esc(T('Refresh')) + '">' + REFRESH_ICON + '<span class="lbl">' + T('Refresh') + '</span></button></div></div>';
  const OTABS = [['requests', '#', N('Your requests')], ['messages', '#messages', N('Messages')], ['past', '#past', N('Past events')]];
  const TABS = ['queue', 'messages', 'all', 'organizers', 'results', 'budget', 'rules'];
  const TAB_LABEL = { queue: N('Needs a decision'), messages: N('Messages'), all: N('All requests'), organizers: N('Organizers'), results: N('Results'), budget: N('Budget'), rules: N('Scoring rules') };
  // The CSV export stays in English, so that sheets and other tools can read it the same way.
  const ST_WORD = { fund: 'Needs a decision', part: 'Needs a decision, part budget', wait: 'Needs a decision, no budget left', kit: 'Free kit and vouchers', fail: 'Free kit, failed a check', approved: 'Approved', declined: 'Declined' };
  const FIELD = {
    min_weeks: N('Weeks of notice'), min_people: N('Minimum people'), keep_pct: N('Share of the promised crowd Grab plans for (%)'),
    review_line: N('Review line (score)'), budget: N('Monthly budget ($)'), max_off: N('Max discount per ride ($)'), take_pct: N('Guests who use the link (%)'), rides_per_rider: N('Rides per guest')
  };

  const wsum = () => S.rules.weights.reduce((a, b) => a + num(b), 0) || 1;
  // The budget is per month. It is used by the approvals made since the 1st of this month, whatever the event date.
  const monthStart = () => { const d = today(); d.setDate(1); return d; };
  const spentThisMonth = () => S.reqs.filter(r => r.status === 'approved' && r.reviewed_at && new Date(r.reviewed_at) >= monthStart()).reduce((t, r) => t + num(r.approved_amount), 0);
  const monthName = () => { const d = new Date(); return LANG === 'km' && KD ? KD.months[d.getMonth()] : d.toLocaleDateString('en-GB', { month: 'long' }); };
  const pts = (list, idx) => Math.min(5, (idx || []).reduce((t, i) => t + (list[i] ? list[i][1] : 0), 0));
  function calc(r) {
    const R = S.rules;
    const proof = num(r.proof), qr = pts(PRO, r.promotion), vis = pts(VIS, r.visibility);
    // Audience fit: who attends and the age mix. Mobility: parking and end time.
    // Measurable value: proof of the crowd and how the QR code is shared. Brand visibility: what Grab gets.
    const s = [(num(r.audience) + num(r.under25)) / 2, Math.min(5, num(r.parking) + num(r.ends)), (proof + qr) / 2, vis];
    const wt = wsum();
    const p = s.map((v, i) => v / 5 * num(R.weights[i]) / wt * 100);
    const score = Math.round(p.reduce((a, b) => a + b, 0));
    const plan = num(r.people) * num(R.keep_pct) / 100;
    const riders = plan * num(R.take_pct) / 100;
    const rides = riders * num(R.rides_per_rider);
    const rideCost = r.ask_rides ? Math.round(rides * num(R.max_off)) : 0;
    const booth = Math.round(num(r.booth_fee));
    const cost = rideCost + booth;
    const dt = daysTo(r.event_date);
    const sent = r.created_at ? midnight(new Date(r.created_at)) : today();
    const notice = Math.round((parse(r.event_date) - sent) / 864e5);
    const checks = [
      [T('At least {n} weeks of notice', { n: R.min_weeks }), notice >= num(R.min_weeks) * 7, notice < 0 ? T('The date had passed when it was sent.') : T('Sent {n} days before the event.', { n: notice })],
      [T("Inside Grab's service area"), !!r.in_area, r.in_area ? T('The venue is inside.') : T('The venue is outside.')],
      [T('No rival ride app sponsor'), !r.rival_sponsor, r.rival_sponsor ? T('A rival ride app sponsors it.') : T('None listed.')],
      [T('At least {n} people after the cut', { n: fmt(R.min_people) }), plan >= num(R.min_people), T('Grab plans for {a} of {b} expected.', { a: fmt(plan), b: fmt(r.people) })]
    ];
    const fi = checks.findIndex(c => !c[1]);
    return { s, p, score, plan, riders, rides, rideCost, booth, cost, dt, checks, fi, proof, qr, vis };
  }
  function ranked(list) {
    const R = S.rules, line = num(R.review_line);
    const rows = list.map(r => ({ q: r, c: calc(r) }));
    const pass = rows.filter(x => x.c.fi < 0).sort((a, b) => b.c.score - a.c.score || a.c.dt - b.c.dt);
    const fail = rows.filter(x => x.c.fi >= 0).sort((a, b) => a.c.dt - b.c.dt);
    const budget = num(R.budget);
    const committed = spentThisMonth();
    let left = Math.max(0, budget - committed);
    for (const x of pass) {
      x.sugg = 0;
      if (x.q.status === 'approved' || x.q.status === 'declined') { x.st = x.q.status; continue; }
      if (x.c.score >= line) {
        const a = Math.min(x.c.cost, left);
        left -= a; x.sugg = a;
        x.st = a >= x.c.cost ? 'fund' : a > 0 ? 'part' : 'wait';
      } else x.st = 'kit';
    }
    for (const x of fail) { x.sugg = 0; x.st = x.q.status === 'approved' || x.q.status === 'declined' ? x.q.status : 'fail'; }
    return { rows, pass, fail, committed, budget };
  }

  /* ---------- shared pieces ---------- */
  let tt = 0;
  function toast(msg, bad) {
    if (TG) { try { TG.HapticFeedback.notificationOccurred(bad ? 'error' : 'success'); } catch (e) { /* no haptics here */ } }
    const t = $('#toast');
    t.textContent = msg;
    t.className = 'on' + (bad ? ' bad' : '');
    clearTimeout(tt);
    tt = setTimeout(() => { t.className = ''; }, 5000);
  }
  function ask(title, body, okLabel) {
    const d = $('#dlg');
    $('#dlgT').textContent = title;
    $('#dlgB').textContent = body;
    $('#dlgOk').textContent = okLabel || T('Confirm');
    $('button[value=cancel]', d).textContent = T('Cancel');
    d.returnValue = '';
    return new Promise(res => {
      d.addEventListener('close', () => res(d.returnValue === 'ok'), { once: true });
      d.showModal();
    });
  }
  function busy(btn, on, label) {
    if (!btn) return;
    if (on) { btn.dataset.label = btn.textContent; btn.textContent = label + '…'; btn.disabled = true; }
    else { btn.textContent = btn.dataset.label || btn.textContent; btn.disabled = false; }
  }
  async function copyText(t, msg) {
    try { await navigator.clipboard.writeText(t); toast(msg || T('Copied.')); }
    catch (e) { window.prompt(T('Copy this:'), t); }
  }
  const opt = (v, label, cur) => '<option value="' + esc(v) + '"' + (String(v) === String(cur) ? ' selected' : '') + '>' + esc(label) + '</option>';
  const box = (name, i, o, list) => '<label class="ck"><input type="checkbox" name="' + name + '" value="' + i + '"' + ((list || []).map(Number).includes(i) ? ' checked' : '') + '> ' + esc(T(o[0])) + '</label>';
  const rideUrl = code => location.origin + location.pathname + '?ride=' + encodeURIComponent(code);
  function qrSvg(text) {
    if (typeof window.qrcode !== 'function') return '';
    try { const qr = window.qrcode(0, 'M'); qr.addData(text); qr.make(); return qr.createSvgTag({ cellSize: 4, margin: 2, scalable: true }); }
    catch (e) { return ''; }
  }
  // The tear-off stub of an event ticket: weekday, day, month and year, and how far away the date is.
  // Screen readers get the full date once. With no date yet, the stub shows a question mark.
  function stubHtml(s, dt) {
    if (!s) return '<div class="stub"><b class="dd" aria-hidden="true">?</b></div>';
    const d = parse(s), km = LANG === 'km' && KD;
    const wd = km ? KD.days[d.getDay()] : d.toLocaleDateString('en-GB', { weekday: 'short' });
    const mo = (km ? KD.months[d.getMonth()] : d.toLocaleDateString('en-GB', { month: 'short' })) + ' ' + d.getFullYear();
    return '<div class="stub"><span class="sr">' + esc(fdate(s)) + '</span><span class="wd" aria-hidden="true">' + esc(wd) + '</span><b class="dd" aria-hidden="true">' + d.getDate() + '</b>' +
      '<span class="mo" aria-hidden="true">' + esc(mo) + '</span>' + (dt == null ? '' : '<span class="when">' + esc(when(dt)) + '</span>') + '</div>';
  }
  function scoreHtml(c) {
    const wt = wsum();
    const bars = QS.map((x, i) => {
      const m = num(S.rules.weights[i]) / wt * 100;
      return '<div class="br"><span>' + T(x[0]) + '</span><span class="mt8"><span style="width:' + (m ? c.p[i] / m * 100 : 0) + '%"></span></span><span class="v">' + T('{a} of {b}', { a: Math.round(c.p[i]), b: Math.round(m) }) + '</span></div>';
    }).join('');
    const ch = c.checks.map(k => '<li class="' + (k[1] ? 'ok' : 'no') + '"><b>' + (k[1] ? T('Pass') : T('Fail')) + '</b> ' + T('{a}. {b}', { a: esc(k[0]), b: esc(k[2]) }) + '</li>').join('');
    return '<div class="dgrid"><div><h4>' + T('Score: {n} of 100', { n: c.score }) + '</h4>' + bars + '</div><div><h4>' + T('Checks') + '</h4><ul class="checks">' + ch + '</ul></div></div>';
  }
  // The four scored questions as bars: what the ranking is based on, for a first look.
  const barsHtml = c => { const wt = wsum(); return '<div class="bars4">' + QS.map((x, i) => { const m = num(S.rules.weights[i]) / wt * 100; return '<div class="br"><span>' + T(x[0]) + '</span><span class="mt8"><span style="width:' + (m ? c.p[i] / m * 100 : 0) + '%"></span></span><span class="v">' + T('{a} of {b}', { a: Math.round(c.p[i]), b: Math.round(m) }) + '</span></div>'; }).join('') + '</div>'; };
  // A button that opens the organizer's PDF through a link that works for 10 minutes.
  const docBtn = r => '<button class="btn small" type="button" data-doc="' + esc(r.doc_path) + '">' + T('Open PDF') + '</button> <span class="meta">' + esc(r.doc_name) + '</span>';
  // Why staff approved or declined a request (staff only).
  const reasonOf = id => { const d = S.dec.find(x => x.request_id === id); return d ? d.reason : ''; };
  // This organizer's earlier requests that Grab approved, newest first.
  const pastWork = r => S.reqs.filter(x => x.organizer_id === r.organizer_id && x.id !== r.id && x.status === 'approved').sort((a, b) => String(b.event_date).localeCompare(String(a.event_date)));
  /* ---------- chat between Grab and the organizer, like Telegram: chat list on the left, open chat on the right ---------- */
  const threadOf = id => S.msgs.filter(m => m.request_id === id);
  const hasChat = r => r.status === 'approved' || threadOf(r.id).length > 0;
  const chatList = () => byLastMessage(S.reqs.filter(hasChat));
  const chatHref = id => (S.role === 'staff' ? '#grab/messages' : '#messages') + (id ? '/' + id : '');
  const initial = s => (String(s || '?').trim()[0] || '?').toUpperCase();
  const hhmm = iso => { const d = new Date(iso); return pad(d.getHours()) + ':' + pad(d.getMinutes()); };
  const isToday = iso => ymd(new Date(iso)) === ymd(new Date());
  const shortDay = iso => { const d = new Date(iso); return LANG === 'km' && KD ? d.getDate() + ' ' + KD.months[d.getMonth()] : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }); };
  const dayLabel = iso => { const d = ymd(new Date(iso)), y = new Date(); y.setDate(y.getDate() - 1); return d === ymd(new Date()) ? T('Today') : d === ymd(y) ? T('Yesterday') : fdate(d); };
  // Chats with the newest message first. Chats with no messages: next event first, then the most recent past event.
  const lastAt = r => { const ms = threadOf(r.id); return ms.length ? ms[ms.length - 1].created_at : ''; };
  const soon = r => { const d = daysTo(r.event_date); return d >= 0 ? d : 100000 - d; };
  const byLastMessage = list => list.slice().sort((a, b) => String(lastAt(b)).localeCompare(String(lastAt(a))) || soon(a) - soon(b));
  // Read state lives in this browser: the time of the last message seen in each chat.
  const seenKey = () => 'ep-seen-' + (S.user ? S.user.id : '');
  const seenMap = () => { try { return JSON.parse(localStorage.getItem(seenKey()) || '{}') || {}; } catch (e) { return {}; } };
  function markSeen(id) {
    const ms = threadOf(id);
    if (!ms.length) return;
    try { const s = seenMap(); s[id] = ms[ms.length - 1].created_at; localStorage.setItem(seenKey(), JSON.stringify(s)); } catch (e) { /* storage is blocked: chats stay unread */ }
  }
  const unreadOf = id => { const seen = String(seenMap()[id] || ''); return threadOf(id).filter(m => (!S.user || m.sender_id !== S.user.id) && String(m.created_at) > seen).length; };
  const unreadChats = () => S.reqs.filter(r => unreadOf(r.id) > 0).length;
  // A message that carries a Grab decision shows the decision on top.
  function kindTag(m) {
    if (!m.kind) return '';
    const r = S.reqs.find(x => x.id === m.request_id) || {};
    const t = m.kind === 'approve' ? ['ok', r.approved_amount != null ? T('Approved, {m}', { m: money(r.approved_amount) }) : T('Approved')]
      : m.kind === 'decline' ? ['bad', T('Declined')] : ['warn', T('Grab needs details')];
    return '<span class="chip ' + t[0] + '">' + esc(t[1]) + '</span>';
  }
  function bubble(m) {
    const mine = S.user && m.sender_id === S.user.id;
    const who = !mine && S.role === 'staff' && m.from_staff ? 'Grab, ' : '';
    return '<div class="bub' + (mine ? ' me' : '') + (m.kind ? ' dec' : '') + '">' + kindTag(m) + '<p>' + esc(m.body) + '</p><span class="bmeta">' + who + esc(hhmm(m.created_at)) + '</span></div>';
  }
  function bubblesHtml(ms) {
    if (!ms.length) return '<p class="none meta">' + T('No messages yet.') + '</p>';
    let day = '';
    return ms.map(m => { const d = dayLabel(m.created_at), sep = d !== day ? '<div class="tg-day"><span>' + esc(d) + '</span></div>' : ''; day = d; return sep + bubble(m); }).join('');
  }
  function chatItem(r, on) {
    const ms = threadOf(r.id), last = ms[ms.length - 1], n = unreadOf(r.id);
    const snip = last ? (S.user && last.sender_id === S.user.id ? T('You') + ': ' : '') + last.body : T('No messages yet.');
    return '<a class="tg-item' + (on ? ' on' : '') + '" href="' + chatHref(r.id) + '"' + (on ? ' aria-current="true"' : '') + '><span class="tg-av" aria-hidden="true">' + esc(initial(r.name)) + '</span>' +
      '<span class="tg-main"><span class="tg-top"><b class="tg-name">' + esc(r.name) + '</b>' + (last ? '<time>' + esc(isToday(last.created_at) ? hhmm(last.created_at) : shortDay(last.created_at)) + '</time>' : '') + '</span>' +
      '<span class="tg-bot"><span class="tg-snip">' + esc(snip) + '</span>' + (n ? '<span class="tg-badge" aria-label="' + esc(T('New message')) + '">' + n + '</span>' : '') + '</span></span></a>';
  }
  // The open chat: who it is with, the messages, and the box to write in.
  function chatPane(r) {
    const sub = S.role === 'staff' ? esc(orgOf(r.organizer_id).org_name || T('Unknown organizer')) : 'Grab';
    return '<section class="tg-chat" data-thread="' + esc(r.id) + '" aria-label="' + esc(r.name) + '">' +
      '<header class="tg-head"><a class="tg-back" href="' + chatHref() + '" aria-label="' + esc(T('Back')) + '">&#8249;</a><span class="tg-av" aria-hidden="true">' + esc(initial(r.name)) + '</span>' +
      '<div class="tg-title"><b>' + esc(r.name) + '</b><span class="meta">' + sub + ', ' + esc(fdate(r.event_date)) + '</span></div></header>' +
      '<div class="msgs">' + bubblesHtml(threadOf(r.id)) + '</div>' +
      '<form class="chatf" data-req="' + esc(r.id) + '" novalidate><textarea id="m-' + esc(r.id) + '" name="body" rows="1" maxlength="1000" aria-label="' + esc(T('Write a message')) + '" placeholder="' + esc(T('Write a message')) + '"></textarea>' +
      '<button class="btn main" type="submit">' + T('Send') + '</button></form></section>';
  }
  // The whole chat screen. Opening a chat marks it as seen before the list and the tab count are drawn.
  function chatsHtml(openId, empty) {
    const list = chatList(), open = list.find(r => r.id === openId);
    if (open) markSeen(open.id);
    return '<div class="tg' + (open ? ' open' : '') + '"><nav class="tg-list" aria-label="' + esc(T('Messages')) + '">' +
      (list.length ? list.map(r => chatItem(r, open && r.id === open.id)).join('') : '<p class="meta tg-none">' + empty + '</p>') + '</nav>' +
      (open ? chatPane(open) : '<div class="tg-chat tg-pick"><p class="meta">' + T('Select a chat') + '</p></div>') + '</div>';
  }
  // After the chat screen is drawn: show the newest message and, on a computer, put the cursor in the box.
  function chatReady() {
    const box = $('.tg-chat .msgs');
    if (box) box.scrollTop = box.scrollHeight;
    const ta = $('.tg-chat textarea');
    if (ta && window.matchMedia && matchMedia('(pointer: fine)').matches) ta.focus();
  }
  function updateChatBadge() {
    const a = $('.tabs a[href="' + chatHref() + '"]');
    if (!a) return;
    const n = unreadChats();
    let c = $('.count', a);
    if (!n) { if (c) c.remove(); return; }
    if (!c) { a.insertAdjacentHTML('beforeend', ' <span class="count"></span>'); c = $('.count', a); }
    c.textContent = n;
  }
  // A new message, from live updates or from this user's own send.
  function gotMsg(m) {
    if (!m || !m.id || S.msgs.some(x => x.id === m.id)) return;
    S.msgs.push(m);
    const box = $('.tg-chat[data-thread="' + m.request_id + '"] .msgs');
    if (box) { box.innerHTML = bubblesHtml(threadOf(m.request_id)); box.scrollTop = box.scrollHeight; if (!document.hidden) markSeen(m.request_id); }
    const list = $('.tg-list');
    if (list) { const openId = box ? m.request_id : null; list.innerHTML = chatList().map(r => chatItem(r, r.id === openId)).join(''); }
    updateChatBadge();
    if ((!S.user || m.sender_id !== S.user.id) && (!box || document.hidden)) toast(T('New message'));
  }
  // Live updates. If they fail, Refresh still loads new messages.
  function listen() {
    if (S.chan || typeof sb.channel !== 'function') return;
    try {
      S.chan = sb.channel('messages-' + S.user.id)
        .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages' }, p => gotMsg(p && p.new))
        .subscribe();
    } catch (e) { S.chan = null; }
  }
  // Facts about a request for Grab staff, as a two-column table of label and value. Values come in already escaped.
  const kvHtml = rows => '<table class="kv"><tbody>' + rows.filter(Boolean).map(x => '<tr><th scope="row">' + x[0] + '</th><td>' + x[1] + '</td></tr>').join('') + '</tbody></table>';
  // The organizer's own words for each question, one row each. They do not change the score.
  const noteRows = r => QS.filter(x => r[x[3]]).map(x => [T(x[0]), esc(r[x[3]])]);
  const asks = r => joinList([r.ask_rides ? T('ride discounts') : '', num(r.booth_fee) > 0 ? T('booth fee {m}', { m: money(r.booth_fee) }) : '', r.ask_app ? T('promotion in the Grab app') : ''].filter(Boolean)) || T('nothing specific');

  /* ---------- data ---------- */
  async function loadAll() {
    const [rules, reqs] = await Promise.all([
      q(sb.from('rules').select('*').eq('id', 1).single()),
      q(sb.from('requests').select('*').order('event_date', { ascending: true }))
    ]);
    S.rules = rules;
    const wts = (rules.weights || []).map(Number);
    // An old rules row has 6 weights. Use the defaults until the row has one weight per question.
    S.rules.weights = wts.length === QS.length ? wts : DEF.weights.slice();
    S.reqs = reqs || [];
    // Chat messages. If they fail to load, the rest of the app still works.
    try { S.msgs = (await q(sb.from('messages').select('*').order('created_at', { ascending: true }))) || []; } catch (e) { S.msgs = []; }
    if (S.role === 'staff') {
      S.orgs = await q(sb.from('organizers').select('*').order('org_name'));
      // Why staff approved or declined. Staff only. The app still works if this fails to load.
      try { S.dec = (await q(sb.from('decisions').select('*'))) || []; } catch (e) { S.dec = []; }
    }
    if (S.role === 'organizer') S.me = await q(sb.from('organizers').select('*').eq('id', S.user.id).single());
    S.loadedAt = Date.now();
  }

  async function boot() {
    S.ready = false;
    if (RIDE) { drawBar(); S.ready = true; return renderRide(RIDE); }
    if (PORTAL && !TG) return openPortal();
    let session = null;
    try { session = (await sb.auth.getSession()).data.session; } catch (e) { session = null; }
    if (TG) {
      // Inside Telegram, Telegram says who this is, and the tma function turns that into a sign-in.
      S.user = null; // so a sign-out here does not start another boot
      app.innerHTML = loadingHtml(N('Opening Event Partner.'));
      const r = await tmaCall('signin');
      const cannot = () => { S.role = 'error'; S.err = new Error(N('Event Partner could not sign you in. Close it and open it again from the bot.')); drawBar(); S.ready = true; drawError(); };
      if (r.state === 'approved') {
        if (!session || session.user.id !== r.user) {
          if (session) await sb.auth.signOut({ scope: 'local' });
          const v = await sb.auth.verifyOtp({ token_hash: r.token_hash, type: 'email' });
          session = v.error ? null : v.data.session;
        }
        if (!session) return cannot();
        S.tgNew = null;
      } else if (r.state === 'new') {
        // Someone Telegram does not know yet gets the sign-up form. A person who just signed in with email stays in.
        if (session && !S.tgEmail) { await sb.auth.signOut({ scope: 'local' }); session = null; }
        S.tgNew = r;
      } else return cannot();
    }
    S.user = session ? session.user : null;
    S.staff = null; S.me = null; S.role = null; S.reqs = []; S.orgs = []; S.msgs = []; S.open.clear(); S.err = null;
    if (S.chan) { try { sb.removeChannel(S.chan); } catch (e) { /* already closed */ } S.chan = null; }
    if (!S.user) { drawBar(); S.ready = true; loadBot(); return route(); }
    S.notice = '';
    app.innerHTML = loadingHtml(N('Loading your workspace.'));
    try {
      S.staff = await q(sb.from('staff').select('*').eq('user_id', S.user.id).maybeSingle());
      if (!S.staff) S.me = await q(sb.from('organizers').select('*').eq('id', S.user.id).maybeSingle());
      const role = S.staff ? 'staff' : S.me ? 'organizer' : 'none';
      S.role = role;
      if (role !== 'none') { await loadAll(); listen(); }
      drawBar();
      S.ready = true;
      route();
      // An organizer who joined through Telegram, in a browser: check that this device is still one they confirmed.
      S.device = null;
      S.deviceCheck = role === 'organizer' && madeInTelegram() && !TG ? checkDevice() : null;
    } catch (e) {
      S.role = 'error';
      S.err = e;
      drawBar();
      S.ready = true;
      drawError();
    }
  }
  function drawError() {
    app.innerHTML = '<section class="band"><div class="wrap narrow"><h1>' + T('Something went wrong') + '</h1><p class="meta">' + esc(friendly(S.err)) + '</p><div class="row-end"><button class="btn main" id="retry" type="button">' + T('Try again') + '</button></div></div></section>';
    $('#retry').onclick = boot;
  }

  function drawBar() {
    if (!S.user) { who.innerHTML = ''; return; }
    const name = S.staff ? S.staff.display_name : S.me ? S.me.org_name : S.user.email;
    const role = S.staff ? T('Grab staff') : S.me ? T('Organizer') : '';
    who.innerHTML = '<span class="whoname">' + esc(name) + '</span>' + (role ? '<span class="chip role">' + role + '</span>' : '') + '<button class="btn small ghost" id="out" type="button">' + T('Sign out') + '</button>';
    $('#out').onclick = async ev => { ev.currentTarget.disabled = true; await sb.auth.signOut(); history.replaceState(null, '', location.pathname); boot(); };
  }

  function route() {
    routeView();
    syncBack();
  }
  function routeView() {
    if (RIDE) return;
    const h = decodeURIComponent(location.hash.slice(1));
    // Signed out inside Telegram: the sign-up form, or email sign-in for Grab staff.
    if (!S.user && TG) return h === 'signin' ? renderAuth('signin') : renderTgJoin();
    // Signed out in a browser: the Telegram join panel on the home page, the email form for #signin and for links into the app.
    if (!S.user) return renderAuth(S.notice || ['', 'join', 'signup'].includes(h) ? 'join' : 'signin');
    if (!S.role || S.role === 'error') return;
    if (S.role === 'staff') { const p = (h.startsWith('grab/') ? h.slice(5) : 'queue').split('/'); return renderStaff(TABS.includes(p[0]) ? p[0] : 'queue', p[1] || null); }
    if (S.role === 'organizer') {
      if (h === 'new') return renderForm(null);
      if (h.startsWith('edit/')) return renderForm(h.slice(5));
      if (h === 'profile') return renderProfile();
      const p = h.split('/');
      return renderOrganizer(p[0] === 'messages' || p[0] === 'past' ? p[0] : 'requests', p[0] === 'messages' ? p[1] || null : null);
    }
    app.innerHTML = '<section class="band"><div class="wrap narrow"><h1>' + T('No organizer profile') + '</h1><p class="meta">' + T('This account has no organizer profile. Sign out, then join through our Telegram bot, or ask Grab staff for access.') + '</p></div></section>';
  }

  /* ---------- organizers who join through Telegram ---------- */
  // Each browser has a random key. The organizer confirms a new key in Telegram once, then it is trusted for 30 days.
  let DEVICE_KEY = '';
  function deviceKey() {
    if (DEVICE_KEY) return DEVICE_KEY;
    let k = '';
    try { k = localStorage.getItem('ep-device') || ''; } catch (e) { /* storage is blocked */ }
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(k)) {
      const b = crypto.getRandomValues(new Uint8Array(16));
      b[6] = (b[6] & 15) | 64; b[8] = (b[8] & 63) | 128;
      const h = [...b].map(x => x.toString(16).padStart(2, '0')).join('');
      k = h.slice(0, 8) + '-' + h.slice(8, 12) + '-' + h.slice(12, 16) + '-' + h.slice(16, 20) + '-' + h.slice(20);
      try { localStorage.setItem('ep-device', k); } catch (e) { /* this browser asks again next time */ }
    }
    DEVICE_KEY = k;
    return k;
  }
  // The name the owner sees in Telegram and in their device list, such as "Chrome on Mac".
  function deviceLabel() {
    const u = navigator.userAgent || '';
    const os = /iPhone/.test(u) ? 'iPhone' : /iPad/.test(u) ? 'iPad' : /Android/.test(u) ? 'Android' : /Macintosh|Mac OS X/.test(u) ? 'Mac'
      : /Windows/.test(u) ? 'Windows' : /CrOS/.test(u) ? 'Chromebook' : /Linux/i.test(u) ? 'Linux' : '';
    const br = /Telegram/i.test(u) ? 'Telegram' : /Edg\//.test(u) ? 'Edge' : /OPR\//.test(u) ? 'Opera' : /Firefox\/|FxiOS/.test(u) ? 'Firefox'
      : /SamsungBrowser/.test(u) ? 'Samsung Internet' : /Chrome\/|CriOS/.test(u) ? 'Chrome' : /Safari\//.test(u) ? 'Safari' : 'Browser';
    return (os ? br + ' on ' + os : br).slice(0, 80);
  }
  async function portalCall(action, body) {
    const { data, error } = await sb.functions.invoke('portal', { body: Object.assign({ action }, body) });
    if (!error) return data;
    try { const j = await error.context.json(); if (j) return j; } catch (e) { /* no answer from the server */ }
    throw error;
  }
  // The bot's username, for the "Open the Telegram bot" buttons. Empty until the bot is set up.
  async function loadBot() {
    if (S.bot !== undefined) return;
    S.bot = null;
    let v = '';
    try { const r = await q(sb.from('app_settings').select('value').eq('key', 'bot_username').maybeSingle()); v = r ? String(r.value || '').replace(/^@/, '') : ''; } catch (e) { v = ''; }
    S.bot = /^[A-Za-z0-9_]{5,32}$/.test(v) ? v : '';
    if (!S.user && S.ready) redraw();
  }
  const botUrl = start => 'https://t.me/' + S.bot + (start ? '?start=' + start : '');
  // Signs this tab out if the device is no longer trusted, or if the owner removed it.
  async function checkDevice() {
    let r = null;
    try { r = await portalCall('check', { device_key: deviceKey() }); } catch (e) { return; }
    if (!r || typeof r.ok !== 'boolean') return;
    if (r.ok) { S.device = r.device || null; return; }
    S.notice = r.reason === 'expired' ? N('Your 30 days on this device are over. Open your link from the bot to sign in again.')
      : N('This device was signed out. Open your link from the bot to sign in again.');
    history.replaceState(null, '', location.pathname);
    try { await sb.auth.signOut({ scope: 'local' }); } catch (e) { /* the session has ended already */ }
  }

  // The page behind the organizer's link: a trusted device goes straight in, a new one waits for Confirm in Telegram.
  let PV = null; // { state, request, secret, until } while this tab opens the portal
  let pvPoll = 0, pvTick = 0;
  async function openPortal() {
    S.ready = true;
    drawBar();
    loadBot();
    PV = { state: 'checking' };
    drawPortal();
    let r = null;
    try { r = await portalCall('start', { code: PORTAL, device_key: deviceKey(), label: deviceLabel() }); } catch (e) { r = { state: 'error' }; }
    portalState(r);
  }
  function portalState(r) {
    clearTimeout(pvPoll);
    const st = (r && r.state) || 'error';
    if (st === 'approved') { finishPortal(r); return; }
    if (st === 'pending') {
      PV = { state: 'pending', request: r.request || PV.request, secret: r.secret || PV.secret, until: Date.now() + Math.max(0, num(r.wait)) * 1000 };
      if (!$('#pv-left')) drawPortal();
      pvPoll = setTimeout(pollPortal, 2000);
      return;
    }
    PV = { state: st };
    drawPortal();
  }
  async function pollPortal() {
    if (!PV || PV.state !== 'pending') return;
    let r = null;
    try { r = await portalCall('poll', { request: PV.request, secret: PV.secret, device_key: deviceKey() }); }
    catch (e) { pvPoll = setTimeout(pollPortal, 4000); return; } // the connection dropped: keep waiting
    portalState(r);
  }
  async function finishPortal(r) {
    PV = { state: 'signing' };
    drawPortal();
    try {
      const cur = (await sb.auth.getSession()).data.session;
      if (!cur || cur.user.id !== r.user) {
        if (cur) await sb.auth.signOut({ scope: 'local' });
        const { error } = await sb.auth.verifyOtp({ token_hash: r.token_hash, type: 'email' });
        if (error) throw error;
      }
    } catch (e) { PV = { state: 'error' }; drawPortal(); return; }
    PORTAL = null; PV = null;
    try { sessionStorage.removeItem('ep-portal'); } catch (e) { /* nothing was stored */ }
    boot();
  }
  const clock = ms => { const t = Math.max(0, Math.ceil(ms / 1000)); return Math.floor(t / 60) + ':' + pad(t % 60); };
  const PV_TEXT = {
    pending: [N('Confirm in Telegram'), N('We sent a message to your Telegram. Tap Confirm there to open your portal on this device.')],
    expired: [N('Nobody confirmed'), N('The request ended after 2 minutes. Try again, then tap Confirm in Telegram.')],
    used: [N('Nobody confirmed'), N('The request ended after 2 minutes. Try again, then tap Confirm in Telegram.')],
    denied: [N('Not confirmed'), N('The owner of this portal tapped Not me, so this device stays out. If that was a mistake, send /newlink to the bot and open the new link.')],
    blocked: [N('This device is blocked'), N('The owner of this portal blocked this device. If it is yours, send /newlink to the bot and open the new link.')],
    locked: [N('Too many tries'), N('This link is paused for an hour after 3 tries that nobody confirmed. If it is your link, send /newlink to the bot to get a new one.')],
    busy: [N('Too many tries'), N('Other devices are waiting for a Confirm. Try again in 2 minutes.')],
    invalid: [N('This link does not work'), N('It may be an old link. Send /link to the bot to get your current one.')],
    unreachable: [N('Telegram did not get the message'), N('Check that you did not block the bot, then try again.')],
    error: [N('Something went wrong'), N('Try again in a minute.')]
  };
  function drawPortal() {
    clearInterval(pvTick);
    if (!PV) return;
    const st = PV.state;
    if (st === 'checking' || st === 'signing') { app.innerHTML = loadingHtml(st === 'checking' ? N('Opening your portal.') : N('Signing you in.')); return; }
    const t = PV_TEXT[st] || PV_TEXT.error, wait = st === 'pending';
    const again = ['expired', 'used', 'busy', 'unreachable', 'error'].includes(st);
    const bot = S.bot ? '<a class="btn' + (again || wait ? '' : ' main') + ' big" href="' + esc(botUrl()) + '" rel="noopener">' + T('Open the Telegram bot') + '</a>' : '';
    app.innerHTML = `<section class="band ride portal"><div class="wrap"><article class="card ride-card" data-state="${esc(st)}">
  <h1>${T(t[0])}</h1>
  <p class="meta">${T(t[1])}</p>
  <div class="perf" aria-hidden="true"></div>
  ${wait ? '<div class="offer"><b class="num" id="pv-left">' + clock(PV.until - Date.now()) + '</b><span>' + T('left to confirm. Keep this page open.') + '</span></div>' : ''}
  <p class="dev">${T('This device: {d}', { d: '<b>' + esc(deviceLabel()) + '</b>' })}</p>
  ${again ? '<button class="btn main big" type="button" id="pv-again">' + T('Try again') + '</button>' : ''}
  ${bot}
  <p class="fine">${T('Only the owner of this portal can confirm a new device. Each confirmed device stays signed in for 30 days.')}</p>
</article></div></section>`;
    if (again) $('#pv-again').onclick = openPortal;
    if (wait) pvTick = setInterval(() => { const el = $('#pv-left'); if (!el || !PV || PV.state !== 'pending') { clearInterval(pvTick); return; } el.textContent = clock(PV.until - Date.now()); }, 1000);
  }

  /* ---------- the Telegram Mini App ---------- */
  const madeInTelegram = () => /@telegram\.example\.com$/.test((S.user && S.user.email) || '');
  const tgAtLeast = v => { try { return !!TG && TG.isVersionAtLeast(v); } catch (e) { return false; } };
  function initTelegram() {
    const W = window.Telegram && window.Telegram.WebApp;
    if (!W || !W.initData) return;
    TG = W;
    document.documentElement.classList.add('tma');
    try { TG.ready(); TG.expand(); } catch (e) { /* an older Telegram */ }
    try { if (tgAtLeast('6.9')) { TG.setHeaderColor('#FFFFFF'); TG.setBackgroundColor('#FFFFFF'); } } catch (e) { /* keeps Telegram's colors */ }
    try { if (tgAtLeast('7.10')) TG.setBottomBarColor('#FFFFFF'); } catch (e) { /* keeps Telegram's colors */ }
    // Long forms scroll. A swipe down should scroll them, not close the app.
    try { if (tgAtLeast('7.7')) TG.disableVerticalSwipes(); } catch (e) { /* an older Telegram */ }
    try { TG.BackButton.onClick(goBack); } catch (e) { /* an older Telegram */ }
    // The first time, the app speaks the language Telegram uses.
    let saved = null;
    try { saved = localStorage.getItem('ep-lang'); } catch (e) { /* storage is blocked */ }
    const code = TG.initDataUnsafe && TG.initDataUnsafe.user && TG.initDataUnsafe.user.language_code;
    if (!saved && code) { LANG = /^km/i.test(code) ? 'km' : 'en'; drawLang(); }
    // Telegram's launch data sits in the address, where this app keeps the page it shows. The bot's buttons say
    // which page to open with ?go=, for example ?go=messages/<id>.
    const go = new URLSearchParams(location.search).get('go') || '';
    history.replaceState(null, '', location.pathname + (/^[\w/-]{1,80}$/.test(go) ? '#' + go : ''));
  }
  async function tmaCall(action, body) {
    try {
      const { data, error } = await sb.functions.invoke('tma', { body: Object.assign({ action, init: TG.initData }, body || {}) });
      if (!error) return data || { state: 'error' };
      try { const j = await error.context.json(); if (j) return j; } catch (e) { /* no answer from the server */ }
    } catch (e) { /* no connection */ }
    return { state: 'error' };
  }
  // Telegram's back button: shown on pages inside a section, and it goes up one level.
  const backTo = h => /^(new|profile|signin|edit\/.+)$/.test(h) ? '' : /^messages\/.+/.test(h) ? 'messages' : /^grab\/messages\/.+/.test(h) ? 'grab/messages' : null;
  function syncBack() {
    if (!TG) return;
    const h = decodeURIComponent(location.hash.slice(1));
    try { if (backTo(h) === null) TG.BackButton.hide(); else TG.BackButton.show(); } catch (e) { /* an older Telegram */ }
    // Ask before Telegram closes a form someone is filling in.
    try { if (/^(new|edit\/.+)$/.test(h)) TG.enableClosingConfirmation(); else TG.disableClosingConfirmation(); } catch (e) { /* an older Telegram */ }
  }
  function goBack() { location.hash = backTo(decodeURIComponent(location.hash.slice(1))) || ''; }

  // A new organizer sets up their account inside Telegram. Telegram already says who they are.
  function renderTgJoin() {
    const name = (S.tgNew && S.tgNew.name) || '';
    const share = tgAtLeast('6.9') ? '<button class="btn small" type="button" id="tg-share">' + T('Use my Telegram number') + '</button>' : '';
    app.innerHTML = `<section class="band tma-join"><div class="wrap">
  <h1>${T('Ask Grab to support your event')}</h1>
  <p class="lede">${T('Set up your organizer account. You only do this once.')}</p>
  <form id="fTg" class="card" novalidate>
    <div class="f"><label for="tg-org">${T('Organization name')}</label><input id="tg-org" autocomplete="organization" maxlength="120"></div>
    <div class="f"><label for="tg-name">${T('Contact person')}</label><input id="tg-name" autocomplete="name" maxlength="120" value="${esc(name)}"></div>
    <div class="f"><label for="tg-phone">${T('Phone')}</label><div class="phone-row"><input id="tg-phone" type="tel" autocomplete="tel" maxlength="40">${share}</div></div>
    <p class="err" id="err" role="alert"></p>
    <button class="btn main big" type="submit">${T('Create my account')}</button>
  </form>
  <p class="small tma-alt"><a href="#signin">${T('Grab staff, or joined with email before? Sign in with email.')}</a></p>
</div></section>`;
    const err = $('#err');
    if ($('#tg-share')) $('#tg-share').onclick = () => {
      try {
        TG.requestContact((ok, res) => {
          const p = ok && res && res.responseUnsafe && res.responseUnsafe.contact && res.responseUnsafe.contact.phone_number;
          if (p) { $('#tg-phone').value = (/^\+/.test(p) ? '' : '+') + p; err.textContent = ''; }
        });
      } catch (e) { /* an older Telegram: type the number */ }
    };
    $('#fTg').addEventListener('submit', async ev => {
      ev.preventDefault();
      const btn = $('button[type=submit]', ev.currentTarget);
      const body = { org_name: $('#tg-org').value.trim(), contact_name: $('#tg-name').value.trim(), phone: $('#tg-phone').value.trim() };
      const bad = body.org_name.length < 2 ? ['tg-org', T('Enter the name of your organization.')]
        : body.contact_name.length < 2 ? ['tg-name', T('Enter the name of the contact person.')]
        : !/^\+?[\d\s\-().]{6,20}$/.test(body.phone) ? ['tg-phone', T('Enter your phone number.')] : null;
      if (bad) { err.textContent = bad[1]; $('#' + bad[0]).focus(); return; }
      err.textContent = '';
      busy(btn, true, T('Creating your account'));
      const r = await tmaCall('register', body);
      if (r.state === 'approved') {
        const v = await sb.auth.verifyOtp({ token_hash: r.token_hash, type: 'email' });
        if (!v.error) { S.tgNew = null; toast(T('Welcome. Your organizer account is ready.')); boot(); return; }
      }
      busy(btn, false);
      err.textContent = r.state === 'bad' ? T('Check your answers and try again.') : T('The account could not be created. Try again.');
    });
  }

  /* ---------- sign in ---------- */
  // Organizers join through the Telegram bot, which sends each one a private portal link.
  // Grab staff, and organizers who joined by email before, sign in with email and password.
  function renderAuth(mode) {
    const email = mode === 'signin';
    if (TG) {
      app.innerHTML = `<section class="band tma-join"><div class="wrap">
  <h1>${T('Sign in with email')}</h1>
  <p class="lede">${T('For Grab staff, and organizers who joined with email. You do this once: next time, Telegram signs you in.')}</p>
  <form id="fIn" class="card" novalidate>
    <div class="f"><label for="in-email">${T('Email')}</label><input id="in-email" type="email" autocomplete="email" required></div>
    <div class="f"><label for="in-pw">${T('Password')}</label><input id="in-pw" type="password" autocomplete="current-password" required></div>
    <p class="err" id="err" role="alert"></p>
    <button class="btn main big" type="submit">${T('Sign in')}</button>
  </form>
  <p class="small tma-alt"><a href="#join">${T('New organizer? Set up your account.')}</a></p>
</div></section>`;
    }
    const botBtn = S.bot ? '<a class="btn main big" href="' + esc(botUrl('join')) + '" rel="noopener">' + T('Open the Telegram bot') + '</a>'
      : '<span class="btn main big" aria-disabled="true">' + T('Open the Telegram bot') + '</span>' + (S.bot === '' ? '<p class="small">' + T('The bot is being set up. Check back soon.') + '</p>' : '');
    const panel = email ? `
      <form id="fIn" novalidate>
        <div class="f"><label for="in-email">${T('Email')}</label><input id="in-email" type="email" autocomplete="email" required></div>
        <div class="f"><label for="in-pw">${T('Password')}</label><input id="in-pw" type="password" autocomplete="current-password" required></div>
        <p class="err" id="err" role="alert"></p>
        <button class="btn main big" type="submit">${T('Sign in')}</button>
        <p class="small">${T('For Grab staff, and organizers who joined with email. Grab staff accounts are set up by an admin.')}</p>
      </form>` : `
      <div class="join">
        ${S.notice ? '<p class="notice" role="status">' + T(S.notice) + '</p>' : ''}
        <p class="join-lede">${T('Organizers sign in with Telegram. Our bot asks three questions, then sends you a private link to your portal.')}</p>
        ${botBtn}
        <p class="small">${T('Joined already? Open your link from the bot, or send /link to get it again.')}</p>
      </div>`;
    // A sample ticket shows what organizers get: their event, where it stands, and the steps ahead.
    const sample = '<div class="card ticket sample" data-tone="warn" aria-hidden="true">' + stubHtml(inDays(42), 42) + '<div class="tbody"><div class="req-top"><h3>' + T('Your event') + '</h3><span class="chip warn">' + T('In Grab review') + '</span></div>' +
      timeline({ step: 2 }) + '</div></div>';
    if (!TG) app.innerHTML = `
<section class="band hero"><div class="wrap hero-grid">
  <div class="hero-copy">
    <h1>${T('Ask Grab to support your event')}</h1>
    <p class="lede">${T("Send your event once. You get an answer right away, and the best fits go to Grab's weekly review.")}</p>
  </div>
  <div class="hero-more">
    ${sample}
    <ol class="mini-steps">
      <li><span>${T('<b>Send your event</b> in about five minutes.')}</span></li>
      <li><span>${T('<b>See your result at once:</b> the free kit, ride vouchers, or Grab review.')}</span></li>
      <li><span>${T('<b>Share your QR code</b> so your guests ride with a discount.')}</span></li>
    </ol>
    <p class="note">${T('Grab supports events in kind, never with cash. Event Partner is not an official Grab service.')}</p>
  </div>
  <div class="card auth">
    <nav class="seg" aria-label="${esc(T('Account'))}">
      <a href="#join" class="${email ? '' : 'on'}"${email ? '' : ' aria-current="page"'}>${T('Organizers')}</a>
      <a href="#signin" class="${email ? 'on' : ''}"${email ? ' aria-current="page"' : ''}>${T('Sign in with email')}</a>
    </nav>
    ${panel}
  </div>
</div></section>`;
    if (!email) return;
    const err = $('#err');
    $('#fIn').addEventListener('submit', async ev => {
      ev.preventDefault();
      const btn = $('button[type=submit]', ev.currentTarget);
      const mail = $('#in-email').value.trim(), password = $('#in-pw').value;
      if (!mail || !password) { err.textContent = T('Enter your email and password.'); return; }
      err.textContent = '';
      busy(btn, true, T('Signing in'));
      const { error } = await sb.auth.signInWithPassword({ email: mail, password });
      if (error) { busy(btn, false); err.textContent = /invalid/i.test(error.message) ? T('The email or password is not right.') : friendly(error); return; }
      if (location.hash === '#signin') history.replaceState(null, '', location.pathname);
      // Inside Telegram: link this Telegram account, so next time the Mini App signs this person in by itself.
      if (TG) { const l = await tmaCall('link'); S.tgEmail = !(l && l.ok); }
      boot();
    });
  }

  /* ---------- organizer ---------- */
  function stage(r, c) {
    const line = num(S.rules.review_line);
    if (r.status === 'declined') return { label: T('Declined'), tone: 'bad', step: 3 };
    if (r.status === 'approved') {
      if (c.dt < 0) return r.result_rides != null ? { label: T('Finished, results in'), tone: 'ok', step: 4 } : { label: T('Finished'), tone: 'ok', step: 3 };
      return { label: T('Approved'), tone: 'ok', step: 3 };
    }
    if (c.fi >= 0) return { label: T('Free kit'), tone: 'muted', step: 3, skip: true };
    if (c.score < line) return { label: T('Free kit and vouchers'), tone: 'muted', step: 3, skip: true };
    if (r.status === 'info') return { label: T('Grab needs details'), tone: 'warn', step: 2 };
    return { label: T('In Grab review'), tone: 'warn', step: 2 };
  }
  // The four steps of a request. The first one shows the day it was sent, when there is one.
  function timeline(sg, sentAt) {
    const names = [sentAt ? T('Sent {d}', { d: esc(shortDay(sentAt)) }) : T('Sent'), T('Checked'), sg.skip ? T('No review needed') : T('Grab decision'), T('Results')];
    return '<ol class="tl" aria-label="' + esc(T('Progress')) + '">' + names.map((n, i) => '<li class="' + (i < sg.step ? 'done' : i === sg.step ? 'now' : '') + '">' + n + '</li>').join('') + '</ol>';
  }
  function levelHtml(r, c) {
    const line = num(S.rules.review_line);
    if (r.status === 'approved') {
      const R = S.rules, items = [];
      if (r.ask_rides) items.push(T('Ride discounts: up to {off} off each ride, {n} rides per guest, to and from the venue on the event day.', { off: '$' + num(R.max_off).toFixed(2), n: num(R.rides_per_rider) }));
      if (num(r.booth_fee) > 0) items.push(T('Booth: Grab pays the booth fee, up to {m}.', { m: money(r.booth_fee) }));
      if (r.ask_app) items.push(T('Promotion of your event in the Grab app.'));
      return '<div class="level"><p><b>' + T('Approved: up to {m} in support.', { m: money(r.approved_amount) }) + '</b></p>' + (items.length ? '<ul class="pkg">' + items.map(i => '<li>' + esc(i) + '</li>').join('') + '</ul>' : '') + '</div>';
    }
    if (r.status === 'declined') return '<p class="level">' + T("Grab can't fund this event this time. Your free kit below still works.") + '</p>';
    if (c.fi >= 0) return '<p class="level">' + T('This request did not pass one check: <b>{c}</b>. You still get the free kit: a ride link, a QR code and a poster. You can also buy ride vouchers for your guests.', { c: esc(T(SHORT[c.fi])) }) + '</p>';
    // Organizers see the outcome, never the score or the points.
    if (c.score < line) return '<p class="level">' + T('Not selected for Grab review this time. You get the free kit, and you can buy ride vouchers for your guests.') + '</p>';
    if (r.status === 'info') return '<p class="level">' + T('Grab needs more details. Reply in Messages, or edit your request and send it again.') + '</p>';
    return '<p class="level">' + T('Grab reviews requests every week.') + '</p>';
  }
  // Advice for an open request, without points. Each tip shows only when that answer can still improve.
  function tipsHtml(c) {
    const out = [];
    if (c.proof < 5) out.push(T('Add ticket sales data or a registration list.'));
    if (c.vis < 5) out.push(T('Give Grab more visibility, such as a booth on the main walking path or a stage mention.'));
    if (c.qr < 5) out.push(T('Share the Grab QR code on tickets, posts and signs.'));
    return out.length ? '<details class="more"><summary>' + T('How to make your request stronger') + '</summary><ul class="tips">' + out.map(t => '<li>' + t + '</li>').join('') + '</ul></details>' : '';
  }
  function kitHtml(r) {
    const url = rideUrl(r.code), svg = qrSvg(url);
    const disc = r.status === 'approved' && r.ask_rides;
    return '<div class="kit"><div class="qr">' + (svg || '<span class="small">' + T('QR code unavailable') + '</span>') + '</div><div><b>' + T('Your ride link and QR code') + '</b>' +
      '<p class="small">' + (disc ? T('Put it on tickets, posts and signs. Guests open it to ride with Grab with your discount.') : T('Put it on tickets, posts and signs. Guests open it to ride with Grab.')) + '</p><code>' + esc(url) + '</code>' +
      '<div class="btns"><button class="btn small" type="button" data-copy="' + esc(url) + '">' + T('Copy link') + '</button><button class="btn small" type="button" data-poster="' + esc(r.id) + '">' + T('Print poster') + '</button><a class="btn small" href="' + esc(url) + '" target="_blank" rel="noopener">' + T('Open') + '</a></div></div></div>';
  }
  function resultsHtml(r) {
    if (r.result_rides == null) return '';
    return '<div class="res"><div><b>' + fmt(r.result_rides) + '</b><span>' + T('rides') + '</span></div><div><b>' + fmt(r.result_new_users) + '</b><span>' + T('new Grab users') + '</span></div><div><b>' + money(r.result_spent) + '</b><span>' + T('Grab spent') + '</span></div></div>';
  }
  // One request as a ticket: the date on the stub, then the name, where it stands, and what the organizer can do.
  function orgCard(x) {
    const r = x.q, c = x.c, sg = stage(r, c), open = ['submitted', 'info'].includes(r.status);
    const acts = (open ? '<a class="btn" href="#edit/' + esc(r.id) + '">' + T('Edit') + '</a><button class="btn danger" type="button" data-withdraw="' + esc(r.id) + '">' + T('Withdraw') + '</button>' : '') +
      (hasChat(r) ? '<a class="btn soft" href="#messages/' + esc(r.id) + '">' + T('Message Grab') + '</a>' : '');
    return '<article class="card req ticket" data-tone="' + sg.tone + '">' + stubHtml(r.event_date, c.dt) + '<div class="tbody">' +
      '<div class="req-top"><div><h3>' + esc(r.name) + '</h3><p class="meta">' + esc(r.venue || T('Venue not given')) + '</p></div><span class="chip ' + sg.tone + '">' + esc(sg.label) + '</span></div>' +
      timeline(sg, r.created_at) +
      (r.decision_note ? '<p class="msg"><b>' + T('Message from Grab:') + '</b> ' + esc(r.decision_note) + '</p>' : '') +
      levelHtml(r, c) + resultsHtml(r) +
      (r.doc_path ? '<div class="doc"><span>' + T('Attached: {f}', { f: esc(r.doc_name) }) + '</span><button class="btn small" type="button" data-doc="' + esc(r.doc_path) + '">' + T('Open PDF') + '</button></div>' : '') +
      (c.dt >= 0 ? kitHtml(r) : '') +
      (open ? tipsHtml(c) : '') +
      (acts ? '<div class="row-end">' + acts + '</div>' : '') +
      '</div></article>';
  }
  function renderOrganizer(tab, chatId) {
    const me = S.me;
    const rows = S.reqs.map(r => ({ q: r, c: calc(r) }));
    // Open requests: the newest one first, so a request you just sent is at the top.
    const sentAt = x => new Date(x.q.created_at || 0).getTime();
    const upcoming = rows.filter(x => x.c.dt >= 0).sort((a, b) => sentAt(b) - sentAt(a) || a.c.dt - b.c.dt);
    const past = rows.filter(x => x.c.dt < 0).sort((a, b) => b.c.dt - a.c.dt);
    // The tab already names the list, so the heading is for screen readers only.
    const head = h => '<h2 class="sr">' + h + '</h2>';
    const body = tab === 'messages'
      ? head(T('Messages')) + chatsHtml(chatId, T('Chat opens when Grab replies to a request.'))
      : tab === 'past'
      ? head(T('Past events')) + (past.length ? '<div class="cards">' + past.map(orgCard).join('') + '</div>' : '<div class="empty">' + T('No past events yet.') + '</div>')
      : head(T('Your requests')) + (upcoming.length ? '<div class="cards">' + upcoming.map(orgCard).join('') + '</div>' : '<div class="empty"><p>' + T('No upcoming requests yet. <a href="#new">Send your first event</a>.') + '</p></div>');
    const waiting = unreadChats();
    app.innerHTML = `<div class="org-page">
<section class="band head"><div class="wrap head-grid">
  <div><h1>${esc(me.org_name)}</h1>
    <p class="sub">${me.verified ? '<span class="chip ok">' + T('Verified by Grab') + '</span>' : '<span class="chip warn">' + T('Not verified yet') + '</span> ' + T('Grab checks your details at your first review.')}</p></div>
  <div class="head-actions stretch"><a class="btn main" href="#new">${T('New request')}</a><a class="btn" href="#profile">${T('Edit profile')}</a></div>
</div></section>
${tabBar(OTABS.map(t => '<a href="' + t[1] + '" class="' + (t[0] === tab ? 'on' : '') + '"' + (t[0] === tab ? ' aria-current="page"' : '') + '>' + T(t[2]) + (t[0] === 'messages' && waiting ? ' <span class="count">' + waiting + '</span>' : '') + '</a>').join(''))}
<section class="band"><div class="wrap">${body}</div></section></div>`;
    if (tab === 'messages') chatReady();
  }

  function renderProfile() {
    const me = S.me, viaTg = madeInTelegram();
    const status = me.verified ? T('verified by Grab') : T('not verified yet');
    app.innerHTML = `
<div class="org-page"><section class="band head"><div class="wrap head-grid"><div><h1>${T('Your profile')}</h1><p class="sub">${T('Grab uses these details to contact you about your requests.')}</p></div><div class="head-actions"><a class="btn" href="#">${T('Back to requests')}</a></div></div></section>
<section class="band"><div class="wrap"><form id="fProf" class="card profile" novalidate>
  <div class="f"><label for="p-org">${T('Organization name')}</label><input id="p-org" maxlength="120" value="${esc(me.org_name)}"></div>
  <div class="f"><label for="p-name">${T('Contact person')}</label><input id="p-name" maxlength="120" value="${esc(me.contact_name)}"></div>
  <div class="two">
    <div class="f"><label for="p-phone">${T('Phone')}</label><input id="p-phone" type="tel" maxlength="40" value="${esc(me.phone)}"></div>
    <div class="f"><label for="p-tg">Telegram</label><input id="p-tg" maxlength="60" value="${esc(me.telegram)}"></div>
  </div>
  <p class="meta">${viaTg ? T('You sign in with Telegram. Status: {s}.', { s: status }) : T('Email: {e}. Status: {s}.', { e: esc(me.email || S.user.email), s: status })}</p>
  <p class="err" id="err" role="alert"></p>
  <div class="row-end"><a class="btn" href="#">${T('Cancel')}</a><button class="btn main" type="submit">${T('Save profile')}</button></div>
</form>
${viaTg ? `<section class="card profile devices" aria-labelledby="devs-h">
  <h2 id="devs-h">${T('Signed-in devices')}</h2>
  <p class="meta">${T('Devices you confirmed in Telegram. Each one stays signed in for 30 days.')}</p>
  <div id="devList"><p class="loading">${T('Loading your devices.')}</p></div>
  <p class="small">${T('Shared your link by mistake? Send /newlink to the bot. The old link stops working at once.')}</p>
</section>` : ''}</div></section></div>`;
    if (viaTg) loadDevices();
    $('#fProf').addEventListener('submit', async ev => {
      ev.preventDefault();
      const btn = $('button[type=submit]', ev.currentTarget), err = $('#err');
      const patch = { org_name: $('#p-org').value.trim(), contact_name: $('#p-name').value.trim(), phone: $('#p-phone').value.trim(), telegram: $('#p-tg').value.trim() };
      if (patch.org_name.length < 2 || patch.contact_name.length < 2) { err.textContent = T('Enter the organization name and the contact person.'); return; }
      busy(btn, true, T('Saving'));
      try {
        S.me = await q(sb.from('organizers').update(patch).eq('id', S.me.id).select().single());
        drawBar();
        toast(T('Profile saved.'));
        location.hash = '';
      } catch (e) { busy(btn, false); err.textContent = friendly(e); }
    });
  }

  // The devices this organizer confirmed in Telegram, and the ones they blocked.
  async function loadDevices() {
    let list = null;
    try {
      await S.deviceCheck;
      list = await q(sb.from('devices').select('id,label,status,trusted_until,last_seen').order('last_seen', { ascending: false }));
    } catch (e) { const box = $('#devList'); if (box) box.innerHTML = '<p class="err">' + esc(friendly(e)) + '</p>'; return; }
    const live = d => d.status === 'blocked' || (d.status === 'trusted' && d.trusted_until && new Date(d.trusted_until) > new Date());
    S.devs = (list || []).filter(live);
    drawDevices();
  }
  function drawDevices() {
    const box = $('#devList');
    if (!box) return;
    if (!S.devs.length) { box.innerHTML = '<p class="meta">' + T('No devices yet.') + '</p>'; return; }
    box.innerHTML = '<ul class="devs">' + S.devs.map(d => {
      const here = d.id === S.device, blocked = d.status === 'blocked';
      return '<li><div class="dev-main"><span class="dev-name"><b>' + esc(d.label || T('A device')) + '</b>' +
        (here ? '<span class="chip ok">' + T('This device') + '</span>' : '') + (blocked ? '<span class="chip bad">' + T('Blocked') + '</span>' : '') + '</span>' +
        '<span class="meta">' + (blocked ? T('It cannot open your portal.') : T('Signed in until {d}. Last used {u}.', { d: esc(shortDay(d.trusted_until)), u: esc(shortDay(d.last_seen)) })) + '</span></div>' +
        '<button class="btn small' + (blocked ? '' : ' danger') + '" type="button" data-dev="' + esc(d.id) + '">' + (blocked ? T('Unblock') : T('Remove')) + '</button></li>';
    }).join('') + '</ul>';
  }
  // Remove a device (it is signed out at once), or unblock one so it can ask again.
  app.addEventListener('click', async ev => {
    const b = ev.target.closest('[data-dev]');
    if (!b) return;
    const d = S.devs.find(x => x.id === b.dataset.dev);
    if (!d) return;
    const here = d.id === S.device, blocked = d.status === 'blocked';
    if (!blocked && !await ask(here ? T('Remove this device?') : T('Remove {d}?', { d: d.label || T('A device') }),
      here ? T('You will be signed out here. To come back, open your link from the bot and confirm in Telegram.') : T('It will be signed out. To come back, it needs a new Confirm in Telegram.'), T('Remove'))) return;
    busy(b, true, blocked ? T('Unblocking') : T('Removing'));
    let r = null;
    try { r = await portalCall('remove', { device: d.id }); } catch (e) { r = null; }
    if (!r || !r.ok) { busy(b, false); toast(T('That did not work. Try again.'), true); return; }
    if (here) {
      S.notice = N('You removed this device. Open your link from the bot to sign in again.');
      history.replaceState(null, '', location.pathname);
      await sb.auth.signOut({ scope: 'local' });
      return;
    }
    S.devs = S.devs.filter(x => x.id !== d.id);
    drawDevices();
    toast(blocked ? T('Unblocked. That device can ask you again.') : T('Device removed. It is signed out.'));
  });

  // While the organizer fills in the form: their ticket takes shape, and the must-pass checks update. No score and no points.
  function liveHtml(v, c) {
    const name = v.name ? esc(v.name) : '<span class="empty-name">' + T('Event name') + '</span>';
    return '<div class="card ticket mini" aria-hidden="true">' + stubHtml(v.event_date, v.event_date ? c.dt : null) + '<div class="tbody"><h3>' + name + '</h3><p class="meta">' + esc(v.venue || T('Venue')) + '</p></div></div>' +
      '<div class="live-checks"><h2>' + T('Instant check') + '</h2><ul class="checks">' + c.checks.map(k => '<li class="' + (k[1] ? 'ok' : 'no') + '"><b>' + (k[1] ? T('Pass') : T('Fail')) + '</b> ' + esc(k[0]) + '</li>').join('') + '</ul></div>';
  }
  function renderForm(id) {
    const ex = id ? S.reqs.find(r => r.id === id) : null;
    if (id && (!ex || !['submitted', 'info'].includes(ex.status))) { toast(T('This request can no longer be edited.'), true); location.hash = ''; return; }
    const d = ex || { name: '', event_type: 0, event_date: inDays(42), venue: '', in_area: true, rival_sponsor: false, people: 1000, audience: 5, under25: 4, parking: 2, ends: 1, proof: 4, visibility: [0], promotion: [0, 1], ask_rides: true, booth_fee: 0, ask_app: false, proof_link: '', notes: '' };
    const sub = ex && ex.status === 'info' && ex.decision_note ? T('Grab asked: {q}', { q: esc(ex.decision_note) }) : T('Takes about five minutes.');
    // One form section per scored question: its title and an optional free-text box. Organizers never see the points.
    const secHead = i => '<h2>' + T(QS[i][0]) + '</h2>';
    const noteBox = (i, label, ph) => '<div class="f"><label for="r-n' + i + '">' + label + '</label><textarea id="r-n' + i + '" class="short" maxlength="' + NOTE_MAX + '" placeholder="' + esc(ph) + '">' + esc(d[QS[i][3]] || '') + '</textarea></div>';
    app.innerHTML = `
<div class="form-page"><section class="band head"><div class="wrap head-grid"><div><h1>${ex ? T('Edit your request') : T('Ask Grab to support your event')}</h1><p class="sub">${sub}</p></div><div class="head-actions"><a class="btn" href="#">${T('Cancel')}</a></div></div></section>
<section class="band"><div class="wrap formgrid">
  <form id="fReq" novalidate>
    <div class="formsec"><h2>${T('About the event')}</h2>
      <div class="f"><label for="r-name">${T('Event name')}</label><input id="r-name" maxlength="140" value="${esc(d.name)}"></div>
      <div class="two">
        <div class="f"><label for="r-type">${T('Event type')}</label><select id="r-type">${TYPES.map((t, i) => opt(i, T(t), d.event_type)).join('')}</select></div>
        <div class="f"><label for="r-date">${T('Event date')}</label><input id="r-date" type="date" value="${esc(d.event_date)}"></div>
      </div>
      <div class="f"><label for="r-venue">${T('Venue')}</label><input id="r-venue" maxlength="160" placeholder="${esc(T('For example, Riverside Park stage, Phnom Penh'))}" value="${esc(d.venue)}"></div>
      <div class="two">
        <div class="f"><label for="r-people">${T('People expected')}</label><input id="r-people" type="number" min="1" step="50" inputmode="numeric" value="${esc(d.people)}"></div>
        <div class="f"><label for="r-area">${T("Inside Grab's area?")}</label><select id="r-area">${opt(1, T('Yes'), d.in_area ? 1 : 0)}${opt(0, T('No'), d.in_area ? 1 : 0)}</select></div>
      </div>
      <div class="f"><label for="r-rival">${T('Does another ride app sponsor this event?')}</label><select id="r-rival">${opt(0, T('No'), d.rival_sponsor ? 1 : 0)}${opt(1, T('Yes'), d.rival_sponsor ? 1 : 0)}</select></div>
    </div>
    <div class="formsec">${secHead(0)}
      <div class="f"><label for="r-aud">${T('Who attends')}</label><select id="r-aud">${AUD.map(o => opt(o[1], T(o[0]), d.audience)).join('')}</select></div>
      <div class="f"><label for="r-u25">${T('Attendees under 25')}</label><select id="r-u25">${YNG.map(o => opt(o[1], T(o[0]), d.under25)).join('')}</select></div>
      ${noteBox(0, T('More about your audience (optional)'), T('For example, a university club with 3,000 members.'))}
    </div>
    <div class="formsec">${secHead(1)}
      <div class="two">
        <div class="f"><label for="r-park">${T('Parking')}</label><select id="r-park">${PARK.map(o => opt(o[1], T(o[0]), d.parking)).join('')}</select></div>
        <div class="f"><label for="r-ends">${T('Event ends')}</label><select id="r-ends">${END.map(o => opt(o[1], T(o[0]), d.ends)).join('')}</select></div>
      </div>
      ${noteBox(1, T('More about how guests travel (optional)'), T('For example, no bus stop nearby, or guests leave after midnight.'))}
    </div>
    <div class="formsec">${secHead(2)}
      <div class="f"><label for="r-proof">${T('What can you show?')}</label><select id="r-proof">${PRF.map(o => opt(o[1], T(o[0]), d.proof)).join('')}</select></div>
      <div class="f"><label for="r-plink">${T('Link to the proof')}</label><input id="r-plink" type="url" maxlength="300" placeholder="https://" value="${esc(d.proof_link)}"><span class="hint">${T('A shared folder or screenshot link, for example ticket sales from BookMe+.')}</span></div>
      <div class="f"><label for="r-doc">${T('Attach a PDF (optional)')}</label><input id="r-doc" type="file" accept="application/pdf,.pdf"><span class="hint">${d.doc_name ? T('Attached: {f}. Choose a new file to replace it.', { f: esc(d.doc_name) }) : T('For example, a proposal, ticket report or site map. Up to 10 MB.')}</span></div>
      <fieldset id="r-pro"><legend>${T('How you will share the Grab QR code')}</legend>${PRO.map((o, i) => box('pro', i, o, d.promotion)).join('')}</fieldset>
      ${noteBox(2, T('Other ways Grab can measure results (optional)'), T('For example, we can share the guest list or a survey after the event.'))}
    </div>
    <div class="formsec">${secHead(3)}
      <fieldset id="r-vis"><legend>${T('What Grab gets')}</legend>${VIS.map((o, i) => box('vis', i, o, d.visibility)).join('')}</fieldset>
      ${noteBox(3, T("Other ideas for Grab's brand (optional)"), T('For example, a Grab photo booth or Grab colors on the stage.'))}
    </div>
    <div class="formsec"><h2>${T('What you ask from Grab')}</h2>
      <p class="meta">${T('Grab supports events in kind. It does not give cash.')}</p>
      <label class="ck"><input type="checkbox" id="r-rides"${d.ask_rides ? ' checked' : ''}> ${T('Ride discounts for your guests')}</label>
      <label class="ck"><input type="checkbox" id="r-app"${d.ask_app ? ' checked' : ''}> ${T('Promotion of your event in the Grab app')}</label>
      <div class="f"><label for="r-booth">${T('Booth fee for Grab to pay ($)')}</label><input id="r-booth" type="number" min="0" step="10" value="${esc(num(d.booth_fee))}"><span class="hint">${T("Leave 0 if you don't need it. Grab pays for the space directly.")}</span></div>
    </div>
    <div class="formsec"><h2>${T('Anything else')}</h2>
      <div class="f"><label for="r-notes">${T('Notes for Grab')}</label><textarea id="r-notes" maxlength="1000" placeholder="${esc(T('For example, other support you want from Grab.'))}">${esc(d.notes)}</textarea></div>
    </div>
    <p class="err" id="err" role="alert"></p>
    <div class="row-end"><a class="btn" href="#">${T('Cancel')}</a><button class="btn main" type="submit">${ex ? T('Save and send') : T('Send request')}</button></div>
  </form>
  <aside class="live" id="live" aria-live="polite"></aside>
</div></section></div>`;
    const val = k => $('#' + k).value;
    const read = () => {
      const v = {
        created_at: ex ? ex.created_at : null,
        name: val('r-name').trim(), event_type: +val('r-type'), event_date: val('r-date'), venue: val('r-venue').trim(),
        people: Math.max(0, Math.round(+val('r-people') || 0)), in_area: val('r-area') === '1', rival_sponsor: val('r-rival') === '1',
        audience: +val('r-aud'), under25: +val('r-u25'), parking: +val('r-park'), ends: +val('r-ends'), proof: +val('r-proof'),
        proof_link: val('r-plink').trim(), visibility: $$('#r-vis input:checked').map(i => +i.value), promotion: $$('#r-pro input:checked').map(i => +i.value),
        ask_rides: $('#r-rides').checked, ask_app: $('#r-app').checked, booth_fee: Math.max(0, Math.round(+val('r-booth') || 0)), notes: val('r-notes').trim()
      };
      QS.forEach((x, i) => { v[x[3]] = val('r-n' + i).trim().slice(0, NOTE_MAX); });
      return v;
    };
    const f = $('#fReq');
    const draw = () => { const v = read(); $('#live').innerHTML = liveHtml(v, calc(v)); };
    f.addEventListener('input', draw);
    f.addEventListener('change', draw);
    draw();
    f.addEventListener('submit', async ev => {
      ev.preventDefault();
      const btn = $('button[type=submit]', f), err = $('#err'), v = read();
      const bad = v.name.length < 2 ? ['r-name', T('Add the event name.')]
        : !v.event_date ? ['r-date', T('Add the event date.')]
        : v.venue.length < 2 ? ['r-venue', T('Add the venue.')]
        : v.people < 1 ? ['r-people', T('Add how many people you expect.')]
        : v.proof_link && !isUrl(v.proof_link) ? ['r-plink', T('The proof link must start with http:// or https://.')] : null;
      if (bad) { err.textContent = bad[1]; $('#' + bad[0]).focus(); return; }
      const file = $('#r-doc').files && $('#r-doc').files[0];
      if (file && !/\.pdf$/i.test(file.name) && file.type !== 'application/pdf') { err.textContent = T('The file must be a PDF.'); $('#r-doc').focus(); return; }
      if (file && file.size > 10 * 1024 * 1024) { err.textContent = T('The PDF must be 10 MB or smaller.'); $('#r-doc').focus(); return; }
      err.textContent = '';
      const row = Object.assign({}, v);
      delete row.created_at;
      busy(btn, true, ex ? T('Saving') : T('Sending'));
      try {
        // The PDF goes into the organizer's own folder in private storage. Only they and Grab staff can open it.
        if (file) {
          const path = S.user.id + '/' + (crypto.randomUUID ? crypto.randomUUID() : Date.now()) + '.pdf';
          const up = await sb.storage.from('docs').upload(path, file, { contentType: 'application/pdf', upsert: false });
          if (up.error) throw up.error;
          row.doc_path = path; row.doc_name = file.name.slice(0, 200);
        }
        if (ex) await q(sb.from('requests').update(row).eq('id', ex.id).select().single());
        else await q(sb.from('requests').insert(row).select().single());
        await loadAll();
        toast(ex ? T('Saved. Your request is back in the queue.') : T('Sent. Your result is below.'));
        location.hash = '';
      } catch (e) { busy(btn, false); err.textContent = friendly(e); }
    });
  }

  function printPoster(r) {
    const url = rideUrl(r.code);
    $('#print').innerHTML = '<h1>' + esc(r.name) + '</h1><p class="big">' + esc(fdate(r.event_date)) + '</p><p>' + esc(r.venue) + '</p><div class="pq">' + qrSvg(url) + '</div>' +
      '<p class="big">' + (r.status === 'approved' && r.ask_rides ? T('Scan for your Grab ride discount') : T('Scan to ride with Grab')) + '</p><p>' + esc(url) + '</p><p>' + T('Code {c}', { c: esc(r.code) }) + '</p>';
    window.print();
  }

  /* ---------- Grab staff ---------- */
  function renderStaff(tab, chatId) {
    const up = S.reqs.filter(r => daysTo(r.event_date) >= 0);
    const rk = ranked(up);
    const need = rk.pass.filter(x => ['fund', 'part', 'wait'].includes(x.st));
    const spent = rk.committed, over = spent > rk.budget, used = rk.budget > 0 ? Math.min(100, spent / rk.budget * 100) : 100;
    const count = { queue: need.length, messages: unreadChats() };
    app.innerHTML = `
<section class="band top slim"><div class="wrap">
  <h1 class="sr">${T('Partnership review')}</h1>
  <div class="kpis">
    <div class="kpi"><b class="num">${money(rk.budget)}</b><span>${T('budget for {month}', { month: esc(monthName()) })}</span></div>
    <div class="kpi${over ? ' over' : ''}"><b class="num">${money(spent)}</b><span>${T('spent in {month}', { month: esc(monthName()) })}</span></div>
    <div class="meter"><div class="mbar${over ? ' over' : ''}" role="img" aria-label="${esc(T('{a} spent of {b}', { a: money(spent), b: money(rk.budget) }))}"><span class="seg2" style="width:${used}%"></span></div></div>
  </div>
</div></section>
${tabBar(TABS.map(t => '<a href="#grab/' + t + '" class="' + (t === tab ? 'on' : '') + '"' + (t === tab ? ' aria-current="page"' : '') + '>' + T(TAB_LABEL[t]) + (count[t] ? ' <span class="count">' + count[t] + '</span>' : '') + '</a>').join(''))}
<section class="band"><div class="wrap" id="tab"></div></section>`;
    const el = $('#tab');
    if (tab === 'queue') tabQueue(el, rk, need);
    else if (tab === 'messages') { tabMessages(el, chatId); updateChatBadge(); chatReady(); }
    else if (tab === 'all') tabAll(el, rk);
    else if (tab === 'organizers') tabOrgs(el);
    else if (tab === 'results') tabResults(el);
    else if (tab === 'budget') tabBudget(el);
    else tabRules(el);
  }
  const orgOf = id => S.orgs.find(o => o.id === id) || {};
  function defaultNote(kind, amount, r) {
    if (kind === 'approve') return r && num(r.booth_fee) > 0
      ? T('Approved: up to {m} in support, including the booth fee. Please put the Grab QR code on your tickets, posts and signs.', { m: money(amount) })
      : T('Approved: up to {m} in support. Please put the Grab QR code on your tickets, posts and signs.', { m: money(amount) });
    return T("Thank you for your request. Grab can't fund this event this time. Your free kit still works.");
  }
  function qCard(x) {
    const r = x.q, c = x.c, org = orgOf(r.organizer_id);
    const suggest = x.st === 'fund' ? T('{m}, the full estimate', { m: money(x.sugg) })
      : x.st === 'part' ? T('{m}, all the budget that is left', { m: money(x.sugg) })
      : T('The budget is used up. Approve a smaller amount or wait.');
    const cost = c.booth ? T('{r} in rides + {b} booth = <b>{t}</b>', { r: money(c.rideCost), b: money(c.booth), t: money(c.cost) })
      : T('{r} in rides = <b>{t}</b>', { r: money(c.rideCost), t: money(c.cost) });
    const proof = !r.proof_link ? T('No proof link.') : isUrl(r.proof_link) ? '<a href="' + esc(r.proof_link) + '" target="_blank" rel="noopener noreferrer">' + esc(r.proof_link) + '</a>' : esc(r.proof_link);
    const prev = pastWork(r);
    const history = prev.length ? '<span class="chip ok">' + (prev.length === 1 ? T('Worked with Grab once') : T('Worked with Grab {n} times', { n: prev.length })) + '</span>' : '<span class="chip muted">' + T('First request') + '</span>';
    // First look: who, when, the four scores, the money. Everything else is under More details.
    const top = [
      [T('Organizer'), esc(org.org_name || T('Unknown organizer')) + ' ' + (org.verified ? '<span class="chip ok">' + T('Verified') + '</span>' : '<span class="chip warn">' + T('Not verified') + '</span>') + ' ' + history],
      [T('Date'), esc(fdate(r.event_date)) + ' (' + when(c.dt) + ')'],
      [T('Cost estimate'), cost],
      [T('Suggested'), suggest],
      r.status === 'info' ? [T('Waiting for the organizer'), esc(r.decision_note)] : null,
      r.doc_path ? [T('Document'), docBtn(r)] : null
    ];
    const more = [
      [T('Venue'), esc(r.venue || T('Venue not given'))],
      [T('People expected'), T('{n}, Grab plans for {p}', { n: fmt(r.people), p: fmt(c.plan) })],
      [T('Asks for'), esc(asks(r))],
      [T('Proof'), proof]
    ].concat(noteRows(r), [
      r.notes ? [T('Notes'), esc(r.notes)] : null,
      [T('Contact'), [org.contact_name, org.phone || T('no phone'), org.telegram || T('no Telegram'), org.email].filter(Boolean).map(esc).join(', ')]
    ]);
    const past = prev.length ? '<h4>' + T('Past work with Grab') + '</h4>' + kvHtml(prev.map(p => [esc(p.name) + '<span class="meta"> ' + esc(fdate(p.event_date)) + '</span>', T('Approved, {m}', { m: money(p.approved_amount) }) + (p.result_rides != null ? '. ' + T('{r} rides, {u} new Grab users', { r: fmt(p.result_rides), u: fmt(p.result_new_users) }) : '') + (reasonOf(p.id) ? '<span class="meta why">' + T('Why: {w}', { w: esc(reasonOf(p.id)) }) + '</span>' : '')])) : '';
    return `<article class="card qcard ticket">
  <div class="stub qscore"><b class="num">${c.score}</b><span>${T('score')}</span></div>
  <div class="qbody">
    <h3>${esc(r.name)}</h3>
    ${kvHtml(top)}
    <details class="more"><summary>${T('More details')}</summary>${barsHtml(c)}${kvHtml(more)}${past}<h4>${T('Checks')}</h4><ul class="checks">${c.checks.map(k => '<li class="' + (k[1] ? 'ok' : 'no') + '"><b>' + (k[1] ? T('Pass') : T('Fail')) + '</b> ' + T('{a}. {b}', { a: esc(k[0]), b: esc(k[2]) }) + '</li>').join('')}</ul></details>
  </div>
  <form class="qact" data-id="${esc(r.id)}" data-org="${esc(r.organizer_id)}" data-verified="${org.verified ? 1 : 0}" novalidate>
    <label>${T('Amount to approve ($)')}<input type="number" min="0" step="10" name="amount" value="${Math.round(x.sugg || 0)}"></label>
    <label>${T('Why this decision? Only Grab sees this.')}<textarea name="reason" maxlength="500" placeholder="${esc(T('For example, strong student crowd and late finish, so many rides.'))}"></textarea></label>
    <label>${T('Message to the organizer')}<textarea name="note" maxlength="1000" placeholder="${esc(T('Goes to the chat. Needed when you ask for details.'))}"></textarea></label>
    <div class="btns">
      <button class="btn main" type="submit" value="approve">${org.verified ? T('Approve') : T('Verify and approve')}</button>
      <button class="btn" type="submit" value="info">${T('Ask for details')}</button>
      <button class="btn danger" type="submit" value="decline">${T('Decline')}</button>
    </div>
    <p class="err" role="alert"></p>
  </form>
</article>`;
  }
  // The staff chat screen: one chat per approved request, newest message first.
  function tabMessages(el, chatId) {
    el.innerHTML = '<h2 class="sr">' + T('Messages') + '</h2>' + chatsHtml(chatId, T('No chats yet.'));
  }
  function tabQueue(el, rk, need) {
    const recent = rk.rows.filter(x => x.q.status === 'approved' || x.q.status === 'declined').sort((a, b) => String(b.q.reviewed_at || '').localeCompare(String(a.q.reviewed_at || '')));
    const H = { e: T('Event'), o: T('Organizer'), d: T('Date'), k: T('Decision'), a: T('Amount') };
    el.innerHTML = `
<div class="sec-head"><h2 class="sr">${T('Needs a decision')}</h2><p class="meta">${T('Passed every check and scored {l} or more. Highest score first.', { l: num(S.rules.review_line) })}</p></div>
${need.length ? '<div class="cards">' + need.map(qCard).join('') + '</div>' : '<div class="empty">' + T('Nothing needs a decision right now. New requests that pass the rules will appear here.') + '</div>'}
${recent.length ? '<h2 class="mt">' + T('Decided') + '</h2><div class="scroll"><table class="stack"><thead><tr><th>' + H.e + '</th><th>' + H.o + '</th><th>' + H.d + '</th><th>' + H.k + '</th><th class="n">' + H.a + '</th></tr></thead><tbody>' +
  recent.map(x => '<tr><td data-l="' + esc(H.e) + '"><b>' + esc(x.q.name) + '</b></td><td data-l="' + esc(H.o) + '">' + esc(orgOf(x.q.organizer_id).org_name || '') + '</td><td data-l="' + esc(H.d) + '">' + esc(fdate(x.q.event_date)) + '</td><td data-l="' + esc(H.k) + '"><span class="chip ' + (x.q.status === 'approved' ? 'ok">' + T('Approved') : 'bad">' + T('Declined')) + '</span></td><td class="n" data-l="' + esc(H.a) + '">' + (x.q.status === 'approved' ? money(x.q.approved_amount) : '') + '</td></tr>').join('') +
  '</tbody></table></div>' : ''}`;
    $$('.qact', el).forEach(f => f.addEventListener('submit', async ev => {
      ev.preventDefault();
      const act = ev.submitter ? ev.submitter.value : 'approve';
      const id = f.dataset.id, err = $('.err', f), amount = Math.max(0, Math.round(+f.elements.amount.value || 0)), note = f.elements.note.value.trim();
      const row = S.reqs.find(r => r.id === id);
      if (act === 'info' && !note) { err.textContent = T('Write which details you need.'); f.elements.note.focus(); return; }
      if (act === 'approve' && !(amount > 0)) { err.textContent = T('Enter the amount to approve.'); f.elements.amount.focus(); return; }
      const reason = f.elements.reason.value.trim();
      if (act !== 'info' && reason.length < 3) { err.textContent = T('Write a short reason for this decision.'); f.elements.reason.focus(); return; }
      if (act === 'decline' && !(await ask(T('Decline this request?'), T('The organizer keeps the free kit and sees your message.'), T('Decline')))) return;
      const btns = $$('button', f);
      btns.forEach(b => { b.disabled = true; });
      try {
        if (act === 'approve' && f.dataset.verified !== '1') await q(sb.from('organizers').update({ verified: true }).eq('id', f.dataset.org).select().single());
        const patch = act === 'approve' ? { status: 'approved', approved_amount: amount, decision_note: note || defaultNote('approve', amount, row) }
          : act === 'decline' ? { status: 'declined', approved_amount: null, decision_note: note || defaultNote('decline') }
          : { status: 'info', decision_note: note };
        await q(sb.from('requests').update(patch).eq('id', id).select().single());
        if (act !== 'info') await q(sb.from('decisions').upsert({ request_id: id, action: act, reason: reason.slice(0, 500), decided_by: S.user.id }).select().single());
        // The message to the organizer also goes into the chat, marked with the decision, and they get an email.
        // If this fails, the decision is still saved and staff can write in the chat by hand.
        try {
          const m = await q(sb.from('messages').insert({ request_id: id, body: patch.decision_note.slice(0, 1000), from_staff: true, kind: act }).select().single());
          sb.functions.invoke('notify', { body: { message_id: m.id } }).catch(() => {});
        } catch (e) { /* keep the decision */ }
        await loadAll();
        toast(act === 'approve' ? T('Approved. The organizer can see it now.') : act === 'decline' ? T('Declined. The organizer keeps the free kit.') : T('Your question was sent to the organizer.'));
        renderStaff('queue');
      } catch (e) { btns.forEach(b => { b.disabled = false; }); err.textContent = friendly(e); }
    }));
  }
  function rankRow(x, n) {
    const r = x.q, c = x.c, id = esc(r.id), o = S.open.has(r.id), f = x.st === 'fail', line = num(S.rules.review_line);
    const pill = {
      approved: ['ok', T('Approved, {m}', { m: money(r.approved_amount) })], declined: ['bad', T('Declined')],
      fund: ['warn', T('Needs a decision, suggest {m}', { m: money(x.sugg) })], part: ['warn', T('Needs a decision, suggest {m} of {c}', { m: money(x.sugg), c: money(c.cost) })],
      wait: ['warn', T('Needs a decision, budget used up')], kit: ['muted', T('Free kit and vouchers')], fail: ['bad', T('Free kit, {c}', { c: c.fi >= 0 ? T(SHORT[c.fi]) : T('failed a check') })]
    }[x.st];
    return '<li class="row" data-id="' + id + '"><button class="rbtn" type="button" aria-expanded="' + o + '" aria-controls="d-' + id + '">' +
      '<span class="rk">' + (f ? '' : n) + '</span><span class="mid"><span class="nm">' + esc(r.name) + '</span><span class="meta">' + T('{org}, {date} ({when}), {people} expected', { org: esc(orgOf(r.organizer_id).org_name || ''), date: esc(fdate(r.event_date)), when: when(c.dt), people: fmt(r.people) }) + '</span>' +
      '<span class="chip ' + pill[0] + '">' + esc(pill[1]) + '</span>' +
      (f ? '' : '<span class="track" aria-hidden="true"><span class="fill' + (c.score < line ? ' low' : '') + '" style="width:' + c.score + '%"></span><span class="thr" style="left:' + line + '%"></span></span>') +
      '</span><span class="sc">' + (f ? '<span class="small">' + T('No score') + '</span>' : c.score) + '</span></button>' +
      '<div class="det" id="d-' + id + '"' + (o ? '' : ' hidden') + '>' + scoreHtml(c) + kvHtml([[T('Asks for'), esc(asks(r))], [T('Cost estimate'), money(c.cost)]].concat(noteRows(r), [r.doc_path ? [T('Document'), docBtn(r)] : null, reasonOf(r.id) ? [T('Why this decision'), esc(reasonOf(r.id))] : null, r.decision_note ? [T('Message from Grab'), esc(r.decision_note)] : null])) + '</div></li>';
  }
  function tabAll(el, rk) {
    const line = num(S.rules.review_line), mark = '<li class="div" aria-hidden="true">' + T('Review line: score {l}', { l: line }) + '</li>';
    let h = '', n = 0, drawn = false;
    for (const x of rk.pass) {
      if (!drawn && x.c.score < line) { h += mark; drawn = true; }
      n += 1;
      h += rankRow(x, n);
    }
    if (rk.pass.length && !drawn) h += mark;
    if (rk.fail.length) h += '<li class="div fail" aria-hidden="true">' + T('Failed a must-pass check, so the free kit goes out') + '</li>' + rk.fail.map(x => rankRow(x, 0)).join('');
    el.innerHTML = '<div class="sec-head"><h2 class="sr">' + T('All upcoming requests') + '</h2><p class="meta">' + T('Ranked by score. Tap a request for its details.') + '</p><div class="acts"><button class="btn small" id="csvCopy" type="button">' + T('Copy CSV') + '</button><button class="btn small" id="csvDown" type="button">' + T('Download CSV') + '</button></div></div>' +
      (rk.rows.length ? '<ul class="q">' + h + '</ul>' : '<div class="empty">' + T('No upcoming requests.') + '</div>');
  }
  function csvText() {
    const rk = ranked(S.reqs.filter(r => daysTo(r.event_date) >= 0));
    const cell = v => { const s = String(v ?? ''); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
    const L = [['Rank', 'Code', 'Event', 'Organizer', 'Date', 'People expected', 'Score', 'Status', 'Cost estimate', 'Suggested', 'Approved', 'Failed check']];
    rk.pass.forEach((x, i) => L.push([i + 1, x.q.code, x.q.name, orgOf(x.q.organizer_id).org_name, x.q.event_date, x.q.people, x.c.score, ST_WORD[x.st], x.c.cost, x.sugg || 0, x.q.approved_amount ?? '', '']));
    rk.fail.forEach(x => L.push(['', x.q.code, x.q.name, orgOf(x.q.organizer_id).org_name, x.q.event_date, x.q.people, x.c.score, ST_WORD[x.st], x.c.cost, 0, x.q.approved_amount ?? '', x.c.fi >= 0 ? SHORT[x.c.fi] : '']));
    return L.map(l => l.map(cell).join(',')).join('\n');
  }
  function tabOrgs(el) {
    const count = id => S.reqs.filter(r => r.organizer_id === id).length;
    const H = { o: T('Organization'), c: T('Contact'), e: T('Email'), p: T('Phone'), r: T('Requests'), s: T('Status'), a: T('Action') };
    el.innerHTML = '<div class="sec-head"><h2 class="sr">' + T('Organizers') + '</h2><p class="meta">' + T('Verify an organizer after you check their details. Grab-funded support needs a verified organizer.') + '</p></div>' +
      '<div class="scroll"><table class="stack"><thead><tr><th>' + H.o + '</th><th>' + H.c + '</th><th>' + H.e + '</th><th>' + H.p + '</th><th>Telegram</th><th class="n">' + H.r + '</th><th>' + H.s + '</th><th></th></tr></thead><tbody>' +
      S.orgs.map(o => '<tr><td data-l="' + esc(H.o) + '"><b>' + esc(o.org_name) + '</b></td><td data-l="' + esc(H.c) + '">' + esc(o.contact_name) + '</td><td class="nw" data-l="' + esc(H.e) + '">' + (o.email ? esc(o.email) : o.tg_chat_id ? '<span class="meta">' + T('Joined with Telegram') + '</span>' : '') + '</td><td class="nw" data-l="' + esc(H.p) + '">' + esc(o.phone) + '</td><td data-l="Telegram">' + esc(o.telegram) + '</td><td class="n" data-l="' + esc(H.r) + '">' + count(o.id) + '</td><td data-l="' + esc(H.s) + '">' + (o.verified ? '<span class="chip ok">' + T('Verified') + '</span>' : '<span class="chip warn">' + T('Not verified') + '</span>') + '</td><td data-l="' + esc(H.a) + '"><button class="btn small' + (o.verified ? '' : ' main') + '" type="button" data-verify="' + esc(o.id) + '" data-to="' + (o.verified ? 0 : 1) + '">' + (o.verified ? T('Remove verification') : T('Verify')) + '</button></td></tr>').join('') +
      '</tbody></table></div>';
  }
  function tabResults(el) {
    const line = num(S.rules.review_line);
    const past = S.reqs.filter(r => daysTo(r.event_date) < 0 && r.status === 'approved').map(r => ({ q: r, c: calc(r) })).sort((a, b) => b.c.dt - a.c.dt);
    const done = past.filter(x => num(x.q.result_new_users) > 0);
    const per = list => { const s = list.reduce((t, x) => t + num(x.q.result_spent), 0), u = list.reduce((t, x) => t + num(x.q.result_new_users), 0); return u ? s / u : null; };
    const hi = per(done.filter(x => x.c.score >= line)), lo = per(done.filter(x => x.c.score < line));
    const cents = v => v == null ? T('n/a') : '$' + v.toFixed(2);
    const H = { e: T('Event'), d: T('Date'), s: T('Score'), a: T('Approved'), g: T('Grab spent ($)'), r: T('Rides'), u: T('New users'), p: T('Per new user'), x: T('Action') };
    el.innerHTML = `<div class="sec-head"><h2 class="sr">${T('Results after events')}</h2><p class="meta">${T('The four past events are sample data for the demo. Enter real numbers after each event to check that the score picks the right events.')}</p></div>
<div class="insight">
  <div class="card"><b>${cents(hi)}</b><span class="meta">${T('per new Grab user, events at or above the review line')}</span></div>
  <div class="card"><b>${cents(lo)}</b><span class="meta">${T('per new Grab user, events below the review line')}</span></div>
  <div class="card"><b>${done.length}</b><span class="meta">${T('finished events with results')}</span></div>
</div>
${past.length ? '<div class="scroll"><table class="stack"><thead><tr><th>' + H.e + '</th><th>' + H.d + '</th><th class="n">' + H.s + '</th><th class="n">' + H.a + '</th><th class="n">' + H.g + '</th><th class="n">' + H.r + '</th><th class="n">' + H.u + '</th><th class="n">' + H.p + '</th><th></th></tr></thead><tbody>' + past.map(x => {
      const r = x.q, has = r.result_rides != null, pnu = num(r.result_new_users) ? cents(num(r.result_spent) / num(r.result_new_users)) : '';
      return '<tr data-id="' + esc(r.id) + '"><td data-l="' + esc(H.e) + '"><b>' + esc(r.name) + '</b></td><td data-l="' + esc(H.d) + '">' + esc(fdate(r.event_date)) + '</td><td class="n" data-l="' + esc(H.s) + '">' + x.c.score + '</td><td class="n" data-l="' + esc(H.a) + '">' + money(r.approved_amount) + '</td>' +
        '<td class="n" data-l="' + esc(H.g) + '"><input type="number" min="0" name="spent" value="' + (has ? esc(r.result_spent ?? '') : '') + '" aria-label="' + esc(T('Grab spent for {n}', { n: r.name })) + '"></td>' +
        '<td class="n" data-l="' + esc(H.r) + '"><input type="number" min="0" name="rides" value="' + (has ? esc(r.result_rides) : '') + '" aria-label="' + esc(T('Rides for {n}', { n: r.name })) + '"></td>' +
        '<td class="n" data-l="' + esc(H.u) + '"><input type="number" min="0" name="newu" value="' + (has ? esc(r.result_new_users ?? '') : '') + '" aria-label="' + esc(T('New users for {n}', { n: r.name })) + '"></td>' +
        '<td class="n" data-l="' + esc(H.p) + '">' + pnu + '</td><td data-l="' + esc(H.x) + '"><button class="btn small" type="button" data-save="' + esc(r.id) + '">' + T('Save') + '</button></td></tr>';
    }).join('') + '</tbody></table></div>' : '<div class="empty">' + T('No finished events yet.') + '</div>'}`;
  }
  function tabRules(el) {
    const R = S.rules;
    const changed = R.updated_at ? fstamp(R.updated_at) : '';
    const H = { q: T('Question'), p: T('5 points if'), d: T('Data comes from'), w: T('Weight') };
    el.innerHTML = `<div class="sec-head"><h2 class="sr">${T('Scoring rules')}</h2><p class="meta">${T('Every request goes through the same three steps. A change applies to every request at once.')}${changed ? ' ' + T('Last changed {d}.', { d: esc(changed) }) : ''}</p></div>
<form id="fRules" novalidate><div class="cols">
  <div><h3>${T('1. Must-pass checks')}</h3>
    <ul><li>${T('Enough notice before the event.')}</li><li>${T("The venue is inside Grab's service area.")}</li><li>${T('No rival ride app sponsors it.')}</li><li>${T("Enough people after Grab's cut.")}</li></ul>
    <p class="small">${T('A request that fails one check gets the free kit at once. No one reviews it.')}</p>
    <div class="set">
      <label>${T(FIELD.min_weeks)}<input name="min_weeks" type="number" min="0" max="52" value="${num(R.min_weeks)}"></label>
      <label>${T(FIELD.min_people)}<input name="min_people" type="number" min="0" step="50" value="${num(R.min_people)}"></label>
      <label class="wide">${T(FIELD.keep_pct)}<input name="keep_pct" type="number" min="1" max="100" value="${num(R.keep_pct)}"></label>
    </div></div>
  <div class="qt"><h3>${T('2. Score four questions')}</h3>
    <div class="scroll"><table class="stack"><thead><tr><th>${H.q}</th><th>${H.p}</th><th>${H.d}</th><th class="n">${H.w}</th></tr></thead><tbody>
    ${QS.map((x, i) => '<tr><td data-l="' + esc(H.q) + '"><b>' + T(x[0]) + '</b></td><td data-l="' + esc(H.p) + '">' + T(x[1]) + '</td><td data-l="' + esc(H.d) + '">' + T(x[2]) + '</td><td class="n" data-l="' + esc(H.w) + '"><input class="wt" name="w' + i + '" type="number" min="0" max="100" value="' + num(R.weights[i]) + '" aria-label="' + esc(T('Weight for {q}', { q: T(x[0]) })) + '"></td></tr>').join('')}
    </tbody><tfoot><tr><td data-l="">${T('Total weight')}</td><td></td><td></td><td class="n" id="wsum" data-l="${esc(T('Total'))}">${wsum()}</td></tr></tfoot></table></div>
    <p class="small">${T('Each answer earns 0 to 5. Points = score × weight ÷ 5. If the weights do not add up to 100, the total is scaled to 100.')}</p></div>
  <div><h3>${T('3. Decide and fund')}</h3>
    <ul><li>${T('<b>On or above the review line:</b> a person decides in the weekly review. Grab pays a capped discount per ride, from the top of the list until the budget runs out.')}</li><li>${T('<b>Below the line:</b> the free kit (ride link, QR code, poster). The organizer can buy vouchers.')}</li><li>${T('<b>Failed a check:</b> the free kit, sent automatically.')}</li></ul>
    <div class="set">
      <label>${T(FIELD.review_line)}<input name="review_line" type="number" min="0" max="100" value="${num(R.review_line)}"></label>
    </div>
    <p class="small">${T('The monthly budget and ride costs are set in the <a href="#grab/budget">Budget</a> tab.')}</p></div>
</div>
<p class="err" id="err" role="alert"></p>
<div class="row-end"><button class="btn" type="button" id="rDefaults">${T('Fill in the defaults')}</button><button class="btn main" type="submit">${T('Save rules')}</button></div></form>`;
    const f = $('#fRules');
    const sumNow = () => { $('#wsum').textContent = QS.reduce((t, x, i) => t + num(f.elements['w' + i].value), 0); };
    f.addEventListener('input', sumNow);
    $('#rDefaults').addEventListener('click', () => {
      DEF.weights.forEach((w, i) => { f.elements['w' + i].value = w; });
      ['review_line', 'keep_pct', 'min_people', 'min_weeks'].forEach(k => { f.elements[k].value = DEF[k]; });
      sumNow();
      toast(T('Defaults filled in. Save to apply them.'));
    });
    f.addEventListener('submit', async ev => {
      ev.preventDefault();
      const btn = $('button[type=submit]', f), err = $('#err');
      const g = k => Number(f.elements[k].value);
      const patch = {
        weights: QS.map((x, i) => Math.max(0, Math.round(g('w' + i)) || 0)),
        review_line: Math.round(g('review_line')), keep_pct: Math.round(g('keep_pct')), min_people: Math.round(g('min_people')), min_weeks: Math.round(g('min_weeks'))
      };
      const bad = Object.entries(patch).find(([k, v]) => k !== 'weights' && (!isFinite(v) || v < 0));
      if (bad) { err.textContent = T('Check the value for {f}.', { f: T(FIELD[bad[0]]) }); return; }
      if (!patch.weights.some(w => w > 0)) { err.textContent = T('At least one weight must be above 0.'); return; }
      err.textContent = '';
      busy(btn, true, T('Saving'));
      try {
        await q(sb.from('rules').update(patch).eq('id', 1).select().single());
        await loadAll();
        toast(T('Rules saved. Every request has a new score.'));
        renderStaff('rules');
      } catch (e) { busy(btn, false); err.textContent = friendly(e); }
    });
  }

  // Budget: the money Grab gives each month, what was approved this month, and the numbers behind each cost estimate.
  function tabBudget(el) {
    const R = S.rules, month = esc(monthName()), spent = spentThisMonth(), left = num(R.budget) - spent;
    const done = S.reqs.filter(r => r.status === 'approved' && r.reviewed_at && new Date(r.reviewed_at) >= monthStart())
      .sort((a, b) => new Date(b.reviewed_at) - new Date(a.reviewed_at));
    const H = { e: T('Event'), o: T('Organizer'), d: T('Approved on'), a: T('Amount') };
    el.innerHTML = `<div class="sec-head"><h2 class="sr">${T('Budget')}</h2><p class="meta">${T('Set how much Grab gives each month and how the cost of each event is estimated.')}</p></div>
<div class="budget">
  <div>
    <div class="insight">
      <div class="card"><b>${money(R.budget)}</b>${T('budget for {month}', { month })}</div>
      <div class="card"><b>${money(spent)}</b>${T('spent in {month}', { month })}</div>
      <div class="card${left < 0 ? ' over' : ''}"><b>${money(Math.abs(left))}</b>${left < 0 ? T('over the budget') : T('left in {month}', { month })}</div>
    </div>
    <h3>${T('Approved in {month}', { month })}</h3>
    ${done.length ? '<div class="scroll"><table class="stack"><thead><tr><th>' + H.e + '</th><th>' + H.o + '</th><th>' + H.d + '</th><th class="n">' + H.a + '</th></tr></thead><tbody>' +
      done.map(r => '<tr><td data-l="' + esc(H.e) + '"><b>' + esc(r.name) + '</b></td><td data-l="' + esc(H.o) + '">' + esc(orgOf(r.organizer_id).org_name || '') + '</td><td data-l="' + esc(H.d) + '">' + esc(shortDay(r.reviewed_at)) + '</td><td class="n" data-l="' + esc(H.a) + '">' + money(r.approved_amount) + '</td></tr>').join('') +
      '</tbody><tfoot><tr><td data-l="">' + T('Total') + '</td><td></td><td></td><td class="n" data-l="' + esc(T('Total')) + '">' + money(spent) + '</td></tr></tfoot></table></div>'
      : '<div class="empty">' + T('Nothing approved this month yet.') + '</div>'}
  </div>
  <form id="fBudget" class="card" novalidate>
    <h3>${T('Budget settings')}</h3>
    <div class="set">
      <label class="wide">${T(FIELD.budget)}<input name="budget" type="number" min="0" step="100" value="${num(R.budget)}"></label>
      <label>${T(FIELD.max_off)}<input name="max_off" type="number" min="0" step="0.25" value="${num(R.max_off)}"></label>
      <label>${T(FIELD.take_pct)}<input name="take_pct" type="number" min="0" max="100" value="${num(R.take_pct)}"></label>
      <label>${T(FIELD.rides_per_rider)}<input name="rides_per_rider" type="number" min="1" max="10" step="1" value="${num(R.rides_per_rider)}"></label>
    </div>
    <p class="small" id="bEx"></p>
    <p class="err" id="err" role="alert"></p>
    <div class="row-end"><button class="btn" type="button" id="bDefaults">${T('Fill in the defaults')}</button><button class="btn main" type="submit">${T('Save budget')}</button></div>
  </form>
</div>`;
    const f = $('#fBudget'), g = k => Number(f.elements[k].value);
    // A worked example, so the settings read as money: what one event of 1,000 people would cost.
    const example = () => {
      const riders = Math.round(1000 * num(R.keep_pct) / 100 * (g('take_pct') || 0) / 100), rides = riders * (g('rides_per_rider') || 0);
      $('#bEx').textContent = T('Example: at an event of 1,000 people, about {n} guests use the link and take {r} rides, so Grab pays up to {c}.', { n: fmt(riders), r: fmt(rides), c: money(rides * (g('max_off') || 0)) });
    };
    example();
    f.addEventListener('input', example);
    $('#bDefaults').addEventListener('click', () => {
      ['budget', 'max_off', 'take_pct', 'rides_per_rider'].forEach(k => { f.elements[k].value = DEF[k]; });
      example();
      toast(T('Defaults filled in. Save to apply them.'));
    });
    f.addEventListener('submit', async ev => {
      ev.preventDefault();
      const btn = $('button[type=submit]', f), err = $('#err');
      const patch = { budget: g('budget'), max_off: g('max_off'), take_pct: Math.round(g('take_pct')), rides_per_rider: g('rides_per_rider') };
      const bad = Object.entries(patch).find(([k, v]) => !isFinite(v) || v < 0 || f.elements[k].value === '');
      if (bad) { err.textContent = T('Check the value for {f}.', { f: T(FIELD[bad[0]]) }); return; }
      err.textContent = '';
      busy(btn, true, T('Saving'));
      try {
        await q(sb.from('rules').update(patch).eq('id', 1).select().single());
        await loadAll();
        toast(T('Budget saved. Cost estimates are updated.'));
        renderStaff('budget');
      } catch (e) { busy(btn, false); err.textContent = friendly(e); }
    });
  }

  /* ---------- public ride page ---------- */
  let RD; // ride page data: undefined while it loads, null when the link is not valid
  async function renderRide(code) {
    RD = undefined;
    drawRide();
    let d = null;
    try { d = await q(sb.rpc('ride_info', { p_code: code })); } catch (e) { d = null; }
    RD = d;
    drawRide();
  }
  function drawRide() {
    if (RD === undefined) { app.innerHTML = loadingHtml(N('Loading the event.')); return; }
    if (!RD) {
      app.innerHTML = '<section class="band ride"><div class="wrap"><article class="card ride-card"><h1>' + T('Link not found') + '</h1><p class="meta">' + T('This ride link is not valid, or the event was removed.') + '</p></article></div></section>';
      return;
    }
    // The guest's pass: the event above the tear line, the ride offer below it.
    const d = RD, dt = daysTo(d.event_date), disc = d.approved && d.ask_rides;
    app.innerHTML = `<section class="band ride"><div class="wrap"><article class="card ride-card">
  <p class="from">${T('{org} invites you', { org: esc(d.org_name) })}</p>
  <h1>${esc(d.name)}</h1>
  <p class="meta">${T('{date} ({when}). {venue}', { date: esc(fdate(d.event_date)), when: when(dt), venue: esc(d.venue) })}</p>
  <div class="perf" aria-hidden="true"></div>
  ${disc ? '<div class="offer"><b class="num">' + T('{m} off', { m: '$' + num(d.max_off).toFixed(2) }) + '</b><span>' + T('each ride, up to {n} rides, to and from the venue on the event day', { n: num(d.rides) }) + '</span></div>'
      : '<div class="offer muted"><b class="num">' + T('Ride with Grab') + '</b><span>' + T('No discount is set for this event yet. You can still book your ride.') + '</span></div>'}
  <a class="btn main big" href="https://www.grab.com/kh/" rel="noopener">${T('Open Grab')}</a>
  <p class="fine">${T('In the live version, this button opens the Grab app with the discount added to your account. Event Partner is not an official Grab service.')}</p>
</article></div></section>`;
  }

  /* ---------- one click handler for every view ---------- */
  // Send a chat message. The database accepts it only for an approved request.
  app.addEventListener('submit', async ev => {
    const f = ev.target.closest('.chatf');
    if (!f) return;
    ev.preventDefault();
    const ta = f.elements.body, body = ta.value.trim(), btn = $('button[type=submit]', f);
    if (!body) { ta.focus(); return; }
    busy(btn, true, T('Sending'));
    try {
      const m = await q(sb.from('messages').insert({ request_id: f.dataset.req, body: body.slice(0, 1000), from_staff: S.role === 'staff' }).select().single());
      ta.value = ''; ta.style.height = '';
      gotMsg(m);
      // Email the other side. The chat still works if the email fails.
      sb.functions.invoke('notify', { body: { message_id: m.id } }).catch(() => {});
    } catch (e) { toast(friendly(e), true); }
    busy(btn, false);
    if (document.activeElement === btn || document.activeElement === document.body) ta.focus();
  });
  // Enter sends on a computer, Shift+Enter makes a new line. On a phone, Enter makes a new line and the button sends.
  app.addEventListener('keydown', ev => {
    const ta = ev.target.closest ? ev.target.closest('.chatf textarea') : null;
    if (!ta || ev.key !== 'Enter' || ev.shiftKey || ev.isComposing) return;
    if (!(window.matchMedia && matchMedia('(pointer: fine)').matches)) return;
    ev.preventDefault();
    const f = ta.form;
    if (f.requestSubmit) f.requestSubmit(); else f.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
  });
  // The message box grows with the text, up to a few lines.
  app.addEventListener('input', ev => {
    const ta = ev.target.closest ? ev.target.closest('.chatf textarea') : null;
    if (!ta) return;
    ta.style.height = 'auto';
    ta.style.height = Math.min(140, ta.scrollHeight) + 'px';
  });
  app.addEventListener('click', async ev => {
    const t = ev.target;
    const cp = t.closest('[data-copy]');
    if (cp) return copyText(cp.dataset.copy, T('Link copied.'));
    const dc = t.closest('[data-doc]');
    if (dc && TG) {
      // Inside Telegram the PDF opens in the browser.
      try {
        const { data, error } = await sb.storage.from('docs').createSignedUrl(dc.dataset.doc, 600);
        if (error) throw error;
        TG.openLink(data.signedUrl);
      } catch (e) { toast(friendly(e), true); }
      return;
    }
    if (dc) {
      // Open the tab first, so the browser does not block it, then send it to the short-lived link.
      const tab = window.open('', '_blank');
      try {
        const { data, error } = await sb.storage.from('docs').createSignedUrl(dc.dataset.doc, 600);
        if (error) throw error;
        if (tab) tab.location.href = data.signedUrl; else location.href = data.signedUrl;
      } catch (e) { if (tab) tab.close(); toast(friendly(e), true); }
      return;
    }
    const ps = t.closest('[data-poster]');
    if (ps) { const r = S.reqs.find(x => x.id === ps.dataset.poster); if (r) printPoster(r); return; }
    const wd = t.closest('[data-withdraw]');
    if (wd) {
      const r = S.reqs.find(x => x.id === wd.dataset.withdraw);
      if (!r || !(await ask(T('Withdraw this request?'), T('"{n}" will be removed. You can send it again later.', { n: r.name }), T('Withdraw')))) return;
      wd.disabled = true;
      try { await q(sb.from('requests').delete().eq('id', r.id)); await loadAll(); renderOrganizer(); toast(T('Request withdrawn.')); }
      catch (e) { wd.disabled = false; toast(friendly(e), true); }
      return;
    }
    const vf = t.closest('[data-verify]');
    if (vf) {
      vf.disabled = true;
      try { await q(sb.from('organizers').update({ verified: vf.dataset.to === '1' }).eq('id', vf.dataset.verify).select().single()); await loadAll(); renderStaff('organizers'); toast(vf.dataset.to === '1' ? T('Organizer verified.') : T('Verification removed.')); }
      catch (e) { vf.disabled = false; toast(friendly(e), true); }
      return;
    }
    const sv = t.closest('[data-save]');
    if (sv) {
      const tr = sv.closest('tr'), g = n => tr.querySelector('[name=' + n + ']').value;
      const patch = { result_spent: g('spent') === '' ? null : Math.max(0, +g('spent')), result_rides: g('rides') === '' ? null : Math.max(0, Math.round(+g('rides'))), result_new_users: g('newu') === '' ? null : Math.max(0, Math.round(+g('newu'))) };
      sv.disabled = true;
      try { await q(sb.from('requests').update(patch).eq('id', sv.dataset.save).select().single()); await loadAll(); renderStaff('results'); toast(T('Results saved.')); }
      catch (e) { sv.disabled = false; toast(friendly(e), true); }
      return;
    }
    const rf = t.closest('#refresh');
    if (rf) {
      // The icon turns while the data loads. The page is drawn again when it arrives.
      rf.disabled = true; rf.classList.add('turning');
      try { await loadAll(); route(); toast(T('Up to date.')); } catch (e) { rf.disabled = false; rf.classList.remove('turning'); toast(friendly(e), true); }
      return;
    }
    if (t.closest('#csvCopy')) return copyText(csvText(), T('CSV copied. Paste it into a sheet.'));
    if (t.closest('#csvDown')) {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([csvText()], { type: 'text/csv' }));
      a.download = 'event-requests-' + ymd(new Date()) + '.csv';
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 2000);
      return;
    }
    const rb = t.closest('.rbtn');
    if (rb) {
      const id = rb.closest('.row').dataset.id;
      if (S.open.has(id)) S.open.delete(id); else S.open.add(id);
      rb.setAttribute('aria-expanded', String(S.open.has(id)));
      const det = document.getElementById('d-' + id);
      if (det) det.hidden = !S.open.has(id);
    }
  });

  /* ---------- language switch: draw the same view again and keep what people typed ---------- */
  const fieldKey = e => { const row = e.closest('[data-id]'); return (row ? row.dataset.id + '/' : '') + (e.id || e.name) + (e.type === 'checkbox' ? ':' + e.value : ''); };
  redraw = () => {
    if (!S.ready) { if (S.loading) app.innerHTML = loadingHtml(S.loading); return; }
    const keep = new Map($$('input, select, textarea', app).map(e => [fieldKey(e), e.type === 'checkbox' ? e.checked : e.value]));
    drawBar();
    if (RIDE) drawRide();
    else if (PV) drawPortal();
    else if (S.role === 'error') drawError();
    else route();
    if (!keep.size) return;
    $$('input, select, textarea', app).forEach(e => { const k = fieldKey(e); if (!keep.has(k)) return; if (e.type === 'checkbox') e.checked = keep.get(k); else e.value = keep.get(k); });
    ['#fReq', '#fRules'].forEach(s => { const f = $(s); if (f) f.dispatchEvent(new Event('input', { bubbles: true })); });
  };

  /* ---------- start ---------- */
  // Inside Telegram, links to other sites open in the browser, Telegram links open in Telegram,
  // and the logo goes to the first page without loading the app again.
  document.addEventListener('click', ev => {
    if (!TG || ev.defaultPrevented) return;
    const a = ev.target.closest && ev.target.closest('a[href]');
    if (!a) return;
    const url = new URL(a.getAttribute('href'), location.href);
    if (url.origin === location.origin && a.target !== '_blank') {
      if (a.classList.contains('brand')) { ev.preventDefault(); location.hash = ''; }
      return;
    }
    if (!/^https?:$/.test(url.protocol)) return;
    ev.preventDefault();
    try { if (/^(t\.me|telegram\.me)$/.test(url.hostname)) TG.openTelegramLink(url.href); else TG.openLink(url.href); } catch (e) { window.open(url.href, '_blank'); }
  });
  window.addEventListener('hashchange', () => { window.scrollTo(0, 0); route(); });
  document.addEventListener('visibilitychange', async () => {
    if (document.hidden || !S.user || !['staff', 'organizer'].includes(S.role)) return;
    if (Date.now() - S.loadedAt < 30000) return;
    const h = location.hash.slice(1);
    if (h === 'new' || h.startsWith('edit/') || h === 'profile' || h === 'grab/rules') return;
    if ($$('textarea', app).some(x => x.value.trim())) return;
    try { await loadAll(); route(); } catch (e) { /* keep the current view */ }
  });
  sb.auth.onAuthStateChange((event, session) => {
    if (event === 'SIGNED_OUT' && S.user && !PV) setTimeout(boot, 0);
  });
  app.innerHTML = loadingHtml(N('Loading the app.'));
  if (IN_TG && !(window.Telegram && window.Telegram.WebApp)) {
    // Opened by Telegram: load Telegram's script first. Without it, the app works as a normal website.
    const tgs = document.createElement('script');
    tgs.src = 'https://telegram.org/js/telegram-web-app.js';
    tgs.onload = () => { initTelegram(); boot(); };
    tgs.onerror = () => boot();
    document.head.appendChild(tgs);
  } else {
    initTelegram();
    boot();
  }
})();
