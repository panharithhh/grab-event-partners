// What the bot says, in English and Khmer, and how it picks the language. No network here, so it can be tested.

export type Lang = "en" | "km";
export type Kind = "organizer" | "staff";
// The account this chat opens: an organizer or Grab staff, with the name the bot greets.
export type Account = { kind: Kind; name: string };
// How long a /link link works.
export const LINK_MINUTES = 15;

const html = (s: string) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c] as string);

export const TEXT = {
  en: {
    welcomeNew: "Welcome to <b>Event Partner</b>. Event organizers ask Grab to support their events here, and Grab staff review them.\n\n" +
      "<b>Event organizer?</b> Tap the first button. Set up your account once, then send your event.\n\n" +
      "<b>Grab staff?</b> Tap the second button and sign in with your work email. You do this once. After that, Telegram signs you in.",
    orgButton: "Organizer: open Event Partner",
    staffButton: "Grab staff: sign in",
    welcomeOrg: (name: string) => `Welcome back, <b>${html(name)}</b>. Tap the button to open Event Partner.`,
    openOrg: "Open Event Partner",
    welcomeStaff: (name: string) => `Welcome back, <b>${html(name)}</b>. Tap the button to open the review.`,
    openStaff: "Open the review",
    help: "Event Partner runs inside Telegram. Tap <b>Open</b> at the bottom of this chat, or a button below.\n\n" +
      "<b>Event organizers</b> ask Grab to support their events there.\n" +
      "<b>Grab staff</b> review the requests there. The first time, sign in with the email and password you were given. After that, Telegram signs you in. " +
      "Grab staff can also sign in on the website: {site}\n\n" +
      "On a computer, open this chat in Telegram Desktop, or send /link. The bot sends a one-time link that opens Event Partner in your browser.\n\n" +
      "To use another account, send /logout, or tap <b>Sign out</b> at the top of Event Partner.\n\nភាសាខ្មែរ: /khmer",
    link: (name: string, kind: Kind) => `Your one-time link is ready. It opens Event Partner in a browser, for example on a computer, ` +
      `and signs you in as <b>${html(name)}</b> (${kind === "staff" ? "Grab staff" : "organizer"}).\n\n` +
      `The link works once, within ${LINK_MINUTES} minutes. Do not share it.`,
    linkButton: "Open in a browser",
    noAccount: "You need an Event Partner account before you can use /link. Set one up first.\n\n",
    linkFailed: "The link could not be made. Try again in a minute.",
    logout: "You are signed out of Event Partner. Tap the button to choose an account, or to sign in with another one.",
    logoutButton: "Choose an account",
    failed: "That did not work. Try again in a minute.",
    other: "ភាសាខ្មែរ",
    oldButton: "This button no longer works. Event Partner opens here in Telegram now.",
  },
  km: {
    welcomeNew: "សូមស្វាគមន៍មកកាន់ <b>Event Partner</b>។ អ្នករៀបចំព្រឹត្តិការណ៍ស្នើសុំ Grab ឱ្យគាំទ្រព្រឹត្តិការណ៍របស់ពួកគេនៅទីនេះ ហើយបុគ្គលិក Grab ពិនិត្យសំណើទាំងនោះ។\n\n" +
      "<b>អ្នករៀបចំព្រឹត្តិការណ៍?</b> ចុចប៊ូតុងទីមួយ។ បង្កើតគណនីតែម្តង រួចផ្ញើព្រឹត្តិការណ៍របស់អ្នក។\n\n" +
      "<b>បុគ្គលិក Grab?</b> ចុចប៊ូតុងទីពីរ ហើយចូលគណនីដោយអ៊ីមែលការងាររបស់អ្នក។ អ្នកធ្វើវាតែម្តង៖ លើកក្រោយ Telegram នឹងឱ្យអ្នកចូលគណនីដោយស្វ័យប្រវត្តិ។",
    orgButton: "អ្នករៀបចំ៖ បើក Event Partner",
    staffButton: "បុគ្គលិក Grab៖ ចូលគណនី",
    welcomeOrg: (name: string) => `សូមស្វាគមន៍ការត្រឡប់មកវិញ <b>${html(name)}</b>។ ចុចប៊ូតុងដើម្បីបើក Event Partner។`,
    openOrg: "បើក Event Partner",
    welcomeStaff: (name: string) => `សូមស្វាគមន៍ការត្រឡប់មកវិញ <b>${html(name)}</b>។ ចុចប៊ូតុងដើម្បីបើកការពិនិត្យ។`,
    openStaff: "បើកការពិនិត្យ",
    help: "Event Partner ដំណើរការនៅក្នុង Telegram។ ចុច <b>Open</b> នៅខាងក្រោមការជជែកនេះ ឬប៊ូតុងខាងក្រោម។\n\n" +
      "<b>អ្នករៀបចំព្រឹត្តិការណ៍</b> ស្នើសុំ Grab ឱ្យគាំទ្រព្រឹត្តិការណ៍របស់ពួកគេនៅទីនោះ។\n" +
      "<b>បុគ្គលិក Grab</b> ពិនិត្យសំណើនៅទីនោះ។ លើកដំបូង សូមចូលគណនីដោយអ៊ីមែល និងពាក្យសម្ងាត់ដែលអ្នកបានទទួល។ លើកក្រោយ Telegram នឹងឱ្យអ្នកចូលគណនីដោយស្វ័យប្រវត្តិ។ " +
      "បុគ្គលិក Grab ក៏អាចចូលគណនីនៅលើគេហទំព័របានដែរ៖ {site}\n\n" +
      "នៅលើកុំព្យូទ័រ សូមបើកការជជែកនេះក្នុងកម្មវិធី Telegram សម្រាប់កុំព្យូទ័រ ឬផ្ញើ /link។ បូតនឹងផ្ញើតំណប្រើម្តង ដែលបើក Event Partner ក្នុងកម្មវិធីរុករករបស់អ្នក។\n\n" +
      "ដើម្បីប្រើគណនីផ្សេង សូមផ្ញើ /jenh ឬចុច <b>ចាកចេញ</b> នៅខាងលើ Event Partner។\n\nEnglish: /start",
    link: (name: string, kind: Kind) => `តំណប្រើម្តងរបស់អ្នករួចរាល់ហើយ។ វាបើក Event Partner ក្នុងកម្មវិធីរុករក ឧទាហរណ៍នៅលើកុំព្យូទ័រ ` +
      `ហើយឱ្យអ្នកចូលគណនីជា <b>${html(name)}</b> (${kind === "staff" ? "បុគ្គលិក Grab" : "អ្នករៀបចំ"})។\n\n` +
      `តំណនេះប្រើបានតែម្តង ក្នុងរយៈពេល ${LINK_MINUTES} នាទី។ កុំចែករំលែកវាជាមួយអ្នកដទៃ។`,
    linkButton: "បើកក្នុងកម្មវិធីរុករក",
    noAccount: "អ្នកត្រូវមានគណនី Event Partner មុននឹងប្រើ /link បាន។ សូមបង្កើតគណនីជាមុនសិន។\n\n",
    linkFailed: "មិនអាចបង្កើតតំណបានទេ។ សូមព្យាយាមម្តងទៀតក្នុងរយៈពេលមួយនាទី។",
    logout: "អ្នកបានចាកចេញពី Event Partner ហើយ។ ចុចប៊ូតុងខាងក្រោម ដើម្បីជ្រើសរើសគណនី ឬចូលគណនីផ្សេង។",
    logoutButton: "ជ្រើសរើសគណនី",
    failed: "មិនបានសម្រេចទេ។ សូមព្យាយាមម្តងទៀតក្នុងរយៈពេលមួយនាទី។",
    other: "English",
    oldButton: "ប៊ូតុងនេះលែងប្រើបានហើយ។ ឥឡូវនេះ Event Partner បើកនៅក្នុង Telegram។",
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
  { command: "link", description: "One-time link to open Event Partner in a browser" },
  { command: "logout", description: "Sign out, to switch account" },
  { command: "jenh", description: "ចាកចេញ ដើម្បីប្តូរគណនី (Sign out in Khmer)" },
  { command: "help", description: "Help / ជំនួយ" },
];
export const COMMANDS_KM = [
  { command: "start", description: "ចាប់ផ្តើមជាភាសាអង់គ្លេស" },
  { command: "khmer", description: "ចាប់ផ្តើមជាភាសាខ្មែរ" },
  { command: "link", description: "តំណប្រើម្តង ដើម្បីបើក Event Partner ក្នុងកម្មវិធីរុករក" },
  { command: "logout", description: "ចាកចេញជាភាសាអង់គ្លេស" },
  { command: "jenh", description: "ចាកចេញ ដើម្បីប្តូរគណនី" },
  { command: "help", description: "ជំនួយ" },
];

const KHMER_WORDS = /^(ខ្មែរ|ភាសាខ្មែរ|ចាប់ផ្តើម|ចាប់ផ្ដើម|ជំនួយ|ចាកចេញ|ចេញ)$/;

// What a message asks for, and in which language to answer.
// /start is English, /khmer and "/start km" (from a t.me/<bot>?start=km link) are Khmer. Other messages follow
// the language of the person's Telegram. /link (or the old /newlink) asks for a one-time browser link.
// /logout signs out, so the person can switch account. /jenh (Khmer for "leave") is the Khmer /logout.
export function readMessage(text: string, telegramLang = ""): { kind: "welcome" | "help" | "link" | "logout"; lang: Lang } {
  const t = String(text ?? "").trim();
  const cmd = t.startsWith("/") ? t.split(/[\s@]/)[0].toLowerCase() : "";
  const payload = (t.split(/\s+/)[1] ?? "").toLowerCase();
  const own: Lang = /^km/i.test(telegramLang) ? "km" : "en";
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
// A /link message also says whose link it is: "lang:km:link:o" (organizer) or "lang:km:link:s" (Grab staff).
type Plain = "welcome" | "help" | "logout";
type Switch = { lang: Lang; kind: Plain } | { lang: Lang; kind: "link"; account: Kind };
export const switchData = (to: Lang, kind: Plain | "link", account?: Kind) =>
  `lang:${to}:${kind}` + (kind === "link" ? ":" + (account === "staff" ? "s" : "o") : "");
export function readSwitch(data: string): Switch | null {
  const m = /^lang:(en|km):(welcome|help|logout|link)(?::([os]))?$/.exec(String(data ?? ""));
  if (!m || (m[2] === "link") !== !!m[3]) return null;
  if (m[2] === "link") return { lang: m[1] as Lang, kind: "link", account: m[3] === "s" ? "staff" : "organizer" };
  return { lang: m[1] as Lang, kind: m[2] as Plain };
}

// The Mini App address for a button. Khmer buttons open the app in Khmer; English ones keep the app's own choice.
export const appUrl = (app: string, lang: Lang, go = "") => {
  const q = [lang === "km" ? "lang=km" : "", go ? "go=" + go : ""].filter(Boolean).join("&");
  return app + "/" + (q ? "?" + q : "");
};

// The welcome for this person: new people choose organizer or Grab staff; people we know get one button.
export function welcome(app: string, lang: Lang, who: Account | null, prefix = "") {
  const t = TEXT[lang], other: Lang = lang === "en" ? "km" : "en";
  const sw = [{ text: t.other, callback_data: switchData(other, "welcome") }];
  const open = (text: string, go = "") => [{ text, web_app: { url: appUrl(app, lang, go) } }];
  if (who?.kind === "organizer") return { text: prefix + t.welcomeOrg(who.name), reply_markup: { inline_keyboard: [open(t.openOrg), sw] } };
  if (who?.kind === "staff") return { text: prefix + t.welcomeStaff(who.name), reply_markup: { inline_keyboard: [open(t.openStaff), sw] } };
  return { text: prefix + t.welcomeNew, reply_markup: { inline_keyboard: [open(t.orgButton), open(t.staffButton, "signin"), sw] } };
}

// The browser address of a one-time link. In Khmer, the app opens in Khmer.
export const onceUrl = (app: string, lang: Lang, code: string) => app + "/?once=" + encodeURIComponent(code) + (lang === "km" ? "&lang=km" : "");
// The code inside a one-time link's address, so the language button can keep the same link.
export function onceCode(url: string): string | null {
  try {
    return new URL(url).searchParams.get("once");
  } catch {
    return null;
  }
}
// The answer to /link: whose link it is, how long it works, and a button that opens it in the browser.
export function linkMessage(app: string, lang: Lang, who: Account, code: string) {
  const t = TEXT[lang], other: Lang = lang === "en" ? "km" : "en";
  return {
    text: t.link(who.name, who.kind),
    reply_markup: { inline_keyboard: [[{ text: t.linkButton, url: onceUrl(app, lang, code) }], [{ text: t.other, callback_data: switchData(other, "link", who.kind) }]] },
  };
}
// The answer to /logout: a button that opens Event Partner, where the person chooses an account.
export function logoutMessage(app: string, lang: Lang) {
  const t = TEXT[lang], other: Lang = lang === "en" ? "km" : "en";
  return {
    text: t.logout,
    reply_markup: { inline_keyboard: [[{ text: t.logoutButton, web_app: { url: appUrl(app, lang) } }], [{ text: t.other, callback_data: switchData(other, "logout") }]] },
  };
}
// The staff sign-in on the website, for the help text.
export const staffSite = (app: string) => app + "/#grab";
export function help(app: string, lang: Lang) {
  const t = TEXT[lang], other: Lang = lang === "en" ? "km" : "en";
  return {
    text: t.help.replace("{site}", staffSite(app)),
    reply_markup: { inline_keyboard: [[{ text: t.openOrg, web_app: { url: appUrl(app, lang) } }], [{ text: t.other, callback_data: switchData(other, "help") }]] },
  };
}
