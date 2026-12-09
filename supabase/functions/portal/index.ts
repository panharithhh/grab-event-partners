// Opens an organizer's portal from their personal link (<app>/?p=<code>), which the Telegram bot sends.
//   start   a browser opened the link. A browser the owner confirmed before goes straight in.
//           A new one waits until the owner taps Confirm in Telegram.
//   poll    the waiting browser asks whether the owner answered.
//   check   a signed-in browser asks whether it is still trusted. It also records the browser's session,
//           so that removing the browser signs it out.
//   remove  the organizer removes one of their browsers, or unblocks one.
//
// Secret: TELEGRAM_BOT_TOKEN, the same one as the tg-bot function.
// Deploy with JWT verification off: browsers call start and poll before they are signed in.
// check and remove verify the caller's sign-in token themselves.
import { createClient } from "jsr:@supabase/supabase-js@2";

const TOKEN = Deno.env.get("TELEGRAM_BOT_TOKEN") ?? "";
const WAIT_SECONDS = 120; // the owner has 2 minutes to confirm
const TRUST_DAYS = 30; // a confirmed browser stays trusted this long
const MAX_TRIES = 3; // unconfirmed tries on one link in one hour before it locks

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const reply = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
  auth: { persistSession: false, autoRefreshToken: false },
});

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const now = () => new Date().toISOString();
const ageSeconds = (iso: string) => (Date.now() - new Date(iso).getTime()) / 1000;
const html = (s: string) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c] as string);
const randomSecret = () => {
  const b = crypto.getRandomValues(new Uint8Array(24));
  return btoa(String.fromCharCode(...b)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
};

async function tg(method: string, body: Record<string, unknown>) {
  if (!TOKEN) return { ok: false };
  try {
    const res = await fetch(`https://api.telegram.org/bot${TOKEN}/${method}`, {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
    });
    return await res.json();
  } catch (e) {
    console.error(method, e);
    return { ok: false };
  }
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return reply({ error: "Use POST." }, 405);
  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return reply({ error: "Send JSON." }, 400);
  }
  try {
    switch (body.action) {
      case "start": return await start(body);
      case "poll": return await poll(body);
      case "check": return await check(req, body);
      case "remove": return await remove(req, body);
    }
  } catch (e) {
    console.error(e);
    return reply({ state: "error" }, 500);
  }
  return reply({ error: "Unknown action." }, 400);
});

