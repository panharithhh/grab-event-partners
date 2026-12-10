// Switches every screen to Khmer and fails if any English text is left, except names and data.
const { JSDOM, VirtualConsole } = require('jsdom');
const fs = require('fs');
const crypto = require('crypto');
const qrlib = require('qrcode-generator');
const { tmaFake, portalFake, fakeTelegram } = require('./telegram-fake');
const ROOT = require('path').join(__dirname, '..') + '/';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const pad = n => String(n).padStart(2, '0');
const day = n => { const d = new Date(); d.setHours(0,0,0,0); d.setDate(d.getDate() + n); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); };
const now = new Date().toISOString();
let fails = 0;
const check = (name, ok, extra) => { console.log((ok ? 'PASS ' : 'FAIL ') + name + (extra !== undefined ? '  -> ' + extra : '')); if (!ok) fails++; };

function seed() {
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
  // Chat on Riverside Live's approved event, written in Khmer so the scan for English stays clean.
  const roof = db.requests.find(r => r.name === 'Riverside Rooftop Session');
  db.messages.push({ id: crypto.randomUUID(), request_id: roof.id, sender_id: staffId, from_staff: true, body: 'សួស្តី តើស្តង់គួរនៅទីណា?', created_at: now });
  db.messages.push({ id: crypto.randomUUID(), request_id: roof.id, sender_id: ids.river, from_staff: false, body: 'នៅក្បែរច្រកចូលធំ។', created_at: now });
  return db;
}

function makeFake(db) {
  let session = null; const listeners = [];
  const tma = tmaFake(db), portal = portalFake(db);
  const uid = () => session && session.user.id;
  const isStaff = () => db.staff.some(s => s.user_id === uid());
  const visible = t => t === 'app_settings' ? (db.app_settings || []) : t === 'decisions' ? (isStaff() ? db.decisions : []) : t === 'messages' ? (isStaff() ? db.messages : db.messages.filter(m => db.requests.some(r => r.id === m.request_id && r.organizer_id === uid()))) : t === 'rules' ? db.rules : t === 'staff' ? db.staff.filter(r => r.user_id === uid()) : t === 'organizers' ? (isStaff() ? db.organizers : db.organizers.filter(r => r.id === uid())) : (isStaff() ? db.requests : db.requests.filter(r => r.organizer_id === uid()));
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
      if (name === 'notify') return { data: { sent: false }, error: null };
      if (name === 'tma') return { data: tma(body, uid()), error: null };
      if (name === 'portal') return { data: portal(body), error: null };
      return { data: null, error: { message: 'non-2xx', context: { json: async () => ({ error: 'Organizers join through our Telegram bot now.' }) } } };
    } },
    auth: {
      getSession: async () => ({ data: { session } }),
      signInWithPassword: async ({ email, password }) => { const u = db.users.find(x => x.email === email && x.password === password); if (!u) return { data: null, error: { message: 'Invalid login credentials' } }; session = { id: crypto.randomUUID(), user: { id: u.id, email, app_metadata: u.app_metadata || {} } }; listeners.forEach(l => l('SIGNED_IN', session)); return { data: { user: session.user, session }, error: null }; },
      verifyOtp: async ({ token_hash, type }) => { const id = type === 'email' && db.tokens && db.tokens[token_hash]; if (!id) return { data: { user: null, session: null }, error: { message: 'Email link is invalid or has expired' } }; delete db.tokens[token_hash]; const u = db.users.find(x => x.id === id); session = { id: crypto.randomUUID(), user: { id, email: u.email, app_metadata: u.app_metadata || {} } }; listeners.forEach(l => l('SIGNED_IN', session)); return { data: { session }, error: null }; },
      signOut: async () => { session = null; listeners.forEach(l => l('SIGNED_OUT', null)); return { error: null }; },
      onAuthStateChange: cb => { listeners.push(cb); return { data: { subscription: { unsubscribe() {} } } }; }
    }
  };
}

