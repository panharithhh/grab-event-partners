// What the bot says, in English and Khmer, and how it picks the language. No network here, so it can be tested.

export type Lang = "en" | "km";
export type Kind = "organizer" | "staff";
// The account this chat opens: an organizer or Grab staff, with the name the bot greets.
export type Account = { kind: Kind; name: string };
// How long a link button works.
export const LINK_MINUTES = 15;

const html = (s: string) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c] as string);

export const TEXT = {
  en: {
    welcomeNew: "Welcome to <b>Event Partner</b>. Event organizers ask Grab to support their events, and Grab staff review them, on the Event Partner website.\n\n" +
      `<b>Event organizer?</b> Tap the first button to set up your account on the website. It works once, within ${LINK_MINUTES} minutes.\n\n` +
      "<b>Grab staff?</b> Tap the second button and sign in with the email and password from the Event Partner team.",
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
      "To sign out and unlink this Telegram, send /logout.\n\nភាសាខ្មែរ: /khmer",
    noAccount: "You need an Event Partner account before you can use /link. Set one up first.\n\n",
    linkFailed: "The link could not be made. Try again in a minute.",
    logout: "You are signed out of Event Partner. Tap the account to open, or add another account.",
    addAccount: "Add another account",
    signedOut: "You are signed out, and this Telegram is no longer linked to Event Partner. Event Partner alerts will not come here, and the website is signed out on every device.\n\nTo use the bot again, tap Open Event Partner and sign in. That account is then linked here.",
    haveAccount: "I already have an account",
    failed: "That did not work. Try again in a minute.",
    other: "ភាសាខ្មែរ",
    oldButton: "This button no longer works. Send /link for a new one.",
    connected: (name: string) => `Telegram is connected to <b>${html(name)}</b>. The bot will tell you here when you have a new message in Event Partner.`,
    connectFailed: "This link no longer works. Each link works once, for 15 minutes. Tap Connect Telegram on the website again.",
  },
  km: {
    welcomeNew: "សូមស្វាគមន៍មកកាន់ <b>Event Partner</b>។ អ្នករៀបចំព្រឹត្តិការណ៍ស្នើសុំ Grab ឱ្យគាំទ្រព្រឹត្តិការណ៍របស់ពួកគេ ហើយបុគ្គលិក Grab ពិនិត្យសំណើទាំងនោះ នៅលើគេហទំព័រ Event Partner។\n\n" +
      `<b>អ្នករៀបចំព្រឹត្តិការណ៍?</b> ចុចប៊ូតុងទីមួយ ដើម្បីបង្កើតគណនីរបស់អ្នកនៅលើគេហទំព័រ។ ប៊ូតុងនេះប្រើបានតែម្តង ក្នុងរយៈពេល ${LINK_MINUTES} នាទី។\n\n` +
      "<b>បុគ្គលិក Grab?</b> ចុចប៊ូតុងទីពីរ ហើយចូលគណនីដោយអ៊ីមែល និងពាក្យសម្ងាត់ដែលក្រុម Event Partner បានផ្តល់ឱ្យ។",
    orgButton: "អ្នករៀបចំ៖ បង្កើតគណនី",
    staffButton: "បុគ្គលិក Grab៖ ចូលគណនី",
    role: { organizer: "អ្នករៀបចំ", staff: "បុគ្គលិក Grab" },
    hello: (name: string, role: string) => `សូមស្វាគមន៍ការត្រឡប់មកវិញ <b>${html(name)}</b> (${role})។ ចុចប៊ូតុងដើម្បីបើក Event Partner ដោយបានចូលគណនីរួច។\n\n` +
      `ប៊ូតុងនេះប្រើបានតែម្តង ក្នុងរយៈពេល ${LINK_MINUTES} នាទី។ ផ្ញើ /link ពេលណាក៏បាន ដើម្បីទទួលប៊ូតុងថ្មី។`,
    link: (name: string, role: string) => `តំណរបស់អ្នករួចរាល់ហើយ។ វាបើក Event Partner ហើយឱ្យអ្នកចូលគណនីជា <b>${html(name)}</b> (${role})។\n\n` +
      `តំណនេះប្រើបានតែម្តង ក្នុងរយៈពេល ${LINK_MINUTES} នាទី។ កុំចែករំលែកវាជាមួយអ្នកដទៃ។`,
    linkButton: "បើក Event Partner",
    help: "Event Partner ដំណើរការនៅលើគេហទំព័ររបស់វា។ បូតនេះផ្ញើប៊ូតុងដែលបើកវា ដោយបានចូលគណនីរួច និងសាររបស់ Grab មកអ្នក។\n\n" +
      `<b>អ្នករៀបចំព្រឹត្តិការណ៍</b> ផ្ញើ /link ដើម្បីទទួលប៊ូតុងដែលបើក Event Partner។ ប៊ូតុងនីមួយៗប្រើបានតែម្តង ក្នុងរយៈពេល ${LINK_MINUTES} នាទី។\n` +
      "<b>បុគ្គលិក Grab</b> ចូលគណនីនៅលើគេហទំព័រ ដោយអ៊ីមែល និងពាក្យសម្ងាត់ដែលក្រុម Event Partner បានផ្តល់ឱ្យ៖ {site}\n\n" +
      "ដើម្បីចាកចេញ និងផ្តាច់ Telegram នេះ សូមផ្ញើ /jenh។\n\nEnglish: /start",
    noAccount: "អ្នកត្រូវមានគណនី Event Partner មុននឹងប្រើ /link បាន។ សូមបង្កើតគណនីជាមុនសិន។\n\n",
    linkFailed: "មិនអាចបង្កើតតំណបានទេ។ សូមព្យាយាមម្តងទៀតក្នុងរយៈពេលមួយនាទី។",
    logout: "អ្នកបានចាកចេញពី Event Partner ហើយ។ ចុចលើគណនីដែលអ្នកចង់បើក ឬបន្ថែមគណនីផ្សេង។",
    addAccount: "បន្ថែមគណនីផ្សេង",
    signedOut: "អ្នកបានចាកចេញហើយ ហើយ Telegram នេះលែងភ្ជាប់ជាមួយ Event Partner ទៀតហើយ។ ការជូនដំណឹងរបស់ Event Partner នឹងមិនមកទីនេះទៀតទេ ហើយគេហទំព័របានចាកចេញនៅលើគ្រប់ឧបករណ៍។\n\nដើម្បីប្រើបូតម្តងទៀត ចុច បើក Event Partner ហើយចូលគណនី។ គណនីនោះនឹងត្រូវភ្ជាប់នៅទីនេះវិញ។",
    haveAccount: "ខ្ញុំមានគណនីរួចហើយ",
    failed: "មិនបានសម្រេចទេ។ សូមព្យាយាមម្តងទៀតក្នុងរយៈពេលមួយនាទី។",
    other: "English",
    oldButton: "ប៊ូតុងនេះលែងប្រើបានហើយ។ សូមផ្ញើ /link ដើម្បីទទួលតំណថ្មី។",
    connected: (name: string) => `Telegram បានភ្ជាប់ជាមួយ <b>${html(name)}</b> ហើយ។ បូតនឹងប្រាប់អ្នកនៅទីនេះ ពេលអ្នកមានសារថ្មីក្នុង Event Partner។`,
    connectFailed: "តំណនេះលែងប្រើបានហើយ។ តំណនីមួយៗប្រើបានតែម្តង ក្នុងរយៈពេល 15 នាទី។ សូមចុច Connect Telegram នៅលើគេហទំព័រម្តងទៀត។",
  },
};

