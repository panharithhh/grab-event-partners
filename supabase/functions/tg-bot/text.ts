// What the bot says, in English and Khmer, and how it picks the language. No network here, so it can be tested.

export type Lang = "en" | "km";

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
      "<b>Grab staff</b> review the requests there. The first time, sign in with the email and password you were given. After that, Telegram signs you in.\n\n" +
      "On a computer, open this chat in Telegram Desktop.\n\nភាសាខ្មែរ: /khmer",
    moved: "Event Partner now opens only here in Telegram, on your phone or in Telegram Desktop.\n\n",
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
      "<b>បុគ្គលិក Grab</b> ពិនិត្យសំណើនៅទីនោះ។ លើកដំបូង សូមចូលគណនីដោយអ៊ីមែល និងពាក្យសម្ងាត់ដែលអ្នកបានទទួល។ លើកក្រោយ Telegram នឹងឱ្យអ្នកចូលគណនីដោយស្វ័យប្រវត្តិ។\n\n" +
      "នៅលើកុំព្យូទ័រ សូមបើកការជជែកនេះក្នុងកម្មវិធី Telegram សម្រាប់កុំព្យូទ័រ។\n\nEnglish: /start",
    moved: "ឥឡូវនេះ Event Partner បើកតែនៅក្នុង Telegram ប៉ុណ្ណោះ នៅលើទូរសព្ទ ឬក្នុងកម្មវិធី Telegram សម្រាប់កុំព្យូទ័រ។\n\n",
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
  { command: "help", description: "Help / ជំនួយ" },
];
export const COMMANDS_KM = [
  { command: "start", description: "ចាប់ផ្តើមជាភាសាអង់គ្លេស" },
  { command: "khmer", description: "ចាប់ផ្តើមជាភាសាខ្មែរ" },
  { command: "help", description: "ជំនួយ" },
];

const KHMER_WORDS = /^(ខ្មែរ|ភាសាខ្មែរ|ចាប់ផ្តើម|ចាប់ផ្ដើម|ជំនួយ)$/;

// What a message asks for, and in which language to answer.
// /start is English, /khmer and "/start km" (from a t.me/<bot>?start=km link) are Khmer. Other messages follow
// the language of the person's Telegram.
export function readMessage(text: string, telegramLang = ""): { kind: "welcome" | "help" | "moved"; lang: Lang } {
  const t = String(text ?? "").trim();
  const cmd = t.startsWith("/") ? t.split(/[\s@]/)[0].toLowerCase() : "";
  const payload = (t.split(/\s+/)[1] ?? "").toLowerCase();
  const own: Lang = /^km/i.test(telegramLang) ? "km" : "en";
  if (cmd === "/khmer" || cmd === "/km") return { kind: "welcome", lang: "km" };
  if (cmd === "/start") return { kind: "welcome", lang: payload === "km" ? "km" : payload === "en" ? "en" : own };
  if (cmd === "/english" || cmd === "/en") return { kind: "welcome", lang: "en" };
  if (cmd === "/help") return { kind: "help", lang: own };
  if (cmd === "/link" || cmd === "/newlink") return { kind: "moved", lang: own };
  if (KHMER_WORDS.test(t)) return { kind: t === "ជំនួយ" ? "help" : "welcome", lang: "km" };
  return { kind: "welcome", lang: own };
}

// The button under each message that shows it in the other language: "lang:km:welcome", "lang:en:help".
export const switchData = (to: Lang, kind: "welcome" | "help") => `lang:${to}:${kind}`;
export function readSwitch(data: string): { lang: Lang; kind: "welcome" | "help" } | null {
  const m = /^lang:(en|km):(welcome|help)$/.exec(String(data ?? ""));
  return m ? { lang: m[1] as Lang, kind: m[2] as "welcome" | "help" } : null;
}

// The Mini App address for a button. Khmer buttons open the app in Khmer; English ones keep the app's own choice.
export const appUrl = (app: string, lang: Lang, go = "") => {
  const q = [lang === "km" ? "lang=km" : "", go ? "go=" + go : ""].filter(Boolean).join("&");
  return app + "/" + (q ? "?" + q : "");
};

type Who = { org?: { org_name: string } | null; staff?: { display_name: string } | null };
// The welcome for this person: new people choose organizer or Grab staff; people we know get one button.
export function welcome(app: string, lang: Lang, who: Who, prefix = "") {
  const t = TEXT[lang], other: Lang = lang === "en" ? "km" : "en";
  const sw = [{ text: t.other, callback_data: switchData(other, "welcome") }];
  const open = (text: string, go = "") => [{ text, web_app: { url: appUrl(app, lang, go) } }];
  if (who.org) return { text: prefix + t.welcomeOrg(who.org.org_name), reply_markup: { inline_keyboard: [open(t.openOrg), sw] } };
  if (who.staff) return { text: prefix + t.welcomeStaff(who.staff.display_name), reply_markup: { inline_keyboard: [open(t.openStaff), sw] } };
  return { text: prefix + t.welcomeNew, reply_markup: { inline_keyboard: [open(t.orgButton), open(t.staffButton, "signin"), sw] } };
}
export function help(app: string, lang: Lang) {
  const t = TEXT[lang], other: Lang = lang === "en" ? "km" : "en";
  return {
    text: t.help,
    reply_markup: { inline_keyboard: [[{ text: t.openOrg, web_app: { url: appUrl(app, lang) } }], [{ text: t.other, callback_data: switchData(other, "help") }]] },
  };
}
