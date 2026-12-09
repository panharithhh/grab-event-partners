// The Event Partner Telegram bot. The whole app runs inside Telegram as a Mini App, for organizers and Grab staff.
//   /start   a button that opens the Mini App. New organizers set up their account there.
//            Grab staff sign in there once with their email; after that Telegram signs them in.
//   /help    what the bot does
// The notify function also sends messages through this bot, each with a button that opens the right chat.
//
// Secret: TELEGRAM_BOT_TOKEN, from @BotFather. Optional: APP_URL (defaults to the Render site).
// Deploy with JWT verification off. Telegram proves each call with a secret header made from the token.
// After you add the token, or change this file, open <project URL>/functions/v1/tg-bot?setup=1 once in a browser.
// It connects the bot, sets the menu button that opens the Mini App and saves the bot's name for the website.
import { createClient } from "jsr:@supabase/supabase-js@2";

const TOKEN = Deno.env.get("TELEGRAM_BOT_TOKEN") ?? "";
const APP = (Deno.env.get("APP_URL") || "https://grab-event-partners.onrender.com").replace(/\/$/, "");
const SELF = (Deno.env.get("SUPABASE_URL") ?? "") + "/functions/v1/tg-bot";
const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
  auth: { persistSession: false, autoRefreshToken: false },
});

const html = (s: string) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c] as string);
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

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

const HELP = "Event Partner runs inside Telegram: tap Open at the bottom, or the button below.\n\n" +
  "Event organizers ask Grab to support their events there, and Grab staff review them there.\n" +
  "Grab staff sign in once with the email and password they were given. After that, Telegram signs them in.\n\n" +
  "On a computer, open this chat in Telegram Desktop.";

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
// description, and saves the bot's username for the website. Safe to run again.
async function setup() {
  if (!TOKEN) return json({ ok: false, error: "Add the TELEGRAM_BOT_TOKEN secret first." }, 503);
  const me = await tg("getMe", {});
  if (!me.ok) return json({ ok: false, error: "Telegram did not accept the token." }, 400);
  const hook = await tg("setWebhook", { url: SELF, secret_token: await hookSecret(), allowed_updates: ["message", "callback_query"] });
  await tg("setMyCommands", {
    commands: [
      { command: "start", description: "Open Event Partner" },
      { command: "help", description: "What this bot does" },
    ],
  });
  const menu = await tg("setChatMenuButton", { menu_button: { type: "web_app", text: "Open", web_app: { url: APP + "/" } } });
  await tg("setMyShortDescription", { short_description: "Ask Grab to support your event. A student prototype, not an official Grab service." });
  await tg("setMyDescription", {
    description: "Event Partner: event organizers ask Grab Cambodia to support their events, and get an answer right away. " +
      "Grab staff review the requests here too. Tap Start, then Open.\n\nA student prototype for the Dichi Academy Techpreneur challenge with Grab Cambodia. Not an official Grab service.",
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
  // The old browser links are gone. Everything opens here in Telegram.
  const moved = cmd === "/link" || cmd === "/newlink"
    ? "Event Partner now opens only here in Telegram, on your phone or in Telegram Desktop.\n\n" : "";

  const { data: org } = await admin.from("organizers").select("id, org_name").eq("tg_chat_id", chat).maybeSingle();
  if (org) return send(chat, moved + `Welcome back, <b>${html(org.org_name)}</b>. Tap the button to open Event Partner.`, appButton);
  const { data: staff } = await admin.from("staff").select("display_name").eq("tg_user_id", chat).maybeSingle();
  if (staff) return send(chat, moved + `Welcome back, <b>${html(staff.display_name)}</b>. Tap the button to open the review.`, appButton);
  return send(chat, moved + "Welcome to Event Partner, where event organizers ask Grab to support their events.\n\n" +
    "Organizers: tap the button to set up your account. It takes a minute.\n" +
    "Grab staff: tap the button, then sign in with email.", appButton);
}

// Confirm / Not me buttons on old messages about browser links, which no longer exist.
async function onButton(q: any) {
  await tg("answerCallbackQuery", { callback_query_id: q.id, text: "This button no longer works. Event Partner opens here in Telegram now." });
}
