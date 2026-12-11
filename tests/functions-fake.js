// Fakes of the server functions in the tests: portal (one-time links: sign in, and sign up a new organizer)
// and admin (the Grab accounts). The bot makes the links: a test puts them in db.onceLinks and db.joinLinks.
const crypto = require('crypto');

// A one-time sign-in token for an account, like Supabase's magic link. The app's verifyOtp uses it once.
const tokenFor = (db, id) => { db.tokens = db.tokens || {}; const t = 'tok-' + crypto.randomUUID(); db.tokens[t] = id; return { state: 'approved', token_hash: t, user: id }; };
const newCode = () => crypto.randomBytes(32).toString('base64url');
const LINK_MS = 15 * 60000;

// What the bot (/start, /link, a chat message's button) puts in a link button. Only one link of an account works.
exports.botLink = function botLink(db, userId) {
  db.onceLinks = db.onceLinks || {};
  for (const [k, l] of Object.entries(db.onceLinks)) if (l.user === userId && !l.used) delete db.onceLinks[k];
  const code = newCode();
  db.onceLinks[code] = { user: userId, expires: Date.now() + LINK_MS };
  return code;
};
// What the bot gives someone new: a sign-up link for their Telegram.
exports.botJoin = function botJoin(db, tg) {
  db.joinLinks = db.joinLinks || {};
  const code = newCode();
  db.joinLinks[code] = { tg, name: [tg.first_name, tg.last_name].filter(Boolean).join(' '), expires: Date.now() + LINK_MS };
  return code;
};

// A fake of supabase/functions/portal. A link works once, before it expires. A sign-up link is used up only when
// the account is made.
// The bot's Open Event Partner link (?bind=): 43 characters. In the tests, a B and then B letters or digits.
const BIND_RE = /^B[B0-9]{42}$/;
exports.portalFake = function portalFake(db) {
  return function portal(body, uid) {
    if (body.action === 'exchange') {
      const j = (db.joinLinks || {})[body.code];
      if (j) { if (j.used || j.opened || j.expires < Date.now()) return { state: 'invalid' }; j.opened = true; return { state: 'join', name: j.name }; }
      const l = (db.onceLinks || {})[body.code];
      if (!l || l.used || l.expires < Date.now()) return { state: 'invalid' };
      l.used = true;
      return tokenFor(db, l.user);
    }
    if (body.action === 'register') {
      const org = String(body.org_name || '').trim(), contact = String(body.contact_name || '').trim(), phone = String(body.phone || '').trim();
      if (org.length < 2 || contact.length < 2 || !/^\+?[\d\s\-().]{6,20}$/.test(phone)) return { state: 'bad' };
      const j = (db.joinLinks || {})[body.code];
      if (!j || j.used || j.expires < Date.now()) return { state: 'invalid' };
      j.used = true;
      const u = j.tg;
      (db.tgOpen = db.tgOpen || {})[u.id] = 'organizer';
      const known = db.organizers.find(o => Number(o.tg_chat_id) === u.id);
      if (known) return tokenFor(db, known.id);
      const id = crypto.randomUUID();
      db.users.push({ id, email: 'tg-' + u.id + '@telegram.example.com', password: null });
      db.organizers.push({ id, email: '', org_name: org, contact_name: contact, phone, telegram: u.username ? '@' + u.username : '', tg_chat_id: u.id, verified: false, created_at: new Date().toISOString() });
      return tokenFor(db, id);
    }
    if (body.action === 'bind') {
      if (!uid) return { state: 'signin' };
      db.usedBind = db.usedBind || {};
      if (!BIND_RE.test(body.code || '') || db.usedBind[body.code]) return { state: 'invalid' };
      db.usedBind[body.code] = true;
      const st = db.staff.find(x => x.user_id === uid), o = db.organizers.find(x => x.id === uid);
      if (st) st.tg_user_id = 777; else if (o) o.tg_chat_id = 777; else return { state: 'invalid' };
      return { state: 'ok', kind: st ? 'staff' : 'organizer' };
    }
    if (body.action === 'openbind') {
      db.openedBind = db.openedBind || {}; db.usedBind = db.usedBind || {};
      if (!BIND_RE.test(body.code || '') || db.openedBind[body.code] || db.usedBind[body.code]) return { state: 'invalid' };
      db.openedBind[body.code] = true;
      return { state: 'ok' };
    }
    if (body.action === 'unlink') {
      if (!uid) return { state: 'signin' };
      const st = db.staff.find(x => x.user_id === uid), o = db.organizers.find(x => x.id === uid);
      if (st) st.tg_user_id = null; if (o) o.tg_chat_id = null;
      db.unlinked = (db.unlinked || []).concat([uid]);
      return { state: 'ok' };
    }
    if (body.action === 'connect') {
      if (!uid) return { state: 'signin' };
      const code = 'C'.repeat(32);
      db.loginLinks = (db.loginLinks || []).concat([{ purpose: 'connect', user_id: uid, code }]);
      return { state: 'ok', code };
    }
    if (body.action === 'signup') {
      // Sign-up needs the bot's link, opened in this browser and not used yet. The new account is linked to that Telegram.
      db.openedBind = db.openedBind || {}; db.usedBind = db.usedBind || {};
      const code = String(body.code || '');
      if (!BIND_RE.test(code) || !db.openedBind[code] || db.usedBind[code]) return { state: 'nolink' };
      const org = String(body.org_name || '').trim(), contact = String(body.contact_name || '').trim(), phone = String(body.phone || '').trim();
      const email = String(body.email || '').trim().toLowerCase(), password = String(body.password || '');
      if (org.length < 2 || contact.length < 2 || !/^\+?[\d\s\-().]{6,20}$/.test(phone)) return { state: 'bad' };
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || password.length < 8) return { state: 'bad' };
      if (db.users.some(u => u.email === email)) return { state: 'taken' };
      db.usedBind[code] = true;
      const id = crypto.randomUUID();
      db.users.push({ id, email, password });
      db.organizers.forEach(o => { if (o.tg_chat_id === 777) o.tg_chat_id = null; });
      db.organizers.push({ id, email, org_name: org, contact_name: contact, phone, telegram: '', tg_chat_id: 777, verified: false, created_at: new Date().toISOString() });
      return { state: 'ok', linked: true };
    }
    return { error: 'Unknown action.' };
  };
};

