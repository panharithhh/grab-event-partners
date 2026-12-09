// Checks the Mini App sign-in against launch data signed the way Telegram signs it.
// Run: deno test -A supabase/functions/tma/verify_test.ts
import { createHmac } from "node:crypto";

Deno.env.set("SUPABASE_URL", Deno.env.get("SUPABASE_URL") ?? "http://localhost:54321");
Deno.env.set("SUPABASE_SERVICE_ROLE_KEY", Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "service-key");
// The function starts a server when it loads. These tests only need its signature check.
(Deno as unknown as { serve: unknown }).serve = () => ({});
const { verifyInitData } = await import("./index.ts");

// Signed separately with node:crypto, the way Telegram signs launch data.
function sign(fields: Record<string, string>, token: string) {
  const check = Object.keys(fields).sort().map((k) => `${k}=${fields[k]}`).join("\n");
  const secret = createHmac("sha256", "WebAppData").update(token).digest();
  return new URLSearchParams({ ...fields, hash: createHmac("sha256", secret).update(check).digest("hex") }).toString();
}
const token = "123456789:AAtest-token_for-checks";
const now = Math.floor(Date.now() / 1000);
const user = JSON.stringify({ id: 555, first_name: "Sok", last_name: "Dara", username: "sokdara", language_code: "km" });
const good = sign({ auth_date: String(now), query_id: "AAHdF6IQAAAAAN0XohDhrOrc", user, signature: "sig-from-telegram_x" }, token);
const must = (cond: boolean, what: string) => { if (!cond) throw new Error(what); };

Deno.test("good launch data gives the user", async () => must((await verifyInitData(good, token))?.id === 555, "no user"));
Deno.test("another bot's token is refused", async () => must((await verifyInitData(good, "123456789:other")) === null, "accepted"));
Deno.test("a changed user is refused", async () => must((await verifyInitData(good.replace("Sok", "Bob"), token)) === null, "accepted"));
Deno.test("launch data without its hash is refused", async () => must((await verifyInitData(good.replace(/&?hash=[0-9a-f]+/, ""), token)) === null, "accepted"));
Deno.test("launch data older than a day is refused", async () => {
  const old = sign({ auth_date: String(now - 2 * 86400), user }, token);
  must((await verifyInitData(old, token)) === null, "accepted");
});
Deno.test("launch data without a user is refused", async () => {
  must((await verifyInitData(sign({ auth_date: String(now), chat_type: "sender" }, token), token)) === null, "accepted");
});