function open(url, db) {
  const html = fs.readFileSync(ROOT + 'index.html', 'utf8').replace(/<script[^>]*src=[^>]*><\/script>/g, '').replace(/<link[^>]+fonts[^>]*>/g, '');
  const vc = new VirtualConsole();
  const errors = [];
  vc.on('jsdomError', e => errors.push(e.message));
  vc.on('error', e => errors.push(String(e)));
  const dom = new JSDOM(html, { url, runScripts: 'outside-only', pretendToBeVisual: true, virtualConsole: vc });
  const w = dom.window;
  w.scrollTo = () => {}; w.print = () => { w.__printed = true; }; w.prompt = () => null;
  w.HTMLDialogElement.prototype.showModal = function () { this.open = true; setTimeout(() => { this.returnValue = 'ok'; this.open = false; this.dispatchEvent(new w.Event('close')); }, 5); };
  Object.defineProperty(w.navigator, 'clipboard', { value: { writeText: async t => { w.__clip = t; } } });
  w.supabase = { createClient: () => makeFake(db) };
  w.qrcode = qrlib;
  w.eval(fs.readFileSync(ROOT + 'config.js', 'utf8'));
  w.eval(fs.readFileSync(ROOT + 'i18n.js', 'utf8'));
  w.eval(fs.readFileSync(ROOT + 'app.js', 'utf8'));
  return { w, d: w.document, errors };
}
const txt = (d, s) => { const e = d.querySelector(s); return e ? e.textContent.replace(/\s+/g, ' ').trim() : null; };
const setv = (d, id, v) => { const e = d.getElementById(id); e.value = v; e.dispatchEvent(new e.ownerDocument.defaultView.Event('input', { bubbles: true })); };
const submit = (w, form, btn) => { if (btn && form.requestSubmit) form.requestSubmit(btn); else form.dispatchEvent(new w.Event('submit', { bubbles: true, cancelable: true })); };
const go = async (w, hash) => { w.location.hash = hash; await sleep(60); };


const vm = require('vm');
const ictx = { window: {} }; vm.runInNewContext(fs.readFileSync(ROOT + 'i18n.js', 'utf8'), ictx);
const KM = ictx.window.EP_KM;
const KDATE = ictx.window.EP_KM_DATE;
function openWith(url, db, { lang, navLang, before } = {}) {
  const html = fs.readFileSync(ROOT + 'index.html', 'utf8').replace(/<script[^>]*src=[^>]*><\/script>/g, '').replace(/<link[^>]+fonts[^>]*>/g, '');
  const vc = new VirtualConsole(); const errors = [];
  vc.on('jsdomError', e => errors.push(e.message)); vc.on('error', e => errors.push(String(e)));
  const dom = new JSDOM(html, { url, runScripts: 'outside-only', pretendToBeVisual: true, virtualConsole: vc });
  const w = dom.window;
  w.scrollTo = () => {}; w.print = () => { w.__printed = true; }; w.prompt = () => null;
  w.HTMLDialogElement.prototype.showModal = function () { this.open = true; w.__dlg = { t: w.document.getElementById('dlgT').textContent, ok: w.document.getElementById('dlgOk').textContent, no: this.querySelector('button[value=cancel]').textContent }; setTimeout(() => { this.returnValue = 'ok'; this.open = false; this.dispatchEvent(new w.Event('close')); }, 5); };
  Object.defineProperty(w.navigator, 'clipboard', { value: { writeText: async t => { w.__clip = t; } } });
  if (navLang) Object.defineProperty(w.navigator, 'language', { value: navLang });
  if (lang) w.localStorage.setItem('ep-lang', lang);
  if (before) before(w);
  w.supabase = { createClient: () => makeFake(db) }; w.qrcode = qrlib;
  w.eval(fs.readFileSync(ROOT + 'config.js', 'utf8'));
  w.eval(fs.readFileSync(ROOT + 'i18n.js', 'utf8'));
  w.eval(fs.readFileSync(ROOT + 'app.js', 'utf8'));
  return { w, d: w.document, errors };
}
const OK = /^(Grab|QR|CSV|PDF|MB|BookMe|Google|Maps|Telegram|Event|Partner|EN|English|http|https|yourname)$/;
function allowList(db, extra) {
  const a = [];
  db.organizers.forEach(o => a.push(o.org_name, o.contact_name, o.email, o.phone, o.telegram));
  db.requests.forEach(r => a.push(r.name, r.venue, r.code, r.decision_note, r.notes, r.proof_link));
  db.staff.forEach(s => a.push(s.display_name));
  return a.concat(extra || []).filter(Boolean).map(String).sort((x, y) => y.length - x.length);
}
function leftovers(d, allow) {
  const texts = [], tw = d.createTreeWalker(d.body, 4); let n;
  while ((n = tw.nextNode())) { const p = n.parentElement; if (p && p.closest('script,style,code,dialog:not([open])')) continue; texts.push(n.nodeValue); }
  d.querySelectorAll('[placeholder],[aria-label],[title],[data-l]').forEach(e => { if (e.closest('dialog:not([open])')) return; ['placeholder', 'aria-label', 'title', 'data-l'].forEach(a => { if (e.hasAttribute(a)) texts.push(e.getAttribute(a)); }); });
  const out = new Set();
  for (let t of texts) { for (const a of allow) t = t.split(a).join(' '); (t.match(/[A-Za-z]{2,}/g) || []).forEach(x => { if (!OK.test(x)) out.add(x); }); }
  return [...out];
}
// Opens the Mini App as a Telegram user, the way Telegram opens it.
function openTg(db, user, opts = {}) {
  const init = 'tg-init-' + user.id;
  (db.tgInit = db.tgInit || {})[init] = user;
  return openWith('https://event-partner.onrender.com/#tgWebAppData=x', db, Object.assign({}, opts, { before: x => fakeTelegram(x, init, user) }));
}
const clickLang = async (w, l) => { w.document.querySelector('#lang [data-lang="' + l + '"]').click(); await sleep(40); };

