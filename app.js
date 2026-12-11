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
  // The bot's Khmer buttons and links add ?lang=km. That choice wins and is kept.
  const ASKED = (q => (q === 'km' || q === 'en' ? q : null))(new URLSearchParams(location.search).get('lang'));
  if (ASKED) { LANG = ASKED; try { localStorage.setItem('ep-lang', LANG); } catch (e) { /* the choice lasts until the page closes */ } }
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
  // The ride page for event guests (/?ride=<code>) opens in any browser. Event Partner itself runs on this website.
  // Organizers sign in with a one-time link from Telegram (/?once=<code>), and someone new sets up an organizer
  // account with one (/?join=<code>). Grab staff and the team's admins sign in with email and password.
  const RIDE = new URLSearchParams(location.search).get('ride');
  const linkCode = k => (c => (c && /^[\w-]{20,100}$/.test(c) ? c : null))(new URLSearchParams(location.search).get(k));
  const ONCE = linkCode('once'), JOIN = linkCode('join'), BIND = linkCode('bind');
  // The bot's "Add another account" link: this browser signs out, the person signs in or signs up, and then that
  // account is linked to their Telegram (bindPending). The code waits in this tab until then.
  const BIND_KEY = 'ep-bind';
  if (BIND) { try { sessionStorage.setItem(BIND_KEY, BIND); } catch (e) { /* the link then does nothing */ } }
  const bindWaiting = () => { try { return sessionStorage.getItem(BIND_KEY) || ''; } catch (e) { return ''; } };
  const ONCE_KEY = 'ep-once'; // the account signed in on this browser: with a one-time link, or with a password
  const POSTER = !!RIDE && new URLSearchParams(location.search).get('poster') === '1'; // the organizer came to print the poster
  // Event Partner no longer runs inside Telegram as a Mini App. A button in an old bot message can still open this page
  // there: Telegram adds its launch data to the address. Then a short note says what to do instead.
  const IN_TG = /tgWebAppData=/.test(location.hash);
  // The one-time code leaves the address at once, so it is not kept in the browser's history.
  // An add-account link (?bind=) stays in the address until its account is linked, so opening it again shows that
  // it no longer works, instead of the plain sign-up page.
  if (!IN_TG && !RIDE && !BIND && /[?&](once|join|lang)=/.test(location.search)) history.replaceState(null, '', location.pathname + location.hash);
  const dropBind = () => { if (/[?&]bind=/.test(location.search)) history.replaceState(null, '', location.pathname + location.hash); };
  const S = { user: null, staff: null, me: null, role: null, rules: null, reqs: [], orgs: [], msgs: [], dec: [], acts: null, actsBy: '', accounts: [], made: null,
    chan: null, open: new Set(), loadedAt: 0, ready: false, loading: '', err: null, bot: undefined, docScans: (() => { try { return JSON.parse(localStorage.getItem('ep-doc-scans') || '{}') || {}; } catch (e) { return {}; } })(),
    once: ONCE, join: JOIN, bindFresh: !!BIND, joinCode: '', joinName: '', onceBad: '', onceUser: null };
  // The demo accounts (the server marks them demo) sign in with email and password in any browser.
  // They stay signed in until Sign out, and they are never linked to anyone's Telegram.
  const isDemo = u => !!(u && u.app_metadata && u.app_metadata.demo);
  // The team's admins make the Grab accounts and read the history. The server marks them admin. No one can change
  // that from the app.
  const isAdmin = u => !!(u && u.app_metadata && u.app_metadata.admin);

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
  const SERVER_TEXT = [N('Only Grab staff can change verification'), N('This request is already decided and cannot be changed'), N('Only Grab staff can change review fields'),
    N('New password should be different from the old password.')];
  void SERVER_TEXT;
  async function q(promise) { const { data, error } = await promise; if (error) throw error; return data; }
  const loadingHtml = k => { S.loading = k; return '<section class="band"><div class="wrap"><p class="loading">' + esc(T(k)) + '</p></div></section>'; };

  /* ---------- scoring model ---------- */
  const TYPES = [N('Education or university'), N('Concert or festival'), N('Tech or business'), N('Sports'), N('Community market'), N('Car or motor show'), N('Other')];
  // Guest groups an organizer can tick. The number is how much the group rides Grab (0 to 5). Add new groups at the end only:
  // requests store the position. The audience score is the best group ticked.
  const AUDG = [[N('High school students')], [N('University students')], [N('Working professionals')], [N('Business owners / entrepreneurs')],
    [N('Families')], [N('Community / interest groups')], [N('General public / mixed audience')], [N('Other')]];
  // Optional audience details. Not scored. Empty means not answered.
  const INTL = [[N('Expats'), 0], [N('International visitors'), 1], [N('Both'), 2], [N('Neither'), 3], [N('Not sure'), 4]];
  const MINORS = [[N('Yes'), 0], [N('No'), 1], [N('Not sure'), 2]];
  // How the organizer knows the number of guests. Each answer shows its own boxes. Not scored.
  const SRC = [[N('Tickets sold or people registered so far'), 0], [N('A past event like this one'), 1], [N('A list of invited guests'), 2], [N('Only the people we plan to reach'), 3]];
  function attendText(r) {
    const a = r.attend_info && typeof r.attend_info === 'object' ? r.attend_info : {}, s = r.attend_source;
    if (s == null) return '';
    const n = v => (v == null || v === '' ? '?' : fmt(v));
    if (+s === 0) return T('{n} tickets sold or registered, counted on {d}', { n: n(a.count), d: a.date ? fdate(a.date) : '?' });
    if (+s === 1) return T('Past event: {e} on {d}. {n} people came.', { e: a.prev_name || '?', d: a.prev_date ? fdate(a.prev_date) : '?', n: n(a.prev_count) });
    if (+s === 2) return T('{i} people invited, {c} said yes so far', { i: n(a.invited), c: n(a.confirmed) });
    return T('Reason: {w}', { w: a.why || '?' });
  }
  // The largest group: one of AUDG (0 to 7), or 8 mixed, or 9 not sure yet. Then about how much of the crowd it is.
  const MAIN_MIXED = 8, MAIN_UNSURE = 9;
  const SHARE = [[N('Less than 25%'), 0], [N('25 to 49%'), 1], [N('50 to 74%'), 2], [N('75 to 100%'), 3], [N('Not sure yet'), 4]];
  const mainText = v => (v == null || v === '' ? '' : num(v) === MAIN_MIXED ? T('Mixed / no main group') : num(v) === MAIN_UNSURE ? T('Not sure yet') : AUDG[num(v)] ? T(AUDG[num(v)][0]) : '');
  // Requests sent before the tick boxes have one answer only. Show it as the closest group.
  const OLD_AUD = { 5: 1, 4: 0, 3: 6, 2: 7, 1: 4, 0: 6 };
  // Age ranges and ways to travel: tick boxes that tell Grab more. They do not change the score.
  const AGES = [[N('15 to 24')], [N('25 to 34')], [N('35 to 44')], [N('45 to 54')], [N('55 and over')]];
  const TRAVEL = [[N('Own car or motorbike')], [N('Grab ride-hailing')], [N('Organizer-provided vehicles or shuttles')], [N('Fully sponsored Grab rides: the organizer or Grab pays, guests ride free')]];
  // When most guests arrive and leave: at one time, over a window, at several set times, or not sure yet.
  const FLOW = [[N('Around the same time'), 0], [N('Gradually throughout the event'), 1], [N('At several set times'), 2], [N('Not sure yet'), 3]];
  const PUDO = [[N('Confirmed'), 0], [N('Possible, but needs coordination'), 1], [N('None identified'), 2], [N('Not sure yet'), 3]];
  const hm = t => (t ? String(t).slice(0, 5) : '');
  const timeRow = t => '<div class="trow"><input type="time" aria-label="' + esc(T('Time')) + '" value="' + esc(hm(t)) + '"><button type="button" class="pk-del" data-deltime aria-label="' + esc(T('Remove')) + '">&times;</button></div>';
  function flowText(x) {
    if (!x || typeof x !== 'object' || x.mode == null) return '';
    const m = +x.mode, l = T(FLOW[m] ? FLOW[m][0] : '');
    if (m === 0) return l + (x.at ? ': ' + hm(x.at) : '');
    if (m === 1) return l + (x.from ? ': ' + hm(x.from) + ' ' + T('to') + ' ' + hm(x.to) : '');
    if (m === 2) return l + ((x.times || []).length ? ': ' + x.times.map(hm).join(', ') : '');
    return l;
  }
  const listText = L => g => (Array.isArray(g) ? g : []).map(Number).filter(i => L[i]).map(i => T(L[i][0])).join(', ');
  const ageText = listText(AGES), travelText = listText(TRAVEL);
  const audGroups = r => (Array.isArray(r.audience_groups) && r.audience_groups.length ? r.audience_groups.map(Number) : r.audience == null ? [] : [OLD_AUD[num(r.audience)]]).filter(i => AUDG[i]);
  const audText = g => (g || []).map(Number).filter(i => AUDG[i]).map(i => T(AUDG[i][0])).join(', ');
  // The young-guest points (0 to 5) come from the ticked age ranges: only 15 to 24 is best, 15 to 24 with one other range is next.
  // Requests sent before the age boxes keep their old answer: show it as the closest age ranges.
  const agesOf = r => (Array.isArray(r.age_groups) && r.age_groups.length ? r.age_groups : ({ 5: [0], 4: [0, 1], 2: [0, 1, 2], 1: [1] })[num(r.under25)] || []);
  const youngOf = ages => { const a = (ages || []).map(Number); return !a.length ? 2 : !a.includes(0) ? 1 : a.length === 1 ? 5 : a.length === 2 ? 4 : 2; };
  // The cities where Grab runs in Cambodia (grab.com/kh/locations). A city outside this list fails the service-area check.
  const CITIES = [N('Phnom Penh'), N('Siem Reap'), N('Sihanoukville'), N('Battambang'), N('Kampot'), N('Bavet'), N('Kampong Cham'), N('Kampong Chhnang'),
    N('Kampong Speu'), N('Kampong Thom'), N('Kandal'), N('Koh Kong'), N('Kratie'), N('Mondul Kiri'), N('Poipet'), N('Preah Vihear'), N('Pursat'),
    N('Ratanak Kiri'), N('Serei Saophoan'), N('Stung Treng'), N('Takeo')];
  const OTHER_CITY = 'other';
  const cityName = c => (!c ? '' : c === OTHER_CITY ? T('Another city') : T(c));
  // The number is the parking points: harder parking means more guests take a ride.
  const PARK = [[N('Sufficient parking expected'), 0], [N('Limited parking'), 2], [N('No on-site parking'), 3], [N('Not sure yet'), 1]];
  // When the event ends sets the late-night points: before 6 pm, 6 to 9 pm, after 9 pm or after midnight.
  const endsOf = (t, ex) => { if (!t) return ex ? num(ex.ends) : 0; const [h, m] = t.split(':').map(Number); return h < 6 ? 2 : h < 18 ? 0 : (h < 21 || (h === 21 && !m)) ? 1 : 2; };
  const END = [[N('Before 6 pm'), 0], [N('6 to 9 pm'), 1], [N('After 9 pm'), 2]];
  const VIS = [[N('Booth on the main walking path')], [N('Stage slot or mention')], [N('Grab logo on posters and tickets')], [N('Grab pickup point at the venue')]];
  // The label of a scored answer, from its points.
  const optLabel = (opts, v) => { const o = opts.find(x => x[1] === num(v)); return o ? T(o[0]) : ''; };
  // The four scored questions, in the same order as the weights. Each one earns 0 to 5 points.
  // The last item is the organizer's optional free-text field for that question. It does not change the score.
  const QS = [
    [N('Audience fit'), N('Mostly students, and most guests are 15 to 24'), N('Form: who attends and the age mix. Check photos from past events.'), 'audience_note'],
    [N('Likely mobility demand'), N('Limited parking and it ends after 9 pm'), N('Form: parking and end time. Check Google Maps or visit.'), 'travel_note'],
    [N('Measurable value'), N('Estimates of people who see Grab and Grab rides, and a PDF or photos'), N('The estimates before the event, and the ride numbers after it.'), 'measure_note'],
    [N('Brand visibility'), N('Booth on the main path, stage slot, logo and a pickup point'), N('The sponsor package and the site map.'), 'brand_note']
  ];
  const NOTE_MAX = 500;
  const SHORT = [N('short notice'), N('outside the service area'), N('rival ride app sponsor'), N('too few people')];
  // The organizer's home: one tab each for open requests, chats with Grab and past events.
  // The tab bar: section links, and Refresh on the right. The page has one Refresh, so it lives here.
  const REFRESH_ICON = '<svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true"><path d="M16.5 10a6.5 6.5 0 1 1-1.9-4.6M16.5 3.5v3.6h-3.6" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  // On a phone the tab bar scrolls sideways, and each page draws it again. Keep the open tab in the middle of it.
  function showOpenTab() {
    const nav = $('.tabs nav'), on = nav && $('a.on', nav);
    if (!on || nav.scrollWidth <= nav.clientWidth) return;
    const r = on.getBoundingClientRect(), n = nav.getBoundingClientRect();
    nav.scrollLeft += (r.left - n.left) - (n.width - r.width) / 2;
  }
  // plain: no Refresh button, for pages with a form that a redraw would clear.
  const tabBar = (links, plain) => '<div class="tabs"><div class="wrap"><nav aria-label="' + esc(T('Sections')) + '">' + links + '</nav>' + (plain ? '' : '<button class="btn small ghost" id="refresh" type="button" aria-label="' + esc(T('Refresh')) + '">' + REFRESH_ICON + '<span class="lbl">' + T('Refresh') + '</span></button>') + '</div></div>';
  const OTABS = [['requests', '#', N('Your requests')], ['messages', '#messages', N('Messages')], ['past', '#past', N('Past events')]];
  const TABS = ['queue', 'messages', 'all', 'organizers', 'budget', 'rules', 'history'];
  const TAB_LABEL = { queue: N('Needs a decision'), messages: N('Messages'), all: N('All requests'), organizers: N('Organizers'), budget: N('Budget'), rules: N('Scoring rules'), history: N('History') };
  // The Admin page.
  const ATABS = [['accounts', N('Grab accounts')], ['rules', N('Scoring rules')], ['history', N('History')], ['password', N('Your password')]];
  // The CSV export stays in English, so that sheets and other tools can read it the same way.
  const ST_WORD = { fund: 'Needs a decision', part: 'Needs a decision, part budget', wait: 'Needs a decision, no budget left', kit: 'Free kit and vouchers', fail: 'Free kit, failed a check', approved: 'Approved', declined: 'Declined' };
  const FIELD = {
    min_weeks: N('Weeks of notice'), min_people: N('Minimum people'), keep_pct: N('Share of the promised crowd Grab plans for (%)'),
    review_line: N('Review line (score)'), budget: N('Monthly budget ($)'), max_off: N('Max discount per ride ($)'), take_pct: N('Guests who use the link (%)'), rides_per_rider: N('Rides per guest')
  };

  const wsum = () => S.rules.weights.reduce((a, b) => a + num(b), 0) || 1;
  // The budget is per month of the event: support approved for an event comes out of the budget of the month the
  // event happens in, whenever it was approved. A month is 'YYYY-MM'.
  const monthOf = d => String(d || '').slice(0, 7);
  const thisMonth = () => { const d = today(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0'); };
  const spentFor = key => S.reqs.filter(r => r.status === 'approved' && monthOf(r.event_date) === key).reduce((t, r) => t + num(r.approved_amount), 0);
  const spentThisMonth = () => spentFor(thisMonth());
  const leftFor = key => Math.max(0, num(S.rules.budget) - spentFor(key));
  // The month's name, with the year when it is not this year.
  const monthName = (key = thisMonth()) => {
    const [y, m] = key.split('-').map(Number), d = new Date(y, m - 1, 1), yr = y !== today().getFullYear() ? ' ' + y : '';
    return (LANG === 'km' && KD ? KD.months[m - 1] : d.toLocaleDateString('en-GB', { month: 'long' })) + yr;
  };
  function staffChecks(r, c) {
    const R = S.rules;
    return [
      [T('At least {n} weeks of notice', { n: R.min_weeks }), c.notice >= num(R.min_weeks) * 7, c.notice < 0 ? T('The date had passed when it was sent.') : T('Sent {n} days before the event.', { n: c.notice })],
      [T("Inside Grab's service area"), !!r.in_area, r.in_area ? T('The venue is inside.') : T('The venue is outside.')],
      [T('No rival ride app sponsor'), !r.rival_sponsor, r.rival_sponsor ? T('A rival ride app sponsors it.') : T('None listed.')],
      [T('At least {n} people after the cut', { n: fmt(R.min_people) }), c.plan >= num(R.min_people), T('Grab plans for {a} of {b} expected.', { a: fmt(c.plan), b: fmt(r.people) })]
    ];
  }
  function ranked(list) {
    const R = S.rules, line = num(R.review_line);
    const rows = list.map(r => {
      const c = Object.assign({ s: [0, 0, 0, 0], p: [0, 0, 0, 0], score: 0, plan: 0, riders: 0, rides: 0, rideCost: 0, booth: 0, cost: 0, dt: daysTo(r.event_date), notice: 0, fi: -1, proof: 0, vis: 0 }, r._c || {});
      const v = r.ai_assessment && r.ai_assessment.verification;
      if (v && typeof v.score === 'number' && isFinite(v.score)) {
        c.score = Math.max(0, Math.min(100, Math.round(v.score)));
        if (Array.isArray(v.criteria_scores) && v.criteria_scores.length === 4) {
          c.s = v.criteria_scores.map(n => Math.max(0, Math.min(5, num(n))));
          const w = (R.weights || [30, 25, 20, 25]).map(num), wsum = w.reduce((a, b) => a + b, 0) || 1;
          c.p = c.s.map((sv, i) => sv / 5 * w[i] / wsum * 100);
        }
      }
      c.checks = staffChecks(r, c);
      return { q: r, c };
    });
    const pass = rows.filter(x => x.c.fi < 0).sort((a, b) => b.c.score - a.c.score || a.c.dt - b.c.dt);
    const fail = rows.filter(x => x.c.fi >= 0).sort((a, b) => a.c.dt - b.c.dt);
    const budget = num(R.budget);
    const committed = spentThisMonth();
    // Each event draws on the budget of its own month, from the top of the list down.
    const left = {};
    for (const x of pass) {
      x.sugg = 0; x.month = monthOf(x.q.event_date);
      if (x.q.status === 'approved' || x.q.status === 'declined') { x.st = x.q.status; continue; }
      if (x.c.score >= line) {
        if (!(x.month in left)) left[x.month] = leftFor(x.month);
        const a = Math.min(x.c.cost, left[x.month]);
        left[x.month] -= a; x.sugg = a;
        x.st = a >= x.c.cost ? 'fund' : a > 0 ? 'part' : 'wait';
      } else x.st = 'kit';
    }
    for (const x of fail) { x.sugg = 0; x.st = x.q.status === 'approved' || x.q.status === 'declined' ? x.q.status : 'fail'; }
    return { rows, pass, fail, committed, budget };
  }

  /* ---------- shared pieces ---------- */
  let tt = 0;
  function toast(msg, bad) {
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
  // Brand photos: each opens the full photo. The picture loads from a short-lived link (see fillShots).
  const shotsHtml = paths => '<div class="shots">' + paths.map(p => '<button class="shot" type="button" data-doc="' + esc(p) + '" aria-label="' + T('Open photo') + '"><img alt="" data-img="' + esc(p) + '"></button>').join('') + '</div>';
  const imgsOf = r => Array.isArray(r.brand_images) ? r.brand_images : [];
  const docBtn = r => '<button class="btn small" type="button" data-doc="' + esc(r.doc_path) + '">' + T('Open PDF') + '</button> <span class="meta">' + esc(r.doc_name) + '</span>';
  // Why staff approved or declined a request (staff only).
  const reasonOf = id => { const d = S.dec.find(x => x.request_id === id); return d ? d.reason : ''; };
  // This organizer's earlier requests that Grab approved, newest first.
  const pastWork = r => S.reqs.filter(x => x.organizer_id === r.organizer_id && x.id !== r.id && x.status === 'approved').sort((a, b) => String(b.event_date).localeCompare(String(a.event_date)));
  /* ---------- chat between Grab and the organizer, like Telegram: chat list on the left, open chat on the right ---------- */
  // One chat per organizer, with all of their events in it. Each message still belongs to one event, shown on it.
  // A chat link can name the organizer or one of their events: an event opens the organizer's chat with it picked.
  const reqOf = id => S.reqs.find(r => r.id === id);
  const ownerOf = m => { const r = reqOf(m.request_id); return r ? r.organizer_id : ''; };
  const threadOf = oid => S.msgs.filter(m => ownerOf(m) === oid);
  const msgsOfReq = id => S.msgs.filter(m => m.request_id === id);
  const hasChat = r => r.status === 'approved' || msgsOfReq(r.id).length > 0;
  const chatEvents = oid => S.reqs.filter(r => r.organizer_id === oid && hasChat(r)).sort((x, y) => soon(x) - soon(y));
  const chatList = () => byLastMessage([...new Set(S.reqs.filter(hasChat).map(r => r.organizer_id))]);
  const chatName = oid => S.role === 'staff' ? orgOf(oid).org_name || T('Unknown organizer') : 'Grab';
  const chatHref = id => (S.role === 'staff' ? '#grab/messages' : '#messages') + (id ? '/' + id : '');
  const initial = s => (String(s || '?').trim()[0] || '?').toUpperCase();
  const hhmm = iso => { const d = new Date(iso); return pad(d.getHours()) + ':' + pad(d.getMinutes()); };
  const isToday = iso => ymd(new Date(iso)) === ymd(new Date());
  const shortDay = iso => { const d = new Date(iso); return LANG === 'km' && KD ? d.getDate() + ' ' + KD.months[d.getMonth()] : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }); };
  const dayLabel = iso => { const d = ymd(new Date(iso)), y = new Date(); y.setDate(y.getDate() - 1); return d === ymd(new Date()) ? T('Today') : d === ymd(y) ? T('Yesterday') : fdate(d); };
  // Chats with the newest message first. Chats with no messages: the next event first.
  const lastAt = oid => { const ms = threadOf(oid); return ms.length ? ms[ms.length - 1].created_at : ''; };
  const soon = r => { const d = daysTo(r.event_date); return d >= 0 ? d : 100000 - d; };
  const firstSoon = oid => Math.min(...chatEvents(oid).map(soon), 1e9);
  const byLastMessage = list => list.slice().sort((a, b) => String(lastAt(b)).localeCompare(String(lastAt(a))) || firstSoon(a) - firstSoon(b));
  // Read state lives in this browser: the time of the last message seen in each chat.
  const seenKey = () => 'ep-seen-' + (S.user ? S.user.id : '');
  const seenMap = () => { try { return JSON.parse(localStorage.getItem(seenKey()) || '{}') || {}; } catch (e) { return {}; } };
  function markSeen(oid) {
    const ms = threadOf(oid);
    if (!ms.length) return;
    try { const s = seenMap(); s[oid] = ms[ms.length - 1].created_at; localStorage.setItem(seenKey(), JSON.stringify(s)); } catch (e) { /* storage is blocked: chats stay unread */ }
  }
  const unreadOf = oid => { const seen = String(seenMap()[oid] || ''); return threadOf(oid).filter(m => (!S.user || m.sender_id !== S.user.id) && String(m.created_at) > seen).length; };
  const unreadChats = () => chatList().filter(oid => unreadOf(oid) > 0).length;
  // Approvals sent before the terms had their own box carry the terms as text after the message: show only the message.
  const noteOf = s => { const t = String(s || ''), p = t.split('\n\n'); return p.length >= 3 && /^(Terms: |លក្ខខណ្ឌ៖ )/.test(p[p.length - 1]) ? p.slice(0, -2).join('\n\n') : t; };
  // A message that carries a Grab decision shows the decision on top.
  function kindTag(m) {
    if (!m.kind) return '';
    const r = reqOf(m.request_id) || {};
    const t = m.kind === 'approve' ? ['ok', r.approved_amount != null ? T('Approved, {m}', { m: money(r.approved_amount) }) : T('Approved')]
      : m.kind === 'decline' ? ['bad', T('Declined')] : ['warn', T('Grab needs details')];
    return '<span class="chip ' + t[0] + '">' + esc(t[1]) + '</span>';
  }
  function bubble(m) {
    const mine = S.user && m.sender_id === S.user.id;
    const who = !mine && S.role === 'staff' && m.from_staff ? 'Grab, ' : '';
    const r = reqOf(m.request_id);
    // Grab asked for details: the organizer gets a button to edit the request and send it again.
    const edit = m.kind === 'info' && S.role === 'organizer' && r && r.status === 'info' ? '<a class="btn small" href="#edit/' + esc(r.id) + '">' + T('Edit and send again') + '</a>' : '';
    const ev = r ? '<span class="bev">' + esc(r.name) + '</span>' : '';
    // An approval carries its terms, folded.
    const terms = m.kind === 'approve' && r && r.status === 'approved' ? '<details class="bterms"><summary>' + T('Terms and conditions') + '</summary>' + termsHtml(r, r.approved_amount) + agreeBoxHtml(r) + '</details>' : '';
    return '<div class="bub' + (mine ? ' me' : '') + (m.kind ? ' dec' : '') + '">' + ev + kindTag(m) + '<p>' + esc(noteOf(m.body)) + '</p>' + terms + edit + '<span class="bmeta">' + who + esc(hhmm(m.created_at)) + '</span></div>';
  }
  function bubblesHtml(ms) {
    if (!ms.length) return '<p class="none meta">' + T('No messages yet.') + '</p>';
    let day = '';
    return ms.map(m => { const d = dayLabel(m.created_at), sep = d !== day ? '<div class="tg-day"><span>' + esc(d) + '</span></div>' : ''; day = d; return sep + bubble(m); }).join('');
  }
  function chatItem(oid, on) {
    const ms = threadOf(oid), last = ms[ms.length - 1], n = unreadOf(oid), name = chatName(oid);
    const lr = last && reqOf(last.request_id);
    const snip = last ? (S.user && last.sender_id === S.user.id ? T('You') + ': ' : '') + (lr ? lr.name + ': ' : '') + noteOf(last.body) : T('No messages yet.');
    return '<a class="tg-item' + (on ? ' on' : '') + '" href="' + chatHref(oid) + '"' + (on ? ' aria-current="true"' : '') + '><span class="tg-av" aria-hidden="true">' + esc(initial(name)) + '</span>' +
      '<span class="tg-main"><span class="tg-top"><b class="tg-name">' + esc(name) + '</b>' + (last ? '<time>' + esc(isToday(last.created_at) ? hhmm(last.created_at) : shortDay(last.created_at)) + '</time>' : '') + '</span>' +
      '<span class="tg-bot"><span class="tg-snip">' + esc(snip) + '</span>' + (n ? '<span class="tg-badge" aria-label="' + esc(T('New message')) + '">' + n + '</span>' : '') + '</span></span></a>';
  }
  // The open chat: who it is with, the messages, and the box to write in, with the event the message is about.
  function chatPane(oid, pick) {
    const evs = chatEvents(oid), ms = threadOf(oid), last = ms[ms.length - 1];
    const cur = (pick && evs.find(r => r.id === pick)) || (last && evs.find(r => r.id === last.request_id)) || evs[0];
    const n = evs.length, name = chatName(oid);
    return '<section class="tg-chat" data-thread="' + esc(oid) + '" aria-label="' + esc(name) + '">' +
      '<header class="tg-head"><a class="tg-back" href="' + chatHref() + '" aria-label="' + esc(T('Back')) + '">&#8249;</a><span class="tg-av" aria-hidden="true">' + esc(initial(name)) + '</span>' +
      '<div class="tg-title"><b>' + esc(name) + '</b><span class="meta">' + (n === 1 ? T('1 event') : T('{n} events', { n })) + '</span></div></header>' +
      '<div class="msgs">' + bubblesHtml(ms) + '</div>' +
      '<form class="chatf" novalidate><label class="chat-ev"><span>' + T('About') + '</span><select name="req" aria-label="' + esc(T('Which event is this message about?')) + '">' +
      evs.map(r => '<option value="' + esc(r.id) + '"' + (cur && r.id === cur.id ? ' selected' : '') + '>' + esc(r.name) + ', ' + esc(fdate(r.event_date)) + '</option>').join('') + '</select></label>' +
      '<div class="chat-row"><textarea name="body" rows="1" maxlength="1000" aria-label="' + esc(T('Write a message')) + '" placeholder="' + esc(T('Write a message')) + '"></textarea>' +
      '<button class="btn main" type="submit">' + T('Send') + '</button></div></form></section>';
  }
  // Connect Telegram: shown above the chats until this account has a Telegram linked. The bot then sends an alert
  // for each new message.
  const tgLinked = () => S.role === 'staff' ? !!(S.staff && S.staff.tg_user_id) : !!(S.me && S.me.tg_chat_id);
  const tgBanner = () => (S.role !== 'staff' && S.role !== 'organizer') ? '' : tgLinked()
    ? '<div class="tgconnect linked" id="tgc"><p><b>' + T('Telegram is linked.') + '</b> ' + T('You get an alert there when you have a new message.') + '</p><button class="btn small" type="button" data-tgunlink>' + T('Unlink Telegram') + '</button></div>' :
    '<div class="tgconnect" id="tgc"><p><b>' + T('Get an alert in Telegram') + '</b> ' + T('when you have a new message.') + '</p><button class="btn small main" type="button" data-tgconnect>' + T('Connect Telegram') + '</button></div>';
  // The whole chat screen. Opening a chat marks it as seen before the list and the tab count are drawn.
  function chatsHtml(openId, empty) {
    const list = chatList(), viaReq = openId && reqOf(openId);
    const oid = viaReq ? viaReq.organizer_id : S.role === 'organizer' && list.length ? list[0] : openId;
    const open = list.includes(oid) ? oid : null;
    if (open) markSeen(open);
    return '<div class="tg' + (open ? ' open' : '') + '"><nav class="tg-list" aria-label="' + esc(T('Messages')) + '">' +
      (list.length ? list.map(x => chatItem(x, x === open)).join('') : '<p class="meta tg-none">' + empty + '</p>') + '</nav>' +
      (open ? chatPane(open, viaReq ? viaReq.id : null) : '<div class="tg-chat tg-pick"><p class="meta">' + T('Select a chat') + '</p></div>') + '</div>';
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
    const oid = ownerOf(m), box = oid ? $('.tg-chat[data-thread="' + oid + '"] .msgs') : null;
    if (box) { box.innerHTML = bubblesHtml(threadOf(oid)); box.scrollTop = box.scrollHeight; if (!document.hidden) markSeen(oid); }
    const list = $('.tg-list');
    if (list) { const openId = box ? oid : null; list.innerHTML = chatList().map(x => chatItem(x, x === openId)).join(''); }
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
    if (S.role === 'admin') return loadAdmin();
    if (S.role === 'organizer') {
      S.rules = null;
      S.reqs = (await q(sb.rpc('organizer_requests'))) || [];
    } else {
      const [rules, reqs] = await Promise.all([loadRules(), q(sb.rpc('staff_requests'))]);
      S.rules = rules;
      S.reqs = reqs || [];
    }
    // Chat messages. If they fail to load, the rest of the app still works.
    try { S.msgs = (await q(sb.from('messages').select('*').order('created_at', { ascending: true }))) || []; } catch (e) { S.msgs = []; }
    if (S.role === 'staff') {
      S.orgs = await q(sb.from('organizers').select('*').order('org_name'));
      // Why staff approved or declined. Staff only. The app still works if this fails to load.
      try { S.dec = (await q(sb.from('decisions').select('*'))) || []; } catch (e) { S.dec = []; }
      // Who did what. The rest of the app still works if it fails to load.
      S.acts = await loadActs();
    }
    if (S.role === 'organizer') S.me = await q(sb.from('organizers').select('*').eq('id', S.user.id).single());
    S.loadedAt = Date.now();
  }
  // The history, newest first. Null when it could not load.
  async function loadActs() {
    try { return (await q(sb.from('activity').select('*').order('at', { ascending: false }).limit(ACT_MAX))) || []; } catch (e) { return null; }
  }
  async function loadRules() {
    const rules = await q(sb.from('rules').select('*').eq('id', 1).single());
    rules.weights = (rules.weights || []).map(Number);
    return rules;
  }
  // The Admin page: the Grab accounts (the admin function reads them), the scoring rules and the history.
  async function loadAdmin() {
    const [list, acts, rules] = await Promise.all([adminCall('list'), loadActs(), loadRules()]);
    S.rules = rules;
    if (!list.accounts) throw new Error(N('The Grab accounts could not load. Try again.'));
    S.accounts = list.accounts;
    S.acts = acts;
    S.loadedAt = Date.now();
  }
  async function adminCall(action, body) {
    try {
      const { data, error } = await sb.functions.invoke('admin', { body: Object.assign({ action }, body || {}) });
      if (!error) return data || { error: 'failed' };
      try { const j = await error.context.json(); if (j) return j; } catch (e) { /* no answer from the server */ }
    } catch (e) { /* no connection */ }
    return { error: 'connection' };
  }

  async function boot() {
    S.ready = false;
    if (RIDE) { drawBar(); S.ready = true; return renderRide(RIDE); }
    if (IN_TG) { drawBar(); S.ready = true; return route(); }
    S.user = null; // so a sign-out here does not start another boot
    const session = await browserSession();
    S.user = session ? session.user : null;
    S.staff = null; S.me = null; S.role = null; S.reqs = []; S.orgs = []; S.msgs = []; S.acts = null; S.accounts = []; S.made = null; S.open.clear(); S.err = null;
    if (S.chan) { try { sb.removeChannel(S.chan); } catch (e) { /* already closed */ } S.chan = null; }
    if (!S.user) { drawBar(); S.ready = true; return route(); }
    app.innerHTML = loadingHtml(N('Loading your workspace.'));
    try {
      const admin = isAdmin(S.user);
      if (!admin) S.staff = await q(sb.from('staff').select('*').eq('user_id', S.user.id).maybeSingle());
      // A Grab account that an admin turned off. Its sign-in can last a few more minutes: it ends here.
      if (S.staff && S.staff.disabled_at) { await endSession(); S.staff = null; S.onceBad = 'off'; drawBar(); S.ready = true; return route(); }
      if (!admin && !S.staff) S.me = await q(sb.from('organizers').select('*').eq('id', S.user.id).maybeSingle());
      const role = admin ? 'admin' : S.staff ? 'staff' : S.me ? 'organizer' : 'none';
      S.role = role;
      if (role !== 'none') await loadAll();
      if (role === 'staff' || role === 'organizer') listen();
      drawBar();
      S.ready = true;
      route();
      if ((role === 'staff' || role === 'organizer') && bindWaiting()) bindPending();
    } catch (e) {
      S.role = 'error';
      S.err = e;
      drawBar();
      S.ready = true;
      drawError();
    }
  }
  // Grab staff, admins and the demo accounts sign in with a password. Organizers sign in with a one-time link from
  // Telegram, and someone new sets up an organizer account with one. Gives the session, or null.
  async function browserSession() {
    let session = null;
    try { session = (await sb.auth.getSession()).data.session; } catch (e) { session = null; }
    const code = S.once, join = S.join;
    S.once = null; S.join = null; S.onceBad = '';
    // Add another account: start signed out, so the person picks the account to link.
    if (S.bindFresh) {
      // The add-account link opens once. A second open, or a copy, shows that the link no longer works.
      S.bindFresh = false;
      app.innerHTML = loadingHtml(N('Opening Event Partner.'));
      const ob = await portalCall('openbind', { code: BIND });
      if (ob.state === 'ok') { if (session) { await endSession(); session = null; } }
      else {
        try { sessionStorage.removeItem(BIND_KEY); } catch (e) { /* nothing to clear */ }
        if (session) toast(T('The Telegram link no longer works. Tap Add another account in the bot again.'), true);
        else S.onceBad = ob.state === 'error' ? 'error' : 'used';
      }
    }
    if (join) {
      // A sign-up link: the form for a new organizer shows until the account is made.
      app.innerHTML = loadingHtml(N('Opening Event Partner.'));
      const r = await portalCall('exchange', { code: join });
      if (r.state === 'join') { S.joinCode = join; S.joinName = r.name || ''; return null; }
      S.onceBad = r.state === 'error' ? 'error' : 'join';
    }
    if (code) {
      app.innerHTML = loadingHtml(N('Signing you in.'));
      const r = await portalCall('exchange', { code });
      let v = null;
      if (r.state === 'approved') {
        if (session && session.user.id !== r.user) await sb.auth.signOut({ scope: 'local' });
        v = await sb.auth.verifyOtp({ token_hash: r.token_hash, type: 'email' });
      }
      if (v && !v.error && v.data.session) { session = v.data.session; keepMark(session.user.id); }
      else S.onceBad = r.state === 'error' ? 'error' : 'used';
    }
    // An old session that this browser did not mark does not open the app. A demo account does, and so does anyone
    // who signed in here with a one-time link or a password.
    let mark = S.onceUser;
    try { mark = localStorage.getItem(ONCE_KEY) || mark; } catch (e) { /* storage is blocked */ }
    if (session && session.user.id !== mark && !isDemo(session.user)) { await sb.auth.signOut({ scope: 'local' }); session = null; }
    return session;
  }
  // This browser stays signed in to this account until Sign out.
  function keepMark(id) {
    S.onceUser = id;
    try { localStorage.setItem(ONCE_KEY, id); } catch (e) { /* it lasts until the page closes */ }
  }
  async function endSession() {
    S.user = null; // so the sign-out below does not start a second boot
    S.onceUser = null;
    try { localStorage.removeItem(ONCE_KEY); } catch (e) { /* storage is blocked */ }
    // Tell the server, but do not wait long. If the server has ended the session already, it answers 403 and the
    // library keeps the old sign-in. So this browser forgets the sign-in itself, whatever the server says.
    try { await Promise.race([sb.auth.signOut({ scope: 'local' }), new Promise(r => setTimeout(r, 3000))]); } catch (e) { /* the session is gone already */ }
    try { Object.keys(localStorage).filter(k => /^sb-.*-auth-token/.test(k)).forEach(k => localStorage.removeItem(k)); } catch (e) { /* storage is blocked */ }
  }
  // After sign-in or sign-up from the bot's "Add another account": link this account to that Telegram.
  async function bindPending() {
    const code = bindWaiting();
    try { sessionStorage.removeItem(BIND_KEY); } catch (e) { /* nothing to clear */ }
    const r = await portalCall('bind', { code });
    dropBind();
    if (r.state === 'ok') {
      if (S.staff) S.staff.tg_user_id = S.staff.tg_user_id || 1;
      if (S.me) S.me.tg_chat_id = S.me.tg_chat_id || 1;
      toast(T('Telegram is connected to this account. The bot will tell you about new messages.'));
    } else toast(T('The Telegram link no longer works. Tap Add another account in the bot again.'), true);
  }
  async function portalCall(action, body) {
    try {
      const { data, error } = await sb.functions.invoke('portal', { body: Object.assign({ action }, body) });
      if (!error) return data || { state: 'error' };
      try { const j = await error.context.json(); if (j && j.state) return j; } catch (e) { /* no answer from the server */ }
    } catch (e) { /* no connection */ }
    return { state: 'error' };
  }

  // Sign out. Grab staff, admins, the demo accounts and organizers who signed up on the website sign in again with
  // their password. An organizer from Telegram opens Event Partner again from the bot, and messages still arrive.
  async function signOut() {
    const tg = S.role === 'organizer' && S.me && S.me.tg_chat_id && !isDemo(S.user);
    const body = !tg ? T('You can sign in again with your email and password.')
      : T('To open Event Partner again, send {cmd} to the Telegram bot.', { cmd: '/link' });
    if (!(await ask(T('Sign out?'), body, T('Sign out')))) return;
    const btn = $('#signout');
    if (btn) btn.disabled = true;
    await endSession();
    S.authTab = 'in';
    history.replaceState(null, '', location.pathname);
    boot();
  }

  function drawError() {
    app.innerHTML = '<section class="band"><div class="wrap narrow"><h1>' + T('Something went wrong') + '</h1><p class="meta">' + esc(friendly(S.err)) + '</p><div class="row-end"><button class="btn main" id="retry" type="button">' + T('Try again') + '</button></div></div></section>';
    $('#retry').onclick = boot;
  }

  function drawBar() {
    if (!S.user) { who.innerHTML = ''; return; }
    const admin = S.role === 'admin', meta = S.user.user_metadata || {};
    const name = admin ? meta.name || S.user.email : S.staff ? S.staff.display_name : S.me ? S.me.org_name : S.user.email;
    const role = admin ? T('Admin') : S.staff ? T('Grab staff') : S.me ? T('Organizer') : '';
    who.innerHTML = '<span class="whoname">' + esc(name) + '</span>' + (role ? '<span class="chip role">' + role + '</span>' : '') +
      '<button class="btn ghost small signout" type="button" id="signout">' + T('Sign out') + '</button>';
  }

  function route() {
    if (RIDE) return;
    if (IN_TG) return renderOldMiniApp();
    let h = decodeURIComponent(location.hash.slice(1));
    if (!S.user) {
      // Someone new with a sign-up link from Telegram sets up an organizer account.
      if (S.joinCode) return renderJoin();
      // #signin, the staff pages (#grab, #grab/...) and #admin show the sign-in for Grab staff and admins.
      return /^(signin|grab(\/.*)?|admin(\/.*)?)$/.test(h) ? renderSignin() : renderOutside();
    }
    // Someone already signed in who opened the sign-in page: their first page.
    if (h === 'signin') { history.replaceState(null, '', location.pathname); h = ''; }
    if (!S.role || S.role === 'error') return;
    if (S.role === 'admin') { const p = h.startsWith('admin/') ? h.slice(6) : ''; return renderAdmin(ATABS.some(t => t[0] === p) ? p : 'accounts'); }
    if (S.role === 'staff') { const p = (h.startsWith('grab/') ? h.slice(5) : 'queue').split('/'); return renderStaff(TABS.includes(p[0]) ? p[0] : 'queue', p[1] || null); }
    if (S.role === 'organizer') {
      if (h === 'new') return renderForm(null);
      if (h.startsWith('edit/')) return renderForm(h.slice(5));
      if (h === 'profile') return renderProfile();
      const p = h.split('/');
      return renderOrganizer(p[0] === 'messages' || p[0] === 'past' ? p[0] : 'requests', p[0] === 'messages' ? p[1] || null : null);
    }
    app.innerHTML = '<section class="band"><div class="wrap narrow"><h1>' + T('No organizer profile') + '</h1><p class="meta">' + T('This account has no organizer profile. Ask Grab staff for access.') + '</p></div></section>';
  }

  /* ---------- outside Telegram ---------- */
  // The bot's username, for the "Open the Telegram bot" button. Empty until the bot is set up.
  async function loadBot() {
    if (S.bot !== undefined) return;
    S.bot = null;
    let v = '';
    try { const r = await q(sb.from('app_settings').select('value').eq('key', 'bot_username').maybeSingle()); v = r ? String(r.value || '').replace(/^@/, '') : ''; } catch (e) { v = ''; }
    S.bot = /^[A-Za-z0-9_]{5,32}$/.test(v) ? v : '';
    if (!S.user && S.ready) redraw();
  }
  // In Khmer, the bot starts in Khmer too.
  const botUrl = () => 'https://t.me/' + S.bot + (LANG === 'km' ? '?start=km' : '');

  /* ---------- an old Mini App button ---------- */
  // A button in an old bot message opens this page inside Telegram. Event Partner opens from link buttons now.
  function renderOldMiniApp() {
    app.innerHTML = '<section class="band tma-join"><div class="wrap"><h1>' + T('Event Partner opens from links now') + '</h1><p class="lede">' +
      T('Close this window and send {cmd} to the bot. You get a button that opens Event Partner, signed in.', { cmd: '<code>/link</code>' }) + '</p></div></section>';
  }
  const madeInTelegram = () => /@telegram\.example\.com$/.test((S.user && S.user.email) || '');

  /* ---------- new organizers ---------- */
  // Someone new sets up an organizer account on the website, with a sign-up link from Telegram. The account is
  // linked to their Telegram, so Event Partner messages come there, and the bot's Open button signs them in.
  function renderJoin() {
    app.innerHTML = `<section class="band tma-join"><div class="wrap">
  <h1>${T('Ask Grab to support your event')}</h1>
  <p class="lede">${T('Set up your organizer account. You only do this once.')}</p>
  <form id="fJoin" class="card" novalidate>
    <div class="f"><label for="j-org" class="req">${T('Organization name')}</label><input id="j-org" autocomplete="organization" maxlength="120"></div>
    <div class="f"><label for="j-name" class="req">${T('Contact person')}</label><input id="j-name" autocomplete="name" maxlength="120" value="${esc(S.joinName)}"></div>
    <div class="f"><label for="j-phone" class="req">${T('Phone')}</label><input id="j-phone" type="tel" autocomplete="tel" maxlength="40"></div>
    <p class="err" id="err" role="alert"></p>
    <button class="btn main big" type="submit">${T('Create my account')}</button>
  </form>
</div></section>`;
    const err = $('#err');
    $('#fJoin').addEventListener('submit', async ev => {
      ev.preventDefault();
      const btn = $('button[type=submit]', ev.currentTarget);
      const body = { code: S.joinCode, org_name: $('#j-org').value.trim(), contact_name: $('#j-name').value.trim(), phone: $('#j-phone').value.trim() };
      const bad = body.org_name.length < 2 ? ['j-org', T('Enter the name of your organization.')]
        : body.contact_name.length < 2 ? ['j-name', T('Enter the name of the contact person.')]
        : !/^\+?[\d\s\-().]{6,20}$/.test(body.phone) ? ['j-phone', T('Enter your phone number.')] : null;
      if (bad) { err.textContent = bad[1]; $('#' + bad[0]).focus(); return; }
      err.textContent = '';
      busy(btn, true, T('Creating your account'));
      const r = await portalCall('register', body);
      if (r.state === 'approved') {
        // The link is used up now. The new account replaces any account signed in on this browser.
        S.joinCode = '';
        try { await sb.auth.signOut({ scope: 'local' }); } catch (e) { /* no one was signed in */ }
        const v = await sb.auth.verifyOtp({ token_hash: r.token_hash, type: 'email' });
        if (!v.error && v.data && v.data.session) { keepMark(v.data.session.user.id); toast(T('Welcome. Your organizer account is ready.')); boot(); return; }
        busy(btn, false);
        err.innerHTML = T('Your account is ready, but this browser could not sign in. Send {cmd} to the bot for a new link.', { cmd: '<code>/link</code>' });
        return;
      }
      busy(btn, false);
      if (r.state === 'invalid') { S.joinCode = ''; S.onceBad = 'join'; route(); return; }
      err.textContent = r.state === 'bad' ? T('Check your answers and try again.') : T('The account could not be created. Try again.');
    });
  }

  /* ---------- sign in ---------- */
  const OFF_TEXT = N('This Grab account is turned off. Ask the Event Partner team to turn it on.');
  // Why the last sign-in did not work, on the first page and on the sign-in page.
  function badHtml() {
    const cmd = { cmd: '<code>/link</code>' };
    const t = S.onceBad === 'used' ? T('This sign-in link no longer works. Each link works once, for 15 minutes. Send {cmd} to the bot for a new one.', cmd)
      : S.onceBad === 'join' ? T('This sign-up link no longer works. Each link works once, for 15 minutes. Send {cmd} to the bot for a new one.', cmd)
      : S.onceBad === 'off' ? T(OFF_TEXT)
      : S.onceBad === 'error' ? T('Event Partner could not sign you in. Check your connection, then open the link again.') : '';
    return t ? '<p class="once-bad" role="alert">' + t + '</p>' : '';
  }
  // Everyone with a password signs in here: organizers who signed up on the website, Grab staff, the Event Partner
  // team (admins) and the demo accounts. Organizers who use Telegram sign in with a link from the bot.
  function renderSignin() {
    app.innerHTML = `<section class="band tma-join"><div class="wrap">
  <h1>${T('Sign in')}</h1>
  <p class="lede">${T('Sign in with your email and password. If you use the Telegram bot, send it {cmd} for a sign-in link.', { cmd: '<code>/link</code>' })}</p>
  ${badHtml()}
  <form id="fIn" class="card" novalidate>
    <div class="f"><label for="in-email" class="req">${T('Email')}</label><input id="in-email" type="email" autocomplete="email" required></div>
    <div class="f"><label for="in-pw" class="req">${T('Password')}</label><input id="in-pw" type="password" autocomplete="current-password" required></div>
    <p class="err" id="err" role="alert"></p>
    <button class="btn main big" type="submit">${T('Sign in')}</button>
  </form>
  <p class="small tma-alt"><a href="#">${T('Back')}</a></p>
</div></section>`;
    wireSignin($('#fIn'), $('#err'), 'in');
  }

  // The email and password sign-in, on the sign-in page and on the first page's Sign in tab. p: the id prefix.
  function wireSignin(form, err, p) {
    form.addEventListener('submit', async ev => {
      ev.preventDefault();
      const btn = $('button[type=submit]', ev.currentTarget);
      const mail = $('#' + p + '-email').value.trim(), password = $('#' + p + '-pw').value;
      if (!mail || !password) { err.textContent = T('Enter your email and password.'); return; }
      err.textContent = '';
      busy(btn, true, T('Signing in'));
      const { data, error } = await sb.auth.signInWithPassword({ email: mail, password });
      if (error) {
        busy(btn, false);
        const m = error.message || '';
        err.textContent = /banned/i.test(m) ? T(OFF_TEXT) : /invalid/i.test(m) ? T('The email or password is not right.') : friendly(error);
        return;
      }
      const user = (data && (data.user || (data.session && data.session.user))) || null;
      if (!isDemo(user) && !isAdmin(user)) {
        // Grab staff and organizers sign in here. A Grab account that an admin turned off does not.
        let staff = null, org = null;
        try { staff = user && (await sb.from('staff').select('user_id, disabled_at').eq('user_id', user.id).maybeSingle()).data; } catch (e) { staff = null; }
        if (!staff) try { org = user && (await sb.from('organizers').select('id').eq('id', user.id).maybeSingle()).data; } catch (e) { org = null; }
        if ((!staff && !org) || (staff && staff.disabled_at)) {
          try { await sb.auth.signOut({ scope: 'local' }); } catch (e) { /* the session is gone already */ }
          busy(btn, false);
          if (staff) err.textContent = T(OFF_TEXT);
          else err.innerHTML = T('This account signs in from Telegram. Send {cmd} to the bot for a one-time link.', { cmd: '<code>/link</code>' });
          return;
        }
      }
      keepMark(user.id);
      S.onceBad = '';
      if (location.hash === '#signin') history.replaceState(null, '', location.pathname);
      boot();
    });
  }

  // Signed out: what Event Partner is for, the sign-up for new organizers, and the sign-in for everyone else.
  function renderOutside() {
    loadBot();
    const cmd = { cmd: '<code>/link</code>' };
    // A sample ticket shows what organizers get: their event, where it stands, and the steps ahead.
    const sample = '<div class="card ticket sample" data-tone="warn" aria-hidden="true">' + stubHtml(inDays(42), 42) + '<div class="tbody"><div class="req-top"><h3>' + T('Your event') + '</h3><span class="chip warn">' + T('In Grab review') + '</span></div>' +
      timeline({ step: 2 }) + '</div></div>';
    // Sign up opens only from the bot's one-time link (a bind code waits in this tab). The website on its own shows
    // the log-in form, and a button to the bot for someone new.
    const canUp = !!bindWaiting();
    const tab = canUp && S.authTab !== 'in' ? 'up' : 'in';
    const dead = S.onceBad === 'used' || S.onceBad === 'join';
    const signinForm = `<form id="fSi" class="up" novalidate>
      <div class="f"><label for="si-email" class="req">${T('Email')}</label><input id="si-email" type="email" autocomplete="email" required></div>
      <div class="f"><label for="si-pw" class="req">${T('Password')}</label><input id="si-pw" type="password" autocomplete="current-password" required></div>
      <p class="err" id="si-err" role="alert"></p>
      <button class="btn main big" type="submit">${T('Log in')}</button>
    </form>`;
    app.innerHTML = `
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
  </div>
  ${dead ? `<div class="card auth"><div class="join dead">${badHtml()}<a class="btn main big" id="newLink" href="${esc(S.bot ? botUrl() : '#')}" rel="noopener">${T('Get a new link in Telegram')}</a><p class="small">${T('The new link opens your account. Each link works once, for 15 minutes.')}</p></div></div>` : (canUp ? `<div class="card auth"><div class="join">
    ${badHtml()}
    <div class="authtabs" role="tablist"><button type="button" role="tab" data-authtab="up" aria-selected="${tab === 'up'}">${T('Sign up')}</button><button type="button" role="tab" data-authtab="in" aria-selected="${tab === 'in'}">${T('Log in')}</button></div>
    <div class="authpane" data-pane="up"${tab === 'up' ? '' : ' hidden'}>
    <form id="fUp" class="up" novalidate>
      <div class="f"><label for="up-org" class="req">${T('Organization or club name')}</label><input id="up-org" autocomplete="organization" maxlength="120" required></div>
      <div class="f"><label for="up-name" class="req">${T('Your name')}</label><input id="up-name" autocomplete="name" maxlength="120" required></div>
      <div class="f"><label for="up-phone" class="req">${T('Phone')}</label><input id="up-phone" type="tel" autocomplete="tel" maxlength="40" required></div>
      <div class="f"><label for="up-email" class="req">${T('Email')}</label><input id="up-email" type="email" autocomplete="email" maxlength="200" required></div>
      <div class="f"><label for="up-pw" class="req">${T('Password')}</label><input id="up-pw" type="password" autocomplete="new-password" minlength="8" maxlength="72" required><span class="hint">${T('At least 8 characters.')}</span></div>
      <p class="err" id="up-err" role="alert"></p>
      <button class="btn main big" type="submit">${T('Create account')}</button>
    </form>
    </div>
    <div class="authpane" data-pane="in"${tab === 'in' ? '' : ' hidden'}>
    ${signinForm}
    <p class="small">${T('Organizers, Grab staff and the Event Partner team sign in here. Use Telegram? Send {cmd} to the bot.', cmd)}</p>
    </div>
  </div></div>` : `<div class="card auth"><div class="join">
    ${badHtml()}
    <h2 class="auth-h">${T('Log in')}</h2>
    ${signinForm}
    <p class="small">${T('Organizers, Grab staff and the Event Partner team sign in here. Use Telegram? Send {cmd} to the bot.', cmd)}</p>
    <div class="newhere"><p><b>${T('New organizer?')}</b> ${T('Sign up through the Event Partner Telegram bot. It sends you a link that opens the sign-up form.')}</p>
      <a class="btn big" id="tgSignup" href="${esc(S.bot ? botUrl() : '#')}" target="_blank" rel="noopener">${T('Sign up in Telegram')}</a></div>
  </div></div>`)}
</div></section>`;
    // A used or old link from the bot: the page shows only that, and the way to a new link. No sign-up or log-in
    // form here, so a forwarded link leads nowhere. The website on its own shows only the log-in form.
    if (dead) {
      if (!S.bot) loadBot().then(() => { const a = $('#newLink'); if (a && S.bot) a.href = botUrl(); });
      return;
    }
    wireSignin($('#fSi'), $('#si-err'), 'si');
    if (!canUp) {
      if (!S.bot) loadBot().then(() => { const a = $('#tgSignup'); if (a && S.bot) a.href = botUrl(); });
      return;
    }
    // The Sign up and Sign in tabs show one form at a time.
    $$('[data-authtab]').forEach(b => b.addEventListener('click', () => {
      S.authTab = b.dataset.authtab;
      $$('[data-authtab]').forEach(x => x.setAttribute('aria-selected', String(x === b)));
      $$('[data-pane]').forEach(x => { x.hidden = x.dataset.pane !== S.authTab; });
      const first = $('[data-pane="' + S.authTab + '"] input'); if (first) first.focus();
    }));
    // Sign-up: the portal function makes the account, then the browser signs in with the password.
    const f = $('#fUp'), err = $('#up-err');
    f.addEventListener('submit', async ev => {
      ev.preventDefault();
      const v = id => $('#' + id).value.trim();
      const body = { action: 'signup', code: bindWaiting(), org_name: v('up-org'), contact_name: v('up-name'), phone: v('up-phone'), email: v('up-email').toLowerCase(), password: $('#up-pw').value };
      const bad = body.org_name.length < 2 ? ['up-org', T('Enter your organization name.')]
        : body.contact_name.length < 2 ? ['up-name', T('Enter your name.')]
        : !/^\+?[\d\s\-().]{6,20}$/.test(body.phone) ? ['up-phone', T('Enter a phone number, for example 012 345 678.')]
        : !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(body.email) ? ['up-email', T('Enter a valid email address.')]
        : body.password.length < 8 ? ['up-pw', T('Use at least 8 characters for the password.')] : null;
      if (bad) { err.textContent = bad[1]; $('#' + bad[0]).focus(); return; }
      err.textContent = '';
      const btn = $('button[type=submit]', f);
      busy(btn, true, T('Creating your account'));
      let res = null;
      try { res = (await sb.functions.invoke('portal', { body })).data; } catch (e) { res = null; }
      const state = res && res.state;
      if (state !== 'ok') {
        busy(btn, false);
        err.textContent = state === 'taken' ? T('This email already has an account. Sign in instead.') : state === 'bad' ? T('Check the details and try again.')
          : state === 'nolink' ? T('This sign-up link no longer works. Each link works once, for 15 minutes. Send {cmd} to the bot for a new one.', { cmd: '/link' })
          : T('Event Partner could not make your account. Try again in a minute.');
        return;
      }
      // The new account is already linked to the Telegram that sent the link, so the link is done.
      try { sessionStorage.removeItem(BIND_KEY); } catch (e) { /* nothing to clear */ }
      dropBind();
      const { data, error } = await sb.auth.signInWithPassword({ email: body.email, password: body.password });
      const user = data && (data.user || (data.session && data.session.user));
      if (error || !user) { busy(btn, false); err.textContent = T('Your account is ready. Sign in with your email and password.'); return; }
      keepMark(user.id);
      await boot();
      if (res.linked) toast(T('Telegram is connected to this account. The bot will tell you about new messages.'));
    });
  }

  /* ---------- organizer ---------- */
  function stage(r) {
    const dt = r._dt != null ? r._dt : daysTo(r.event_date);
    if (r.status === 'declined') return { label: T('Declined'), tone: 'bad', step: 3 };
    if (r.status === 'approved') {
      if (dt < 0) return r.result_rides != null ? { label: T('Finished, results in'), tone: 'ok', step: 4 } : { label: T('Finished'), tone: 'ok', step: 3 };
      return { label: T('Approved'), tone: 'ok', step: 3 };
    }
    if (num(r._fi) >= 0) return { label: T('Free kit'), tone: 'muted', step: 3, skip: true };
    if (!r._selected) return { label: T('Free kit and vouchers'), tone: 'muted', step: 3, skip: true };
    if (r.status === 'info') return { label: T('Grab needs details'), tone: 'warn', step: 2 };
    return { label: T('In Grab review'), tone: 'warn', step: 2 };
  }
  // The four steps of a request. The first one shows the day it was sent, when there is one.
  function timeline(sg, sentAt) {
    const names = [sentAt ? T('Sent {d}', { d: esc(shortDay(sentAt)) }) : T('Sent'), T('Checked'), sg.skip ? T('No review needed') : T('Grab decision'), T('Results')];
    return '<ol class="tl" aria-label="' + esc(T('Progress')) + '">' + names.map((n, i) => '<li class="' + (i < sg.step ? 'done' : i === sg.step ? 'now' : '') + '">' + n + '</li>').join('') + '</ol>';
  }
  const AGREEMENT_VERSION = '2026-04-v1';
  const TERMS_LISTS = {};
  const AGREE_PREFIX = 'Confirmed agreement for ';
  const agreedOf = r => !!(r && r.agreement_confirmed_at && r.agreement_version);
  function agreementSnapshot(r) {
    const { list: packs } = packagesOf(r);
    const chosen = r.grab_package ? packs.find(p => p.key === r.grab_package) : null;
    return {
      version: AGREEMENT_VERSION,
      request_id: r.id,
      code: r.code || '',
      event_name: r.name || '',
      event_date: r.event_date || '',
      venue: r.venue || '',
      approved_amount: r.approved_amount,
      grab_package: r.grab_package || null,
      package_name: chosen ? chosen.name : null,
      support: chosen && chosen.sup ? chosen.sup.types : null,
      benefits: chosen ? chosen.benefits : null
    };
  }
  // The items the organizer ticks one by one, from the terms drawn just before (termsHtml fills TERMS_LISTS).
  function agreeItems(r) {
    const L = TERMS_LISTS[r.id] || { shared: [], gets: [], gives: [], terms: [] };
    return [].concat(
      (L.shared || []).map(x => ({ group: 'shared', text: x })),
      L.gives.map(x => ({ group: 'gives', text: x })),
      L.gets.map(x => ({ group: 'gets', text: x })),
      L.terms.map(x => ({ group: 'terms', text: x })));
  }
  // Proof of the agreement: when, which version, and every item the organizer ticked.
  function agreeProofHtml(r) {
    const snap = r.agreement_snapshot && typeof r.agreement_snapshot === 'object' ? r.agreement_snapshot : {};
    const items = Array.isArray(snap.checked_items) ? snap.checked_items : [];
    const when = r.agreement_confirmed_at ? new Date(r.agreement_confirmed_at).toLocaleString(LANG === 'km' ? 'km-KH' : 'en-GB', { dateStyle: 'medium', timeStyle: 'short' }) : '';
    return '<div class="agree-proof"><p><span class="chip ok">' + T('Agreement confirmed') + '</span></p>' +
      '<p class="meta">' + esc(T('Confirmed on {d}. Agreement version {v}.', { d: when, v: r.agreement_version || '' })) + '</p>' +
      (items.length ? '<details class="more"><summary>' + T('What the organizer agreed to ({n} items)', { n: items.length }) + '</summary><ul class="agree-list done">' + items.map(x => '<li>' + esc(x.text || x) + '</li>').join('') + '</ul></details>' : '') + '</div>';
  }
  function agreeBoxHtml(r) {
    if (!r || r.status !== 'approved') return '';
    if (agreedOf(r)) return agreeProofHtml(r);
    if (S.role !== 'organizer') return '<p class="meta agree-wait">' + T('Waiting for the organizer to confirm the agreement.') + '</p>';
    const items = agreeItems(r), id = esc(r.id);
    const HEAD = { shared: T('Shared goals and expected outcomes'), gives: T('Grab gives'), gets: T('Grab gets'), terms: T('Terms and conditions') };
    let group = '';
    const rows = items.map((x, i) => {
      const h = x.group !== group ? '<p class="agree-h">' + HEAD[x.group] + '</p>' : '';
      group = x.group;
      return h + '<label class="ck"><input type="checkbox" data-agree-item="' + id + '" value="' + i + '"> <span>' + esc(x.text) + '</span></label>';
    }).join('');
    return '<div class="agree-box" data-agree-box="' + id + '"><p class="agree-title"><b>' + T('Check each item to confirm the agreement') + '</b></p>' +
      '<p class="meta agree-count" data-agree-count="' + id + '">' + T('{a} of {b} checked', { a: 0, b: items.length + 1 }) + '</p>' + rows +
      '<label class="ck agree-final"><input type="checkbox" data-agree-ck="' + id + '"> <span>' + T('I have read and agree to the terms and conditions.') + '</span></label>' +
      '<button class="btn main small" type="button" data-agree="' + id + '" disabled>' + T('Confirm agreement') + '</button></div>';
  }
  function levelHtml(r) {
    if (r.status === 'approved') {
      const ag = agreedOf(r);
      const box = agreeBoxHtml(r);
      return '<div class="level"><p><b>' + T('Approved: up to {m} in support.', { m: money(r.approved_amount) }) + '</b>' + (ag ? ' <span class="chip ok">' + T('Agreement confirmed') + '</span>' : '') + '</p></div>' +
        '<details class="more"' + (ag ? '' : ' open') + '><summary>' + T('Terms and conditions') + '</summary>' + termsHtml(r, r.approved_amount) + box + '</details>';
    }
    if (r.status === 'declined') return '<p class="level">' + T("Grab can't fund this event this time. Your free kit below still works.") + '</p>';
    const fi = r._fi != null ? num(r._fi) : -1;
    if (fi >= 0) return '<p class="level">' + T('This request did not pass one check: <b>{c}</b>. You still get the free kit: a ride link, a QR code and a poster. You can also buy ride vouchers for your guests.', { c: esc(T(SHORT[fi])) }) + '</p>';
    // Organizers see the outcome, never the score or the points.
    if (!r._selected) return '<p class="level">' + T('Not selected for Grab review this time. You get the free kit, and you can buy ride vouchers for your guests.') + '</p>';
    if (r.status === 'info') return '<p class="level">' + T('Grab needs more details. Reply in Messages, or edit your request and send it again.') + '</p>';
    return '<p class="level">' + T('Grab reviews requests every week.') + '</p>';
  }
  // Advice for an open request, without points. Each tip shows only when that answer can still improve.
  function tipsHtml(r) {
    const out = [];
    if (r._need_est) out.push(T('Add your estimates of the people who will see Grab and the Grab rides.'));
    if (r._need_vis) out.push(T('Give Grab more visibility, such as a booth on the main walking path or a stage mention.'));
    return out.length ? '<details class="more"><summary>' + T('How to make your request stronger') + '</summary><ul class="tips">' + out.map(t => '<li>' + t + '</li>').join('') + '</ul></details>' : '';
  }
  function resultsHtml(r) {
    if (r.result_rides == null) return '';
    return '<div class="res"><div><b>' + fmt(r.result_rides) + '</b><span>' + T('rides') + '</span></div><div><b>' + fmt(r.result_new_users) + '</b><span>' + T('new Grab users') + '</span></div><div><b>' + money(r.result_spent) + '</b><span>' + T('Grab spent') + '</span></div></div>';
  }
  // One request as a ticket: the date on the stub, then the name, where it stands, and what the organizer can do.
  function orgCard(r) {
    const dt = r._dt != null ? r._dt : daysTo(r.event_date), sg = stage(r), open = r.status === 'info';
    const acts = (open ? '<a class="btn" href="#edit/' + esc(r.id) + '">' + T('Edit') + '</a><button class="btn danger" type="button" data-withdraw="' + esc(r.id) + '">' + T('Withdraw') + '</button>' : '') +
      (hasChat(r) ? '<a class="btn soft" href="#messages/' + esc(r.id) + '">' + T('Message Grab') + '</a>' : '');
    return '<article class="card req ticket" data-tone="' + sg.tone + '">' + stubHtml(r.event_date, dt) + '<div class="tbody">' +
      '<div class="req-top"><div><h3>' + esc(r.name) + '</h3><p class="meta">' + esc(r.venue || T('Venue not given')) + (r.code ? ' · #' + esc(r.code) : '') + '</p></div><span class="chip ' + sg.tone + '">' + esc(sg.label) + '</span></div>' +
      timeline(sg, r.created_at) +
      (r.decision_note ? '<p class="msg"><b>' + T('Message from Grab:') + '</b> ' + esc(noteOf(r.decision_note)) + '</p>' : '') +
      levelHtml(r) + resultsHtml(r) +
      (r.doc_path ? '<div class="doc"><span>' + T('Attached: {f}', { f: esc(r.doc_name) }) + '</span><button class="btn small" type="button" data-doc="' + esc(r.doc_path) + '">' + T('Open PDF') + '</button></div>' : '') +
      (imgsOf(r).length ? shotsHtml(imgsOf(r)) : '') +
      (open ? tipsHtml(r) : '') +
      (acts ? '<div class="row-end">' + acts + '</div>' : '') +
      '</div></article>';
  }
  function renderOrganizer(tab, chatId) {
    const me = S.me;
    const dtOf = r => (r._dt != null ? r._dt : daysTo(r.event_date));
    // Open requests: the newest one first, so a request you just sent is at the top.
    const sentAt = r => new Date(r.created_at || 0).getTime();
    const upcoming = S.reqs.filter(r => dtOf(r) >= 0).sort((a, b) => sentAt(b) - sentAt(a) || dtOf(a) - dtOf(b));
    const past = S.reqs.filter(r => dtOf(r) < 0).sort((a, b) => dtOf(b) - dtOf(a));
    // The tab already names the list, so the heading is for screen readers only.
    const head = h => '<h2 class="sr">' + h + '</h2>';
    const body = tab === 'messages'
      ? head(T('Messages')) + tgBanner() + chatsHtml(chatId, T('Chat opens when Grab replies to a request.'))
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
    showOpenTab();
  }

  function renderProfile() {
    const me = S.me, viaTg = madeInTelegram();
    const status = me.verified ? T('verified by Grab') : T('not verified yet');
    app.innerHTML = `
<div class="org-page"><section class="band head"><div class="wrap head-grid"><div><h1>${T('Your profile')}</h1><p class="sub">${T('Grab uses these details to contact you about your requests.')}</p></div><div class="head-actions"><a class="btn" href="#">${T('Back to requests')}</a></div></div></section>
<section class="band"><div class="wrap"><form id="fProf" class="card profile" novalidate>
  <div class="f"><label for="p-org" class="req">${T('Organization name')}</label><input id="p-org" maxlength="120" value="${esc(me.org_name)}"></div>
  <div class="f"><label for="p-name" class="req">${T('Contact person')}</label><input id="p-name" maxlength="120" value="${esc(me.contact_name)}"></div>
  <div class="two">
    <div class="f"><label for="p-phone">${T('Phone')}</label><input id="p-phone" type="tel" maxlength="40" value="${esc(me.phone)}"></div>
    <div class="f"><label for="p-tg">${T('Telegram (optional)')}</label><input id="p-tg" maxlength="60" value="${esc(me.telegram)}"></div>
  </div>
  <p class="meta">${viaTg ? T('You sign in with Telegram. Status: {s}.', { s: status }) : T('Email: {e}. Status: {s}.', { e: esc(me.email || S.user.email), s: status })}</p>
  <p class="err" id="err" role="alert"></p>
  <div class="row-end"><a class="btn" href="#">${T('Cancel')}</a><button class="btn main" type="submit">${T('Save profile')}</button></div>
</form></div></section></div>`;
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

  // While the organizer fills in the form: their ticket takes shape, and the must-pass checks update. No score and no points.
  const FORM_SECS = ['About the event', 'Who comes to your event', 'How guests get there', 'Shared goals and expected outcomes', 'Your offer to Grab', 'Support requested from Grab'];
  function liveHtml(v, c) {
    const name = v.name ? esc(v.name) : '<span class="empty-name">' + T('Event name') + '</span>';
    return '<div class="card ticket mini" aria-hidden="true">' + stubHtml(v.event_date, v.event_date ? c.dt : null) + '<div class="tbody"><h3>' + name + '</h3><p class="meta">' + esc(v.venue || T('Venue')) + '</p></div></div>';
  }
  // When an organizer sends a request again after Grab asked for details, the fields they changed are saved with it
  // (old and new values), so Grab staff check only those. Each field: its key, its label and how to show a value.
  const yesNo = v => (v ? T('Yes') : T('No'));
  const CHANGES = [
    ['name', N('Event name'), v => v], ['event_type', N('Event type'), v => (TYPES[v] ? T(TYPES[v]) : '')], ['event_date', N('Event date'), v => (v ? fdate(v) : '')], ['end_date', N('End date'), v => (v ? fdate(v) : '')], ['city', N('City'), cityName],
    ['start_time', N('Start time'), v => (v ? String(v).slice(0, 5) : '')], ['end_time', N('End time'), v => (v ? String(v).slice(0, 5) : '')], ['venue', N('Venue'), v => v], ['people', N('People expected'), v => fmt(v)],
    ['rival_sponsor', N('Does another ride app sponsor this event?'), yesNo],
    ['audience_groups', N('Who attends'), audText], ['arrival', N('Arrival'), flowText], ['departure', N('Departure'), flowText], ['pudo', N('Pickup and drop-off area'), v => optLabel(PUDO, v)], ['attend_source', N('How they know the number'), v => optLabel(SRC, v)], ['main_group', N('Largest group'), mainText], ['main_share', N('Share of the largest group'), v => optLabel(SHARE, v)], ['intl', N('Expats or international visitors'), v => optLabel(INTL, v)], ['minors', N('Guests under 18'), v => optLabel(MINORS, v)], ['age_groups', N('Ages'), ageText], ['travel_modes', N('How guests get there'), travelText], ['parking', N('Parking'), v => optLabel(PARK, v)],
    ['visibility', N('Brand visibility'), v => (v || []).map(i => (VIS[i] ? T(VIS[i][0]) : '')).filter(Boolean).join(', ')],
    ['ask_rides', N('Ride discounts for your guests'), yesNo], ['ask_app', N('Promotion of your event in the Grab app'), yesNo], ['booth_fee', N('Booth fee for Grab to pay ($)'), v => money(v)],
    ['est_reach', N('People who will see Grab (optional)'), v => (v == null ? '' : fmt(v))], ['est_rides', N('Grab rides you expect (optional)'), v => (v == null ? '' : fmt(v))],
    ['audience_note', N('Audience fit'), v => v], ['travel_note', N('Likely mobility demand'), v => v], ['measure_note', N('Measurable value'), v => v], ['brand_note', N('Brand visibility'), v => v],
    ['doc_name', N('Document'), v => v], ['proposal', N('Packages'), v => (isProp(v) ? v.packs.map((p, i) => packName(p, i) + (p.value != null ? ' ' + usd(p.value) : '')).join(', ') : '')], ['brand_images', N('Brand photos'), v => String((v || []).length)]
  ];
  const blank = v => (v == null || v === '' || (Array.isArray(v) && !v.length) ? null : v);
  const same = (a, b) => JSON.stringify(blank(a)) === JSON.stringify(blank(b));
  const changesOf = (before, after) => CHANGES.filter(c => c[0] in after && !same(before[c[0]], after[c[0]])).map(c => [c[0], before[c[0]] == null ? null : before[c[0]], after[c[0]]]);
  const changeLines = r => (Array.isArray(r.changes) ? r.changes : []).map(x => { const c = CHANGES.find(y => y[0] === x[0]); return c ? T(c[1]) + ': ' + (c[2](x[1]) || '-') + ' → ' + (c[2](x[2]) || '-') : ''; }).filter(Boolean);
  const resent = r => r.status === 'submitted' && !!r.resent_at;
  // Each organizer names its own tiers: one organizer's "Gold" is not another's. The name is typed, with a price.
  function parseBrandNote(raw, vis) {
    const text = String(raw || '').trim();
    const lines = text ? text.split(/\r?\n/) : [];
    const tiers = [], rows = [], extra = [];
    const splitTier = s => {
      const m = s.match(/^(.*?)\s*\(([^()]+)\)\s*$/);
      if (!m) return { name: s === 'Package' ? '' : s, value: '' };
      return { name: m[1].trim() === 'Package' ? '' : m[1].trim(), value: m[2].trim() };
    };
    for (const line of lines) {
      if (line.startsWith('Packages:')) {
        line.slice(9).split('|').map(s => s.trim()).filter(Boolean).forEach(s => tiers.push(splitTier(s)));
      } else if ((line.startsWith('- ') || line.startsWith('* ')) && tiers.length) {
        const isCustom = line.startsWith('* ');
        const body = line.slice(2);
        const idx = body.lastIndexOf(':');
        const label = (idx >= 0 ? body.slice(0, idx) : body).trim();
        const picked = idx >= 0 ? body.slice(idx + 1).split(',').map(s => s.trim()).filter(Boolean) : [];
        const cols = tiers.map((t, ti) => picked.includes(t.name || ('Package ' + (ti + 1))) || picked.includes(t.name || 'Package'));
        if (isCustom) rows.push({ custom: true, label, cols });
        else rows.push({ custom: false, label, cols });
      } else if (line.trim()) {
        extra.push(line);
      }
    }
    if (!tiers.length) tiers.push({ name: '', value: '' });
    const stdRows = rows.filter(r => !r.custom);
    const std = VIS.map((o, i) => {
      const hit = stdRows[i];
      if (hit) return { label: hit.label === T('Benefits') ? '' : hit.label, cols: hit.cols };
      const cols = tiers.map((_, ti) => ti === 0 && (vis || []).map(Number).includes(i));
      return { label: '', cols };
    });
    const custom = stdRows.slice(VIS.length).concat(rows.filter(r => r.custom));
    return { tiers, std, custom, note: extra.join('\n') };
  }
  // The price of one tier, in dollars: what the organizer asks for that package.
  /* ---------- the offer: shared benefits, packages, and the support asked for each package ---------- */
  // Stored in requests.proposal ({ v: 2, shared, packs, support }). A request sent before it keeps its old package
  // table in brand_note, and Grab still sees that one. Organizers ask: nothing here is approved or paid for yet.
  const TIERS = [['exclusive', N('Exclusive')], ['diamond', N('Diamond')], ['gold', N('Gold')], ['silver', N('Silver')], ['regular', N('Regular')], ['other', N('Other')]];
  const BENS = [
    ['usage', N('Expected Grab usage')],
    ['logo', N('Logo placement and branding'), N("Describe where Grab's logo will appear.")],
    ['social', N('Social media, website or email promotion'), N('Describe the channels, content, and planned promotion.')],
    ['stage', N('Stage mentions or speaking opportunities'), N('Describe the stage mentions or speaking opportunities included.')],
    ['passes', N('Guest passes or hospitality for Grab representatives'), N('Describe the passes, seating, and hospitality included.')],
    ['intro', N('Business or community introductions'), N('Describe the businesses or communities Grab could connect with.')]
  ];
  const SUPS = [['rides', N('Ride discounts for guests')], ['app', N('Promotion of your event in the Grab app')], ['booth', N('Booth fee paid by Grab')], ['other', N('Other in-kind support')]];
  const IMG_MAX = 4;
  const propId = () => Math.random().toString(36).slice(2, 10);
  const newPack = () => ({ id: propId(), tier: '', custom: '', value: '', ben: {}, extra: [], cond: '' });
  const newSupport = pkg => ({ id: propId(), pkg: pkg || '', types: {}, alt: '', alt_note: '' });
  const isProp = p => !!(p && typeof p === 'object' && p.v === 2 && Array.isArray(p.packs));
  const USD_RE = /^\d+(\.\d{1,2})?$/;
  // The name of a package: its tier, or the custom name for Other. A package with no tier yet: Package 1, 2, ...
  const tierName = k => { const t = TIERS.find(x => x[0] === k); return t ? T(t[1]) : ''; };
  const packName = (p, i) => (p.tier === 'other' ? String(p.custom || '').trim() : p.tier ? tierName(p.tier) : '') || T('Package {n}', { n: i + 1 });
  const usd = v => (v == null || v === '' ? '' : '$' + Number(v).toLocaleString('en-US', { minimumFractionDigits: Number(v) % 1 ? 2 : 0, maximumFractionDigits: 2 }));
  // A saved offer back into the form. Hidden answers come back too, so they return if the box is ticked again.
  function propDraftOf(saved) {
    if (!isProp(saved)) { const p = newPack(); return { shared: [''], packs: [p], support: [newSupport(p.id)] }; }
    const packs = saved.packs.map(p => ({ id: p.id || propId(), tier: p.tier || '', custom: p.name || '', value: p.value == null ? '' : String(p.value),
      ben: Object.fromEntries(Object.entries(p.ben || {}).map(([k, b]) => [k, Object.assign({ on: true }, b, k === 'usage' ? { pct: b && b.pct != null ? String(b.pct) : '' } : {}, k === 'logo' ? { imgs: (b && b.imgs) || [], files: [] } : {})])),
      extra: (p.extra || []).map(x => ({ id: propId(), name: x.name || '', text: x.text || '' })), cond: p.cond || '' }));
    const support = (saved.support || []).map(s => ({ id: s.id || propId(), pkg: s.pkg || '', alt: s.alt === true ? 'yes' : s.alt === false ? 'no' : '', alt_note: s.alt_note || '',
      types: Object.fromEntries(Object.entries(s.types || {}).map(([k, t]) => [k, Object.assign({ on: true }, t, { khr: t && t.khr != null ? String(t.khr) : '', users: t && t.users != null ? String(t.users) : '', rides_per_user: t && t.rides_per_user != null ? String(t.rides_per_user) : '', pct: t && t.pct != null ? String(t.pct) : '', usd: t && t.usd != null ? String(t.usd) : '' })])) }));
    return { shared: (saved.shared || []).length ? saved.shared.slice() : [''], packs: packs.length ? packs : [newPack()], support, sources: saved.sources || null };
  }
  // What is sent: only the boxes that are ticked, and only the answers that show. Blank is null, not 0.
  function cleanProp(P) {
    const ids = new Set(P.packs.map(p => p.id));
    const txt = (s, n) => String(s || '').trim().slice(0, n);
    const num2 = s => (String(s).trim() === '' || !USD_RE.test(String(s).trim()) ? null : Math.round(+s * 100) / 100);
    const packs = P.packs.map(p => {
      const ben = {};
      BENS.forEach(([k]) => {
        const b = p.ben[k];
        if (!b || !b.on) return;
        if (k === 'usage') { const s = String(b.pct ?? '').trim(); ben.usage = { pct: s === '' || isNaN(+s) ? null : Math.round(+s * 10) / 10 }; return; }
        ben[k] = Object.assign({ text: txt(b.text, 600) }, k === 'logo' ? { imgs: (b.imgs || []).slice(0, IMG_MAX) } : {});
      });
      return { id: p.id, tier: p.tier || null, name: p.tier === 'other' ? txt(p.custom, 60) : null, value: num2(p.value), ben,
        extra: p.extra.filter(x => txt(x.name, 80) || txt(x.text, 600)).map(x => ({ name: txt(x.name, 80), text: txt(x.text, 600) })), cond: txt(p.cond, 600) };
    });
    const support = P.support.filter(s => ids.has(s.pkg)).map(s => {
      const types = {};
      SUPS.forEach(([k]) => {
        const t = s.types[k];
        if (!t || !t.on) return;
        if (k === 'rides') {
          const n = String(t.khr ?? '').trim(), u = String(t.users ?? '').trim(), rpu = String(t.rides_per_user ?? '').trim(), pc = String(t.pct ?? '').trim();
          types.rides = { khr: /^\d+$/.test(n) ? +n : null, users: /^\d+$/.test(u) ? +u : null, rides_per_user: /^\d+$/.test(rpu) ? +rpu : null, pct: pc !== '' && !isNaN(+pc) ? Math.round(+pc * 10) / 10 : null, text: txt(t.text, 600) };
        }
        else if (k === 'app') types.app = { text: txt(t.text, 600) };
        else if (k === 'booth') types.booth = { usd: num2(t.usd ?? '') };
        else types.other = { name: txt(t.name, 80), text: txt(t.text, 600), usd: num2(t.usd ?? '') };
      });
      return Object.assign({ id: s.id, pkg: s.pkg, types, alt: s.alt === 'yes' ? true : s.alt === 'no' ? false : null }, s.alt === 'yes' ? { alt_note: txt(s.alt_note, 600) } : {});
    });
    return Object.assign({ v: 2, shared: P.shared.map(x => txt(x, 600)).filter(Boolean), packs, support }, P.sources ? { sources: P.sources } : {});
  }
  // The first thing to fix before sending, with the box it belongs to: [element id, message].
  function propProblem(P) {
    if (!P.shared.some(x => String(x).trim())) return ['sh-0', T('Describe at least one shared benefit.')];
    for (let i = 0; i < P.packs.length; i++) {
      const p = P.packs[i], id = 'pk-' + p.id;
      if (!p.tier) return [id + '-tier', T('Choose a tier for {p}.', { p: packName(p, i) })];
      if (p.tier === 'other' && !String(p.custom).trim()) return [id + '-custom', T('Add the custom package name.')];
      const v = String(p.value).trim();
      if (v === '') return [id + '-value', T('Add the requested value for {p}.', { p: packName(p, i) })];
      if (!USD_RE.test(v)) return [id + '-value', T('Use a number of 0 or more, with up to 2 decimals. For example 500 or 499.50.')];
      let done = 0;
      for (const [k] of BENS) {
        const b = p.ben[k];
        if (!b || !b.on) continue;
        if (k === 'usage') {
          const s = String(b.pct ?? '').trim();
          if (s === '') return [id + '-b-usage-pct', T('Add the percentage.')];
          if (isNaN(+s) || +s < 0 || +s > 100) return [id + '-b-usage-pct', T('Use a percentage from 0 to 100.')];
        } else if (!String(b.text || '').trim()) return [id + '-b-' + k + '-text', T('Describe this benefit.')];
        done++;
      }
      for (const x of p.extra) {
        const n = String(x.name).trim(), t = String(x.text).trim();
        if (!n && !t) continue;
        if (!n) return [id + '-x-' + x.id + '-name', T('Add the benefit name.')];
        if (!t) return [id + '-x-' + x.id + '-text', T('Describe this benefit.')];
        done++;
      }
      if (!done) return [id + '-b-usage', T('Tick at least one benefit for {p}, and fill it in.', { p: packName(p, i) })];
    }
    const ids = new Set(P.packs.map(p => p.id));
    const live = P.support.filter(s => s.pkg === '' || ids.has(s.pkg));
    if (!live.length) return ['sp-add', T('Add the support you need from Grab.')];
    for (const s of live) {
      const id = 'sp-' + s.id;
      if (!s.pkg) return [id + '-pkg', T('Choose the package this support is for.')];
      const on = SUPS.filter(([k]) => s.types[k] && s.types[k].on);
      if (!on.length) return [id + '-t-rides', T('Tick at least one kind of support.')];
      for (const [k] of on) {
        const t = s.types[k];
        if (k === 'rides') {
          if (String(t.users ?? '').trim() !== '' && !/^\d+$/.test(String(t.users).trim())) return [id + '-t-rides-users', T('Use a whole number of users.')];
          if (String(t.rides_per_user ?? '').trim() !== '' && !/^\d+$/.test(String(t.rides_per_user).trim())) return [id + '-t-rides-rpu', T('Use a whole number of rides.')];
          const pc = String(t.pct ?? '').trim();
          if (pc !== '' && (isNaN(+pc) || +pc < 0 || +pc > 100)) return [id + '-t-rides-pct', T('Use a percentage from 0 to 100.')];
          if (String(t.khr ?? '').trim() !== '' && !/^\d+$/.test(String(t.khr).trim())) return [id + '-t-rides-khr', T('Use a whole number of riel, like 5000.')];
        }
        if (k === 'app' && !String(t.text || '').trim()) return [id + '-t-app-text', T('Describe the promotion you need.')];
        if ((k === 'booth' || k === 'other') && String(t.usd ?? '').trim() !== '' && !USD_RE.test(String(t.usd).trim())) return [id + '-t-' + k + '-usd', T('Use a number of 0 or more, with up to 2 decimals. For example 500 or 499.50.')];
        if (k === 'other' && !String(t.name || '').trim()) return [id + '-t-other-name', T('Add what the support is.')];
        if (k === 'other' && !String(t.text || '').trim()) return [id + '-t-other-text', T('Describe this support.')];
      }
      if (!s.alt) return [id + '-alt-yes', T('Say if other support would work.')];
      if (s.alt === 'yes' && !String(s.alt_note).trim()) return [id + '-alt-note', T('Describe what other support would work.')];
    }
    return null;
  }
  // The old columns that the score and the cost read, from the primary package's offer (without combining flags across packages).
  function propLegacy(C) {
    const s0 = C.support[0];
    const t0 = (s0 && s0.types) || {};
    const p0 = (s0 && C.packs.find(p => p.id === s0.pkg)) || C.packs[0];
    const vis = new Set();
    if (p0 && p0.ben) { if (p0.ben.stage) vis.add(1); if (p0.ben.logo) vis.add(2); }
    return {
      ask_rides: !!t0.rides, ask_app: !!t0.app,
      booth_fee: Math.round(t0.booth && t0.booth.usd != null ? t0.booth.usd : 0),
      visibility: [...vis].sort()
    };
  }

  // The form: one shared-benefit row each, one card per package, one support block per package.
  const fe = (id, label, ctrl, opts = {}) => '<div class="f"' + (opts.wrap || '') + '><label for="' + id + '"' + (opts.req ? ' class="req"' : '') + '>' + label + '</label>' + (opts.above ? '<span class="hint above">' + opts.above + '</span>' : '') + ctrl + (opts.hint ? '<span class="hint">' + opts.hint + '</span>' : '') + '</div>';
  const area = (id, path, value, ph, rows) => '<textarea id="' + id + '" class="short" data-p="' + path + '" maxlength="600"' + (ph ? ' placeholder="' + esc(ph) + '"' : '') + (rows ? ' rows="' + rows + '"' : '') + '>' + esc(value || '') + '</textarea>';
  const unitIn = (id, path, value, unit, before, mode, ph) => '<div class="unit' + (before ? '' : ' sfx') + '">' + (before ? '<span aria-hidden="true">' + unit + '</span>' : '') +
    '<input id="' + id + '" type="text" inputmode="' + (mode || 'decimal') + '" data-p="' + path + '" value="' + esc(value == null ? '' : value) + '"' + (ph ? ' placeholder="' + esc(ph) + '"' : '') + ' autocomplete="off">' + (before ? '' : '<span aria-hidden="true">' + unit + '</span>') + '</div>';
  function sharedHtml(P) {
    return P.shared.map((s, i) => '<div class="rowx" data-id="sh' + i + '">' + area('sh-' + i, 'shared.' + i, s, T('Describe a shared benefit or expected outcome.')) +
      (P.shared.length > 1 ? '<button type="button" class="btn small ghost" data-del-shared="' + i + '" aria-label="' + esc(T('Remove shared benefit {n}', { n: i + 1 })) + '">' + T('Remove') + '</button>' : '') + '</div>').join('');
  }
  // Simple examples shown in the empty boxes.
  const BEN_PH = {
    logo: N('For example: Grab logo on posters, tickets and the stage banner.'),
    social: N('For example: 3 Facebook posts and 1 email to 5,000 people.'),
    stage: N('For example: the host thanks Grab 2 times on stage.'),
    passes: N('For example: 4 VIP passes and front-row seats.'),
    intro: N('For example: meet the 20 shop owners at the market.')
  };
  function benefitHtml(p, k, label, prompt) {
    const id = 'pk-' + p.id + '-b-' + k, b = p.ben[k] || {}, path = 'packs.' + p.id + '.ben.' + k;
    let more = '';
    if (b.on && k === 'usage') more = fe(id + '-pct', T('What percentage of attendees do you estimate will use Grab to travel to the event?'), unitIn(id + '-pct', path + '.pct', b.pct, '%', false, 'decimal', T('For example: 20')), { req: true, hint: T('An estimate of attendee usage, not a confirmed number for Grab usage.') });
    else if (b.on) {
      more = fe(id + '-text', T(prompt), area(id + '-text', path + '.text', b.text, BEN_PH[k] ? T(BEN_PH[k]) : ''), { req: true });
      if (k === 'logo') {
        const shots = (b.imgs || []).map((pth, j) => '<span class="shotx"><img alt="" data-img="' + esc(pth) + '"><button class="btn small" type="button" data-del-img="' + p.id + ':s:' + j + '">' + T('Remove') + '</button></span>')
          .concat((b.files || []).map((x, j) => '<span class="shotx"><img alt="" src="' + esc(x.url) + '"><button class="btn small" type="button" data-del-img="' + p.id + ':f:' + j + '">' + T('Remove') + '</button></span>'));
        more += fe(id + '-img', T('Upload placement images or mockups (optional)'), '<div class="shots edit"' + (shots.length ? '' : ' hidden') + '>' + shots.join('') + '</div><input id="' + id + '-img" type="file" accept="image/jpeg,image/png,image/webp" multiple data-logo-files="' + p.id + '">',
          { hint: T('Up to 4 images, 5 MB each. They upload when you send the request.') + (b.files && b.files.length ? ' ' + T('{n} waiting to upload.', { n: b.files.length }) : '') });
      }
    }
    return '<div class="ben' + (b.on ? ' on' : '') + '"><label class="ck"><input type="checkbox" id="' + id + '" data-p="' + path + '.on"' + (b.on ? ' checked' : '') + '> ' + T(label) + '</label>' + (more ? '<div class="ben-more">' + more + '</div>' : '') + '</div>';
  }
  function packHtml(P, p, i) {
    const id = 'pk-' + p.id, path = 'packs.' + p.id;
    return '<article class="pack" data-id="' + id + '">' +
      '<div class="pack-h"><h3 data-pack-name="' + p.id + '">' + esc(packName(p, i)) + '</h3><span class="chip ok">' + T('In-kind only') + '</span>' +
      (P.packs.length > 1 ? '<button type="button" class="btn small ghost" data-del-pack="' + p.id + '">' + T('Remove package') + '</button>' : '') + '</div>' +
      '<div class="two">' + fe(id + '-tier', T('Package tier'), '<select id="' + id + '-tier" data-p="' + path + '.tier"><option value="">' + T('Choose a tier') + '</option>' + TIERS.map(t => opt(t[0], T(t[1]), p.tier)).join('') + '</select>', { req: true }) +
      fe(id + '-value', T('Requested in-kind contribution value (USD)'), unitIn(id + '-value', path + '.value', p.value, '$', true, 'decimal', T('For example: 500')), { req: true, hint: T("The value of the in-kind support you ask Grab for with this package. It is not cash.") }) + '</div>' +
      (p.tier === 'other' ? fe(id + '-custom', T('Custom package name'), '<input id="' + id + '-custom" type="text" maxlength="60" data-p="' + path + '.custom" value="' + esc(p.custom) + '" placeholder="' + esc(T('For example: Campus Partner')) + '">', { req: true }) : '') +
      '<fieldset class="f bens"><legend class="req">' + T('What benefits are included for Grab?') + '</legend>' +
      BENS.map(b => benefitHtml(p, b[0], b[1], b[2])).join('') +
      p.extra.map(x => '<div class="ben extra" data-id="' + id + '-x-' + x.id + '">' +
        fe(id + '-x-' + x.id + '-name', T('Benefit name'), '<input id="' + id + '-x-' + x.id + '-name" type="text" maxlength="80" data-p="' + path + '.extra.' + x.id + '.name" value="' + esc(x.name) + '" placeholder="' + esc(T('For example: Grab photo booth')) + '">', { req: true }) +
        fe(id + '-x-' + x.id + '-text', T('Description'), area(id + '-x-' + x.id + '-text', path + '.extra.' + x.id + '.text', x.text, T('Say what Grab gets.')), { req: true }) +
        '<button type="button" class="btn small ghost" data-del-extra="' + p.id + ':' + x.id + '">' + T('Remove benefit') + '</button></div>').join('') +
      '<button type="button" class="btn small" data-add-extra="' + p.id + '">' + T('+ Add another benefit') + '</button></fieldset>' +
      fe(id + '-cond', T('Conditions or exclusivity (optional)'), area(id + '-cond', path + '.cond', p.cond, T('For example: Grab is the only ride app at the event.'))) +
      '</article>';
  }
  function supportHtml(P, s) {
    const id = 'sp-' + s.id, path = 'support.' + s.id, ix = P.packs.findIndex(p => p.id === s.pkg);
    const taken = new Set(P.support.filter(x => x !== s && x.pkg).map(x => x.pkg));
    const pkgSel = '<select id="' + id + '-pkg" data-p="' + path + '.pkg"><option value="">' + T('Choose a package') + '</option>' +
      P.packs.map((p, i) => '<option value="' + esc(p.id) + '"' + (p.id === s.pkg ? ' selected' : '') + (taken.has(p.id) ? ' disabled' : '') + ' data-pack-opt="' + p.id + '">' + esc(packName(p, i)) + '</option>').join('') + '</select>';
    const t = k => s.types[k] || {}, tp = k => path + '.types.' + k;
    const more = k => {
      const tid = id + '-t-' + k;
      if (k === 'rides') return '<div class="two">' +
        fe(tid + '-users', T('Users (optional)'), '<input id="' + tid + '-users" type="text" inputmode="numeric" data-p="' + tp(k) + '.users" value="' + esc(t(k).users || '') + '" placeholder="' + esc(T('For example: 200')) + '">') +
        fe(tid + '-rpu', T('Rides per user (optional)'), '<input id="' + tid + '-rpu" type="text" inputmode="numeric" data-p="' + tp(k) + '.rides_per_user" value="' + esc(t(k).rides_per_user || '') + '" placeholder="' + esc(T('For example: 2')) + '">') +
        '</div><div class="two">' +
        fe(tid + '-pct', T('Discount % (optional)'), unitIn(tid + '-pct', tp(k) + '.pct', t(k).pct, '%', true, 'decimal', T('For example: 50'))) +
        fe(tid + '-khr', T('Discount per ride (KHR, optional)'), unitIn(tid + '-khr', tp(k) + '.khr', t(k).khr, 'KHR', false, 'numeric', T('For example: 5000')), { hint: T('A whole number of riel. Leave blank if you do not know yet.') }) +
        '</div>' +
        fe(tid + '-text', T('Details (optional)'), area(tid + '-text', tp(k) + '.text', t(k).text, T('For example: for guests going to and from the venue on the event day.')));
      if (k === 'app') return fe(tid + '-text', T('Describe the promotion you need'), area(tid + '-text', tp(k) + '.text', t(k).text, T('For example: a banner in the Grab app for 1 week before the event.')), { req: true });
      if (k === 'booth') return fe(tid + '-usd', T('Booth fee (USD, optional)'), unitIn(tid + '-usd', tp(k) + '.usd', t(k).usd, '$', true, 'decimal', T('For example: 200')), { hint: T('Leave blank if you do not know it yet.') });
      return fe(tid + '-name', T('What is the support?'), '<input id="' + tid + '-name" type="text" maxlength="80" data-p="' + tp(k) + '.name" value="' + esc(t(k).name || '') + '" placeholder="' + esc(T('For example: free parking for Grab drivers')) + '">', { req: true }) +
        fe(tid + '-text', T('Description'), area(tid + '-text', tp(k) + '.text', t(k).text, T('Say what you need and when.')), { req: true }) +
        fe(tid + '-usd', T('Value (USD, optional)'), unitIn(tid + '-usd', tp(k) + '.usd', t(k).usd, '$', true, 'decimal', T('For example: 100')));
    };
    return '<article class="pack support" data-id="' + id + '">' +
      '<div class="pack-h"><h3 data-support-name="' + s.id + '">' + esc(ix >= 0 ? T('Support for {p}', { p: packName(P.packs[ix], ix) }) : T('Support request')) + '</h3>' +
      (P.support.length > 1 ? '<button type="button" class="btn small ghost" data-del-support="' + s.id + '">' + T('Remove') + '</button>' : '') + '</div>' +
      fe(id + '-pkg', T('Which package is this support for?'), pkgSel, { req: true, hint: T('Each package can have one support request.') }) +
      '<fieldset class="f bens"><legend class="req">' + T('What support do you need from Grab?') + '</legend>' +
      SUPS.map(([k, label]) => '<div class="ben' + (t(k).on ? ' on' : '') + '"><label class="ck"><input type="checkbox" id="' + id + '-t-' + k + '" data-p="' + tp(k) + '.on"' + (t(k).on ? ' checked' : '') + '> ' + T(label) + '</label>' + (t(k).on ? '<div class="ben-more">' + more(k) + '</div>' : '') + '</div>').join('') + '</fieldset>' +
      '<fieldset class="f"><legend class="req">' + T('If Grab cannot give this, would other support work?') + '</legend><div class="ckrow">' +
      ['yes', 'no'].map(v => '<label class="ck"><input type="radio" id="' + id + '-alt-' + v + '" name="' + id + '-alt" value="' + v + '" data-p="' + path + '.alt"' + (s.alt === v ? ' checked' : '') + '> ' + (v === 'yes' ? T('Yes') : T('No')) + '</label>').join('') + '</div>' +
      (s.alt === 'yes' ? fe(id + '-alt-note', T('What other support would work?'), area(id + '-alt-note', path + '.alt_note', s.alt_note, T('For example: ride vouchers instead of a discount.')), { req: true }) : '') + '</fieldset>' +
      '</article>';
  }
  function offerHtml(P) {
    const free = P.packs.some(p => !P.support.some(s => s.pkg === p.id)) || P.support.some(s => !s.pkg);
    return {
      shared: sharedHtml(P),
      packs: P.packs.map((p, i) => packHtml(P, p, i)).join(''),
      support: P.support.map(s => supportHtml(P, s)).join('') + (P.packs.length > P.support.length || !P.support.length ? '<button type="button" class="btn small" id="sp-add" data-add-support' + (free ? '' : ' disabled') + '>' + T('+ Add support for another package') + '</button>' : '')
    };
  }
  // Puts a value from the form into the draft: "packs.<id>.ben.logo.text", "support.<id>.types.rides.khr", "shared.0".
  function setPath(P, path, v) {
    const seg = path.split('.');
    let o = P;
    for (let i = 0; i < seg.length - 1; i++) {
      const s = seg[i];
      o = Array.isArray(o) ? (/^\d+$/.test(s) ? o[+s] : o.find(x => x.id === s)) : (o[s] == null ? (o[s] = {}) : o[s]);
      if (!o) return;
    }
    const last = seg[seg.length - 1];
    if (Array.isArray(o)) { if (/^\d+$/.test(last)) o[+last] = v; } else o[last] = v;
  }

  // Grab's view of an offer: shared benefits, each package with its benefits and the support it asks for.
  // Staff can pick packages to talk about. That only starts a discussion: approving stays the Approve button.
  function benefitLines(p) {
    const out = [];
    BENS.forEach(([k, label]) => {
      const b = p.ben[k];
      if (!b) return;
      if (k === 'usage') out.push({ label: T(label), text: b.pct != null ? T('{n}% of attendees (estimate)', { n: b.pct }) : '' });
      else out.push({ label: T(label), text: b.text || '', imgs: k === 'logo' ? b.imgs || [] : [] });
    });
    (p.extra || []).forEach(x => out.push({ label: x.name, text: x.text }));
    return out;
  }
  function supportLines(s) {
    const out = [];
    const t = s.types || {};
    if (t.rides) {
      const rp = [];
      if (t.rides.pct != null) rp.push(T('{p}% off', { p: t.rides.pct }));
      if (t.rides.khr != null) rp.push(T('up to {k} KHR per ride', { k: fmt(t.rides.khr) }));
      if (t.rides.rides_per_user != null) rp.push(T('{n} rides per user', { n: fmt(t.rides.rides_per_user) }));
      if (t.rides.users != null) rp.push(T('for {u} users', { u: fmt(t.rides.users) }));
      out.push(T('Ride discounts for guests') + (rp.length ? ': ' + rp.join(', ') : '') + (t.rides.text ? '. ' + t.rides.text : ''));
    }
    if (t.app) out.push(T('Promotion of your event in the Grab app') + (t.app.text ? ': ' + t.app.text : ''));
    if (t.booth) out.push(T('Booth fee paid by Grab') + ': ' + (t.booth.usd != null ? usd(t.booth.usd) : T('amount not known yet')));
    if (t.other) out.push((t.other.name || T('Other in-kind support')) + (t.other.usd != null ? ' (' + usd(t.other.usd) + ')' : '') + (t.other.text ? ': ' + t.other.text : ''));
    out.push(s.alt === true ? T('Other support would work: {t}', { t: s.alt_note || '' }) : s.alt === false ? T('Other support would not work.') : '');
    return out.filter(Boolean);
  }
  function proposalHtml(r, staff) {
    const P = r.proposal;
    if (!isProp(P)) return '';
    const picked = new Set(Array.isArray(r.discuss_packages) ? r.discuss_packages : []);
    const li = a => '<ul class="plist">' + a.map(x => '<li>' + x + '</li>').join('') + '</ul>';
    const packs = P.packs.map((p, i) => {
      const s = (P.support || []).find(x => x.pkg === p.id);
      const bens = benefitLines(p).map(b => '<b>' + esc(b.label) + '</b>' + (b.text ? ': ' + esc(b.text) : '') + (b.imgs && b.imgs.length ? shotsHtml(b.imgs) : ''));
      return '<article class="pview">' +
        '<div class="pack-h"><h5>' + (staff ? '<label class="ck pick-d"><input type="checkbox" name="discuss" value="' + esc(p.id) + '"' + (picked.has(p.id) ? ' checked' : '') + '> ' : '') + esc(packName(p, i)) + (staff ? '</label>' : '') + '</h5>' +
        '<span class="chip ok">' + T('In-kind only') + '</span>' + (staff && picked.has(p.id) ? '<span class="chip warn">' + T('For discussion') + '</span>' : '') + '</div>' +
        '<p class="meta">' + (p.value != null ? T('Requested in-kind value: {m}', { m: usd(p.value) }) : T('No value given')) + '</p>' +
        (bens.length ? '<h6>' + T('Grab gets') + '</h6>' + li(bens) : '') +
        (p.cond ? '<h6>' + T('Conditions or exclusivity') + '</h6><p>' + esc(p.cond) + '</p>' : '') +
        '<h6>' + T('Support asked for this package') + '</h6>' + (s ? li(supportLines(s).map(esc)) : '<p class="meta">' + T('No support asked for this package.') + '</p>') +
        '</article>';
    }).join('');
    return '<section class="offer-view">' +
      (P.shared.length ? '<h4>' + T('Shared benefits') + '</h4>' + li(P.shared.map(esc)) : '') +
      '<h4>' + T('Packages') + '</h4>' +
      (staff ? '<form class="discuss" data-discuss="' + esc(r.id) + '"><p class="hint">' + T('Selecting packages starts a discussion; it does not confirm approval or funding.') + '</p>' : '') +
      '<div class="pviews">' + packs + '</div>' +
      (staff ? '<button class="btn small" type="submit">' + T('Select packages for discussion') + '</button></form>' : '') +
      '</section>';
  }

  function renderForm(id) {
    const ex = id ? S.reqs.find(r => r.id === id) : null;
    if (id && (!ex || ex.status !== 'info')) { toast(T('This request can no longer be edited.'), true); location.hash = ''; return; }
    const d = ex || { name: '', event_type: '', event_date: '', end_date: '', city: '', venue: '', in_area: true, rival_sponsor: null, people: '', audience_groups: [], attend_source: null, attend_info: {}, main_group: null, main_share: null, intl: null, minors: null, age_groups: [], travel_modes: [], under25: null, parking: null, ends: 1, proof: 4, visibility: [0], ask_rides: true, booth_fee: 0, ask_app: false, proof_link: '', notes: '' };
    const parsedBrand = parseBrandNote(d.brand_note, d.visibility);
    // The offer (sections 4 to 6) is kept in a draft, so a redraw or a language switch keeps what was typed.
    const draftKey = id || 'new';
    if (!S.offer || S.offer.key !== draftKey) S.offer = { key: draftKey, P: propDraftOf(ex && ex.proposal) };
    const P = S.offer.P, OH = offerHtml(P);
    const sub = (ex && ex.code ? '#' + esc(ex.code) + ' · ' : '') + (ex && ex.status === 'info' && ex.decision_note ? T('Grab asked: {q}', { q: esc(ex.decision_note) }) : T('Takes about five minutes.'));
    // One form section per scored question: its title and an optional free-text box. Organizers never see the points.
    const secHead = i => '<h2>' + [T('Who comes to your event'), T('How guests get there')][i] + '</h2>';
    const noteBox = (i, label, ph) => '<div class="f"><label for="r-n' + i + '">' + label + '</label><textarea id="r-n' + i + '" class="short" maxlength="' + NOTE_MAX + '" placeholder="' + esc(ph) + '">' + esc(i === 3 ? parsedBrand.note : (d[QS[i][3]] || '')) + '</textarea></div>';
    app.innerHTML = `
<div class="form-page"><section class="band head"><div class="wrap head-grid"><div><h1>${ex ? T('Edit your request') : T('Ask Grab to support your event')}</h1><p class="sub">${sub}</p></div><div class="head-actions"><a class="btn" href="#">${T('Cancel')}</a></div></div></section>
${tabBar(OTABS.map(t => '<a href="' + t[1] + '">' + T(t[2]) + '</a>').join(''), true).replace('</div></div>', '</div><nav class="wrap secnav" id="secnav" aria-label="' + esc(T('Sections')) + '">' + FORM_SECS.map((s, i) => '<button type="button"' + (i === 0 ? ' class="on"' : '') + ' data-jump="sec-' + (i + 1) + '"><span>' + (i + 1) + '</span>' + esc(T(s)) + '</button>').join('') + '</nav></div>')}
<section class="band"><div class="wrap formgrid">
  <form id="fReq" novalidate>
    <div class="pdf-prefill">
      <div class="f"><label for="r-doc">${T('Attach PDF (optional)')}</label><input id="r-doc" type="file" accept="application/pdf,.pdf"><div class="row-gap"><button class="btn small" id="r-scan" type="button" hidden>${T('Scan PDF to fill form')}</button><span class="hint" id="r-scan-msg"></span></div><span class="hint">${d.doc_name ? T('Attached: {f}. Choose a new file to replace it.', { f: esc(d.doc_name) }) : T('PDF only, up to 10 MB. Uploading auto-fills this form and attaches the PDF.')}</span></div>
    </div>
    <div class="formsec" id="sec-1"><h2>${T('About the event')}</h2>
      <p class="reqnote">${T('Fields with * must be filled in.')}</p>
      <div class="f"><label for="r-name" class="req">${T('Event name')}</label><input id="r-name" maxlength="140" placeholder="${esc(T('For example: Phnom Penh Tech Fair 2027'))}" value="${esc(d.name)}"></div>
      <div class="two">
        <div class="f"><label for="r-type" class="req">${T('Event type')}</label><select id="r-type"><option value="">${T('Choose the event type')}</option>${TYPES.map((t, i) => opt(i, T(t), d.event_type)).join('')}</select></div>
        <div class="f"><label for="r-city" class="req">${T('City')}</label><select id="r-city"><option value="">${T('Choose a city')}</option>${CITIES.map(c => opt(c, T(c), d.city)).join('')}${opt(OTHER_CITY, T('Another city'), d.city)}</select></div>
      </div>
      <div class="two">
        <div class="f"><label for="r-date" class="req">${T('Event date')}</label><input id="r-date" type="date" value="${esc(d.event_date)}"></div>
        <div class="f"><label for="r-end">${T('End date (optional)')}</label><input id="r-end" type="date" value="${esc(d.end_date || '')}"><span class="hint">${T('Only if the event runs for more than one day.')}</span></div>
      </div>
      <div class="two">
        <div class="f"><label for="r-start" class="req">${T('Start time')}</label><input id="r-start" type="time" value="${esc((d.start_time || '').slice(0, 5))}"></div>
        <div class="f"><label for="r-endt" class="req">${T('End time')}</label><input id="r-endt" type="time" value="${esc((d.end_time || '').slice(0, 5))}"><span class="hint">${T('If it ends after midnight, put the time on the next day, like 01:00.')}</span></div>
      </div>
      <div class="f"><label for="r-venue" class="req">${T('Venue')}</label><input id="r-venue" maxlength="160" placeholder="${esc(T('For example, Riverside Park stage'))}" value="${esc(d.venue)}"></div>
      <div class="two">
        <div class="f"><label for="r-people" class="req">${T('People expected')}</label><input id="r-people" type="number" min="1" step="50" inputmode="numeric" placeholder="${esc(T('For example: 1000'))}" value="${esc(d.people)}"></div>
        <div class="f"><label for="r-rival" class="req">${T('Does another ride app sponsor this event?')}</label><select id="r-rival"><option value="">${T('Choose')}</option>${opt(0, T('No'), d.rival_sponsor == null ? '' : d.rival_sponsor ? 1 : 0)}${opt(1, T('Yes'), d.rival_sponsor == null ? '' : d.rival_sponsor ? 1 : 0)}</select></div>
      </div>
      <div class="f"><label for="r-s-proof">${T('Proof of ticket sales or registrations (optional)')}</label><input id="r-s-proof" type="file" accept="application/pdf,.pdf"><span class="hint">${d.attend_proof_name ? T('Attached: {f}. Choose a file to replace it.', { f: esc(d.attend_proof_name) }) : T('PDF only, 10 MB or smaller.')}</span></div>
    </div>
    <div class="formsec" id="sec-2">${secHead(0)}
      <fieldset class="f" id="r-aud"><legend class="req">${T('Who is your event mainly for?')}</legend><span class="hint above">${T('Tick all that apply. For a broad audience, choose "General public / mixed audience".')}</span><div class="ckgrid">${AUDG.map((o, i) => box('aud', i, o, audGroups(d))).join('')}</div></fieldset>
      <div class="two">
        <div class="f"><label for="r-main">${T('Which group makes up the largest share of your guests? (optional)')}</label><select id="r-main"></select></div>
        <div class="f" id="r-share-f"><label for="r-share">${T('About what share of your guests is this group? (optional)')}</label><select id="r-share">${opt('', T('Choose'), d.main_share == null ? '' : d.main_share)}${SHARE.map(o => opt(o[1], T(o[0]), d.main_share == null ? '' : d.main_share)).join('')}</select></div>
      </div>
      <div class="two">
        <div class="f"><label for="r-intl">${T('Will your audience include expats or international visitors? (optional)')}</label><select id="r-intl">${opt('', T('Choose'), d.intl == null ? '' : d.intl)}${INTL.map(o => opt(o[1], T(o[0]), d.intl == null ? '' : d.intl)).join('')}</select></div>
        <div class="f"><label for="r-minors">${T('Will guests under 18 be there? (optional)')}</label><select id="r-minors">${opt('', T('Choose'), d.minors == null ? '' : d.minors)}${MINORS.map(o => opt(o[1], T(o[0]), d.minors == null ? '' : d.minors)).join('')}</select></div>
      </div>
      ${noteBox(0, T('Anything else about your guests? (optional)'), T('For example: a university club with 3,000 members.'))}
    </div>
    <div class="formsec" id="sec-3">${secHead(1)}
      <fieldset class="f" id="r-travel"><legend class="req">${T('How do you expect guests to travel?')}</legend><span class="hint above">${T('Tick all that apply.')}</span><div class="ckgrid">${TRAVEL.map((o, i) => box('travel', i, o, d.travel_modes)).join('')}</div></fieldset>
      <div class="f"><label for="r-park" class="req">${T('What is parking availability like?')}</label><select id="r-park">${opt('', T('Choose'), d.parking == null ? '' : d.parking)}${PARK.map(o => opt(o[1], T(o[0]), d.parking == null ? '' : d.parking)).join('')}</select></div>
      <div class="f flow" data-flow="arrival"><label for="r-arrival" class="req">${T('When do you expect most guests to arrive?')}</label><select id="r-arrival">${opt('', T('Choose'), (d.arrival || {}).mode ?? '')}${FLOW.map(o => opt(o[1], T(o[0]), (d.arrival || {}).mode ?? '')).join('')}</select>
        <div class="fl" data-m="0" hidden><div class="f"><label for="r-arrival-at" class="req">${T('Arrival time')}</label><input id="r-arrival-at" type="time" value="${esc(hm((d.arrival || {}).at))}"><span class="hint">${T('Starts as the event start time. You can change it.')}</span></div></div>
        <div class="fl" data-m="1" hidden><div class="two"><div class="f"><label for="r-arrival-from" class="req">${T('From')}</label><input id="r-arrival-from" type="time" value="${esc(hm((d.arrival || {}).from))}"></div><div class="f"><label for="r-arrival-to" class="req">${T('To')}</label><input id="r-arrival-to" type="time" value="${esc(hm((d.arrival || {}).to))}"></div></div></div>
        <div class="fl" data-m="2" hidden><div class="times" id="r-arrival-times">${((d.arrival || {}).times || ['']).map(timeRow).join('')}</div><button type="button" class="btn small" data-addtime="r-arrival-times">${T('Add another time')}</button></div>
      </div>
      <div class="f flow" data-flow="departure"><label for="r-departure" class="req">${T('When do you expect most guests to leave?')}</label><select id="r-departure">${opt('', T('Choose'), (d.departure || {}).mode ?? '')}${FLOW.map(o => opt(o[1], T(o[0]), (d.departure || {}).mode ?? '')).join('')}</select>
        <div class="fl" data-m="0" hidden><div class="f"><label for="r-departure-at" class="req">${T('Departure time')}</label><input id="r-departure-at" type="time" value="${esc(hm((d.departure || {}).at))}"><span class="hint">${T('Starts as the event end time. You can change it.')}</span></div></div>
        <div class="fl" data-m="1" hidden><div class="two"><div class="f"><label for="r-departure-from" class="req">${T('From')}</label><input id="r-departure-from" type="time" value="${esc(hm((d.departure || {}).from))}"></div><div class="f"><label for="r-departure-to" class="req">${T('To')}</label><input id="r-departure-to" type="time" value="${esc(hm((d.departure || {}).to))}"></div></div></div>
        <div class="fl" data-m="2" hidden><div class="times" id="r-departure-times">${((d.departure || {}).times || ['']).map(timeRow).join('')}</div><button type="button" class="btn small" data-addtime="r-departure-times">${T('Add another time')}</button></div>
      </div>
      <div class="f"><label for="r-pudo" class="req">${T('Is there a good pickup and drop-off area?')}</label><span class="hint above">${T('A place where Grab cars and tuk-tuks can stop safely to let guests in and out.')}</span><select id="r-pudo">${opt('', T('Choose'), d.pudo ?? '')}${PUDO.map(o => opt(o[1], T(o[0]), d.pudo ?? '')).join('')}</select></div>
      <div class="srcbox" id="r-pudo-more" hidden><div class="two">
        <div class="f"><label for="r-pudo-link">${T('Map pin link (optional)')}</label><input id="r-pudo-link" type="url" maxlength="300" placeholder="${esc(T('Paste a Google Maps link'))}" value="${esc(d.pudo_link || '')}"></div>
        <div class="f"><label for="r-pudo-plan">${T('Venue plan (optional)')}</label><input id="r-pudo-plan" type="file" accept="application/pdf,.pdf"><span class="hint">${d.pudo_plan_name ? T('Attached: {f}. Choose a file to replace it.', { f: esc(d.pudo_plan_name) }) : T('PDF only, 10 MB or smaller.')}</span></div>
      </div></div>
      ${noteBox(1, T('Anything else about how guests get there? (optional)'), T('For example: no bus stop nearby, or guests go home after midnight.'))}
    </div>
    <div class="formsec" id="sec-4"><h2>${T('Shared goals and expected outcomes')}</h2>
      <fieldset class="f" id="r-shared-f"><legend class="req">${T('How would this partnership benefit both your event and Grab?')}</legend>
        <div id="r-shared">${OH.shared}</div>
        <button type="button" class="btn small" data-add-shared>${T('+ Add another shared benefit')}</button>
      </fieldset>
    </div>
    <div class="formsec" id="sec-5"><h2>${T('Your offer to Grab')}</h2>
      <p class="hint above">${T('Create one or more packages describing what Grab receives in exchange for in-kind support.')}</p>
      <div id="r-packs">${OH.packs}</div>
      <button type="button" class="btn small" data-add-pack>${T('+ Add another package')}</button>
    </div>
    <div class="formsec" id="sec-6"><h2>${T('Support requested from Grab')}</h2>
      <p class="hint above">${T('Tell Grab what in-kind support you need for each package. Grab reviews every request, so nothing here is approved yet.')}</p>
      <div id="r-support">${OH.support}</div>
    </div>
    <p class="err" id="err" role="alert"></p>
    <div class="row-end"><a class="btn" href="#">${T('Cancel')}</a><button class="btn main" type="submit">${ex ? T('Save and send') : T('Send request')}</button></div>
  </form>
  <aside class="live" id="live" aria-live="polite"></aside>
</div></section></div>`;
    const val = k => $('#' + k).value;
    const flowOf = k => {
      const m = val('r-' + k);
      if (m === '') return {};
      if (m === '0') return { mode: 0, at: val('r-' + k + '-at') || null };
      if (m === '1') return { mode: 1, from: val('r-' + k + '-from') || null, to: val('r-' + k + '-to') || null };
      if (m === '2') return { mode: 2, times: $$('#r-' + k + '-times input').map(i => i.value).filter(Boolean).slice(0, 8) };
      return { mode: 3 };
    };
    const flowMissing = x => x.mode == null || (x.mode === 0 && !x.at) || (x.mode === 1 && (!x.from || !x.to)) || (x.mode === 2 && !x.times.length);
    const read = () => {
      const C = cleanProp(P), L = propLegacy(C);
      const v = {
        created_at: ex ? ex.created_at : null,
        name: val('r-name').trim(), event_type: val('r-type') === '' ? null : +val('r-type'), event_date: val('r-date'), end_date: val('r-end') || null, city: val('r-city'), venue: val('r-venue').trim(),
        people: Math.max(0, Math.round(+val('r-people') || 0)), in_area: val('r-city') ? val('r-city') !== OTHER_CITY : !!(ex && ex.in_area), rival_sponsor: val('r-rival') === '1',
        audience_groups: $$('#r-aud input:checked').map(c => +c.value), attend_source: ex && ex.attend_source != null ? ex.attend_source : null, attend_info: ex && ex.attend_info ? ex.attend_info : {},
        main_group: val('r-main') === '' ? null : +val('r-main'),
        main_share: val('r-main') === '' || +val('r-main') >= MAIN_MIXED || val('r-share') === '' ? null : +val('r-share'),
        intl: val('r-intl') === '' ? null : +val('r-intl'), minors: val('r-minors') === '' ? null : +val('r-minors'), age_groups: ex ? agesOf(ex) : [],
        travel_modes: $$('#r-travel input:checked').map(c => +c.value), arrival: flowOf('arrival'), departure: flowOf('departure'),
        pudo: val('r-pudo') === '' ? null : +val('r-pudo'), pudo_link: val('r-pudo') === '0' ? val('r-pudo-link').trim().slice(0, 300) : '', parking: val('r-park') === '' ? null : +val('r-park'), start_time: val('r-start') || null, end_time: val('r-endt') || null, ends: endsOf(val('r-endt'), ex), proof: ex ? num(ex.proof) : 0,
        proof_link: ex ? ex.proof_link || '' : '', visibility: L.visibility, ask_rides: L.ask_rides, ask_app: L.ask_app, booth_fee: L.booth_fee, proposal: C
      };
      QS.forEach((x, i) => {
        const el = $('#r-n' + i);
        const raw = el ? el.value.trim() : (d[x[3]] || '');
        v[x[3]] = raw.slice(0, NOTE_MAX);
      });
      v.audience = ex && ex.audience != null ? num(ex.audience) : 0;
      v.under25 = ex && ex.under25 != null ? num(ex.under25) : 2;
      return v;
    };
    const f = $('#fReq');
    // The largest-group list shows only the groups ticked above, plus Mixed and Not sure yet. The share shows after a group.
    // Arrival and departure: show the time boxes of the chosen answer. One time starts as the event start or end time.
    const syncFlow = k => {
      const m = val('r-' + k), box = $('[data-flow="' + k + '"]', f);
      $$('.fl', box).forEach(b => { b.hidden = b.dataset.m !== m; });
      const at = $('#r-' + k + '-at');
      if (m === '0' && !at.value) at.value = val(k === 'arrival' ? 'r-start' : 'r-endt');
    };
    ['arrival', 'departure'].forEach(k => { syncFlow(k); $('#r-' + k).addEventListener('change', () => syncFlow(k)); });
    f.addEventListener('click', ev => {
      const add = ev.target.closest('[data-addtime]');
      if (add) { const list = $('#' + add.dataset.addtime); if ($$('.trow', list).length < 8) list.insertAdjacentHTML('beforeend', timeRow('')); return; }
      const del = ev.target.closest('[data-deltime]');
      if (del) { const list = del.closest('.times'); if ($$('.trow', list).length > 1) del.closest('.trow').remove(); else $('input', del.closest('.trow')).value = ''; }
    });
    const syncPudo = () => { $('#r-pudo-more').hidden = val('r-pudo') !== '0'; };
    syncPudo();
    $('#r-pudo').addEventListener('change', syncPudo);
    const syncMain = () => {
      const sel = $('#r-main'), cur = sel.options.length ? sel.value : (d.main_group == null ? '' : String(d.main_group));
      const ticked = $$('#r-aud input:checked').map(c => +c.value);
      const keep = ticked.includes(+cur) || +cur >= MAIN_MIXED ? cur : '';
      sel.innerHTML = opt('', T('Choose'), keep) + ticked.map(i => opt(i, T(AUDG[i][0]), keep)).join('') + opt(MAIN_MIXED, T('Mixed / no main group'), keep) + opt(MAIN_UNSURE, T('Not sure yet'), keep);
      $('#r-share-f').hidden = sel.value === '' || +sel.value >= MAIN_MIXED;
    };
    syncMain();
    $('#r-aud').addEventListener('change', syncMain);
    $('#r-main').addEventListener('change', syncMain);

    // The offer: typing goes into the draft. Ticking a box, a tier, a package or Yes or No draws the offer again.
    const syncNames = () => P.packs.forEach((p, i) => {
      const n = packName(p, i);
      $$('[data-pack-name="' + p.id + '"]', f).forEach(h => { h.textContent = n; });
      $$('[data-pack-opt="' + p.id + '"]', f).forEach(o => { o.textContent = n; });
      P.support.filter(x => x.pkg === p.id).forEach(x => { const h = $('[data-support-name="' + x.id + '"]', f); if (h) h.textContent = T('Support for {p}', { p: n }); });
    });
    const drawOffer = () => {
      const keepId = document.activeElement && document.activeElement.id;
      const h = offerHtml(P);
      $('#r-shared').innerHTML = h.shared; $('#r-packs').innerHTML = h.packs; $('#r-support').innerHTML = h.support;
      if (keepId) { const e = document.getElementById(keepId); if (e && e !== document.activeElement) e.focus(); }
    };
    const focusId = id => { const e = document.getElementById(id); if (e) e.focus(); };
    // A short message under the box that needs fixing.
    const clearFieldErr = e => { const w = e.closest('.f') || e.closest('fieldset'); if (w) [...w.children].filter(c => c.classList.contains('ferr')).forEach(c => c.remove()); e.removeAttribute('aria-invalid'); };
    const fieldErr = (id, msg) => {
      const e = document.getElementById(id);
      if (!e) return;
      $$('.ferr', f).forEach(x => x.remove());
      const w = e.closest('.f') || e.closest('fieldset') || e.parentNode;
      w.insertAdjacentHTML('beforeend', '<p class="ferr" role="alert">' + esc(msg) + '</p>');
      e.setAttribute('aria-invalid', 'true');
      e.focus();
    };
    const onOffer = ev => {
      const e = ev.target, path = e.dataset && e.dataset.p;
      if (!path || !e.closest('#r-shared, #r-packs, #r-support')) return;
      if (e.type === 'radio' && !e.checked) return;
      setPath(P, path, e.type === 'checkbox' ? e.checked : e.value);
      clearFieldErr(e);
      if (ev.type === 'change' && (e.type === 'checkbox' || e.type === 'radio' || e.tagName === 'SELECT')) drawOffer();
      else if (/\.custom$/.test(path)) syncNames();
    };
    // Expected Grab usage is a share of guests, so it stops at 100.
    f.addEventListener('input', ev => { const e = ev.target; if (e.id && /-b-usage-pct$/.test(e.id) && +e.value > 100) e.value = '100'; });
    f.addEventListener('input', onOffer);
    f.addEventListener('change', onOffer);
    // Logo placement images: picked here, uploaded when the request is sent.
    f.addEventListener('change', ev => {
      const inp = ev.target.closest && ev.target.closest('[data-logo-files]');
      if (!inp) return;
      const p = P.packs.find(x => x.id === inp.dataset.logoFiles);
      if (!p) return;
      const b = p.ben.logo || (p.ben.logo = { on: true, text: '' });
      b.imgs = b.imgs || []; b.files = b.files || [];
      const files = [...(inp.files || [])];
      try { inp.value = ''; } catch (e) { /* some browsers keep the list */ }
      let msg = '';
      for (const file of files) {
        if (b.imgs.length + b.files.length >= IMG_MAX) { msg = T('You can add up to 4 images.'); break; }
        if (!/^image\/(jpeg|png|webp)$/.test(file.type)) { msg = T('Images must be JPG, PNG or WebP.'); continue; }
        if (file.size > 5 * 1024 * 1024) { msg = T('Each image must be 5 MB or smaller.'); continue; }
        b.files.push({ file, url: URL.createObjectURL ? URL.createObjectURL(file) : '' });
      }
      drawOffer();
      if (msg) fieldErr(inp.id, msg);
    });
    const freeUrl = x => { try { URL.revokeObjectURL(x.url); } catch (e) { /* nothing to free */ } };
    f.addEventListener('click', async ev => {
      const b = ev.target.closest('[data-add-shared],[data-del-shared],[data-add-pack],[data-del-pack],[data-add-extra],[data-del-extra],[data-add-support],[data-del-support],[data-del-img]');
      if (!b) return;
      if (b.matches('[data-add-shared]')) { P.shared.push(''); drawOffer(); focusId('sh-' + (P.shared.length - 1)); }
      else if (b.matches('[data-del-shared]')) { if (P.shared.length > 1) P.shared.splice(+b.dataset.delShared, 1); drawOffer(); focusId('sh-0'); }
      else if (b.matches('[data-add-pack]')) { const p = newPack(); P.packs.push(p); drawOffer(); focusId('pk-' + p.id + '-tier'); }
      else if (b.matches('[data-del-pack]')) {
        const pid = b.dataset.delPack, i = P.packs.findIndex(p => p.id === pid);
        if (i < 0 || P.packs.length < 2) return;
        // Support is never moved to another package: removing a package removes its support request too.
        if (P.support.some(x => x.pkg === pid) && !(await ask(T('Remove {p}?', { p: packName(P.packs[i], i) }), T('Its support request will be removed too. Support is never moved to another package.'), T('Remove')))) return;
        const gone = P.packs.splice(i, 1)[0];
        ((gone.ben.logo || {}).files || []).forEach(freeUrl);
        P.support = P.support.filter(x => x.pkg !== pid);
        drawOffer(); focusId('pk-' + P.packs[Math.max(0, i - 1)].id + '-tier');
      } else if (b.matches('[data-add-extra]')) {
        const p = P.packs.find(x => x.id === b.dataset.addExtra), x = { id: propId(), name: '', text: '' };
        if (p) { p.extra.push(x); drawOffer(); focusId('pk-' + p.id + '-x-' + x.id + '-name'); }
      } else if (b.matches('[data-del-extra]')) {
        const [pid, xid] = b.dataset.delExtra.split(':'), p = P.packs.find(x => x.id === pid);
        if (p) { p.extra = p.extra.filter(x => x.id !== xid); drawOffer(); }
      } else if (b.matches('[data-add-support]')) {
        const p = P.packs.find(x => !P.support.some(y => y.pkg === x.id)), sp = newSupport(p ? p.id : '');
        P.support.push(sp); drawOffer(); focusId('sp-' + sp.id + '-pkg');
      } else if (b.matches('[data-del-support]')) { P.support = P.support.filter(x => x.id !== b.dataset.delSupport); drawOffer(); }
      else if (b.matches('[data-del-img]')) {
        const [pid, kind, j] = b.dataset.delImg.split(':'), p = P.packs.find(x => x.id === pid), lg = p && p.ben.logo;
        if (lg && kind === 's') lg.imgs.splice(+j, 1);
        if (lg && kind === 'f') freeUrl(lg.files.splice(+j, 1)[0] || {});
        drawOffer();
      }
      draw();
    });
    const draw = () => { const v = read(); $('#live').innerHTML = liveHtml(v, { dt: v.event_date ? daysTo(v.event_date) : null }); };
    f.addEventListener('input', draw);
    f.addEventListener('change', draw);
    const setSecOn = id => {
      const nav = $('#secnav');
      if (nav) $$('button', nav).forEach(b => b.classList.toggle('on', b.dataset.jump === id));
    };
    const syncSecNav = () => {
      if (!$('#secnav')) return;
      const top = ($('.tabs') ? $('.tabs').getBoundingClientRect().height : 100) + 32;
      let cur = 'sec-1';
      for (let i = 1; i <= FORM_SECS.length; i++) {
        const el = $('#sec-' + i);
        if (el && el.getBoundingClientRect().top <= top) cur = 'sec-' + i;
      }
      setSecOn(cur);
    };
    $('#secnav').addEventListener('click', ev => {
      const b = ev.target.closest('[data-jump]');
      const t = b && $('#' + b.dataset.jump);
      if (t) { setSecOn(b.dataset.jump); t.scrollIntoView({ behavior: 'smooth', block: 'start' }); }
    });
    window.addEventListener('scroll', syncSecNav, { passive: true });
    draw();
    // An empty select, date or time shows its hint in grey, like a placeholder.
    const grey = () => $$('select, input[type=date], input[type=time]', f).forEach(e => e.classList.toggle('unset', e.value === ''));
    const editedFields = new Set();
    f.addEventListener('input', ev => { if (ev.target && ev.target.id) editedFields.add(ev.target.id); grey(); });
    f.addEventListener('change', ev => { if (ev.target && ev.target.id) editedFields.add(ev.target.id); grey(); });
    grey();
    const toBase64 = file => new Promise((res, rej) => {
      const r = new FileReader();
      r.onload = () => res(String(r.result || '').split(',')[1] || '');
      r.onerror = () => rej(r.error || new Error('read failed'));
      r.readAsDataURL(file);
    });
    const applyScanned = async s => {
      if (!s || typeof s !== 'object') return;
      const scalarMap = [['r-name', s.name], ['r-type', s.event_type], ['r-city', s.city], ['r-date', s.event_date], ['r-end', s.end_date], ['r-start', s.start_time], ['r-endt', s.end_time], ['r-venue', s.venue], ['r-people', s.people], ['r-main', s.main_group], ['r-share', s.main_share], ['r-intl', s.intl], ['r-minors', s.minors], ['r-n0', s.audience_note], ['r-park', s.parking], ['r-pudo', s.pudo], ['r-n1', s.travel_note]];
      const hasEdits = scalarMap.some(([id, val]) => val != null && editedFields.has(id) && $('#' + id) && String($('#' + id).value || '').trim() !== '' && String($('#' + id).value) !== String(val));
      const replaceEdited = hasEdits ? await ask(T('Replace edited fields?'), T('You already edited some fields. Replace them with values from the PDF?'), T('Replace'), T('Keep mine')) : true;
      const set = (id, val) => {
        const el = $('#' + id);
        if (val == null || !el) return;
        if (!replaceEdited && editedFields.has(id) && String(el.value || '').trim() !== '') return;
        el.value = String(val);
      };
      set('r-name', s.name); set('r-type', s.event_type); set('r-city', s.city);
      set('r-date', s.event_date); set('r-end', s.end_date);
      set('r-start', s.start_time); set('r-endt', s.end_time);
      set('r-venue', s.venue); set('r-people', s.people);
      if (s.rival_sponsor != null && (replaceEdited || !editedFields.has('r-rival'))) $('#r-rival').value = s.rival_sponsor ? '1' : '0';
      if (Array.isArray(s.audience_groups) && s.audience_groups.length) {
        $$('#r-aud input').forEach(c => { c.checked = s.audience_groups.includes(+c.value); });
        syncMain();
      }
      if (s.main_group != null) { set('r-main', s.main_group); syncMain(); }
      set('r-share', s.main_share); set('r-intl', s.intl); set('r-minors', s.minors);
      set('r-n0', s.audience_note);
      if (Array.isArray(s.travel_modes) && s.travel_modes.length) $$('#r-travel input').forEach(c => { c.checked = s.travel_modes.includes(+c.value); });
      set('r-park', s.parking);
      if (s.pudo != null) { set('r-pudo', s.pudo); syncPudo(); }
      set('r-n1', s.travel_note);
      if (s.sources) P.sources = s.sources;
      const offerEdited = P.packs.some(pk => pk.tier || String(pk.value || '').trim() !== '');
      if (s.proposal && Array.isArray(s.proposal.packs) && s.proposal.packs.length && (replaceEdited || !offerEdited)) {
        if (Array.isArray(s.proposal.shared) && s.proposal.shared.length) P.shared = s.proposal.shared.slice();
        P.packs = [];
        P.support = [];
        s.proposal.packs.forEach(pk => {
          const pNew = newPack();
          pNew.tier = pk.tier || 'other';
          pNew.custom = pk.name || '';
          pNew.value = pk.value != null ? String(pk.value) : '';
          if (pk.ben && typeof pk.ben === 'object') {
            for (const [bk, bv] of Object.entries(pk.ben)) {
              pNew.ben[bk] = Object.assign({ on: true }, bv, bk === 'usage' ? { pct: bv && bv.pct != null ? String(bv.pct) : '' } : {});
            }
          }
          P.packs.push(pNew);
          if (pk.support && typeof pk.support === 'object' && Object.keys(pk.support).length) {
            const sNew = newSupport(pNew.id);
            for (const [sk, sv] of Object.entries(pk.support)) {
              if (!sv) continue;
              sNew.types[sk] = Object.assign({ on: true }, sv, {
                khr: sv.khr != null ? String(sv.khr) : '',
                users: sv.users != null ? String(sv.users) : '',
                rides_per_user: sv.rides_per_user != null ? String(sv.rides_per_user) : '',
                pct: sv.pct != null ? String(sv.pct) : '',
                usd: sv.usd != null ? String(sv.usd) : ''
              });
            }
            P.support.push(sNew);
          }
        });
        if (!P.support.length && P.packs.length) P.support.push(newSupport(P.packs[0].id));
      } else {
        const p0 = P.packs[0];
        let s0 = P.support.find(x => x.pkg === p0.id);
        if (!s0) { s0 = newSupport(p0.id); P.support.push(s0); }
        if (Array.isArray(s.visibility)) {
          if (s.visibility.includes(2)) p0.ben.logo = Object.assign({ text: '' }, p0.ben.logo, { on: true });
          if (s.visibility.includes(1)) p0.ben.stage = Object.assign({ text: '' }, p0.ben.stage, { on: true });
        }
        if (s.measure_note && !P.shared.some(x => String(x).trim())) P.shared[0] = s.measure_note;
        if (s.ask_rides) s0.types.rides = Object.assign({}, s0.types.rides, { on: true });
        if (s.ask_app) s0.types.app = Object.assign({}, s0.types.app, { on: true });
        if (s.booth_fee > 0) s0.types.booth = Object.assign({}, s0.types.booth, { on: true, usd: String(s.booth_fee) });
      }
      drawOffer();
      draw();
    };
    const scanPdf = async file => {
      const msg = $('#r-scan-msg'), scanBtn = $('#r-scan'), errEl = $('#err');
      if (!file) return;
      if (!/\.pdf$/i.test(file.name) && file.type !== 'application/pdf') { errEl.textContent = T('The file must be a PDF.'); scanBtn.hidden = true; msg.textContent = ''; return; }
      if (file.size > 10 * 1024 * 1024) { errEl.textContent = T('The PDF must be 10 MB or smaller.'); scanBtn.hidden = true; msg.textContent = ''; return; }
      errEl.textContent = '';
      scanBtn.hidden = false;
      busy(scanBtn, true, T('Scanning PDF…'));
      msg.textContent = T('Scanning PDF…');
      try {
        const pdfBase64 = await toBase64(file);
        let fields = null;
        if (/^(localhost|127\.0\.0\.1)$/i.test(location.hostname)) {
          const r = await fetch('/api/scan-pdf', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ pdfBase64, fileName: file.name }) });
          const j = await r.json().catch(() => ({}));
          if (!r.ok || !j.fields) throw new Error(j.error || 'scan failed');
          fields = j.fields;
        } else {
          const { data, error } = await sb.functions.invoke('scan-pdf', { body: { pdfBase64, fileName: file.name } });
          if (error || !data || !data.fields) throw error || new Error('scan failed');
          fields = data.fields;
        }
        await applyScanned(fields);
        msg.textContent = T('Filled in details from {f}. Review and click Send request.', { f: file.name });
      } catch (e) {
        msg.textContent = T('Could not scan the PDF. You can still fill in the form and send it.');
      } finally {
        busy(scanBtn, false);
      }
    };
    $('#r-doc').addEventListener('change', () => {
      const file = $('#r-doc').files && $('#r-doc').files[0];
      if (file) scanPdf(file);
      else { $('#r-scan').hidden = true; $('#r-scan-msg').textContent = ''; }
    });
    $('#r-scan').addEventListener('click', () => {
      const file = $('#r-doc').files && $('#r-doc').files[0];
      if (file) scanPdf(file);
    });
    f.addEventListener('submit', async ev => {
      ev.preventDefault();
      const btn = $('button[type=submit]', f), err = $('#err'), v = read();
      const bad = v.name.length < 2 ? ['r-name', T('Add the event name.')]
        : v.event_type == null ? ['r-type', T('Choose the event type.')]
        : !v.event_date ? ['r-date', T('Add the event date.')]
        : v.end_date && v.end_date < v.event_date ? ['r-end', T('The end date must be on or after the event date.')]
        // A request sent before the city question keeps its old answer until the organizer picks a city.
        : !v.city && !(ex && !ex.city) ? ['r-city', T('Choose the city.')]
        : !v.start_time ? ['r-start', T('Add the start time.')]
        : !v.end_time ? ['r-endt', T('Add the end time.')]
        : v.venue.length < 2 ? ['r-venue', T('Add the venue.')]
        : v.people < 1 ? ['r-people', T('Add how many people you expect.')]
        : val('r-rival') === '' ? ['r-rival', T('Say if another ride app sponsors it.')]
        : !v.audience_groups.length ? ['r-aud', T('Tick at least one group of guests.')]
        : !v.travel_modes.length ? ['r-travel', T('Tick how guests will travel.')]
        : v.parking == null ? ['r-park', T('Choose the parking.')]
        : flowMissing(v.arrival) ? ['r-arrival', T('Choose when guests arrive, and add the time.')]
        : flowMissing(v.departure) ? ['r-departure', T('Choose when guests leave, and add the time.')]
        : v.pudo == null ? ['r-pudo', T('Choose the pickup and drop-off area.')]
        : propProblem(P);
      if (bad) {
        err.textContent = bad[1];
        const fe = $('#' + bad[0]);
        if (fe && fe.closest('#r-shared, #r-packs, #r-support, #sp-add') || bad[0] === 'sp-add') fieldErr(bad[0], bad[1]);
        else if (fe) (fe.matches('fieldset') ? $('input', fe) : fe).focus();
        return;
      }
      const file = $('#r-doc').files && $('#r-doc').files[0];
      if (file && !/\.pdf$/i.test(file.name) && file.type !== 'application/pdf') { err.textContent = T('The file must be a PDF.'); $('#r-doc').focus(); return; }
      if (file && file.size > 10 * 1024 * 1024) { err.textContent = T('The PDF must be 10 MB or smaller.'); $('#r-doc').focus(); return; }
      const isPdf = f => (/\.pdf$/i.test(f.name) || f.type === 'application/pdf') && f.size <= 10 * 1024 * 1024;
      const planFile = v.pudo === 0 && $('#r-pudo-plan').files && $('#r-pudo-plan').files[0];
      if (planFile && !isPdf(planFile)) { err.textContent = T('The venue plan must be a PDF, 10 MB or smaller.'); $('#r-pudo-plan').focus(); return; }
      const proofFile = $('#r-s-proof').files && $('#r-s-proof').files[0];
      if (proofFile && !isPdf(proofFile)) { err.textContent = T('The proof must be a PDF, 10 MB or smaller.'); $('#r-s-proof').focus(); return; }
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
        // The venue plan goes into the same private folder.
        if (planFile) {
          const path = S.user.id + '/' + (crypto.randomUUID ? crypto.randomUUID() : Date.now()) + '.pdf';
          const up = await sb.storage.from('docs').upload(path, planFile, { contentType: 'application/pdf', upsert: false });
          if (up.error) throw up.error;
          row.pudo_plan = path; row.pudo_plan_name = planFile.name.slice(0, 200);
        }
        // The proof of ticket sales goes into the same private folder.
        if (proofFile) {
          const path = S.user.id + '/' + (crypto.randomUUID ? crypto.randomUUID() : Date.now()) + '.pdf';
          const up = await sb.storage.from('docs').upload(path, proofFile, { contentType: 'application/pdf', upsert: false });
          if (up.error) throw up.error;
          row.attend_proof = path; row.attend_proof_name = proofFile.name.slice(0, 200);
        }
        // Logo placement images go into the same private folder, package by package. One that uploaded stays uploaded.
        const waiting = P.packs.reduce((n, p) => n + (((p.ben.logo || {}).files || []).length), 0);
        if (waiting) busy(btn, true, T('Uploading images'));
        for (const p of P.packs) {
          const lg = p.ben.logo;
          if (!lg || !lg.on || !(lg.files || []).length) continue;
          for (const x of lg.files.slice()) {
            const ext = x.file.type === 'image/png' ? 'png' : x.file.type === 'image/webp' ? 'webp' : 'jpg';
            const path = S.user.id + '/' + (crypto.randomUUID ? crypto.randomUUID() : Date.now() + '-' + lg.imgs.length) + '.' + ext;
            const up = await sb.storage.from('docs').upload(path, x.file, { contentType: x.file.type, upsert: false });
            if (up.error) throw up.error;
            lg.imgs.push(path); lg.files.splice(lg.files.indexOf(x), 1); freeUrl(x);
          }
        }
        if (waiting) busy(btn, true, ex ? T('Saving') : T('Sending'));
        const C = cleanProp(P);
        row.proposal = C;
        Object.assign(row, propLegacy(C));
        // The photos Grab sees on the request: the logo images of the packages. A request from before keeps its own.
        row.brand_images = [...new Set((ex && !isProp(ex.proposal) ? imgsOf(ex) : []).concat(C.packs.flatMap(p => (p.ben.logo && p.ben.logo.imgs) || [])))];
        // Sent again after Grab asked for details: save what changed, and tell Grab in the chat (and in Telegram).
        const again = ex && ex.status === 'info';
        if (again) { row.changes = changesOf(Object.assign({}, ex, { audience_groups: audGroups(ex), age_groups: agesOf(ex) }), row); row.resent_at = new Date().toISOString(); }
        if (ex) await q(sb.from('requests').update(row).eq('id', ex.id).select().single());
        else await q(sb.from('requests').insert(row).select().single());
        if (again) {
          try {
            const m = await q(sb.from('messages').insert({ request_id: ex.id, body: T('I updated the request and sent it again.'), from_staff: false }).select().single());
            sb.functions.invoke('notify', { body: { message_id: m.id } }).catch(() => {});
          } catch (e) { /* the request is saved: Grab still sees it in the queue */ }
        }
        S.offer = null;
        await loadAll();
        toast(ex ? T('Saved. Your request is back in the queue.') : T('Sent. Your result is below.'));
        location.hash = '';
      } catch (e) { busy(btn, false); err.textContent = friendly(e); }
    });
  }

  // The poster for the venue: the event, the QR code and the ride link. Telegram cannot print, so inside
  // Telegram the button opens the guests' ride page in the browser, with a Print poster button there.
  function printPoster(p) {
    const url = rideUrl(p.code);
    $('#print').innerHTML = '<h1>' + esc(p.name) + '</h1><p class="big">' + esc(fdate(p.event_date)) + '</p><p>' + esc(p.venue) + '</p><div class="pq">' + qrSvg(url) + '</div>' +
      '<p class="big">' + (p.discount ? T('Scan for your Grab ride discount') : T('Scan to ride with Grab')) + '</p><p>' + esc(url) + '</p><p>' + T('Code {c}', { c: esc(p.code) }) + '</p>';
    window.print();
  }

  /* ---------- Grab staff ---------- */
  function renderStaff(tab, chatId) {
    const up = S.reqs.filter(r => daysTo(r.event_date) >= 0);
    const rk = ranked(up);
    // Grab asked for details: the request waits for the organizer, not for Grab, so it is listed apart and not counted.
    // It comes back to the top when the organizer sends it again.
    const open = rk.pass.filter(x => ['fund', 'part', 'wait'].includes(x.st));
    const need = open.filter(x => x.q.status !== 'info'), asked = open.filter(x => x.q.status === 'info');
    const spent = rk.committed, over = spent > rk.budget, used = rk.budget > 0 ? Math.min(100, spent / rk.budget * 100) : 100;
    const count = { queue: need.length, messages: unreadChats() };
    app.innerHTML = `
<section class="band top slim"><div class="wrap">
  <h1 class="sr">${T('Partnership review')}</h1>
  <div class="kpis">
    <div class="kpi"><b class="num">${money(rk.budget)}</b><span>${T('budget for {month}', { month: esc(monthName()) })}</span></div>
    <div class="kpi${over ? ' over' : ''}"><b class="num">${money(spent)}</b><span>${T('approved for {month} events', { month: esc(monthName()) })}</span></div>
    <div class="meter"><div class="mbar${over ? ' over' : ''}" role="img" aria-label="${esc(T('{a} spent of {b}', { a: money(spent), b: money(rk.budget) }))}"><span class="seg2" style="width:${used}%"></span></div></div>
  </div>
</div></section>
${tabBar(TABS.map(t => '<a href="#grab/' + t + '" class="' + (t === tab ? 'on' : '') + '"' + (t === tab ? ' aria-current="page"' : '') + '>' + T(TAB_LABEL[t]) + (count[t] ? ' <span class="count">' + count[t] + '</span>' : '') + '</a>').join(''))}
<section class="band"><div class="wrap" id="tab"></div></section>`;
    const el = $('#tab');
    if (tab === 'queue') tabQueue(el, rk, need, asked);
    else if (tab === 'messages') { tabMessages(el, chatId); updateChatBadge(); chatReady(); }
    else if (tab === 'all') tabAll(el, rk);
    else if (tab === 'organizers') tabOrgs(el);
    else if (tab === 'budget') tabBudget(el);
    else if (tab === 'history') el.innerHTML = historyHtml();
    else tabRules(el);
    showOpenTab();
  }
  const orgOf = id => S.orgs.find(o => o.id === id) || {};
  function defaultNote(kind, amount, r) {
    if (kind === 'approve') return r && num(r.booth_fee) > 0
      ? T('Approved: up to {m} in support, including the booth fee. Grab looks forward to your event.', { m: money(amount) })
      : T('Approved: up to {m} in support. Grab looks forward to your event.', { m: money(amount) });
    return T("Thank you for your request. Grab can't fund this event this time. Your free kit still works.");
  }
  function qCard(x) {
    const r = x.q, c = x.c, org = orgOf(r.organizer_id), p = aiPick(x);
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
      r.status === 'info' ? [T('Grab asked'), esc(r.decision_note)] : null,
      resent(r) ? [T('Grab asked'), esc(r.decision_note || '')] : null,
      resent(r) ? [T('What changed'), changeLines(r).length ? '<ul class="chg">' + changeLines(r).map(l => '<li>' + esc(l) + '</li>').join('') + '</ul>' : T('Nothing changed. The organizer sent it again as it was.')] : null,
      r.doc_path ? [T('Document'), docBtn(r)] : null,
      r.attend_source != null && SRC[r.attend_source] ? [T('How they know the number'), esc(T(SRC[r.attend_source][0])) + '<br>' + esc(attendText(r))] : null,
      r.attend_proof ? [T('Proof of ticket sales'), '<button class="btn small" type="button" data-doc="' + esc(r.attend_proof) + '">' + T('Open proof') + '</button>'] : null,
      imgsOf(r).length ? [T('Brand photos'), shotsHtml(imgsOf(r))] : null,
      (r.travel_modes || []).length ? [T('How guests travel'), esc(travelText(r.travel_modes))] : null,
      flowText(r.arrival) ? [T('Arrival'), esc(flowText(r.arrival))] : null,
      flowText(r.departure) ? [T('Departure'), esc(flowText(r.departure))] : null,
      r.pudo != null && PUDO[r.pudo] ? [T('Pickup and drop-off area'), esc(T(PUDO[r.pudo][0])) + (r.pudo_link && /^https:\/\//.test(r.pudo_link) ? ' <a class="btn small" target="_blank" rel="noopener" href="' + esc(r.pudo_link) + '">' + T('Open map') + '</a>' : '') + (r.pudo_plan ? ' <button class="btn small" type="button" data-doc="' + esc(r.pudo_plan) + '">' + T('Open venue plan') + '</button>' : '')] : null
    ];
    const more = [
      [T('Venue'), esc(r.venue || T('Venue not given'))],
      [T('People expected'), T('{n}, Grab plans for {p}', { n: fmt(r.people), p: fmt(c.plan) })],
      [T('Asks for'), esc(asks(r))],
      r.proof_link ? [T('Proof'), proof] : null,
      r.est_reach != null || r.est_rides != null ? [T("Organizer's estimate"), T('{a} people see Grab, {b} Grab rides', { a: r.est_reach != null ? fmt(r.est_reach) : '?', b: r.est_rides != null ? fmt(r.est_rides) : '?' })] : null
    ].concat(noteRows(r), [
      r.notes ? [T('Notes'), esc(r.notes)] : null,
      [T('Contact'), [org.contact_name, org.phone || T('no phone'), org.telegram || T('no Telegram'), org.email].filter(Boolean).map(esc).join(', ')]
    ]);
    const past = prev.length ? '<h4>' + T('Past work with Grab') + '</h4>' + kvHtml(prev.map(p => [esc(p.name) + '<span class="meta"> ' + esc(fdate(p.event_date)) + '</span>', T('Approved, {m}', { m: money(p.approved_amount) }) + (p.result_rides != null ? '. ' + T('{r} rides, {u} new Grab users', { r: fmt(p.result_rides), u: fmt(p.result_new_users) }) : '') + (reasonOf(p.id) ? '<span class="meta why">' + T('Why: {w}', { w: esc(reasonOf(p.id)) }) + '</span>' : '')])) : '';
    return `<article class="card qcard ticket">
  <div class="stub qscore"><b class="num">${c.score}</b><span>${T('score')}</span></div>
  <div class="qbody">
    <h3>${esc(r.name)}${resent(r) ? ' <span class="chip warn">' + T('Updated') + '</span>' : ''}</h3>
    ${kvHtml(top)}
    <details class="more"><summary>${T('More details')}</summary>${proposalHtml(r, true)}${barsHtml(c)}${kvHtml(more)}${past}<h4>${T('Checks')}</h4><ul class="checks">${c.checks.map(k => '<li class="' + (k[1] ? 'ok' : 'no') + '"><b>' + (k[1] ? T('Pass') : T('Fail')) + '</b> ' + T('{a}. {b}', { a: esc(k[0]), b: esc(k[2]) }) + '</li>').join('')}</ul></details>
  </div>
  <div class="qact">
    ${r.status === 'info' ? '<div class="ai ai-wait"><span class="ai-k">' + T('Waiting for the organizer') + (p.rubric_version ? ' · ' + esc(T('Rubric {v}', { v: p.rubric_version })) : '') + '</span><p>' + (p.rubric_version && p.text ? esc(p.text) : T('Grab asked for more details. You can still approve or decline now.')) + '</p>' + (p.evidence && p.evidence.length ? '<p class="meta">' + esc(T('Evidence: {e}', { e: p.evidence.join('; ') })) + '</p>' : '') + '</div>'
      : '<div class="ai ai-' + (p.act || 'wait') + '"><span class="ai-k">' + (p.pending ? T('Verification pending') : p.unavailable ? T('Verification unavailable') : T('AI suggestion')) + (p.rubric_version ? ' · ' + esc(T('Rubric {v}', { v: p.rubric_version })) : '') + '</span><p>' + esc(p.text) + '</p>' + (p.evidence && p.evidence.length ? '<p class="meta">' + esc(T('Evidence: {e}', { e: p.evidence.join('; ') })) + '</p>' : '') + '</div>'}
    <div class="acts">${['approve', 'info', 'decline'].map(a => '<button type="button" class="act act-' + a + (a === p.act && (r.status !== 'info' || !!p.rubric_version) ? ' pick' : '') + '" data-decide="' + esc(r.id) + '" data-act="' + a + '"><span>' + ACT[a]() + '</span></button>').join('')}</div>
  </div>
</article>`;
  }
  // The staff chat screen: one chat per approved request, newest message first.
  function tabMessages(el, chatId) {
    el.innerHTML = '<h2 class="sr">' + T('Messages') + '</h2>' + tgBanner() + chatsHtml(chatId, T('No chats yet.'));
  }
  function tabQueue(el, rk, need, asked) {
    const recent = rk.rows.filter(x => x.q.status === 'approved' || x.q.status === 'declined').sort((a, b) => String(b.q.reviewed_at || '').localeCompare(String(a.q.reviewed_at || '')));
    const H = { e: T('Event'), o: T('Organizer'), d: T('Date'), k: T('Decision'), a: T('Amount') };
    el.innerHTML = `
<div class="sec-head"><h2 class="sr">${T('Needs a decision')}</h2><p class="meta">${T('Passed every check and scored {l} or more. Requests sent again come first, then the highest score.', { l: num(S.rules.review_line) })}</p></div>
${need.length ? '<div class="cards">' + need.slice().sort((a, b) => resent(b.q) - resent(a.q)).map(qCard).join('') + '</div>' : '<div class="empty">' + T('Nothing needs a decision right now. New requests that pass the rules will appear here.') + '</div>'}
${asked.length ? '<div class="sec-head mt"><h2>' + T('Waiting for the organizer') + '</h2><p class="meta">' + T('Grab asked for details. These come back to the top when the organizer sends them again.') + '</p></div><div class="cards">' + asked.map(qCard).join('') + '</div>' : ''}
${recent.length ? '<h2 class="mt">' + T('Decided') + '</h2><div class="scroll"><table class="stack"><thead><tr><th>' + H.e + '</th><th>' + H.o + '</th><th>' + H.d + '</th><th>' + H.k + '</th><th class="n">' + H.a + '</th></tr></thead><tbody>' +
  recent.map(x => '<tr><td data-l="' + esc(H.e) + '"><b>' + esc(x.q.name) + '</b></td><td data-l="' + esc(H.o) + '">' + esc(orgOf(x.q.organizer_id).org_name || '') + '</td><td data-l="' + esc(H.d) + '">' + esc(fdate(x.q.event_date)) + '</td><td data-l="' + esc(H.k) + '"><span class="chip ' + (x.q.status === 'approved' ? 'ok">' + T('Approved') : 'bad">' + T('Declined')) + '</span></td><td class="n" data-l="' + esc(H.a) + '">' + (x.q.status === 'approved' ? money(x.q.approved_amount) : '') + '</td></tr>').join('') +
  '</tbody></table></div>' : ''}`;
    $$('[data-decide]', el).forEach(b => b.addEventListener('click', () => {
      const x = rk.rows.find(y => y.q.id === b.dataset.decide);
      if (x) openDecide(x, b.dataset.act);
    }));
  }
  // The suggestion on each card. For now it is fixed text made from the score and the budget, not a model.
  // act: what to do. text: why. ask: the message for "ask for details or suggest".
  const ACT = { approve: () => T('Approve'), info: () => T('Ask for details'), decline: () => T('Decline') };
  // The terms that come with an approval, drawn as a pass: the amount, the event, what Grab gives and what Grab gets,
  // then the terms. Staff see it in the Approve pop-up. Organizers see it under their approved request and in the
  // chat. It is drawn from the request, in the reader's language, so it is not part of the message text.
  const TERMS = [N('Grab gives this support in kind, not as cash.'), N('Use the support only for this event.'), N('Give Grab everything in the Grab gets list.'),
    N('Tell Grab before you change the date, venue or size of the event. If the event changes, Grab can stop the support.'),
    N('Within 7 days after the event, send your results in the Event Partner chat: guests, Grab rides and photos.')];
  // The organizer's sponsorship packages from the request: each tier with its name (as saved), price and benefits.
  function packagesOf(r) {
    if (isProp(r.proposal)) {
      const sups = r.proposal.support || [];
      return { pk: { tiers: [], std: [], custom: [], note: '' }, prop: true, list: r.proposal.packs.map((p, i) => ({ key: p.id, name: packName(p, i), price: p.value == null ? 0 : p.value, has: p.value != null,
        sup: sups.find(s => s.pkg === p.id) || null,
        benefits: benefitLines(p).map(b => b.label + (b.text ? ': ' + b.text : '')) })) };
    }
    const pk = parseBrandNote(r.brand_note, r.visibility);
    const rows = pk.std.map((x, i) => ({ label: x.label || T(VIS[i][0]), cols: x.cols })).concat(pk.custom).filter(x => x.label);
    const hasTable = /^Packages:/m.test(String(r.brand_note || ''));
    return { pk, list: hasTable ? pk.tiers.map((t, i) => ({ key: t.name || 'Package ' + (i + 1), name: t.name || T('Package {n}', { n: i + 1 }),
      price: num(String(t.value || '').replace(/[^0-9.]/g, '')), has: !!t.value, benefits: rows.filter(x => x.cols[i]).map(x => x.label) })) : [] };
  }
  function pkgCost(r, p, R) {
    const t = p && p.sup && p.sup.types;
    if (!t) return null;
    const ru = R || { keep_pct: 50, take_pct: 15, rides_per_rider: 2, max_off: 1.5 };
    let rideCost = 0;
    if (t.rides) {
      const u = t.rides.users != null ? num(t.rides.users) : (num(r.people) * num(ru.keep_pct || 50) / 100 * num(ru.take_pct || 15) / 100);
      const rpu = t.rides.rides_per_user != null ? num(t.rides.rides_per_user) : num(ru.rides_per_rider || 2);
      const perRide = t.rides.khr != null ? num(t.rides.khr) / 4000 : num(ru.max_off || 1.5);
      rideCost = Math.round(u * rpu * perRide);
    }
    const booth = Math.round(t.booth && t.booth.usd != null ? num(t.booth.usd) : 0);
    const other = Math.round(t.other && t.other.usd != null ? num(t.other.usd) : 0);
    return rideCost + booth + other;
  }
  function termsHtml(r, amount) {
    const R = S.rules || { max_off: r._max_off, rides_per_rider: r._rides }, org = orgOf(r.organizer_id).org_name || (S.me && S.me.id === r.organizer_id ? S.me.org_name : '') || '';
    const { pk, list: packs, prop } = packagesOf(r), chosen = r.grab_package ? packs.find(p => p.key === r.grab_package) : null, named = pk.tiers.some(t => t.name);
    const sup = chosen && chosen.sup ? chosen.sup : (prop && packs.length === 1 && packs[0].sup ? packs[0].sup : null);
    const gives = [];
    if (sup && sup.types) {
      const st = sup.types;
      if (st.rides) {
        const tr = st.rides, parts = [];
        if (tr.pct != null) parts.push(T('{p}% off', { p: tr.pct }));
        if (tr.khr != null) parts.push(T('up to {k} KHR per ride', { k: fmt(tr.khr) }));
        else parts.push(T('up to {off} per ride', { off: '$' + num(R.max_off).toFixed(2) }));
        const rpu = tr.rides_per_user != null ? tr.rides_per_user : num(R.rides_per_rider);
        parts.push(T('{n} rides per user', { n: fmt(rpu) }));
        if (tr.users != null) parts.push(T('for {u} users', { u: fmt(tr.users) }));
        gives.push(T('Ride discounts: {d}.', { d: parts.join(', ') }) + (tr.text ? ' ' + tr.text : ''));
      }
      if (st.booth) {
        const busd = st.booth.usd != null ? st.booth.usd : r.booth_fee;
        gives.push(num(busd) > 0 ? T('Booth: Grab pays the booth fee, up to {m}.', { m: money(busd) }) : T('Booth support at the event.'));
      }
      if (st.app) gives.push(st.app.text ? T('Promotion in the Grab app: {d}.', { d: st.app.text }) : T('Promotion of your event in the Grab app.'));
      if (st.other) gives.push((st.other.name ? st.other.name + ': ' : '') + (st.other.text || '') + (st.other.usd != null ? ' (' + money(st.other.usd) + ')' : ''));
    } else {
      if (r.ask_rides) gives.push(T('Ride discounts: up to {off} off each ride, {n} rides per guest, to and from the venue on the event day.', { off: '$' + num(R.max_off).toFixed(2), n: num(R.rides_per_rider) }));
      if (num(r.booth_fee) > 0) gives.push(T('Booth: Grab pays the booth fee, up to {m}.', { m: money(r.booth_fee) }));
      if (r.ask_app) gives.push(T('Promotion of your event in the Grab app.'));
    }
    const gets = chosen ? chosen.benefits.slice() : prop ? packs.map(p => p.name + ': ' + p.benefits.join('; ')) : pk.std.map((x, i) => ({ label: x.label || T(VIS[i][0]), cols: x.cols })).concat(pk.custom).filter(x => x.label && x.cols.some(Boolean))
      .map(x => x.label + (named ? ' (' + pk.tiers.filter((t, i) => x.cols[i]).map(t => t.name || T('Package tier')).join(', ') + ')' : ''));
    if (pk.note) gets.push(pk.note);
    const shared = prop && Array.isArray(r.proposal.shared) ? r.proposal.shared.filter(Boolean) : [];
    TERMS_LISTS[r.id] = { shared: shared.slice(), gets: gets.slice(), gives: gives.slice(), terms: TERMS.filter((t, i) => i !== 2 || gets.length).map(t => T(t)) };
    const list = a => '<ul>' + a.map(x => '<li>' + esc(x) + '</li>').join('') + '</ul>';
    const fact = (k, v, wide) => '<div' + (wide ? ' class="wide"' : '') + '><dt>' + k + '</dt><dd>' + esc(v) + '</dd></div>';
    // Everything the organizer told Grab in the request, so both sides agree on the same facts.
    const pick = optLabel;
    const o = S.orgs.find(x => x.id === r.organizer_id) || (S.me && S.me.id === r.organizer_id ? S.me : {});
    const facts = [
      [T('Event type'), TYPES[r.event_type] ? T(TYPES[r.event_type]) : ''], [T('Date'), fdate(r.event_date) + (r.end_date && r.end_date !== r.event_date ? ' ' + T('to') + ' ' + fdate(r.end_date) : '')], r.start_time ? [T('Time'), String(r.start_time).slice(0, 5) + (r.end_time ? ' ' + T('to') + ' ' + String(r.end_time).slice(0, 5) : '')] : [T('Event ends'), pick(END, r.ends)],
      [T('City'), cityName(r.city)],
      chosen ? [T('Sponsorship package'), chosen.name + (chosen.has ? ' (' + money(chosen.price) + ')' : ''), true] : null,
      [T('Venue'), r.venue || T('Venue not given')], [T('People expected'), fmt(r.people)], [T('Who attends'), audText(audGroups(r))], [T('Largest group'), mainText(r.main_group) + (r.main_share != null && num(r.main_share) < 4 ? ' (' + pick(SHARE, r.main_share) + ')' : '')], [T('Expats or international visitors'), r.intl == null ? '' : pick(INTL, r.intl)], [T('Guests under 18'), r.minors == null ? '' : pick(MINORS, r.minors)], [T('Ages'), ageText(r.age_groups)], [T('How guests get there'), travelText(r.travel_modes)],
      [T('Parking'), pick(PARK, r.parking)],
      r.est_reach != null || r.est_rides != null ? [T("Organizer's estimate"), T('{a} people see Grab, {b} Grab rides', { a: r.est_reach != null ? fmt(r.est_reach) : '?', b: r.est_rides != null ? fmt(r.est_rides) : '?' }), true] : null,
      [T('Contact'), [o.contact_name, o.phone, o.email].filter(Boolean).join(', '), true]
    ].concat(QS.slice(0, 3).filter(x => r[x[3]]).map(x => [T(x[0]), r[x[3]], true])).filter(x => x && x[1]);
    return '<div class="deal"><div class="pass">' +
      '<div class="pass-top"><div class="pass-ev"><span class="pass-k">' + T('Grab support') + '</span><b>' + esc(r.name) + '</b>' + (org ? '<span>' + esc(org) + '</span>' : '') + '</div>' +
      '<div class="pass-amt"><span>' + T('up to') + '</span><b class="num">' + money(amount) + '</b></div></div>' +
      '<div class="pass-body"><dl class="pass-facts">' + facts.map(x => fact(x[0], x[1], x[2])).join('') + '</dl>' +
      '<div class="pass-x">' + (shared.length ? '<div><h5>' + T('Shared goals and expected outcomes') + '</h5>' + list(shared) + '</div>' : '') + (gets.length ? '<div><h5>' + T('Grab gets') + '</h5>' + list(gets) + '</div>' : '') + (gives.length ? '<div><h5>' + T('Grab gives') + '</h5>' + list(gives) + '</div>' : '') + '</div></div></div>' +
      '<ol class="tlist">' + TERMS.filter((t, i) => i !== 2 || gets.length).map(t => '<li>' + T(t) + '</li>').join('') + '</ol></div>';
  }
  function pdfDiffs(r, f) {
    if (!f || typeof f !== 'object') return [];
    const out = [];
    if (f.people != null && r.people && Math.abs(f.people - r.people) > Math.max(50, r.people * 0.25)) {
      out.push(T('PDF says {n} people (form says {f})', { n: fmt(f.people), f: fmt(r.people) }));
    }
    if (f.event_date && r.event_date && f.event_date !== r.event_date) {
      out.push(T('PDF date is {d} (form says {f})', { d: fdate(f.event_date), f: fdate(r.event_date) }));
    }
    if (f.city && r.city && f.city !== r.city) {
      out.push(T('PDF city is {c} (form says {f})', { c: T(f.city), f: T(r.city) }));
    }
    if (f.booth_fee > 0 && num(r.booth_fee) === 0) {
      out.push(T('PDF mentions {m} fee (form says $0)', { m: money(f.booth_fee) }));
    }
    if (f.rival_sponsor === true && !r.rival_sponsor) {
      out.push(T('PDF mentions a rival ride app sponsor'));
    }
    return out;
  }
  async function scanStaffDoc(r, c, sugg, left) {
    const docPath = r && r.doc_path;
    const scanKey = docPath || (r && r.id ? 'req:' + r.id : null);
    if (!scanKey || S.docScans[scanKey]) return;
    S.docScans[scanKey] = { loading: true, status: docPath ? 'extracting' : 'assessing' };
    try {
      let b64 = null;
      if (docPath) {
        const { data, error } = await sb.storage.from('docs').createSignedUrl(docPath, 600);
        if (error || !data || !data.signedUrl) throw error || new Error('no url');
        const blob = await fetch(data.signedUrl).then(res => res.blob());
        b64 = await new Promise((res, rej) => {
          const rd = new FileReader();
          rd.onload = () => res(String(rd.result || '').split(',')[1] || '');
          rd.onerror = () => rej(rd.error || new Error('read failed'));
          rd.readAsDataURL(blob);
        });
      }
      const requestData = {
        name: r.name, venue: r.venue, status: r.status, decision_note: r.decision_note || '',
        audience_note: r.audience_note || '', travel_note: r.travel_note || '', measure_note: r.measure_note || '',
        notes: r.notes || '', proposal: r.proposal || null,
        people: r.people, event_date: r.event_date, city: r.city, rival_sponsor: !!r.rival_sponsor,
        score: c ? c.score : null, criteria_scores: c ? c.s : null, cost: c ? c.cost : null, budget_left: left != null ? left : null,
        review_line: S.rules ? num(S.rules.review_line) : 60, fi: c ? c.fi : -1
      };
      const reqBody = b64 ? { pdfBase64: b64, fileName: docPath, requestData } : { requestData };
      // On a laptop the dev server runs Gemini (POST /api/scan-pdf). On the live site the scan-pdf function does.
      let resObj = null;
      if (/^(localhost|127\.0\.0\.1)$/i.test(location.hostname)) {
        const res = await fetch('/api/scan-pdf', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(reqBody) });
        const j = await res.json().catch(() => ({}));
        if (!res.ok || (!j.fields && !j.verification)) throw new Error(j.error || 'scan failed');
        resObj = j;
      } else {
        const { data: d2, error: e2 } = await sb.functions.invoke('scan-pdf', { body: reqBody });
        if (e2 || !d2 || (!d2.fields && !d2.verification)) throw e2 || new Error('scan failed');
        resObj = d2;
      }
      const saved = { fields: resObj.fields || null, assessment: resObj.assessment || null, verification: resObj.verification || null, rubric_version: resObj.rubric_version || null, status: resObj.status || 'done' };
      S.docScans[scanKey] = saved;
      try { localStorage.setItem('ep-doc-scans', JSON.stringify(S.docScans)); } catch (e) { /* storage full */ }
      if (r.id) {
        r.ai_status = saved.status;
        r.rubric_version = saved.rubric_version;
        r.ai_assessment = { fields: saved.fields, assessment: saved.assessment, verification: saved.verification };
        sb.from('requests').update({ ai_status: saved.status, rubric_version: saved.rubric_version, ai_assessment: r.ai_assessment }).eq('id', r.id).then(() => {}).catch(() => {});
      }
      redraw();
    } catch (e) {
      S.docScans[scanKey] = { failed: true, status: 'error' };
      if (docPath) redraw();
    }
  }
  function aiPick(x) {
    const r = x.q, s = x.c.score, evMonth = x.month || monthOf(r.event_date), leftNum = leftFor(evMonth), left = money(x.sugg), month = esc(monthName(evMonth));
    const savedAi = r.ai_assessment && typeof r.ai_assessment === 'object' ? r.ai_assessment : null;
    const scanKey = r.doc_path || (r.id ? 'req:' + r.id : null);
    const scan = (scanKey ? S.docScans[scanKey] : null) || (savedAi ? Object.assign({}, savedAi, { rubric_version: r.rubric_version, status: r.ai_status }) : null);
    if (scanKey && !scan) scanStaffDoc(r, x.c, x.sugg, leftNum);
    const curScan = (scanKey ? S.docScans[scanKey] : null) || scan;
    if (r.doc_path && (!curScan || curScan.loading)) {
      return {
        act: null, pending: true,
        ask: T('Thank you for your request. Please tell us how people will see Grab at your event, and add photos or links from your past events. Then send your request again.'),
        text: T('Verification pending. Review the PDF manually or wait for the scan to finish.')
      };
    }
    if (r.doc_path && curScan.failed) {
      return {
        act: null, unavailable: true,
        ask: T('Thank you for your request. Please tell us how people will see Grab at your event, and add photos or links from your past events. Then send your request again.'),
        text: T('Verification unavailable. The PDF could not be checked automatically; please review it manually.')
      };
    }
    if (curScan && curScan.verification && ['approve', 'info', 'decline'].includes(curScan.verification.recommendation)) {
      const v = curScan.verification, a = curScan.assessment || {};
      const askMsg = v.ask_message || (x.st === 'part' ? T('Thank you for your request. Grab can support up to {m} for events in {month}. Please lower your ask to {m} and send your request again.', { m: left, month }) : T('Thank you for your request. Please tell us how people will see Grab at your event, and add photos or links from your past events. Then send your request again.'));
      return {
        act: v.recommendation,
        ask: askMsg,
        text: v.reason || a.summary || '',
        evidence: Array.isArray(a.evidence) ? a.evidence : [],
        rubric_version: v.rubric_version || curScan.rubric_version || r.rubric_version || '',
        status: v.status || curScan.status || r.ai_status || 'done'
      };
    }
    const diffs = curScan && curScan.fields ? pdfDiffs(r, curScan.fields) : [];
    if (diffs.length) {
      const joined = diffs.join('; ');
      return {
        act: 'info',
        ask: T('Thank you for your request. Some details in your PDF do not match the form: {d}. Please check and send your request again.', { d: joined }),
        text: T('PDF mismatch: {d}.', { d: joined })
      };
    }
    const pdfNote = curScan && curScan.fields ? ' ' + T('PDF matches the form.') : '';
    const ask = x.st === 'part' ? T('Thank you for your request. Grab can support up to {m} for events in {month}. Please lower your ask to {m} and send your request again.', { m: left, month })
      : x.st === 'wait' ? T('Thank you for your request. The budget for events in {month} is used up. Please make your ask smaller, then send your request again.', { month })
      : T('Thank you for your request. Please tell us how people will see Grab at your event, and add photos or links from your past events. Then send your request again.');
    if (x.st === 'wait') return s < 70 ? { act: 'decline', ask, text: T('Score {s}. No budget is left for {month}, and the plan is not strong enough to wait.', { s, month }) + pdfNote }
      : { act: 'info', ask, text: T('Good event, score {s}, but no budget is left for {month}.', { s, month }) + pdfNote };
    if (x.st === 'part') return { act: 'info', ask, text: T('Good event, score {s}, but it asks for {c} and only {m} is left for {month}.', { s, c: money(x.c.cost), m: left, month }) + pdfNote };
    if (s >= 75) return { act: 'approve', ask, text: T('Score {s}, within budget, {n} people expected.', { s, n: fmt(x.q.people) }) + pdfNote };
    return { act: 'info', ask, text: T('Score {s}, close to the review line of {l}. Ask for more proof that many people will see Grab.', { s, l: num(S.rules.review_line) }) + pdfNote };
  }
  // The decision pop-up for the button staff clicked: only the boxes that decision needs.
  function openDecide(x, act) {
    const r = x.q, org = orgOf(r.organizer_id), p = aiPick(x);
    let d = $('#decide');
    if (!d) { d = document.createElement('dialog'); d.id = 'decide'; d.className = 'decide'; d.setAttribute('aria-labelledby', 'decT'); document.body.appendChild(d); }
    const GO = { approve: org.verified ? T('Approve') : T('Verify and approve'), info: T('Send to the organizer'), decline: T('Decline') };
    const TITLE = { approve: T('Approve {e}', { e: esc(r.name) }), info: T('Ask for details about {e}', { e: esc(r.name) }), decline: T('Decline {e}', { e: esc(r.name) }) };
    const WHY = { approve: T('Why approve?'), info: T('Why ask? (optional)'), decline: T('Why decline?') };
    const evMonth = monthOf(r.event_date), left = leftFor(evMonth), packs = packagesOf(r).list;
    const sharedList = isProp(r.proposal) && Array.isArray(r.proposal.shared) ? r.proposal.shared.filter(Boolean) : [];
    d.innerHTML = `<form novalidate>
<div class="dhead"><button class="dx" type="button" data-x aria-label="${esc(T('Close'))}">&times;</button><h2 id="decT">${TITLE[act]}</h2><p class="meta">${T('{org}, {date} ({when}), {people} expected', { org: esc(org.org_name || ''), date: esc(fdate(r.event_date)), when: when(x.c.dt), people: fmt(r.people) })}</p></div>
${act === 'approve' ? `<div class="f" data-for="approve"><label for="d-amount" class="req">${T('Amount to approve ($)')}</label><input id="d-amount" type="number" min="0" step="10" name="amount" value="${Math.round(x.sugg || 0)}"><span class="hint">${T('Asks for {c}. {l} is left for events in {month}.', { c: money(x.c.cost), l: money(left), month: esc(monthName(evMonth)) })}</span></div>` : ''}
${act === 'approve' && packs.length ? '<fieldset class="pkpick" data-for="approve"><legend>' + T("Which of the organizer's packages does Grab take?") + '</legend>' +
  packs.map((p, i) => '<label class="ck pk-opt"><input type="radio" name="pkg" value="' + i + '"> <span><b>' + esc(p.name) + '</b>' + (p.has ? ' <span class="num">' + money(p.price) + '</span>' : '') + (p.benefits.length ? '<small>' + esc(p.benefits.join(', ')) + '</small>' : '') + '</span></label>').join('') +
  '<label class="ck pk-opt"><input type="radio" name="pkg" value="" checked> <span>' + T('None of these. I set the amount.') + '</span></label></fieldset>' : ''}
${act === 'approve' && sharedList.length ? '<fieldset class="pkpick" data-for="approve" data-shared-pick><legend>' + T('Shared goals and expected outcomes') + '</legend>' +
  sharedList.map((g, i) => '<label class="ck"><input type="checkbox" name="sup_shared" value="' + i + '" checked> <span>' + esc(g) + '</span></label>').join('') + '</fieldset>' : ''}
${act === 'approve' ? '<fieldset class="pkpick" data-for="approve" data-sup-pick><legend>' + T('What support does Grab approve?') + '</legend>' +
  '<label class="ck"><input type="checkbox" name="sup_rides"' + (r.ask_rides ? ' checked' : '') + '> <span>' + T('Ride discounts for guests') + '</span></label>' +
  '<label class="ck"><input type="checkbox" name="sup_booth"' + (num(r.booth_fee) > 0 ? ' checked' : '') + '> <span>' + T('Booth fee paid by Grab') + '</span></label>' +
  '<label class="ck"><input type="checkbox" name="sup_app"' + (r.ask_app ? ' checked' : '') + '> <span>' + T('Promotion of your event in the Grab app') + '</span></label></fieldset>' : ''}
<div class="f"><label for="d-reason">${WHY[act]}</label><textarea id="d-reason" name="reason" maxlength="500"></textarea><span class="hint">${T('Only Grab staff see this.')}</span></div>
<div class="f"><label for="d-note"${act === 'decline' ? '' : ' class="req"'}>${act === 'decline' ? T('Message to the organizer (optional)') : T('Message to the organizer')}</label><textarea id="d-note" name="note" maxlength="600"></textarea>${act === 'info' ? '<span class="hint" data-for="info">' + T('The organizer gets a button to edit request {c} and send it again.', { c: esc(r.code || '') }) + '</span>' : ''}</div>
${act === 'approve' ? `<section class="dterms" data-for="approve"><div><h3>${T('Terms and conditions')}</h3><p class="meta">${T('The organizer gets these terms with your message.')}</p></div><div data-terms></div></section>` : ''}
<p class="err" role="alert"></p>
<div class="row-end"><button class="btn" type="button" data-cancel>${T('Cancel')}</button><button class="btn ${act === 'decline' ? 'danger' : 'main'}" type="submit" data-go>${GO[act]}</button></div>
</form>`;
    const f = $('form', d), el = f.elements, err = $('.err', f);
    const amt = () => (el.amount ? Math.max(0, Math.round(+el.amount.value || 0)) : 0);
    let typed = false;
    el.note.value = act === 'approve' ? defaultNote('approve', amt(), r) : act === 'info' ? p.ask : '';
    if (act === 'decline') el.note.placeholder = defaultNote('decline');
    el.note.addEventListener('input', () => { typed = true; });
    // The terms follow the amount, and so does the message until staff change it.
    // The package Grab picks, if any: its price fills the amount, and its benefits go into the terms.
    const pkgKey = () => { const c = $('input[name=pkg]:checked', f); return c && c.value !== '' ? packs[+c.value].key : null; };
    const supState = () => ({
      rides: el.sup_rides ? el.sup_rides.checked : !!r.ask_rides,
      booth: el.sup_booth ? el.sup_booth.checked : num(r.booth_fee) > 0,
      app: el.sup_app ? el.sup_app.checked : !!r.ask_app
    });
    const previewReq = () => {
      const key = pkgKey(), st = supState();
      const base = Object.assign({}, r, { grab_package: key, ask_rides: st.rides, ask_app: st.app, booth_fee: st.booth ? num(r.booth_fee) : 0 });
      if (isProp(r.proposal)) {
        const pr = JSON.parse(JSON.stringify(r.proposal));
        const shBoxes = $$('input[name=sup_shared]', f);
        if (shBoxes.length) pr.shared = shBoxes.filter(c => c.checked).map(c => sharedList[+c.value]).filter(Boolean);
        pr.support = (pr.support || []).map(s => {
          if (key && s.pkg !== key) return s;
          const nt = Object.assign({}, s.types);
          if (!st.rides) delete nt.rides;
          if (!st.booth) delete nt.booth;
          if (!st.app) delete nt.app;
          return Object.assign({}, s, { types: nt });
        });
        base.proposal = pr;
      }
      return base;
    };
    const termsBox = () => { const box = $('[data-terms]', f); if (box) box.innerHTML = termsHtml(previewReq(), amt()); };
    if (el.amount) el.amount.addEventListener('input', () => { if (!typed) el.note.value = defaultNote('approve', amt(), r); termsBox(); });
    ['sup_rides', 'sup_booth', 'sup_app'].forEach(n => { if (el[n]) el[n].addEventListener('change', termsBox); });
    $$('input[name=sup_shared]', f).forEach(cb => cb.addEventListener('change', termsBox));
    $$('input[name=pkg]', f).forEach(rb => rb.addEventListener('change', () => {
      const p = rb.value !== '' ? packs[+rb.value] : null;
      if (p && p.sup && p.sup.types) {
        if (el.sup_rides) el.sup_rides.checked = !!p.sup.types.rides;
        if (el.sup_booth) el.sup_booth.checked = !!p.sup.types.booth;
        if (el.sup_app) el.sup_app.checked = !!p.sup.types.app;
      } else {
        if (el.sup_rides) el.sup_rides.checked = !!r.ask_rides;
        if (el.sup_booth) el.sup_booth.checked = num(r.booth_fee) > 0;
        if (el.sup_app) el.sup_app.checked = !!r.ask_app;
      }
      const est = p ? pkgCost(r, p, S.rules) : null;
      if (p && p.has && p.price > 0) { el.amount.value = Math.round(p.price); el.amount.dispatchEvent(new Event('input')); }
      else if (est != null) { el.amount.value = Math.round(est); el.amount.dispatchEvent(new Event('input')); }
      else termsBox();
    }));
    termsBox();
    const shut = () => { if (d.open) { if (d.close) d.close(); else d.open = false; } };
    $('[data-cancel]', f).addEventListener('click', shut);
    $('[data-x]', f).addEventListener('click', shut);
    f.addEventListener('submit', async ev => {
      ev.preventDefault();
      const amount = amt(), note = el.note.value.trim(), reason = el.reason.value.trim();
      if (act === 'approve' && !(amount > 0)) { err.textContent = T('Enter the amount to approve.'); el.amount.focus(); return; }
      if (act !== 'info' && reason.length < 3) { err.textContent = T('Write a short reason for this decision.'); el.reason.focus(); return; }
      if (act === 'info' && !note) { err.textContent = T('Write which details you need.'); el.note.focus(); return; }
      const btns = $$('button', f);
      btns.forEach(b => { b.disabled = true; });
      try {
        if (act === 'approve' && !org.verified) await q(sb.from('organizers').update({ verified: true }).eq('id', r.organizer_id).select().single());
        const st = supState(), pv = act === 'approve' ? previewReq() : null;
        const patch = act === 'approve' ? Object.assign({ status: 'approved', approved_amount: amount, grab_package: pkgKey(), ask_rides: st.rides, ask_app: st.app, booth_fee: st.booth ? num(r.booth_fee) : 0, decision_note: note || defaultNote('approve', amount, r) }, isProp(r.proposal) ? { proposal: pv.proposal } : {})
          : act === 'decline' ? { status: 'declined', approved_amount: null, decision_note: note || defaultNote('decline') }
          : { status: 'info', decision_note: note };
        await q(sb.from('requests').update(patch).eq('id', r.id).select().single());
        if (act !== 'info' || reason.length >= 3) await q(sb.from('decisions').upsert({ request_id: r.id, action: act, reason: reason.slice(0, 500), decided_by: S.user.id }).select().single());
        // The message to the organizer also goes into the chat, marked with the decision, and to Telegram or email.
        // If this fails, the decision is still saved and staff can write in the chat by hand.
        try {
          const m = await q(sb.from('messages').insert({ request_id: r.id, body: patch.decision_note.slice(0, 1000), from_staff: true, kind: act }).select().single());
          sb.functions.invoke('notify', { body: { message_id: m.id } }).catch(() => {});
        } catch (e) { /* keep the decision */ }
        shut();
        await loadAll();
        toast(act === 'approve' ? T('Approved. The organizer can see it now.') : act === 'decline' ? T('Declined. The organizer keeps the free kit.') : T('Your question was sent to the organizer.'));
        renderStaff('queue');
      } catch (e) { btns.forEach(b => { b.disabled = false; }); err.textContent = friendly(e); }
    });
    d.showModal ? d.showModal() : (d.open = true);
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
      (r.status === 'approved' && agreedOf(r) ? ' <span class="chip ok">' + T('Agreement confirmed') + '</span>' : '') +
      (f ? '' : '<span class="track" aria-hidden="true"><span class="fill' + (c.score < line ? ' low' : '') + '" style="width:' + c.score + '%"></span><span class="thr" style="left:' + line + '%"></span></span>') +
      '</span><span class="sc">' + (f ? '<span class="small">' + T('No score') + '</span>' : c.score) + '</span></button>' +
      '<div class="det" id="d-' + id + '"' + (o ? '' : ' hidden') + '>' + scoreHtml(c) + kvHtml([[T('Asks for'), esc(asks(r))], [T('Cost estimate'), money(c.cost)]].concat(noteRows(r), [r.doc_path ? [T('Document'), docBtn(r)] : null, imgsOf(r).length ? [T('Brand photos'), shotsHtml(imgsOf(r))] : null, reasonOf(r.id) ? [T('Why this decision'), esc(reasonOf(r.id))] : null, r.decision_note ? [T('Message from Grab'), esc(noteOf(r.decision_note))] : null, r.status === 'approved' ? [T('Agreement'), agreedOf(r) ? (termsHtml(r, r.approved_amount), agreeProofHtml(r)) : esc(T('Waiting for the organizer to confirm the agreement.'))] : null])) + '</div></li>';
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
    el.innerHTML = '<div class="sec-head"><h2 class="sr">' + T('All upcoming requests') + '</h2><p class="meta">' + T('Ranked by score. Tap a request for its details.') + '</p><div class="acts"><button class="btn small" id="csvCopy" type="button">' + T('Copy CSV') + '</button></div></div>' +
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
  // The scoring rules. Grab staff read them. Only the Event Partner team (admins) change them, on the Admin page.
  function tabRules(el, admin) {
    const R = S.rules;
    // A number: a box for the admin, the value for everyone else.
    const val = (name, v, attrs) => admin ? '<input name="' + name + '" type="number" ' + attrs + ' value="' + v + '">' : '<span class="rov">' + fmt(v) + '</span>';
    const changed = R.updated_at ? fstamp(R.updated_at) : '';
    const H = { q: T('Question'), p: T('5 points if'), d: T('Data comes from'), w: T('Weight') };
    el.innerHTML = `<div class="sec-head"><h2 class="sr">${T('Scoring rules')}</h2><p class="meta">${T('Every request goes through the same three steps. A change applies to every request at once.')}${changed ? ' ' + T('Last changed {d}.', { d: esc(changed) }) : ''}</p></div>
${admin ? '<form id="fRules" novalidate>' : '<div class="rules-ro"><p class="note">' + T('Only the Event Partner team can change these rules.') + '</p>'}<div class="cols">
  <div><h3>${T('1. Must-pass checks')}</h3>
    <ul><li>${T('Enough notice before the event.')}</li><li>${T("The venue is inside Grab's service area.")}</li><li>${T('No rival ride app sponsors it.')}</li><li>${T("Enough people after Grab's cut.")}</li></ul>
    <p class="small">${T('A request that fails one check gets the free kit at once. No one reviews it.')}</p>
    <div class="set">
      <label>${T(FIELD.min_weeks)}${val('min_weeks', num(R.min_weeks), 'min="0" max="52"')}</label>
      <label>${T(FIELD.min_people)}${val('min_people', num(R.min_people), 'min="0" step="50"')}</label>
      <label class="wide">${T(FIELD.keep_pct)}${val('keep_pct', num(R.keep_pct), 'min="1" max="100"')}</label>
    </div></div>
  <div class="qt"><h3>${T('2. Score four questions')}</h3>
    <div class="scroll"><table class="stack"><thead><tr><th>${H.q}</th><th>${H.p}</th><th>${H.d}</th><th class="n">${H.w}</th></tr></thead><tbody>
    ${QS.map((x, i) => '<tr><td data-l="' + esc(H.q) + '"><b>' + T(x[0]) + '</b></td><td data-l="' + esc(H.p) + '">' + T(x[1]) + '</td><td data-l="' + esc(H.d) + '">' + T(x[2]) + '</td><td class="n" data-l="' + esc(H.w) + '">' + (admin ? '<input class="wt" name="w' + i + '" type="number" min="0" max="100" value="' + num(R.weights[i]) + '" aria-label="' + esc(T('Weight for {q}', { q: T(x[0]) })) + '">' : '<span class="rov">' + num(R.weights[i]) + '</span>') + '</td></tr>').join('')}
    </tbody><tfoot><tr><td data-l="">${T('Total weight')}</td><td></td><td></td><td class="n" id="wsum" data-l="${esc(T('Total'))}">${wsum()}</td></tr></tfoot></table></div>
    <p class="small">${T('Each answer earns 0 to 5. Points = score × weight ÷ 5. If the weights do not add up to 100, the total is scaled to 100.')}</p></div>
  <div><h3>${T('3. Decide and fund')}</h3>
    <ul><li>${T('<b>On or above the review line:</b> a person decides in the weekly review. Grab pays a capped discount per ride, from the top of the list until the budget runs out.')}</li><li>${T('<b>Below the line:</b> the free kit (ride link, QR code, poster). The organizer can buy vouchers.')}</li><li>${T('<b>Failed a check:</b> the free kit, sent automatically.')}</li></ul>
    <div class="set">
      <label>${T(FIELD.review_line)}${val('review_line', num(R.review_line), 'min="0" max="100"')}</label>
    </div>
    <h4 class="sub">${T('Ride costs')}</h4>
    <div class="set">
      <label>${T(FIELD.max_off)}${admin ? '<input name="max_off" type="number" min="0" step="0.25" value="' + num(R.max_off) + '">' : '<span class="rov">$' + num(R.max_off).toFixed(2) + '</span>'}</label>
      <label>${T(FIELD.take_pct)}${val('take_pct', num(R.take_pct), 'min="0" max="100"')}</label>
      <label>${T(FIELD.rides_per_rider)}${val('rides_per_rider', num(R.rides_per_rider), 'min="1" max="10" step="1"')}</label>
    </div>
    ${admin ? '' : '<p class="small">' + T('The monthly budget is set in the <a href="#grab/budget">Budget</a> tab.') + '</p>'}</div>
</div>
${admin ? '<p class="err" id="err" role="alert"></p><div class="row-end"><button class="btn" type="button" id="rDefaults">' + T('Fill in the defaults') + '</button><button class="btn main" type="submit">' + T('Save rules') + '</button></div></form>' : '</div>'}`;
    if (!admin) return;
    const f = $('#fRules');
    const sumNow = () => { $('#wsum').textContent = QS.reduce((t, x, i) => t + num(f.elements['w' + i].value), 0); };
    f.addEventListener('input', sumNow);
    $('#rDefaults').addEventListener('click', async () => {
      try {
        await q(sb.rpc('reset_rules'));
        await loadAll();
        toast(T('Rules saved. Every request has a new score.'));
        renderAdmin('rules');
      } catch (e) { toast(friendly(e), true); }
    });
    f.addEventListener('submit', async ev => {
      ev.preventDefault();
      const btn = $('button[type=submit]', f), err = $('#err');
      const g = k => Number(f.elements[k].value);
      const patch = {
        weights: QS.map((x, i) => Math.max(0, Math.round(g('w' + i)) || 0)),
        review_line: Math.round(g('review_line')), keep_pct: Math.round(g('keep_pct')), min_people: Math.round(g('min_people')), min_weeks: Math.round(g('min_weeks')),
        max_off: g('max_off'), take_pct: Math.round(g('take_pct')), rides_per_rider: Math.round(g('rides_per_rider'))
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
        renderAdmin('rules');
      } catch (e) { busy(btn, false); err.textContent = friendly(e); }
    });
  }

  // Budget: the money Grab gives each month, what is approved for events in this month and the months ahead.
  function tabBudget(el) {
    const R = S.rules, month = esc(monthName()), spent = spentThisMonth(), left = num(R.budget) - spent;
    const done = S.reqs.filter(r => r.status === 'approved' && monthOf(r.event_date) === thisMonth())
      .sort((a, b) => String(a.event_date).localeCompare(String(b.event_date)));
    const H = { e: T('Event'), o: T('Organizer'), d: T('Event date'), a: T('Amount') };
    // This month and the next five: what is approved for the events in each, and what is left.
    const ahead = [...Array(6)].map((_, i) => { const d = today(); d.setDate(1); d.setMonth(d.getMonth() + i); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0'); });
    const HM = { m: T('Month of the event'), a: T('Approved'), l: T('Left') };
    el.innerHTML = `<div class="sec-head"><h2 class="sr">${T('Budget')}</h2><p class="meta">${T('Set how much Grab gives each month. The Event Partner team sets the ride costs in the scoring rules.')}</p></div>
<div class="budget">
  <div>
    <div class="insight">
      <div class="card"><b>${money(R.budget)}</b>${T('budget for {month}', { month })}</div>
      <div class="card"><b>${money(spent)}</b>${T('approved for {month} events', { month })}</div>
      <div class="card${left < 0 ? ' over' : ''}"><b>${money(Math.abs(left))}</b>${left < 0 ? T('over the budget') : T('left in {month}', { month })}</div>
    </div>
    <h3>${T('Events in {month}', { month })}</h3>
    ${done.length ? '<div class="scroll"><table class="stack"><thead><tr><th>' + H.e + '</th><th>' + H.o + '</th><th>' + H.d + '</th><th class="n">' + H.a + '</th></tr></thead><tbody>' +
      done.map(r => '<tr><td data-l="' + esc(H.e) + '"><b>' + esc(r.name) + '</b></td><td data-l="' + esc(H.o) + '">' + esc(orgOf(r.organizer_id).org_name || '') + '</td><td data-l="' + esc(H.d) + '">' + esc(fdate(r.event_date)) + '</td><td class="n" data-l="' + esc(H.a) + '">' + money(r.approved_amount) + '</td></tr>').join('') +
      '</tbody><tfoot><tr><td data-l="">' + T('Total') + '</td><td></td><td></td><td class="n" data-l="' + esc(T('Total')) + '">' + money(spent) + '</td></tr></tfoot></table></div>'
      : '<div class="empty">' + T('Nothing approved for events in {month} yet.', { month }) + '</div>'}
    <h3>${T('Months ahead')}</h3>
    <div class="scroll"><table class="stack"><thead><tr><th>${HM.m}</th><th class="n">${HM.a}</th><th class="n">${HM.l}</th></tr></thead><tbody>${ahead.map(k => { const sp = spentFor(k), lf = num(R.budget) - sp; return '<tr><td data-l="' + esc(HM.m) + '"><b>' + esc(monthName(k)) + '</b></td><td class="n" data-l="' + esc(HM.a) + '">' + money(sp) + '</td><td class="n' + (lf < 0 ? ' over' : '') + '" data-l="' + esc(HM.l) + '">' + (lf < 0 ? '-' : '') + money(Math.abs(lf)) + '</td></tr>'; }).join('')}</tbody></table></div>
  </div>
  <form id="fBudget" class="card" novalidate>
    <h3>${T('Budget settings')}</h3>
    <div class="set">
      <label class="wide">${T(FIELD.budget)}<input name="budget" type="number" min="0" step="100" value="${num(R.budget)}"></label>
    </div>
    <p class="small" id="bEx"></p>
    <p class="err" id="err" role="alert"></p>
    <div class="row-end"><button class="btn" type="button" id="bDefaults">${T('Fill in the defaults')}</button><button class="btn main" type="submit">${T('Save budget')}</button></div>
  </form>
</div>`;
    const f = $('#fBudget'), g = k => Number(f.elements[k].value);
    // A worked example, so the settings read as money: what one event of 1,000 people would cost.
    const example = () => {
      // The ride costs come from the scoring rules, which the Event Partner team sets.
      const riders = Math.round(1000 * num(R.keep_pct) / 100 * num(R.take_pct) / 100), rides = riders * num(R.rides_per_rider);
      $('#bEx').textContent = T('Example: at an event of 1,000 people, about {n} guests use the link and take {r} rides, so Grab pays up to {c}.', { n: fmt(riders), r: fmt(rides), c: money(rides * num(R.max_off)) });
    };
    example();
    f.addEventListener('input', example);
    $('#bDefaults').addEventListener('click', () => {
      f.elements.budget.value = 2000;
      example();
      toast(T('Defaults filled in. Save to apply them.'));
    });
    f.addEventListener('submit', async ev => {
      ev.preventDefault();
      const btn = $('button[type=submit]', f), err = $('#err');
      const patch = { budget: g('budget') };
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

  /* ---------- history: who did what ---------- */
  const ACT_MAX = 500;
  const ACT_TEXT = {
    approve: N('{who} approved {what}'), decline: N('{who} declined {what}'), info: N('{who} asked for more details about {what}'),
    reopen: N('{who} put {what} back in review'), amount: N('{who} changed the approved amount for {what}'), results: N('{who} saved the results of {what}'),
    verify: N('{who} verified {what}'), unverify: N('{who} removed the verification of {what}'),
    budget: N('{who} changed the budget'), rules: N('{who} changed the scoring rules'),
    account_add: N('{who} added the Grab account {what}'), account_off: N('{who} turned off the Grab account {what}'),
    account_on: N('{who} turned on the Grab account {what}'), password: N('{who} set a new password for {what}'), other: N('{who} made a change')
  };
  const actVal = v => typeof v === 'number' ? v.toLocaleString('en-US', { maximumFractionDigits: 2 }) : Array.isArray(v) ? v.map(actVal).join(', ') : String(v ?? '');
  const clip = (t, n) => { t = String(t || '').trim(); return t.length > n ? t.slice(0, n - 1) + '…' : t; };
  // What changed: an amount, results, or each budget and rule setting from its old value to its new one. Escaped.
  function actChange(a) {
    const d = a.details || {}, v = x => (x == null ? '-' : x);
    if (a.action === 'approve' && d.amount != null) return T('Up to {m} in support', { m: money(d.amount) });
    if (a.action === 'amount') return T('{a} to {b}', { a: money(d.was), b: money(d.amount) });
    if (a.action === 'results') return T('{r} rides, {u} new users, {s} spent', { r: v(d.rides == null ? null : fmt(d.rides)), u: v(d.new_users == null ? null : fmt(d.new_users)), s: v(d.spent == null ? null : money(d.spent)) });
    if (a.action === 'account_add') return esc(d.email || '');
    if (a.action === 'budget' || a.action === 'rules') {
      return Object.keys(d).map(k => esc(k === 'weights' ? T('Question weights') : T(FIELD[k] || k)) + ': ' +
        T('{a} to {b}', { a: esc(actVal((d[k] || [])[0])), b: esc(actVal((d[k] || [])[1])) })).join('<br>');
    }
    return '';
  }
  function actRow(a) {
    const at = new Date(a.at), d = a.details || {};
    const line = T(ACT_TEXT[a.action] || ACT_TEXT.other, { who: '<b>' + esc(a.actor_name || T('Someone')) + '</b>', what: '<b>' + esc(a.subject) + '</b>' });
    const change = actChange(a);
    // The reason Grab wrote for a decision, or the question Grab asked. Grab staff and admins only.
    const said = clip(a.action === 'info' ? d.note : d.reason, 280);
    return '<li><time datetime="' + esc(a.at) + '">' + pad(at.getHours()) + ':' + pad(at.getMinutes()) + '</time><div><p>' + line + '</p>' +
      (change ? '<p class="meta">' + change + '</p>' : '') +
      (said ? '<p class="meta said">' + (a.action === 'info' ? T('Asked: {t}', { t: esc(said) }) : T('Reason: {t}', { t: esc(said) })) + '</p>' : '') + '</div></li>';
  }
  const dayName = k => (k === ymd(today()) ? T('Today') : k === inDays(-1) ? T('Yesterday') : fdate(k));
  // The history, a day at a time, newest first. It can show one person's changes.
  function historyHtml() {
    const all = S.acts;
    const head = '<div class="sec-head"><h2 class="sr">' + T('History') + '</h2><p class="meta">' + T('Every decision, change to the budget and rules, and account change, with who made it and when.') + '</p>';
    if (!all) return head + '</div><div class="empty">' + T('The history could not load. Tap Refresh to try again.') + '</div>';
    const names = [...new Set(all.map(a => a.actor_name).filter(Boolean))].sort((a, b) => a.localeCompare(b));
    const by = names.includes(S.actsBy) ? S.actsBy : '';
    const list = by ? all.filter(a => a.actor_name === by) : all;
    let h = '', day = '';
    for (const a of list) {
      const k = ymd(new Date(a.at));
      if (k !== day) { h += (day ? '</ul>' : '') + '<h3 class="aday">' + esc(dayName(k)) + '</h3><ul class="alog">'; day = k; }
      h += actRow(a);
    }
    if (day) h += '</ul>';
    const pick = names.length ? '<div class="acts"><label class="sr" for="actBy">' + T('Show the changes of') + '</label><select id="actBy" class="pill">' + opt('', T('Everyone'), by) + names.map(n => opt(n, n, by)).join('') + '</select></div>' : '';
    return head + pick + '</div>' + (h || '<div class="empty">' + (by ? T('{n} has no changes in the history yet.', { n: esc(by) }) : T('Nothing in the history yet.')) + '</div>') +
      (all.length >= ACT_MAX ? '<p class="small more-acts">' + T('This shows the latest {n} changes.', { n: ACT_MAX }) + '</p>' : '');
  }

  /* ---------- Admin: the Event Partner team makes the Grab accounts ---------- */
  // A password that is easy to read out: no 0, O, 1, l or I.
  function newPassword() {
    const A = 'abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789', b = new Uint32Array(14);
    try { crypto.getRandomValues(b); } catch (e) { for (let i = 0; i < b.length; i++) b[i] = Math.floor(Math.random() * 4294967296); }
    return [...b].map(n => A[n % A.length]).join('');
  }
  const ADMIN_ERR = {
    name: N("Enter the person's name."), email: N('Enter a valid email address.'), password: N('Use a password of 8 to 72 characters.'),
    taken: N('This email already has an Event Partner account. Use another email.'), self: N('You cannot turn off your own account.'),
    not_found: N('That account was not found. Refresh the page.'), connection: N('No connection. Check your internet and try again.'),
    failed: N('Something went wrong. Try again.')
  };
  const adminErr = r => T(ADMIN_ERR[r && r.error] || ADMIN_ERR.failed);
  const signinUrl = () => location.origin + location.pathname + '#grab';
  function renderAdmin(tab) {
    const on = S.accounts.filter(a => !a.off).length, off = S.accounts.length - on;
    app.innerHTML = `
<section class="band top slim"><div class="wrap">
  <h1 class="sr">${T('Admin')}</h1>
  <div class="kpis">
    <div class="kpi"><b class="num">${on}</b><span>${T('Grab accounts on')}</span></div>
    <div class="kpi"><b class="num">${off}</b><span>${T('Grab accounts off')}</span></div>
  </div>
</div></section>
${tabBar(ATABS.map(t => '<a href="#admin/' + t[0] + '" class="' + (t[0] === tab ? 'on' : '') + '"' + (t[0] === tab ? ' aria-current="page"' : '') + '>' + T(t[1]) + '</a>').join(''))}
<section class="band"><div class="wrap" id="tab"></div></section>`;
    const el = $('#tab');
    if (tab === 'history') el.innerHTML = historyHtml();
    else if (tab === 'password') tabPassword(el);
    else if (tab === 'rules') tabRules(el, true);
    else tabAccounts(el);
    showOpenTab();
  }
  // The sign-in details of an account just made, or just given a new password, to send to the person. They show once.
  function madeHtml() {
    const m = S.made;
    return '<div class="card made" role="status"><h3>' + (m.kind === 'add' ? T('Account added. Send these to {n}:', { n: esc(m.name) }) : T('New password set. Send these to {n}:', { n: esc(m.name) })) + '</h3>' +
      kvHtml([[T('Sign-in page'), esc(signinUrl())], [T('Email'), esc(m.email)], [T('Password'), '<b class="pw">' + esc(m.password) + '</b>']]) +
      '<p class="small">' + T('The password shows only here, until you close this box.') + '</p>' +
      '<div class="btns"><button class="btn small main" type="button" id="made-copy">' + T('Copy sign-in details') + '</button><button class="btn small" type="button" id="made-done">' + T('Close') + '</button></div></div>';
  }
  const madeText = () => [T('Event Partner sign-in for Grab staff'), T('Sign-in page') + ': ' + signinUrl(), T('Email') + ': ' + S.made.email, T('Password') + ': ' + S.made.password].join('\n');
  function tabAccounts(el) {
    const H = { n: T('Name'), e: T('Email'), l: T('Last sign-in'), s: T('Status') };
    const rows = S.accounts.map(a => '<tr><td data-l="' + esc(H.n) + '"><b>' + esc(a.name) + '</b>' + (a.demo ? ' <span class="chip muted">' + T('Demo') + '</span>' : '') + '</td>' +
      '<td class="nw" data-l="' + esc(H.e) + '">' + esc(a.email) + '</td>' +
      '<td class="nw" data-l="' + esc(H.l) + '">' + (a.last_sign_in_at ? esc(fstamp(a.last_sign_in_at)) : '<span class="meta">' + T('Never') + '</span>') + '</td>' +
      '<td data-l="' + esc(H.s) + '">' + (a.off ? '<span class="chip bad">' + T('Off') + '</span>' : '<span class="chip ok">' + T('On') + '</span>') + '</td>' +
      '<td><div class="btns"><button class="btn small" type="button" data-acc-pw="' + esc(a.user_id) + '">' + T('New password') + '</button>' +
      (a.off ? '<button class="btn small main" type="button" data-acc-on="' + esc(a.user_id) + '">' + T('Turn on') + '</button>'
        : '<button class="btn small danger" type="button" data-acc-off="' + esc(a.user_id) + '">' + T('Turn off') + '</button>') + '</div></td></tr>').join('');
    el.innerHTML = '<div class="sec-head"><h2 class="sr">' + T('Grab accounts') + '</h2><p class="meta">' + T('Only your team makes Grab accounts. Grab staff sign in on the website with the email and password you set here.') + '</p></div>' +
      '<div class="adm">' + (S.made ? madeHtml() : '') +
      `<form id="fAdd" class="card addacc" novalidate>
  <h2>${T('Add a Grab account')}</h2>
  <div class="addrow">
    <div class="f"><label for="a-name" class="req">${T('Name')}</label><input id="a-name" maxlength="120" autocomplete="off"></div>
    <div class="f"><label for="a-email" class="req">${T('Email')}</label><input id="a-email" type="email" maxlength="200" autocomplete="off"></div>
    <div class="f"><label for="a-pw" class="req">${T('Password')}</label><div class="phone-row"><input id="a-pw" maxlength="72" autocomplete="new-password" spellcheck="false" autocapitalize="off"><button class="btn small" type="button" id="a-gen">${T('Make one')}</button></div></div>
    <button class="btn main" type="submit">${T('Add account')}</button>
  </div>
  <p class="hint">${T('At least 8 characters. You send it to the person, with their email.')}</p>
  <p class="err" id="err" role="alert"></p>
</form>` +
      (rows ? '<div class="scroll"><table class="stack accts"><thead><tr><th>' + H.n + '</th><th>' + H.e + '</th><th>' + H.l + '</th><th>' + H.s + '</th><th></th></tr></thead><tbody>' + rows + '</tbody></table></div>'
        : '<div class="empty">' + T('No Grab accounts yet. Add the first one.') + '</div>') + '</div>';
    if ($('#made-copy', el)) $('#made-copy', el).onclick = () => copyText(madeText(), T('Sign-in details copied.'));
    if ($('#made-done', el)) $('#made-done', el).onclick = () => { S.made = null; tabAccounts(el); };
    $('#a-gen', el).onclick = () => { $('#a-pw', el).value = newPassword(); };
    const err = $('#err', el);
    $('#fAdd', el).addEventListener('submit', async ev => {
      ev.preventDefault();
      const btn = $('button[type=submit]', ev.currentTarget);
      const body = { name: $('#a-name', el).value.trim(), email: $('#a-email', el).value.trim().toLowerCase(), password: $('#a-pw', el).value };
      const bad = body.name.length < 2 ? ['a-name', 'name'] : !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(body.email) ? ['a-email', 'email']
        : body.password.length < 8 || body.password.length > 72 ? ['a-pw', 'password'] : null;
      if (bad) { err.textContent = adminErr({ error: bad[1] }); $('#' + bad[0], el).focus(); return; }
      err.textContent = '';
      busy(btn, true, T('Adding'));
      const r = await adminCall('add', body);
      if (!r || !r.ok) { busy(btn, false); err.textContent = adminErr(r); return; }
      S.made = { kind: 'add', name: body.name, email: body.email, password: body.password };
      toast(T('Grab account added.'));
      try { await loadAll(); } catch (e) { /* the list updates on Refresh */ }
      renderAdmin('accounts');
    });
  }
  // New password, Turn off and Turn on, from the list of Grab accounts.
  async function accountAction(b) {
    const id = b.dataset.accPw || b.dataset.accOff || b.dataset.accOn;
    const a = S.accounts.find(x => x.user_id === id);
    if (!a) return;
    let r, pw = '';
    if (b.dataset.accPw) {
      if (!(await ask(T('Set a new password for {n}?', { n: a.name }), T('Their old password stops working. You send them the new one.'), T('Set new password')))) return;
      pw = newPassword();
      b.disabled = true;
      r = await adminCall('password', { user_id: id, password: pw });
    } else if (b.dataset.accOff) {
      if (!(await ask(T('Turn off {n}?', { n: a.name }), T('They are signed out, and they cannot sign in until you turn the account on again. What they did stays in the history.'), T('Turn off')))) return;
      b.disabled = true;
      r = await adminCall('off', { user_id: id });
    } else {
      b.disabled = true;
      r = await adminCall('on', { user_id: id });
    }
    if (!r || !r.ok) { b.disabled = false; toast(adminErr(r), true); return; }
    if (pw) S.made = { kind: 'password', name: a.name, email: a.email, password: pw };
    toast(pw ? T('New password set.') : b.dataset.accOff ? T('Account turned off.') : T('Account turned on.'));
    try { await loadAll(); } catch (e) { /* the list updates on Refresh */ }
    renderAdmin('accounts');
  }
  // An admin changes their own password.
  function tabPassword(el) {
    el.innerHTML = `<div class="sec-head"><h2 class="sr">${T('Your password')}</h2><p class="meta">${T('Change the password of this admin account. Use 8 to 72 characters.')}</p></div>
<form id="fPw" class="card pwcard" novalidate>
  <div class="f"><label for="p-new" class="req">${T('New password')}</label><input id="p-new" type="password" maxlength="72" autocomplete="new-password"></div>
  <div class="f"><label for="p-again" class="req">${T('New password again')}</label><input id="p-again" type="password" maxlength="72" autocomplete="new-password"></div>
  <p class="err" id="err" role="alert"></p>
  <button class="btn main" type="submit">${T('Change password')}</button>
</form>`;
    const err = $('#err', el);
    $('#fPw', el).addEventListener('submit', async ev => {
      ev.preventDefault();
      const btn = $('button[type=submit]', ev.currentTarget), pw = $('#p-new', el).value, again = $('#p-again', el).value;
      if (pw.length < 8 || pw.length > 72) { err.textContent = T('Use a password of 8 to 72 characters.'); $('#p-new', el).focus(); return; }
      if (pw !== again) { err.textContent = T('The two passwords are not the same.'); $('#p-again', el).focus(); return; }
      err.textContent = '';
      busy(btn, true, T('Saving'));
      const { error } = await sb.auth.updateUser({ password: pw });
      busy(btn, false);
      if (error) { err.textContent = friendly(error); return; }
      $('#p-new', el).value = ''; $('#p-again', el).value = '';
      toast(T('Password changed.'));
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
  ${POSTER ? '<button class="btn big" type="button" id="ride-poster">' + T('Print poster') + '</button>' : ''}
  <p class="fine">${T('In the live version, this button opens the Grab app with the discount added to your account. Event Partner is not an official Grab service.')}</p>
</article></div></section>`;
  }

  /* ---------- one click handler for every view ---------- */
  // Send a chat message. The database accepts it only for an approved request.
  app.addEventListener('submit', async ev => {
    const f = ev.target.closest('.chatf');
    if (!f) return;
    ev.preventDefault();
    const ta = f.elements.body, body = ta.value.trim(), btn = $('button[type=submit]', f), req = f.elements.req && f.elements.req.value;
    if (!body) { ta.focus(); return; }
    if (!req) { toast(T('Pick the event this message is about.'), true); return; }
    busy(btn, true, T('Sending'));
    try {
      const m = await q(sb.from('messages').insert({ request_id: req, body: body.slice(0, 1000), from_staff: S.role === 'staff' }).select().single());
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
  // Photo thumbnails load from short-lived links to the private files. A link is kept for 9 of its 10 minutes.
  const shotUrls = new Map();
  let shotTimer = 0;
  function fillShots() {
    $$('img[data-img]:not([src]):not([data-wait])').forEach(async img => {
      const p = img.dataset.img, hit = shotUrls.get(p);
      // A photo that cannot load is hidden. (An empty src would also fire an error, so the image waits without one.)
      img.onerror = () => { const box = img.closest('.shot, .shotx'); if (box) box.classList.add('gone'); };
      if (hit && hit.until > Date.now()) { img.src = hit.url; return; }
      img.dataset.wait = '1';
      try {
        const { data, error } = await sb.storage.from('docs').createSignedUrl(p, 600);
        if (error || !data) throw error;
        shotUrls.set(p, { url: data.signedUrl, until: Date.now() + 540000 });
        img.src = data.signedUrl;
        delete img.dataset.wait;
      } catch (e) { img.closest('.shot, .shotx') && img.closest('.shot, .shotx').classList.add('gone'); }
    });
  }
  if (window.MutationObserver) new MutationObserver(() => { clearTimeout(shotTimer); shotTimer = setTimeout(fillShots, 30); }).observe(app, { childList: true, subtree: true });
  app.addEventListener('click', async ev => {
    const t = ev.target;
    const cp = t.closest('[data-copy]');
    if (cp) return copyText(cp.dataset.copy, T('Link copied.'));
    const dc = t.closest('[data-doc]');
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
    if (ps) {
      const r = S.reqs.find(x => x.id === ps.dataset.poster);
      if (!r) return;
      printPoster({ name: r.name, event_date: r.event_date, venue: r.venue, code: r.code, discount: r.status === 'approved' && r.ask_rides });
      return;
    }
    if (t.closest('#ride-poster') && RD) { printPoster({ name: RD.name, event_date: RD.event_date, venue: RD.venue, code: RIDE, discount: RD.approved && RD.ask_rides }); return; }
    const ag = t.closest('[data-agree]');
    if (ag) {
      const r = S.reqs.find(x => x.id === ag.dataset.agree);
      const box = ag.closest('[data-agree-box]');
      const ck = box && box.querySelector('[data-agree-ck]');
      const boxes = box ? [...box.querySelectorAll('input[type=checkbox]')] : [];
      if (!r || !ck || !boxes.length || !boxes.every(b => b.checked)) return;
      ag.disabled = true; boxes.forEach(b => { b.disabled = true; });
      try {
        const items = agreeItems(r);
        const snap = Object.assign(agreementSnapshot(r), { checked_items: items, checked_at: new Date().toISOString(), terms_text: TERMS_LISTS[r.id] || null });
        const updated = await q(sb.rpc('confirm_agreement', { p_request_id: r.id, p_version: AGREEMENT_VERSION, p_snapshot: snap }));
        if (updated) Object.assign(r, updated);
        const body = AGREE_PREFIX + r.name + ' (' + money(r.approved_amount) + ').';
        const m = await q(sb.from('messages').insert({ request_id: r.id, sender_id: S.user.id, from_staff: false, body }).select().single());
        S.msgs.push(m);
        sb.functions.invoke('notify', { body: { message_id: m.id } }).catch(() => {});
        redraw();
        toast(T('Agreement confirmed.'));
      } catch (e) { ag.disabled = false; boxes.forEach(b => { b.disabled = false; }); toast(friendly(e), true); }
      return;
    }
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
    const tu = t.closest('[data-tgunlink]');
    if (tu) {
      // Unlink: no more alerts in Telegram, and every other sign-in of this account ends (such as one opened from the bot).
      if (!(await ask(T('Unlink Telegram?'), T('Alerts will stop coming to Telegram, and Event Partner signs out on your other devices and in Telegram. You stay signed in here.'), T('Unlink')))) return;
      busy(tu, true, T('Unlinking'));
      let res = null;
      try { res = (await sb.functions.invoke('portal', { body: { action: 'unlink' } })).data; } catch (e) { res = null; }
      if (!res || res.state !== 'ok') { busy(tu, false); toast(T('That did not work. Try again in a minute.'), true); return; }
      try { await sb.auth.signOut({ scope: 'others' }); } catch (e) { /* the link is already gone */ }
      if (S.me) S.me.tg_chat_id = null;
      if (S.staff) S.staff.tg_user_id = null;
      route();
      toast(T('Telegram is unlinked.'));
      return;
    }
    const tc = t.closest('[data-tgconnect]');
    if (tc) {
      // A one-time code from the server, then a button that opens the bot with it. The bot links this account.
      busy(tc, true, T('Getting your link'));
      let res = null;
      try { res = (await sb.functions.invoke('portal', { body: { action: 'connect' } })).data; } catch (e) { res = null; }
      if (S.bot === undefined) await loadBot();
      const box = $('#tgc');
      if (!res || res.state !== 'ok' || !S.bot || !box) { busy(tc, false); toast(T('Event Partner could not make the link. Try again in a minute.'), true); return; }
      box.innerHTML = '<p>' + T('Open the bot and tap {start}. The link works once, within 15 minutes.', { start: '<b>Start</b>' }) + '</p><a class="btn small main" href="https://t.me/' + esc(S.bot) + '?start=c_' + esc(res.code) + '" target="_blank" rel="noopener">' + T('Open Telegram') + '</a>';
      return;
    }
    const ac = t.closest('[data-acc-pw],[data-acc-off],[data-acc-on]');
    if (ac) return accountAction(ac);
    const rf = t.closest('#refresh');
    if (rf) {
      // The icon turns while the data loads. The page is drawn again when it arrives.
      rf.disabled = true; rf.classList.add('turning');
      try { await loadAll(); route(); toast(T('Up to date.')); } catch (e) { rf.disabled = false; rf.classList.remove('turning'); toast(friendly(e), true); }
      return;
    }
    if (t.closest('#csvCopy')) return copyText(csvText(), T('CSV copied. Paste it into a sheet.'));
    const rb = t.closest('.rbtn');
    if (rb) {
      const id = rb.closest('.row').dataset.id;
      if (S.open.has(id)) S.open.delete(id); else S.open.add(id);
      rb.setAttribute('aria-expanded', String(S.open.has(id)));
      const det = document.getElementById('d-' + id);
      if (det) det.hidden = !S.open.has(id);
    }
  });
  app.addEventListener('change', ev => {
    const ck = ev.target.closest('[data-agree-ck], [data-agree-item]');
    if (!ck) return;
    const box = ck.closest('[data-agree-box]');
    if (!box) return;
    const all = [...box.querySelectorAll('input[type=checkbox]')], done = all.filter(b => b.checked).length;
    const btn = box.querySelector('[data-agree]'), cnt = box.querySelector('[data-agree-count]');
    if (btn) btn.disabled = done !== all.length;
    if (cnt) cnt.textContent = T('{a} of {b} checked', { a: done, b: all.length });
  });

  // The history shows one person's changes, or everyone's.
  app.addEventListener('change', ev => {
    if (ev.target.id !== 'actBy') return;
    S.actsBy = ev.target.value;
    route();
  });

  document.addEventListener('submit', async ev => {
    const fm = ev.target.closest && ev.target.closest('form.discuss');
    if (!fm) return;
    ev.preventDefault();
    const id = fm.dataset.discuss, picks = $$('input[name=discuss]:checked', fm).map(c => c.value), btn = $('button[type=submit]', fm);
    busy(btn, true, T('Saving'));
    try {
      await q(sb.from('requests').update({ discuss_packages: picks }).eq('id', id).select().single());
      const r = S.reqs.find(x => x.id === id);
      if (r) r.discuss_packages = picks;
      toast(picks.length ? T('Packages selected for discussion. Nothing is approved.') : T('No packages are selected for discussion.'));
    } catch (e) { toast(friendly(e), true); }
    busy(btn, false);
  });

  /* ---------- language switch: draw the same view again and keep what people typed ---------- */
  const fieldKey = e => { const row = e.closest('[data-id]'); return (row ? row.dataset.id + '/' : '') + (e.id || e.name) + (e.type === 'checkbox' ? ':' + e.value : ''); };
  redraw = () => {
    if (!S.ready) { if (S.loading) app.innerHTML = loadingHtml(S.loading); return; }
    const keep = new Map($$('input, select, textarea', app).map(e => [fieldKey(e), e.type === 'checkbox' ? e.checked : e.value]));
    drawBar();
    if (RIDE) drawRide();
    else if (S.role === 'error') drawError();
    else route();
    if (!keep.size) return;
    $$('input, select, textarea', app).forEach(e => { const k = fieldKey(e); if (!keep.has(k)) return; if (e.type === 'checkbox') e.checked = keep.get(k); else e.value = keep.get(k); });
    ['#fReq', '#fRules'].forEach(s => { const f = $(s); if (f) f.dispatchEvent(new Event('input', { bubbles: true })); });
  };

  /* ---------- start ---------- */
  window.addEventListener('hashchange', () => { window.scrollTo(0, 0); route(); });
  who.addEventListener('click', ev => { if (ev.target.closest('#signout')) signOut(); });
  document.addEventListener('visibilitychange', async () => {
    if (document.hidden || !S.user || !['staff', 'organizer'].includes(S.role)) return;
    if (Date.now() - S.loadedAt < 30000) return;
    const h = location.hash.slice(1);
    if (h === 'new' || h.startsWith('edit/') || h === 'profile' || h === 'grab/rules') return;
    if ($$('textarea', app).some(x => x.value.trim())) return;
    try { await loadAll(); route(); } catch (e) { /* keep the current view */ }
  });
  sb.auth.onAuthStateChange((event, session) => {
    if (event === 'SIGNED_OUT' && S.user) setTimeout(boot, 0);
  });
  app.innerHTML = loadingHtml(N('Loading the app.'));
  boot();
})();
