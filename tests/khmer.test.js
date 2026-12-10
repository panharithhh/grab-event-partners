// Switches every screen to Khmer and fails if any English text is left, except names and data.
const { JSDOM, VirtualConsole } = require('jsdom');
const fs = require('fs');
const crypto = require('crypto');
const qrlib = require('qrcode-generator');
const { fakeTelegram } = require('./telegram-fake');
const { makeFake } = require('./fake-supabase');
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
// Open: the bot's menu button says Open in every language, so the Khmer text names it as it is.
const OK = /^(Grab|QR|CSV|PDF|MB|BookMe|Google|Maps|Telegram|Event|Partner|EN|English|Open|http|https|yourname)$/;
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
// Opens the Mini App as a Telegram user, the way Telegram opens it. opts.tg gets the fake Telegram.WebApp.
function openTg(db, user, opts = {}) {
  const init = 'tg-init-' + user.id;
  (db.tgInit = db.tgInit || {})[init] = user;
  return openWith('https://event-partner.onrender.com/#tgWebAppData=x', db, Object.assign({}, opts, { before: x => { const t = fakeTelegram(x, init, user); if (opts.tg) opts.tg(t); } }));
}
const clickLang = async (w, l) => { w.document.querySelector('#lang [data-lang="' + l + '"]').click(); await sleep(40); };