// Shown in an empty chat with the bot, before Start, and in the bot's profile.
export const DESCRIPTION = "Event Partner: event organizers ask Grab Cambodia to support their events, and Grab staff review them. " +
  "Tap Start, then choose organizer or Grab staff.\n\n" +
  "Event Partner៖ អ្នករៀបចំព្រឹត្តិការណ៍ស្នើសុំ Grab Cambodia ឱ្យគាំទ្រព្រឹត្តិការណ៍ ហើយបុគ្គលិក Grab ពិនិត្យសំណើ។ " +
  "ចុច Start រួចចុច ភាសាខ្មែរ ឬផ្ញើ /khmer។\n\n" +
  "A student prototype for the Dichi Academy Techpreneur challenge. Not an official Grab service.";
export const SHORT_DESCRIPTION = "Ask Grab to support your event. ស្នើសុំ Grab ឱ្យគាំទ្រព្រឹត្តិការណ៍របស់អ្នក។ A student prototype.";
// Telegram commands can only use English letters, so /khmer is the Khmer way to start.
export const COMMANDS = [
  { command: "start", description: "Start in English" },
  { command: "khmer", description: "ចាប់ផ្តើមជាភាសាខ្មែរ (Start in Khmer)" },
  { command: "link", description: "A new button that opens Event Partner, signed in" },
  { command: "logout", description: "Sign out and unlink this Telegram" },
  { command: "jenh", description: "ចាកចេញ និងផ្តាច់ Telegram នេះ (Sign out in Khmer)" },
  { command: "help", description: "Help / ជំនួយ" },
];
export const COMMANDS_KM = [
  { command: "start", description: "ចាប់ផ្តើមជាភាសាអង់គ្លេស" },
  { command: "khmer", description: "ចាប់ផ្តើមជាភាសាខ្មែរ" },
  { command: "link", description: "ប៊ូតុងថ្មីដែលបើក Event Partner ដោយបានចូលគណនីរួច" },
  { command: "logout", description: "ចាកចេញជាភាសាអង់គ្លេស" },
  { command: "jenh", description: "ចាកចេញ និងផ្តាច់ Telegram នេះ" },
  { command: "help", description: "ជំនួយ" },
];

