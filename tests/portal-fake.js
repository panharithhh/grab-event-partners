// A fake of supabase/functions/portal for the tests: the same answers and rules, kept in memory.
// db.tg collects the messages the bot would send. A test plays the owner by changing a request's status.
const crypto = require('crypto');
const WAIT = 120;

module.exports = function portalFake(db) {
  db.portal_links = db.portal_links || [];
  db.devices = db.devices || [];
  db.login_requests = db.login_requests || [];
  db.tokens = db.tokens || {};
  db.tg = db.tg || [];
  const age = r => (Date.now() - new Date(r.created_at).getTime()) / 1000;
  const signIn = org => { const t = 'tok-' + crypto.randomUUID(); db.tokens[t] = org; return { state: 'approved', token_hash: t, user: org }; };
  const trusted = d => d && d.status === 'trusted' && d.trusted_until && new Date(d.trusted_until) > new Date();

  return function portal(body, uid, sessionId) {
    if (body.action === 'start') {
      const link = db.portal_links.find(l => l.code === body.code);
      const org = link && db.organizers.find(o => o.id === link.organizer_id && o.tg_chat_id);
      if (!org) return { state: 'invalid' };
      const dev = db.devices.find(d => d.organizer_id === org.id && d.device_key === body.device_key);
      if (dev && dev.status === 'blocked') return { state: 'blocked' };
      if (trusted(dev)) { dev.last_seen = new Date().toISOString(); return signIn(org.id); }
      const open = db.login_requests.find(r => r.organizer_id === org.id && r.device_key === body.device_key && r.status === 'pending' && age(r) < WAIT);
      if (open) return { state: 'pending', request: open.id, secret: open.secret, wait: Math.ceil(WAIT - age(open)) };
      if (db.login_requests.filter(r => r.organizer_id === org.id && ['denied', 'expired'].includes(r.status)).length >= 3) return { state: 'locked' };
      const r = { id: crypto.randomUUID(), organizer_id: org.id, device_key: body.device_key, label: body.label, secret: crypto.randomUUID(), status: 'pending', created_at: new Date().toISOString() };
      db.login_requests.push(r);
      db.tg.push({ chat: org.tg_chat_id, request: r.id, text: 'Someone is opening your Event Partner portal on ' + body.label + '.' });
      return { state: 'pending', request: r.id, secret: r.secret, wait: WAIT };
    }
    if (body.action === 'poll') {
      const r = db.login_requests.find(x => x.id === body.request);
      if (!r || r.secret !== body.secret || r.device_key !== body.device_key) return { state: 'invalid' };
      if (r.status === 'pending') {
        if (age(r) < WAIT) return { state: 'pending', wait: Math.ceil(WAIT - age(r)) };
        r.status = 'expired';
        return { state: 'expired' };
      }
      if (r.status !== 'approved') return { state: r.status };
      r.status = 'used';
      let dev = db.devices.find(d => d.organizer_id === r.organizer_id && d.device_key === r.device_key);
      if (dev && dev.status === 'blocked') return { state: 'blocked' };
      if (!dev) { dev = { id: crypto.randomUUID(), organizer_id: r.organizer_id, device_key: r.device_key, created_at: new Date().toISOString() }; db.devices.push(dev); }
      Object.assign(dev, { label: r.label, status: 'trusted', trusted_until: new Date(Date.now() + 30 * 864e5).toISOString(), last_seen: new Date().toISOString(), session_id: null });
      return signIn(r.organizer_id);
    }
    if (body.action === 'check') {
      if (!uid) return { error: 'Sign in first.' };
      const org = db.organizers.find(o => o.id === uid);
      if (!org || !org.tg_chat_id) return { ok: true };
      const dev = db.devices.find(d => d.organizer_id === uid && d.device_key === body.device_key);
      if (!trusted(dev)) return { ok: false, reason: dev && dev.status === 'trusted' ? 'expired' : dev ? dev.status : 'unknown' };
      Object.assign(dev, { session_id: sessionId, last_seen: new Date().toISOString() });
      return { ok: true, device: dev.id, until: dev.trusted_until };
    }
    if (body.action === 'remove') {
      if (!uid) return { error: 'Sign in first.' };
      const dev = db.devices.find(d => d.id === body.device && d.organizer_id === uid);
      if (!dev) return { error: 'Unknown device.' };
      Object.assign(dev, { status: 'removed', trusted_until: null, session_id: null });
      return { ok: true };
    }
    return { error: 'Unknown action.' };
  };
};