(async () => {
  const db = seed();
  db.requests.forEach(r => { if (r.decision_note === 'Approved') r.decision_note = 'អនុម័ត'; });
  db.app_settings = [{ key: 'bot_username', value: 'EventPartnerBot' }];
  const SITE = 'https://event-partner.onrender.com/';
  const allow = more => allowList(db, ['Test KM Night', 'Please check the parking map.', 'Event Partner team', SITE + '#grab'].concat(db.users.map(u => u.email), more || []));
  // Outside Telegram: the page that sends organizers to the bot.
  let { w, d, errors } = openWith(SITE, db);
  let tg = null;
  await sleep(80);
  check('starts in English', d.documentElement.lang === 'en' && txt(d, 'h1') === 'Ask Grab to support your event');
  check('switch has EN and Khmer buttons', d.querySelectorAll('#lang button').length === 2 && d.querySelector('#lang [data-lang=en]').getAttribute('aria-pressed') === 'true');
  check('signed-out bar stays empty', txt(d, '#who') === '');
  await clickLang(w, 'km');
  check('Khmer: page language is km', d.documentElement.lang === 'km');
  check('Khmer: title translated', txt(d, 'h1') === KM['Ask Grab to support your event'], txt(d, 'h1'));
  check('Khmer: choice saved', w.localStorage.getItem('ep-lang') === 'km');
  check('Khmer: button state', d.querySelector('#lang [data-lang=km]').getAttribute('aria-pressed') === 'true');
  let left = leftovers(d, allow()); check('Khmer first page has no English left', !left.length && !!d.querySelector('.join a.btn'), left.join(' '));
  check('in Khmer, the bot link starts the bot in Khmer', d.querySelector('.join a.btn').getAttribute('href') === 'https://t.me/EventPartnerBot?start=km', d.querySelector('.join a.btn').getAttribute('href'));
  w.close();
  // A one-time link from the Khmer bot opens the page in Khmer. This one was used before.
  ({ w, d, errors } = openWith(SITE + '?once=used-code-0123456789abcdefgh&lang=km', db));
  await sleep(120);
  left = leftovers(d, allow()); check('Khmer note for a used one-time link has no English left', !left.length && !!d.querySelector('.once-bad') && d.documentElement.lang === 'km', left.join(' '));
  w.close();

  // The organizer: the Mini App opens the website, in Khmer.
  const river = db.organizers.find(o => o.email === 'riverside@example.com');
  river.tg_chat_id = 3201;
  ({ w, d, errors } = openTg(db, { id: 3201, first_name: 'Riverside', language_code: 'en' }, { lang: 'km', tg: x => { tg = x; } }));
  await sleep(150);
  left = leftovers(d, allow()); check('Khmer Mini App has no English left', !left.length && !!d.getElementById('tg-open') && txt(d, 'h1') === KM['Open Event Partner'], left.join(' '));
  d.getElementById('tg-open').click(); await sleep(20);
  left = leftovers(d, allow()); check('Khmer Mini App after Open has no English left', !left.length && !!d.querySelector('.once-ok'), left.join(' '));
  check('the link opens the website in Khmer', /&lang=km$/.test(tg.opened || ''), tg.opened);
  w.close();
  ({ w, d, errors } = openWith(tg.opened, db));
  await sleep(200);
  check('Khmer: organizer dashboard', txt(d, 'h1') === 'Riverside Live' && txt(d, 'h2') === KM['Your requests'] && d.documentElement.lang === 'km', txt(d, 'h2'));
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
  const own = db.requests.find(r => r.organizer_id === river.id && r.status === 'submitted');
  await go(w, '#edit/' + own.id); left = leftovers(d, allow()); check('Khmer edit page has no English left', !left.length, left.join(' '));
  await go(w, '');
  d.querySelector('[data-withdraw]').click(); await sleep(60);
  check('Khmer: confirm dialog', w.__dlg && w.__dlg.t === KM['Withdraw this request?'] && w.__dlg.no === KM['Cancel'], JSON.stringify(w.__dlg));
  check('Khmer: toast after withdraw', txt(d, '#toast') === KM['Request withdrawn.'], txt(d, '#toast'));
  check('no script errors (Khmer organizer)', errors.length === 0, errors.join(' | '));
  w.close();
  // Switch account in the Mini App: the accounts to choose from, in Khmer.
  ({ w, d, errors } = openTg(db, { id: 3201, first_name: 'Riverside', language_code: 'en' }, { lang: 'km' }));
  await sleep(150);
  d.getElementById('tg-switch').click(); await sleep(200);
  left = leftovers(d, allow()); check('Khmer account list after a sign-out has no English left', !left.length && txt(d, 'h1') === KM['You are signed out'], left.join(' '));
  w.close();

  // Grab staff sign in on the website, in Khmer.
  ({ w, d, errors } = openWith(SITE + '#grab', db, { lang: 'km' }));
  await sleep(120);
  left = leftovers(d, allow()); check('Khmer sign-in page has no English left', !left.length && !!d.getElementById('fIn') && txt(d, 'h1') === KM['Sign in'], left.join(' '));
  setv(d, 'in-email', 'reviewer@example.com');
  await clickLang(w, 'en'); await clickLang(w, 'km');
  check('Khmer: typed email kept after switch', d.getElementById('in-email').value === 'reviewer@example.com');
  setv(d, 'in-pw', 'wrong-password'); submit(w, d.getElementById('fIn')); await sleep(60);
  check('Khmer: wrong password message', txt(d, '#err') === KM['The email or password is not right.'], txt(d, '#err'));
  setv(d, 'in-pw', 'EventDemo-7419'); submit(w, d.getElementById('fIn')); await sleep(250);
  check('Khmer: staff page', txt(d, 'h1') === KM['Partnership review'], txt(d, 'h1'));
  check('Khmer: staff header', txt(d, '.top .kpi span') === KM['budget for {month}'].replace('{month}', KDATE.months[new Date().getMonth()]), txt(d, '.top .kpi span'));
  for (const tab of ['queue', 'messages', 'all', 'organizers', 'results', 'budget', 'rules', 'history']) {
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
  await go(w, '#grab/organizers');
  d.querySelector('[data-verify]').click(); await sleep(150);
  await go(w, '#grab/rules');
  d.getElementById('fRules').elements.review_line.value = '70';
  submit(w, d.getElementById('fRules')); await sleep(200);
  await go(w, '#grab/history');
  check('Khmer: the history has the decision, the verification and the rule change', d.querySelectorAll('.alog li').length === 3 && txt(d, '.aday') === KM['Today'], d.querySelectorAll('.alog li').length);
  check('Khmer: the decision in the history', [...d.querySelectorAll('.alog li')].some(li => li.textContent.includes(KM['{who} declined {what}'].replace('{who}', 'Grab partnerships reviewer').replace('{what}', ''))), txt(d, '.alog'));
  left = leftovers(d, allow()); check('Khmer history has no English left', !left.length, left.join(' '));
  d.getElementById('signout').click(); await sleep(200);
  check('Khmer: sign-out dialog', w.__dlg && w.__dlg.t === KM['Sign out?'] && w.__dlg.ok === KM['Sign out'], JSON.stringify(w.__dlg));
  left = leftovers(d, allow()); check('Khmer first page after a sign-out has no English left', !left.length && !!d.querySelector('.join a.btn'), left.join(' '));
  check('no script errors (Khmer staff)', errors.length === 0, errors.join(' | '));
  w.close();

  // Someone new, with Telegram set to Khmer: the Mini App and the sign-up page on the website.
  ({ w, d, errors } = openTg(db, { id: 4242, first_name: 'សុខ', last_name: 'ដារា', language_code: 'km' }, { tg: x => { tg = x; } }));
  await sleep(150);
  check('Khmer: the Mini App speaks the language Telegram uses', d.documentElement.lang === 'km' && txt(d, 'h1') === KM['Ask Grab to support your event'], txt(d, 'h1'));
  left = leftovers(d, allow()); check('Khmer Mini App for someone new has no English left', !left.length && txt(d, '#tg-open') === KM['Set up my account'], left.join(' '));
  d.getElementById('tg-open').click(); await sleep(20);
  w.close();
  ({ w, d, errors } = openWith(tg.opened, db));
  await sleep(150);
  check('Khmer: the sign-up form opens in Khmer with the Telegram name', !!d.getElementById('fJoin') && d.getElementById('j-name').value === 'សុខ ដារា' && d.documentElement.lang === 'km', d.getElementById('j-name') && d.getElementById('j-name').value);
  left = leftovers(d, allow()); check('Khmer sign-up form has no English left', !left.length, left.join(' '));
  submit(w, d.getElementById('fJoin')); await sleep(60);
  check('Khmer: the sign-up form asks for the organization', txt(d, '#err') === KM['Enter the name of your organization.'], txt(d, '#err'));
  setv(d, 'j-org', 'ក្រុមសុខដារា'); setv(d, 'j-phone', '012 345 678'); submit(w, d.getElementById('fJoin')); await sleep(250);
  check('Khmer: after sign-up, the organizer page', txt(d, 'h1') === 'ក្រុមសុខដារា' && txt(d, '#toast') === KM['Welcome. Your organizer account is ready.'], txt(d, 'h1'));
  left = leftovers(d, allow()); check('Khmer page after sign-up has no English left', !left.length, left.join(' '));
  check('no script errors (Khmer sign-up)', errors.length === 0, errors.join(' | '));
  w.close();

  // The Admin page in Khmer.
  db.users.push({ id: crypto.randomUUID(), email: 'admin@example.com', password: 'Admin-pass-1', app_metadata: { admin: true }, user_metadata: { name: 'Event Partner team' } });
  ({ w, d, errors } = openWith(SITE + '#admin', db, { lang: 'km' }));
  await sleep(120);
  setv(d, 'in-email', 'admin@example.com'); setv(d, 'in-pw', 'Admin-pass-1'); submit(w, d.getElementById('fIn')); await sleep(250);
  check('Khmer: the Admin page', txt(d, '#who .chip') === KM['Admin'] && !!d.getElementById('fAdd'), txt(d, '#who'));
  left = leftovers(d, allow()); check('Khmer Admin page has no English left', !left.length, left.join(' '));
  setv(d, 'a-name', 'សុខា'); setv(d, 'a-email', 'sokha@grab.example'); d.getElementById('a-gen').click();
  const pw = d.getElementById('a-pw').value;
  submit(w, d.getElementById('fAdd')); await sleep(200);
  check('Khmer: the new account and its sign-in details', txt(d, '.made h3') === KM['Account added. Send these to {n}:'].replace('{n}', 'សុខា') && txt(d, '#toast') === KM['Grab account added.'], txt(d, '.made h3'));
  left = leftovers(d, allow([pw])); check('Khmer Admin page with the sign-in details has no English left', !left.length, left.join(' '));
  d.getElementById('made-copy').click(); await sleep(30);
  check('Khmer: the copied sign-in details are in Khmer', (w.__clip || '').startsWith(KM['Event Partner sign-in for Grab staff'] + '\n' + KM['Sign-in page'] + ': '), w.__clip);
  const sokha = db.users.find(u => u.email === 'sokha@grab.example');
  d.querySelector('[data-acc-off="' + sokha.id + '"]').click(); await sleep(200);
  check('Khmer: the turn-off dialog', w.__dlg && w.__dlg.t === KM['Turn off {n}?'].replace('{n}', 'សុខា') && w.__dlg.ok === KM['Turn off'], JSON.stringify(w.__dlg));
  left = leftovers(d, allow([pw])); check('Khmer Admin page after a change has no English left', !left.length, left.join(' '));
  await go(w, '#admin/history'); left = leftovers(d, allow()); check('Khmer admin history has no English left', !left.length && d.querySelectorAll('.alog li').length >= 5, left.join(' '));
  await go(w, '#admin/password'); left = leftovers(d, allow()); check('Khmer password page has no English left', !left.length && !!d.getElementById('fPw'), left.join(' '));
  check('no script errors (Khmer Admin page)', errors.length === 0, errors.join(' | '));
  w.close();
  // A turned-off account, in Khmer.
  ({ w, d, errors } = openWith(SITE + '#grab', db, { lang: 'km' }));
  await sleep(120);
  setv(d, 'in-email', 'sokha@grab.example'); setv(d, 'in-pw', pw); submit(w, d.getElementById('fIn')); await sleep(200);
  check('Khmer: a turned-off account can not sign in', txt(d, '#err') === KM['This Grab account is turned off. Ask the Event Partner team to turn it on.'], txt(d, '#err'));
  w.close();

  const ap = db.requests.find(r => r.status === 'approved' && r.event_date >= day(0));
  ({ w, d, errors } = openWith(SITE + '?ride=' + ap.code, db, { lang: 'km' }));
  await sleep(100);
  check('Khmer ride page', txt(d, 'h1') === ap.name && txt(d, '.offer .num').startsWith('បញ្ចុះ $'), txt(d, '.offer .num'));
  check('Khmer ride page has the switch and no account bar', d.querySelectorAll('#lang button').length === 2 && txt(d, '#who') === '');
  ({ w, d, errors } = openWith(SITE + '?ride=' + ap.code + '&poster=1', db, { lang: 'km' }));
  await sleep(100);
  left = leftovers(d, allow()); check('Khmer ride page with the poster button has no English left', !left.length && txt(d, '#ride-poster') === KM['Print poster'], left.join(' '));
  left = leftovers(d, allow()); check('Khmer ride page has no English left', !left.length, left.join(' '));
  await clickLang(w, 'en'); check('ride page switches to English', txt(d, '.offer .num') === '$1.50 off', txt(d, '.offer .num'));
  ({ w, d, errors } = openWith(SITE + '?ride=NOPE1234', db, { lang: 'km' })); await sleep(80);
  check('Khmer bad ride link', txt(d, 'h1') === KM['Link not found'], txt(d, 'h1'));
  ({ w, d, errors } = openWith(SITE, db, { navLang: 'km-KH' })); await sleep(80);
  check('phone set to Khmer starts in Khmer', d.documentElement.lang === 'km' && txt(d, 'h1') === KM['Ask Grab to support your event']);
  console.log(fails ? fails + ' FAILED' : 'ALL KHMER CHECKS PASSED');
  process.exitCode = fails ? 1 : 0;
})();
