// The Event Partner Telegram bot. Event Partner runs on its website. Telegram sends sign-in links and messages: the
// Mini App's Open button opens the website signed in (supabase/functions/tma).
//   /start   the welcome in English: one button for organizers, one for Grab staff
//   /khmer   the same in Khmer. Telegram commands can only use English letters, so this is the Khmer /start.
//            A t.me/<bot>?start=km link also starts in Khmer.
//   /link    a one-time link that opens Event Partner in a normal browser, for example on a computer.
//            It works once, within 15 minutes, for the account this person opens in the Mini App.
//            The portal function turns it into a sign-in. Only a hash of each link is kept (public.login_links).
//   /logout  signs this Telegram out of Event Partner, so the person can switch account. /jenh is the Khmer one.
//            The Mini App then shows the accounts to choose from.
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
import {
  type Account, COMMANDS, COMMANDS_KM, DESCRIPTION, help, type Kind, type Lang, LINK_MINUTES, linkMessage, logoutMessage, onceCode,
  readMessage, readSwitch, SHORT_DESCRIPTION, TEXT, welcome,
} from "./text.ts";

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

// The Event Partner accounts linked to this chat (organizer first), and the one it has open in the Mini App
// (the tma function keeps that choice). In a private chat, the chat id is the person's Telegram id.
async function accountsOf(chat: number) {
  const [o, s, c] = await Promise.all([
    admin.from("organizers").select("id, org_name").eq("tg_chat_id", chat).maybeSingle(),
    admin.from("staff").select("user_id, display_name").eq("tg_user_id", chat).is("disabled_at", null).maybeSingle(),
    admin.from("tg_signin").select("account").eq("tg_id", chat).maybeSingle(),
  ]);
  const list: (Account & { id: string })[] = [];
  if (o.data) list.push({ kind: "organizer", id: o.data.id, name: o.data.org_name });
  if (s.data) list.push({ kind: "staff", id: s.data.user_id, name: s.data.display_name });
  return { list, open: (c.data?.account ?? null) as Kind | null };
}
// Who this chat is: the account it opens, or null for someone new.
async function current(chat: number) {
  const { list, open } = await accountsOf(chat);
  return list.find((a) => a.kind === open) ?? list[0] ?? null;
}

async function onMessage(m: any) {
  if (m.chat?.type !== "private") return;
  if (m.contact) return; // a shared phone number: nothing to answer
  const chat = m.chat.id as number;
  const { kind, lang } = readMessage(m.text ?? "", m.from?.language_code ?? "");
  if (kind === "help") return await tg("sendMessage", { chat_id: chat, ...options, ...help(APP, lang) });
  if (kind === "link") return await sendLink(chat, lang);
  if (kind === "logout") return await logOut(chat, lang);
  await tg("sendMessage", { chat_id: chat, ...options, ...welcome(APP, lang, await current(chat)) });
}

// /logout: the next time this person opens the Mini App, they choose the account to open.
// Telegram stays linked to their accounts, so Event Partner messages still arrive. Unused /link links stop working.
async function logOut(chat: number, lang: Lang) {
  const now = new Date().toISOString();
  const { error } = await admin.from("tg_signin").upsert({ tg_id: chat, account: null, signed_out_at: now, updated_at: now });
  if (error) {
    console.error("logout", error);
    return await tg("sendMessage", { chat_id: chat, text: TEXT[lang].failed });
  }
  const { list } = await accountsOf(chat);
  if (list.length) await admin.from("login_links").delete().in("user_id", list.map((a) => a.id)).is("used_at", null);
  await tg("sendMessage", { chat_id: chat, ...options, ...logoutMessage(APP, lang) });
}

const randomCode = () => {
  const b = crypto.getRandomValues(new Uint8Array(32));
  return btoa(String.fromCharCode(...b)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
};
async function sha256(text: string) {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

// /link: a one-time link that opens Event Partner in a browser, signed in to the account this chat opens.
async function sendLink(chat: number, lang: Lang) {
  const who = await current(chat);
  if (!who) return await tg("sendMessage", { chat_id: chat, ...options, ...welcome(APP, lang, null, TEXT[lang].noAccount) });
  // One link at a time: a new /link stops the older ones. Links older than a day are cleared out.
  await admin.from("login_links").delete().eq("user_id", who.id);
  await admin.from("login_links").delete().lt("created_at", new Date(Date.now() - 24 * 3600_000).toISOString());
  const code = randomCode();
  const { error } = await admin.from("login_links").insert({
    user_id: who.id, code_hash: await sha256(code), expires_at: new Date(Date.now() + LINK_MINUTES * 60_000).toISOString(),
  });
  if (error) {
    console.error("login link", error);
    return await tg("sendMessage", { chat_id: chat, text: TEXT[lang].linkFailed });
  }
  // Telegram does not let anyone forward or save this message: the link signs in to the account.
  await tg("sendMessage", { chat_id: chat, ...options, protect_content: true, ...linkMessage(APP, lang, who, code) });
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
  let body;
  if (sw.kind === "link") {
    // The same one-time link in the other language. Its code is in the link button of this message.
    const btn = (msg.reply_markup?.inline_keyboard ?? []).flat().find((b: any) => typeof b?.url === "string");
    const code = btn ? onceCode(btn.url) : null;
    const who = (await accountsOf(msg.chat.id)).list.find((a) => a.kind === sw.account);
    if (!code || !who) return await tg("answerCallbackQuery", { callback_query_id: q.id });
    body = linkMessage(APP, sw.lang, who, code);
  } else if (sw.kind === "logout") body = logoutMessage(APP, sw.lang);
  else body = sw.kind === "help" ? help(APP, sw.lang) : welcome(APP, sw.lang, await current(msg.chat.id));
  await tg("editMessageText", { chat_id: msg.chat.id, message_id: msg.message_id, ...options, ...body });
  await tg("answerCallbackQuery", { callback_query_id: q.id });
}
