// Runs the whole app in a fake browser (jsdom) against a fake Supabase backend. English screens and every flow.
const { JSDOM, VirtualConsole } = require('jsdom');
const fs = require('fs');
const crypto = require('crypto');
const qrlib = require('qrcode-generator');
const { tmaFake, portalFake, fakeTelegram, botLogout } = require('./telegram-fake');
const ROOT = require('path').join(__dirname, '..') + '/';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const pad = n => String(n).padStart(2, '0');
const day = n => { const d = new Date(); d.setHours(0,0,0,0); d.setDate(d.getDate() + n); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); };
const now = new Date().toISOString();
let fails = 0;
const check = (name, ok, extra) => { console.log((ok ? 'PASS ' : 'FAIL ') + name + (extra !== undefined ? '  -> ' + extra : '')); if (!ok) fails++; };

function seed() {
  // Review line 60 keeps two requests in the queue, so the tests can use every review button.
  const db = { users: [], staff: [], organizers: [], requests: [], messages: [], decisions: [], rules: [{ id: 1, weights: [30,25,20,25], review_line: 60, budget: 2000, keep_pct: 50, take_pct: 15, rides_per_rider: 2, max_off: 1.5, min_people: 500, min_weeks: 4, updated_at: now }] };
  const add = (email, org, verified) => { const id = crypto.randomUUID(); db.users.push({ id, email, password: 'EventDemo-7419' }); if (org) db.organizers.push({ id, email, org_name: org, contact_name: 'Contact ' + org, phone: '012 555 100', telegram: '@demo', verified, created_at: now }); return id; };
  const staffId = add('reviewer@example.com'); db.staff.push({ user_id: staffId, display_name: 'Grab partnerships reviewer' });
  const ids = {
    tech: add('techclub@example.com', 'IT student club', true), river: add('riverside@example.com', 'Riverside Live', true),
    eng: add('english@example.com', 'Youth English Club', false), market: add('market@example.com', 'Night market group', true),
    cars: add('cars@example.com', 'Car owners club', false), founders: add('founders@example.com', 'Founders meetup', true),
    sports: add('sports@example.com', 'University sports office', true), coast: add('coastline@example.com', 'Coastline Fest', false)
  };
  const R = (org, name, type, days, venue, area, rival, people, aud, u25, park, ends, proof, vis, pro, booth, app, status, note, amount, rides, newu, spent) => {
    const id = crypto.randomUUID();
    db.requests.push({ id, code: id.replace(/-/g, '').slice(0, 8).toUpperCase(), organizer_id: ids[org], created_at: now, name, event_type: type, event_date: day(days), venue, in_area: area, rival_sponsor: rival, people, audience: aud, under25: u25, parking: park, ends, proof, visibility: vis, promotion: pro, ask_rides: true, booth_fee: booth, ask_pickup: false, ask_app: app, proof_link: '', notes: '', status, decision_note: note, approved_amount: amount, reviewed_at: status === 'submitted' ? null : days < 0 ? new Date(Date.now() + (days - 42) * 864e5).toISOString() : now, result_rides: rides, result_new_users: newu, result_spent: spent });
  };
  R('tech','Campus Tech Fair',0,42,'Campus Hall A',true,false,3000,5,4,3,1,5,[0,1,2],[0,1,2,3],300,false,'approved','Approved',975,null,null,null);
  R('river','Riverside Concert Night',1,56,'Riverside Park stage',true,false,6000,4,4,3,2,5,[0,2],[0,1],0,true,'submitted','',null,null,null,null);
  db.requests[db.requests.length - 1].travel_note = 'The last bus leaves before the show ends.';
  Object.assign(db.requests[db.requests.length - 1], { doc_path: 'org/concert-plan.pdf', doc_name: 'Concert plan.pdf' });
  R('eng','English Speech Final',0,45,'Youth Center',true,false,1200,5,5,2,0,4,[1,2],[1,3],0,false,'info','Please share your registration list.',null,null,null,null);
  R('market','City Food and Craft Market',4,49,'Old market square',true,false,5000,3,2,2,1,1,[0,2,3],[1,2],150,false,'submitted','',null,null,null,null);
  R('cars','Family Car Show',5,35,'Exhibition ground',true,false,4000,0,1,0,1,3,[0,1,2,3],[1,2,3],500,true,'submitted','',null,null,null,null);
  R('founders','Startup Pitch Night',2,18,'Innovation hub',true,false,1500,4,4,2,2,4,[1,2],[1,3],0,false,'submitted','',null,null,null,null);
  R('sports','Campus Sports Day',3,40,'Sports field',true,true,2500,5,5,2,0,4,[0],[0,1],0,false,'submitted','',null,null,null,null);
  R('coast','Seaside Music Festival',1,70,'Beach stage',false,false,8000,4,4,3,2,5,[0,1,2],[0,1,2],0,false,'submitted','',null,null,null,null);
  R('tech','Khmer New Year Campus Fest',0,-230,'Campus Hall A',true,false,2800,5,5,3,2,5,[0,1,2],[0,1,2,3],0,false,'approved','Approved',900,640,210,860);
  R('river','Riverside Rooftop Session',1,-60,'Rooftop',true,false,1500,4,4,3,2,5,[0,2],[0,1],0,false,'approved','Approved',500,310,62,465);
  R('founders','Startup Demo Day',2,-90,'Innovation hub',true,false,2000,4,4,2,1,4,[1,2],[0,1],0,false,'approved','Approved',600,420,95,590);
  R('market','Spring Food Market',4,-120,'Old market square',true,false,4000,3,2,2,1,1,[0,2],[1],0,false,'approved','Approved',400,150,18,225);
  return db;
}

