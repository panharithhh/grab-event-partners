// Run with: deno test supabase/functions/tg-bot/text_test.ts
import {
  codeIn, COMMANDS, help, linkMessage, onceCode, onceUrl, openData, pickData, pickMessage,
  readAction, readMessage, readSwitch, signedOut, staffSite, TEXT, welcomeNew,
} from "./text.ts";

function eq(a: unknown, b: unknown, label: string) {
  const sa = JSON.stringify(a), sb = JSON.stringify(b);
  if (sa !== sb) throw new Error(`${label}\n  got:  ${sa}\n  want: ${sb}`);
}
const k = (m: { reply_markup: { inline_keyboard: { text: string; url?: string; callback_data?: string }[][] } }) =>
  m.reply_markup.inline_keyboard.map((row) => row.map((b) => `${b.text} ${b.url ?? b.callback_data}`));

const APP = "https://ep.example";
const CODE = "A".repeat(43);

Deno.test("messages stay English", () => {
  eq(readMessage("/start"), { kind: "welcome", lang: "en" }, "/start");
  eq(readMessage("/start", "km"), { kind: "welcome", lang: "en" }, "Telegram in Khmer still uses English");
  eq(readMessage("/khmer", "en"), { kind: "welcome", lang: "en" }, "/khmer");
  eq(readMessage("/help", "km"), { kind: "help", lang: "en" }, "/help");
  eq(readMessage("/link", "km"), { kind: "link", lang: "en" }, "/link");
  eq(readMessage("/logout", "km"), { kind: "logout", lang: "en" }, "/logout");
});

Deno.test("actions work", () => {
  eq(readAction(openData("en")), { type: "open", lang: "en" }, "help's Open button");
  eq(readAction(pickData("en", "staff")), { type: "pick", lang: "en", account: "staff" }, "an account after /logout");
  eq(readAction("pick:en:x"), null, "not an account");
  eq(readSwitch("lang:en:welcome"), { lang: "en", kind: "welcome" }, "legacy switch");
});

Deno.test("links open the website", () => {
  eq(onceUrl(APP, "en", CODE), APP + "/?once=" + CODE, "sign in, English");
  eq(staffSite(APP, "en"), APP + "/#grab", "Grab staff, English");
  eq(onceCode(onceUrl(APP, "en", CODE)), CODE, "the code comes back out of a sign-in link");
});

Deno.test("every bot message has English buttons only", () => {
  eq(k(welcomeNew(APP, "en", "", "", CODE)), [["Open Event Partner " + APP + "/?bind=" + CODE]], "English: one button to the website");
  if (!TEXT.en.welcomeNew.includes("15")) throw new Error("the welcome says how long the button works");
  const hello = linkMessage(APP, "en", { kind: "organizer", name: "mixue" }, CODE, true);
  eq(k(hello), [["Open Event Partner " + APP + "/?once=" + CODE]], "welcome back, English");
  const en = linkMessage(APP, "en", { kind: "staff", name: "Reviewer" }, CODE);
  eq(k(en), [["Open Event Partner " + APP + "/?once=" + CODE]], "/link, English");
  const two = [{ kind: "organizer", name: "mixue" }, { kind: "staff", name: "Reviewer" }] as const;
  eq(k(pickMessage("en", [...two])), [["mixue (organizer) pick:en:o"], ["Reviewer (Grab staff) pick:en:s"]], "/logout, English");
  eq(k(help(APP, "en")), [["Open Event Partner open:en"]], "help, English");
  eq(k(signedOut(APP, "en", CODE)), [["Open Event Partner " + APP + "/?bind=" + CODE]], "signed out");
  if (COMMANDS.some((c) => c.command === "khmer" || c.command === "jenh")) throw new Error("Khmer commands removed");
});
