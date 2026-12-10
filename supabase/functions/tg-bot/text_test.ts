// Run with: deno test supabase/functions/tg-bot/text_test.ts
import {
  appUrl, COMMANDS, COMMANDS_KM, DESCRIPTION, help, linkMessage, logoutMessage, onceCode, onceUrl, readMessage, readSwitch, SHORT_DESCRIPTION,
  switchData, TEXT, welcome,
} from "./text.ts";

function eq(a: unknown, b: unknown, what: string) {
  if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${what}: got ${JSON.stringify(a)}, want ${JSON.stringify(b)}`);
}
const APP = "https://app.example";

Deno.test("/start is English, /khmer and a ?start=km link are Khmer", () => {
  eq(readMessage("/start"), { kind: "welcome", lang: "en" }, "/start");
  eq(readMessage("/khmer"), { kind: "welcome", lang: "km" }, "/khmer");
  eq(readMessage("/khmer@Grabeventsponsorship_bot"), { kind: "welcome", lang: "km" }, "/khmer with the bot name");
  eq(readMessage("/start km"), { kind: "welcome", lang: "km" }, "start link in Khmer");
  eq(readMessage("/start", "km"), { kind: "welcome", lang: "km" }, "Telegram set to Khmer");
  eq(readMessage("/start en", "km"), { kind: "welcome", lang: "en" }, "an English link wins");
  eq(readMessage("ខ្មែរ"), { kind: "welcome", lang: "km" }, "the word Khmer");
  eq(readMessage("ជំនួយ"), { kind: "help", lang: "km" }, "the word help in Khmer");
  eq(readMessage("/help"), { kind: "help", lang: "en" }, "/help");
  eq(readMessage("/link"), { kind: "link", lang: "en" }, "/link");
  eq(readMessage("/link", "km"), { kind: "link", lang: "km" }, "/link with Telegram set to Khmer");
  eq(readMessage("/newlink km"), { kind: "link", lang: "km" }, "the old /newlink");
  eq(readMessage("/logout"), { kind: "logout", lang: "en" }, "/logout");
  eq(readMessage("/logout@Grabeventsponsorship_bot", "km"), { kind: "logout", lang: "km" }, "/logout with Telegram set to Khmer");
  eq(readMessage("/jenh"), { kind: "logout", lang: "km" }, "/jenh is the Khmer /logout");
  eq(readMessage("/chenh"), { kind: "logout", lang: "km" }, "/chenh, another spelling");
  eq(readMessage("ចាកចេញ"), { kind: "logout", lang: "km" }, "the Khmer word for sign out");
  eq(readMessage("/ចាកចេញ"), { kind: "logout", lang: "km" }, "the Khmer word with a slash");
  eq(readMessage("/ជំនួយ"), { kind: "help", lang: "km" }, "Khmer help with a slash");
  eq(readMessage("/ចាប់ផ្តើម"), { kind: "welcome", lang: "km" }, "Khmer start with a slash");
  eq(readMessage("hello", "km-KH"), { kind: "welcome", lang: "km" }, "other text");
});

Deno.test("the language button switches between the two", () => {
  eq(readSwitch(switchData("km", "welcome")), { lang: "km", kind: "welcome" }, "to Khmer");
  eq(readSwitch(switchData("en", "help")), { lang: "en", kind: "help" }, "to English");
  eq(readSwitch(switchData("km", "link", "staff")), { lang: "km", kind: "link", account: "staff" }, "a staff link to Khmer");
  eq(readSwitch(switchData("en", "link", "organizer")), { lang: "en", kind: "link", account: "organizer" }, "an organizer link to English");
  eq(readSwitch("lang:km:link"), null, "a link switch must say whose link");
  eq(readSwitch("lang:km:help:s"), null, "only links say whose");
  eq(readSwitch(switchData("km", "logout")), { lang: "km", kind: "logout" }, "a /logout answer to Khmer");
  eq(readSwitch("ok:123"), null, "an old Confirm button");
  eq(readSwitch(""), null, "nothing");
});

Deno.test("Khmer buttons open the app in Khmer; English ones keep the app's own choice", () => {
  eq(appUrl(APP, "en"), APP + "/", "English");
  eq(appUrl(APP, "km"), APP + "/?lang=km", "Khmer");
  eq(appUrl(APP, "en", "signin"), APP + "/?go=signin", "staff sign-in");
  eq(appUrl(APP, "km", "signin"), APP + "/?lang=km&go=signin", "staff sign-in in Khmer");
});

Deno.test("new people choose organizer or Grab staff; people we know get one button", () => {
  const k = (w: any) => w.reply_markup.inline_keyboard.map((row: any[]) => row.map((b) => b.text + " " + (b.web_app?.url ?? b.callback_data)));
  eq(k(welcome(APP, "en", null)), [["Organizer: open Event Partner " + APP + "/"], ["Grab staff: sign in " + APP + "/?go=signin"], ["ភាសាខ្មែរ lang:km:welcome"]], "new, English");
  eq(k(welcome(APP, "km", null)), [["អ្នករៀបចំ៖ បើក Event Partner " + APP + "/?lang=km"], ["បុគ្គលិក Grab៖ ចូលគណនី " + APP + "/?lang=km&go=signin"], ["English lang:en:welcome"]], "new, Khmer");
  const org = welcome(APP, "en", { kind: "organizer", name: "Rock & <Roll>" });
  if (!org.text.includes("Rock &amp; &lt;Roll&gt;")) throw new Error("names are escaped: " + org.text);
  eq(k(org), [["Open Event Partner " + APP + "/"], ["ភាសាខ្មែរ lang:km:welcome"]], "organizer");
  eq(k(welcome(APP, "km", { kind: "staff", name: "Reviewer" })), [["បើកការពិនិត្យ " + APP + "/?lang=km"], ["English lang:en:welcome"]], "staff, Khmer");
  eq(k(help(APP, "km")), [["បើក Event Partner " + APP + "/?lang=km"], ["English lang:en:help"]], "help, Khmer");
  if (!welcome(APP, "en", null, TEXT.en.noAccount).text.startsWith("You need an Event Partner account before you can use /link.")) throw new Error("the no-account note comes first");
  for (const l of ["en", "km"] as const) if (!TEXT[l].help.includes("/link")) throw new Error("help tells about /link in " + l);
  if (!TEXT.en.help.includes("/logout") || !TEXT.km.help.includes("/jenh")) throw new Error("help tells how to switch account");
  for (const l of ["en", "km"] as const) {
    const t = help(APP, l).text;
    if (!t.includes(APP + "/#grab") || t.includes("{site}")) throw new Error("help gives Grab staff the website in " + l + ": " + t);
  }
  eq(k(logoutMessage(APP, "en")), [["Choose an account " + APP + "/"], ["ភាសាខ្មែរ lang:km:logout"]], "/logout, English");
  eq(k(logoutMessage(APP, "km")), [["ជ្រើសរើសគណនី " + APP + "/?lang=km"], ["English lang:en:logout"]], "/jenh, Khmer");
});

Deno.test("/link sends a one-time browser link, and the language button keeps the same link", () => {
  const code = "A".repeat(43);
  const b = (m: any) => m.reply_markup.inline_keyboard.map((row: any[]) => row.map((x) => x.text + " " + (x.url ?? x.callback_data)));
  const en = linkMessage(APP, "en", { kind: "staff", name: "Reviewer <1>" }, code);
  eq(b(en), [["Open in a browser " + APP + "/?once=" + code], ["ភាសាខ្មែរ lang:km:link:s"]], "English buttons");
  if (!en.text.includes("<b>Reviewer &lt;1&gt;</b> (Grab staff)") || !en.text.includes("within 15 minutes")) throw new Error("English text: " + en.text);
  const km = linkMessage(APP, "km", { kind: "organizer", name: "mixue" }, code);
  eq(b(km), [["បើកក្នុងកម្មវិធីរុករក " + APP + "/?once=" + code + "&lang=km"], ["English lang:en:link:o"]], "Khmer buttons");
  if (!km.text.includes("<b>mixue</b> (អ្នករៀបចំ)") || !km.text.includes("15 នាទី")) throw new Error("Khmer text: " + km.text);
  eq(onceCode(onceUrl(APP, "km", code)), code, "the code comes back out of the link");
  eq(onceCode("not a link"), null, "not a link");
});

Deno.test("everything fits Telegram's limits", () => {
  if (DESCRIPTION.length > 512) throw new Error("description is " + DESCRIPTION.length + " characters");
  if (SHORT_DESCRIPTION.length > 120) throw new Error("short description is " + SHORT_DESCRIPTION.length + " characters");
  for (const c of [...COMMANDS, ...COMMANDS_KM]) {
    if (!/^[a-z0-9_]{1,32}$/.test(c.command)) throw new Error("bad command " + c.command);
    if (!c.description.length || c.description.length > 256) throw new Error("bad description for " + c.command);
  }
  for (const d of ["welcome", "help", "logout", "link"] as const) for (const l of ["en", "km"] as const) {
    if (new TextEncoder().encode(switchData(l, d, "organizer")).length > 64) throw new Error("callback data too long");
  }
  for (const l of ["en", "km"] as const) {
    if ((TEXT[l].noAccount + TEXT[l].welcomeNew).length > 4096 || TEXT[l].help.length > 4096) throw new Error("message too long");
  }
  console.log("description", DESCRIPTION.length, "short", SHORT_DESCRIPTION.length);
});
