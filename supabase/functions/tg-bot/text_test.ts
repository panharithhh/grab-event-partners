// Run with: deno test supabase/functions/tg-bot/text_test.ts
import {
  codeIn, COMMANDS, COMMANDS_KM, DESCRIPTION, help, joinUrl, linkMessage, onceCode, onceUrl, openData, pickData, pickMessage, readAction, signedOut,
  readMessage, readSwitch, SHORT_DESCRIPTION, staffSite, switchData, TEXT, welcomeNew,
} from "./text.ts";

function eq(a: unknown, b: unknown, what: string) {
  if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${what}: got ${JSON.stringify(a)}, want ${JSON.stringify(b)}`);
}
const APP = "https://app.example";
const CODE = "A".repeat(43);
// Each button as "text target": a link, or the data a tap sends back. No button opens a Mini App.
const k = (m: any) => m.reply_markup.inline_keyboard.map((row: any[]) => row.map((b) => {
  if (b.web_app) throw new Error("a Mini App button: " + JSON.stringify(b));
  return b.text + " " + (b.url ?? b.callback_data);
}));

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

Deno.test("the buttons say what they do", () => {
  eq(readSwitch(switchData("km", "welcome")), { lang: "km", kind: "welcome" }, "to Khmer");
  eq(readSwitch(switchData("en", "help")), { lang: "en", kind: "help" }, "to English");
  eq(readSwitch(switchData("km", "link", "staff")), { lang: "km", kind: "link", account: "staff" }, "a staff link to Khmer");
  eq(readSwitch(switchData("en", "hello", "organizer")), { lang: "en", kind: "hello", account: "organizer" }, "a welcome back to English");
  eq(readSwitch("lang:km:link"), null, "a link switch must say whose link");
  eq(readSwitch("lang:km:help:s"), null, "only links say whose");
  eq(readSwitch(switchData("km", "logout")), { lang: "km", kind: "logout" }, "a /logout answer to Khmer");
  eq(readSwitch("ok:123"), null, "an old Confirm button");
  eq(readSwitch(""), null, "nothing");
  eq(readAction(openData("km")), { type: "open", lang: "km" }, "help's Open button");
  eq(readAction(pickData("en", "staff")), { type: "pick", lang: "en", account: "staff" }, "an account after /logout");
  eq(readAction(pickData("km", "organizer")), { type: "pick", lang: "km", account: "organizer" }, "an organizer account in Khmer");
  eq(readAction("pick:km:x"), null, "not an account");
  eq(readAction(switchData("km", "help")), null, "a language button is not an action");
});

Deno.test("links open the website; in Khmer, in Khmer", () => {
  eq(onceUrl(APP, "en", CODE), APP + "/?once=" + CODE, "sign in");
  eq(onceUrl(APP, "km", CODE), APP + "/?once=" + CODE + "&lang=km", "sign in, Khmer");
  eq(joinUrl(APP, "en", CODE), APP + "/?join=" + CODE, "sign up");
  eq(staffSite(APP), APP + "/#grab", "Grab staff");
  eq(staffSite(APP, "km"), APP + "/?lang=km#grab", "Grab staff, Khmer");
  eq(onceCode(onceUrl(APP, "km", CODE)), CODE, "the code comes back out of a sign-in link");
  eq(codeIn(joinUrl(APP, "km", CODE), "join"), CODE, "the code comes back out of a sign-up link");
  eq(onceCode("not a link"), null, "not a link");
});

Deno.test("someone new gets a sign-up button and the Grab staff sign-in", () => {
  eq(k(welcomeNew(APP, "en", CODE)), [["Organizer: set up your account " + APP + "/?join=" + CODE], ["Grab staff: sign in " + APP + "/#grab"], ["ភាសាខ្មែរ lang:km:welcome"]], "English");
  eq(k(welcomeNew(APP, "km", CODE)), [["អ្នករៀបចំ៖ បង្កើតគណនី " + APP + "/?join=" + CODE + "&lang=km"], ["បុគ្គលិក Grab៖ ចូលគណនី " + APP + "/?lang=km#grab"], ["English lang:en:welcome"]], "Khmer");
  if (!welcomeNew(APP, "en", CODE, TEXT.en.noAccount).text.startsWith("You need an Event Partner account before you can use /link.")) throw new Error("the no-account note comes first");
  for (const l of ["en", "km"] as const) if (!TEXT[l].welcomeNew.includes("15")) throw new Error("the welcome says how long the button works in " + l);
});

Deno.test("someone we know gets one button that opens Event Partner, signed in", () => {
  const hello = linkMessage(APP, "en", { kind: "organizer", name: "Rock & <Roll>" }, CODE, true);
  if (!hello.text.includes("<b>Rock &amp; &lt;Roll&gt;</b> (organizer)") || !hello.text.includes("15 minutes")) throw new Error("welcome back: " + hello.text);
  eq(k(hello), [["Open Event Partner " + APP + "/?once=" + CODE], ["ភាសាខ្មែរ lang:km:hello:o"]], "welcome back, English");
  const en = linkMessage(APP, "en", { kind: "staff", name: "Reviewer <1>" }, CODE);
  eq(k(en), [["Open Event Partner " + APP + "/?once=" + CODE], ["ភាសាខ្មែរ lang:km:link:s"]], "/link, English");
  if (!en.text.includes("<b>Reviewer &lt;1&gt;</b> (Grab staff)") || !en.text.includes("within 15 minutes")) throw new Error("English text: " + en.text);
  const km = linkMessage(APP, "km", { kind: "organizer", name: "mixue" }, CODE);
  eq(k(km), [["បើក Event Partner " + APP + "/?once=" + CODE + "&lang=km"], ["English lang:en:link:o"]], "/link, Khmer");
  if (!km.text.includes("<b>mixue</b> (អ្នករៀបចំ)") || !km.text.includes("15 នាទី")) throw new Error("Khmer text: " + km.text);
});

Deno.test("/logout shows the accounts; /help has an Open button", () => {
  const two = [{ kind: "organizer" as const, name: "mixue" }, { kind: "staff" as const, name: "Reviewer" }];
  eq(k(pickMessage("en", two)), [["mixue (organizer) pick:en:o"], ["Reviewer (Grab staff) pick:en:s"], ["ភាសាខ្មែរ lang:km:logout"]], "/logout, English");
  eq(k(pickMessage("km", two)), [["mixue (អ្នករៀបចំ) pick:km:o"], ["Reviewer (បុគ្គលិក Grab) pick:km:s"], ["English lang:en:logout"]], "/jenh, Khmer");
  eq(k(help(APP, "km")), [["បើក Event Partner open:km"], ["English lang:en:help"]], "help, Khmer");
  for (const l of ["en", "km"] as const) {
    if (!TEXT[l].help.includes("/link")) throw new Error("help tells about /link in " + l);
    const t = help(APP, l).text;
    if (!t.includes(staffSite(APP, l)) || t.includes("{site}")) throw new Error("help gives Grab staff the website in " + l + ": " + t);
  }
  if (!TEXT.en.help.includes("/logout") || !TEXT.km.help.includes("/jenh")) throw new Error("help tells how to switch account");
});

Deno.test("everything fits Telegram's limits", () => {
  if (DESCRIPTION.length > 512) throw new Error("description is " + DESCRIPTION.length + " characters");
  if (SHORT_DESCRIPTION.length > 120) throw new Error("short description is " + SHORT_DESCRIPTION.length + " characters");
  for (const c of [...COMMANDS, ...COMMANDS_KM]) {
    if (!/^[a-z0-9_]{1,32}$/.test(c.command)) throw new Error("bad command " + c.command);
    if (!c.description.length || c.description.length > 256) throw new Error("bad description for " + c.command);
  }
  const data = [openData("km"), pickData("km", "staff"), ...(["welcome", "help", "logout", "link", "hello"] as const).map((d) => switchData("km", d, "organizer"))];
  for (const d of data) if (new TextEncoder().encode(d).length > 64) throw new Error("callback data too long: " + d);
  for (const l of ["en", "km"] as const) {
    if ((TEXT[l].noAccount + TEXT[l].welcomeNew).length > 4096 || TEXT[l].help.length > 4096) throw new Error("message too long");
    if (TEXT[l].oldButton.length > 200) throw new Error("a button answer is at most 200 characters");
  }
  console.log("description", DESCRIPTION.length, "short", SHORT_DESCRIPTION.length);
});

Deno.test("the Connect Telegram link from the website", () => {
  const code = "A".repeat(32);
  eq(readMessage("/start c_" + code, "en"), { kind: "connect", lang: "en", code }, "connect link");
  eq(readMessage("/start c_" + code, "km").lang, "km", "connect in Khmer");
  eq(readMessage("/start c_short", "en").kind, "welcome", "a short code is a plain start");
  eq(readMessage("/link c_" + code, "en").kind, "link", "only /start connects");
});

Deno.test("Add another account opens the website with a bind code", () => {
  const two = [{ kind: "organizer" as const, name: "mixue" }];
  const p = pickMessage("en", two, "https://ep.example", "B".repeat(43));
  const urls = p.reply_markup.inline_keyboard.flat().map((b: any) => b.url).filter(Boolean);
  eq(urls, ["https://ep.example/?bind=" + "B".repeat(43)], "pick: add account link");
  eq(p.text.includes("add another account"), true, "pick text says how to add");
  const w = welcomeNew("https://ep.example", "km", "J".repeat(43), "", "B".repeat(43));
  eq(w.reply_markup.inline_keyboard.flat().some((b: any) => b.url === "https://ep.example/?bind=" + "B".repeat(43) + "&lang=km" && b.text === TEXT.km.haveAccount), true, "welcome: I already have an account");
  eq(codeIn("https://ep.example/?bind=abc", "bind"), "abc", "the language button keeps the bind code");
});

Deno.test("/logout sends one button that opens the website", () => {
  const m = signedOut("https://ep.example", "en", "B".repeat(43));
  const k = m.reply_markup.inline_keyboard;
  eq(k.length, 2, "one open button and the language button");
  eq((k[0][0] as any).url, "https://ep.example/?bind=" + "B".repeat(43), "open button signs out and links");
  eq(k[0][0].text, "Open Event Partner", "button name");
  eq(signedOut("https://ep.example", "km", "B".repeat(43)).reply_markup.inline_keyboard[0][0].text, TEXT.km.linkButton, "Khmer button");
});