async function start(b: Record<string, unknown>) {
  const code = String(b.code ?? "");
  const key = String(b.device_key ?? "");
  const label = String(b.label ?? "").trim().slice(0, 80) || "A new device";
  if (code.length < 24 || code.length > 64 || !UUID.test(key)) return reply({ state: "invalid" });

  const { data: link } = await admin.from("portal_links").select("organizer_id, created_at").eq("code", code).maybeSingle();
  if (!link) return reply({ state: "invalid" });
  const org = link.organizer_id as string;
  const { data: o } = await admin.from("organizers").select("tg_chat_id").eq("id", org).maybeSingle();
  if (!o?.tg_chat_id) return reply({ state: "invalid" });

  // A browser the owner confirmed goes straight in. A blocked one never asks again.
  const { data: dev } = await admin.from("devices").select("*").eq("organizer_id", org).eq("device_key", key).maybeSingle();
  if (dev?.status === "blocked") return reply({ state: "blocked" });
  if (dev?.status === "trusted" && dev.trusted_until && new Date(dev.trusted_until) > new Date()) {
    await admin.from("devices").update({ last_seen: now(), label }).eq("id", dev.id);
    return reply(await signIn(org));
  }

  // The same browser keeps its open request, so a reload does not send a second message.
  const { data: open } = await admin.from("login_requests").select("id, poll_secret, created_at")
    .eq("organizer_id", org).eq("device_key", key).eq("status", "pending")
    .order("created_at", { ascending: false }).limit(1).maybeSingle();
  if (open && ageSeconds(open.created_at) < WAIT_SECONDS) {
    return reply({ state: "pending", request: open.id, secret: open.poll_secret, wait: Math.ceil(WAIT_SECONDS - ageSeconds(open.created_at)) });
  }

  // Tries on this link in the last hour that the owner refused or did not answer.
  // A new link (/newlink) starts again from zero.
  const since = new Date(Math.max(Date.now() - 3600_000, new Date(link.created_at).getTime())).toISOString();
  const { data: tries } = await admin.from("login_requests").select("status, created_at")
    .eq("organizer_id", org).gte("created_at", since).in("status", ["pending", "denied", "expired"]);
  const failed = (tries ?? []).filter((t) => t.status !== "pending" || ageSeconds(t.created_at) >= WAIT_SECONDS).length;
  const waiting = (tries ?? []).length - failed;
  if (failed >= MAX_TRIES) return reply({ state: "locked" });
  if (waiting >= MAX_TRIES) return reply({ state: "busy" });

  const poll_secret = randomSecret();
  const { data: r, error } = await admin.from("login_requests")
    .insert({ organizer_id: org, device_key: key, label, poll_secret }).select("id").single();
  if (error || !r) throw error ?? new Error("insert failed");
  const sent = await tg("sendMessage", {
    chat_id: o.tg_chat_id,
    parse_mode: "HTML",
    text: `Someone is opening your Event Partner portal on <b>${html(label)}</b>.\n\n` +
      "Is it you? Tap Confirm only if you are opening your link right now.",
    reply_markup: { inline_keyboard: [[{ text: "Confirm / បញ្ជាក់", callback_data: "ok:" + r.id }, { text: "Not me / មិនមែនខ្ញុំ", callback_data: "no:" + r.id }]] },
  });
  if (!sent.ok) {
    // The owner can't get the message (no bot token yet, or the bot is blocked). This try does not count.
    await admin.from("login_requests").delete().eq("id", r.id);
    return reply({ state: "unreachable" });
  }
  await admin.from("login_requests").update({ tg_message_id: sent.result.message_id }).eq("id", r.id);
  return reply({ state: "pending", request: r.id, secret: poll_secret, wait: WAIT_SECONDS });
}

async function poll(b: Record<string, unknown>) {
  const id = String(b.request ?? "");
  const secret = String(b.secret ?? "");
  const key = String(b.device_key ?? "");
  if (!UUID.test(id) || !secret) return reply({ state: "invalid" });
  const { data: r } = await admin.from("login_requests").select("*").eq("id", id).maybeSingle();
  if (!r || r.poll_secret !== secret || r.device_key !== key) return reply({ state: "invalid" });

  if (r.status === "pending") {
    const left = WAIT_SECONDS - ageSeconds(r.created_at);
    if (left > 0) return reply({ state: "pending", wait: Math.ceil(left) });
    await expire(r);
    return reply({ state: "expired" });
  }
  if (r.status !== "approved") return reply({ state: r.status }); // denied, expired or used

  // Hand out one sign-in per confirmed request.
  const { data: took } = await admin.from("login_requests").update({ status: "used" })
    .eq("id", id).eq("status", "approved").select("id");
  if (!took?.length) return reply({ state: "used" });
  const { data: dev } = await admin.from("devices").select("status").eq("organizer_id", r.organizer_id).eq("device_key", r.device_key).maybeSingle();
  if (dev?.status === "blocked") return reply({ state: "blocked" });
  await admin.from("devices").upsert({
    organizer_id: r.organizer_id, device_key: r.device_key, label: r.label, status: "trusted",
    trusted_until: new Date(Date.now() + TRUST_DAYS * 86400_000).toISOString(), last_seen: now(), session_id: null,
  }, { onConflict: "organizer_id,device_key" });
  return reply(await signIn(r.organizer_id));
}

// Nobody answered in time. The message in Telegram changes so the owner can still block that browser.
async function expire(r: Record<string, any>) {
  const { data: changed } = await admin.from("login_requests").update({ status: "expired", decided_at: now() })
    .eq("id", r.id).eq("status", "pending").select("id");
  if (!changed?.length || !r.tg_message_id) return;
  const { data: o } = await admin.from("organizers").select("tg_chat_id").eq("id", r.organizer_id).maybeSingle();
  if (!o?.tg_chat_id) return;
  await tg("editMessageText", {
    chat_id: o.tg_chat_id, message_id: r.tg_message_id, parse_mode: "HTML",
    text: `Someone tried to open your portal on <b>${html(r.label || "a new device")}</b>. Nobody confirmed in time, so it stayed closed.\n\n` +
      "If it was not you, tap Not me to block that device.",
    reply_markup: { inline_keyboard: [[{ text: "Not me / មិនមែនខ្ញុំ", callback_data: "no:" + r.id }]] },
  });
}

