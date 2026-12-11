// What the bot says, in English. No network here, so it can be tested.

export type Lang = "en";
export type Kind = "organizer" | "staff";
// The account this chat opens: an organizer or Grab staff, with the name the bot greets.
export type Account = { kind: Kind; name: string };
// How long a link button works.
export const LINK_MINUTES = 15;

const html = (s: string) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c] as string);

export const TEXT = {
  en: {
    welcomeNew: "Welcome to <b>Event Partner</b>. Event organizers ask Grab to support their events on the Event Partner website.\n\n" +
      `Tap <b>Open Event Partner</b> to sign up or log in. Your account is then linked to this Telegram, and the bot tells you about new messages. The button works once, within ${LINK_MINUTES} minutes.`,
    orgButton: "Organizer: set up your account",
    staffButton: "Grab staff: sign in",
    role: { organizer: "organizer", staff: "Grab staff" },
    hello: (name: string, role: string) => `Welcome back, <b>${html(name)}</b> (${role}). Tap the button to open Event Partner, signed in.\n\n` +
      `It works once, within ${LINK_MINUTES} minutes. Send /link any time for a new one.`,
    link: (name: string, role: string) => `Your link is ready. It opens Event Partner, signed in as <b>${html(name)}</b> (${role}).\n\n` +
      `It works once, within ${LINK_MINUTES} minutes. Do not share it.`,
    linkButton: "Open Event Partner",
    help: "Event Partner runs on its website. This bot sends you buttons that open it, signed in, and Grab's messages.\n\n" +
      `<b>Event organizers</b> send /link for a button that opens Event Partner. Each button works once, within ${LINK_MINUTES} minutes.\n` +
      "<b>Grab staff</b> sign in on the website with the email and password from the Event Partner team: {site}\n\n" +
      "To sign out and unlink this Telegram, send /logout.",
    noAccount: "You need an Event Partner account before you can use /link. Set one up first.\n\n",
    linkFailed: "The link could not be made. Try again in a minute.",
    logout: "You are signed out of Event Partner. Tap the account to open, or add another account.",
    addAccount: "Add another account",
    signedOut: "You are signed out, and this Telegram is no longer linked to Event Partner. Event Partner alerts will not come here, and the website is signed out on every device.\n\nTo use the bot again, tap Open Event Partner and sign in. That account is then linked here.",
    haveAccount: "I already have an account",
    failed: "That did not work. Try again in a minute.",
    oldButton: "This button no longer works. Send /link for a new one.",
    connected: (name: string) => `Telegram is connected to <b>${html(name)}</b>. The bot will tell you here when you have a new message in Event Partner.`,
    connectFailed: "This link no longer works. Each link works once, for 15 minutes. Tap Connect Telegram on the website again.",
  },
};

// Shown in an empty chat with the bot, before Start, and in the bot's profile.
export const DESCRIPTION = "Event Partner: event organizers ask Grab Cambodia to support their events, and Grab staff review them. " +
  "Tap Start, then choose organizer or Grab staff.\n\n" +
  "A student prototype for the Dichi Academy Techpreneur challenge. Not an official Grab service.";
export const SHORT_DESCRIPTION = "Ask Grab to support your event. A student prototype.";
export const COMMANDS = [
  { command: "start", description: "Start" },
  { command: "link", description: "A new button that opens Event Partner, signed in" },
  { command: "logout", description: "Sign out and unlink this Telegram" },
  { command: "help", description: "Help" },
];

export function readMessage(text: string, _telegramLang = ""): { kind: "welcome" | "help" | "link" | "logout" | "connect"; lang: Lang; code?: string } {
  const t = String(text ?? "").trim();
  const cmd = t.startsWith("/") ? t.split(/[\s@]/)[0].toLowerCase() : "";
  const c = /^c_([A-Za-z0-9_-]{20,60})$/.exec((t.split(/\s+/)[1] ?? ""));
  if (cmd === "/start" && c) return { kind: "connect", lang: "en", code: c[1] };
  if (cmd === "/help") return { kind: "help", lang: "en" };
  if (cmd === "/link" || cmd === "/newlink") return { kind: "link", lang: "en" };
  if (cmd === "/logout" || cmd === "/signout") return { kind: "logout", lang: "en" };
  return { kind: "welcome", lang: "en" };
}