// A fake of supabase/functions/admin: only an admin (app_metadata.admin) makes and changes the Grab accounts.
// Each change goes into the history.
exports.adminFake = function adminFake(db) {
  return function admin(body, uid) {
    const me = db.users.find(u => u.id === uid);
    if (!me) return { status: 401, error: 'Sign in first.' };
    if (!(me.app_metadata && me.app_metadata.admin)) return { status: 403, error: 'Only an admin can do this.' };
    const log = (action, subject, details) => {
      db.activity = db.activity || [];
      db.actClock = Math.max(Date.now(), (db.actClock || 0) + 1);
      db.activity.push({ id: db.activity.length + 1, at: new Date(db.actClock).toISOString(), actor: me.id, actor_name: (me.user_metadata && me.user_metadata.name) || me.email, action, request_id: null, organizer_id: null, subject, details: details || {} });
    };
    if (body.action === 'list') {
      return { accounts: db.staff.map(s => {
        const u = db.users.find(x => x.id === s.user_id) || {};
        return { user_id: s.user_id, name: s.display_name, email: u.email || '', created_at: s.created_at || '', last_sign_in_at: u.last_sign_in_at || null, off: !!s.disabled_at, telegram: !!s.tg_user_id, demo: !!(u.app_metadata && u.app_metadata.demo) };
      }) };
    }
    if (body.action === 'add') {
      const name = String(body.name || '').trim(), email = String(body.email || '').trim().toLowerCase(), pw = String(body.password || '');
      if (name.length < 2) return { error: 'name' };
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { error: 'email' };
      if (pw.length < 8 || pw.length > 72) return { error: 'password' };
      if (db.users.some(u => u.email === email)) return { error: 'taken' };
      const id = crypto.randomUUID();
      db.users.push({ id, email, password: pw, user_metadata: { account_type: 'staff', name } });
      db.staff.push({ user_id: id, display_name: name, created_at: new Date().toISOString() });
      log('account_add', name, { email });
      return { ok: true, user_id: id };
    }
    const s = db.staff.find(x => x.user_id === body.user_id);
    if (body.action === 'off' || body.action === 'on') {
      if (!s) return { error: 'not_found' };
      if (body.user_id === uid) return { error: 'self' };
      const u = db.users.find(x => x.id === s.user_id);
      u.banned = body.action === 'off';
      s.disabled_at = body.action === 'off' ? new Date().toISOString() : null;
      log(body.action === 'off' ? 'account_off' : 'account_on', s.display_name);
      return { ok: true };
    }
    if (body.action === 'password') {
      if (!s) return { error: 'not_found' };
      const pw = String(body.password || '');
      if (pw.length < 8 || pw.length > 72) return { error: 'password' };
      db.users.find(x => x.id === s.user_id).password = pw;
      log('password', s.display_name);
      return { ok: true };
    }
    return { error: 'Unknown action.' };
  };
};
