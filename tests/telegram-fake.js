// Fakes for the Telegram side of the tests: the tma function and Telegram.WebApp inside the Mini App.
const crypto = require('crypto');

// A one-time sign-in token for an account, like Supabase's magic link. The app's verifyOtp uses it once.
const tokenFor = (db, id) => { db.tokens = db.tokens || {}; const t = 'tok-' + crypto.randomUUID(); db.tokens[t] = id; return { state: 'approved', token_hash: t, user: id }; };

// A fake of supabase/functions/tma. db.tgInit maps launch data to the Telegram user it stands for.
// db.tgOpen keeps the account each Telegram user has open: 'organizer', 'staff', or null after a sign-out.
exports.tmaFake = function tmaFake(db) {
  db.tgOpen = db.tgOpen || {};
  db.tgOutAt = db.tgOutAt || {}; // when each Telegram user last signed out: in the app, or with the bot's /logout
  return function tma(body, uid) {
    const u = (db.tgInit || {})[body.init];
    if (!u) return { state: 'invalid' };
    const accounts = () => {
      const list = [];
      const org = db.organizers.find(o => Number(o.tg_chat_id) === u.id);
      if (org) list.push({ kind: 'organizer', id: org.id, name: org.org_name });
      const st = db.staff.find(s => Number(s.tg_user_id) === u.id);
      if (st) list.push({ kind: 'staff', id: st.user_id, name: st.display_name });
      return list;
    };
    const name = [u.first_name, u.last_name].filter(Boolean).join(' ');
    const signin = () => {
      const list = accounts(), open = db.tgOpen[u.id], out_at = db.tgOutAt[u.id] || null;
      if (open === null && list.length) return { state: 'out', name, out_at, accounts: list.map(a => ({ kind: a.kind, name: a.name })) };
      const a = list.find(x => x.kind === open) || list[0];
      return a ? Object.assign(tokenFor(db, a.id), { out_at }) : { state: 'new', name, out_at };
    };
    if (body.action === 'signin') return signin();
    if (body.action === 'signout') { db.tgOpen[u.id] = null; db.tgOutAt[u.id] = new Date().toISOString(); return { ok: true }; }
    if (body.action === 'pick') {
      const a = accounts().find(x => x.kind === body.kind);
      if (!a) return { ok: false };
      db.tgOpen[u.id] = a.kind;
      return { ok: true };
    }
    if (body.action === 'register') {
      if (String(body.org_name || '').length < 2 || String(body.contact_name || '').length < 2 || !/^\+?[\d\s\-().]{6,20}$/.test(body.phone || '')) return { state: 'bad' };
      const known = accounts().find(a => a.kind === 'organizer');
      db.tgOpen[u.id] = 'organizer';
      if (known) return tokenFor(db, known.id);
      const id = crypto.randomUUID();
      db.users.push({ id, email: 'tg-' + u.id + '@telegram.example.com', password: null });
      db.organizers.push({ id, email: '', org_name: body.org_name, contact_name: body.contact_name, phone: body.phone, telegram: u.username ? '@' + u.username : '', tg_chat_id: u.id, verified: false, created_at: new Date().toISOString() });
      return tokenFor(db, id);
    }
    if (body.action === 'link') {
      const r = link(uid);
      if (r.ok) db.tgOpen[u.id] = r.as;
      return r;
    }
    return { error: 'Unknown action.' };
    function link(uid) {
      if (!uid) return { ok: false };
      // The demo accounts are shared, so they are never linked to one person's Telegram.
      const who = db.users.find(x => x.id === uid);
      if (who && who.app_metadata && who.app_metadata.demo) return { ok: false, demo: true };
      const st = db.staff.find(s => s.user_id === uid);
      if (st) { db.staff.forEach(s => { if (Number(s.tg_user_id) === u.id) s.tg_user_id = null; }); st.tg_user_id = u.id; return { ok: true, as: 'staff' }; }
      const org = db.organizers.find(o => o.id === uid);
      if (!org) return { ok: false };
      if (org.tg_chat_id) return { ok: Number(org.tg_chat_id) === u.id, as: 'organizer' };
      if (db.organizers.some(o => Number(o.tg_chat_id) === u.id)) return { ok: false, as: 'organizer' };
      org.tg_chat_id = u.id;
      return { ok: true, as: 'organizer' };
    }
  };
};

// The bot's /logout (supabase/functions/tg-bot): this Telegram user is signed out of Event Partner.
exports.botLogout = function botLogout(db, tgId) {
  (db.tgOpen = db.tgOpen || {})[tgId] = null;
  (db.tgOutAt = db.tgOutAt || {})[tgId] = new Date(Date.now() + 1).toISOString();
};

// A fake of supabase/functions/portal. db.onceLinks maps a one-time code from the bot's /link to its account.
// A code works once, before it expires.
exports.portalFake = function portalFake(db) {
  return function portal(body) {
    if (body.action !== 'exchange') return { error: 'Unknown action.' };
    const l = (db.onceLinks || {})[body.code];
    if (!l || l.used || l.expires < Date.now()) return { state: 'invalid' };
    l.used = true;
    return tokenFor(db, l.user);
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
    requestContact(cb) { cb(true, { responseUnsafe: { contact: { phone_number: '85512345678' } } }); },
    openLink(u) { tg.opened = u; }, openTelegramLink(u) { tg.openedTg = u; }
  };
  w.Telegram = { WebApp: tg };
  return tg;
};
