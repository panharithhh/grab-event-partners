// The Event Partner Telegram bot, for event organizers.
//   /start    three questions (organization, contact name, phone), then a personal portal link
//   /link     the current portal link again
//   /newlink  a fresh link; the old one stops working, confirmed devices stay signed in
//   Confirm / Not me buttons answer "someone is opening your portal" (the portal function sends them)
//
// Secret: TELEGRAM_BOT_TOKEN, from @BotFather. Optional: APP_URL (defaults to the Render site).
// Deploy with JWT verification off. Telegram proves each call with a secret header made from the token.
// One-time setup after you add the token: open <project URL>/functions/v1/tg-bot?setup=1 in a browser.
import { createClient } from "jsr:@supabase/supabase-js@2";

const TOKEN = Deno.env.get("TELEGRAM_BOT_TOKEN") ?? "";
const APP = (Deno.env.get("APP_URL") || "https://grab-event-partners.onrender.com").replace(/\/$/, "");
const SELF = (Deno.env.get("SUPABASE_URL") ?? "") + "/functions/v1/tg-bot";
const REQUEST_SECONDS = 120;
const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
  auth: { persistSession: false, autoRefreshToken: false },
});

const html = (s: string) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c] as string);
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const now = () => new Date().toISOString();

// A long random code that can't be guessed. It holds no name or email.
const newCode = () => {
  const b = crypto.getRandomValues(new Uint8Array(24));
  return btoa(String.fromCharCode(...b)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
};
const linkFor = (code: string) => `${APP}/?p=${code}`;
const openButton = (code: string) => ({ inline_keyboard: [[{ text: "Open my portal", url: linkFor(code) }]] });

// The secret Telegram sends with every update, made from the bot token so there is only one secret to set.
async function hookSecret() {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode("event-partner-webhook:" + TOKEN));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("").slice(0, 48);
}
async function tg(method: string, body: Record<string, unknown>) {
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
const send = (chat_id: number, text: string, reply_markup?: unknown) =>
  tg("sendMessage", { chat_id, text, parse_mode: "HTML", link_preview_options: { is_disabled: true }, ...(reply_markup ? { reply_markup } : {}) });

const HELP = "This bot opens your Event Partner portal, where you ask Grab to support your event.\n\n" +
  "/link  your personal portal link\n/newlink  a new link, if you shared yours by mistake\n/start  set up your account\n\n" +
  "When someone opens your link on a new device, I ask you here to confirm it's you.";

Deno.serve(async (req: Request) => {
  const url = new URL(req.url);
  if (req.method === "GET" && url.searchParams.get("setup") === "1") return await setup();
  if (req.method !== "POST") return new Response("Event Partner bot");
  if (!TOKEN) return new Response("The bot token is not set.", { status: 503 });
  if (req.headers.get("x-telegram-bot-api-secret-token") !== await hookSecret()) return new Response("Forbidden", { status: 401 });
  let update: any;
  try { update = await req.json(); } catch { return new Response("ok"); }
  try {
    if (update.callback_query) await onButton(update.callback_query);
    else if (update.message) await onMessage(update.message);
  } catch (e) {
    console.error(e);
  }
  return new Response("ok");
});

// Points Telegram at this function, sets the command menu and saves the bot's username for the sign-in page.
// Safe to run again: it always sets the same webhook.
async function setup() {
  if (!TOKEN) return json({ ok: false, error: "Add the TELEGRAM_BOT_TOKEN secret first." }, 503);
  const me = await tg("getMe", {});
  if (!me.ok) return json({ ok: false, error: "Telegram did not accept the token." }, 400);
  const hook = await tg("setWebhook", { url: SELF, secret_token: await hookSecret(), allowed_updates: ["message", "callback_query"] });
  await tg("setMyCommands", {
    commands: [
      { command: "link", description: "Your personal portal link" },
      { command: "newlink", description: "A new link, if you shared yours by mistake" },
      { command: "start", description: "Set up your organizer account" },
      { command: "help", description: "What this bot does" },
    ],
  });
  await admin.from("app_settings").upsert({ key: "bot_username", value: me.result.username });
  return json({ ok: hook.ok === true, bot: "@" + me.result.username, webhook: SELF, telegram: hook.description ?? "" });
}

async function onMessage(m: any) {
  if (m.chat?.type !== "private") return;
  const chat = m.chat.id as number;
  const text = String(m.text ?? "").trim();
  const cmd = text.startsWith("/") ? text.split(/[\s@]/)[0].toLowerCase() : "";
  if (cmd === "/help") return send(chat, HELP);

  const { data: org } = await admin.from("organizers").select("id, org_name").eq("tg_chat_id", chat).maybeSingle();
  if (org) {
    if (cmd === "/newlink") return newLink(chat, org.id);
    return sendLink(chat, org.id, cmd === "/start" ? `Welcome back, <b>${html(org.org_name)}</b>.` : "Here is your portal link.");
  }

  // Not registered yet: three questions, one at a time.
  const { data: st } = await admin.from("bot_state").select("*").eq("chat_id", chat).maybeSingle();
  if (cmd === "/start" || !st) {
    await saveState(chat, "org", {});
    return send(chat, "Welcome to Event Partner, where event organizers ask Grab to support their events.\n\n" +
      "Three quick questions to set up your account.\n\n<b>1/3</b> What is the name of your organization?");
  }
  if (cmd) return send(chat, "You don't have an account yet. Answer the question above, or send /start to begin again.");
  const data = st.data ?? {};
  if (st.step === "org") {
    if (text.length < 2 || text.length > 120) return send(chat, "Send the name of your organization, 2 to 120 characters.");
    await saveState(chat, "name", { ...data, org: text });
    return send(chat, "<b>2/3</b> What is your name? You will be the contact person for Grab.");
  }
  if (st.step === "name") {
    if (text.length < 2 || text.length > 120) return send(chat, "Send your name, 2 to 120 characters.");
    await saveState(chat, "phone", { ...data, name: text });
    return send(chat, "<b>3/3</b> What is your phone number? Tap the button below, or type it.", {
      keyboard: [[{ text: "Share my phone number", request_contact: true }]], resize_keyboard: true, one_time_keyboard: true,
    });
  }
  if (st.step === "phone") {
    let phone = "";
    if (m.contact && m.contact.user_id === m.from?.id) phone = String(m.contact.phone_number).replace(/^(\d)/, "+$1");
    else if (/^\+?[\d\s\-().]{6,20}$/.test(text)) phone = text;
    if (!phone) return send(chat, "Send a phone number, or tap the button.");
    return createAccount(chat, m.from, String(data.org), String(data.name), phone);
  }
}

const saveState = (chat: number, step: string, data: Record<string, unknown>) =>
  admin.from("bot_state").upsert({ chat_id: chat, step, data, updated_at: now() });

async function createAccount(chat: number, from: any, org: string, name: string, phone: string) {
  // The sign-in system needs an email address. This one is never used to send mail.
  const email = `tg-${chat}@telegram.example.com`;
  const sorry = () => send(chat, "Sorry, the account could not be created. Send /start to try again.");
  const { data, error } = await admin.auth.admin.createUser({
    email,
    email_confirm: true,
    user_metadata: { account_type: "organizer", org_name: org, contact_name: name, phone, telegram: from?.username ? "@" + from.username : "" },
  });
  let id = data?.user?.id ?? "";
  if (!id) {
    // An earlier try may have stopped half way. Then finish that account.
    const { data: half } = await admin.from("organizers").select("id").eq("email", email).maybeSingle();
    if (!half) {
      console.error("createUser", error);
      return sorry();
    }
    id = half.id;
  }
  const { error: linkErr } = await admin.from("organizers").update({ tg_chat_id: chat, email: "" }).eq("id", id);
  if (linkErr) {
    console.error("link chat", linkErr);
    return sorry();
  }
  const code = newCode();
  await admin.from("portal_links").upsert({ organizer_id: id, code, created_at: now() });
  await admin.from("bot_state").delete().eq("chat_id", chat);
  await send(chat, "Thank you. Your account is ready.", { remove_keyboard: true });
  return send(chat, `Here is your personal portal link:\n${linkFor(code)}\n\n` +
    "Keep it private. When you open it on a new device, I'll ask you here to confirm it's you.\n\n" +
    "Lost it? Send /link. Shared it by mistake? Send /newlink.", openButton(code));
}

async function sendLink(chat: number, orgId: string, lead: string) {
  let { data: l } = await admin.from("portal_links").select("code").eq("organizer_id", orgId).maybeSingle();
  if (!l) {
    l = { code: newCode() };
    await admin.from("portal_links").insert({ organizer_id: orgId, code: l.code });
  }
  return send(chat, `${lead}\n\nYour personal portal link:\n${linkFor(l.code)}\n\nKeep it private. Send /newlink if you shared it by mistake.`, openButton(l.code));
}

async function newLink(chat: number, orgId: string) {
  const code = newCode();
  await admin.from("portal_links").upsert({ organizer_id: orgId, code, created_at: now() });
  // Requests made with the old link stop here. Browsers the organizer confirmed stay signed in.
  // Blocks are cleared: whoever was blocked no longer has a working link.
  await admin.from("login_requests").update({ status: "expired", decided_at: now() }).eq("organizer_id", orgId).eq("status", "pending");
  await admin.from("devices").update({ status: "removed" }).eq("organizer_id", orgId).eq("status", "blocked");
  return send(chat, `Here is your new portal link:\n${linkFor(code)}\n\n` +
    "Your old link no longer works. Devices you confirmed stay signed in. You can remove them in your profile.", openButton(code));
}

// Confirm / Not me, pressed on "Someone is opening your portal on …".
async function onButton(q: any) {
  const [act, id] = String(q.data ?? "").split(":");
  const answer = (text: string) => tg("answerCallbackQuery", { callback_query_id: q.id, text });
  if (!/^[0-9a-f-]{36}$/.test(id ?? "")) return answer("");
  const { data: r } = await admin.from("login_requests").select("*").eq("id", id).maybeSingle();
  if (!r) return answer("This request no longer exists.");
  const { data: org } = await admin.from("organizers").select("tg_chat_id").eq("id", r.organizer_id).single();
  if (!org || Number(org.tg_chat_id) !== Number(q.from?.id)) return answer("This button is not for you.");

  const label = html(r.label || "a new device");
  const edit = (text: string, reply_markup?: unknown) =>
    tg("editMessageText", { chat_id: q.message?.chat?.id, message_id: q.message?.message_id, text, parse_mode: "HTML", ...(reply_markup ? { reply_markup } : {}) });

  if (act === "no") {
    // Block that browser right away. If it was already confirmed, sign it out too.
    if (["pending", "expired"].includes(r.status)) await admin.from("login_requests").update({ status: "denied", decided_at: now() }).eq("id", id);
    const { data: dev } = await admin.from("devices").upsert(
      { organizer_id: r.organizer_id, device_key: r.device_key, label: r.label, status: "blocked" },
      { onConflict: "organizer_id,device_key" },
    ).select().single();
    if (dev?.session_id) await admin.rpc("end_session", { p_session: dev.session_id });
    await edit(`Blocked. <b>${label}</b> can't open your portal.\n\nIf someone else has your link, send /newlink. Your old link stops working at once.`);
    return answer("Blocked.");
  }
  if (act === "ok") {
    if (r.status !== "pending") return answer(["approved", "used"].includes(r.status) ? "Already confirmed." : "This request is closed.");
    if (Date.now() - new Date(r.created_at).getTime() > REQUEST_SECONDS * 1000) {
      await admin.from("login_requests").update({ status: "expired", decided_at: now() }).eq("id", id);
      await edit(`Someone tried to open your portal on <b>${label}</b>. Nobody confirmed in time, so it stayed closed.\n\n` +
        "If it was not you, tap Not me to block that device.", { inline_keyboard: [[{ text: "Not me / មិនមែនខ្ញុំ", callback_data: "no:" + id }]] });
      return answer("This request timed out. Open your link again.");
    }
    await admin.from("login_requests").update({ status: "approved", decided_at: now() }).eq("id", id).eq("status", "pending");
    await edit(`Confirmed. <b>${label}</b> is opening your portal.`);
    return answer("Confirmed.");
  }
  return answer("");
}
