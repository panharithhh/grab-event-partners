// Run with: deno test supabase/functions/tg-bot/text_test.ts
import { appUrl, COMMANDS, COMMANDS_KM, DESCRIPTION, help, readMessage, readSwitch, SHORT_DESCRIPTION, switchData, TEXT, welcome } from "./text.ts";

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
  eq(readMessage("/link"), { kind: "moved", lang: "en" }, "an old command");
  eq(readMessage("hello", "km-KH"), { kind: "welcome", lang: "km" }, "other text");
});

Deno.test("the language button switches between the two", () => {
  eq(readSwitch(switchData("km", "welcome")), { lang: "km", kind: "welcome" }, "to Khmer");
  eq(readSwitch(switchData("en", "help")), { lang: "en", kind: "help" }, "to English");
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
  eq(k(welcome(APP, "en", {})), [["Organizer: open Event Partner " + APP + "/"], ["Grab staff: sign in " + APP + "/?go=signin"], ["ភាសាខ្មែរ lang:km:welcome"]], "new, English");
  eq(k(welcome(APP, "km", {})), [["អ្នករៀបចំ៖ បើក Event Partner " + APP + "/?lang=km"], ["បុគ្គលិក Grab៖ ចូលគណនី " + APP + "/?lang=km&go=signin"], ["English lang:en:welcome"]], "new, Khmer");
  const org = welcome(APP, "en", { org: { org_name: "Rock & <Roll>" } });
  if (!org.text.includes("Rock &amp; &lt;Roll&gt;")) throw new Error("names are escaped: " + org.text);
  eq(k(org), [["Open Event Partner " + APP + "/"], ["ភាសាខ្មែរ lang:km:welcome"]], "organizer");
  eq(k(welcome(APP, "km", { staff: { display_name: "Reviewer" } })), [["បើកការពិនិត្យ " + APP + "/?lang=km"], ["English lang:en:welcome"]], "staff, Khmer");
  eq(k(help(APP, "km")), [["បើក Event Partner " + APP + "/?lang=km"], ["English lang:en:help"]], "help, Khmer");
  if (!welcome(APP, "en", {}, TEXT.en.moved).text.startsWith("Event Partner now opens only here")) throw new Error("the old-link note comes first");
});

Deno.test("everything fits Telegram's limits", () => {
  if (DESCRIPTION.length > 512) throw new Error("description is " + DESCRIPTION.length + " characters");
  if (SHORT_DESCRIPTION.length > 120) throw new Error("short description is " + SHORT_DESCRIPTION.length + " characters");
  for (const c of [...COMMANDS, ...COMMANDS_KM]) {
    if (!/^[a-z0-9_]{1,32}$/.test(c.command)) throw new Error("bad command " + c.command);
    if (!c.description.length || c.description.length > 256) throw new Error("bad description for " + c.command);
  }
  for (const d of ["welcome", "help"] as const) for (const l of ["en", "km"] as const) {
    if (new TextEncoder().encode(switchData(l, d)).length > 64) throw new Error("callback data too long");
  }
  for (const l of ["en", "km"] as const) if (TEXT[l].welcomeNew.length > 4096 || TEXT[l].help.length > 4096) throw new Error("message too long");
  console.log("description", DESCRIPTION.length, "short", SHORT_DESCRIPTION.length);
});
