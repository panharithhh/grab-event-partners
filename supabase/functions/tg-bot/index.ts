// The Event Partner Telegram bot. The app itself runs inside Telegram as a Mini App.
//   /start    a button that opens the Mini App. New organizers set up their account there.
//   /link     a personal link to open the portal in a browser, for example on a computer
//   /newlink  a fresh browser link; the old one stops working, confirmed devices stay signed in
//   Confirm / Not me buttons answer "someone is opening your portal" in a browser (the portal function sends them)
//
// Secret: TELEGRAM_BOT_TOKEN, from @BotFather. Optional: APP_URL (defaults to the Render site).
// Deploy with JWT verification off. Telegram proves each call with a secret header made from the token.
// After you add the token, or change this file, open <project URL>/functions/v1/tg-bot?setup=1 once in a browser.
// It connects the bot, sets the menu button that opens the Mini App and saves the bot's name for the sign-in page.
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
const openButton = (code: string) => ({ inline_keyboard: [[{ text: "Open in a browser", url: linkFor(code) }]] });
// Opens the Mini App inside Telegram.
const appButton = { inline_keyboard: [[{ text: "Open Event Partner", web_app: { url: APP + "/" } }]] };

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

const HELP = "Event Partner runs inside Telegram: tap Open at the bottom, or the button below. " +
  "Event organizers ask Grab to support their events there, and Grab staff review them.\n\n" +
  "/link  your personal link to open the portal on a computer\n/newlink  a new link, if you shared yours by mistake\n\n" +
  "When someone opens your link in a browser on a new device, I ask you here to confirm it's you.";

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

// Points Telegram at this function, sets the commands, the menu button that opens the Mini App and the bot's
// description, and saves the bot's username for the sign-in page. Safe to run again.
async function setup() {
  if (!TOKEN) return json({ ok: false, error: "Add the TELEGRAM_BOT_TOKEN secret first." }, 503);
  const me = await tg("getMe", {});
  if (!me.ok) return json({ ok: false, error: "Telegram did not accept the token." }, 400);
  const hook = await tg("setWebhook", { url: SELF, secret_token: await hookSecret(), allowed_updates: ["message", "callback_query"] });
  await tg("setMyCommands", {
    commands: [
      { command: "start", description: "Open Event Partner" },
      { command: "link", description: "Your link to open the portal on a computer" },
      { command: "newlink", description: "A new link, if you shared yours by mistake" },
      { command: "help", description: "What this bot does" },
    ],
  });
  const menu = await tg("setChatMenuButton", { menu_button: { type: "web_app", text: "Open", web_app: { url: APP + "/" } } });
  await tg("setMyShortDescription", { short_description: "Ask Grab to support your event. A student prototype, not an official Grab service." });
  await tg("setMyDescription", {
    description: "Event Partner: event organizers ask Grab Cambodia to support their events, and get an answer right away. " +
      "Tap Start, then Open.\n\nA student prototype for the Dichi Academy Techpreneur challenge with Grab Cambodia. Not an official Grab service.",
  });
  await admin.from("app_settings").upsert({ key: "bot_username", value: me.result.username });
  return json({
    ok: hook.ok === true && menu.ok === true, bot: "@" + me.result.username, webhook: SELF, mini_app: APP + "/",
    telegram: hook.description ?? "", menu_button: menu.ok === true,
  });
}

async function onMessage(m: any) {
  if (m.chat?.type !== "private") return;
  if (m.contact) return; // the phone number someone shared in the Mini App's sign-up form
  const chat = m.chat.id as number;
  const text = String(m.text ?? "").trim();
  const cmd = text.startsWith("/") ? text.split(/[\s@]/)[0].toLowerCase() : "";
  if (cmd === "/help") return send(chat, HELP, appButton);

  const { data: org } = await admin.from("organizers").select("id, org_name").eq("tg_chat_id", chat).maybeSingle();
  if (org) {
    if (cmd === "/link") return sendLink(chat, org.id);
    if (cmd === "/newlink") return newLink(chat, org.id);
    return send(chat, `Welcome back, <b>${html(org.org_name)}</b>. Tap the button to open Event Partner.`, appButton);
  }
  const { data: staff } = await admin.from("staff").select("display_name").eq("tg_user_id", chat).maybeSingle();
  if (staff) return send(chat, `Welcome back, <b>${html(staff.display_name)}</b>. Tap the button to open the review.`, appButton);
  if (cmd === "/link" || cmd === "/newlink") return send(chat, "Set up your account first. Tap the button below. It takes a minute.", appButton);
  return send(chat, "Welcome to Event Partner, where event organizers ask Grab to support their events.\n\n" +
    "Tap the button to set up your account. It takes a minute.", appButton);
}

async function sendLink(chat: number, orgId: string) {
  let { data: l } = await admin.from("portal_links").select("code").eq("organizer_id", orgId).maybeSingle();
  if (!l) {
    l = { code: newCode() };
    await admin.from("portal_links").insert({ organizer_id: orgId, code: l.code });
  }
  return send(chat, `Your personal link to open the portal in a browser, for example on a computer:\n${linkFor(l.code)}\n\n` +
    "Keep it private. When you open it on a new device, I'll ask you here to confirm it's you. " +
    "Send /newlink if you shared it by mistake.", openButton(l.code));
}

async function newLink(chat: number, orgId: string) {
  const code = newCode();
  await admin.from("portal_links").upsert({ organizer_id: orgId, code, created_at: now() });
  // Requests made with the old link stop here. Devices the organizer confirmed stay signed in.
  // Blocks are cleared: whoever was blocked no longer has a working link.
  await admin.from("login_requests").update({ status: "expired", decided_at: now() }).eq("organizer_id", orgId).eq("status", "pending");
  await admin.from("devices").update({ status: "removed" }).eq("organizer_id", orgId).eq("status", "blocked");
  return send(chat, `Here is your new link for a browser:\n${linkFor(code)}\n\n` +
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