// A one-time sign-in token for the organizer's account. The browser exchanges it for a session.
async function signIn(org: string) {
  const { data: u } = await admin.auth.admin.getUserById(org);
  const email = u?.user?.email;
  if (!email) return { state: "error" };
  const { data, error } = await admin.auth.admin.generateLink({ type: "magiclink", email });
  if (error || !data?.properties?.hashed_token) {
    console.error("generateLink", error);
    return { state: "error" };
  }
  return { state: "approved", token_hash: data.properties.hashed_token, user: org };
}

// The signed-in caller, from their token. "ended" means the session behind a token that has not expired
// is gone, for example because the organizer removed this device.
async function caller(req: Request) {
  const jwt = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
  const claims = claimsOf(jwt);
  if (!claims) return { user: null, ended: false };
  const { data, error } = await admin.auth.getUser(jwt);
  const session = UUID.test(claims.session_id ?? "") ? String(claims.session_id) : null;
  if (data?.user) return { user: data.user, ended: false, session };
  const status = (error as { status?: number } | null)?.status ?? 0;
  const expired = typeof claims.exp === "number" && claims.exp * 1000 < Date.now();
  return { user: null, ended: !!claims.sub && !expired && status >= 400 && status < 500 };
}
// The claims inside a token. Only trusted after getUser has accepted the token.
function claimsOf(jwt: string): Record<string, any> | null {
  try {
    const part = jwt.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
    return JSON.parse(atob(part + "=".repeat((4 - (part.length % 4)) % 4)));
  } catch {
    return null;
  }
}

async function check(req: Request, b: Record<string, unknown>) {
  const who = await caller(req);
  if (!who.user) return who.ended ? reply({ ok: false, reason: "ended" }) : reply({ error: "Sign in first." }, 401);
  // Only accounts made through Telegram use confirmed devices. Grab staff and email accounts sign in with a password,
  // even when they linked their Telegram for the Mini App.
  if (!/@telegram\.example\.com$/.test(who.user.email ?? "")) return reply({ ok: true });

  const key = String(b.device_key ?? "");
  const { data: dev } = UUID.test(key)
    ? await admin.from("devices").select("*").eq("organizer_id", who.user.id).eq("device_key", key).maybeSingle()
    : { data: null };
  const trusted = dev?.status === "trusted" && dev.trusted_until && new Date(dev.trusted_until) > new Date();
  if (!trusted) {
    if (who.session) await admin.rpc("end_session", { p_session: who.session });
    return reply({ ok: false, reason: dev?.status === "trusted" ? "expired" : dev?.status ?? "unknown" });
  }
  const patch: Record<string, unknown> = { last_seen: now() };
  if (who.session && dev.session_id !== who.session) {
    // This browser signed in again. Its old session is no longer in use, so it ends.
    if (dev.session_id) await admin.rpc("end_session", { p_session: dev.session_id });
    patch.session_id = who.session;
  }
  await admin.from("devices").update(patch).eq("id", dev.id);
  return reply({ ok: true, device: dev.id, until: dev.trusted_until });
}

async function remove(req: Request, b: Record<string, unknown>) {
  const who = await caller(req);
  if (!who.user) return reply({ error: "Sign in first." }, 401);
  const id = String(b.device ?? "");
  if (!UUID.test(id)) return reply({ error: "Unknown device." }, 400);
  const { data: dev } = await admin.from("devices").select("id, session_id").eq("id", id).eq("organizer_id", who.user.id).maybeSingle();
  if (!dev) return reply({ error: "Unknown device." }, 404);
  await admin.from("devices").update({ status: "removed", trusted_until: null, session_id: null }).eq("id", id);
  if (dev.session_id) await admin.rpc("end_session", { p_session: dev.session_id });
  return reply({ ok: true });
}
