// Runs the whole app in a fake browser (jsdom) against a fake Supabase backend. English screens and every flow.
const { JSDOM, VirtualConsole } = require('jsdom');
const fs = require('fs');
const crypto = require('crypto');
const qrlib = require('qrcode-generator');
const { botLink, botJoin, portalFake } = require('./functions-fake');
const { makeFake } = require('./fake-supabase');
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
  const staffId = add('reviewer@example.com'); db.staff.push({ user_id: staffId, display_name: 'Grab partnerships reviewer', tg_user_id: 555 });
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
  // The budget is per month of the event, so the events that share the budget sit in one month, two months ahead.
  const inM2 = n => { const t = new Date(); const a = new Date(t.getFullYear(), t.getMonth(), t.getDate()), b = new Date(t.getFullYear(), t.getMonth() + 2, n); return Math.round((b - a) / 864e5); };
  R('tech','Campus Tech Fair',0,inM2(2),'Campus Hall A',true,false,3000,5,4,3,1,5,[0,1,2],[0,1,2,3],300,false,'approved','Approved',975,null,null,null);
  R('river','Riverside Concert Night',1,inM2(12),'Riverside Park stage',true,false,6000,4,4,3,2,5,[0,2],[0,1],0,true,'submitted','',null,null,null,null);
  db.requests[db.requests.length - 1].travel_note = 'The last bus leaves before the show ends.';
  db.requests[db.requests.length - 1].brand_note = 'Packages: Gold ($900) | Silver ($400)\n- Booth on the main walking path: Gold\n- Stage slot or mention: Gold, Silver';
  Object.assign(db.requests[db.requests.length - 1], { doc_path: 'org/concert-plan.pdf', doc_name: 'Concert plan.pdf' });
  R('eng','English Speech Final',0,inM2(5),'Youth Center',true,false,1200,5,5,2,0,4,[1,2],[1,3],0,false,'info','Please share your registration list.',null,null,null,null);
  R('market','City Food and Craft Market',4,inM2(8),'Old market square',true,false,5000,3,2,2,1,1,[0,2,3],[1,2],150,false,'submitted','',null,null,null,null);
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
  w.HTMLDialogElement.prototype.showModal = function () { this.open = true; if (this.id !== 'dlg') return; w.__dlg = { t: w.document.getElementById('dlgT').textContent, b: w.document.getElementById('dlgB').textContent }; setTimeout(() => { this.returnValue = 'ok'; this.open = false; this.dispatchEvent(new w.Event('close')); }, 5); };
  Object.defineProperty(w.navigator, 'clipboard', { value: { writeText: async t => { w.__clip = t; } } });
  w.supabase = { createClient: () => makeFake(db) };
  w.qrcode = qrlib;
  if (before) before(w);
  w.eval(fs.readFileSync(ROOT + 'config.js', 'utf8'));
  w.eval(fs.readFileSync(ROOT + 'i18n.js', 'utf8'));
  w.eval(fs.readFileSync(ROOT + 'app.js', 'utf8'));
  return { w, d: w.document, errors };
}
const SITE = 'https://event-partner.onrender.com/';
const txt = (d, s) => { const e = d.querySelector(s); return e ? e.textContent.replace(/\s+/g, ' ').trim() : null; };
// Fills a small, complete offer: one shared benefit, a Gold package with a usage estimate, and ride discounts.
const fillOffer = (d, w) => {
  const ch = e => e.dispatchEvent(new w.Event('change', { bubbles: true }));
  const inp = (id, v) => { const e = d.getElementById(id); e.value = v; e.dispatchEvent(new w.Event('input', { bubbles: true })); };
  inp('sh-0', 'More guests try Grab.');
  const pid = d.querySelector('#r-packs .pack').dataset.id, sid = d.querySelector('#r-support .support').dataset.id;
  const tier = d.getElementById(pid + '-tier'); tier.value = 'gold'; ch(tier);
  inp(pid + '-value', '500');
  const u = d.getElementById(pid + '-b-usage'); u.checked = true; ch(u);
  inp(pid + '-b-usage-pct', '20');
  for (const k of ['stage', 'logo']) { const c = d.getElementById(pid + '-b-' + k); c.checked = true; ch(c); inp(pid + '-b-' + k + '-text', 'Named on stage and on posters.'); }
  const r = d.getElementById(sid + '-t-rides'); r.checked = true; ch(r);
  const no = d.getElementById(sid + '-alt-no'); no.checked = true; ch(no);
};
const setv = (d, id, v) => { const e = d.getElementById(id); e.value = v; e.dispatchEvent(new e.ownerDocument.defaultView.Event('input', { bubbles: true })); };
const submit = (w, form, btn) => { if (btn && form.requestSubmit) form.requestSubmit(btn); else form.dispatchEvent(new w.Event('submit', { bubbles: true, cancelable: true })); };
const go = async (w, hash) => { w.location.hash = hash; await sleep(60); };
const signIn = async (w, d, email, pw) => { setv(d, 'in-email', email); setv(d, 'in-pw', pw); submit(w, d.getElementById('fIn')); await sleep(250); };
const rowsOf = d => [...d.querySelectorAll('.alog li')].map(li => li.textContent.replace(/\s+/g, ' ').trim());