const KHMER_WORDS = /^(ខ្មែរ|ភាសាខ្មែរ|ចាប់ផ្តើម|ចាប់ផ្ដើម|ជំនួយ|ចាកចេញ|ចេញ)$/;

// What a message asks for, and in which language to answer.
// /start is English, /khmer and "/start km" (from a t.me/<bot>?start=km link) are Khmer. Other messages follow
// the language of the person's Telegram. /link (or the old /newlink) asks for a new link button.
// /logout signs out, so the person can switch account. /jenh (Khmer for "leave") is the Khmer /logout.
export function readMessage(text: string, telegramLang = ""): { kind: "welcome" | "help" | "link" | "logout" | "connect"; lang: Lang; code?: string } {
  const t = String(text ?? "").trim();
  const cmd = t.startsWith("/") ? t.split(/[\s@]/)[0].toLowerCase() : "";
  const payload = (t.split(/\s+/)[1] ?? "").toLowerCase();
  const own: Lang = /^km/i.test(telegramLang) ? "km" : "en";
  // "/start c_<code>": the Connect Telegram link from the website.
  const c = /^c_([A-Za-z0-9_-]{20,60})$/.exec((t.split(/\s+/)[1] ?? ""));
  if (cmd === "/start" && c) return { kind: "connect", lang: /^km/i.test(telegramLang) ? "km" : "en", code: c[1] };
  if (cmd === "/khmer" || cmd === "/km") return { kind: "welcome", lang: "km" };
  if (cmd === "/start") return { kind: "welcome", lang: payload === "km" ? "km" : payload === "en" ? "en" : own };
  if (cmd === "/english" || cmd === "/en") return { kind: "welcome", lang: "en" };
  if (cmd === "/help") return { kind: "help", lang: own };
  if (cmd === "/link" || cmd === "/newlink") return { kind: "link", lang: payload === "km" ? "km" : payload === "en" ? "en" : own };
  if (cmd === "/logout" || cmd === "/signout") return { kind: "logout", lang: payload === "km" ? "km" : payload === "en" ? "en" : own };
  if (cmd === "/jenh" || cmd === "/chenh") return { kind: "logout", lang: "km" };
  // Khmer words, with or without "/": ចាប់ផ្តើម (start), ជំនួយ (help), ចាកចេញ (sign out). Telegram's command menu only
  // takes English letters, so these work when typed.
  const word = t.replace(/^\//, "").split(/\s/)[0];
  if (KHMER_WORDS.test(word)) return { kind: word === "ជំនួយ" ? "help" : word.endsWith("ចេញ") ? "logout" : "welcome", lang: "km" };
  return { kind: "welcome", lang: own };
}

// The button under each message that shows it in the other language: "lang:km:welcome", "lang:en:help".
// A message with a sign-in button also says whose it is: "lang:km:link:o" (organizer) or "lang:km:hello:s" (Grab staff).
type Plain = "welcome" | "help" | "logout";
type Linked = "link" | "hello";
type Switch = { lang: Lang; kind: Plain } | { lang: Lang; kind: Linked; account: Kind };
export const switchData = (to: Lang, kind: Plain | Linked, account?: Kind) =>
  `lang:${to}:${kind}` + (kind === "link" || kind === "hello" ? ":" + (account === "staff" ? "s" : "o") : "");
export function readSwitch(data: string): Switch | null {
  const m = /^lang:(en|km):(welcome|help|logout|link|hello)(?::([os]))?$/.exec(String(data ?? ""));
  if (!m || (m[2] === "link" || m[2] === "hello") !== !!m[3]) return null;
  if (m[2] === "link" || m[2] === "hello") return { lang: m[1] as Lang, kind: m[2] as Linked, account: m[3] === "s" ? "staff" : "organizer" };
  return { lang: m[1] as Lang, kind: m[2] as Plain };
}
// The other buttons: "open:en" (help's Open button) and "pick:km:o" (an account after /logout).
type Action = { type: "open"; lang: Lang } | { type: "pick"; lang: Lang; account: Kind };
export const openData = (lang: Lang) => `open:${lang}`;
export const pickData = (lang: Lang, account: Kind) => `pick:${lang}:${account === "staff" ? "s" : "o"}`;
export function readAction(data: string): Action | null {
  const d = String(data ?? "");
  const o = /^open:(en|km)$/.exec(d);
  if (o) return { type: "open", lang: o[1] as Lang };
  const p = /^pick:(en|km):([os])$/.exec(d);
  if (p) return { type: "pick", lang: p[1] as Lang, account: p[2] === "s" ? "staff" : "organizer" };
  return null;
}

// The website addresses. In Khmer, the website opens in Khmer.
const km = (lang: Lang) => (lang === "km" ? "&lang=km" : "");
export const onceUrl = (app: string, lang: Lang, code: string) => app + "/?once=" + encodeURIComponent(code) + km(lang);
export const joinUrl = (app: string, lang: Lang, code: string) => app + "/?join=" + encodeURIComponent(code) + km(lang);
// Add an account: the website signs out, the person signs in or signs up, and that account is linked to this Telegram.
export const bindUrl = (app: string, lang: Lang, code: string) => app + "/?bind=" + encodeURIComponent(code) + km(lang);
export const staffSite = (app: string, lang: Lang = "en") => app + "/" + (lang === "km" ? "?lang=km" : "") + "#grab";
// The code inside a link button's address (once or join), so the language button can keep the same link.
export function codeIn(url: string, key: "once" | "join" | "bind"): string | null {
  try {
    return new URL(url).searchParams.get(key);
  } catch {
    return null;
  }
}
export const onceCode = (url: string) => codeIn(url, "once");

// Someone new: a button that opens the sign-up form on the website (a one-time link), and the Grab staff sign-in.
// "I already have an account" (with a bind code): sign in on the website, and that account is linked here.
export function welcomeNew(app: string, lang: Lang, code: string, prefix = "", bind = "") {
  const t = TEXT[lang], other: Lang = lang === "en" ? "km" : "en";
  return {
    text: prefix + t.welcomeNew,
    reply_markup: { inline_keyboard: [[{ text: t.orgButton, url: joinUrl(app, lang, code) }], [{ text: t.staffButton, url: staffSite(app, lang) }],
      ...(bind ? [[{ text: t.haveAccount, url: bindUrl(app, lang, bind) }]] : []),
      [{ text: t.other, callback_data: switchData(other, "welcome") }]] },
  };
}
// Someone we know: a button that opens Event Partner, signed in (a one-time link). hello: the /start greeting.
export function linkMessage(app: string, lang: Lang, who: Account, code: string, hello = false) {
  const t = TEXT[lang], other: Lang = lang === "en" ? "km" : "en";
  return {
    text: (hello ? t.hello : t.link)(who.name, t.role[who.kind]),
    reply_markup: { inline_keyboard: [[{ text: t.linkButton, url: onceUrl(app, lang, code) }], [{ text: t.other, callback_data: switchData(other, hello ? "hello" : "link", who.kind) }]] },
  };
}
// After /logout: the accounts linked to this Telegram, one button each, and Add another account (with a bind code).
export function pickMessage(lang: Lang, accounts: Account[], app = "", bind = "") {
  const t = TEXT[lang], other: Lang = lang === "en" ? "km" : "en";
  return {
    text: t.logout,
    reply_markup: { inline_keyboard: [...accounts.map((a) => [{ text: `${a.name} (${t.role[a.kind]})`, callback_data: pickData(lang, a.kind) }]),
      ...(app && bind ? [[{ text: t.addAccount, url: bindUrl(app, lang, bind) }]] : []),
      [{ text: t.other, callback_data: switchData(other, "logout") }]] },
  };
}
// After /logout: one button that opens the website signed out. Whatever account the person signs in to, or makes,
// is linked to this Telegram (a bind code).
export function signedOut(app: string, lang: Lang, bind: string) {
  const t = TEXT[lang], other: Lang = lang === "en" ? "km" : "en";
  return {
    text: t.signedOut,
    reply_markup: { inline_keyboard: [...(bind ? [[{ text: t.linkButton, url: bindUrl(app, lang, bind) }]] : []), [{ text: t.other, callback_data: switchData(other, "logout") }]] },
  };
}
export function help(app: string, lang: Lang) {
  const t = TEXT[lang], other: Lang = lang === "en" ? "km" : "en";
  return {
    text: t.help.replace("{site}", staffSite(app, lang)),
    reply_markup: { inline_keyboard: [[{ text: t.linkButton, callback_data: openData(lang) }], [{ text: t.other, callback_data: switchData(other, "help") }]] },
  };
}