function makeFake(db) {
  let session = db.presetSession || null; const listeners = [];
  db.presetSession = null;
  const tma = tmaFake(db), portal = portalFake(db);
  const uid = () => session && session.user.id;
  const isStaff = () => db.staff.some(s => s.user_id === uid());
  const ownReq = id => db.requests.some(r => r.id === id && r.organizer_id === uid());
  const visible = t => t === 'app_settings' ? (db.app_settings || []) : t === 'decisions' ? (isStaff() ? db.decisions : []) : t === 'messages' ? (isStaff() ? db.messages : db.messages.filter(m => ownReq(m.request_id))) : t === 'rules' ? db.rules : t === 'staff' ? db.staff.filter(r => r.user_id === uid()) : t === 'organizers' ? (isStaff() ? db.organizers : db.organizers.filter(r => r.id === uid())) : (isStaff() ? db.requests : db.requests.filter(r => r.organizer_id === uid()));
  class B {
    constructor(t) { this.t = t; this.op = 'select'; this.f = []; this.ord = null; this.mode = null; }
    select() { return this; } eq(c, v) { this.f.push([c, v]); return this; } order(c, o) { this.ord = [c, o && o.ascending === false ? -1 : 1]; return this; }
    single() { this.mode = 'single'; return this; } maybeSingle() { this.mode = 'maybe'; return this; }
    update(p) { this.op = 'update'; this.p = p; return this; } insert(p) { this.op = 'insert'; this.p = p; return this; } upsert(p) { this.op = 'upsert'; this.p = p; return this; } delete() { this.op = 'delete'; return this; }
    then(res, rej) { try { res(this.exec()); } catch (e) { rej(e); } }
    exec() {
      if (!uid() && this.t !== 'app_settings') return { data: null, error: { message: 'permission denied' } };
      let rows = visible(this.t).filter(r => this.f.every(([c, v]) => String(r[c]) === String(v)));
      if (this.op === 'upsert' && this.t === 'decisions') {
        if (!isStaff()) return { data: null, error: { message: 'new row violates row-level security policy for table "decisions"' } };
        db.decisions = db.decisions.filter(x => x.request_id !== this.p.request_id);
        const dd = Object.assign({ decided_at: new Date().toISOString() }, this.p); db.decisions.push(dd); rows = [dd];
      } else if (this.op === 'insert' && this.t === 'messages') {
        // Same rule as the database: Grab staff write on any request and can mark a decision.
        // An organizer writes on their own request once it is approved or Grab has written in its chat.
        const r = db.requests.find(x => x.id === this.p.request_id);
        const grabWrote = !!r && db.messages.some(x => x.request_id === r.id && x.from_staff);
        const ok = !!r && !!this.p.from_staff === !!isStaff() && (!!isStaff() || (!this.p.kind && r.organizer_id === uid() && (r.status === 'approved' || grabWrote)));
        if (!ok) return { data: null, error: { message: 'new row violates row-level security policy for table "messages"' } };
        const m = Object.assign({ id: crypto.randomUUID(), created_at: new Date().toISOString(), sender_id: uid(), kind: null }, this.p);
        db.messages.push(m); rows = [m];
      } else if (this.op === 'insert') {
        if (this.t !== 'requests' || isStaff() === undefined) return { data: null, error: { message: 'not allowed' } };
        const id = crypto.randomUUID();
        const row = Object.assign({ id, created_at: new Date().toISOString(), status: 'submitted', decision_note: '', organizer_id: uid(), approved_amount: null, result_rides: null, result_new_users: null, result_spent: null, ask_pickup: false }, this.p);
        row.code = id.replace(/-/g, '').slice(0, 8).toUpperCase();
        db.requests.push(row); rows = [row];
      } else if (this.op === 'update') {
        if (this.t === 'requests' && !isStaff()) {
          for (const r of rows) {
            if (!['submitted', 'info'].includes(r.status)) return { data: null, error: { message: 'This request is already decided and cannot be changed' } };
            if ('status' in this.p || 'approved_amount' in this.p || 'decision_note' in this.p) return { data: null, error: { message: 'Only Grab staff can change review fields' } };
          }
          rows.forEach(r => { Object.assign(r, this.p); r.status = 'submitted'; });
        } else if (this.t === 'organizers' && !isStaff() && 'verified' in this.p) return { data: null, error: { message: 'Only Grab staff can change verification' } };
        else if (this.t === 'rules' && !isStaff()) rows = [];
        else rows.forEach(r => { Object.assign(r, this.p); if (this.t === 'requests' && 'status' in this.p) r.reviewed_at = new Date().toISOString(); if (this.t === 'rules') r.updated_at = new Date().toISOString(); });
      } else if (this.op === 'delete') {
        rows = rows.filter(r => isStaff() || ['submitted', 'info'].includes(r.status));
        db.requests = db.requests.filter(r => !rows.includes(r)); rows = [];
      }
      if (this.ord) rows = rows.slice().sort((a, b) => (a[this.ord[0]] > b[this.ord[0]] ? 1 : -1) * this.ord[1]);
      rows = JSON.parse(JSON.stringify(rows));
      if (this.mode === 'single') return rows.length === 1 ? { data: rows[0], error: null } : { data: null, error: { message: 'single row expected' } };
      if (this.mode === 'maybe') return { data: rows[0] || null, error: null };
      return { data: this.op === 'delete' ? null : rows, error: null };
    }
  }
  return {
    from: t => new B(t),
    storage: { from: () => ({
      upload: async (path, file) => { (db.files = db.files || {})[path] = file.name || 'file'; return { data: { path }, error: null }; },
      createSignedUrl: async (path) => ({ data: { signedUrl: 'https://files.example/' + path + '?token=t' }, error: null })
    }) },
    channel: () => ({ on() { return this; }, subscribe() { return this; } }),
    removeChannel: () => {},
    rpc: async (name, args) => { const r = db.requests.find(x => x.code === String(args.p_code).toUpperCase() && x.status !== 'declined'); if (!r) return { data: null, error: null }; const o = db.organizers.find(x => x.id === r.organizer_id), R = db.rules[0]; return { data: { name: r.name, event_date: r.event_date, venue: r.venue, org_name: o.org_name, approved: r.status === 'approved', ask_rides: r.ask_rides, max_off: R.max_off, rides: R.rides_per_rider }, error: null }; },
    functions: { invoke: async (name, { body }) => {
      if (name === 'notify') { (db.notified = db.notified || []).push(body.message_id); return { data: { sent: false, reason: 'test' }, error: null }; }
      if (name === 'tma') return { data: tma(body, uid()), error: null };
      if (name === 'portal') return { data: portal(body), error: null };
      return { data: null, error: { message: 'non-2xx', context: { json: async () => ({ error: 'Organizers join through our Telegram bot now.' }) } } };
    } },
    auth: {
      getSession: async () => ({ data: { session } }),
      signInWithPassword: async ({ email, password }) => { const u = db.users.find(x => x.email === email && x.password === password); if (!u) return { data: null, error: { message: 'Invalid login credentials' } }; session = { id: crypto.randomUUID(), user: { id: u.id, email, app_metadata: u.app_metadata || {} } }; listeners.forEach(l => l('SIGNED_IN', session)); return { data: { user: session.user, session }, error: null }; },
      // The one-time token from the tma function. It works once.
      verifyOtp: async ({ token_hash, type }) => { const id = type === 'email' && db.tokens && db.tokens[token_hash]; if (!id) return { data: { user: null, session: null }, error: { message: 'Email link is invalid or has expired' } }; delete db.tokens[token_hash]; const u = db.users.find(x => x.id === id); session = { id: crypto.randomUUID(), user: { id, email: u.email, app_metadata: u.app_metadata || {} } }; listeners.forEach(l => l('SIGNED_IN', session)); return { data: { session }, error: null }; },
      signOut: async () => { session = null; listeners.forEach(l => l('SIGNED_OUT', null)); return { error: null }; },
      onAuthStateChange: cb => { listeners.push(cb); return { data: { subscription: { unsubscribe() {} } } }; }
    }
  };
}

function open(url, db, before) {
  const html = fs.readFileSync(ROOT + 'index.html', 'utf8').replace(/<script[^>]*src=[^>]*><\/script>/g, '').replace(/<link[^>]+fonts[^>]*>/g, '');
  const vc = new VirtualConsole();
  const errors = [];
  vc.on('jsdomError', e => errors.push(e.message));
  vc.on('error', e => errors.push(String(e)));
  const dom = new JSDOM(html, { url, runScripts: 'outside-only', pretendToBeVisual: true, virtualConsole: vc });
  const w = dom.window;
  w.scrollTo = () => {}; w.open = () => { const t = { location: { href: '' }, close() {} }; w.__opened = t; return t; }; w.print = () => { w.__printed = true; }; w.prompt = () => null;
  // Dialogs say yes by themselves. The last one shown is kept in w.__dlg, so a check can read what it said.
  w.HTMLDialogElement.prototype.showModal = function () { this.open = true; w.__dlg = { t: w.document.getElementById('dlgT').textContent, b: w.document.getElementById('dlgB').textContent }; setTimeout(() => { this.returnValue = 'ok'; this.open = false; this.dispatchEvent(new w.Event('close')); }, 5); };
  Object.defineProperty(w.navigator, 'clipboard', { value: { writeText: async t => { w.__clip = t; } } });
  w.supabase = { createClient: () => makeFake(db) };
  w.qrcode = qrlib;
  if (before) before(w);
  w.eval(fs.readFileSync(ROOT + 'config.js', 'utf8'));
  w.eval(fs.readFileSync(ROOT + 'i18n.js', 'utf8'));
  w.eval(fs.readFileSync(ROOT + 'app.js', 'utf8'));
  return { w, d: w.document, errors };
}
// Opens the Mini App as a Telegram user, the way Telegram opens it: launch data in the address, ?go= for the page.
// prep runs before the app starts, for example to put back what the Mini App kept in storage last time.
function openTg(db, user, go, more, prep) {
  const init = 'tg-init-' + user.id;
  (db.tgInit = db.tgInit || {})[init] = user;
  let tg = null;
  const q = [go ? 'go=' + go : '', more || ''].filter(Boolean).join('&');
  const r = open('https://event-partner.onrender.com/' + (q ? '?' + q : '') + '#tgWebAppData=x', db, x => { tg = fakeTelegram(x, init, user); if (prep) prep(x); });
  return Object.assign(r, { tg });
}
// The Telegram accounts of the people in the tests.
const TGU = { river: { id: 3101, first_name: 'Riverside', language_code: 'en' }, staff: { id: 3102, first_name: 'Reviewer', language_code: 'en' }, eng: { id: 3103, first_name: 'Youth', language_code: 'en' } };
const txt = (d, s) => { const e = d.querySelector(s); return e ? e.textContent.replace(/\s+/g, ' ').trim() : null; };
const setv = (d, id, v) => { const e = d.getElementById(id); e.value = v; e.dispatchEvent(new e.ownerDocument.defaultView.Event('input', { bubbles: true })); };
const submit = (w, form, btn) => { if (btn && form.requestSubmit) form.requestSubmit(btn); else form.dispatchEvent(new w.Event('submit', { bubbles: true, cancelable: true })); };
const go = async (w, hash) => { w.location.hash = hash; await sleep(60); };

