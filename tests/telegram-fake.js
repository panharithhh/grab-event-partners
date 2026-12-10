// Fakes for the server side of sign-in in the tests: the tma, portal and admin functions, and Telegram.WebApp
// inside the Mini App.
const crypto = require('crypto');

// A one-time sign-in token for an account, like Supabase's magic link. The app's verifyOtp uses it once.
const tokenFor = (db, id) => { db.tokens = db.tokens || {}; const t = 'tok-' + crypto.randomUUID(); db.tokens[t] = id; return { state: 'approved', token_hash: t, user: id }; };
const newCode = () => crypto.randomBytes(32).toString('base64url');
const LINK_MS = 15 * 60000;

// A fake of supabase/functions/tma. db.tgInit maps launch data to the Telegram user it stands for.
// db.tgOpen keeps the account each Telegram user has open: 'organizer', 'staff', or null after a sign-out.
// Links: db.onceLinks (code -> account) signs in, db.joinLinks (code -> Telegram user) sets up a new organizer.
exports.tmaFake = function tmaFake(db) {
  db.tgOpen = db.tgOpen || {};
  return function tma(body) {
    const u = (db.tgInit || {})[body.init];
    if (!u) return { state: 'invalid' };
    // The accounts linked to this Telegram user, organizer first. A Grab account that an admin turned off is left out.
    const accounts = () => {
      const list = [];
      const org = db.organizers.find(o => Number(o.tg_chat_id) === u.id);
      if (org) list.push({ kind: 'organizer', id: org.id, name: org.org_name });
      const st = db.staff.find(s => Number(s.tg_user_id) === u.id && !s.disabled_at);
      if (st) list.push({ kind: 'staff', id: st.user_id, name: st.display_name });
      return list;
    };
    const name = [u.first_name, u.last_name].filter(Boolean).join(' ');
    if (body.action === 'launch') {
      const list = accounts(), open = db.tgOpen[u.id];
      if (open === null && list.length) return { state: 'out', name, accounts: list.map(a => ({ kind: a.kind, name: a.name })) };
      const a = list.find(x => x.kind === open) || list[0];
      // Only one link works at a time: an older unused one stops.
      if (a) {
        db.onceLinks = db.onceLinks || {};
        for (const [k, l] of Object.entries(db.onceLinks)) if (l.user === a.id && !l.used) delete db.onceLinks[k];
        const code = newCode();
        db.onceLinks[code] = { user: a.id, expires: Date.now() + LINK_MS };
        return { state: 'link', kind: a.kind, name: a.name, code };
      }
      db.joinLinks = db.joinLinks || {};
      for (const [k, l] of Object.entries(db.joinLinks)) if (l.tg.id === u.id && !l.used) delete db.joinLinks[k];
      const code = newCode();
      db.joinLinks[code] = { tg: u, name, expires: Date.now() + LINK_MS };
      return { state: 'new', name, code };
    }
    if (body.action === 'signout') { db.tgOpen[u.id] = null; return { ok: true }; }
    if (body.action === 'pick') {
      const a = accounts().find(x => x.kind === body.kind);
      if (!a) return { ok: false };
      db.tgOpen[u.id] = a.kind;
      return { ok: true };
    }
    return { error: 'Unknown action.' };
  };
};

// The bot's /logout (supabase/functions/tg-bot): this Telegram user is signed out of Event Partner.
exports.botLogout = function botLogout(db, tgId) {
  (db.tgOpen = db.tgOpen || {})[tgId] = null;
};

// A fake of supabase/functions/portal. A link works once, before it expires. A sign-up link is used up only when
// the account is made.
exports.portalFake = function portalFake(db) {
  return function portal(body) {
    if (body.action === 'exchange') {
      const j = (db.joinLinks || {})[body.code];
      if (j) return j.used || j.expires < Date.now() ? { state: 'invalid' } : { state: 'join', name: j.name };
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

// A stand-in for Telegram.WebApp inside the Mini App. It records what the app asks Telegram to do.
exports.fakeTelegram = function fakeTelegram(w, init, user) {
  const tg = {
    initData: init, initDataUnsafe: { user }, version: '8.0', platform: 'ios',
    isVersionAtLeast: () => true, ready() { tg.readied = true; }, expand() {},
    setHeaderColor(c) { tg.header = c; }, setBackgroundColor() {}, setBottomBarColor() {}, disableVerticalSwipes() { tg.noSwipe = true; },
    BackButton: { isVisible: false, show() { this.isVisible = true; }, hide() { this.isVisible = false; }, onClick(cb) { this.cb = cb; } },
    HapticFeedback: { notificationOccurred(t) { tg.haptic = t; } },
    enableClosingConfirmation() { tg.askClose = true; }, disableClosingConfirmation() { tg.askClose = false; },
    openLink(u) { tg.opened = u; (tg.links = tg.links || []).push(u); }, openTelegramLink(u) { tg.openedTg = u; }
  };
  w.Telegram = { WebApp: tg };
  return tg;
};
