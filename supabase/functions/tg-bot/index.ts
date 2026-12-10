// The Event Partner Telegram bot. The whole app runs inside Telegram as a Mini App, for organizers and Grab staff.
//   /start   the welcome in English: one button for organizers, one for Grab staff
//   /khmer   the same in Khmer. Telegram commands can only use English letters, so this is the Khmer /start.
//            A t.me/<bot>?start=km link also starts in Khmer.
//   /help    what the bot does
// Each message has a button that shows it in the other language. What the bot says is in text.ts.
// The notify function also sends messages through this bot, each with a button that opens the right chat.
//
// Secret: TELEGRAM_BOT_TOKEN, from @BotFather. Optional: APP_URL (defaults to the Render site).
// Deploy with JWT verification off. Telegram proves each call with a secret header made from the token.
// After you add the token, or change this file, open <project URL>/functions/v1/tg-bot?setup=1 once in a browser.
// It connects the bot, sets the commands, the menu button that opens the Mini App and the bot's description,
// and saves the bot's name for the website.
import { createClient } from "jsr:@supabase/supabase-js@2";
import { COMMANDS, COMMANDS_KM, DESCRIPTION, help, type Lang, readMessage, readSwitch, SHORT_DESCRIPTION, TEXT, welcome } from "./text.ts";

const TOKEN = Deno.env.get("TELEGRAM_BOT_TOKEN") ?? "";
const APP = (Deno.env.get("APP_URL") || "https://grab-event-partners.onrender.com").replace(/\/$/, "");
const SELF = (Deno.env.get("SUPABASE_URL") ?? "") + "/functions/v1/tg-bot";
const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
  auth: { persistSession: false, autoRefreshToken: false },
});

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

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
const options = { parse_mode: "HTML", link_preview_options: { is_disabled: true } };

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

// Points Telegram at this function, sets the commands (also in Khmer), the menu button that opens the Mini App
// and the bot's description, and saves the bot's username for the website. Safe to run again.
async function setup() {
  if (!TOKEN) return json({ ok: false, error: "Add the TELEGRAM_BOT_TOKEN secret first." }, 503);
  const me = await tg("getMe", {});
  if (!me.ok) return json({ ok: false, error: "Telegram did not accept the token." }, 400);
  const hook = await tg("setWebhook", { url: SELF, secret_token: await hookSecret(), allowed_updates: ["message", "callback_query"] });
  const cmds = await tg("setMyCommands", { commands: COMMANDS });
  await tg("setMyCommands", { commands: COMMANDS_KM, language_code: "km" });
  const menu = await tg("setChatMenuButton", { menu_button: { type: "web_app", text: "Open", web_app: { url: APP + "/" } } });
  const short = await tg("setMyShortDescription", { short_description: SHORT_DESCRIPTION });
  const desc = await tg("setMyDescription", { description: DESCRIPTION });
  await admin.from("app_settings").upsert({ key: "bot_username", value: me.result.username });
  return json({
    ok: hook.ok === true && menu.ok === true && cmds.ok === true && short.ok === true && desc.ok === true,
    bot: "@" + me.result.username, webhook: SELF, mini_app: APP + "/", telegram: hook.description ?? "",
    menu_button: menu.ok === true, commands: cmds.ok === true, description: desc.ok === true || desc.description,
  });
}

// Who this chat is: an organizer, a Grab staff member, or someone new.
async function whoIs(chat: number) {
  const { data: org } = await admin.from("organizers").select("org_name").eq("tg_chat_id", chat).maybeSingle();
  if (org) return { org };
  const { data: staff } = await admin.from("staff").select("display_name").eq("tg_user_id", chat).maybeSingle();
  return { staff };
}

async function onMessage(m: any) {
  if (m.chat?.type !== "private") return;
  if (m.contact) return; // the phone number someone shared in the Mini App's sign-up form
  const chat = m.chat.id as number;
  const { kind, lang } = readMessage(m.text ?? "", m.from?.language_code ?? "");
  if (kind === "help") return await tg("sendMessage", { chat_id: chat, ...options, ...help(APP, lang) });
  // The old browser links are gone. Everything opens here in Telegram.
  const prefix = kind === "moved" ? TEXT[lang].moved : "";
  await tg("sendMessage", { chat_id: chat, ...options, ...welcome(APP, lang, await whoIs(chat), prefix) });
}

// ភាសាខ្មែរ / English under a message: the same message in the other language.
// Any other button is a Confirm / Not me from the old browser links, which no longer exist.
async function onButton(q: any) {
  const sw = readSwitch(q.data);
  const msg = q.message;
  if (!sw || !msg) {
    const lang: Lang = /^km/i.test(q.from?.language_code ?? "") ? "km" : "en";
    return await tg("answerCallbackQuery", { callback_query_id: q.id, text: TEXT[lang].oldButton });
  }
  const body = sw.kind === "help" ? help(APP, sw.lang) : welcome(APP, sw.lang, await whoIs(msg.chat.id));
  await tg("editMessageText", { chat_id: msg.chat.id, message_id: msg.message_id, ...options, ...body });
  await tg("answerCallbackQuery", { callback_query_id: q.id });
}