(async () => {
  const db = seed();
  db.requests.forEach(r => { if (r.decision_note === 'Approved') r.decision_note = 'អនុម័ត'; });
  db.app_settings = [{ key: 'bot_username', value: 'EventPartnerBot' }];
  const allow = () => allowList(db, ['Test KM Night', 'Please check the parking map.']);
  // Outside Telegram: the page that sends people to the bot.
  let { w, d, errors } = openWith('https://event-partner.onrender.com/', db);
  await sleep(80);
  check('starts in English', d.documentElement.lang === 'en' && txt(d, 'h1') === 'Ask Grab to support your event');
  check('switch has EN and Khmer buttons', d.querySelectorAll('#lang button').length === 2 && d.querySelector('#lang [data-lang=en]').getAttribute('aria-pressed') === 'true');
  check('signed-out bar stays empty', txt(d, '#who') === '');
  await clickLang(w, 'km');
  check('Khmer: page language is km', d.documentElement.lang === 'km');
  check('Khmer: title translated', txt(d, 'h1') === KM['Ask Grab to support your event'], txt(d, 'h1'));
  check('Khmer: choice saved', w.localStorage.getItem('ep-lang') === 'km');
  check('Khmer: button state', d.querySelector('#lang [data-lang=km]').getAttribute('aria-pressed') === 'true');
  let left = leftovers(d, allow()); check('Khmer page outside Telegram has no English left', !left.length && !!d.querySelector('.join a.btn'), left.join(' '));
  check('in Khmer, the bot link starts the bot in Khmer', d.querySelector('.join a.btn').getAttribute('href') === 'https://t.me/EventPartnerBot?start=km', d.querySelector('.join a.btn').getAttribute('href'));
  w.close();
  // A one-time link from the Khmer bot opens the page in Khmer. This one was used before.
  ({ w, d, errors } = openWith('https://event-partner.onrender.com/?once=used-code-0123456789abcdefgh&lang=km', db));
  await sleep(120);
  left = leftovers(d, allow()); check('Khmer note for a used one-time link has no English left', !left.length && !!d.querySelector('.once-bad') && d.documentElement.lang === 'km', left.join(' '));
  w.close();
  ({ w, d, errors } = openWith('https://event-partner.onrender.com/#signin', db, { lang: 'km' }));
  await sleep(120);
  left = leftovers(d, allow()); check('Khmer demo sign-in in a browser has no English left', !left.length && !!d.getElementById('fIn') && txt(d, 'h1') === KM['Sign in with a demo account'], left.join(' '));
  w.close();

  // The organizer, inside Telegram, in Khmer.
  ({ w, d, errors } = openTg(db, { id: 3201, first_name: 'Riverside', language_code: 'en' }, { lang: 'km' }));
  await sleep(150);
  await go(w, '#signin');
  setv(d, 'in-email', 'riverside@example.com');
  await clickLang(w, 'en'); await clickLang(w, 'km');
  check('Khmer: typed email kept after switch', d.getElementById('in-email').value === 'riverside@example.com');
  left = leftovers(d, allow()); check('Khmer sign-in page has no English left', !left.length && !!d.getElementById('fIn'), left.join(' '));
  setv(d, 'in-pw', 'wrong-password'); submit(w, d.getElementById('fIn')); await sleep(60);
  check('Khmer: wrong password message', txt(d, '#err') === KM['The email or password is not right.'], txt(d, '#err'));
  setv(d, 'in-pw', 'EventDemo-7419'); submit(w, d.getElementById('fIn')); await sleep(250);
  check('Khmer: organizer dashboard', txt(d, 'h1') === 'Riverside Live' && txt(d, 'h2') === KM['Your requests'], txt(d, 'h2'));
  check('Khmer: role chip', txt(d, '#who .chip') === KM['Organizer'], txt(d, '#who .chip'));
  check('Khmer: dates use Khmer month names', /[ក-៿]/.test(txt(d, '.card.req .stub')), txt(d, '.card.req .stub'));
  left = leftovers(d, allow()); check('Khmer organizer dashboard has no English left', !left.length, left.join(' '));
  await go(w, '#messages'); left = leftovers(d, allow()); check('Khmer organizer tab "messages" has no English left', !left.length, left.join(' '));
  const roofId = db.requests.find(r => r.name === 'Riverside Rooftop Session').id;
  await go(w, '#messages/' + roofId); left = leftovers(d, allow()); check('Khmer open chat has no English left', !left.length, left.join(' '));
  check('Khmer: open chat shows both messages', d.querySelectorAll('.bub').length === 2 && d.querySelectorAll('.bub.me').length === 1, d.querySelectorAll('.bub').length);
  await go(w, '#past'); left = leftovers(d, allow()); check('Khmer organizer tab "past" has no English left', !left.length, left.join(' '));
  await go(w, '');
  await go(w, '#new');
  setv(d, 'r-name', 'Test KM Night');
  await clickLang(w, 'en'); check('switch to English on the form keeps the name', d.getElementById('r-name').value === 'Test KM Night' && txt(d, 'h1') === 'Ask Grab to support your event');
  await clickLang(w, 'km'); check('switch back to Khmer keeps the name', d.getElementById('r-name').value === 'Test KM Night' && txt(d, '#live h2') === KM['Instant check'], txt(d, '#live h2'));
  left = leftovers(d, allow()); check('Khmer request form has no English left', !left.length, left.join(' '));
  await go(w, '#profile'); left = leftovers(d, allow()); check('Khmer profile page has no English left', !left.length, left.join(' '));
  const own = db.requests.find(r => r.organizer_id === db.organizers.find(o => o.email === 'riverside@example.com').id && r.status === 'submitted');
  await go(w, '#edit/' + own.id); left = leftovers(d, allow()); check('Khmer edit page has no English left', !left.length, left.join(' '));
  await go(w, '');
  d.querySelector('[data-withdraw]').click(); await sleep(60);
  check('Khmer: confirm dialog', w.__dlg && w.__dlg.t === KM['Withdraw this request?'] && w.__dlg.no === KM['Cancel'], JSON.stringify(w.__dlg));
  check('Khmer: toast after withdraw', txt(d, '#toast') === KM['Request withdrawn.'], txt(d, '#toast'));
  check('no script errors (Khmer organizer)', errors.length === 0, errors.join(' | '));
  w.close();

  // Grab staff, inside Telegram, in Khmer.
  ({ w, d, errors } = openTg(db, { id: 3202, first_name: 'Reviewer', language_code: 'en' }, { lang: 'km' }));
  await sleep(150);
  await go(w, '#signin');
  setv(d, 'in-email', 'reviewer@example.com'); setv(d, 'in-pw', 'EventDemo-7419'); submit(w, d.getElementById('fIn')); await sleep(250);
  check('Khmer: staff page', txt(d, 'h1') === KM['Partnership review'], txt(d, 'h1'));
  check('Khmer: staff header', txt(d, '.top .kpi span') === KM['budget for {month}'].replace('{month}', KDATE.months[new Date().getMonth()]), txt(d, '.top .kpi span'));
  for (const tab of ['queue', 'messages', 'all', 'organizers', 'results', 'budget', 'rules']) {
    await go(w, '#grab/' + tab);
    if (tab === 'all') { d.querySelector('.q .rbtn').click(); await sleep(20); }
    left = leftovers(d, allow()); check('Khmer staff tab "' + tab + '" has no English left', !left.length, left.join(' '));
  }
  await go(w, '#grab/queue');
  const f = d.querySelector('.qact'); f.elements.note.value = 'Please check the parking map.';
  await clickLang(w, 'en'); await clickLang(w, 'km');
  check('switching keeps a typed staff note', d.querySelector('.qact').elements.note.value === 'Please check the parking map.');
  const qf = d.querySelector('.qact'); qf.elements.note.value = '';
  qf.elements.reason.value = 'ចំណតងាយស្រួល ភ្ញៀវមិនត្រូវការជិះ។';
  submit(w, qf, qf.querySelector('button[value=decline]')); await sleep(120);
  check('Khmer: decline dialog', w.__dlg && w.__dlg.t === KM['Decline this request?'] && w.__dlg.ok === KM['Decline'], JSON.stringify(w.__dlg));
  check('Khmer: decline toast', txt(d, '#toast') === KM['Declined. The organizer keeps the free kit.'], txt(d, '#toast'));
  left = leftovers(d, allow()); check('Khmer staff page after a decision has no English left', !left.length, left.join(' '));
  d.getElementById('signout').click(); await sleep(200);
  check('Khmer: sign-out dialog', w.__dlg && w.__dlg.t === KM['Sign out?'] && w.__dlg.ok === KM['Sign out'], JSON.stringify(w.__dlg));
  left = leftovers(d, allow()); check('Khmer account list after a sign-out has no English left', !left.length && txt(d, 'h1') === KM['You are signed out'], left.join(' '));
  check('no script errors (Khmer run)', errors.length === 0, errors.join(' | '));

  w.close();

  // The Mini App in Khmer: Telegram set to Khmer, and no language picked here yet.
  ({ w, d, errors } = openTg(db, { id: 4242, first_name: 'សុខ', last_name: 'ដារា', language_code: 'km' }));
  await sleep(150);
  check('Khmer: the Mini App speaks the language Telegram uses', d.documentElement.lang === 'km' && txt(d, 'h1') === KM['Ask Grab to support your event'], txt(d, 'h1'));
  left = leftovers(d, allow()); check('Khmer Mini App sign-up form has no English left', !left.length && !!d.getElementById('fTg'), left.join(' '));
  await go(w, '#signin');
  left = leftovers(d, allow()); check('Khmer Mini App email sign-in has no English left', !left.length && !!d.getElementById('fIn'), left.join(' '));
  check('no script errors (Khmer Mini App)', errors.length === 0, errors.join(' | '));
  w.close();

  const ap = db.requests.find(r => r.status === 'approved' && r.event_date >= day(0));
  ({ w, d, errors } = openWith('https://event-partner.onrender.com/?ride=' + ap.code, db, { lang: 'km' }));
  await sleep(100);
  check('Khmer ride page', txt(d, 'h1') === ap.name && txt(d, '.offer .num').startsWith('បញ្ចុះ $'), txt(d, '.offer .num'));
  check('Khmer ride page has the switch and no account bar', d.querySelectorAll('#lang button').length === 2 && txt(d, '#who') === '');
  ({ w, d, errors } = openWith('https://event-partner.onrender.com/?ride=' + ap.code + '&poster=1', db, { lang: 'km' }));
  await sleep(100);
  left = leftovers(d, allow()); check('Khmer ride page with the poster button has no English left', !left.length && txt(d, '#ride-poster') === KM['Print poster'], left.join(' '));
  left = leftovers(d, allow()); check('Khmer ride page has no English left', !left.length, left.join(' '));
  await clickLang(w, 'en'); check('ride page switches to English', txt(d, '.offer .num') === '$1.50 off', txt(d, '.offer .num'));
  ({ w, d, errors } = openWith('https://event-partner.onrender.com/?ride=NOPE1234', db, { lang: 'km' })); await sleep(80);
  check('Khmer bad ride link', txt(d, 'h1') === KM['Link not found'], txt(d, 'h1'));
  ({ w, d, errors } = openWith('https://event-partner.onrender.com/', db, { navLang: 'km-KH' })); await sleep(80);
  check('phone set to Khmer starts in Khmer', d.documentElement.lang === 'km' && txt(d, 'h1') === KM['Ask Grab to support your event']);
  console.log(fails ? fails + ' FAILED' : 'ALL KHMER CHECKS PASSED');
  process.exitCode = fails ? 1 : 0;
})();
