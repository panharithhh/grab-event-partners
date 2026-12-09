// Fakes for the Telegram side of the tests: the tma function and Telegram.WebApp inside the Mini App.
const crypto = require('crypto');

// A fake of supabase/functions/tma. db.tgInit maps launch data to the Telegram user it stands for.
exports.tmaFake = function tmaFake(db) {
  db.tokens = db.tokens || {};
  const signIn = id => { const t = 'tok-' + crypto.randomUUID(); db.tokens[t] = id; return { state: 'approved', token_hash: t, user: id }; };
  return function tma(body, uid) {
    const u = (db.tgInit || {})[body.init];
    if (!u) return { state: 'invalid' };
    const signin = () => {
      const org = db.organizers.find(o => Number(o.tg_chat_id) === u.id);
      if (org) return signIn(org.id);
      const st = db.staff.find(s => Number(s.tg_user_id) === u.id);
      if (st) return signIn(st.user_id);
      return { state: 'new', name: [u.first_name, u.last_name].filter(Boolean).join(' ') };
    };
    if (body.action === 'signin') return signin();
    if (body.action === 'register') {
      if (String(body.org_name || '').length < 2 || String(body.contact_name || '').length < 2 || !/^\+?[\d\s\-().]{6,20}$/.test(body.phone || '')) return { state: 'bad' };
      const known = signin();
      if (known.state !== 'new') return known;
      const id = crypto.randomUUID();
      db.users.push({ id, email: 'tg-' + u.id + '@telegram.example.com', password: null });
      db.organizers.push({ id, email: '', org_name: body.org_name, contact_name: body.contact_name, phone: body.phone, telegram: u.username ? '@' + u.username : '', tg_chat_id: u.id, verified: false, created_at: new Date().toISOString() });
      return signIn(id);
    }
    if (body.action === 'link') {
      if (!uid) return { ok: false };
      const st = db.staff.find(s => s.user_id === uid);
      if (st) { db.staff.forEach(s => { if (Number(s.tg_user_id) === u.id) s.tg_user_id = null; }); st.tg_user_id = u.id; return { ok: true, as: 'staff' }; }
      const org = db.organizers.find(o => o.id === uid);
      if (!org) return { ok: false };
      if (org.tg_chat_id) return { ok: Number(org.tg_chat_id) === u.id, as: 'organizer' };
      if (db.organizers.some(o => Number(o.tg_chat_id) === u.id)) return { ok: false, as: 'organizer' };
      org.tg_chat_id = u.id;
      return { ok: true, as: 'organizer' };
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
    requestContact(cb) { cb(true, { responseUnsafe: { contact: { phone_number: '85512345678' } } }); },
    openLink(u) { tg.opened = u; }, openTelegramLink(u) { tg.openedTg = u; }
  };
  w.Telegram = { WebApp: tg };
  return tg;
};