type Plain = "welcome" | "help" | "logout";
type Linked = "link" | "hello";
type Switch = { lang: Lang; kind: Plain } | { lang: Lang; kind: Linked; account: Kind };
export const switchData = (to: Lang, kind: Plain | Linked, account?: Kind) =>
  `lang:${to}:${kind}` + (kind === "link" || kind === "hello" ? ":" + (account === "staff" ? "s" : "o") : "");
export function readSwitch(data: string): Switch | null {
  const m = /^lang:(en):(welcome|help|logout|link|hello)(?::([os]))?$/.exec(String(data ?? ""));
  if (!m || (m[2] === "link" || m[2] === "hello") !== !!m[3]) return null;
  if (m[2] === "link" || m[2] === "hello") return { lang: "en", kind: m[2] as Linked, account: m[3] === "s" ? "staff" : "organizer" };
  return { lang: "en", kind: m[2] as Plain };
}

type Action = { type: "open"; lang: Lang } | { type: "pick"; lang: Lang; account: Kind };
export const openData = (lang: Lang) => `open:${lang}`;
export const pickData = (lang: Lang, account: Kind) => `pick:${lang}:${account === "staff" ? "s" : "o"}`;
export function readAction(data: string): Action | null {
  const d = String(data ?? "");
  const o = /^open:(en)$/.exec(d);
  if (o) return { type: "open", lang: "en" };
  const p = /^pick:(en):([os])$/.exec(d);
  if (p) return { type: "pick", lang: "en", account: p[2] === "s" ? "staff" : "organizer" };
  return null;
}

export const onceUrl = (app: string, _lang: Lang, code: string) => app + "/?once=" + encodeURIComponent(code);
export const joinUrl = (app: string, _lang: Lang, code: string) => app + "/?join=" + encodeURIComponent(code);
export const bindUrl = (app: string, _lang: Lang, code: string) => app + "/?bind=" + encodeURIComponent(code);
export const staffSite = (app: string, _lang: Lang = "en") => app + "/#grab";

export function codeIn(url: string, key: "once" | "join" | "bind"): string | null {
  try {
    return new URL(url).searchParams.get(key);
  } catch {
    return null;
  }
}
export const onceCode = (url: string) => codeIn(url, "once");

export function welcomeNew(app: string, lang: Lang, code: string, prefix = "", bind = "") {
  const t = TEXT[lang];
  return {
    text: prefix + t.welcomeNew,
    reply_markup: { inline_keyboard: [[{ text: t.linkButton, url: bind ? bindUrl(app, lang, bind) : joinUrl(app, lang, code) }]] },
  };
}
export function linkMessage(app: string, lang: Lang, who: Account, code: string, hello = false) {
  const t = TEXT[lang];
  return {
    text: (hello ? t.hello : t.link)(who.name, t.role[who.kind]),
    reply_markup: { inline_keyboard: [[{ text: t.linkButton, url: onceUrl(app, lang, code) }]] },
  };
}
export function pickMessage(lang: Lang, accounts: Account[], app = "", bind = "") {
  const t = TEXT[lang];
  return {
    text: t.logout,
    reply_markup: { inline_keyboard: [...accounts.map((a) => [{ text: `${a.name} (${t.role[a.kind]})`, callback_data: pickData(lang, a.kind) }]),
      ...(app && bind ? [[{ text: t.addAccount, url: bindUrl(app, lang, bind) }]] : [])] },
  };
}
export function signedOut(app: string, lang: Lang, bind: string) {
  const t = TEXT[lang];
  return {
    text: t.signedOut,
    reply_markup: { inline_keyboard: [...(bind ? [[{ text: t.linkButton, url: bindUrl(app, lang, bind) }]] : [])] },
  };
}
export function help(app: string, lang: Lang) {
  const t = TEXT[lang];
  return {
    text: t.help.replace("{site}", staffSite(app, lang)),
    reply_markup: { inline_keyboard: [[{ text: t.linkButton, callback_data: openData(lang) }]] },
  };
}