(async () => {
  const db = seed();
  db.app_settings = [{ key: 'bot_username', value: 'EventPartnerBot' }];
  // In a normal browser, organizers are sent to the Telegram bot, and Grab staff sign in on the website.
  let { w, d, errors } = open('https://event-partner.onrender.com/', db);
  let tg = null;
  await sleep(80);
  const botA = d.querySelector('.join a.btn');
  check('a normal browser shows the page that opens the bot', txt(d, 'h1') === 'Ask Grab to support your event' && txt(d, '.join h2') === 'Event organizers' && !!botA && botA.getAttribute('href') === 'https://t.me/EventPartnerBot', botA && botA.getAttribute('href'));
  check('the first page has a sign-in for Grab staff', [...d.querySelectorAll('.join h2')].map(h => h.textContent).join() === 'Event organizers,Grab staff' && !!d.querySelector('.join a.btn[href="#grab"]'));
  check('a normal browser has no sign-in or sign-up form on the first page', !d.getElementById('fIn') && !d.getElementById('fTg') && !d.getElementById('fUp'));
  check('the page outside Telegram links to the demo sign-in', !!d.querySelector('.demo-in a[href="#signin"]'));
  await go(w, '#signin');
  check('#signin in a browser is the sign-in for Grab staff and the demo accounts', txt(d, 'h1') === 'Sign in' && !!d.getElementById('fIn') && !d.querySelector('.tma-alt a[href="#join"]'), txt(d, 'h1'));
  await go(w, '#grab/queue');
  check('a link to a staff page shows the sign-in in a browser', !!d.getElementById('fIn') && !d.querySelector('.tabs'));
  await go(w, '#new');
  check('a link to an organizer page shows the first page in a browser', !!d.querySelector('.join a.btn') && !d.getElementById('fIn') && !d.querySelector('.tabs'));
  check('no script errors outside Telegram', errors.length === 0, errors.join(' || '));
  w.close();
  db.presetSession = { id: crypto.randomUUID(), user: { id: db.staff[0].user_id, email: 'reviewer@example.com' } };
  ({ w, d, errors } = open('https://event-partner.onrender.com/?p=an-old-browser-link', db));
  await sleep(80);
  check('an old session or browser link does not open the app outside Telegram', !!d.querySelector('.join a.btn') && !d.querySelector('.tabs') && txt(d, '#who') === '', txt(d, 'h1'));
  check('the page outside Telegram tells about /link', (txt(d, '.join') || '').includes('send /link to the bot'), txt(d, '.join'));
  w.close();
  db.presetSession = { id: crypto.randomUUID(), user: { id: db.staff[0].user_id, email: 'reviewer@example.com' } };
  ({ w, d, errors } = open('https://event-partner.onrender.com/#grab/queue', db));
  await sleep(80);
  check('an old staff session asks to sign in again on the website', !!d.getElementById('fIn') && !d.querySelector('.tabs') && txt(d, '#who') === '', txt(d, 'h1'));
  w.close();

  // The bot's /link: a one-time link opens the app in a normal browser, for example on a computer.
  const LINK = 'once-staff-code-0123456789abcdef', OLD_LINK = 'once-old-code-0123456789abcdefgh';
  db.onceLinks = { [LINK]: { user: db.staff[0].user_id, expires: Date.now() + 15 * 60000 }, [OLD_LINK]: { user: db.staff[0].user_id, expires: Date.now() - 1000 } };
  ({ w, d, errors } = open('https://event-partner.onrender.com/?once=' + LINK, db));
  await sleep(150);
  check('a one-time link opens the app in a browser', txt(d, 'h1') === 'Partnership review' && !!d.querySelector('.tabs'), txt(d, 'h1'));
  check('the one-time code leaves the address at once', !/once/.test(w.location.href), w.location.href);
  check('the bar has a Sign out button in a browser', !!d.getElementById('signout') && txt(d, '#who').includes('Grab staff'), txt(d, '#who'));
  await go(w, '#grab/organizers');
  check('the whole app works in that browser', !!d.querySelector('.tabs a[aria-current="page"][href="#grab/organizers"]'));
  d.getElementById('signout').click(); await sleep(120);
  check('Sign out in a browser goes back to the page that opens the bot', !!d.querySelector('.join a.btn') && txt(d, '#who') === '' && !d.querySelector('.tabs') && w.localStorage.getItem('ep-once') === null, txt(d, 'h1'));
  check('no script errors with a one-time link', errors.length === 0, errors.join(' || '));
  w.close();
  ({ w, d, errors } = open('https://event-partner.onrender.com/?once=' + LINK, db));
  await sleep(150);
  check('a one-time link works only once', !d.querySelector('.tabs') && (txt(d, '.once-bad') || '').startsWith('This sign-in link no longer works.'), txt(d, '.once-bad'));
  w.close();
  ({ w, d, errors } = open('https://event-partner.onrender.com/?once=' + OLD_LINK, db));
  await sleep(150);
  check('a one-time link stops working after 15 minutes', !d.querySelector('.tabs') && !!d.querySelector('.once-bad'));
  w.close();
  db.presetSession = { id: crypto.randomUUID(), user: { id: db.staff[0].user_id, email: 'reviewer@example.com' } };
  ({ w, d, errors } = open('https://event-partner.onrender.com/', db, x => x.localStorage.setItem('ep-once', db.staff[0].user_id)));
  await sleep(150);
  check('the browser stays signed in after a one-time link, until Sign out', txt(d, 'h1') === 'Partnership review', txt(d, 'h1'));
  w.close();

  // An organizer who joined with email before opens the Mini App and signs in with email once.
  ({ w, d, errors, tg } = openTg(db, TGU.river));
  await sleep(150);
  check('someone new in Telegram sees the sign-up form', !!d.getElementById('fTg'));
  await go(w, '#signin');
  check('the email link shows the sign-in form', !!d.getElementById('fIn'));
  setv(d, 'in-email', 'riverside@example.com'); setv(d, 'in-pw', 'wrong-password');
  submit(w, d.getElementById('fIn')); await sleep(60);
  check('wrong password shows an error', txt(d, '#err') === 'The email or password is not right.', txt(d, '#err'));
  setv(d, 'in-pw', 'EventDemo-7419'); submit(w, d.getElementById('fIn')); await sleep(250);
  check('organizer lands on dashboard', txt(d, 'h1') === 'Riverside Live', txt(d, 'h1'));
  check('their Telegram is linked for next time', db.organizers.find(o => o.email === 'riverside@example.com').tg_chat_id === TGU.river.id);
  check('top bar shows organizer role', txt(d, '#who').includes('Organizer'), txt(d, '#who'));
  const cards = [...d.querySelectorAll('.card.req')];
  check('home shows tabs, not the how-it-works steps', [...d.querySelectorAll('.tabs a')].map(a => a.textContent).join(',') === 'Your requests,Messages,Past events' && !d.querySelector('.flow'), [...d.querySelectorAll('.tabs a')].map(a => a.textContent).join(','));
  check('home lists only the open request', cards.length === 1, cards.length);
  check('concert is in Grab review', cards[0].querySelector('.chip').textContent === 'In Grab review', cards[0].querySelector('.chip').textContent);
  check('kit QR code is drawn', !!cards[0].querySelector('.kit .qr svg'));
  cards[0].querySelector('[data-poster]').click(); await sleep(20);
  const concertCode = db.requests.find(r => r.name === 'Riverside Concert Night').code;
  check('Print poster opens the ride page in the browser, where it prints', tg.opened === 'https://event-partner.onrender.com/?ride=' + concertCode + '&poster=1', tg.opened);
  check('no chat on a request Grab has not approved', !cards[0].querySelector('.chat') && !cards[0].querySelector('a[href^="#messages"]'));
  await go(w, '#past');
  check('past tab shows results', txt(d, '.res') !== null && txt(d, '.res').includes('62'), txt(d, '.res'));
  check('organizer sees no score or points', !/score|points/i.test(cards[0].textContent + ' ' + txt(d, '#app .cards')), txt(d, '.card.req .level'));
  await go(w, '#messages');
  check('chat list has the approved past event and no chat is open yet', d.querySelectorAll('.tg-item').length === 1 && txt(d, 'main h2') === 'Messages' && !!d.querySelector('.tg-pick'), d.querySelectorAll('.tg-item').length);
  await go(w, '#new');
  check('new request form opens', !!d.getElementById('fReq') && txt(d, '#live h2') === 'Instant check', txt(d, '#live h2'));
  setv(d, 'r-name', 'Test Film Night'); setv(d, 'r-venue', 'Cinema hall, Phnom Penh'); setv(d, 'r-people', '2000'); setv(d, 'r-booth', '200');
  const heads = [...d.querySelectorAll('#fReq .formsec h2')].map(x => x.textContent);
  check('form has the 4 questions and no points', heads.slice(1, 5).join(' | ') === 'Audience fit | Likely mobility demand | Measurable value | Brand visibility' && !/points|\+\d/.test(d.getElementById('fReq').textContent), heads.join(' | '));
  setv(d, 'r-n3', 'A Grab photo booth at the entrance.');
  Object.defineProperty(d.getElementById('r-doc'), 'files', { value: [new w.File(['%PDF-1.4'], 'film-night-plan.pdf', { type: 'application/pdf' })] });
  check('instant check shows the 4 checks and no score', d.querySelectorAll('#live .checks li').length === 4 && !d.querySelector('#live .num') && !/score|points/i.test(txt(d, '#live')), txt(d, '#live'));
  submit(w, d.getElementById('fReq')); await sleep(150);
  check('new request saved and listed', d.querySelectorAll('.card.req').length === 2 && txt(d, '#toast').startsWith('Sent'), d.querySelectorAll('.card.req').length + ' / ' + txt(d, '#toast'));
  check('the newest request is at the top', txt(d, '.card.req h3') === 'Test Film Night', [...d.querySelectorAll('.card.req h3')].map(h => h.textContent).join(', '));
  check('the ticket shows the day it was sent', /^Sent \d{1,2} [A-Z][a-z]{2}/.test(txt(d, '.card.req .tl li')), txt(d, '.card.req .tl li'));
  const mine = db.requests.find(r => r.name === 'Test Film Night');
  check('stored with booth fee and owner', mine && mine.booth_fee === 200 && mine.organizer_id === db.organizers.find(o => o.email === 'riverside@example.com').id && mine.status === 'submitted');
  check('PDF is uploaded into the organizer folder', mine && mine.doc_name === 'film-night-plan.pdf' && mine.doc_path.startsWith(mine.organizer_id + '/') && (db.files || {})[mine.doc_path] === 'film-night-plan.pdf', mine && mine.doc_path);
  check('free-text note is stored', mine && mine.brand_note === 'A Grab photo booth at the entrance.' && mine.audience_note === '', mine && mine.brand_note);
  await go(w, '#edit/' + mine.id);
  setv(d, 'r-notes', 'Updated note'); submit(w, d.getElementById('fReq')); await sleep(150);
  check('edit saves', db.requests.find(r => r.id === mine.id).notes === 'Updated note' && txt(d, '#toast').startsWith('Saved'), txt(d, '#toast'));
  d.querySelector('[data-withdraw="' + mine.id + '"]').click(); await sleep(150);
  check('withdraw removes the request', !db.requests.some(r => r.id === mine.id) && d.querySelectorAll('.card.req').length === 1);
  await go(w, '#profile');
  setv(d, 'p-tg', '@riverside_new'); submit(w, d.getElementById('fProf')); await sleep(150);
  check('profile saves', db.organizers.find(o => o.email === 'riverside@example.com').telegram === '@riverside_new', txt(d, '#toast'));
  check('the bar has a Sign out button', !!d.getElementById('signout') && txt(d, '#signout') === 'Sign out');
  check('no script errors in the organizer flow', errors.length === 0, errors.join(' || '));
  w.close();

  // Grab staff use the same Mini App. The first time they sign in with email.
  ({ w, d, errors, tg } = openTg(db, TGU.staff));
  await sleep(150);
  await go(w, '#signin');
  setv(d, 'in-email', 'reviewer@example.com'); setv(d, 'in-pw', 'EventDemo-7419'); submit(w, d.getElementById('fIn')); await sleep(250);
  check('staff lands on review', txt(d, 'h1') === 'Partnership review', txt(d, 'h1'));
  const kpis = () => [...d.querySelectorAll('.top .kpi')].map(k => k.textContent.replace(/\s+/g, ' ').trim()).join(' / ');
  const month = new Date().toLocaleDateString('en-GB', { month: 'long' });
  check('staff header shows only the month budget and what was spent', kpis() === '$2,000budget for ' + month + ' / $975spent in ' + month && !d.querySelector('.find'), kpis());
  check('budget bar shows the share spent', d.querySelector('.top .seg2').style.width === '48.75%', d.querySelector('.top .seg2').style.width);
  const q1 = [...d.querySelectorAll('.qcard')];
  check('queue has 2 cards, concert first', q1.length === 2 && q1[0].querySelector('h3').textContent === 'Riverside Concert Night', q1.map(x => x.querySelector('h3').textContent).join(', '));
  const factRows = [...q1[0].querySelectorAll('.kv tr')].map(tr => tr.querySelector('th').textContent + ' = ' + tr.querySelector('td').textContent.replace(/\s+/g, ' ').trim());
  const topRows = [...q1[0].querySelectorAll('.qbody > .kv tr')].map(tr => tr.querySelector('th').textContent);
  check('review card shows only key facts first', topRows.join(',') === 'Organizer,Date,Cost estimate,Suggested,Document' && q1[0].querySelectorAll('.bars4 .br').length === 4 && factRows.includes('Cost estimate = $1,350 in rides = $1,350'), topRows.join(','));
  check('review card shows past work with Grab', factRows[0].includes('Worked with Grab once') && factRows.some(x => x.startsWith('Riverside Rooftop Session') && x.includes('310 rides, 62 new Grab users')), factRows.join(' | '));
  check('staff see the organizer note', factRows.includes('Likely mobility demand = The last bus leaves before the show ends.'), factRows.join(' | '));
  check('concert suggestion is the budget left', q1[0].querySelector('[name=amount]').value === '1025', q1[0].querySelector('[name=amount]').value);
  check('speech waits for budget', q1[1].textContent.includes('The budget is used up'));
  const docRow = [...q1[0].querySelectorAll('.qbody > .kv tr')].find(tr => tr.querySelector('th').textContent === 'Document');
  check('staff see the PDF at first glance', !!docRow && docRow.textContent.includes('Concert plan.pdf'));
  docRow.querySelector('[data-doc]').click(); await sleep(60);
  check('Open PDF opens a short-lived link in the browser', tg.opened === 'https://files.example/org/concert-plan.pdf?token=t', tg.opened);
  check('score bars sit under More details', !!q1[0].querySelector('.more .bars4') && !q1[0].querySelector('.qbody > .bars4'));
  submit(w, q1[0].querySelector('.qact'), q1[0].querySelector('button[value=approve]')); await sleep(120);
  check('approve needs a short reason', txt(q1[0], '.qact .err') === 'Write a short reason for this decision.' && db.requests.find(r => r.name === 'Riverside Concert Night').status === 'submitted', txt(q1[0], '.qact .err'));
  q1[0].querySelector('[name=reason]').value = 'Big student crowd, late finish, verified partner.';
  submit(w, q1[0].querySelector('.qact'), q1[0].querySelector('button[value=approve]')); await sleep(200);
  const concert = db.requests.find(r => r.name === 'Riverside Concert Night');
  check('reason is saved for staff only', db.decisions.length === 1 && db.decisions[0].action === 'approve' && db.decisions[0].reason.startsWith('Big student crowd'), JSON.stringify(db.decisions));
  check('approve saves status and amount', concert.status === 'approved' && concert.approved_amount === 1025 && concert.decision_note.startsWith('Approved: up to $1,025'), concert.status + ' ' + concert.approved_amount);
  const apMsg = db.messages.find(m => m.request_id === concert.id && m.kind === 'approve');
  check('the approval goes into the chat and is emailed', !!apMsg && apMsg.from_staff && apMsg.body.startsWith('Approved: up to $1,025') && (db.notified || []).includes(apMsg.id), JSON.stringify(db.messages.map(m => [m.kind, m.body])));
  check('queue now has 1 card', d.querySelectorAll('.qcard').length === 1, d.querySelectorAll('.qcard').length);
  const q2 = d.querySelector('.qcard');
  check('unverified organizer button says verify', q2.querySelector('button[value=approve]').textContent === 'Verify and approve', q2.querySelector('button[value=approve]').textContent);
  q2.querySelector('[name=note]').value = 'Please confirm the venue capacity.';
  submit(w, q2.querySelector('.qact'), q2.querySelector('button[value=info]')); await sleep(200);
  const speech = db.requests.find(r => r.name === 'English Speech Final');
  check('ask for details works (needs submitter support)', speech.status === 'info' && speech.decision_note === 'Please confirm the venue capacity.', speech.decision_note);
  check('the question goes into the chat', db.messages.some(m => m.request_id === speech.id && m.kind === 'info' && m.from_staff && m.body === 'Please confirm the venue capacity.'), JSON.stringify(db.messages.map(m => [m.kind, m.body])));
  await go(w, '#grab/messages');
  const chatNames = [...d.querySelectorAll('.tg-item .tg-name')].map(x => x.textContent);
  check('staff chat list has the approved concert and the question', chatNames.includes('Riverside Concert Night') && chatNames.includes('English Speech Final') && txt(d, '#tab h2') === 'Messages', chatNames.join(', '));
  await go(w, '#grab/messages/' + concert.id);
  const thread = d.querySelector('[data-thread="' + concert.id + '"]');
  check('staff opens the concert chat', !!thread && txt(thread, '.tg-title b') === 'Riverside Concert Night' && txt(thread, '.tg-title .meta').startsWith('Riverside Live'), thread && txt(thread, '.tg-title'));
  thread.querySelector('textarea').value = 'Hi, where should our booth go?';
  submit(w, thread.querySelector('.chatf')); await sleep(150);
  const sm = db.messages.find(m => m.body === 'Hi, where should our booth go?');
  check('staff message is sent and shown', !!sm && sm.from_staff === true && !sm.kind && [...thread.querySelectorAll('.bub.me')].some(b => b.textContent.includes('booth go?')), db.messages.length);
  check('the approval shows in the chat with its decision', txt(thread, '.bub.dec .chip') === 'Approved, $1,025', txt(thread, '.bub.dec'));
  check('message box is cleared after sending', thread.querySelector('textarea').value === '');
  check('an email is sent for the new message', (db.notified || []).includes(sm.id), JSON.stringify(db.notified));
  check('chat list shows the last message', txt(d, '.tg-item.on .tg-snip') === 'You: Hi, where should our booth go?', txt(d, '.tg-item.on .tg-snip'));
  await go(w, '#grab/all');
  const rows = [...d.querySelectorAll('#tab .q > li')].map(li => li.classList.contains('div') ? '---' + li.textContent : (li.querySelector('.rk').textContent + ' ' + li.querySelector('.nm').textContent + ' ' + li.querySelector('.sc').textContent));
  check('ranked list order', rows.join(' | ') === '1 Campus Tech Fair 87 | 2 Riverside Concert Night 80 | 3 English Speech Final 62 | ---Review line: score 60 | 4 City Food and Craft Market 56 | 5 Family Car Show 45 | ---Failed a must-pass check, so the free kit goes out |  Startup Pitch Night No score |  Campus Sports Day No score |  Seaside Music Festival No score', rows.join(' | '));
  d.querySelector('#tab .rbtn').click(); await sleep(20);
  check('row opens details', !d.querySelector('#tab .det').hidden);
  d.getElementById('csvCopy').click(); await sleep(30);
  check('CSV copied', (w.__clip || '').split('\n').length === 9 && w.__clip.startsWith('Rank,Code,Event'), (w.__clip || '').split('\n')[1]);
  await go(w, '#grab/organizers');
  const eng = db.organizers.find(o => o.email === 'english@example.com');
  d.querySelector('[data-verify="' + eng.id + '"]').click(); await sleep(150);
  check('verify organizer', db.organizers.find(o => o.id === eng.id).verified === true);
  await go(w, '#grab/results');
  const ins = [...d.querySelectorAll('.insight .card b')].map(b => b.textContent);
  check('results insight', ins[0] === '$5.22' && ins[1] === '$12.50' && ins[2] === '4', ins.join(', '));
  const firstRow = d.querySelector('#tab tbody tr');
  firstRow.querySelector('[name=rides]').value = '700';
  firstRow.querySelector('[data-save]').click(); await sleep(150);
  check('results save', db.requests.some(r => r.result_rides === 700), txt(d, '#toast'));
  await go(w, '#grab/rules');
  const rf = d.getElementById('fRules');
  check('scoring rules have no budget fields', !rf.elements.budget && !rf.elements.max_off && !!d.querySelector('#tab a[href="#grab/budget"]'));
  rf.elements.review_line.value = '80';
  submit(w, rf); await sleep(200);
  check('rules save', db.rules[0].review_line === 80 && db.rules[0].budget === 2000, db.rules[0].review_line + ' ' + db.rules[0].budget);
  await go(w, '#grab/budget');
  const bins = [...d.querySelectorAll('.budget .insight .card')].map(c => c.textContent);
  check('budget tab shows budget, spent and left', bins.join(' / ') === '$2,000budget for ' + month + ' / $2,000spent in ' + month + ' / $0left in ' + month, bins.join(' / '));
  check('budget tab lists this month\'s approvals', [...d.querySelectorAll('.budget tbody tr b')].map(b => b.textContent).join(', ') === 'Riverside Concert Night, Campus Tech Fair' && txt(d, '.budget tfoot .n') === '$2,000', [...d.querySelectorAll('.budget tbody tr')].map(r => r.textContent).join(' | '));
  check('budget example shows the cost of 1,000 people', txt(d, '#bEx').includes('about 75 guests') && txt(d, '#bEx').includes('150 rides') && txt(d, '#bEx').includes('$225'), txt(d, '#bEx'));
  const bf = d.getElementById('fBudget');
  bf.elements.budget.value = '15000';
  submit(w, bf); await sleep(200);
  check('budget save', db.rules[0].budget === 15000 && db.rules[0].review_line === 80, db.rules[0].budget + ' ' + db.rules[0].review_line);
  await go(w, '#grab/queue');
  check('header after rules change', kpis() === '$15,000budget for ' + month + ' / $2,000spent in ' + month, kpis());
  check('no script errors in app', errors.length === 0, errors.join(' || '));
  w.close();

  // The organizer reads Grab's message on the approved concert and replies.
  ({ w, d, errors, tg } = openTg(db, TGU.river));
  await sleep(200);
  check('next time Telegram signs the organizer in by itself', txt(d, 'h1') === 'Riverside Live', txt(d, 'h1'));
  const mTab = [...d.querySelectorAll('.tabs a')].find(a => a.getAttribute('href') === '#messages');
  check('organizer messages tab shows 1 thread waiting for them', mTab && txt(mTab, '.count') === '1', mTab && mTab.textContent);
  check('approved request card links to its chat', !!d.querySelector('.card.req a[href="#messages/' + concert.id + '"]'));
  await go(w, '#messages/' + concert.id);
  const mTab2 = [...d.querySelectorAll('.tabs a')].find(a => a.getAttribute('href') === '#messages');
  check('opening the chat clears the unread count', mTab2 && !mTab2.querySelector('.count'), mTab2 && mTab2.textContent);
  const oThread = d.querySelector('[data-thread="' + concert.id + '"]');
  check('organizer sees the chat on the approved request', !!oThread && oThread.textContent.includes('Hi, where should our booth go?') && oThread.textContent.includes('Grab,'), oThread && txt(oThread, '.msgs'));
  oThread.querySelector('textarea').value = 'Next to the main gate, please.';
  submit(w, oThread.querySelector('.chatf')); await sleep(150);
  const reply = db.messages.find(m => m.body === 'Next to the main gate, please.');
  check('organizer reply is saved as the organizer', !!reply && reply.from_staff === false && oThread.querySelectorAll('.bub').length === 3, db.messages.map(m => m.from_staff).join(','));
  check('organizer sees the approval in the chat', txt(oThread, '.bub.dec .chip') === 'Approved, $1,025', txt(oThread, '.bub.dec'));
  check('an email is sent for the reply', (db.notified || []).includes(reply.id), JSON.stringify(db.notified));
  check('no script errors in organizer chat', errors.length === 0, errors.join(' || '));
  w.close();

  // Grab sees that the organizer is waiting for a reply.
  ({ w, d, errors, tg } = openTg(db, TGU.staff, 'grab/messages'));
  await sleep(200);
  check('a bot button opens the staff chat list', w.location.hash === '#grab/messages' && !!d.querySelector('.tabs a[aria-current="page"][href="#grab/messages"]'), w.location.hash);
  const tabCount = [...d.querySelectorAll('.tabs a')].find(a => a.getAttribute('href') === '#grab/messages');
  check('messages tab shows 1 thread waiting for Grab', tabCount && txt(tabCount, '.count') === '1', tabCount && tabCount.textContent);
  await go(w, '#grab/messages/' + concert.id);
  check('staff sees the reply on the left', txt(d, '[data-thread="' + concert.id + '"] .bub:not(.me)') !== null && txt(d, '[data-thread="' + concert.id + '"] .bub:not(.me)').startsWith('Next to the main gate'), txt(d, '[data-thread="' + concert.id + '"] .msgs'));
  w.close();

  // The organizer Grab asked for details answers in the chat.
  ({ w, d, errors, tg } = openTg(db, TGU.eng));
  await sleep(150);
  await go(w, '#signin');
  setv(d, 'in-email', 'english@example.com'); setv(d, 'in-pw', 'EventDemo-7419'); submit(w, d.getElementById('fIn')); await sleep(250);
  check('the request Grab asked about links to its chat', !!d.querySelector('.card.req a[href="#messages/' + speech.id + '"]'));
  await go(w, '#messages/' + speech.id);
  const eThread = d.querySelector('[data-thread="' + speech.id + '"]');
  check('the question is in the chat', !!eThread && txt(eThread, '.bub.dec .chip') === 'Grab needs details' && eThread.textContent.includes('Please confirm the venue capacity.'), eThread && txt(eThread, '.msgs'));
  eThread.querySelector('textarea').value = 'The hall holds 1,500 people.';
  submit(w, eThread.querySelector('.chatf')); await sleep(150);
  check('the organizer answers the question in the chat', db.messages.some(m => m.request_id === speech.id && m.body === 'The hall holds 1,500 people.' && !m.from_staff && !m.kind), JSON.stringify(db.messages.filter(m => m.request_id === speech.id).map(m => m.body)));
  check('no script errors in the question chat', errors.length === 0, errors.join(' || '));
  w.close();

  // An organizer who joined through the Telegram bot.
  const robo = crypto.randomUUID();
  db.users.push({ id: robo, email: 'tg-777@telegram.example.com', password: null });
  db.organizers.push({ id: robo, email: '', org_name: 'Phnom Penh Robotics', contact_name: 'Dara', phone: '+855 12 345 678', telegram: '@pprobotics', tg_chat_id: 777, verified: false, created_at: now });

  // Inside the Telegram Mini App: Telegram says who the person is.
  Object.assign(db.tgInit, {
    'tg-init-555': { id: 555, first_name: 'Sok', last_name: 'Dara', username: 'sokdara', language_code: 'en' },
    'tg-init-777': { id: 777, first_name: 'Dara', language_code: 'en' },
    'tg-init-888': { id: 888, first_name: 'Vanna', language_code: 'en' }
  });
  ({ w, d, errors } = open('https://event-partner.onrender.com/?go=new#tgWebAppData=query_id%3DAAH%26user%3D555&tgWebAppVersion=8.0&tgWebAppPlatform=ios', db, x => { tg = fakeTelegram(x, 'tg-init-555', db.tgInit['tg-init-555']); }));
  await sleep(150);
  check('the Mini App takes Telegram launch data out of the address', !/tgWebApp|go=/.test(w.location.href) && w.location.hash === '#new', w.location.href);
  check('the Mini App sets white Telegram colors and keeps swipes for scrolling', tg.readied && tg.header === '#FFFFFF' && tg.noSwipe && d.documentElement.classList.contains('tma'));
  check('someone new in Telegram gets the sign-up form with their Telegram name', !!d.getElementById('fTg') && d.getElementById('tg-name').value === 'Sok Dara', d.getElementById('tg-name') && d.getElementById('tg-name').value);
  d.getElementById('tg-share').click(); await sleep(20);
  check('Use my Telegram number fills in the phone', d.getElementById('tg-phone').value === '+85512345678', d.getElementById('tg-phone').value);
  submit(w, d.getElementById('fTg')); await sleep(60);
  check('the form asks for the organization first', txt(d, '#err') === 'Enter the name of your organization.', txt(d, '#err'));
  setv(d, 'tg-org', 'Sok Dara Events'); submit(w, d.getElementById('fTg')); await sleep(250);
  const sok = db.organizers.find(o => o.org_name === 'Sok Dara Events');
  check('the account is made with Telegram, without an email', !!sok && sok.tg_chat_id === 555 && sok.email === '' && sok.phone === '+85512345678', JSON.stringify(sok));
  check('after sign-up the Mini App opens the page from the bot button', !!d.getElementById('fReq') && txt(d, '#who .whoname') === 'Sok Dara Events', txt(d, 'h1'));
  check('a success feels like one (haptics)', tg.haptic === 'success', tg.haptic);
  check('Telegram back button shows on the form and asks before closing', tg.BackButton.isVisible && tg.askClose === true);
  tg.BackButton.cb(); await sleep(80);
  check('the back button goes up to the requests', w.location.hash === '' && !!d.querySelector('.tabs') && !tg.BackButton.isVisible && tg.askClose === false, w.location.hash);
  w.close();

  // An organizer who joined through the bot opens the app from a chat button: straight in, at that chat.
  ({ w, d, errors } = open('https://event-partner.onrender.com/?go=messages#tgWebAppData=x', db, x => { tg = fakeTelegram(x, 'tg-init-777', db.tgInit['tg-init-777']); }));
  await sleep(200);
  check('a known organizer is signed in by Telegram', txt(d, 'h1') === 'Phnom Penh Robotics' && !!d.querySelector('.tabs a[aria-current="page"][href="#messages"]'), txt(d, 'h1'));
  await go(w, '#profile'); await sleep(60);
  check('the profile says the account signs in with Telegram', txt(d, '#fProf .meta').startsWith('You sign in with Telegram.') && !d.querySelector('.devs'), txt(d, '#fProf .meta'));
  check('no script errors for an organizer from the bot', errors.length === 0, errors.join(' || '));
  w.close();

  // Grab staff link their Telegram once with email, then Telegram signs them in.
  ({ w, d, errors } = open('https://event-partner.onrender.com/#tgWebAppData=x', db, x => { tg = fakeTelegram(x, 'tg-init-888', db.tgInit['tg-init-888']); }));
  await sleep(150);
  check('staff see the sign-up form first, with a way to sign in with email', !!d.getElementById('fTg') && !!d.querySelector('.tma-alt a[href="#signin"]'));
  await go(w, '#signin');
  check('email sign-in inside Telegram is a short card', !!d.getElementById('fIn') && !d.querySelector('.hero') && tg.BackButton.isVisible);
  setv(d, 'in-email', 'reviewer@example.com'); setv(d, 'in-pw', 'EventDemo-7419'); submit(w, d.getElementById('fIn')); await sleep(250);
  check('staff sign in and their Telegram is linked', txt(d, 'h1') === 'Partnership review' && db.staff[0].tg_user_id === 888, txt(d, 'h1'));
  await go(w, '#grab/all');
  const docBtn2 = d.querySelector('[data-doc="org/concert-plan.pdf"]');
  docBtn2.click(); await sleep(60);
  check('a PDF opens in the browser through Telegram', tg.opened === 'https://files.example/org/concert-plan.pdf?token=t', tg.opened);
  check('no script errors in the Mini App', errors.length === 0, errors.join(' || '));
  w.close();

  // The bot's "Grab staff: sign in" button opens the Mini App at the email sign-in.
  ({ w, d, errors } = openTg(db, { id: 3301, first_name: 'Sophea', language_code: 'en' }, 'signin'));
  await sleep(150);
  check('the staff button opens the email sign-in at once', !!d.getElementById('fIn') && !d.getElementById('fTg'));
  w.close();
  ({ w, d, errors } = openTg(db, db.tgInit['tg-init-888'], 'signin'));
  await sleep(200);
  check('staff already signed in who tap it land on the review', txt(d, 'h1') === 'Partnership review' && w.location.hash === '', txt(d, 'h1') + ' ' + w.location.hash);
  w.close();
  // The bot's Khmer buttons open the app with ?lang=km, and the choice is kept.
  ({ w, d, errors } = openTg(db, { id: 3302, first_name: 'Dara', language_code: 'en' }, '', 'lang=km'));
  await sleep(150);
  check('a Khmer bot button opens the app in Khmer', d.documentElement.lang === 'km' && w.localStorage.getItem('ep-lang') === 'km' && !!d.getElementById('fTg'), d.documentElement.lang);
  check('no script errors with the bot buttons', errors.length === 0, errors.join(' || '));
  w.close();
  ({ w, d, errors } = open('https://event-partner.onrender.com/#tgWebAppData=x', db, x => { tg = fakeTelegram(x, 'tg-init-888', db.tgInit['tg-init-888']); }));
  await sleep(200);
  check('next time Telegram signs staff in by itself', txt(d, 'h1') === 'Partnership review', txt(d, 'h1'));
  // Sign out inside Telegram, then choose an account. Telegram stays linked, so messages still arrive.
  d.getElementById('signout').click(); await sleep(200);
  const picks = () => [...d.querySelectorAll('[data-pick]')].map(b => b.dataset.pick).join();
  check('Sign out in Telegram shows the accounts to open', txt(d, 'h1') === 'You are signed out' && picks() === 'staff' && txt(d, '[data-pick] b') === 'Grab partnerships reviewer' && txt(d, '#who') === '', txt(d, 'h1') + ' ' + picks());
  check('Telegram stays linked after a sign-out', db.staff[0].tg_user_id === 888 && db.tgOpen[888] === null);
  check('the list offers email sign-in and, with no organizer account, the sign-up form', !!d.querySelector('.tma-alt a[href="#signin"]') && !!d.querySelector('.tma-alt a[href="#join"]'));
  w.close();
  ({ w, d, errors } = open('https://event-partner.onrender.com/#tgWebAppData=x', db, x => { tg = fakeTelegram(x, 'tg-init-888', db.tgInit['tg-init-888']); }));
  await sleep(200);
  check('after a sign-out, Telegram does not sign in by itself', txt(d, 'h1') === 'You are signed out' && picks() === 'staff', txt(d, 'h1'));
  await go(w, '#join');
  check('the sign-up form has a back button to the list', !!d.getElementById('fTg') && tg.BackButton.isVisible);
  setv(d, 'tg-org', 'Vanna Events'); setv(d, 'tg-phone', '+855 12 888 888'); submit(w, d.getElementById('fTg')); await sleep(250);
  check('the same Telegram can also have an organizer account', txt(d, 'h1') === 'Vanna Events' && db.organizers.some(o => o.org_name === 'Vanna Events' && o.tg_chat_id === 888), txt(d, 'h1'));
  d.getElementById('signout').click(); await sleep(200);
  check('after a sign-out both accounts are in the list, organizer first', picks() === 'organizer,staff' && !d.querySelector('.tma-alt a[href="#join"]'), picks());
  d.querySelector('[data-pick="staff"]').click(); await sleep(250);
  check('tapping an account opens it', txt(d, 'h1') === 'Partnership review' && txt(d, '#who').includes('Grab staff'), txt(d, 'h1'));
  check('no script errors with sign out in Telegram', errors.length === 0, errors.join(' || '));
  w.close();
  ({ w, d, errors } = open('https://event-partner.onrender.com/#tgWebAppData=x', db, x => { tg = fakeTelegram(x, 'tg-init-888', db.tgInit['tg-init-888']); }));
  await sleep(200);
  check('next time, the account picked last opens', txt(d, 'h1') === 'Partnership review', txt(d, 'h1'));
  w.close();
  ({ w, d, errors } = open('https://event-partner.onrender.com/#tgWebAppData=x', db, x => { tg = fakeTelegram(x, 'tg-init-forged', { id: 1 }); }));
  await sleep(150);
  check('launch data Telegram did not sign is refused', txt(d, 'h1') === 'Something went wrong' && txt(d, '.band .meta').includes('open it again from the bot'), txt(d, '.band .meta'));
  w.close();

  const tech = db.requests.find(r => r.name === 'Campus Tech Fair');
  ({ w, d, errors } = open('https://event-partner.onrender.com/?ride=' + tech.code, db));
  await sleep(120);
  check('ride page shows discount', txt(d, '.offer') !== null && txt(d, '.offer').startsWith('$1.50 off'), txt(d, '.offer'));
  check('ride page has no account bar and no poster button', txt(d, '#who') === '' && !d.getElementById('ride-poster'));
  ({ w, d, errors } = open('https://event-partner.onrender.com/?ride=' + tech.code + '&poster=1', db));
  await sleep(120);
  d.getElementById('ride-poster').click(); await sleep(20);
  check('the poster prints from the ride page in a browser', w.__printed === true && txt(d, '#print h1') === 'Campus Tech Fair' && txt(d, '#print').includes('?ride=' + tech.code), txt(d, '#print h1'));
  ({ w, d, errors } = open('https://event-partner.onrender.com/?ride=NOPE1234', db));
  await sleep(120);
  check('bad ride link handled', txt(d, 'h1') === 'Link not found', txt(d, 'h1'));
  check('no script errors on ride pages', errors.length === 0, errors.join(' || '));
  w.close();

  // The two demo accounts: email and password work every time, in any browser and inside Telegram.
  const demoOrg = crypto.randomUUID(), demoStaff = crypto.randomUUID();
  db.users.push({ id: demoOrg, email: 'demo-org@example.com', password: '12345', app_metadata: { demo: true } },
    { id: demoStaff, email: 'demo-staff@example.com', password: 'staff123', app_metadata: { demo: true } });
  db.organizers.push({ id: demoOrg, email: 'demo-org@example.com', org_name: 'Demo Events', contact_name: 'Demo', phone: '012 555 100', telegram: '', verified: true, created_at: now });
  db.staff.push({ user_id: demoStaff, display_name: 'Demo reviewer' });
  ({ w, d, errors } = open('https://event-partner.onrender.com/#signin', db));
  await sleep(120);
  setv(d, 'in-email', 'techclub@example.com'); setv(d, 'in-pw', 'EventDemo-7419'); submit(w, d.getElementById('fIn')); await sleep(150);
  check('in a browser, other accounts can not sign in with a password', (txt(d, '#err') || '').startsWith('This account opens in Telegram.') && !d.querySelector('.tabs') && txt(d, '#who') === '', txt(d, '#err'));
  setv(d, 'in-email', 'demo-staff@example.com'); setv(d, 'in-pw', 'staff123'); submit(w, d.getElementById('fIn')); await sleep(250);
  check('the demo staff account signs in in a browser', txt(d, 'h1') === 'Partnership review' && txt(d, '#who').includes('Demo reviewer'), txt(d, 'h1'));
  d.getElementById('signout').click(); await sleep(150);
  check('Sign out from a demo account goes back to the first page', !!d.querySelector('.join a.btn') && txt(d, '#who') === '', txt(d, 'h1'));
  await go(w, '#signin');
  setv(d, 'in-email', 'demo-org@example.com'); setv(d, 'in-pw', '12345'); submit(w, d.getElementById('fIn')); await sleep(250);
  check('the demo organizer account signs in in a browser', txt(d, 'h1') === 'Demo Events' && txt(d, '#who').includes('Organizer'), txt(d, 'h1'));
  check('no script errors with the demo accounts in a browser', errors.length === 0, errors.join(' || '));
  w.close();
  db.presetSession = { id: crypto.randomUUID(), user: { id: demoOrg, email: 'demo-org@example.com', app_metadata: { demo: true } } };
  ({ w, d, errors } = open('https://event-partner.onrender.com/', db));
  await sleep(150);
  check('a demo account stays signed in in the browser next time', txt(d, 'h1') === 'Demo Events', txt(d, 'h1'));
  w.close();

  // Grab staff use the website too: email and password in any browser. A bookmarked staff page opens after sign-in.
  delete db.presetSession;
  ({ w, d, errors } = open('https://event-partner.onrender.com/#grab/organizers', db));
  await sleep(120);
  setv(d, 'in-email', 'reviewer@example.com'); setv(d, 'in-pw', 'EventDemo-7419'); submit(w, d.getElementById('fIn')); await sleep(300);
  check('Grab staff sign in on the website', txt(d, 'h1') === 'Partnership review' && txt(d, '#who').includes('Grab staff'), txt(d, 'h1'));
  check('after sign-in, the bookmarked staff page opens', !!d.querySelector('.tabs a[aria-current="page"][href="#grab/organizers"]'));
  check('the browser remembers the staff sign-in', w.localStorage.getItem('ep-once') === db.staff[0].user_id);
  d.getElementById('signout').click(); await sleep(150);
  check('Sign out on the website tells staff how to come back', w.__dlg && w.__dlg.b === 'You can sign in again with your email and password.' && !!d.querySelector('.join a.btn[href="#grab"]'), JSON.stringify(w.__dlg));
  check('no script errors for Grab staff on the website', errors.length === 0, errors.join(' || '));
  w.close();
  db.presetSession = { id: crypto.randomUUID(), user: { id: db.staff[0].user_id, email: 'reviewer@example.com' } };
  ({ w, d, errors } = open('https://event-partner.onrender.com/', db, x => x.localStorage.setItem('ep-once', db.staff[0].user_id)));
  await sleep(150);
  check('Grab staff stay signed in on the website next time', txt(d, 'h1') === 'Partnership review', txt(d, 'h1'));
  w.close();
  ({ w, d, errors, tg } = openTg(db, { id: 4401, first_name: 'Judge', language_code: 'en' }, 'signin'));
  await sleep(150);
  setv(d, 'in-email', 'demo-staff@example.com'); setv(d, 'in-pw', 'staff123'); submit(w, d.getElementById('fIn')); await sleep(250);
  check('the demo staff account signs in inside Telegram', txt(d, 'h1') === 'Partnership review', txt(d, 'h1'));
  check('a demo account is never linked to a Telegram', !db.staff.some(s => Number(s.tg_user_id) === 4401) && db.tgOpen[4401] === undefined);
  w.close();
  db.presetSession = { id: crypto.randomUUID(), user: { id: demoStaff, email: 'demo-staff@example.com', app_metadata: { demo: true } } };
  ({ w, d, errors, tg } = openTg(db, { id: 4401, first_name: 'Judge', language_code: 'en' }));
  await sleep(200);
  check('inside Telegram, the demo account stays signed in next time', txt(d, 'h1') === 'Partnership review', txt(d, 'h1'));
  w.close();
  db.presetSession = { id: crypto.randomUUID(), user: { id: demoOrg, email: 'demo-org@example.com', app_metadata: { demo: true } } };
  ({ w, d, errors, tg } = openTg(db, TGU.river));
  await sleep(200);
  check('a demo account stays open even on a Telegram that has its own account', txt(d, 'h1') === 'Demo Events', txt(d, 'h1'));
  check('no script errors with the demo accounts in Telegram', errors.length === 0, errors.join(' || '));
  w.close();

  // /logout (or /jenh) in the bot: next time, the Mini App asks which account to use. Telegram stays linked.
  const judge = { id: 4401, first_name: 'Judge', language_code: 'en' };
  const demoSession = () => ({ id: crypto.randomUUID(), user: { id: demoStaff, email: 'demo-staff@example.com', app_metadata: { demo: true } } });
  botLogout(db, judge.id);
  db.presetSession = demoSession();
  ({ w, d, errors, tg } = openTg(db, judge));
  await sleep(200);
  check('after /logout in the bot, a demo account is signed out of the Mini App', !!d.getElementById('fTg') && txt(d, '#who') === '', txt(d, 'h1'));
  await go(w, '#signin');
  setv(d, 'in-email', 'demo-staff@example.com'); setv(d, 'in-pw', 'staff123'); submit(w, d.getElementById('fIn')); await sleep(250);
  const kept = w.localStorage.getItem('ep-tg-out');
  check('after /logout, the demo account can sign in again', txt(d, 'h1') === 'Partnership review' && kept === db.tgOutAt[judge.id], txt(d, 'h1'));
  w.close();
  db.presetSession = demoSession();
  ({ w, d, errors, tg } = openTg(db, judge, '', '', x => x.localStorage.setItem('ep-tg-out', kept)));
  await sleep(200);
  check('a demo account signed in after /logout stays signed in', txt(d, 'h1') === 'Partnership review', txt(d, 'h1'));
  w.close();
  botLogout(db, TGU.river.id);
  delete db.presetSession;
  ({ w, d, errors, tg } = openTg(db, TGU.river));
  await sleep(200);
  check('after /logout, a linked account shows the accounts to choose from', txt(d, 'h1') === 'You are signed out' && [...d.querySelectorAll('[data-pick]')].map(b => b.dataset.pick).join() === 'organizer', txt(d, 'h1'));
  check('/logout keeps Telegram linked, so messages still arrive', db.organizers.some(o => o.email === 'riverside@example.com' && Number(o.tg_chat_id) === TGU.river.id));
  d.querySelector('[data-pick="organizer"]').click(); await sleep(250);
  check('after /logout, tapping the account opens it again', txt(d, 'h1') === 'Riverside Live', txt(d, 'h1'));
  check('no script errors after /logout', errors.length === 0, errors.join(' || '));
  w.close();
  console.log(fails ? fails + ' FAILED' : 'ALL PASSED');
  process.exitCode = fails ? 1 : 0;
})();
