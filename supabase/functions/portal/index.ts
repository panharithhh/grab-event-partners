// Opens Event Partner in a normal browser, for example on a computer, with a one-time link from the bot.
// The bot's /link makes the link (supabase/functions/tg-bot): <app>/?once=<code>. It works once, within 15 minutes.
//   exchange   the browser sends the code. A new, unused link is marked used, and the browser gets a one-time
//              sign-in token for that account. A used, old or unknown link gets { state: "invalid" }.
// The database keeps only a SHA-256 hash of each code (public.login_links).
// Deploy with JWT verification off: the browser is not signed in yet.
import { createClient } from "jsr:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const reply = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
  auth: { persistSession: false, autoRefreshToken: false },
});

export async function sha256(text: string) {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return reply({ error: "Use POST." }, 405);
  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return reply({ error: "Send JSON." }, 400);
  }
  if (body.action !== "exchange") return reply({ error: "Unknown action." }, 400);
  try {
    return reply(await exchange(String(body.code ?? "")));
  } catch (e) {
    console.error(e);
    return reply({ state: "error" }, 500);
  }
});

async function exchange(code: string) {
  if (!/^[A-Za-z0-9_-]{40,64}$/.test(code)) return { state: "invalid" };
  // One update marks the link used, only if it is unused and new enough. Two browsers can't both get in.
  const now = new Date().toISOString();
  const { data: rows, error } = await admin.from("login_links").update({ used_at: now })
    .eq("code_hash", await sha256(code)).is("used_at", null).gt("expires_at", now)
    .select("user_id");
  if (error) throw error;
  const data = rows?.[0];
  if (!data) return { state: "invalid" };
  const { data: u } = await admin.auth.admin.getUserById(data.user_id);
  const email = u?.user?.email;
  if (!email) return { state: "invalid" };
  const { data: link, error: linkErr } = await admin.auth.admin.generateLink({ type: "magiclink", email });
  if (linkErr || !link?.properties?.hashed_token) {
    console.error("generateLink", linkErr);
    return { state: "error" };
  }
  return { state: "approved", token_hash: link.properties.hashed_token, user: data.user_id };
}
