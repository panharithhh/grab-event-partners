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
    : t === 'rules' ? (isStaff() || isAdmin() ? db.rules : [])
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
        const row = Object.assign({ id, created_at: new Date().toISOString(), status: 'submitted', decision_note: '', organizer_id: uid(), approved_amount: null, result_rides: null, result_new_users: null, result_spent: null, ask_pickup: false, grab_package: null, discuss_packages: null, ai_status: 'idle', ai_assessment: null, rubric_version: null, agreement_version: null, agreement_snapshot: null, agreement_confirmed_at: null, agreement_confirmed_by: null }, this.p);
        if (!isStaff()) Object.assign(row, { status: 'submitted', decision_note: '', organizer_id: uid(), approved_amount: null, result_rides: null, result_new_users: null, result_spent: null, grab_package: null, discuss_packages: null, ai_status: 'idle', ai_assessment: null, rubric_version: null, agreement_version: null, agreement_snapshot: null, agreement_confirmed_at: null, agreement_confirmed_by: null });
        row.code = id.replace(/-/g, '').slice(0, 8).toUpperCase();
        db.requests.push(row); rows = [row];
      } else if (this.op === 'update') {
        if (this.t === 'requests' && !isStaff()) {
          for (const r of rows) {
            if (!['submitted', 'info'].includes(r.status)) return { data: null, error: { message: 'This request is already decided and cannot be changed' } };
            if ('status' in this.p || 'approved_amount' in this.p || 'decision_note' in this.p || ('grab_package' in this.p && this.p.grab_package !== r.grab_package) || ('discuss_packages' in this.p && JSON.stringify(this.p.discuss_packages) !== JSON.stringify(r.discuss_packages)) || ('ai_status' in this.p && this.p.ai_status !== r.ai_status) || ('ai_assessment' in this.p && JSON.stringify(this.p.ai_assessment) !== JSON.stringify(r.ai_assessment)) || ('rubric_version' in this.p && this.p.rubric_version !== r.rubric_version) || 'agreement_version' in this.p || 'agreement_snapshot' in this.p || 'agreement_confirmed_at' in this.p || 'agreement_confirmed_by' in this.p) return { data: null, error: { message: 'Only Grab staff can change review fields' } };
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
    rpc: async (name, args) => {
      const R = db.rules[0] || {};
      const evalReq = r => {
        const AUD_SCORES = [4, 5, 3, 2, 1, 3, 3, 2];
        const OLD_AUD = { 5: 5, 4: 4, 3: 3, 2: 2, 1: 1, 0: 0 };
        let audPts = 0;
        if (Array.isArray(r.audience_groups) && r.audience_groups.length) {
          audPts = Math.max(...r.audience_groups.map(i => AUD_SCORES[+i] ?? 0));
        } else if (r.audience != null) {
          audPts = OLD_AUD[+r.audience] ?? 3;
        }
        const ages = Array.isArray(r.age_groups) && r.age_groups.length ? r.age_groups.map(Number) : [];
        const agePts = ages.length ? (!ages.includes(0) ? 1 : ages.length === 1 ? 5 : ages.length === 2 ? 4 : 2) : (r.under25 != null ? +r.under25 : 2);
        const est = r.est_reach != null || r.est_rides != null;
        const hasProp = r.proposal && Array.isArray(r.proposal.packs) && r.proposal.packs.length > 0;
        const p0 = hasProp ? r.proposal.packs[0] : null;
        const proofPts = est
          ? (r.est_reach != null ? 2 : 0) + (r.est_rides != null ? 2 : 0) + (r.doc_path || (Array.isArray(r.brand_images) && r.brand_images.length) ? 1 : 0)
          : hasProp
            ? ((p0 && p0.ben && p0.ben.usage && p0.ben.usage.pct != null) || r.attend_source != null ? 2 : 0)
              + (Array.isArray(r.proposal.shared) && r.proposal.shared.length ? 2 : 0)
              + (r.doc_path || r.attend_proof || r.pudo_plan || (Array.isArray(r.brand_images) && r.brand_images.length) ? 1 : 0)
            : (r.id ? (+r.proof || 0) : 0);
        const VIS_PTS = [2, 1, 1, 1];
        const visArr = Array.isArray(r.visibility) ? r.visibility.map(Number) : [];
        let visPts = visArr.reduce((t, i) => t + (VIS_PTS[i] || 0), 0);
        if (hasProp) {
          if (!visArr.includes(0) && p0 && p0.ben && (p0.ben.social || p0.ben.passes || p0.ben.intro || (Array.isArray(p0.extra) && p0.extra.length))) visPts += 2;
          if (r.pudo === 0 && !visArr.includes(3)) visPts += 1;
        }
        visPts = Math.min(5, visPts);
        const s = [(audPts + agePts) / 2, Math.min(5, (+r.parking || 0) + (+r.ends || 0)), proofPts, visPts];
        const w = (R.weights || [30, 25, 20, 25]).map(Number);
        const wsum = w.reduce((a, b) => a + b, 0) || 1;
        const p = s.map((v, i) => v / 5 * w[i] / wsum * 100);
        const score = Math.round(p.reduce((a, b) => a + b, 0));
        const plan = (+r.people || 0) * (+R.keep_pct || 50) / 100;
        const riders = plan * (+R.take_pct || 15) / 100;
        let rides = riders * (+R.rides_per_rider || 2);
        let rideCost = r.ask_rides ? Math.round(rides * (+R.max_off || 1.5)) : 0;
        let booth = Math.round(+r.booth_fee || 0);
        let otherUsd = 0;
        if (r.proposal && Array.isArray(r.proposal.support) && r.proposal.support.length) {
          const sup = (r.grab_package && r.proposal.support.find(s => s.pkg === r.grab_package)) || r.proposal.support[0];
          const st = (sup && sup.types) || {};
          if (st.rides) {
            const u = st.rides.users != null ? +st.rides.users : riders;
            const rpu = st.rides.rides_per_user != null ? +st.rides.rides_per_user : (+R.rides_per_rider || 2);
            const perRide = st.rides.khr != null ? (+st.rides.khr / 4000) : (+R.max_off || 1.5);
            rides = u * rpu;
            rideCost = Math.round(rides * perRide);
          } else {
            rideCost = 0;
          }
          booth = Math.round(st.booth && st.booth.usd != null ? +st.booth.usd : 0);
          otherUsd = Math.round(st.other && st.other.usd != null ? +st.other.usd : 0);
        }
        const cost = rideCost + booth + otherUsd;
        const parseD = d => { const parts = String(d || '').slice(0, 10).split('-').map(Number); return new Date(parts[0] || 2000, (parts[1] || 1) - 1, parts[2] || 1); };
        const mid = d => { const x = new Date(d); x.setHours(0, 0, 0, 0); return x; };
        const dt = Math.round((parseD(r.event_date) - mid(new Date())) / 864e5);
        const sent = r.created_at ? mid(new Date(r.created_at)) : mid(new Date());
        const notice = Math.round((parseD(r.event_date) - sent) / 864e5);
        const fi = notice < (+R.min_weeks || 4) * 7 ? 0 : !r.in_area ? 1 : r.rival_sponsor ? 2 : plan < (+R.min_people || 500) ? 3 : -1;
        return { s, p, score, plan, riders, rides, rideCost, booth, cost, dt, notice, fi, proof: proofPts, vis: visPts, selected: fi < 0 && score >= (+R.review_line || 60), need_est: proofPts < 4, need_vis: visPts < 5, max_off: +R.max_off || 1.5, rides_per_rider: +R.rides_per_rider || 2 };
      };
      if (name === 'organizer_requests') {
        if (!uid()) return { data: null, error: { message: 'permission denied' } };
        const out = db.requests.filter(r => r.organizer_id === uid()).slice().sort((a, b) => String(a.event_date).localeCompare(String(b.event_date))).map(r => {
          const ev = evalReq(r);
          return Object.assign(JSON.parse(JSON.stringify(r)), { _dt: ev.dt, _fi: ev.fi, _selected: ev.selected, _need_est: ev.need_est, _need_vis: ev.need_vis, _max_off: ev.max_off, _rides: ev.rides_per_rider });
        });
        return { data: out, error: null };
      }
      if (name === 'staff_requests') {
        if (!isStaff()) return { data: null, error: { message: 'Only Grab staff can read all requests' } };
        const out = db.requests.slice().sort((a, b) => String(a.event_date).localeCompare(String(b.event_date))).map(r => Object.assign(JSON.parse(JSON.stringify(r)), { _c: evalReq(r) }));
        return { data: out, error: null };
      }
      if (name === 'reset_rules') {
        if (!isAdmin()) return { data: null, error: { message: 'Only admins can reset scoring rules' } };
        Object.assign(R, { weights: [30, 25, 20, 25], review_line: 60, budget: 2000, keep_pct: 50, take_pct: 15, rides_per_rider: 2, max_off: 1.5, min_people: 500, min_weeks: 4 });
        return { data: JSON.parse(JSON.stringify(R)), error: null };
      }
      if (name === 'confirm_agreement') {
        const reqRow = db.requests.find(x => x.id === args.p_request_id);
        if (!reqRow) return { data: null, error: { message: 'Request not found' } };
        if (reqRow.organizer_id !== uid()) return { data: null, error: { message: 'Only the organizer can confirm this agreement' } };
        if (reqRow.status !== 'approved') return { data: null, error: { message: 'Only approved requests can be confirmed' } };
        if (!reqRow.agreement_confirmed_at) {
          reqRow.agreement_version = String(args.p_version || '2026-04-v1').slice(0, 40);
          reqRow.agreement_snapshot = args.p_snapshot || {};
          reqRow.agreement_confirmed_at = new Date().toISOString();
          reqRow.agreement_confirmed_by = uid();
        }
        return { data: JSON.parse(JSON.stringify(reqRow)), error: null };
      }
      const r = db.requests.find(x => x.code === String(args.p_code).toUpperCase() && x.status !== 'declined'); if (!r) return { data: null, error: null }; const o = db.organizers.find(x => x.id === r.organizer_id); return { data: { name: r.name, event_date: r.event_date, venue: r.venue, org_name: o.org_name, approved: r.status === 'approved', ask_rides: r.ask_rides, max_off: R.max_off, rides: R.rides_per_rider }, error: null };
    },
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
