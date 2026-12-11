// The Event Partner Telegram bot. Event Partner runs on its website. The bot sends buttons that open it, signed in,
// and Grab's messages (the notify function sends those). There is no Mini App.
//   /start   the welcome in English. Someone we know gets a button that opens Event Partner, signed in.
//            Someone new gets two buttons: set up an organizer account on the website, or the Grab staff sign-in.
//   /khmer   the same in Khmer. Telegram commands can only use English letters, so this is the Khmer /start.
//            A t.me/<bot>?start=km link also starts in Khmer.
//   /link    a new button that opens Event Partner, signed in.
//   /logout  signs out and unlinks this Telegram: no more alerts here, the sign-ins of its accounts end, and the bot
//            forgets the chat. /jenh is the Khmer one. The bot then sends one button that opens the website signed
//            out: the account the person signs in to there is linked here again.
//   /help    what the bot does
//   /start c_<code>  the Connect Telegram link from the website: links this Telegram to that account, so the bot
//            sends an alert for each new message (the notify function).
// Each Open button is a one-time link: it works once, within 15 minutes, and a new one stops the older ones of the
// same account. The portal function turns it into a sign-in. Only a hash of each link is kept (public.login_links).
// Telegram opens a link button in its own browser.
// Each message has a button that shows it in the other language. What the bot says is in text.ts.
//
// Secret: TELEGRAM_BOT_TOKEN, from @BotFather. Optional: APP_URL (defaults to the Render site).
// Deploy with JWT verification off. Telegram proves each call with a secret header made from the token.
// After you add the token, or change this file, open <project URL>/functions/v1/tg-bot?setup=1 once in a browser.
// It connects the bot, sets the commands and the bot's description, puts back the normal menu button (no Mini App),
// and saves the bot's name for the website.
import { createClient } from "jsr:@supabase/supabase-js@2";
import {
  type Account, COMMANDS, COMMANDS_KM, DESCRIPTION, help, type Kind, type Lang, LINK_MINUTES, linkMessage, onceCode, pickMessage,
  readAction, readMessage, readSwitch, SHORT_DESCRIPTION, signedOut, TEXT, welcomeNew, codeIn,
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
// A message with a sign-in button: Telegram does not let anyone forward or save it.
const say = (chat: number, body: Record<string, unknown>, secret = false) =>
  tg("sendMessage", { chat_id: chat, ...options, ...(secret ? { protect_content: true } : {}), ...body });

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

// Points Telegram at this function, sets the commands (also in Khmer) and the bot's description, puts back the
// normal menu button (the commands, not a Mini App), and saves the bot's username for the website. Safe to run again.
async function setup() {
  if (!TOKEN) return json({ ok: false, error: "Add the TELEGRAM_BOT_TOKEN secret first." }, 503);
  const me = await tg("getMe", {});
  if (!me.ok) return json({ ok: false, error: "Telegram did not accept the token." }, 400);
  const hook = await tg("setWebhook", { url: SELF, secret_token: await hookSecret(), allowed_updates: ["message", "callback_query"] });
  const cmds = await tg("setMyCommands", { commands: COMMANDS });
  await tg("setMyCommands", { commands: COMMANDS_KM, language_code: "km" });
  const menu = await tg("setChatMenuButton", { menu_button: { type: "commands" } });
  const short = await tg("setMyShortDescription", { short_description: SHORT_DESCRIPTION });
  const desc = await tg("setMyDescription", { description: DESCRIPTION });
  await admin.from("app_settings").upsert({ key: "bot_username", value: me.result.username });
  return json({
    ok: hook.ok === true && menu.ok === true && cmds.ok === true && short.ok === true && desc.ok === true,
    bot: "@" + me.result.username, webhook: SELF, site: APP + "/", telegram: hook.description ?? "",
    menu_button: menu.ok === true, commands: cmds.ok === true, description: desc.ok === true || desc.description,
  });
}

// The Event Partner accounts linked to this chat (organizer first), and the one it opens (null after /logout).
// In a private chat, the chat id is the person's Telegram id. A Grab account that an admin turned off is left out.
async function accountsOf(chat: number) {
  const [o, s, c] = await Promise.all([
    admin.from("organizers").select("id, org_name").eq("tg_chat_id", chat).maybeSingle(),
    admin.from("staff").select("user_id, display_name").eq("tg_user_id", chat).is("disabled_at", null).maybeSingle(),
    admin.from("tg_signin").select("account").eq("tg_id", chat).maybeSingle(),
  ]);
  const list: (Account & { id: string })[] = [];
  if (o.data) list.push({ kind: "organizer", id: o.data.id, name: o.data.org_name });
  if (s.data) list.push({ kind: "staff", id: s.data.user_id, name: s.data.display_name });
  return { list, open: c.data ? (c.data.account as Kind | null) : undefined };
}
const setOpen = (chat: number, account: Kind | null) => {
  const now = new Date().toISOString();
  return admin.from("tg_signin").upsert({ tg_id: chat, account, updated_at: now, ...(account ? {} : { signed_out_at: now }) });
};

const randomCode = () => {
  const b = crypto.getRandomValues(new Uint8Array(32));
  return btoa(String.fromCharCode(...b)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
};
async function sha256(text: string) {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
// A new one-time link. Only one of each kind works at a time: the older unused ones of the same account or person stop.
// Links older than a day are cleared out.
async function newCode(row: Record<string, unknown>, older: [string, unknown]) {
  await admin.from("login_links").delete().eq(older[0], older[1]).eq("purpose", row.purpose).is("used_at", null);
  await admin.from("login_links").delete().lt("created_at", new Date(Date.now() - 24 * 3600_000).toISOString());
  const code = randomCode();
  const { error } = await admin.from("login_links").insert({
    ...row, code_hash: await sha256(code), expires_at: new Date(Date.now() + LINK_MINUTES * 60_000).toISOString(),
  });
  if (error) {
    console.error("link", error);
    return null;
  }
  return code;
}
type From = { id: number; first_name?: string; last_name?: string; username?: string };
const signInCode = (id: string) => newCode({ purpose: "login", user_id: id }, ["user_id", id]);
// "Add another account" and "I already have an account": a code for the website that links this Telegram.
const bindCode = (chat: number) => newCode({ purpose: "bind", tg_id: chat }, ["tg_id", chat]);
const signUpCode = (u: From) =>
  newCode({ purpose: "join", tg_id: u.id, tg_name: [u.first_name, u.last_name].filter(Boolean).join(" ").slice(0, 120), tg_username: u.username ?? "" }, ["tg_id", u.id]);

// /start and /link: a sign-in button for someone we know, a sign-up button for someone new. After /logout, someone
// with more than one account chooses first.
async function openFor(chat: number, from: From, lang: Lang, kind: "welcome" | "link") {
  const { list, open } = await accountsOf(chat);
  if (!list.length) {
    const code = await signUpCode(from), bind = await bindCode(chat);
    if (!code) return await say(chat, { text: TEXT[lang].linkFailed });
    return await say(chat, welcomeNew(APP, lang, code, kind === "link" ? TEXT[lang].noAccount : "", bind ?? ""), true);
  }
  if (open === null && list.length > 1) return await say(chat, pickMessage(lang, list, APP, (await bindCode(chat)) ?? ""), true);
  const who = list.find((a) => a.kind === open) ?? list[0];
  const code = await signInCode(who.id);
  if (!code) return await say(chat, { text: TEXT[lang].linkFailed });
  await say(chat, linkMessage(APP, lang, who, code, kind === "welcome"), true);
}

async function onMessage(m: any) {
  if (m.chat?.type !== "private") return;
  if (m.contact) return; // a shared phone number: nothing to answer
  const chat = m.chat.id as number;
  const from: From = m.from ?? { id: chat };
  const { kind, lang, code } = readMessage(m.text ?? "", m.from?.language_code ?? "");
  if (kind === "connect") return await connectChat(chat, lang, code ?? "");
  if (kind === "help") return await say(chat, help(APP, lang));
  if (kind === "logout") return await logOut(chat, from, lang);
  await openFor(chat, from, lang, kind);
}

// Connect Telegram: the one-time code from the website links this chat to the account that asked for it.
// A Grab staff account gets staff.tg_user_id, an organizer gets organizers.tg_chat_id. One Telegram links to one
// account of each kind: if it was linked to another one of the same kind, the link moves here.
async function connectChat(chat: number, lang: Lang, code: string) {
  const now = new Date().toISOString();
  const { data: rows } = await admin.from("login_links").update({ used_at: now })
    .eq("code_hash", await sha256(code)).eq("purpose", "connect").is("used_at", null).gt("expires_at", now).select("user_id");
  const uid = rows?.[0]?.user_id as string | undefined;
  if (!uid) return await say(chat, { text: TEXT[lang].connectFailed });
  const { data: st } = await admin.from("staff").select("user_id, display_name").eq("user_id", uid).maybeSingle();
  let name = "", kind: Kind = "organizer";
  if (st) {
    await admin.from("staff").update({ tg_user_id: null }).eq("tg_user_id", chat).neq("user_id", uid);
    const { error } = await admin.from("staff").update({ tg_user_id: chat }).eq("user_id", uid);
    if (error) { console.error("connect staff", error); return await say(chat, { text: TEXT[lang].failed }); }
    name = st.display_name; kind = "staff";
  } else {
    const { data: o } = await admin.from("organizers").select("id, org_name").eq("id", uid).maybeSingle();
    if (!o) return await say(chat, { text: TEXT[lang].connectFailed });
    await admin.from("organizers").update({ tg_chat_id: null }).eq("tg_chat_id", chat).neq("id", uid);
    const { error } = await admin.from("organizers").update({ tg_chat_id: chat }).eq("id", uid);
    if (error) { console.error("connect organizer", error); return await say(chat, { text: TEXT[lang].failed }); }
    name = o.org_name;
  }
  await setOpen(chat, kind);
  await say(chat, { text: TEXT[lang].connected(name) });
}

// /logout: signs out and forgets. The accounts are unlinked from this Telegram (no more alerts here), every sign-in
// of those accounts ends (also one opened from a button here), unused links stop working, and the bot forgets the
// chat. The button opens the website signed out: the account the person signs in to there is linked here again.
async function logOut(chat: number, from: From, lang: Lang) {
  const { list } = await accountsOf(chat);
  if (!list.length) return await openFor(chat, from, lang, "welcome");
  const ids = list.map((a) => a.id);
  const [o, st] = await Promise.all([
    admin.from("organizers").update({ tg_chat_id: null }).eq("tg_chat_id", chat),
    admin.from("staff").update({ tg_user_id: null }).eq("tg_user_id", chat),
  ]);
  if (o.error || st.error) {
    console.error("logout", o.error ?? st.error);
    return await say(chat, { text: TEXT[lang].failed });
  }
  await admin.from("tg_signin").delete().eq("tg_id", chat);
  await admin.from("login_links").delete().in("user_id", ids).is("used_at", null);
  await admin.from("login_links").delete().eq("tg_id", chat).is("used_at", null);
  const { error } = await admin.rpc("forget_sessions", { uids: ids });
  if (error) console.error("forget", error);
  await say(chat, signedOut(APP, lang, (await bindCode(chat)) ?? ""), true);
}

// The first link button in a message, for the language button that keeps the same link.
const firstUrl = (msg: any) => ((msg.reply_markup?.inline_keyboard ?? []).flat().find((b: any) => typeof b?.url === "string")?.url as string) ?? "";
// The bind code in a message's "Add another account" button, so the language button keeps it.
const bindIn = (msg: any) => ((msg.reply_markup?.inline_keyboard ?? []).flat().map((b: any) => codeIn(b?.url ?? "", "bind")).find(Boolean) as string) ?? "";
const answer = (q: any, text?: string) => tg("answerCallbackQuery", { callback_query_id: q.id, ...(text ? { text } : {}) });
const edit = (msg: any, body: Record<string, unknown>) => tg("editMessageText", { chat_id: msg.chat.id, message_id: msg.message_id, ...options, ...body });

// The buttons: Open (in /help), an account after /logout, and ភាសាខ្មែរ / English (the same message in the other
// language). Any other button is from an old message.
async function onButton(q: any) {
  const msg = q.message, sw = readSwitch(q.data), act = readAction(q.data);
  if (!msg || (!sw && !act)) {
    const lang: Lang = /^km/i.test(q.from?.language_code ?? "") ? "km" : "en";
    return await answer(q, TEXT[lang].oldButton);
  }
  const chat = msg.chat.id as number;
  if (act?.type === "open") {
    await answer(q);
    return await openFor(chat, q.from ?? { id: chat }, act.lang, "link");
  }
  if (act?.type === "pick") {
    const who = (await accountsOf(chat)).list.find((a) => a.kind === act.account);
    if (!who) return await answer(q, TEXT[act.lang].failed);
    await setOpen(chat, who.kind);
    const code = await signInCode(who.id);
    if (!code) return await answer(q, TEXT[act.lang].linkFailed);
    await edit(msg, linkMessage(APP, act.lang, who, code, true));
    return await answer(q);
  }
  if (!sw) return await answer(q);
  let body;
  if (sw.kind === "link" || sw.kind === "hello") {
    const code = onceCode(firstUrl(msg));
    const who = (await accountsOf(chat)).list.find((a) => a.kind === sw.account);
    if (!code || !who) return await answer(q, TEXT[sw.lang].oldButton);
    body = linkMessage(APP, sw.lang, who, code, sw.kind === "hello");
  } else if (sw.kind === "welcome") {
    // The same sign-up link. A welcome from before has no link: then the note to send /link.
    const code = codeIn(firstUrl(msg), "join");
    if (!code) return await answer(q, TEXT[sw.lang].oldButton);
    body = welcomeNew(APP, sw.lang, code, "", bindIn(msg));
  } else if (sw.kind === "logout") body = signedOut(APP, sw.lang, bindIn(msg));
  else body = help(APP, sw.lang);
  await edit(msg, body);
  await answer(q);
}
