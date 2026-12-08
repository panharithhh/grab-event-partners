/* Event Partner: organizers ask Grab for in-kind event support, Grab staff review a ranked queue.
   Plain JavaScript, no build step. Data and security live in Supabase (see supabase/schema.sql). */
(() => {
  'use strict';

  const cfg = window.EP_CONFIG || {};
  const app = document.getElementById('app');
  const who = document.getElementById('who');
  if (!window.supabase || !cfg.url || !cfg.key) {
    app.innerHTML = '<section class="band"><div class="wrap narrow"><h1>The app could not start</h1><p class="meta">Check your internet connection and reload the page.</p></div></section>';
    return;
  }
  const sb = window.supabase.createClient(cfg.url, cfg.key, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false } });
  const RIDE = new URLSearchParams(location.search).get('ride');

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
  const fdate = s => parse(s).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
  const when = d => {
    if (d === 0) return 'today';
    const a = Math.abs(d), u = a < 21 ? a + (a === 1 ? ' day' : ' days') : Math.round(a / 7) + ' weeks';
    return d > 0 ? 'in ' + u : u + ' ago';
  };
  const isUrl = s => /^https?:\/\/\S+$/i.test(String(s || ''));
  const friendly = e => {
    const m = (e && (e.message || e.error_description)) || String(e);
    return /failed to fetch|networkerror|load failed/i.test(m) ? 'No connection. Check your internet and try again.' : m;
  };
  async function q(promise) { const { data, error } = await promise; if (error) throw error; return data; }
  const loadingHtml = t => '<section class="band"><div class="wrap"><p class="loading">' + esc(t) + '</p></div></section>';

  /* ---------- scoring model ---------- */
  const TYPES = ['Education or university', 'Concert or festival', 'Tech or business', 'Sports', 'Community market', 'Car or motor show', 'Other'];
  const AUD = [['Mostly students or young adults', 5], ['Young workers, 25 to 35', 4], ['Mixed public', 3], ['Mostly tourists', 2], ['Families who drive together', 1], ['Car owners or drivers', 0]];
  const YNG = [['75% or more', 5], ['50 to 75%', 4], ['25 to 50%', 2], ['Less than 25%', 1]];
  const PARK = [['Easy and free', 0], ['Limited', 2], ['Very hard or none', 3]];
  const END = [['Before 6 pm', 0], ['6 to 9 pm', 1], ['After 9 pm', 2]];
  const PRF = [['Ticket sales data', 5], ['Registration list', 4], ['Numbers from a past edition', 3], ['Social media interest only', 1], ['No proof yet', 0]];
  const VIS = [['Booth on the main walking path', 2], ['Stage slot or mention', 1], ['Grab logo on posters and tickets', 1], ['Grab pickup point at the venue', 1]];
  const PRO = [['QR code on tickets', 2], ['QR code in social posts', 1], ['QR code on venue signs', 1], ['Announcement on stage', 1]];
  const QS = [
    ['Who attends', 'Mostly students or people without cars', 'Form: event type and ticket price. Check photos from past events.'],
    ['Transport need', 'Parking is very hard and it ends after 9 pm', 'Form: parking and end time. Check Google Maps or visit.'],
    ['Proof of attendance', 'Ticket sales data, for example from BookMe+', 'The proof link: a sales or registration screenshot.'],
    ['New Grab users', '75% or more of attendees are under 25', 'Form: age mix. Grab ride data shows the real number after.'],
    ['Visibility for Grab', 'Booth on the main path, stage slot, logo and a pickup point', 'The sponsor package and the site map.'],
    ['Organizer promotion', 'QR code on tickets, posts, signs and stage', 'The promise in the form. QR scans check it after.']
  ];
  const SHORT = ['short notice', 'outside the service area', 'rival ride app sponsor', 'too few people'];
  const DEF = { weights: [30, 20, 15, 15, 10, 10], review_line: 70, budget: 2000, keep_pct: 50, take_pct: 15, rides_per_rider: 2, max_off: 1.5, min_people: 500, min_weeks: 4 };
  const FLOW = [
    ['Send your event', 'One short form. Add ticket data if you have it.'],
    ['Instant check', 'Notice, area, rival sponsors and crowd size are checked at once.'],
    ['Your level', 'A strong fit goes to Grab review. Others get the free kit and can buy vouchers.'],
    ['Grab decides', 'Grab reviews every week and may ask for more details.'],
    ['Share your QR', 'Put it on tickets, posts and signs so guests ride with the discount.'],
    ['See results', 'After the event, see rides and new Grab users.']
  ];
  const TABS = ['queue', 'all', 'organizers', 'results', 'rules'];
  const TAB_LABEL = { queue: 'Needs a decision', all: 'All requests', organizers: 'Organizers', results: 'Results', rules: 'Scoring rules' };
  const ST_WORD = { fund: 'Needs a decision', part: 'Needs a decision, part budget', wait: 'Needs a decision, no budget left', kit: 'Free kit and vouchers', fail: 'Free kit, failed a check', approved: 'Approved', declined: 'Declined' };

  const S = { user: null, staff: null, me: null, role: null, rules: null, reqs: [], orgs: [], open: new Set(), loadedAt: 0 };

  const wsum = () => S.rules.weights.reduce((a, b) => a + num(b), 0) || 1;
  const pts = (list, idx) => Math.min(5, (idx || []).reduce((t, i) => t + (list[i] ? list[i][1] : 0), 0));
  function calc(r) {
    const R = S.rules;
    const s = [num(r.audience), Math.min(5, num(r.parking) + num(r.ends)), num(r.proof), num(r.under25), pts(VIS, r.visibility), pts(PRO, r.promotion)];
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
      ['At least ' + R.min_weeks + ' weeks of notice', notice >= num(R.min_weeks) * 7, notice < 0 ? 'The date had passed when it was sent.' : 'Sent ' + notice + ' days before the event.'],
      ["Inside Grab's service area", !!r.in_area, r.in_area ? 'The venue is inside.' : 'The venue is outside.'],
      ['No rival ride app sponsor', !r.rival_sponsor, r.rival_sponsor ? 'A rival ride app sponsors it.' : 'None listed.'],
      ['At least ' + fmt(R.min_people) + ' people after the cut', plan >= num(R.min_people), 'Grab plans for ' + fmt(plan) + ' of ' + fmt(r.people) + ' expected.']
    ];
    const fi = checks.findIndex(c => !c[1]);
    return { s, p, score, plan, riders, rides, rideCost, booth, cost, dt, checks, fi };
  }
  function ranked(list) {
    const R = S.rules, line = num(R.review_line);
    const rows = list.map(r => ({ q: r, c: calc(r) }));
    const pass = rows.filter(x => x.c.fi < 0).sort((a, b) => b.c.score - a.c.score || a.c.dt - b.c.dt);
    const fail = rows.filter(x => x.c.fi >= 0).sort((a, b) => a.c.dt - b.c.dt);
    const budget = num(R.budget);
    const committed = rows.filter(x => x.q.status === 'approved').reduce((t, x) => t + num(x.q.approved_amount), 0);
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
    const suggested = pass.reduce((t, x) => t + x.sugg, 0);
    return { rows, pass, fail, committed, suggested, budget };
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
    $('#dlgOk').textContent = okLabel || 'Confirm';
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
    try { await navigator.clipboard.writeText(t); toast(msg || 'Copied.'); }
    catch (e) { window.prompt('Copy this:', t); }
  }
  const opt = (v, label, cur) => '<option value="' + esc(v) + '"' + (String(v) === String(cur) ? ' selected' : '') + '>' + esc(label) + '</option>';
  const box = (name, i, o, list) => '<label class="ck"><input type="checkbox" name="' + name + '" value="' + i + '"' + ((list || []).map(Number).includes(i) ? ' checked' : '') + '> ' + esc(o[0]) + ' <em>+' + o[1] + '</em></label>';
  const rideUrl = code => location.origin + location.pathname + '?ride=' + encodeURIComponent(code);
  function qrSvg(text) {
    if (typeof window.qrcode !== 'function') return '';
    try { const qr = window.qrcode(0, 'M'); qr.addData(text); qr.make(); return qr.createSvgTag({ cellSize: 4, margin: 2, scalable: true }); }
    catch (e) { return ''; }
  }
  function scoreHtml(c) {
    const wt = wsum();
    const bars = QS.map((x, i) => {
      const m = num(S.rules.weights[i]) / wt * 100;
      return '<div class="br"><span>' + x[0] + '</span><span class="mt8"><span style="width:' + (m ? c.p[i] / m * 100 : 0) + '%"></span></span><span class="v">' + Math.round(c.p[i]) + ' of ' + Math.round(m) + '</span></div>';
    }).join('');
    const ch = c.checks.map(k => '<li class="' + (k[1] ? 'ok' : 'no') + '"><b>' + (k[1] ? 'Pass' : 'Fail') + '</b> ' + esc(k[0]) + '. ' + esc(k[2]) + '</li>').join('');
    return '<div class="dgrid"><div><h4>Score: ' + c.score + ' of 100</h4>' + bars + '</div><div><h4>Checks</h4><ul class="checks">' + ch + '</ul></div></div>';
  }
  const asks = r => [r.ask_rides ? 'ride discounts' : '', num(r.booth_fee) > 0 ? 'booth fee ' + money(r.booth_fee) : '', r.ask_app ? 'promotion in the Grab app' : ''].filter(Boolean).join(', ') || 'nothing specific';

  /* ---------- data ---------- */
  async function loadAll() {
    const [rules, reqs] = await Promise.all([
      q(sb.from('rules').select('*').eq('id', 1).single()),
      q(sb.from('requests').select('*').order('event_date', { ascending: true }))
    ]);
    S.rules = rules;
    S.rules.weights = (rules.weights || []).map(Number);
    S.reqs = reqs || [];
    if (S.role === 'staff') S.orgs = await q(sb.from('organizers').select('*').order('org_name'));
    if (S.role === 'organizer') S.me = await q(sb.from('organizers').select('*').eq('id', S.user.id).single());
    S.loadedAt = Date.now();
  }

  async function boot() {
    if (RIDE) { drawBar(); return renderRide(RIDE); }
    let session = null;
    try { session = (await sb.auth.getSession()).data.session; } catch (e) { session = null; }
    S.user = session ? session.user : null;
    S.staff = null; S.me = null; S.role = null; S.reqs = []; S.orgs = []; S.open.clear();
    if (!S.user) { drawBar(); return route(); }
    app.innerHTML = loadingHtml('Loading your workspace.');
    try {
      S.staff = await q(sb.from('staff').select('*').eq('user_id', S.user.id).maybeSingle());
      if (!S.staff) S.me = await q(sb.from('organizers').select('*').eq('id', S.user.id).maybeSingle());
      const role = S.staff ? 'staff' : S.me ? 'organizer' : 'none';
      S.role = role;
      if (role !== 'none') await loadAll();
      drawBar();
      route();
    } catch (e) {
      S.role = 'error';
      drawBar();
      app.innerHTML = '<section class="band"><div class="wrap narrow"><h1>Something went wrong</h1><p class="meta">' + esc(friendly(e)) + '</p><div class="row-end"><button class="btn main" id="retry" type="button">Try again</button></div></div></section>';
      $('#retry').onclick = boot;
    }
  }

  function drawBar() {
    if (!S.user) { who.innerHTML = ''; return; }
    const name = S.staff ? S.staff.display_name : S.me ? S.me.org_name : S.user.email;
    const role = S.staff ? 'Grab staff' : S.me ? 'Organizer' : '';
    who.innerHTML = '<span class="whoname">' + esc(name) + '</span>' + (role ? '<span class="chip role">' + role + '</span>' : '') + '<button class="btn small ghost" id="out" type="button">Sign out</button>';
    $('#out').onclick = async ev => { ev.currentTarget.disabled = true; await sb.auth.signOut(); history.replaceState(null, '', location.pathname); boot(); };
  }

  function route() {
    if (RIDE) return;
    const h = decodeURIComponent(location.hash.slice(1));
    if (!S.user) return renderAuth(h === 'signup' ? 'signup' : 'signin');
    if (!S.role || S.role === 'error') return;
    if (S.role === 'staff') { const t = h.startsWith('grab/') ? h.slice(5) : 'queue'; return renderStaff(TABS.includes(t) ? t : 'queue'); }
    if (S.role === 'organizer') {
      if (h === 'new') return renderForm(null);
      if (h.startsWith('edit/')) return renderForm(h.slice(5));
      if (h === 'profile') return renderProfile();
      return renderOrganizer();
    }
    app.innerHTML = '<section class="band"><div class="wrap narrow"><h1>No organizer profile</h1><p class="meta">This account has no organizer profile. Sign out and create an organizer account, or ask Grab staff for access.</p></div></section>';
  }

  /* ---------- sign in and sign up ---------- */
  function renderAuth(mode) {
    const up = mode === 'signup';
    const form = up ? `
      <form id="fUp" novalidate>
        <div class="f"><label for="up-org">Organization name</label><input id="up-org" autocomplete="organization" maxlength="120" required></div>
        <div class="f"><label for="up-name">Contact person</label><input id="up-name" autocomplete="name" maxlength="120" required></div>
        <div class="f"><label for="up-email">Email</label><input id="up-email" type="email" autocomplete="email" required></div>
        <div class="two">
          <div class="f"><label for="up-phone">Phone</label><input id="up-phone" type="tel" autocomplete="tel" maxlength="40"></div>
          <div class="f"><label for="up-tg">Telegram</label><input id="up-tg" maxlength="60" placeholder="@yourname"></div>
        </div>
        <div class="f"><label for="up-pw">Password</label><input id="up-pw" type="password" autocomplete="new-password" minlength="8" maxlength="72" required><span class="hint">At least 8 characters.</span></div>
        <p class="err" id="err" role="alert"></p>
        <button class="btn main big" type="submit">Create account</button>
      </form>` : `
      <form id="fIn" novalidate>
        <div class="f"><label for="in-email">Email</label><input id="in-email" type="email" autocomplete="email" required></div>
        <div class="f"><label for="in-pw">Password</label><input id="in-pw" type="password" autocomplete="current-password" required></div>
        <p class="err" id="err" role="alert"></p>
        <button class="btn main big" type="submit">Sign in</button>
        <p class="small" style="margin-top:12px">Grab staff accounts are set up by an admin.</p>
      </form>`;
    app.innerHTML = `
<section class="band hero"><div class="wrap hero-grid">
  <div>
    <h1>Ask Grab to support your event</h1>
    <p class="lede">Send your event once and get an answer right away. The events that fit best go to Grab's weekly review for ride discounts and booth support.</p>
    <ol class="mini-steps">
      <li><span><b>Send your event</b> in about five minutes.</span></li>
      <li><span><b>See your result at once:</b> the free kit, ride vouchers, or Grab review.</span></li>
      <li><span><b>Share your QR code</b> so your guests ride with a discount.</span></li>
    </ol>
    <p class="note">Student prototype for the Grab Cambodia event partnership challenge. Not an official Grab product. Grab supports events in kind, never with cash.</p>
  </div>
  <div class="card auth">
    <nav class="seg" aria-label="Account">
      <a href="#signin" class="${up ? '' : 'on'}"${up ? '' : ' aria-current="page"'}>Sign in</a>
      <a href="#signup" class="${up ? 'on' : ''}"${up ? ' aria-current="page"' : ''}>Create organizer account</a>
    </nav>
    ${form}
  </div>
</div></section>`;
    const err = $('#err');
    if (!up) {
      $('#fIn').addEventListener('submit', async ev => {
        ev.preventDefault();
        const btn = $('button[type=submit]', ev.currentTarget);
        const email = $('#in-email').value.trim(), password = $('#in-pw').value;
        if (!email || !password) { err.textContent = 'Enter your email and password.'; return; }
        err.textContent = '';
        busy(btn, true, 'Signing in');
        const { error } = await sb.auth.signInWithPassword({ email, password });
        if (error) { busy(btn, false); err.textContent = /invalid/i.test(error.message) ? 'The email or password is not right.' : friendly(error); return; }
        boot();
      });
      return;
    }
    $('#fUp').addEventListener('submit', async ev => {
      ev.preventDefault();
      const btn = $('button[type=submit]', ev.currentTarget);
      const body = {
        org_name: $('#up-org').value.trim(), contact_name: $('#up-name').value.trim(), email: $('#up-email').value.trim(),
        phone: $('#up-phone').value.trim(), telegram: $('#up-tg').value.trim(), password: $('#up-pw').value
      };
      const bad = body.org_name.length < 2 ? ['up-org', 'Enter the name of your organization.']
        : body.contact_name.length < 2 ? ['up-name', 'Enter the name of the contact person.']
        : !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(body.email) ? ['up-email', 'Enter a valid email address.']
        : body.password.length < 8 ? ['up-pw', 'Use a password of at least 8 characters.'] : null;
      if (bad) { err.textContent = bad[1]; $('#' + bad[0]).focus(); return; }
      err.textContent = '';
      busy(btn, true, 'Creating your account');
      const { data, error } = await sb.functions.invoke('register', { body });
      if (error || (data && data.error)) {
        let msg = (data && data.error) || 'The account could not be created. Try again.';
        try { const j = await error.context.json(); if (j && j.error) msg = j.error; } catch (e) { /* keep the default message */ }
        busy(btn, false); err.textContent = msg; return;
      }
      const r = await sb.auth.signInWithPassword({ email: body.email, password: body.password });
      if (r.error) { busy(btn, false); err.textContent = 'Your account is ready. Sign in to continue.'; return; }
      toast('Welcome. Your organizer account is ready.');
      history.replaceState(null, '', location.pathname);
      boot();
    });
  }

  /* ---------- organizer ---------- */
  function stage(r, c) {
    const line = num(S.rules.review_line);
    if (r.status === 'declined') return { label: 'Declined', tone: 'bad', step: 3 };
    if (r.status === 'approved') {
      if (c.dt < 0) return r.result_rides != null ? { label: 'Finished, results in', tone: 'ok', step: 4 } : { label: 'Finished', tone: 'ok', step: 3 };
      return { label: 'Approved', tone: 'ok', step: 3 };
    }
    if (c.fi >= 0) return { label: 'Free kit', tone: 'muted', step: 3, skip: true };
    if (c.score < line) return { label: 'Free kit and vouchers', tone: 'muted', step: 3, skip: true };
    if (r.status === 'info') return { label: 'Grab needs details', tone: 'warn', step: 2 };
    return { label: 'In Grab review', tone: 'warn', step: 2 };
  }
  function timeline(sg) {
    const names = ['Sent', 'Checked', sg.skip ? 'No review needed' : 'Grab decision', 'Results'];
    return '<ol class="tl" aria-label="Progress">' + names.map((n, i) => '<li class="' + (i < sg.step ? 'done' : i === sg.step ? 'now' : '') + '">' + n + '</li>').join('') + '</ol>';
  }
  function levelHtml(r, c) {
    const line = num(S.rules.review_line);
    if (r.status === 'approved') {
      const R = S.rules, items = [];
      if (r.ask_rides) items.push('Ride discounts: up to $' + num(R.max_off).toFixed(2) + ' off each ride, ' + num(R.rides_per_rider) + ' rides per guest, to and from the venue on the event day.');
      if (num(r.booth_fee) > 0) items.push('Booth: Grab pays the booth fee, up to ' + money(r.booth_fee) + '.');
      if (r.ask_app) items.push('Promotion of your event in the Grab app.');
      return '<div class="level"><p><b>Approved: up to ' + money(r.approved_amount) + ' in support.</b></p>' + (items.length ? '<ul class="pkg">' + items.map(i => '<li>' + esc(i) + '</li>').join('') + '</ul>' : '') + '</div>';
    }
    if (r.status === 'declined') return '<p class="level">Grab can\'t fund this event this time. Your free kit below still works.</p>';
    if (c.fi >= 0) return '<p class="level">This request did not pass one check: <b>' + SHORT[c.fi] + '</b>. You still get the free kit: a ride link, a QR code and a poster. You can also buy ride vouchers for your guests.</p>';
    if (c.score < line) return '<p class="level">Fit score <b>' + c.score + '</b>, under Grab\'s review line of ' + line + '. You get the free kit, and you can buy ride vouchers for your guests.</p>';
    if (r.status === 'info') return '<p class="level">Grab needs more details. Edit your request to send it back for review.</p>';
    return '<p class="level">Fit score <b>' + c.score + '</b>. Grab reviews requests every week.</p>';
  }
  function tipsHtml(c) {
    const wt = wsum(), out = [];
    const gain = i => Math.round((5 - c.s[i]) / 5 * num(S.rules.weights[i]) / wt * 100);
    if (gain(2) > 0) out.push('Add ticket sales data or a registration list: up to +' + gain(2) + ' points.');
    if (gain(4) > 0) out.push('Give Grab more visibility, such as a booth on the main walking path or a stage mention: up to +' + gain(4) + ' points.');
    if (gain(5) > 0) out.push('Share the Grab QR code on tickets, posts and signs: up to +' + gain(5) + ' points.');
    return out.length ? '<h4 style="margin:14px 0 0">How to raise your score</h4><ul class="tips">' + out.map(t => '<li>' + t + '</li>').join('') + '</ul>' : '';
  }
  function kitHtml(r) {
    const url = rideUrl(r.code), svg = qrSvg(url);
    const disc = r.status === 'approved' && r.ask_rides;
    return '<div class="kit"><div class="qr">' + (svg || '<span class="small">QR code unavailable</span>') + '</div><div><b>Your ride link and QR code</b>' +
      '<p class="small">Put it on tickets, posts and signs. Guests open it to ride with Grab' + (disc ? ' with your discount' : '') + '.</p><code>' + esc(url) + '</code>' +
      '<div class="btns"><button class="btn small" type="button" data-copy="' + esc(url) + '">Copy link</button><button class="btn small" type="button" data-poster="' + esc(r.id) + '">Print poster</button><a class="btn small" href="' + esc(url) + '" target="_blank" rel="noopener">Open</a></div></div></div>';
  }
  function resultsHtml(r) {
    if (r.result_rides == null) return '';
    return '<div class="res"><div><b>' + fmt(r.result_rides) + '</b><span>rides</span></div><div><b>' + fmt(r.result_new_users) + '</b><span>new Grab users</span></div><div><b>' + money(r.result_spent) + '</b><span>Grab spent</span></div></div>';
  }
  function orgCard(x) {
    const r = x.q, c = x.c, sg = stage(r, c), open = ['submitted', 'info'].includes(r.status);
    return '<article class="card req">' +
      '<div class="req-top"><div><h3>' + esc(r.name) + '</h3><p class="meta">' + esc(fdate(r.event_date)) + ' (' + when(c.dt) + '). ' + esc(r.venue || 'Venue not given') + '. Code ' + esc(r.code) + '</p></div><span class="chip ' + sg.tone + '">' + esc(sg.label) + '</span></div>' +
      timeline(sg) +
      (r.decision_note ? '<p class="msg"><b>Message from Grab:</b> ' + esc(r.decision_note) + '</p>' : '') +
      levelHtml(r, c) + resultsHtml(r) +
      (c.dt >= 0 ? kitHtml(r) : '') +
      '<details class="more"><summary>Score, checks and tips</summary>' + scoreHtml(c) + (open ? tipsHtml(c) : '') + '</details>' +
      (open ? '<div class="row-end"><a class="btn" href="#edit/' + esc(r.id) + '">Edit</a><button class="btn danger" type="button" data-withdraw="' + esc(r.id) + '">Withdraw</button></div>' : '') +
      '</article>';
  }
  function renderOrganizer() {
    const me = S.me;
    const rows = S.reqs.map(r => ({ q: r, c: calc(r) }));
    const upcoming = rows.filter(x => x.c.dt >= 0).sort((a, b) => a.c.dt - b.c.dt);
    const past = rows.filter(x => x.c.dt < 0).sort((a, b) => b.c.dt - a.c.dt);
    app.innerHTML = `
<section class="band head"><div class="wrap head-grid">
  <div><h1>${esc(me.org_name)}</h1>
    <p class="sub">${me.verified ? '<span class="chip ok">Verified by Grab</span>' : '<span class="chip warn">Not verified yet</span> Grab checks your details at your first review.'}</p></div>
  <div class="head-actions"><a class="btn main" href="#new">New request</a><a class="btn" href="#profile">Edit profile</a></div>
</div></section>
<section class="band"><div class="wrap">
  <h2>How it works</h2>
  <ol class="flow">${FLOW.map(f => '<li><b>' + f[0] + '</b><span>' + f[1] + '</span></li>').join('')}</ol>
</div></section>
<section class="band" style="padding-top:0"><div class="wrap">
  <div class="sec-head"><h2>Your requests</h2><button class="btn small" id="refresh" type="button">Refresh</button></div>
  ${upcoming.length ? '<div class="cards">' + upcoming.map(orgCard).join('') + '</div>' : '<div class="empty">No upcoming requests yet. <a href="#new">Send your first event</a>.</div>'}
  ${past.length ? '<h2 class="mt">Past events</h2><div class="cards" style="margin-top:16px">' + past.map(orgCard).join('') + '</div>' : ''}
</div></section>`;
  }

  function renderProfile() {
    const me = S.me;
    app.innerHTML = `
<section class="band head"><div class="wrap head-grid"><div><h1>Your profile</h1><p class="sub">Grab uses these details to contact you about your requests.</p></div><div class="head-actions"><a class="btn" href="#">Back to requests</a></div></div></section>
<section class="band"><div class="wrap narrow"><form id="fProf" class="card" novalidate>
  <div class="f"><label for="p-org">Organization name</label><input id="p-org" maxlength="120" value="${esc(me.org_name)}"></div>
  <div class="f"><label for="p-name">Contact person</label><input id="p-name" maxlength="120" value="${esc(me.contact_name)}"></div>
  <div class="two">
    <div class="f"><label for="p-phone">Phone</label><input id="p-phone" type="tel" maxlength="40" value="${esc(me.phone)}"></div>
    <div class="f"><label for="p-tg">Telegram</label><input id="p-tg" maxlength="60" value="${esc(me.telegram)}"></div>
  </div>
  <p class="meta">Email: ${esc(me.email || S.user.email)}. Status: ${me.verified ? 'verified by Grab' : 'not verified yet'}.</p>
  <p class="err" id="err" role="alert"></p>
  <div class="row-end"><a class="btn" href="#">Cancel</a><button class="btn main" type="submit">Save profile</button></div>
</form></div></section>`;
    $('#fProf').addEventListener('submit', async ev => {
      ev.preventDefault();
      const btn = $('button[type=submit]', ev.currentTarget), err = $('#err');
      const patch = { org_name: $('#p-org').value.trim(), contact_name: $('#p-name').value.trim(), phone: $('#p-phone').value.trim(), telegram: $('#p-tg').value.trim() };
      if (patch.org_name.length < 2 || patch.contact_name.length < 2) { err.textContent = 'Enter the organization name and the contact person.'; return; }
      busy(btn, true, 'Saving');
      try {
        S.me = await q(sb.from('organizers').update(patch).eq('id', S.me.id).select().single());
        drawBar();
        toast('Profile saved.');
        location.hash = '';
      } catch (e) { busy(btn, false); err.textContent = friendly(e); }
    });
  }

  function liveHtml(v, c) {
    const line = num(S.rules.review_line);
    const lvl = !v.event_date ? 'Pick the event date to see your result.'
      : c.fi >= 0 ? 'Free kit: ' + SHORT[c.fi] + '.'
      : c.score < line ? 'Free kit and ride vouchers. The review line is ' + line + '.'
      : "Goes to Grab's weekly review.";
    return '<h2>Your result</h2><b class="num">' + (v.event_date && c.fi >= 0 ? 'Kit' : c.score) + '</b><p class="lvl">' + esc(lvl) + '</p>' +
      '<ul class="checks" style="margin-top:10px">' + c.checks.map(k => '<li class="' + (k[1] ? 'ok' : 'no') + '"><b>' + (k[1] ? 'Pass' : 'Fail') + '</b> ' + esc(k[0]) + '</li>').join('') + '</ul>' +
      '<p class="cost">If Grab approves: about ' + money(c.rideCost) + ' in ride discounts' + (c.booth ? ' plus ' + money(c.booth) + ' for the booth' : '') + '.</p>';
  }
  function renderForm(id) {
    const ex = id ? S.reqs.find(r => r.id === id) : null;
    if (id && (!ex || !['submitted', 'info'].includes(ex.status))) { toast('This request can no longer be edited.', true); location.hash = ''; return; }
    const d = ex || { name: '', event_type: 0, event_date: inDays(42), venue: '', in_area: true, rival_sponsor: false, people: 1000, audience: 5, under25: 4, parking: 2, ends: 1, proof: 4, visibility: [0], promotion: [0, 1], ask_rides: true, booth_fee: 0, ask_app: false, proof_link: '', notes: '' };
    const sub = ex && ex.status === 'info' && ex.decision_note ? 'Grab asked: ' + esc(ex.decision_note) : 'About five minutes. Grab supports events with ride discounts, the booth fee or app promotion, never cash.';
    app.innerHTML = `
<section class="band head"><div class="wrap head-grid"><div><h1>${ex ? 'Edit your request' : 'Ask Grab to support your event'}</h1><p class="sub">${sub}</p></div><div class="head-actions"><a class="btn" href="#">Cancel</a></div></div></section>
<section class="band"><div class="wrap formgrid">
  <form id="fReq" novalidate>
    <div class="formsec" style="border-top:0;padding-top:0"><h2>About the event</h2>
      <div class="f"><label for="r-name">Event name</label><input id="r-name" maxlength="140" value="${esc(d.name)}"></div>
      <div class="two">
        <div class="f"><label for="r-type">Event type</label><select id="r-type">${TYPES.map((t, i) => opt(i, t, d.event_type)).join('')}</select></div>
        <div class="f"><label for="r-date">Event date</label><input id="r-date" type="date" value="${esc(d.event_date)}"></div>
      </div>
      <div class="f"><label for="r-venue">Venue</label><input id="r-venue" maxlength="160" placeholder="For example, Riverside Park stage, Phnom Penh" value="${esc(d.venue)}"></div>
      <div class="two">
        <div class="f"><label for="r-people">People expected</label><input id="r-people" type="number" min="1" step="50" inputmode="numeric" value="${esc(d.people)}"></div>
        <div class="f"><label for="r-area">Inside Grab's area?</label><select id="r-area">${opt(1, 'Yes', d.in_area ? 1 : 0)}${opt(0, 'No', d.in_area ? 1 : 0)}</select></div>
      </div>
      <div class="f"><label for="r-rival">Does another ride app sponsor this event?</label><select id="r-rival">${opt(0, 'No', d.rival_sponsor ? 1 : 0)}${opt(1, 'Yes', d.rival_sponsor ? 1 : 0)}</select></div>
    </div>
    <div class="formsec"><h2>Who comes and how they travel</h2>
      <div class="f"><label for="r-aud">Who attends</label><select id="r-aud">${AUD.map(o => opt(o[1], o[0], d.audience)).join('')}</select></div>
      <div class="f"><label for="r-u25">Attendees under 25</label><select id="r-u25">${YNG.map(o => opt(o[1], o[0], d.under25)).join('')}</select></div>
      <div class="two">
        <div class="f"><label for="r-park">Parking</label><select id="r-park">${PARK.map(o => opt(o[1], o[0], d.parking)).join('')}</select></div>
        <div class="f"><label for="r-ends">Event ends</label><select id="r-ends">${END.map(o => opt(o[1], o[0], d.ends)).join('')}</select></div>
      </div>
    </div>
    <div class="formsec"><h2>Proof of attendance</h2>
      <div class="f"><label for="r-proof">What can you show?</label><select id="r-proof">${PRF.map(o => opt(o[1], o[0], d.proof)).join('')}</select></div>
      <div class="f"><label for="r-plink">Link to the proof</label><input id="r-plink" type="url" maxlength="300" placeholder="https://" value="${esc(d.proof_link)}"><span class="hint">A shared folder or screenshot link, for example ticket sales from BookMe+.</span></div>
    </div>
    <div class="formsec"><h2>What Grab gets</h2>
      <fieldset id="r-vis"><legend class="sr">Visibility for Grab</legend>${VIS.map((o, i) => box('vis', i, o, d.visibility)).join('')}</fieldset>
    </div>
    <div class="formsec"><h2>How you will share the Grab QR code</h2>
      <fieldset id="r-pro"><legend class="sr">How you will share the QR code</legend>${PRO.map((o, i) => box('pro', i, o, d.promotion)).join('')}</fieldset>
    </div>
    <div class="formsec"><h2>What you ask from Grab</h2>
      <p class="meta" style="margin:0 0 10px">Grab supports events in kind. It does not give cash.</p>
      <label class="ck"><input type="checkbox" id="r-rides"${d.ask_rides ? ' checked' : ''}> Ride discounts for your guests</label>
      <label class="ck"><input type="checkbox" id="r-app"${d.ask_app ? ' checked' : ''}> Promotion of your event in the Grab app</label>
      <div class="f" style="margin-top:8px"><label for="r-booth">Booth fee for Grab to pay ($)</label><input id="r-booth" type="number" min="0" step="10" value="${esc(num(d.booth_fee))}"><span class="hint">Leave 0 if you don't need it. Grab pays for the space directly.</span></div>
    </div>
    <div class="formsec"><h2>Anything else</h2>
      <div class="f"><label for="r-notes">Notes for Grab</label><textarea id="r-notes" maxlength="1000">${esc(d.notes)}</textarea></div>
    </div>
    <p class="err" id="err" role="alert"></p>
    <div class="row-end"><a class="btn" href="#">Cancel</a><button class="btn main" type="submit">${ex ? 'Save and send' : 'Send request'}</button></div>
  </form>
  <aside class="live" id="live" aria-live="polite"></aside>
</div></section>`;
    const val = k => $('#' + k).value;
    const read = () => ({
      created_at: ex ? ex.created_at : null,
      name: val('r-name').trim(), event_type: +val('r-type'), event_date: val('r-date'), venue: val('r-venue').trim(),
      people: Math.max(0, Math.round(+val('r-people') || 0)), in_area: val('r-area') === '1', rival_sponsor: val('r-rival') === '1',
      audience: +val('r-aud'), under25: +val('r-u25'), parking: +val('r-park'), ends: +val('r-ends'), proof: +val('r-proof'),
      proof_link: val('r-plink').trim(), visibility: $$('#r-vis input:checked').map(i => +i.value), promotion: $$('#r-pro input:checked').map(i => +i.value),
      ask_rides: $('#r-rides').checked, ask_app: $('#r-app').checked, booth_fee: Math.max(0, Math.round(+val('r-booth') || 0)), notes: val('r-notes').trim()
    });
    const f = $('#fReq');
    const draw = () => { const v = read(); $('#live').innerHTML = liveHtml(v, calc(v)); };
    f.addEventListener('input', draw);
    f.addEventListener('change', draw);
    draw();
    f.addEventListener('submit', async ev => {
      ev.preventDefault();
      const btn = $('button[type=submit]', f), err = $('#err'), v = read();
      const bad = v.name.length < 2 ? ['r-name', 'Add the event name.']
        : !v.event_date ? ['r-date', 'Add the event date.']
        : v.venue.length < 2 ? ['r-venue', 'Add the venue.']
        : v.people < 1 ? ['r-people', 'Add how many people you expect.']
        : v.proof_link && !isUrl(v.proof_link) ? ['r-plink', 'The proof link must start with http:// or https://.'] : null;
      if (bad) { err.textContent = bad[1]; $('#' + bad[0]).focus(); return; }
      err.textContent = '';
      const row = Object.assign({}, v);
      delete row.created_at;
      busy(btn, true, ex ? 'Saving' : 'Sending');
      try {
        if (ex) await q(sb.from('requests').update(row).eq('id', ex.id).select().single());
        else await q(sb.from('requests').insert(row).select().single());
        await loadAll();
        toast(ex ? 'Saved. Your request is back in the queue.' : 'Sent. Your result is below.');
        location.hash = '';
      } catch (e) { busy(btn, false); err.textContent = friendly(e); }
    });
  }

  function printPoster(r) {
    const url = rideUrl(r.code);
    $('#print').innerHTML = '<h1>' + esc(r.name) + '</h1><p class="big">' + esc(fdate(r.event_date)) + '</p><p>' + esc(r.venue) + '</p><div class="pq">' + qrSvg(url) + '</div>' +
      '<p class="big">' + (r.status === 'approved' && r.ask_rides ? 'Scan for your Grab ride discount' : 'Scan to ride with Grab') + '</p><p>' + esc(url) + '</p><p>Code ' + esc(r.code) + '</p>';
    window.print();
  }

  /* ---------- Grab staff ---------- */
  function renderStaff(tab) {
    const up = S.reqs.filter(r => daysTo(r.event_date) >= 0);
    const rk = ranked(up);
    const need = rk.pass.filter(x => ['fund', 'part', 'wait'].includes(x.st));
    const auto = rk.pass.filter(x => x.st === 'kit').length + rk.fail.filter(x => x.st === 'fail').length;
    const decided = rk.rows.filter(x => x.q.status === 'approved' || x.q.status === 'declined').length;
    const B = rk.budget || 1;
    const segs = rk.pass.concat(rk.fail).filter(x => (x.st === 'approved' && num(x.q.approved_amount) > 0) || x.sugg > 0);
    const leftover = Math.max(0, rk.budget - rk.committed - rk.suggested);
    app.innerHTML = `
<section class="band top"><div class="wrap top-grid">
  <div><h1>Partnership review</h1>
    <p class="find">${need.length} of ${up.length} upcoming request${up.length === 1 ? '' : 's'} need${need.length === 1 ? 's' : ''} a decision. The rules handled ${auto}${decided ? ', and ' + decided + ' ' + (decided === 1 ? 'is' : 'are') + ' already decided' : ''}.</p></div>
  <div class="kpis">
    <div class="kpi"><b class="num">${up.length}</b><span>upcoming requests</span></div>
    <div class="kpi"><b class="num">${auto}</b><span>handled by the rules</span></div>
    <div class="kpi"><b class="num">${need.length}</b><span>need a decision</span></div>
    <div class="kpi"><b class="num">${money(rk.committed)}</b><span>approved of the ${money(rk.budget)} budget</span></div>
    <div class="meter"><div class="mbar" role="img" aria-label="${esc(money(rk.committed) + ' approved and ' + money(rk.suggested) + ' suggested, of ' + money(rk.budget))}">${segs.map(x => '<span class="seg2' + (x.st === 'approved' ? '' : ' sug') + '" style="width:' + Math.min(100, (x.st === 'approved' ? num(x.q.approved_amount) : x.sugg) / B * 100) + '%" title="' + esc(x.q.name) + '"></span>').join('')}</div>
      <ul class="legend"><li><i></i>Approved ${money(rk.committed)}</li><li><i class="sug"></i>Suggested for open requests ${money(rk.suggested)}</li><li>Left ${money(leftover)}</li></ul></div>
  </div>
</div></section>
<nav class="tabs" aria-label="Sections"><div class="wrap">${TABS.map(t => '<a href="#grab/' + t + '" class="' + (t === tab ? 'on' : '') + '"' + (t === tab ? ' aria-current="page"' : '') + '>' + TAB_LABEL[t] + (t === 'queue' && need.length ? ' <span class="count">' + need.length + '</span>' : '') + '</a>').join('')}</div></nav>
<section class="band"><div class="wrap" id="tab"></div></section>`;
    const el = $('#tab');
    if (tab === 'queue') tabQueue(el, rk, need);
    else if (tab === 'all') tabAll(el, rk);
    else if (tab === 'organizers') tabOrgs(el);
    else if (tab === 'results') tabResults(el);
    else tabRules(el);
  }
  const orgOf = id => S.orgs.find(o => o.id === id) || {};
  function defaultNote(kind, amount, r) {
    if (kind === 'approve') return 'Approved: up to ' + money(amount) + ' in support' + (r && num(r.booth_fee) > 0 ? ', including the booth fee' : '') + '. Please put the Grab QR code on your tickets, posts and signs.';
    return "Thank you for your request. Grab can't fund this event this time. Your free kit still works.";
  }
  function qCard(x) {
    const r = x.q, c = x.c, org = orgOf(r.organizer_id);
    const suggest = x.st === 'fund' ? 'Suggested: ' + money(x.sugg) + ', the full estimate.' : x.st === 'part' ? 'Suggested: ' + money(x.sugg) + ', all the budget that is left.' : 'The budget is used up. Approve a smaller amount or wait.';
    return `<article class="card qcard">
  <div class="qscore"><b class="num">${c.score}</b><span>score</span></div>
  <div class="qbody">
    <h3>${esc(r.name)}</h3>
    <p class="meta">${esc(org.org_name || 'Unknown organizer')} ${org.verified ? '<span class="chip ok">Verified</span>' : '<span class="chip warn">Not verified</span>'}</p>
    <p>${esc(fdate(r.event_date))} (${when(c.dt)}), ${esc(r.venue)}. ${fmt(r.people)} expected, Grab plans for ${fmt(c.plan)}.</p>
    <p>Asks for: ${esc(asks(r))}.</p>
    <p>Cost estimate: ${money(c.rideCost)} in rides${c.booth ? ' + ' + money(c.booth) + ' booth' : ''} = <b>${money(c.cost)}</b>. ${suggest}</p>
    ${r.status === 'info' ? '<p class="msg"><b>Waiting for the organizer:</b> ' + esc(r.decision_note) + '</p>' : ''}
    ${r.proof_link ? '<p>Proof: ' + (isUrl(r.proof_link) ? '<a href="' + esc(r.proof_link) + '" target="_blank" rel="noopener noreferrer">' + esc(r.proof_link) + '</a>' : esc(r.proof_link)) + '</p>' : '<p class="meta">No proof link.</p>'}
    ${r.notes ? '<p>Notes: ' + esc(r.notes) + '</p>' : ''}
    <p class="meta">Contact: ${esc(org.contact_name || '')}, ${esc(org.phone || 'no phone')}, ${esc(org.telegram || 'no Telegram')}, ${esc(org.email || '')}</p>
    <details class="more"><summary>Score breakdown and checks</summary>${scoreHtml(c)}</details>
  </div>
  <form class="qact" data-id="${esc(r.id)}" data-org="${esc(r.organizer_id)}" data-verified="${org.verified ? 1 : 0}" novalidate>
    <label>Amount to approve ($)<input type="number" min="0" step="10" name="amount" value="${Math.round(x.sugg || 0)}"></label>
    <label>Message to the organizer<textarea name="note" maxlength="1000" placeholder="Optional when you approve or decline. Needed when you ask for details."></textarea></label>
    <div class="btns">
      <button class="btn main" type="submit" value="approve">${org.verified ? 'Approve' : 'Verify and approve'}</button>
      <button class="btn" type="submit" value="info">Ask for details</button>
      <button class="btn danger" type="submit" value="decline">Decline</button>
    </div>
    <p class="err" role="alert"></p>
  </form>
</article>`;
  }
  function tabQueue(el, rk, need) {
    const recent = rk.rows.filter(x => x.q.status === 'approved' || x.q.status === 'declined').sort((a, b) => String(b.q.reviewed_at || '').localeCompare(String(a.q.reviewed_at || '')));
    el.innerHTML = `
<div class="sec-head"><div><h2>Needs a decision</h2><p class="meta">Only requests that passed every check and scored ${num(S.rules.review_line)} or more. Highest score first. The suggested amount follows the budget.</p></div><button class="btn small" id="refresh" type="button">Refresh</button></div>
${need.length ? '<div class="cards">' + need.map(qCard).join('') + '</div>' : '<div class="empty">Nothing needs a decision right now. New requests that pass the rules will appear here.</div>'}
${recent.length ? '<h2 class="mt">Decided</h2><div class="scroll" style="margin-top:12px"><table class="stack"><thead><tr><th>Event</th><th>Organizer</th><th>Date</th><th>Decision</th><th class="n">Amount</th></tr></thead><tbody>' +
  recent.map(x => '<tr><td data-l="Event"><b>' + esc(x.q.name) + '</b></td><td data-l="Organizer">' + esc(orgOf(x.q.organizer_id).org_name || '') + '</td><td data-l="Date">' + esc(fdate(x.q.event_date)) + '</td><td data-l="Decision"><span class="chip ' + (x.q.status === 'approved' ? 'ok">Approved' : 'bad">Declined') + '</span></td><td class="n" data-l="Amount">' + (x.q.status === 'approved' ? money(x.q.approved_amount) : '') + '</td></tr>').join('') +
  '</tbody></table></div>' : ''}`;
    $$('.qact', el).forEach(f => f.addEventListener('submit', async ev => {
      ev.preventDefault();
      const act = ev.submitter ? ev.submitter.value : 'approve';
      const id = f.dataset.id, err = $('.err', f), amount = Math.max(0, Math.round(+f.elements.amount.value || 0)), note = f.elements.note.value.trim();
      const row = S.reqs.find(r => r.id === id);
      if (act === 'info' && !note) { err.textContent = 'Write which details you need.'; f.elements.note.focus(); return; }
      if (act === 'approve' && !(amount > 0)) { err.textContent = 'Enter the amount to approve.'; f.elements.amount.focus(); return; }
      if (act === 'decline' && !(await ask('Decline this request?', 'The organizer keeps the free kit and sees your message.', 'Decline'))) return;
      const btns = $$('button', f);
      btns.forEach(b => { b.disabled = true; });
      try {
        if (act === 'approve' && f.dataset.verified !== '1') await q(sb.from('organizers').update({ verified: true }).eq('id', f.dataset.org).select().single());
        const patch = act === 'approve' ? { status: 'approved', approved_amount: amount, decision_note: note || defaultNote('approve', amount, row) }
          : act === 'decline' ? { status: 'declined', approved_amount: null, decision_note: note || defaultNote('decline') }
          : { status: 'info', decision_note: note };
        await q(sb.from('requests').update(patch).eq('id', id).select().single());
        await loadAll();
        toast(act === 'approve' ? 'Approved. The organizer can see it now.' : act === 'decline' ? 'Declined. The organizer keeps the free kit.' : 'Your question was sent to the organizer.');
        renderStaff('queue');
      } catch (e) { btns.forEach(b => { b.disabled = false; }); err.textContent = friendly(e); }
    }));
  }
  function rankRow(x, n) {
    const r = x.q, c = x.c, id = esc(r.id), o = S.open.has(r.id), f = x.st === 'fail', line = num(S.rules.review_line);
    const pill = {
      approved: ['ok', 'Approved, ' + money(r.approved_amount)], declined: ['bad', 'Declined'],
      fund: ['warn', 'Needs a decision, suggest ' + money(x.sugg)], part: ['warn', 'Needs a decision, suggest ' + money(x.sugg) + ' of ' + money(c.cost)],
      wait: ['warn', 'Needs a decision, budget used up'], kit: ['muted', 'Free kit and vouchers'], fail: ['bad', 'Free kit, ' + (c.fi >= 0 ? SHORT[c.fi] : 'failed a check')]
    }[x.st];
    return '<li class="row" data-id="' + id + '"><button class="rbtn" type="button" aria-expanded="' + o + '" aria-controls="d-' + id + '">' +
      '<span class="rk">' + (f ? '' : n) + '</span><span class="mid"><span class="nm">' + esc(r.name) + '</span><span class="meta">' + esc(orgOf(r.organizer_id).org_name || '') + ', ' + esc(fdate(r.event_date)) + ' (' + when(c.dt) + '), ' + fmt(r.people) + ' expected</span>' +
      '<span class="chip ' + pill[0] + '">' + esc(pill[1]) + '</span>' +
      (f ? '' : '<span class="track" aria-hidden="true"><span class="fill' + (c.score < line ? ' low' : '') + '" style="width:' + c.score + '%"></span><span class="thr" style="left:' + line + '%"></span></span>') +
      '</span><span class="sc">' + (f ? '<span class="small">No score</span>' : c.score) + '</span></button>' +
      '<div class="det" id="d-' + id + '"' + (o ? '' : ' hidden') + '>' + scoreHtml(c) + '<p class="meta" style="margin-top:10px">Cost estimate ' + money(c.cost) + '. Asks for ' + esc(asks(r)) + '.' + (r.decision_note ? ' Message: ' + esc(r.decision_note) : '') + '</p></div></li>';
  }
  function tabAll(el, rk) {
    const line = num(S.rules.review_line);
    let h = '', n = 0, drawn = false;
    for (const x of rk.pass) {
      if (!drawn && x.c.score < line) { h += '<li class="div" aria-hidden="true">Review line: score ' + line + '</li>'; drawn = true; }
      n += 1;
      h += rankRow(x, n);
    }
    if (rk.pass.length && !drawn) h += '<li class="div" aria-hidden="true">Review line: score ' + line + '</li>';
    if (rk.fail.length) h += '<li class="div fail" aria-hidden="true">Failed a must-pass check, so the free kit goes out</li>' + rk.fail.map(x => rankRow(x, 0)).join('');
    el.innerHTML = '<div class="sec-head"><div><h2>All upcoming requests</h2><p class="meta">Ranked by score. Tap a request for its details.</p></div><div class="row-end" style="margin:0"><button class="btn small" id="csvCopy" type="button">Copy CSV</button><button class="btn small" id="csvDown" type="button">Download CSV</button></div></div>' +
      (rk.rows.length ? '<ul class="q">' + h + '</ul>' : '<div class="empty">No upcoming requests.</div>');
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
    el.innerHTML = '<div class="sec-head"><div><h2>Organizers</h2><p class="meta">Verify an organizer after you check their details. Grab-funded support needs a verified organizer.</p></div></div>' +
      '<div class="scroll"><table class="stack"><thead><tr><th>Organization</th><th>Contact</th><th>Email</th><th>Phone</th><th>Telegram</th><th class="n">Requests</th><th>Status</th><th></th></tr></thead><tbody>' +
      S.orgs.map(o => '<tr><td data-l="Organization"><b>' + esc(o.org_name) + '</b></td><td data-l="Contact">' + esc(o.contact_name) + '</td><td data-l="Email">' + esc(o.email) + '</td><td data-l="Phone">' + esc(o.phone) + '</td><td data-l="Telegram">' + esc(o.telegram) + '</td><td class="n" data-l="Requests">' + count(o.id) + '</td><td data-l="Status">' + (o.verified ? '<span class="chip ok">Verified</span>' : '<span class="chip warn">Not verified</span>') + '</td><td data-l="Action"><button class="btn small' + (o.verified ? '' : ' main') + '" type="button" data-verify="' + esc(o.id) + '" data-to="' + (o.verified ? 0 : 1) + '">' + (o.verified ? 'Remove verification' : 'Verify') + '</button></td></tr>').join('') +
      '</tbody></table></div>';
  }
  function tabResults(el) {
    const line = num(S.rules.review_line);
    const past = S.reqs.filter(r => daysTo(r.event_date) < 0 && r.status === 'approved').map(r => ({ q: r, c: calc(r) })).sort((a, b) => b.c.dt - a.c.dt);
    const done = past.filter(x => num(x.q.result_new_users) > 0);
    const per = list => { const s = list.reduce((t, x) => t + num(x.q.result_spent), 0), u = list.reduce((t, x) => t + num(x.q.result_new_users), 0); return u ? s / u : null; };
    const hi = per(done.filter(x => x.c.score >= line)), lo = per(done.filter(x => x.c.score < line));
    const cents = v => v == null ? 'n/a' : '$' + v.toFixed(2);
    el.innerHTML = `<div class="sec-head"><div><h2>Results after events</h2><p class="meta">The four past events are sample data for the demo. Enter real numbers after each event to check that the score picks the right events.</p></div></div>
<div class="insight">
  <div class="card"><b>${cents(hi)}</b><span class="meta">per new Grab user, events at or above the review line</span></div>
  <div class="card"><b>${cents(lo)}</b><span class="meta">per new Grab user, events below the review line</span></div>
  <div class="card"><b>${done.length}</b><span class="meta">finished events with results</span></div>
</div>
${past.length ? '<div class="scroll"><table class="stack"><thead><tr><th>Event</th><th>Date</th><th class="n">Score</th><th class="n">Approved</th><th class="n">Grab spent ($)</th><th class="n">Rides</th><th class="n">New users</th><th class="n">Per new user</th><th></th></tr></thead><tbody>' + past.map(x => {
      const r = x.q, has = r.result_rides != null, pnu = num(r.result_new_users) ? cents(num(r.result_spent) / num(r.result_new_users)) : '';
      return '<tr data-id="' + esc(r.id) + '"><td data-l="Event"><b>' + esc(r.name) + '</b></td><td data-l="Date">' + esc(fdate(r.event_date)) + '</td><td class="n" data-l="Score">' + x.c.score + '</td><td class="n" data-l="Approved">' + money(r.approved_amount) + '</td>' +
        '<td class="n" data-l="Grab spent ($)"><input type="number" min="0" name="spent" value="' + (has ? esc(r.result_spent ?? '') : '') + '" aria-label="Grab spent for ' + esc(r.name) + '"></td>' +
        '<td class="n" data-l="Rides"><input type="number" min="0" name="rides" value="' + (has ? esc(r.result_rides) : '') + '" aria-label="Rides for ' + esc(r.name) + '"></td>' +
        '<td class="n" data-l="New users"><input type="number" min="0" name="newu" value="' + (has ? esc(r.result_new_users ?? '') : '') + '" aria-label="New users for ' + esc(r.name) + '"></td>' +
        '<td class="n" data-l="Per new user">' + pnu + '</td><td data-l="Action"><button class="btn small" type="button" data-save="' + esc(r.id) + '">Save</button></td></tr>';
    }).join('') + '</tbody></table></div>' : '<div class="empty">No finished events yet.</div>'}`;
  }
  function tabRules(el) {
    const R = S.rules;
    const changed = R.updated_at ? new Date(R.updated_at).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '';
    el.innerHTML = `<div class="sec-head"><div><h2>Scoring rules</h2><p class="meta">Every request goes through the same three steps. A change applies to every request at once.${changed ? ' Last changed ' + esc(changed) + '.' : ''}</p></div></div>
<form id="fRules" novalidate><div class="cols">
  <div><h3>1. Must-pass checks</h3>
    <ul><li>Enough notice before the event.</li><li>The venue is inside Grab's service area.</li><li>No rival ride app sponsors it.</li><li>Enough people after Grab's cut.</li></ul>
    <p class="small" style="margin-bottom:12px">A request that fails one check gets the free kit at once. No one reviews it.</p>
    <div class="set">
      <label>Weeks of notice<input name="min_weeks" type="number" min="0" max="52" value="${num(R.min_weeks)}"></label>
      <label>Minimum people<input name="min_people" type="number" min="0" step="50" value="${num(R.min_people)}"></label>
      <label class="wide">Share of the promised crowd Grab plans for (%)<input name="keep_pct" type="number" min="1" max="100" value="${num(R.keep_pct)}"></label>
    </div></div>
  <div class="qt"><h3>2. Score six questions</h3>
    <div class="scroll"><table class="stack"><thead><tr><th>Question</th><th>5 points if</th><th>Data comes from</th><th class="n">Weight</th></tr></thead><tbody>
    ${QS.map((x, i) => '<tr><td data-l="Question"><b>' + x[0] + '</b></td><td data-l="5 points if">' + x[1] + '</td><td data-l="Data from">' + x[2] + '</td><td class="n" data-l="Weight"><input class="wt" name="w' + i + '" type="number" min="0" max="100" value="' + num(R.weights[i]) + '" aria-label="Weight for ' + x[0] + '"></td></tr>').join('')}
    </tbody><tfoot><tr><td data-l="">Total weight</td><td></td><td></td><td class="n" id="wsum" data-l="Total">${wsum()}</td></tr></tfoot></table></div>
    <p class="small" style="margin-top:10px">Each answer earns 0 to 5. Points = score × weight ÷ 5. If the weights do not add up to 100, the total is scaled to 100.</p></div>
  <div><h3>3. Decide and fund</h3>
    <ul><li><b>On or above the review line:</b> a person decides in the weekly review. Grab pays a capped discount per ride, from the top of the list until the budget runs out.</li><li><b>Below the line:</b> the free kit (ride link, QR code, poster). The organizer can buy vouchers.</li><li><b>Failed a check:</b> the free kit, sent automatically.</li></ul>
    <div class="set">
      <label>Review line (score)<input name="review_line" type="number" min="0" max="100" value="${num(R.review_line)}"></label>
      <label>Monthly budget ($)<input name="budget" type="number" min="0" step="100" value="${num(R.budget)}"></label>
      <label>Max discount per ride ($)<input name="max_off" type="number" min="0" step="0.25" value="${num(R.max_off)}"></label>
      <label>Guests who use the link (%)<input name="take_pct" type="number" min="0" max="100" value="${num(R.take_pct)}"></label>
      <label>Rides per guest<input name="rides_per_rider" type="number" min="1" max="10" step="1" value="${num(R.rides_per_rider)}"></label>
    </div></div>
</div>
<p class="err" id="err" role="alert"></p>
<div class="row-end"><button class="btn" type="button" id="rDefaults">Fill in the defaults</button><button class="btn main" type="submit">Save rules</button></div></form>`;
    const f = $('#fRules');
    const sumNow = () => { $('#wsum').textContent = [0, 1, 2, 3, 4, 5].reduce((t, i) => t + num(f.elements['w' + i].value), 0); };
    f.addEventListener('input', sumNow);
    $('#rDefaults').addEventListener('click', () => {
      DEF.weights.forEach((w, i) => { f.elements['w' + i].value = w; });
      ['review_line', 'budget', 'keep_pct', 'take_pct', 'rides_per_rider', 'max_off', 'min_people', 'min_weeks'].forEach(k => { f.elements[k].value = DEF[k]; });
      sumNow();
      toast('Defaults filled in. Save to apply them.');
    });
    f.addEventListener('submit', async ev => {
      ev.preventDefault();
      const btn = $('button[type=submit]', f), err = $('#err');
      const g = k => Number(f.elements[k].value);
      const patch = {
        weights: [0, 1, 2, 3, 4, 5].map(i => Math.max(0, Math.round(g('w' + i)) || 0)),
        review_line: Math.round(g('review_line')), budget: g('budget'), keep_pct: Math.round(g('keep_pct')), take_pct: Math.round(g('take_pct')),
        rides_per_rider: g('rides_per_rider'), max_off: g('max_off'), min_people: Math.round(g('min_people')), min_weeks: Math.round(g('min_weeks'))
      };
      const bad = Object.entries(patch).find(([k, v]) => k !== 'weights' && (!isFinite(v) || v < 0));
      if (bad) { err.textContent = 'Check the value for ' + bad[0].replace(/_/g, ' ') + '.'; return; }
      if (!patch.weights.some(w => w > 0)) { err.textContent = 'At least one weight must be above 0.'; return; }
      err.textContent = '';
      busy(btn, true, 'Saving');
      try {
        await q(sb.from('rules').update(patch).eq('id', 1).select().single());
        await loadAll();
        toast('Rules saved. Every request has a new score.');
        renderStaff('rules');
      } catch (e) { busy(btn, false); err.textContent = friendly(e); }
    });
  }

  /* ---------- public ride page ---------- */
  async function renderRide(code) {
    app.innerHTML = loadingHtml('Loading the event.');
    let d = null;
    try { d = await q(sb.rpc('ride_info', { p_code: code })); } catch (e) { d = null; }
    if (!d) {
      app.innerHTML = '<section class="band ride"><div class="wrap narrow card ride-card"><h1>Link not found</h1><p class="meta">This ride link is not valid, or the event was removed.</p></div></section>';
      return;
    }
    const dt = daysTo(d.event_date), disc = d.approved && d.ask_rides;
    app.innerHTML = `<section class="band ride"><div class="wrap narrow card ride-card">
  <p class="small">${esc(d.org_name)} invites you</p>
  <h1>${esc(d.name)}</h1>
  <p class="meta">${esc(fdate(d.event_date))} (${when(dt)}). ${esc(d.venue)}</p>
  ${disc ? '<div class="offer"><b class="num">$' + num(d.max_off).toFixed(2) + ' off</b><span>each ride, up to ' + num(d.rides) + ' rides, to and from the venue on the event day</span></div>'
      : '<div class="offer muted"><b class="num">Ride with Grab</b><span>No discount is set for this event yet. You can still book your ride.</span></div>'}
  <a class="btn main big" href="https://www.grab.com/kh/" rel="noopener">Open Grab</a>
  <p class="small">Prototype: in the real version this button opens the Grab app with the discount added to your account.</p>
</div></section>`;
  }

  /* ---------- one click handler for every view ---------- */
  app.addEventListener('click', async ev => {
    const t = ev.target;
    const cp = t.closest('[data-copy]');
    if (cp) return copyText(cp.dataset.copy, 'Link copied.');
    const ps = t.closest('[data-poster]');
    if (ps) { const r = S.reqs.find(x => x.id === ps.dataset.poster); if (r) printPoster(r); return; }
    const wd = t.closest('[data-withdraw]');
    if (wd) {
      const r = S.reqs.find(x => x.id === wd.dataset.withdraw);
      if (!r || !(await ask('Withdraw this request?', '"' + r.name + '" will be removed. You can send it again later.', 'Withdraw'))) return;
      wd.disabled = true;
      try { await q(sb.from('requests').delete().eq('id', r.id)); await loadAll(); renderOrganizer(); toast('Request withdrawn.'); }
      catch (e) { wd.disabled = false; toast(friendly(e), true); }
      return;
    }
    const vf = t.closest('[data-verify]');
    if (vf) {
      vf.disabled = true;
      try { await q(sb.from('organizers').update({ verified: vf.dataset.to === '1' }).eq('id', vf.dataset.verify).select().single()); await loadAll(); renderStaff('organizers'); toast(vf.dataset.to === '1' ? 'Organizer verified.' : 'Verification removed.'); }
      catch (e) { vf.disabled = false; toast(friendly(e), true); }
      return;
    }
    const sv = t.closest('[data-save]');
    if (sv) {
      const tr = sv.closest('tr'), g = n => tr.querySelector('[name=' + n + ']').value;
      const patch = { result_spent: g('spent') === '' ? null : Math.max(0, +g('spent')), result_rides: g('rides') === '' ? null : Math.max(0, Math.round(+g('rides'))), result_new_users: g('newu') === '' ? null : Math.max(0, Math.round(+g('newu'))) };
      sv.disabled = true;
      try { await q(sb.from('requests').update(patch).eq('id', sv.dataset.save).select().single()); await loadAll(); renderStaff('results'); toast('Results saved.'); }
      catch (e) { sv.disabled = false; toast(friendly(e), true); }
      return;
    }
    const rf = t.closest('#refresh');
    if (rf) {
      busy(rf, true, 'Refreshing');
      try { await loadAll(); route(); toast('Up to date.'); } catch (e) { busy(rf, false); toast(friendly(e), true); }
      return;
    }
    if (t.closest('#csvCopy')) return copyText(csvText(), 'CSV copied. Paste it into a sheet.');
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

  /* ---------- start ---------- */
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
    if (event === 'SIGNED_OUT' && S.user) setTimeout(boot, 0);
  });
  boot();
})();
