// A fake Supabase for the tests. The tables have the same access rules as the database, and the history (activity)
// is written the way the database triggers write it. Sign-in, and the server functions portal, admin and notify.
const crypto = require('crypto');
const { portalFake, adminFake } = require('./functions-fake');

exports.makeFake = function makeFake(db) {
  let session = db.presetSession || null; const listeners = [];
  db.presetSession = null;
  const portal = portalFake(db), admin = adminFake(db);
  const uid = () => session && session.user.id;
  const me = () => db.users.find(u => u.id === uid());
  // A Grab account that an admin turned off is not Grab staff any more.
  const isStaff = () => db.staff.some(s => s.user_id === uid() && !s.disabled_at);
  const isAdmin = () => { const u = me(); return !!(u && u.app_metadata && u.app_metadata.admin); };
  const ownReq = id => db.requests.some(r => r.id === id && r.organizer_id === uid());
  const visible = t => t === 'app_settings' ? (db.app_settings || [])
    : t === 'activity' ? (isStaff() || isAdmin() ? (db.activity = db.activity || []) : [])
    : t === 'decisions' ? (isStaff() ? db.decisions : [])
    : t === 'messages' ? (isStaff() ? db.messages : db.messages.filter(m => ownReq(m.request_id)))
    : t === 'rules' ? db.rules
    : t === 'staff' ? db.staff.filter(r => r.user_id === uid())
    : t === 'organizers' ? (isStaff() ? db.organizers : db.organizers.filter(r => r.id === uid()))
    : (isStaff() ? db.requests : db.requests.filter(r => r.organizer_id === uid()));

  // The history, like the triggers in supabase/schema.sql: who did what, and when.
  const actorName = () => {
    const s = db.staff.find(x => x.user_id === uid());
    if (s) return s.display_name;
    const u = me() || {};
    return (u.user_metadata && u.user_metadata.name) || u.email || '';
  };
  const strip = o => Object.fromEntries(Object.entries(o).filter(([, v]) => v != null));
  const logAct = (action, extra) => {
    db.activity = db.activity || [];
    db.actClock = Math.max(Date.now(), (db.actClock || 0) + 1);
    db.activity.push(Object.assign({ id: db.activity.length + 1, at: new Date(db.actClock).toISOString(), actor: uid(), actor_name: actorName(), action, request_id: null, organizer_id: null, subject: '', details: {} }, extra));
  };
  const logRequest = (o, n) => {
    const base = { request_id: n.id, organizer_id: n.organizer_id, subject: n.name };
    if (o.status !== n.status) {
      logAct({ approved: 'approve', declined: 'decline', info: 'info' }[n.status] || 'reopen',
        Object.assign({}, base, { details: strip({ amount: n.status === 'approved' ? n.approved_amount : null, note: n.decision_note || null }) }));
    } else if (n.status === 'info' && o.decision_note !== n.decision_note) {
      // Grab asks again, with a new question.
      logAct('info', Object.assign({}, base, { details: strip({ note: n.decision_note || null }) }));
    } else if (n.status === 'approved' && o.approved_amount !== n.approved_amount) {
      logAct('amount', Object.assign({}, base, { details: { amount: n.approved_amount, was: o.approved_amount } }));
    }
    if (o.result_rides !== n.result_rides || o.result_new_users !== n.result_new_users || o.result_spent !== n.result_spent) {
      logAct('results', Object.assign({}, base, { details: strip({ rides: n.result_rides, new_users: n.result_new_users, spent: n.result_spent }) }));
    }
  };
  const logRules = (o, n) => {
    const diff = keys => { const d = {}; keys.forEach(k => { if (JSON.stringify(o[k]) !== JSON.stringify(n[k])) d[k] = [o[k], n[k]]; }); return d; };
    const b = diff(['budget', 'max_off', 'take_pct', 'rides_per_rider']), r = diff(['weights', 'review_line', 'keep_pct', 'min_people', 'min_weeks']);
    if (Object.keys(b).length) logAct('budget', { details: b });
    if (Object.keys(r).length) logAct('rules', { details: r });
  };

  class B {
    constructor(t) { this.t = t; this.op = 'select'; this.f = []; this.ord = null; this.mode = null; this.lim = 0; }
    select() { return this; } eq(c, v) { this.f.push([c, v]); return this; } order(c, o) { this.ord = [c, o && o.ascending === false ? -1 : 1]; return this; }
    limit(n) { this.lim = n; return this; }
    single() { this.mode = 'single'; return this; } maybeSingle() { this.mode = 'maybe'; return this; }
    update(p) { this.op = 'update'; this.p = p; return this; } insert(p) { this.op = 'insert'; this.p = p; return this; } upsert(p) { this.op = 'upsert'; this.p = p; return this; } delete() { this.op = 'delete'; return this; }
    then(res, rej) { try { res(this.exec()); } catch (e) { rej(e); } }
    exec() {
      if (!uid() && this.t !== 'app_settings') return { data: null, error: { message: 'permission denied' } };
      let rows = visible(this.t).filter(r => this.f.every(([c, v]) => String(r[c]) === String(v)));
      if (this.op !== 'select' && this.t === 'activity') return { data: null, error: { message: 'permission denied for table activity' } };
      if (this.op === 'upsert' && this.t === 'decisions') {
        if (!isStaff()) return { data: null, error: { message: 'new row violates row-level security policy for table "decisions"' } };
        db.decisions = db.decisions.filter(x => x.request_id !== this.p.request_id);
        const dd = Object.assign({ decided_at: new Date().toISOString() }, this.p); db.decisions.push(dd); rows = [dd];
        // The reason goes with that decision in the history.
        const last = (db.activity || []).filter(a => a.request_id === this.p.request_id && a.action === this.p.action).pop();
        if (last) last.details = Object.assign({}, last.details, { reason: this.p.reason });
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
        if (this.t !== 'requests') return { data: null, error: { message: 'not allowed' } };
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
        else if (this.t === 'rules' && !isStaff() && !isAdmin()) rows = [];
        else if (this.t === 'rules' && !isAdmin() && ['weights', 'review_line', 'keep_pct', 'min_people', 'min_weeks', 'max_off', 'take_pct', 'rides_per_rider'].some(k => k in this.p)) return { data: null, error: { message: 'Only the Event Partner team can change the scoring rules' } };
        else rows.forEach(r => {
          const before = JSON.parse(JSON.stringify(r));
          Object.assign(r, this.p);
          if (this.t === 'requests' && 'status' in this.p) r.reviewed_at = new Date().toISOString();
          if (this.t === 'rules') r.updated_at = new Date().toISOString();
          if (this.t === 'rules' && (isStaff() || isAdmin())) logRules(before, r);
          if (!isStaff()) return;
          if (this.t === 'requests') logRequest(before, r);
          if (this.t === 'organizers' && !!before.verified !== !!r.verified) logAct(r.verified ? 'verify' : 'unverify', { organizer_id: r.id, subject: r.org_name });
        });
      } else if (this.op === 'delete') {
        rows = rows.filter(r => isStaff() || ['submitted', 'info'].includes(r.status));
        db.requests = db.requests.filter(r => !rows.includes(r)); rows = [];
      }
      if (this.ord) rows = rows.slice().sort((a, b) => (a[this.ord[0]] > b[this.ord[0]] ? 1 : -1) * this.ord[1]);
      if (this.lim) rows = rows.slice(0, this.lim);
      rows = JSON.parse(JSON.stringify(rows));
      if (this.mode === 'single') return rows.length === 1 ? { data: rows[0], error: null } : { data: null, error: { message: 'single row expected' } };
      if (this.mode === 'maybe') return { data: rows[0] || null, error: null };
      return { data: this.op === 'delete' ? null : rows, error: null };
    }
  }
  const userOf = u => ({ id: u.id, email: u.email, app_metadata: u.app_metadata || {}, user_metadata: u.user_metadata || {} });
  const start = u => {
    u.last_sign_in_at = new Date().toISOString();
    session = { id: crypto.randomUUID(), user: userOf(u) };
    listeners.forEach(l => l('SIGNED_IN', session));
    return session;
  };
  const fnError = (status, error) => ({ data: null, error: { message: 'Edge Function returned a non-2xx status code', context: { status, json: async () => ({ error }) } } });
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
      if (name === 'portal') return { data: portal(body, uid()), error: null };
      if (name === 'admin') { const r = admin(body, uid()); return r.status ? fnError(r.status, r.error) : { data: r, error: null }; }
      return fnError(404, 'Not found.');
    } },
    auth: {
      getSession: async () => ({ data: { session } }),
      signInWithPassword: async ({ email, password }) => {
        const u = db.users.find(x => x.email === email && x.password === password);
        if (!u) return { data: { user: null, session: null }, error: { message: 'Invalid login credentials' } };
        if (u.banned) return { data: { user: null, session: null }, error: { message: 'User is banned' } };
        const s = start(u);
        return { data: { user: s.user, session: s }, error: null };
      },
      // The one-time token from the tma and portal functions. It works once.
      verifyOtp: async ({ token_hash, type }) => {
        const id = type === 'email' && db.tokens && db.tokens[token_hash];
        if (!id) return { data: { user: null, session: null }, error: { message: 'Email link is invalid or has expired' } };
        delete db.tokens[token_hash];
        return { data: { session: start(db.users.find(x => x.id === id)) }, error: null };
      },
      updateUser: async ({ password }) => {
        const u = me();
        if (!u) return { data: { user: null }, error: { message: 'Auth session missing!' } };
        if (password === u.password) return { data: { user: null }, error: { message: 'New password should be different from the old password.' } };
        u.password = password;
        return { data: { user: userOf(u) }, error: null };
      },
      signOut: async (o) => { if (o && o.scope === 'others') { db.signedOutOthers = (db.signedOutOthers || 0) + 1; return { error: null }; } session = null; listeners.forEach(l => l('SIGNED_OUT', null)); return { error: null }; },
      onAuthStateChange: cb => { listeners.push(cb); return { data: { subscription: { unsubscribe() {} } } }; }
    }
  };
};