(async () => {
  const db = seed();
  db.app_settings = [{ key: 'bot_username', value: 'EventPartnerBot' }];
  // In a normal browser, organizers are sent to the Telegram bot, and Grab staff sign in on the website.
  let { w, d, errors } = open(SITE, db);
  await sleep(80);
  check('the website on its own shows only the log-in form, and sign-up goes through the Telegram bot', txt(d, 'h1') === 'Ask Grab to support your event' && !d.getElementById('fUp') && !d.querySelector('.authtabs') && !!d.getElementById('fSi') && (d.getElementById('tgSignup') || {}).href === 'https://t.me/EventPartnerBot', (d.getElementById('tgSignup') || {}).href);
  check('a sign-up without the bot link is refused by the server', portalFake(db)({ action: 'signup', org_name: 'No Link Club', contact_name: 'Dara', phone: '012 333 444', email: 'nolink@example.com', password: 'no-link-2027' }).state === 'nolink' && !db.users.some(u => u.email === 'nolink@example.com'));
  w.close();
  // The bot's Open Event Partner link (?bind=): Sign up and Log in tabs, Sign up open.
  const B1 = 'B'.repeat(42) + '1', B2 = 'B'.repeat(42) + '2';
  ({ w, d, errors } = open(SITE + '?bind=' + B1, db)); await sleep(150);
  check('the bot link opens Sign up and Log in tabs, Sign up open', [...d.querySelectorAll('.authtabs [role=tab]')].map(b => b.textContent + ':' + b.getAttribute('aria-selected')).join() === 'Sign up:true,Log in:false' && d.querySelector('[data-pane="in"]').hidden && !!d.getElementById('fUp'));
  d.querySelector('[data-authtab="in"]').click(); await sleep(10);
  check('the Log in tab shows the log-in form and hides the sign-up form', !d.querySelector('[data-pane="in"]').hidden && d.querySelector('[data-pane="up"]').hidden && !!d.getElementById('fSi') && d.querySelector('[data-authtab="in"]').getAttribute('aria-selected') === 'true');
  d.querySelector('[data-authtab="up"]').click(); await sleep(10);
  // Sign-up: a missing detail is named, then the account is made, linked to the Telegram, and opens.
  const up = (o, n, ph, e, pw) => { setv(d, 'up-org', o); setv(d, 'up-name', n); setv(d, 'up-phone', ph); setv(d, 'up-email', e); setv(d, 'up-pw', pw); submit(w, d.getElementById('fUp')); };
  up('Web Club', 'Dara', '012 333 444', 'webclub@example.com', 'short'); await sleep(60);
  check('sign-up asks for a longer password', txt(d, '#up-err') === 'Use at least 8 characters for the password.' && !db.users.some(u => u.email === 'webclub@example.com'), txt(d, '#up-err'));
  up('Web Club', 'Dara', '012 333 444', 'WebClub@example.com', 'web-club-2027'); await sleep(300);
  const webOrg = db.organizers.find(o => o.email === 'webclub@example.com');
  check('sign-up makes the organizer account, linked to the Telegram', !!webOrg && webOrg.org_name === 'Web Club' && webOrg.phone === '012 333 444' && !webOrg.verified && webOrg.tg_chat_id === 777);
  check('sign-up opens the organizer home, signed in, and says Telegram is connected', txt(d, '#who').includes('Web Club') && !d.getElementById('fUp') && txt(d, '#toast').startsWith('Telegram is connected to this account') && !/bind=/.test(w.location.href), txt(d, '#toast'));
  d.getElementById('signout').click(); await sleep(150);
  check('after sign-out the first page shows only the log-in form', !!d.getElementById('fSi') && !d.getElementById('fUp') && !d.querySelector('.authtabs'));
  setv(d, 'si-email', 'webclub@example.com'); setv(d, 'si-pw', 'wrong-pass'); submit(w, d.getElementById('fSi')); await sleep(200);
  check('the log-in form says when the password is wrong', txt(d, '#si-err') === 'The email or password is not right.', txt(d, '#si-err'));
  setv(d, 'si-pw', 'web-club-2027'); submit(w, d.getElementById('fSi')); await sleep(250);
  check('the organizer logs in again on the website', txt(d, '#who').includes('Web Club'), txt(d, '#who'));
  d.getElementById('signout').click(); await sleep(150);
  w.close();
  ({ w, d, errors } = open(SITE + '?bind=' + B1, db)); await sleep(150);
  check('the bot link does not open a second time', !d.getElementById('fUp') && !d.getElementById('fSi') && !!d.getElementById('newLink'));
  w.close();
  // A second link: the email already has an account, so sign-up says to log in, and the link still works for that.
  ({ w, d, errors } = open(SITE + '?bind=' + B2, db)); await sleep(150);
  up('Web Club 2', 'Dara', '012 333 444', 'webclub@example.com', 'web-club-2027'); await sleep(200);
  check('sign-up with a used email says to sign in', txt(d, '#up-err') === 'This email already has an account. Sign in instead.' && db.organizers.filter(o => o.email === 'webclub@example.com').length === 1, txt(d, '#up-err'));
  d.querySelector('[data-authtab="in"]').click(); await sleep(10);
  webOrg.tg_chat_id = null;
  setv(d, 'si-email', 'webclub@example.com'); setv(d, 'si-pw', 'web-club-2027'); submit(w, d.getElementById('fSi')); await sleep(400);
  check('logging in with the link links that account to the Telegram', webOrg.tg_chat_id === 777 && txt(d, '#toast').startsWith('Telegram is connected to this account'), txt(d, '#toast'));
  d.getElementById('signout').click(); await sleep(150);
  await go(w, '#signin');
  check('#signin in a browser is the sign-in for Grab staff, the team and the demo accounts', txt(d, 'h1') === 'Sign in' && !!d.getElementById('fIn') && txt(d, '.lede').startsWith('Sign in with your email and password.'), txt(d, 'h1'));
  await go(w, '#grab/queue');
  check('a link to a staff page shows the sign-in in a browser', !!d.getElementById('fIn') && !d.querySelector('.tabs'));
  await go(w, '#admin');
  check('#admin shows the sign-in in a browser', !!d.getElementById('fIn') && !d.querySelector('.tabs'));
  await go(w, '#new');
  check('a link to an organizer page shows the first page in a browser', !!d.querySelector('.join #fSi') && !d.getElementById('fIn') && !d.querySelector('.tabs'));
  check('no script errors outside Telegram', errors.length === 0, errors.join(' || '));
  w.close();
  db.presetSession = { id: crypto.randomUUID(), user: { id: db.staff[0].user_id, email: 'reviewer@example.com' } };
  // The bot's "Add another account": the site starts signed out, and the new account is linked to that Telegram.
  ({ w, d, errors } = open(SITE + '?bind=' + 'B'.repeat(43), db)); await sleep(150);
  check('Add another account starts on the first page with a note', !d.querySelector('.bindnote') && !!d.getElementById('fUp') && /bind=/.test(w.location.href), w.location.href);
  setv(d, 'up-org', 'Bind Club'); setv(d, 'up-name', 'Sok'); setv(d, 'up-phone', '012 444 555'); setv(d, 'up-email', 'bind@example.com'); setv(d, 'up-pw', 'bind-club-2027');
  submit(w, d.getElementById('fUp')); await sleep(400);
  check('after sign-up, the account is linked to the Telegram', db.organizers.find(o => o.email === 'bind@example.com').tg_chat_id === 777 && txt(d, '#toast').startsWith('Telegram is connected to this account'), txt(d, '#toast'));
  d.getElementById('signout').click(); await sleep(150);
  ({ w, d, errors } = open(SITE + '?p=an-old-browser-link', db));
  await sleep(80);
  check('an old session that this browser did not mark does not open the app', !!d.querySelector('.join #fSi') && !d.querySelector('.tabs') && txt(d, '#who') === '', txt(d, 'h1'));
  w.close();
  db.presetSession = { id: crypto.randomUUID(), user: { id: db.staff[0].user_id, email: 'reviewer@example.com' } };
  ({ w, d, errors } = open(SITE + '#grab/queue', db));
  await sleep(80);
  check('an old staff session asks to sign in again on the website', !!d.getElementById('fIn') && !d.querySelector('.tabs') && txt(d, '#who') === '', txt(d, 'h1'));
  w.close();

  // The bot's /link: a one-time link opens the app in a normal browser, for example on a computer.
  const LINK = 'once-staff-code-0123456789abcdef', OLD_LINK = 'once-old-code-0123456789abcdefgh';
  db.onceLinks = { [LINK]: { user: db.staff[0].user_id, expires: Date.now() + 15 * 60000 }, [OLD_LINK]: { user: db.staff[0].user_id, expires: Date.now() - 1000 } };
  ({ w, d, errors } = open(SITE + '?once=' + LINK, db));
  await sleep(150);
  check('a one-time link opens the app in a browser', txt(d, 'h1') === 'Partnership review' && !!d.querySelector('.tabs'), txt(d, 'h1'));
  check('the one-time code leaves the address at once', !/once/.test(w.location.href), w.location.href);
  check('the bar has a Sign out button in a browser', !!d.getElementById('signout') && txt(d, '#who').includes('Grab staff'), txt(d, '#who'));
  await go(w, '#grab/organizers');
  check('the whole app works in that browser', !!d.querySelector('.tabs a[aria-current="page"][href="#grab/organizers"]'));
  d.getElementById('signout').click(); await sleep(120);
  check('Sign out in a browser goes back to the first page', !!d.querySelector('.join #fSi') && txt(d, '#who') === '' && !d.querySelector('.tabs') && w.localStorage.getItem('ep-once') === null, txt(d, 'h1'));
  check('no script errors with a one-time link', errors.length === 0, errors.join(' || '));
  w.close();
  ({ w, d, errors } = open(SITE + '?once=' + LINK, db));
  await sleep(150);
  check('a one-time link works only once', !d.querySelector('.tabs') && (txt(d, '.once-bad') || '').startsWith('This sign-in link no longer works.'), txt(d, '.once-bad'));
  check('a used sign-in link shows only the notice and a new-link button, no forms', !d.getElementById('fUp') && !d.getElementById('fSi') && !d.querySelector('.authtabs') && txt(d, '#newLink') === 'Get a new link in Telegram');
  w.close();
  ({ w, d, errors } = open(SITE + '?once=' + OLD_LINK, db));
  await sleep(150);
  check('a one-time link stops working after 15 minutes', !d.querySelector('.tabs') && !!d.querySelector('.once-bad'));
  w.close();
  db.presetSession = { id: crypto.randomUUID(), user: { id: db.staff[0].user_id, email: 'reviewer@example.com' } };
  ({ w, d, errors } = open(SITE, db, x => x.localStorage.setItem('ep-once', db.staff[0].user_id)));
  await sleep(150);
  check('the browser stays signed in after a one-time link, until Sign out', txt(d, 'h1') === 'Partnership review', txt(d, 'h1'));
  w.close();

  // The bot's Open button is a one-time link to the website, signed in. Telegram opens it in its own browser.
  const river = db.organizers.find(o => o.email === 'riverside@example.com');
  river.tg_chat_id = 3101;
  const riverLink = SITE + '?once=' + botLink(db, river.id);
  const riverLink2 = SITE + '?once=' + botLink(db, river.id);
  ({ w, d, errors } = open(riverLink, db));
  await sleep(150);
  check('a newer link stops the older one', !!d.querySelector('.once-bad') && !d.querySelector('.tabs'), txt(d, '.once-bad'));
  w.close();

  // The organizer works on the website.
  ({ w, d, errors } = open(riverLink2, db));
  await sleep(200);
  check('the link opens the organizer account, signed in', txt(d, 'h1') === 'Riverside Live' && w.location.href === SITE, txt(d, 'h1'));
  check('top bar shows organizer role', txt(d, '#who').includes('Organizer'), txt(d, '#who'));
  const cards = [...d.querySelectorAll('.card.req')];
  check('home shows tabs, not the how-it-works steps', [...d.querySelectorAll('.tabs a')].map(a => a.textContent).join(',') === 'Your requests,Messages,Past events' && !d.querySelector('.flow'), [...d.querySelectorAll('.tabs a')].map(a => a.textContent).join(','));
  check('home lists only the open request', cards.length === 1, cards.length);
  check('concert is in Grab review', cards[0].querySelector('.chip').textContent === 'In Grab review' && cards[0].textContent.includes('#' + db.requests.find(r => r.name === 'Riverside Concert Night').code), cards[0].querySelector('.chip').textContent);
  check('the request has no ride link or QR code box', !cards[0].querySelector('.kit') && !cards[0].querySelector('[data-poster]'));
  check('no chat on a request Grab has not approved', !cards[0].querySelector('.chat') && !cards[0].querySelector('a[href^="#messages"]'));
  await go(w, '#past');
  check('past tab shows results', txt(d, '.res') !== null && txt(d, '.res').includes('62'), txt(d, '.res'));
  check('organizer sees no score or points', !/score|points/i.test(cards[0].textContent + ' ' + txt(d, '#app .cards')), txt(d, '.card.req .level'));
  await go(w, '#messages');
  check('the organizer has one chat with Grab, open at once', d.querySelectorAll('.tg-item').length === 1 && txt(d, '.tg-item .tg-name') === 'Grab' && txt(d, 'main h2') === 'Messages' && !!d.querySelector('[data-thread="' + river.id + '"]'), d.querySelectorAll('.tg-item').length);
  await go(w, '#new');
  check('new request form opens', !!d.getElementById('fReq') && !!d.querySelector('#live .ticket.mini'), txt(d, '#live'));
  check('a new request starts empty, with grey hints', d.getElementById('r-type').value === '' && d.getElementById('r-date').value === '' && d.getElementById('r-people').value === '' && !d.querySelector('#r-aud input:checked') && d.getElementById('r-type').classList.contains('unset') && d.getElementById('r-date').classList.contains('unset'), [d.getElementById('r-type').value, d.getElementById('r-date').value, d.getElementById('r-people').value, d.querySelectorAll('#r-aud input:checked').length, d.querySelectorAll('#r-ages input:checked').length, d.getElementById('r-type').className].join('/'));
  submit(w, d.getElementById('fReq')); await sleep(60);
  setv(d, 'r-name', 'Test Film Night'); submit(w, d.getElementById('fReq')); await sleep(60);
  check('the event type is required', txt(d, '#err') === 'Choose the event type.' || txt(d, '.ferr') === 'Choose the event type.', txt(d, '#err'));
  setv(d, 'r-rival', '0');
  setv(d, 'r-type', '0'); setv(d, 'r-date', new Date(Date.now() + 42 * 864e5).toISOString().slice(0, 10));
  d.querySelector('#r-aud input[value="1"]').checked = true;
  setv(d, 'r-name', 'Test Film Night'); setv(d, 'r-start', '18:00'); setv(d, 'r-park', '3');
  d.querySelector('#r-travel input[value="1"]').checked = true;
  setv(d, 'r-arrival', '0'); d.getElementById('r-arrival').dispatchEvent(new w.Event('change', { bubbles: true }));
  check('arrival time starts as the event start time', d.getElementById('r-arrival-at').value === '18:00', d.getElementById('r-arrival-at').value);
  setv(d, 'r-departure', '2'); d.getElementById('r-departure').dispatchEvent(new w.Event('change', { bubbles: true }));
  d.querySelector('#r-departure-times input').value = '21:00'; d.querySelector('[data-addtime="r-departure-times"]').click();
  check('add another time adds a time box', d.querySelectorAll('#r-departure-times input').length === 2);
  d.querySelectorAll('#r-departure-times input')[1].value = '22:30';
  setv(d, 'r-pudo', '1'); setv(d, 'r-endt', '22:30'); setv(d, 'r-venue', 'Cinema hall'); setv(d, 'r-city', 'Phnom Penh'); setv(d, 'r-people', '2000');
  const heads = [...d.querySelectorAll('#fReq .formsec h2')].map(x => x.textContent);
  check('the form has sections 1 to 6 in order, without the old offer boxes, and no points', heads.slice(1, 6).join(' | ') === 'Who comes to your event | How guests get there | Shared goals and expected outcomes | Your offer to Grab | Support requested from Grab' && !d.getElementById('r-vis') && !d.getElementById('r-reach') && !d.getElementById('r-booth') && !d.getElementById('r-img') && !/points|\+\d/.test(d.getElementById('fReq').textContent), heads.join(' | '));
  const ch = e => e.dispatchEvent(new w.Event('change', { bubbles: true }));
  const tick = id => { const e = d.getElementById(id); e.checked = !e.checked; ch(e); };
  const pickV = (id, v) => { const e = d.getElementById(id); e.value = v; ch(e); };
  const packIds = () => [...d.querySelectorAll('#r-packs .pack')].map(a => a.dataset.id);
  const supIds = () => [...d.querySelectorAll('#r-support .support')].map(a => a.dataset.id);
  const tryOffer = async () => { submit(w, d.getElementById('fReq')); await sleep(60); return txt(d, '#err'); };
  Object.defineProperty(d.getElementById('r-doc'), 'files', { value: [new w.File(['%PDF-1.4'], 'film-night-plan.pdf', { type: 'application/pdf' })] });
  // 4. Shared benefits: one row to start, rows can be added and removed, and one always stays.
  check('one shared-benefit row to start, with no Remove', d.querySelectorAll('#r-shared textarea').length === 1 && !d.querySelector('[data-del-shared]') && d.getElementById('sh-0').placeholder === 'Describe a shared benefit or expected outcome.');
  check('a blank shared benefit is refused, under its box', (await tryOffer()) === 'Describe at least one shared benefit.' && txt(d, '#r-shared-f .ferr') === 'Describe at least one shared benefit.', txt(d, '#err'));
  setv(d, 'sh-0', 'More students try Grab.');
  d.querySelector('[data-add-shared]').click(); await sleep(10);
  setv(d, 'sh-1', 'Grab gets new riders.');
  check('+ Add another shared benefit adds a row, and each row can be removed', d.querySelectorAll('#r-shared textarea').length === 2 && d.querySelectorAll('[data-del-shared]').length === 2);
  d.querySelector('[data-del-shared="1"]').click(); await sleep(10);
  check('removing a row keeps the others as typed', d.querySelectorAll('#r-shared textarea').length === 1 && d.getElementById('sh-0').value === 'More students try Grab.' && !d.querySelector('[data-del-shared]'));
  // 5. Packages: Package 1 to start, no tier chosen, a blank value, and In-kind only.
  const p1 = packIds()[0];
  check('Package 1 starts with no tier, a blank value and In-kind only', packIds().length === 1 && d.getElementById(p1 + '-tier').value === '' && d.getElementById(p1 + '-tier').options[0].textContent === 'Choose a tier' && d.getElementById(p1 + '-value').value === '' && txt(d, '#r-packs .pack .chip') === 'In-kind only' && txt(d, '#r-packs h3') === 'Package 1' && !d.querySelector('[data-del-pack]'), txt(d, '#r-packs h3'));
  check('a package needs a tier', (await tryOffer()) === 'Choose a tier for Package 1.' && !!d.querySelector('#r-packs .ferr'), txt(d, '#err'));
  pickV(p1 + '-tier', 'other');
  check('Other shows the custom package name', !!d.getElementById(p1 + '-custom'));
  check('Other needs its custom name', (await tryOffer()) === 'Add the custom package name.', txt(d, '#err'));
  setv(d, p1 + '-custom', 'Campus Partner');
  const s1 = supIds()[0];
  check('a custom name changes the package name in the support block at once', txt(d, '[data-pack-name="' + p1.slice(3) + '"]') === 'Campus Partner' && d.getElementById(s1 + '-pkg').selectedOptions[0].textContent === 'Campus Partner' && txt(d, '[data-support-name="' + s1.slice(3) + '"]') === 'Support for Campus Partner', txt(d, '#r-support h3'));
  check('a package needs its value', (await tryOffer()) === 'Add the requested value for Campus Partner.', txt(d, '#err'));
  setv(d, p1 + '-value', '499.505');
  check('the value allows at most 2 decimals', (await tryOffer()) === 'Use a number of 0 or more, with up to 2 decimals. For example 500 or 499.50.', txt(d, '#err'));
  setv(d, p1 + '-value', '-5');
  check('the value cannot be below 0', (await tryOffer()) === 'Use a number of 0 or more, with up to 2 decimals. For example 500 or 499.50.');
  setv(d, p1 + '-value', '499.50');
  check('a package needs at least one benefit', (await tryOffer()) === 'Tick at least one benefit for Campus Partner, and fill it in.', txt(d, '#err'));
  // Benefits: ticking one shows its boxes, unticking hides them.
  check('benefit boxes stay hidden until ticked', !d.getElementById(p1 + '-b-usage-pct') && !d.getElementById(p1 + '-b-logo-text'));
  tick(p1 + '-b-usage');
  check('Expected Grab usage asks for a percentage with a % sign and no number in it', !!d.getElementById(p1 + '-b-usage-pct') && d.getElementById(p1 + '-b-usage-pct').value === '' && d.getElementById(p1 + '-b-usage-pct').nextElementSibling.textContent === '%' && d.getElementById('fReq').textContent.includes('An estimate of attendee usage, not a confirmed number for Grab usage.'));
  check('a ticked benefit needs its details', (await tryOffer()) === 'Add the percentage.');
  setv(d, p1 + '-b-usage-pct', '150');
  check('the percentage stops at 100', d.getElementById(p1 + '-b-usage-pct').value === '100', d.getElementById(p1 + '-b-usage-pct').value);
  setv(d, p1 + '-b-usage-pct', '30');
  tick(p1 + '-b-social');
  setv(d, p1 + '-b-social-text', 'Three posts on our page.');
  tick(p1 + '-b-social');
  check('unticking a benefit hides its box', !d.getElementById(p1 + '-b-social-text'));
  tick(p1 + '-b-logo');
  check('a ticked logo benefit needs its description', (await tryOffer()) === 'Describe this benefit.');
  setv(d, p1 + '-b-logo-text', 'On the stage banner and the tickets.');
  // Logo images: images only, 5 MB each, at most 4; picked here and uploaded when the request is sent.
  const pickImgs = list => { const inp = d.getElementById(p1 + '-b-logo-img'); Object.defineProperty(inp, 'files', { value: list, configurable: true }); ch(inp); };
  const img = (n, type, size) => { const f = new w.File(['x'], n, { type }); if (size) Object.defineProperty(f, 'size', { value: size }); return f; };
  pickImgs([img('plan.gif', 'image/gif')]);
  check('an image must be JPG, PNG or WebP', txt(d, '#r-packs .ferr') === 'Images must be JPG, PNG or WebP.' && d.querySelectorAll('#r-packs .shotx').length === 0, txt(d, '#r-packs .ferr'));
  pickImgs([img('big.jpg', 'image/jpeg', 6 * 1024 * 1024)]);
  check('an image must be 5 MB or smaller', txt(d, '#r-packs .ferr') === 'Each image must be 5 MB or smaller.');
  pickImgs([img('booth.jpg', 'image/jpeg'), img('stage.png', 'image/png'), img('a.jpg', 'image/jpeg'), img('b.jpg', 'image/jpeg'), img('c.jpg', 'image/jpeg')]);
  check('at most 4 images, and the page says they wait to upload', d.querySelectorAll('#r-packs .shotx').length === 4 && txt(d, '#r-packs .ferr') === 'You can add up to 4 images.' && d.getElementById('fReq').textContent.includes('4 waiting to upload.'));
  d.querySelector('[data-del-img="' + p1.slice(3) + ':f:3"]').click(); await sleep(10);
  d.querySelector('[data-del-img="' + p1.slice(3) + ':f:2"]').click(); await sleep(10);
  check('Remove takes an image out', d.querySelectorAll('#r-packs .shotx').length === 2);
  d.querySelector('[data-add-extra="' + p1.slice(3) + '"]').click(); await sleep(10);
  const xName = d.querySelector('#r-packs .ben.extra input'), xText = d.querySelector('#r-packs .ben.extra textarea');
  xName.value = 'Photo booth'; xName.dispatchEvent(new w.Event('input', { bubbles: true }));
  check('a custom benefit needs its description', (await tryOffer()) === 'Describe this benefit.');
  xText.value = 'A Grab photo booth at the entrance.'; xText.dispatchEvent(new w.Event('input', { bubbles: true }));
  // A second package: its values are its own.
  d.querySelector('[data-add-pack]').click(); await sleep(10);
  const p2 = packIds()[1];
  check('+ Add another package adds Package 2, with nothing ticked', packIds().length === 2 && txt(d, '[data-pack-name="' + p2.slice(3) + '"]') === 'Package 2' && !d.getElementById(p2 + '-b-usage').checked && d.querySelectorAll('[data-del-pack]').length === 2);
  pickV(p2 + '-tier', 'gold'); setv(d, p2 + '-value', '1500'); tick(p2 + '-b-stage'); setv(d, p2 + '-b-stage-text', 'A thank-you on stage.');
  check('the first package keeps its own answers', d.getElementById(p1 + '-b-usage-pct').value === '30' && d.getElementById(p1 + '-value').value === '499.50' && !d.getElementById(p2 + '-b-usage-pct'));
  // 6. Support: one block per package, never two for the same package.
  check('the support block starts linked to the first package', d.getElementById(s1 + '-pkg').value === p1.slice(3));
  check('a support block needs at least one kind of support', (await tryOffer()) === 'Tick at least one kind of support.', txt(d, '#err'));
  tick(s1 + '-t-rides'); setv(d, s1 + '-t-rides-khr', '5000.5');
  check('the ride discount is a whole number of riel', (await tryOffer()) === 'Use a whole number of riel, like 5000.');
  setv(d, s1 + '-t-rides-khr', '5000');
  tick(s1 + '-t-booth');
  check('the booth fee starts blank, not 0', d.getElementById(s1 + '-t-booth-usd').value === '');
  setv(d, s1 + '-t-booth-usd', '200');
  check('the support block asks if other support would work', (await tryOffer()) === 'Say if other support would work.');
  pickV(s1 + '-alt-yes', 'yes'); d.getElementById(s1 + '-alt-yes').checked = true; ch(d.getElementById(s1 + '-alt-yes'));
  check('Yes needs the other support', (await tryOffer()) === 'Describe what other support would work.');
  setv(d, s1 + '-alt-note', 'A smaller ride discount.');
  d.getElementById('sp-add').click(); await sleep(10);
  const s2 = supIds()[1];
  check('a new support block goes to the package that has none, and the other package cannot be picked twice', d.getElementById(s2 + '-pkg').value === p2.slice(3) && d.querySelector('#' + s2 + '-pkg option[value="' + p1.slice(3) + '"]').disabled && d.querySelector('#' + s1 + '-pkg option[value="' + p2.slice(3) + '"]').disabled);
  tick(s2 + '-t-app'); setv(d, s2 + '-t-app-text', 'A banner in the app.');
  d.getElementById(s2 + '-alt-no').checked = true; ch(d.getElementById(s2 + '-alt-no'));
  // Removing a package with support asks first, and removes its support too. Support never moves to another package.
  d.querySelector('[data-del-pack="' + p2.slice(3) + '"]').click(); await sleep(60);
  check('removing a package with support asks first and removes its support block too', w.__dlg && w.__dlg.t === 'Remove Gold?' && w.__dlg.b === 'Its support request will be removed too. Support is never moved to another package.' && packIds().length === 1 && supIds().length === 1 && supIds()[0] === s1, JSON.stringify(w.__dlg));
  d.querySelector('[data-add-pack]').click(); await sleep(10);
  const p3 = packIds()[1];
  pickV(p3 + '-tier', 'silver'); setv(d, p3 + '-value', '800'); tick(p3 + '-b-intro'); setv(d, p3 + '-b-intro-text', 'We introduce Grab to 20 shops.');
  check('live preview shows the ticket and no score', !!d.querySelector('#live .ticket.mini') && !d.querySelector('#live .num') && !/score|points/i.test(txt(d, '#live')), txt(d, '#live'));
  submit(w, d.getElementById('fReq')); await sleep(250);
  check('new request saved and listed', d.querySelectorAll('.card.req').length === 2 && txt(d, '#toast').startsWith('Sent'), d.querySelectorAll('.card.req').length + ' / ' + txt(d, '#toast') + ' / ' + txt(d, '#err'));
  check('the newest request is at the top', txt(d, '.card.req h3') === 'Test Film Night', [...d.querySelectorAll('.card.req h3')].map(h => h.textContent).join(', '));
  check('the ticket shows the day it was sent', /^Sent \d{1,2} [A-Z][a-z]{2}/.test(txt(d, '.card.req .tl li')), txt(d, '.card.req .tl li'));
  const mine = db.requests.find(r => r.name === 'Test Film Night');
  const pr = mine.proposal;
  check('the offer is saved: shared benefit, two packages with their own values', pr && pr.v === 2 && pr.shared.join() === 'More students try Grab.' && pr.packs.length === 2 && pr.packs[0].tier === 'other' && pr.packs[0].name === 'Campus Partner' && pr.packs[0].value === 499.5 && pr.packs[1].tier === 'silver' && pr.packs[1].name === null && pr.packs[1].value === 800, JSON.stringify(pr && pr.packs.map(p => [p.tier, p.name, p.value])));
  check('only ticked benefits are saved, with their details', pr.packs[0].ben.usage.pct === 30 && pr.packs[0].ben.logo.text === 'On the stage banner and the tickets.' && !pr.packs[0].ben.social && pr.packs[0].extra.length === 1 && pr.packs[0].extra[0].name === 'Photo booth' && Object.keys(pr.packs[1].ben).join() === 'intro', JSON.stringify(pr.packs[0].ben));
  check('the support is saved for its own package only, riel and dollars apart', pr.support.length === 1 && pr.support[0].pkg === pr.packs[0].id && pr.support[0].types.rides.khr === 5000 && pr.support[0].types.booth.usd === 200 && pr.support[0].alt === true && pr.support[0].alt_note === 'A smaller ride discount.', JSON.stringify(pr.support));
  check('the old columns for the score come from the offer, and nothing is added up', mine.ask_rides === true && mine.ask_app === false && mine.booth_fee === 200 && mine.visibility.join() === '2' && mine.organizer_id === river.id && mine.status === 'submitted' && mine.est_reach == null, JSON.stringify([mine.ask_rides, mine.ask_app, mine.booth_fee, mine.visibility]));
  check('the logo images upload into the organizer folder and show on the request', pr.packs[0].ben.logo.imgs.length === 2 && pr.packs[0].ben.logo.imgs.every(p => p.startsWith(mine.organizer_id + '/')) && (db.files || {})[pr.packs[0].ben.logo.imgs[0]] === 'booth.jpg' && mine.brand_images.length === 2 && d.querySelectorAll('.card.req .shots .shot').length === 2, JSON.stringify(mine.brand_images));
  check('travel, arrival, departure and pickup area are stored', mine.travel_modes.join() === '1' && mine.arrival.mode === 0 && mine.arrival.at === '18:00' && mine.departure.times.join() === '21:00,22:30' && mine.pudo === 1, JSON.stringify([mine.arrival, mine.departure, mine.pudo]));
  check('start and end time are stored, and a 22:30 end counts as late', mine.start_time === '18:00' && mine.end_time === '22:30' && mine.ends === 2, mine.start_time + ' ' + mine.end_time + ' ' + mine.ends);
  check('the city is stored, and a Grab city counts as inside the service area', mine.city === 'Phnom Penh' && mine.in_area === true && mine.end_date == null, mine.city + ' ' + mine.in_area);
  check('PDF is uploaded into the organizer folder', mine && mine.doc_name === 'film-night-plan.pdf' && mine.doc_path.startsWith(mine.organizer_id + '/') && (db.files || {})[mine.doc_path] === 'film-night-plan.pdf', mine && mine.doc_path);
  check('a request in review has no Edit or Withdraw', !d.querySelector('[data-withdraw="' + mine.id + '"]') && !d.querySelector('a[href="#edit/' + mine.id + '"]'));
  mine.status = 'info'; mine.decision_note = 'Please add more detail.';
  d.getElementById('refresh').click(); await sleep(150);
  check('when Grab asks for details, Edit and Withdraw show', !!d.querySelector('[data-withdraw="' + mine.id + '"]') && !!d.querySelector('a[href="#edit/' + mine.id + '"]'));
  await go(w, '#edit/' + mine.id);
  await sleep(60);
  const e1 = 'pk-' + pr.packs[0].id, es = 'sp-' + pr.support[0].id;
  check('edit restores the offer: names, values, benefits, images and support', d.getElementById('sh-0').value === 'More students try Grab.' && d.getElementById(e1 + '-tier').value === 'other' && d.getElementById(e1 + '-custom').value === 'Campus Partner' && d.getElementById(e1 + '-value').value === '499.5' && d.getElementById(e1 + '-b-usage-pct').value === '30' && d.querySelectorAll('#' + e1 + '-b-logo-img').length === 1 && d.querySelectorAll('#r-packs [data-id="' + e1 + '"] .shotx').length === 2 && d.getElementById(es + '-t-rides-khr').value === '5000' && d.getElementById(es + '-alt-yes').checked, d.getElementById(e1 + '-value').value);
  d.querySelector('[data-del-img="' + pr.packs[0].id + ':s:1"]').click(); await sleep(10);
  check('the form has one optional proof upload and no attendance question', !!d.getElementById('r-s-proof') && !d.getElementById('r-src') && txt(d, 'label[for="r-s-proof"]') === 'Proof of ticket sales or registrations (optional)');
  setv(d, es + '-t-booth-usd', '120');
  d.getElementById(es + '-alt-no').checked = true; ch(d.getElementById(es + '-alt-no'));
  submit(w, d.getElementById('fReq')); await sleep(250);
  const mine2 = db.requests.find(r => r.id === mine.id);
  check('edit saves', mine2.booth_fee === 120 && txt(d, '#toast').startsWith('Saved'), txt(d, '#toast') + ' / ' + txt(d, '#err'));
  check('No hides the other-support answer, so it is not sent', mine2.proposal.support[0].alt === false && !('alt_note' in mine2.proposal.support[0]), JSON.stringify(mine2.proposal.support[0]));
  check('a removed image is dropped on save', mine2.proposal.packs[0].ben.logo.imgs.length === 1 && mine2.brand_images.length === 1);
  mine2.status = 'info';
  await go(w, '#'); await sleep(60); d.getElementById('refresh').click(); await sleep(150);
  d.querySelector('[data-withdraw="' + mine.id + '"]').click(); await sleep(150);
  check('withdraw removes the request', !db.requests.some(r => r.id === mine.id) && d.querySelectorAll('.card.req').length === 1);
  await go(w, '#profile');
  setv(d, 'p-tg', '@riverside_new'); submit(w, d.getElementById('fProf')); await sleep(150);
  check('profile saves', river.telegram === '@riverside_new', txt(d, '#toast'));
  check('the bar has a Sign out button', !!d.getElementById('signout') && txt(d, '#signout') === 'Sign out');
  check('organizers cannot see the history', !(db.activity || []).length || !d.querySelector('.alog'));
  d.getElementById('signout').click(); await sleep(150);
  check('Sign out tells an organizer how to come back', w.__dlg && w.__dlg.b === 'To open Event Partner again, send /link to the Telegram bot.' && !!d.querySelector('.join #fSi'), JSON.stringify(w.__dlg));
  check('no script errors in the organizer flow', errors.length === 0, errors.join(' || '));
  w.close();

  // Grab staff sign in on the website with email and password.
  ({ w, d, errors } = open(SITE + '#grab', db, x => x.localStorage.setItem('ep-doc-scans', JSON.stringify({ 'org/concert-plan.pdf': { fields: { people: 6000 }, status: 'done' } }))));
  await sleep(120);
  await signIn(w, d, 'reviewer@example.com', 'wrong-password');
  check('wrong password shows an error', txt(d, '#err') === 'The email or password is not right.', txt(d, '#err'));
  await signIn(w, d, 'reviewer@example.com', 'EventDemo-7419');
  check('staff lands on review', txt(d, 'h1') === 'Partnership review', txt(d, 'h1'));
  check('staff have a History tab and no admin tabs', [...d.querySelectorAll('.tabs a')].map(a => a.getAttribute('href')).join() === '#grab/queue,#grab/messages,#grab/all,#grab/organizers,#grab/budget,#grab/rules,#grab/history', [...d.querySelectorAll('.tabs a')].map(a => a.getAttribute('href')).join());
  const kpis = () => [...d.querySelectorAll('.top .kpi')].map(k => k.textContent.replace(/\s+/g, ' ').trim()).join(' / ');
  const month = new Date().toLocaleDateString('en-GB', { month: 'long' });
  const m2d = new Date(new Date().getFullYear(), new Date().getMonth() + 2, 1), m2 = m2d.toLocaleDateString('en-GB', { month: 'long' }) + (m2d.getFullYear() !== new Date().getFullYear() ? ' ' + m2d.getFullYear() : '');
  check('staff header shows the budget for this month and what is approved for this month\'s events', kpis() === '$2,000budget for ' + month + ' / $0approved for ' + month + ' events' && !d.querySelector('.find'), kpis());
  check('budget bar shows the share approved for this month\'s events', d.querySelector('.top .seg2').style.width === '0%', d.querySelector('.top .seg2').style.width);
  const q1 = [...d.querySelectorAll('.qcard')];
  check('queue has 2 cards, concert first', q1.length === 2 && q1[0].querySelector('h3').textContent === 'Riverside Concert Night', q1.map(x => x.querySelector('h3').textContent).join(', '));
  check('a request Grab asked about waits in its own section, not counted', [...d.querySelectorAll('.sec-head h2')].some(h => h.textContent === 'Waiting for the organizer') && q1[1].closest('.cards').previousElementSibling.textContent.startsWith('Waiting for the organizer'));
  const factRows = [...q1[0].querySelectorAll('.kv tr')].map(tr => tr.querySelector('th').textContent + ' = ' + tr.querySelector('td').textContent.replace(/\s+/g, ' ').trim());
  const topRows = [...q1[0].querySelectorAll('.qbody > .kv tr')].map(tr => tr.querySelector('th').textContent);
  check('review card shows only key facts first', topRows.join(',') === 'Organizer,Date,Cost estimate,Suggested,Document' && q1[0].querySelectorAll('.bars4 .br').length === 4 && factRows.includes('Cost estimate = $1,350 in rides = $1,350'), topRows.join(','));
  check('review card shows past work with Grab', factRows[0].includes('Worked with Grab once') && factRows.some(x => x.startsWith('Riverside Rooftop Session') && x.includes('310 rides, 62 new Grab users')), factRows.join(' | '));
  check('staff see the organizer note', factRows.includes('Likely mobility demand = The last bus leaves before the show ends.'), factRows.join(' | '));
  check('speech waits for budget', q1[1].textContent.includes('The budget is used up'));
  const docRow = [...q1[0].querySelectorAll('.qbody > .kv tr')].find(tr => tr.querySelector('th').textContent === 'Document');
  check('staff see the PDF at first glance', !!docRow && docRow.textContent.includes('Concert plan.pdf'));
  docRow.querySelector('[data-doc]').click(); await sleep(60);
  check('Open PDF opens a short-lived link in a new tab', !!w.__opened && w.__opened.location.href === 'https://files.example/org/concert-plan.pdf?token=t', w.__opened && w.__opened.location.href);
  {
    const prevSess = db.presetSession;
    db.presetSession = { id: crypto.randomUUID(), user: { id: db.staff[0].user_id, email: 'reviewer@example.com' } };
    const m = open(SITE, db, x => {
      x.localStorage.setItem('ep-once', db.staff[0].user_id);
      x.localStorage.setItem('ep-doc-scans', JSON.stringify({ 'org/concert-plan.pdf': { fields: { people: 500, city: 'Siem Reap' } } }));
    });
    await sleep(180);
    check('staff AI suggestion flags PDF mismatch against form', txt(m.d.querySelector('.qcard'), '.ai p').includes('PDF mismatch:') && txt(m.d.querySelector('.qcard'), '.ai p').includes('500 people'), txt(m.d.querySelector('.qcard'), '.ai p'));
    m.w.close();
    db.presetSession = prevSess;
  }
  check('score bars sit under More details', !!q1[0].querySelector('.more .bars4') && !q1[0].querySelector('.qbody > .bars4'));
  // The card shows the suggestion and three buttons. Each button opens the pop-up for that decision.
  const pick = c => [...c.querySelectorAll('.act')].map(x => x.dataset.act + (x.classList.contains('pick') ? '*' : '')).join(' ');
  check('card shows the AI suggestion and the three decisions', txt(q1[0], '.ai p').includes('only $1,025 is left') && pick(q1[0]) === 'approve info* decline' && !q1[0].querySelector('.act em'), pick(q1[0]));
  q1[0].querySelector('[data-act=info]').click(); await sleep(30);
  let dec = d.getElementById('decide'), df = dec.querySelector('form');
  check('Ask for details opens its pop-up with the suggested message', dec.open && txt(dec, '#decT') === 'Ask for details about Riverside Concert Night' && df.elements.note.value.includes('lower your ask to $1,025') && !!dec.querySelector('[data-for=info]') && !dec.querySelector('[data-for=approve]') && !df.elements.amount, txt(dec, '#decT'));
  check('the pop-up uses the standard form fields, with a label for each box', dec.querySelectorAll('.f').length === 2 && [...dec.querySelectorAll('.f textarea')].every(t => !!dec.querySelector('label[for="' + t.id + '"]')) && txt(dec, 'label[for=d-reason]') === 'Why ask? (optional)' && txt(dec, '.f .hint') === 'Only Grab staff see this.');
  check('the pop-up has a close button', !!dec.querySelector('button.dx[aria-label="Close"]'));
  dec.querySelector('[data-x]').click(); await sleep(20);
  check('the close button closes the pop-up', !dec.open);
  q1[0].querySelector('[data-act=approve]').click(); await sleep(30);
  dec = d.getElementById('decide'); df = dec.querySelector('form');
  check('Approve shows the amount, the terms and the default message', !!dec.querySelector('.dterms .pass') && df.elements.amount.value === '1025' && df.elements.note.value === 'Approved: up to $1,025 in support. Grab looks forward to your event.' && txt(dec, '[data-go]') === 'Approve' && txt(dec, '#decT') === 'Approve Riverside Concert Night', df.elements.note.value);
  check('the amount box says what was asked and what is left for the event\'s month', txt(dec, '[data-for=approve] .hint') === 'Asks for $1,350. $1,025 is left for events in ' + m2 + '.', txt(dec, '[data-for=approve] .hint'));
  const passFacts = [...dec.querySelectorAll('.pass-facts div')].map(x => txt(x, 'dt') + '=' + txt(x, 'dd'));
  check('the terms pass shows the event, the organizer and the amount', txt(dec, '.pass-ev b') === 'Riverside Concert Night' && txt(dec, '.pass-ev span:last-child') === 'Riverside Live' && txt(dec, '.pass-amt b') === '$1,025' && passFacts.includes('Venue=Riverside Park stage') && passFacts.includes('Event type=Concert or festival') && passFacts.includes('Parking=No on-site parking') && passFacts.some(x => x.startsWith('Contact=Contact Riverside Live')) && passFacts.includes('Likely mobility demand=The last bus leaves before the show ends.'), passFacts.join(' | '));
  const passCols = [...dec.querySelectorAll('.pass-x h5')].map(h => h.textContent);
  check('the pass lists what Grab gives and what Grab gets', passCols.join() === 'Grab gets,Grab gives' && txt(dec, '.pass-x div:last-child li').startsWith('Ride discounts: up to $1.50 off each ride') && [...dec.querySelectorAll('.pass-x div:first-child li')].length >= 1, passCols.join());
  check('the terms are a numbered list', [...dec.querySelectorAll('.tlist li')].map(l => l.textContent).join(' | ').startsWith('Grab gives this support in kind, not as cash. | Use the support only for this event.') && dec.querySelectorAll('.tlist li').length === 5);
  const pkOpts = [...dec.querySelectorAll('.pkpick .pk-opt')].map(l => l.textContent.replace(/\s+/g, ' ').trim());
  check('Approve lists the organizer\'s own packages to pick from', pkOpts.length === 3 && pkOpts[0].startsWith('Gold $900') && pkOpts[0].includes('Booth on the main walking path, Stage slot or mention') && pkOpts[1].startsWith('Silver $400') && pkOpts[2] === 'None of these. I set the amount.', pkOpts.join(' | '));
  const gold = dec.querySelector('.pkpick input[value="0"]'); gold.checked = true; gold.dispatchEvent(new w.Event('change')); await sleep(10);
  check('picking a package sets the amount to its price and puts its benefits in the terms', df.elements.amount.value === '900' && txt(dec, '.pass-amt b') === '$900' && [...dec.querySelectorAll('.pass-x div:first-child li')].map(l => l.textContent).join() === 'Booth on the main walking path,Stage slot or mention,Grab logo on posters and tickets' && [...dec.querySelectorAll('.pass-facts div')].some(x => x.textContent === 'Sponsorship packageGold ($900)'), [...dec.querySelectorAll('.pass-x div:first-child li')].map(l => l.textContent).join());
  const nonePk = dec.querySelector('.pkpick input[value=""]'); nonePk.checked = true; nonePk.dispatchEvent(new w.Event('change')); await sleep(10);
  df.elements.amount.value = '900'; df.elements.amount.dispatchEvent(new w.Event('input')); await sleep(10);
  check('the pass and the message follow the amount', txt(dec, '.pass-amt b') === '$900' && df.elements.note.value === 'Approved: up to $900 in support. Grab looks forward to your event.', txt(dec, '.pass-amt b'));
  df.elements.amount.value = '1025'; df.elements.amount.dispatchEvent(new w.Event('input')); await sleep(10);
  check('no QR code in the decision texts', !/QR/.test(dec.textContent + df.elements.note.value));
  submit(w, df); await sleep(120);
  check('approve needs a short reason', txt(dec, '.err') === 'Write a short reason for this decision.' && db.requests.find(r => r.name === 'Riverside Concert Night').status === 'submitted', txt(dec, '.err'));
  df.elements.reason.value = 'Big student crowd, late finish, verified partner.';
  submit(w, df); await sleep(200);
  const concert = db.requests.find(r => r.name === 'Riverside Concert Night');
  check('the pop-up closes after a decision', !dec.open);
  check('reason is saved for staff only', db.decisions.length === 1 && db.decisions[0].action === 'approve' && db.decisions[0].reason.startsWith('Big student crowd'), JSON.stringify(db.decisions));
  check('approve saves status, amount and the message alone (the terms are drawn from the request)', concert.status === 'approved' && concert.approved_amount === 1025 && concert.decision_note === 'Approved: up to $1,025 in support. Grab looks forward to your event.' && concert.grab_package == null, concert.decision_note);
  const apMsg = db.messages.find(m => m.request_id === concert.id && m.kind === 'approve');
  check('the approval goes into the chat and is emailed', !!apMsg && apMsg.from_staff && apMsg.body.startsWith('Approved: up to $1,025') && (db.notified || []).includes(apMsg.id), JSON.stringify(db.messages.map(m => [m.kind, m.body])));
  check('queue now has 1 card', d.querySelectorAll('.qcard').length === 1, d.querySelectorAll('.qcard').length);
  const q2 = d.querySelector('.qcard');
  q2.querySelector('[data-act=approve]').click(); await sleep(30);
  dec = d.getElementById('decide'); df = dec.querySelector('form');
  check('unverified organizer button says verify', txt(dec, '[data-go]') === 'Verify and approve', txt(dec, '[data-go]'));
  dec.querySelector('[data-cancel]').click(); await sleep(20);
  q2.querySelector('[data-act=info]').click(); await sleep(30);
  dec = d.getElementById('decide'); df = dec.querySelector('form');
  df.elements.note.value = ''; submit(w, df); await sleep(60);
  check('ask needs a message', txt(dec, '.err') === 'Write which details you need.', txt(dec, '.err'));
  df.elements.note.value = 'Please confirm the venue capacity.';
  df.elements.reason.value = 'Venue looks small for the crowd.';
  submit(w, df); await sleep(200);
  const speech = db.requests.find(r => r.name === 'English Speech Final');
  check('ask for details works', speech.status === 'info' && speech.decision_note === 'Please confirm the venue capacity.', speech.decision_note);
  check('the reason for asking is kept for staff', db.decisions.some(x => x.request_id === speech.id && x.action === 'info' && x.reason === 'Venue looks small for the crowd.'), JSON.stringify(db.decisions));
  check('the question goes into the chat', db.messages.some(m => m.request_id === speech.id && m.kind === 'info' && m.from_staff && m.body === 'Please confirm the venue capacity.'), JSON.stringify(db.messages.map(m => [m.kind, m.body])));
  await go(w, '#grab/messages');
  const rev = db.staff.find(x => x.display_name === 'Grab partnerships reviewer');
  check('a linked account sees Unlink Telegram', !!d.querySelector('#tgc [data-tgunlink]'), d.querySelector('#tgc') && d.querySelector('#tgc').textContent);
  d.querySelector('[data-tgunlink]').click(); await sleep(200);
  check('Unlink removes the link and signs out other devices, and keeps this one', rev.tg_user_id == null && db.signedOutOthers === 1 && txt(d, '#toast') === 'Telegram is unlinked.', txt(d, '#toast'));
  check('staff without Telegram see Connect Telegram above the chats', !!d.querySelector('#tgc [data-tgconnect]'));
  d.querySelector('[data-tgconnect]').click(); await sleep(150);
  const tgA = d.querySelector('#tgc a');
  check('Connect Telegram gives a one-time bot link', !!tgA && tgA.getAttribute('href') === 'https://t.me/EventPartnerBot?start=c_' + 'C'.repeat(32) && (db.loginLinks || []).some(l => l.purpose === 'connect'), tgA && tgA.getAttribute('href'));
  const chatNames = [...d.querySelectorAll('.tg-item .tg-name')].map(x => x.textContent);
  check('staff chat list has one chat per organizer', chatNames.includes('Riverside Live') && chatNames.includes('Youth English Club') && new Set(chatNames).size === chatNames.length && txt(d, '#tab h2') === 'Messages', chatNames.join(', '));
  await go(w, '#grab/messages/' + concert.id);
  const thread = d.querySelector('[data-thread="' + river.id + '"]');
  check('a link to the concert opens the organizer chat with the concert picked', !!thread && txt(thread, '.tg-title b') === 'Riverside Live' && /events?$/.test(txt(thread, '.tg-title .meta')) && thread.querySelector('select[name=req]').value === concert.id, thread && txt(thread, '.tg-title'));
  check('each message shows its event', [...thread.querySelectorAll('.bub .bev')].some(b => b.textContent === 'Riverside Concert Night'));
  thread.querySelector('textarea').value = 'Hi, where should our booth go?';
  submit(w, thread.querySelector('.chatf')); await sleep(150);
  const sm = db.messages.find(m => m.body === 'Hi, where should our booth go?');
  check('staff message is sent and shown', !!sm && sm.from_staff === true && !sm.kind && [...thread.querySelectorAll('.bub.me')].some(b => b.textContent.includes('booth go?')), db.messages.length);
  check('the approval shows in the chat with its decision', txt(thread, '.bub.dec .chip') === 'Approved, $1,025', txt(thread, '.bub.dec'));
  check('the approval in the chat has the terms, folded', !!thread.querySelector('.bub.dec details.bterms:not([open]) .pass') && txt(thread, '.bub.dec .bterms summary') === 'Terms and conditions' && txt(thread, '.bub.dec .pass-amt b') === '$1,025');
  check('message box is cleared after sending', thread.querySelector('textarea').value === '');
  check('an email is sent for the new message', (db.notified || []).includes(sm.id), JSON.stringify(db.notified));
  check('chat list shows the last message with its event', txt(d, '.tg-item.on .tg-snip') === 'You: Riverside Concert Night: Hi, where should our booth go?', txt(d, '.tg-item.on .tg-snip'));
  check('the staff message is saved on the picked event', sm.request_id === concert.id);
  await go(w, '#grab/all');
  const rows = [...d.querySelectorAll('#tab .q > li')].map(li => li.classList.contains('div') ? '---' + li.textContent : (li.querySelector('.rk').textContent + ' ' + li.querySelector('.nm').textContent + ' ' + li.querySelector('.sc').textContent));
  check('ranked list order', rows.join(' | ') === '1 Campus Tech Fair 87 | 2 Riverside Concert Night 84 | 3 English Speech Final 66 | ---Review line: score 60 | 4 City Food and Craft Market 54 | 5 Family Car Show 45 | ---Failed a must-pass check, so the free kit goes out |  Startup Pitch Night No score |  Campus Sports Day No score |  Seaside Music Festival No score', rows.join(' | '));
  d.querySelector('#tab .rbtn').click(); await sleep(20);
  check('row opens details', !d.querySelector('#tab .det').hidden);
  d.getElementById('csvCopy').click(); await sleep(30);
  check('CSV copied', (w.__clip || '').split('\n').length === 9 && w.__clip.startsWith('Rank,Code,Event'), (w.__clip || '').split('\n')[1]);
  await go(w, '#grab/organizers');
  const eng = db.organizers.find(o => o.email === 'english@example.com');
  d.querySelector('[data-verify="' + eng.id + '"]').click(); await sleep(150);
  check('verify organizer', db.organizers.find(o => o.id === eng.id).verified === true);
  await go(w, '#grab/results');
  check('there is no Results tab', !d.querySelector('.tabs a[href="#grab/results"]'));
  await go(w, '#grab/rules');
  check('Grab staff can read the scoring rules but not change them', !d.getElementById('fRules') && !d.querySelector('#tab input') && txt(d, '.rules-ro .note') === 'Only the Event Partner team can change these rules.' && [...d.querySelectorAll('#tab .rov')].map(x => x.textContent).join() === '4,500,50,30,25,20,25,60,$1.50,15,2' && !!d.querySelector('#tab a[href="#grab/budget"]'), [...d.querySelectorAll('#tab .rov')].map(x => x.textContent).join());
  const blocked = await w.supabase.createClient().from('rules').update({ review_line: 10 }).eq('id', 1).select().single();
  check('the database refuses a rule change from Grab staff', db.rules[0].review_line === 60);
  await go(w, '#grab/budget');
  const bins = [...d.querySelectorAll('.budget .insight .card')].map(c => c.textContent);
  check('budget tab shows budget, approved and left for this month\'s events', bins.join(' / ') === '$2,000budget for ' + month + ' / $0approved for ' + month + ' events / $2,000left in ' + month, bins.join(' / '));
  const aheadRow = [...d.querySelectorAll('.budget tbody tr')].find(r => r.querySelector('b') && r.querySelector('b').textContent === m2);
  check('budget tab shows each month ahead, with the approvals for events in that month', !!aheadRow && [...aheadRow.querySelectorAll('td.n')].map(t => t.textContent).join() === '$2,000,$0', [...d.querySelectorAll('.budget tbody tr')].map(r => r.textContent).join(' | '));
  check('budget example shows the cost of 1,000 people', txt(d, '#bEx').includes('about 75 guests') && txt(d, '#bEx').includes('150 rides') && txt(d, '#bEx').includes('$225'), txt(d, '#bEx'));
  const bf = d.getElementById('fBudget');
  bf.elements.budget.value = '15000';
  submit(w, bf); await sleep(200);
  check('budget save', db.rules[0].budget === 15000 && db.rules[0].review_line === 60, db.rules[0].budget + ' ' + db.rules[0].review_line);
  await go(w, '#grab/queue');
  check('header after rules change', kpis() === '$15,000budget for ' + month + ' / $0approved for ' + month + ' events', kpis());
  // The history: who did what, newest first.
  await go(w, '#grab/history');
  const hist = rowsOf(d);
  check('the history is a day at a time, newest first', txt(d, '.aday') === 'Today' && hist[0].includes('Grab partnerships reviewer changed the budget') && hist[0].includes('Monthly budget ($): 2,000 to 15,000'), hist[0]);
  check('the history shows who approved what, for how much and why', hist.some(h => h.includes('Grab partnerships reviewer approved Riverside Concert Night') && h.includes('Up to $1,025 in support') && h.includes('Reason: Big student crowd, late finish, verified partner.')), hist.join(' | '));
  check('the history shows the question Grab asked', hist.some(h => h.includes('Grab partnerships reviewer asked for more details about English Speech Final') && h.includes('Asked: Please confirm the venue capacity.')), hist.join(' | '));
  check('the history shows the verification and the rule change', hist.some(h => h.includes('verified Youth English Club')), hist.join(' | '));
  check('each change has its time', [...d.querySelectorAll('.alog time')].every(t => /^\d\d:\d\d$/.test(t.textContent)));
  check('no script errors in app', errors.length === 0, errors.join(' || '));
  w.close();
  ({ w, d, errors } = open(SITE + '#grab/history', db));
  await sleep(120);
  await signIn(w, d, 'reviewer@example.com', 'EventDemo-7419');
  check('after sign-in, a bookmarked History page opens', !!d.querySelector('.tabs a[aria-current="page"][href="#grab/history"]') && rowsOf(d).length >= 4, rowsOf(d).length);
  w.close();

  // Grab's message comes to the organizer in Telegram. Its button is a one-time link to that chat.
  ({ w, d, errors } = open(SITE + '?once=' + botLink(db, river.id) + '#messages/' + concert.id, db));
  await sleep(200);
  check('the chat opens on the website, signed in', txt(d, 'h1') === 'Riverside Live' && !!d.querySelector('[data-thread="' + river.id + '"]'), txt(d, 'h1'));
  const mTab2 = [...d.querySelectorAll('.tabs a')].find(a => a.getAttribute('href') === '#messages');
  check('opening the chat clears the unread count', mTab2 && !mTab2.querySelector('.count'), mTab2 && mTab2.textContent);
  const oThread = d.querySelector('[data-thread="' + river.id + '"]');
  check('organizer sees the chat on the approved request', !!oThread && oThread.textContent.includes('Hi, where should our booth go?') && txt(oThread, '.tg-title b') === 'Grab', oThread && txt(oThread, '.msgs'));
  oThread.querySelector('textarea').value = 'Next to the main gate, please.';
  submit(w, oThread.querySelector('.chatf')); await sleep(150);
  const reply = db.messages.find(m => m.body === 'Next to the main gate, please.');
  check('organizer reply is saved as the organizer', !!reply && reply.from_staff === false && oThread.querySelectorAll('.bub').length === 3, db.messages.map(m => m.from_staff).join(','));
  check('organizer sees the approval in the chat', txt(oThread, '.bub.dec .chip') === 'Approved, $1,025', txt(oThread, '.bub.dec'));
  check('organizer sees the terms with the approval, with their organization', txt(oThread, '.bub.dec .pass-ev span:last-child') === 'Riverside Live' && oThread.querySelectorAll('.bub.dec .tlist li').length === 5, txt(oThread, '.bub.dec .pass-ev'));
  check('an email is sent for the reply', (db.notified || []).includes(reply.id), JSON.stringify(db.notified));
  await go(w, '#');
  const agBox = d.querySelector('[data-agree-box]'), agCk = d.querySelector('[data-agree-ck]'), agBtn = d.querySelector('[data-agree]');
  const agItems = agBox ? [...agBox.querySelectorAll('[data-agree-item]')] : [];
  check('approved request asks organizer to agree to terms, item by item', !!agCk && !!agBtn && agBtn.disabled && agItems.length >= 5, agItems.length);
  agCk.checked = true; agCk.dispatchEvent(new w.Event('change', { bubbles: true }));
  check('the final tick alone does not enable Confirm agreement', agBtn.disabled);
  agItems.forEach(c => { c.checked = true; c.dispatchEvent(new w.Event('change', { bubbles: true })); });
  check('ticking every item enables Confirm agreement button', !agBtn.disabled && txt(agBox, '[data-agree-count]') === (agItems.length + 1) + ' of ' + (agItems.length + 1) + ' checked', txt(agBox, '[data-agree-count]'));
  agBtn.click(); await sleep(150);
  const agRow = db.requests.find(x => x.agreement_confirmed_at);
  check('confirming agreement saves proof with every ticked item and shows Agreement confirmed', txt(d, '.level .chip.ok') === 'Agreement confirmed' && !!agRow && agRow.agreement_snapshot.checked_items.length === agItems.length && !!d.querySelector('.agree-proof') && db.messages.some(m => !m.from_staff && m.body.startsWith('Confirmed agreement for ')), txt(d, '.level'));
  check('no script errors in organizer chat', errors.length === 0, errors.join(' || '));
  w.close();

  // Grab staff whose Telegram was linked before get the organizer's reply in Telegram, with a link to the chat list.
  db.staff[0].tg_user_id = 3102;
  ({ w, d, errors } = open(SITE + '?once=' + botLink(db, db.staff[0].user_id) + '#grab/messages', db));
  await sleep(200);
  check('a bot button opens the staff chat list', w.location.hash === '#grab/messages' && !!d.querySelector('.tabs a[aria-current="page"][href="#grab/messages"]'), w.location.hash);
  const tabCount = [...d.querySelectorAll('.tabs a')].find(a => a.getAttribute('href') === '#grab/messages');
  check('messages tab shows 1 thread waiting for Grab', tabCount && txt(tabCount, '.count') === '1', tabCount && tabCount.textContent);
  await go(w, '#grab/messages/' + concert.id);
  check('staff sees the reply on the left', [...d.querySelectorAll('[data-thread="' + river.id + '"] .bub:not(.me) p')].some(p => p.textContent === 'Next to the main gate, please.'), txt(d, '[data-thread="' + river.id + '"] .msgs'));
  w.close();

  // The organizer Grab asked for details answers in the chat. They use a link from the bot's /link.
  const ENG_LINK = 'once-eng-code-0123456789abcdefgh';
  db.onceLinks[ENG_LINK] = { user: eng.id, expires: Date.now() + 15 * 60000 };
  ({ w, d, errors } = open(SITE + '?once=' + ENG_LINK, db));
  await sleep(200);
  check('the request Grab asked about links to its chat', !!d.querySelector('.card.req a[href="#messages/' + speech.id + '"]'));
  await go(w, '#messages/' + speech.id);
  const eThread = d.querySelector('[data-thread="' + eng.id + '"]');
  check('the question is in the chat', !!eThread && txt(eThread, '.bub.dec .chip') === 'Grab needs details' && eThread.textContent.includes('Please confirm the venue capacity.'), eThread && txt(eThread, '.msgs'));
  check('the question has a button to edit and send again', !!eThread.querySelector('.bub.dec a.btn[href="#edit/' + speech.id + '"]') && txt(eThread, '.bub.dec a.btn') === 'Edit and send again');
  eThread.querySelector('textarea').value = 'The hall holds 1,500 people.';
  submit(w, eThread.querySelector('.chatf')); await sleep(150);
  check('the organizer answers the question in the chat', db.messages.some(m => m.request_id === speech.id && m.body === 'The hall holds 1,500 people.' && !m.from_staff && !m.kind), JSON.stringify(db.messages.filter(m => m.request_id === speech.id).map(m => m.body)));
  // The organizer edits the request and sends it again: Grab gets a line in the chat and sees what changed.
  await go(w, '#edit/' + speech.id); await sleep(60);
  setv(d, 'r-venue', 'Main hall'); setv(d, 'r-people', '1500'); setv(d, 'r-start', '09:00'); setv(d, 'r-endt', '17:00'); d.querySelector('#r-travel input[value="0"]').checked = true; setv(d, 'r-arrival', '3'); setv(d, 'r-departure', '3'); fillOffer(d, w); setv(d, 'r-pudo', '3');
  submit(w, d.getElementById('fReq')); await sleep(250);
  const sp2 = db.requests.find(r => r.id === speech.id);
  const chg = (sp2.changes || []).map(c => c.join('=')).join(' | ');
  check('sending again saves what changed', sp2.status === 'submitted' && !!sp2.resent_at && chg.includes('venue=') && chg.includes('=Main hall') && chg.includes('people=') && chg.includes('=1500') && chg.includes('proposal=') && sp2.changes.length >= 8, chg);
  const resentMsg = db.messages.find(m => m.request_id === speech.id && m.body === 'I updated the request and sent it again.');
  check('sending again tells Grab in the chat and in Telegram', !!resentMsg && !resentMsg.from_staff && (db.notified || []).includes(resentMsg.id), JSON.stringify(db.messages.filter(m => m.request_id === speech.id).map(m => m.body)));
  check('no script errors in the question chat', errors.length === 0, errors.join(' || '));
  w.close();
  ({ w, d, errors } = open(SITE + '?once=' + botLink(db, db.staff[0].user_id) + '#grab/queue', db));
  await sleep(250);
  const firstCard = d.querySelector('.qcard');
  const chgRows = firstCard ? [...firstCard.querySelectorAll('.chg li')].map(l => l.textContent) : [];
  check('a request sent again is first in the queue, marked Updated, with what changed', !!firstCard && txt(firstCard, 'h3').startsWith('English Speech Final') && txt(firstCard, 'h3 .chip') === 'Updated' && chgRows.some(l => l.includes('Main hall')) && chgRows.some(l => l.includes('1,500')), firstCard && txt(firstCard, 'h3') + ' ' + chgRows.join(' | '));
  w.close();

  // Someone new: the bot's first button is a sign-up link for their Telegram.
  const sokTg = { id: 555, first_name: 'Sok', last_name: 'Dara', username: 'sokdara', language_code: 'en' };
  const joinLink = SITE + '?join=' + botJoin(db, sokTg);
  ({ w, d, errors } = open(joinLink, db));
  await sleep(150);
  check('the sign-up link leaves the address at once', w.location.href === SITE, w.location.href);
  check('the website shows the sign-up form with the Telegram name', !!d.getElementById('fJoin') && d.getElementById('j-name').value === 'Sok Dara' && txt(d, '#who') === '', d.getElementById('j-name') && d.getElementById('j-name').value);
  submit(w, d.getElementById('fJoin')); await sleep(60);
  check('the form asks for the organization first', txt(d, '#err') === 'Enter the name of your organization.', txt(d, '#err'));
  setv(d, 'j-org', 'Sok Dara Events'); setv(d, 'j-phone', '+855 12 345 678'); submit(w, d.getElementById('fJoin')); await sleep(250);
  const sok = db.organizers.find(o => o.org_name === 'Sok Dara Events');
  check('the account is made and linked to Telegram, without an email', !!sok && sok.tg_chat_id === 555 && sok.email === '' && sok.phone === '+855 12 345 678' && sok.telegram === '@sokdara', JSON.stringify(sok));
  check('after sign-up the organizer is signed in on the website', txt(d, 'h1') === 'Sok Dara Events' && txt(d, '#toast') === 'Welcome. Your organizer account is ready.' && w.localStorage.getItem('ep-once') === sok.id, txt(d, 'h1'));
  check('no script errors in the sign-up', errors.length === 0, errors.join(' || '));
  w.close();
  ({ w, d, errors } = open(joinLink, db));
  await sleep(150);
  check('a sign-up link works only once', !d.getElementById('fJoin') && (txt(d, '.once-bad') || '').startsWith('This sign-up link no longer works.'), txt(d, '.once-bad'));
  check('a used sign-up link shows only the notice and a new-link button, no forms', !d.getElementById('fUp') && !d.getElementById('fSi') && !d.querySelector('.authtabs') && txt(d, '#newLink') === 'Get a new link in Telegram');
  w.close();

  // An organizer who joined through the bot opens the app from a chat button.
  const robo = crypto.randomUUID();
  db.users.push({ id: robo, email: 'tg-777@telegram.example.com', password: null });
  db.organizers.push({ id: robo, email: '', org_name: 'Phnom Penh Robotics', contact_name: 'Dara', phone: '+855 12 345 678', telegram: '@pprobotics', tg_chat_id: 777, verified: false, created_at: now });
  ({ w, d, errors } = open(SITE + '?once=' + botLink(db, robo) + '#messages', db));
  await sleep(200);
  check('a known organizer opens the page from the bot button', txt(d, 'h1') === 'Phnom Penh Robotics' && !!d.querySelector('.tabs a[aria-current="page"][href="#messages"]'), txt(d, 'h1'));
  await go(w, '#profile'); await sleep(60);
  check('the profile says the account signs in with Telegram', txt(d, '#fProf .meta').startsWith('You sign in with Telegram.') && !d.querySelector('.devs'), txt(d, '#fProf .meta'));
  check('no script errors for an organizer from the bot', errors.length === 0, errors.join(' || '));
  w.close();

  // The bot's Khmer buttons add &lang=km: the website opens in Khmer.
  ({ w, d, errors } = open(SITE + '?once=' + botLink(db, river.id) + '&lang=km', db));
  await sleep(200);
  check('a Khmer link button opens the website in Khmer', d.documentElement.lang === 'km' && w.localStorage.getItem('ep-lang') === 'km' && txt(d, 'h1') === 'Riverside Live', d.documentElement.lang);
  w.close();
  // There is no Mini App. A button in an old bot message still opens the page inside Telegram: it says what to do.
  ({ w, d, errors } = open(SITE + '?go=messages#tgWebAppData=query_id%3DAAH%26user%3D555&tgWebAppVersion=8.0', db));
  await sleep(150);
  check('an old Mini App button shows a note, not the app', txt(d, 'h1') === 'Event Partner opens from links now' && txt(d, '.lede').startsWith('Close this window and send /link to the bot.') && !d.querySelector('#app form') && !d.querySelector('.tabs') && txt(d, '#who') === '', txt(d, 'h1'));
  check('the website loads nothing from Telegram', !d.querySelector('script[src*="telegram"]') && !w.Telegram);
  check('no script errors for an old Mini App button', errors.length === 0, errors.join(' || '));
  w.close();

  const tech = db.requests.find(r => r.name === 'Campus Tech Fair');
  ({ w, d, errors } = open(SITE + '?ride=' + tech.code, db));
  await sleep(120);
  check('ride page shows discount', txt(d, '.offer') !== null && txt(d, '.offer').startsWith('$1.50 off'), txt(d, '.offer'));
  check('ride page has no account bar and no poster button', txt(d, '#who') === '' && !d.getElementById('ride-poster'));
  ({ w, d, errors } = open(SITE + '?ride=' + tech.code + '&poster=1', db));
  await sleep(120);
  d.getElementById('ride-poster').click(); await sleep(20);
  check('the poster prints from the ride page in a browser', w.__printed === true && txt(d, '#print h1') === 'Campus Tech Fair' && txt(d, '#print').includes('?ride=' + tech.code), txt(d, '#print h1'));
  ({ w, d, errors } = open(SITE + '?ride=NOPE1234', db));
  await sleep(120);
  check('bad ride link handled', txt(d, 'h1') === 'Link not found', txt(d, 'h1'));
  check('no script errors on ride pages', errors.length === 0, errors.join(' || '));
  w.close();

  // The two demo accounts: email and password work every time, in any browser.
  const demoOrg = crypto.randomUUID(), demoStaff = crypto.randomUUID();
  db.users.push({ id: demoOrg, email: 'demo-org@example.com', password: '12345', app_metadata: { demo: true } },
    { id: demoStaff, email: 'demo-staff@example.com', password: 'staff123', app_metadata: { demo: true } });
  db.organizers.push({ id: demoOrg, email: 'demo-org@example.com', org_name: 'Demo Events', contact_name: 'Demo', phone: '012 555 100', telegram: '', verified: true, created_at: now });
  db.staff.push({ user_id: demoStaff, display_name: 'Demo reviewer' });
  ({ w, d, errors } = open(SITE + '#signin', db));
  await sleep(120);
  await signIn(w, d, 'techclub@example.com', 'EventDemo-7419');
  check('in a browser, an organizer with a password signs in', txt(d, '#who').includes('IT student club'), txt(d, '#who'));
  d.getElementById('signout').click(); await sleep(150);
  await go(w, '#signin');
  await signIn(w, d, 'demo-staff@example.com', 'staff123');
  check('the demo staff account signs in in a browser', txt(d, 'h1') === 'Partnership review' && txt(d, '#who').includes('Demo reviewer'), txt(d, 'h1'));
  d.getElementById('signout').click(); await sleep(150);
  check('Sign out from a demo account goes back to the first page', !!d.querySelector('.join #fSi') && txt(d, '#who') === '', txt(d, 'h1'));
  await go(w, '#signin');
  await signIn(w, d, 'demo-org@example.com', '12345');
  check('the demo organizer account signs in in a browser', txt(d, 'h1') === 'Demo Events' && txt(d, '#who').includes('Organizer'), txt(d, 'h1'));
  check('no script errors with the demo accounts in a browser', errors.length === 0, errors.join(' || '));
  w.close();
  db.presetSession = { id: crypto.randomUUID(), user: { id: demoOrg, email: 'demo-org@example.com', app_metadata: { demo: true } } };
  ({ w, d, errors } = open(SITE, db));
  await sleep(150);
  check('a demo account stays signed in in the browser next time', txt(d, 'h1') === 'Demo Events', txt(d, 'h1'));
  w.close();

  // Grab staff use the website: email and password in any browser. A bookmarked staff page opens after sign-in.
  delete db.presetSession;
  ({ w, d, errors } = open(SITE + '#grab/organizers', db));
  await sleep(120);
  await signIn(w, d, 'reviewer@example.com', 'EventDemo-7419');
  check('Grab staff sign in on the website', txt(d, 'h1') === 'Partnership review' && txt(d, '#who').includes('Grab staff'), txt(d, 'h1'));
  check('after sign-in, the bookmarked staff page opens', !!d.querySelector('.tabs a[aria-current="page"][href="#grab/organizers"]'));
  check('the browser remembers the staff sign-in', w.localStorage.getItem('ep-once') === db.staff[0].user_id);
  d.getElementById('signout').click(); await sleep(150);
  check('Sign out on the website tells staff how to come back', w.__dlg && w.__dlg.b === 'You can sign in again with your email and password.' && !!d.getElementById('fSi') && !d.getElementById('fUp'), JSON.stringify(w.__dlg));
  check('no script errors for Grab staff on the website', errors.length === 0, errors.join(' || '));
  w.close();
  db.presetSession = { id: crypto.randomUUID(), user: { id: db.staff[0].user_id, email: 'reviewer@example.com' } };
  ({ w, d, errors } = open(SITE + '#admin', db, x => x.localStorage.setItem('ep-once', db.staff[0].user_id)));
  await sleep(150);
  check('Grab staff stay signed in on the website next time, and #admin is not theirs', txt(d, 'h1') === 'Partnership review' && !d.querySelector('a[href="#admin/accounts"]'), txt(d, 'h1'));
  w.close();

  // The Event Partner team's Admin page: they make the Grab accounts. Grab staff can not.
  const adminId = crypto.randomUUID();
  db.users.push({ id: adminId, email: 'admin@example.com', password: 'Admin-pass-1', app_metadata: { admin: true }, user_metadata: { name: 'Event Partner team' } });
  ({ w, d, errors } = open(SITE + '#admin', db));
  await sleep(120);
  await signIn(w, d, 'admin@example.com', 'Admin-pass-1');
  check('an admin signs in on the website and lands on the Admin page', txt(d, '#who .whoname') === 'Event Partner team' && txt(d, '#who .chip') === 'Admin' && !!d.querySelector('.tabs a[aria-current="page"][href="#admin/accounts"]'), txt(d, '#who'));
  check('the Admin page has the Grab accounts, the history and the password', [...d.querySelectorAll('.tabs a')].map(a => a.textContent).join(',') === 'Grab accounts,Scoring rules,History,Your password', [...d.querySelectorAll('.tabs a')].map(a => a.textContent).join(','));
  check('an admin does not load requests or organizers', !d.querySelector('.qcard') && !d.querySelector('.kpi .seg2'));
  const accNames = () => [...d.querySelectorAll('#tab table.stack tbody tr')].map(tr => tr.querySelector('b').textContent);
  const akpis = () => [...d.querySelectorAll('.top .kpi')].map(k => k.textContent.replace(/\s+/g, ' ').trim()).join(' / ');
  check('the Grab accounts are listed', accNames().join() === 'Grab partnerships reviewer,Demo reviewer' && akpis() === '2Grab accounts on / 0Grab accounts off', accNames().join() + ' ' + akpis());
  check('the demo account is marked', [...d.querySelectorAll('#tab table.stack tbody tr')][1].textContent.includes('Demo'));
  submit(w, d.getElementById('fAdd')); await sleep(60);
  check('adding an account asks for the name first', txt(d, '#err') === "Enter the person's name.", txt(d, '#err'));
  setv(d, 'a-name', 'Sokha Chan'); setv(d, 'a-email', 'reviewer@example.com'); setv(d, 'a-pw', 'short');
  submit(w, d.getElementById('fAdd')); await sleep(60);
  check('the password needs 8 characters', txt(d, '#err') === 'Use a password of 8 to 72 characters.', txt(d, '#err'));
  d.getElementById('a-gen').click();
  const made = d.getElementById('a-pw').value;
  check('Make one fills in a password that is easy to read out', /^[a-km-zA-HJ-NP-Z2-9]{14}$/.test(made), made);
  submit(w, d.getElementById('fAdd')); await sleep(150);
  check('an email that already has an account is refused', txt(d, '#err') === 'This email already has an Event Partner account. Use another email.', txt(d, '#err'));
  setv(d, 'a-email', 'Sokha@Grab.example'); submit(w, d.getElementById('fAdd')); await sleep(200);
  const sokha = db.users.find(u => u.email === 'sokha@grab.example');
  check('the admin adds a Grab account', !!sokha && sokha.password === made && db.staff.some(s => s.user_id === sokha.id && s.display_name === 'Sokha Chan') && accNames().includes('Sokha Chan') && txt(d, '#toast') === 'Grab account added.', accNames().join());
  check('the sign-in details show once, ready to send', txt(d, '.made h3') === 'Account added. Send these to Sokha Chan:' && txt(d, '.made .pw') === made, txt(d, '.made'));
  d.getElementById('made-copy').click(); await sleep(30);
  check('Copy sign-in details copies the page, the email and the password', w.__clip === 'Event Partner sign-in for Grab staff\nSign-in page: ' + SITE + '#grab\nEmail: sokha@grab.example\nPassword: ' + made, w.__clip);
  d.getElementById('made-done').click(); await sleep(20);
  check('Close hides the password', !d.querySelector('.made') && !d.body.textContent.includes(made));
  d.querySelector('[data-acc-pw="' + sokha.id + '"]').click(); await sleep(200);
  check('New password asks first, then shows the new password', w.__dlg && w.__dlg.t === 'Set a new password for Sokha Chan?' && txt(d, '.made h3') === 'New password set. Send these to Sokha Chan:' && txt(d, '.made .pw') === sokha.password && sokha.password !== made, txt(d, '.made h3'));
  const sokhaPw = sokha.password;
  d.querySelector('[data-acc-off="' + sokha.id + '"]').click(); await sleep(200);
  check('Turn off asks first, then the account is off', w.__dlg && w.__dlg.t === 'Turn off Sokha Chan?' && !!db.staff.find(s => s.user_id === sokha.id).disabled_at && !!d.querySelector('[data-acc-on="' + sokha.id + '"]') && akpis() === '2Grab accounts on / 1Grab accounts off', akpis());
  await go(w, '#admin/rules');
  const arf = d.getElementById('fRules');
  check('the admin can change the scoring rules', !!arf && arf.elements.review_line.value === '60');
  arf.elements.review_line.value = '80'; submit(w, arf); await sleep(200);
  check('the admin saves the rules', db.rules[0].review_line === 80 && txt(d, '#toast') === 'Rules saved. Every request has a new score.', db.rules[0].review_line);
  await go(w, '#admin/history');
  const ah = rowsOf(d);
  check('the admin history shows the account changes', ah[0].includes('Event Partner team changed the scoring rules') && ah.some(h => h.includes('Event Partner team turned off the Grab account Sokha Chan')) && ah.some(h => h.includes('Event Partner team set a new password for Sokha Chan')) && ah.some(h => h.includes('Event Partner team added the Grab account Sokha Chan') && h.includes('sokha@grab.example')), ah.slice(0, 3).join(' | '));
  check('the admin history shows what Grab staff did', ah.some(h => h.includes('Grab partnerships reviewer approved Riverside Concert Night')), ah.length);
  const sel = d.getElementById('actBy');
  sel.value = 'Event Partner team'; sel.dispatchEvent(new w.Event('change', { bubbles: true })); await sleep(30);
  check('the history can show one person\'s changes', rowsOf(d).length === 4 && rowsOf(d).every(h => h.includes('Event Partner team')) && d.getElementById('actBy').value === 'Event Partner team', rowsOf(d).length);
  await go(w, '#admin/password');
  setv(d, 'p-new', 'short'); setv(d, 'p-again', 'short'); submit(w, d.getElementById('fPw')); await sleep(60);
  check('a new admin password needs 8 characters', txt(d, '#err') === 'Use a password of 8 to 72 characters.', txt(d, '#err'));
  setv(d, 'p-new', 'Admin-pass-2'); setv(d, 'p-again', 'Admin-pass-3'); submit(w, d.getElementById('fPw')); await sleep(60);
  check('the two passwords must be the same', txt(d, '#err') === 'The two passwords are not the same.', txt(d, '#err'));
  setv(d, 'p-again', 'Admin-pass-2'); submit(w, d.getElementById('fPw')); await sleep(120);
  check('the admin changes their password', db.users.find(u => u.id === adminId).password === 'Admin-pass-2' && txt(d, '#toast') === 'Password changed.' && d.getElementById('p-new').value === '', txt(d, '#toast'));
  d.getElementById('signout').click(); await sleep(150);
  check('an admin signs out like Grab staff', w.__dlg && w.__dlg.b === 'You can sign in again with your email and password.' && txt(d, '#who') === '', JSON.stringify(w.__dlg));
  check('no script errors on the Admin page', errors.length === 0, errors.join(' || '));
  w.close();
  // A turned-off Grab account can not sign in, and an earlier sign-in ends.
  ({ w, d, errors } = open(SITE + '#grab', db, x => x.localStorage.setItem('ep-doc-scans', JSON.stringify({ 'org/concert-plan.pdf': { fields: { people: 6000 }, status: 'done' } }))));
  await sleep(120);
  await signIn(w, d, 'sokha@grab.example', sokhaPw);
  check('a turned-off Grab account can not sign in', txt(d, '#err') === 'This Grab account is turned off. Ask the Event Partner team to turn it on.' && !d.querySelector('.tabs'), txt(d, '#err'));
  w.close();
  db.presetSession = { id: crypto.randomUUID(), user: { id: sokha.id, email: 'sokha@grab.example' } };
  ({ w, d, errors } = open(SITE + '#grab/queue', db, x => x.localStorage.setItem('ep-once', sokha.id)));
  await sleep(150);
  check('a turned-off account that was signed in is signed out', !d.querySelector('.tabs') && txt(d, '#who') === '' && txt(d, '.once-bad') === 'This Grab account is turned off. Ask the Event Partner team to turn it on.' && w.localStorage.getItem('ep-once') === null, txt(d, 'h1'));
  check('no script errors for a turned-off account', errors.length === 0, errors.join(' || '));
  w.close();
  // Audit checks: package-specific ride terms, non-staff guard on review/AI fields, and backend 3-stage AI assessment display.
  const pkgReqId = crypto.randomUUID();
  db.requests.push({
    id: pkgReqId, code: 'PKG3TEST', organizer_id: river.id, created_at: now, name: 'Package Terms & AI Test', event_type: 1,
    event_date: day(45), venue: 'Koh Pich Hall', in_area: true, rival_sponsor: false, people: 1200, audience: 4,
    under25: 5, parking: 1, ends: 2, proof: 5, visibility: [0, 1, 2], promotion: 'Social media', ask_rides: true,
    booth_fee: 300, ask_pickup: false, ask_app: false, proof_link: '', notes: '', status: 'submitted', decision_note: '',
    approved_amount: null, reviewed_at: null, ai_status: 'done', rubric_version: '2026-04-v1',
    ai_assessment: {
      fields: { people: 1200, venue: 'Koh Pich Hall' },
      assessment: { verified: true, mismatches: [], evidence: ['Venue in PDF: Koh Pich Hall'], risk_flags: [], summary: 'PDF matches form.' },
      verification: { recommendation: 'approve', confidence: 'high', reason: 'Backend verified: 1,200 attendees at Koh Pich Hall.', ask_message: '', rubric_version: '2026-04-v1', status: 'done', stages: ['extract', 'assess', 'verify'] }
    },
    proposal: {
      v: 2, shared: ['Reach university students.'],
      packs: [
        { id: 'pk-a', tier: 'gold', name: null, value: 800, ben: { stage: { text: 'Main stage' } }, extra: [], cond: '' },
        { id: 'pk-b', tier: 'silver', name: null, value: 400, ben: { logo: { text: 'Poster logo', imgs: [] } }, extra: [], cond: '' }
      ],
      support: [
        { id: 'sp-a', pkg: 'pk-a', types: { rides: { users: 100, rides_per_user: 2, pct: 50, khr: 6000, text: 'Event night only' }, booth: { usd: 300 } }, alt: false },
        { id: 'sp-b', pkg: 'pk-b', types: { app: { text: '1-week banner' } }, alt: false }
      ]
    }
  });
  // Non-staff organizer cannot update grab_package, discuss_packages, or ai_* fields, and cannot read rules.
  const orgSb = makeFake(db);
  await orgSb.auth.signInWithPassword({ email: 'techclub@example.com', password: 'EventDemo-7419' });
  const techId = db.organizers.find(o => o.email === 'techclub@example.com').id;
  const ownReq = await orgSb.from('requests').insert({ name: 'Tech Tamper Test', event_type: 0, event_date: day(35), venue: 'RUPP', in_area: true, rival_sponsor: false, people: 600, grab_package: 'pk-a', ai_status: 'done' }).select().single();
  check('organizer insert resets grab_package and ai_status', ownReq.data && ownReq.data.grab_package === null && ownReq.data.ai_status === 'idle', JSON.stringify(ownReq));
  const rulesRes = await orgSb.from('rules').select('*');
  check('organizer cannot read scoring rules', Array.isArray(rulesRes.data) && rulesRes.data.length === 0, JSON.stringify(rulesRes));
  const tamperRes = await orgSb.from('requests').update({ grab_package: 'pk-a', ai_status: 'done' }).eq('id', ownReq.data.id).select();
  check('organizer cannot tamper with grab_package or ai_status', !!tamperRes.error && tamperRes.error.message.includes('Only Grab staff'), JSON.stringify(tamperRes));
  // Staff sees backend rubric_version + evidence and package-specific ride terms in Approve modal.
  db.rules[0].review_line = 60;
  ({ w, d, errors } = open(SITE + '#grab/queue', db));
  await sleep(120);
  await signIn(w, d, 'reviewer@example.com', 'EventDemo-7419');
  await sleep(150);
  const aiCard = [...d.querySelectorAll('.qcard')].find(c => c.textContent.includes('Package Terms & AI Test'));
  check('staff card shows backend rubric version and evidence', !!aiCard && aiCard.textContent.includes('Rubric 2026-04-v1') && aiCard.textContent.includes('Venue in PDF: Koh Pich Hall') && aiCard.textContent.includes('Backend verified: 1,200 attendees'), aiCard ? aiCard.textContent : 'missing card');
  aiCard.querySelector('[data-act="approve"]').click(); await sleep(80);
  const pkgRadios = [...d.querySelectorAll('#decide input[name="pkg"]')];
  pkgRadios[0].checked = true; pkgRadios[0].dispatchEvent(new w.Event('change', { bubbles: true })); await sleep(40);
  const termsTxt = d.querySelector('#decide [data-terms]').textContent;
  check('selected package terms include users, rides per user, discount % and KHR cap', termsTxt.includes('50% off') && termsTxt.includes('6,000 KHR per ride') && termsTxt.includes('2 rides per user') && termsTxt.includes('100 users') && !termsTxt.includes('1-week banner'), termsTxt);
  pkgRadios[1].checked = true; pkgRadios[1].dispatchEvent(new w.Event('change', { bubbles: true })); await sleep(40);
  const termsTxtB = d.querySelector('#decide [data-terms]').textContent;
  check('switching package updates terms to that package support only', termsTxtB.includes('1-week banner') && !termsTxtB.includes('6,000 KHR') && !termsTxtB.includes('Booth'), termsTxtB);
  w.close();
  // Audit check: chat text alone does not confirm agreement; confirm_agreement RPC sets immutable snapshot/version.
  db.messages.push({ id: crypto.randomUUID(), request_id: pkgReqId, sender_id: river.id, from_staff: false, body: 'Confirmed agreement for Package Terms & AI Test ($800).', created_at: now });
  const rRow = db.requests.find(x => x.id === pkgReqId);
  rRow.status = 'approved'; rRow.approved_amount = 800; rRow.grab_package = 'pk-a';
  const riverSb = makeFake(db);
  await riverSb.auth.signInWithPassword({ email: 'techclub@example.com', password: 'EventDemo-7419' });
  const nonOwnerAgree = await riverSb.rpc('confirm_agreement', { p_request_id: pkgReqId, p_version: '2026-04-v1', p_snapshot: { ok: true } });
  check('only the request organizer can call confirm_agreement', !!nonOwnerAgree.error, JSON.stringify(nonOwnerAgree));
  check('chat prefix alone does not set agreement_confirmed_at', !rRow.agreement_confirmed_at && !rRow.agreement_version, JSON.stringify(rRow.agreement_confirmed_at));
  // Audit check: failed PDF scan shows Verification unavailable with no AI pick button highlight.
  const failDocReqId = crypto.randomUUID();
  db.requests.push({
    id: failDocReqId, code: 'FAILPDF1', organizer_id: river.id, created_at: now, name: 'Unchecked PDF Event', event_type: 1,
    event_date: day(45), venue: 'Koh Pich', in_area: true, rival_sponsor: false, people: 1200, audience: 4,
    under25: 5, parking: 1, ends: 2, proof: 5, visibility: [0, 1, 2], promotion: 'Social', ask_rides: true,
    booth_fee: 0, ask_pickup: false, ask_app: false, proof_link: '', notes: '', status: 'submitted', decision_note: '',
    approved_amount: null, reviewed_at: null, doc_path: 'org/unchecked.pdf', doc_name: 'unchecked.pdf'
  });
  ({ w, d, errors } = open(SITE + '#grab/queue', db, x => x.localStorage.setItem('ep-doc-scans', JSON.stringify({ 'org/unchecked.pdf': { failed: true, status: 'error' } }))));
  await sleep(120);
  await signIn(w, d, 'reviewer@example.com', 'EventDemo-7419');
  await sleep(150);
  const unchkCard = [...d.querySelectorAll('.qcard')].find(c => c.textContent.includes('Unchecked PDF Event'));
  check('failed PDF scan shows Verification unavailable and does not highlight Approve', !!unchkCard && unchkCard.textContent.includes('Verification unavailable') && !unchkCard.querySelector('.act.pick'), unchkCard ? unchkCard.textContent : 'missing');
  w.close();
  console.log(fails ? fails + ' FAILED' : 'ALL PASSED');
  process.exitCode = fails ? 1 : 0;
})();
