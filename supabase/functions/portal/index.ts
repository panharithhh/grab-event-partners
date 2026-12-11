// Signs people in on the Event Partner website with a one-time link from Telegram: <app>/?once=<code> or ?join=<code>.
// The bot's link buttons and the chat messages make the links (supabase/functions/tg-bot and notify).
// A link works once, within 15 minutes. The database keeps only a SHA-256 hash of each code (public.login_links).
//   exchange   a sign-in link: if it is new and unused, it is marked used, and the browser gets a one-time sign-in
//              token for that account. A sign-up link for someone new answers { state: "join", name } and stays
//              unused until register. A used, old or unknown link gets { state: "invalid" }.
//   register   a new organizer sends the sign-up link with their organization, contact name and phone.
//              The account is made, linked to their Telegram, and signed in.
//   signup     a new organizer signs up on the website with their organization, contact name, phone, email and
//              password. The account is made and the browser then signs in with the password. No Telegram needed.
//   connect    a signed-in person asks for a one-time code to link their Telegram (t.me/<bot>?start=c_<code>).
//              The bot then sends them an alert for each new message.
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
const goodCode = (code: string) => /^[A-Za-z0-9_-]{40,64}$/.test(code);

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return reply({ error: "Use POST." }, 405);
  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return reply({ error: "Send JSON." }, 400);
  }
  try {
    if (body.action === "exchange") return reply(await exchange(String(body.code ?? "")));
    if (body.action === "register") return reply(await register(body));
    if (body.action === "signup") return reply(await signup(body));
    if (body.action === "connect") return reply(await connect(req));
  } catch (e) {
    console.error(e);
    return reply({ state: "error" }, 500);
  }
  return reply({ error: "Unknown action." }, 400);
});

// A one-time sign-in token for the account. The browser exchanges it for a session.
async function token(userId: string) {
  const { data: u } = await admin.auth.admin.getUserById(userId);
  const email = u?.user?.email;
  if (!email) return { state: "invalid" };
  const { data: link, error } = await admin.auth.admin.generateLink({ type: "magiclink", email });
  if (error || !link?.properties?.hashed_token) {
    console.error("generateLink", error);
    return { state: "error" };
  }
  return { state: "approved", token_hash: link.properties.hashed_token, user: userId };
}

async function exchange(code: string) {
  if (!goodCode(code)) return { state: "invalid" };
  const hash = await sha256(code);
  const now = new Date().toISOString();
  const { data: row } = await admin.from("login_links").select("purpose, used_at, expires_at, tg_name").eq("code_hash", hash).maybeSingle();
  if (!row || row.used_at || new Date(row.expires_at) <= new Date(now)) return { state: "invalid" };
  // A sign-up link is used up when the account is made.
  if (row.purpose === "join") return { state: "join", name: row.tg_name ?? "" };
  // One update marks the link used, only if it is still unused and new enough. Two browsers can't both get in.
  const { data: rows, error } = await admin.from("login_links").update({ used_at: now })
    .eq("code_hash", hash).eq("purpose", "login").is("used_at", null).gt("expires_at", now)
    .select("user_id");
  if (error) throw error;
  const used = rows?.[0];
  return used?.user_id ? token(used.user_id) : { state: "invalid" };
}

const clean = (v: unknown, max: number) => String(v ?? "").trim().slice(0, max);

async function register(b: Record<string, unknown>) {
  const code = String(b.code ?? "");
  const org = clean(b.org_name, 120), name = clean(b.contact_name, 120), phone = clean(b.phone, 40);
  if (!goodCode(code)) return { state: "invalid" };
  if (org.length < 2 || name.length < 2 || !/^\+?[\d\s\-().]{6,20}$/.test(phone)) return { state: "bad" };
  const now = new Date().toISOString();
  const { data: rows, error } = await admin.from("login_links").update({ used_at: now })
    .eq("code_hash", await sha256(code)).eq("purpose", "join").is("used_at", null).gt("expires_at", now)
    .select("tg_id, tg_username");
  if (error) throw error;
  const link = rows?.[0];
  if (!link?.tg_id) return { state: "invalid" };
  const tgId = Number(link.tg_id);
  const opened = () => admin.from("tg_signin").upsert({ tg_id: tgId, account: "organizer", updated_at: now });

  // This Telegram already has an organizer account: sign in to it instead.
  const { data: known } = await admin.from("organizers").select("id").eq("tg_chat_id", tgId).maybeSingle();
  if (known) {
    await opened();
    return token(known.id);
  }
  // The sign-in system needs an email address. This one is never used to send mail.
  const email = `tg-${tgId}@telegram.example.com`;
  const { data, error: made } = await admin.auth.admin.createUser({
    email,
    email_confirm: true,
    user_metadata: { account_type: "organizer", org_name: org, contact_name: name, phone, telegram: link.tg_username ? "@" + link.tg_username : "" },
  });
  let id = data?.user?.id ?? "";
  if (!id) {
    // An earlier try may have stopped half way. Then finish that account.
    const { data: half } = await admin.from("organizers").select("id").eq("email", email).maybeSingle();
    if (!half) {
      console.error("createUser", made);
      return { state: "error" };
    }
    id = half.id;
  }
  const { error: linkErr } = await admin.from("organizers").update({ tg_chat_id: tgId, email: "" }).eq("id", id);
  if (linkErr) {
    console.error("link chat", linkErr);
    return { state: "error" };
  }
  await opened();
  return token(id);
}

// Sign-up on the website. The email is confirmed at once, so the organizer can sign in right away.
// The new-user trigger makes the organizer row from the details. Answers { state: "ok" | "bad" | "taken" | "error" }.
async function signup(b: Record<string, unknown>) {
  const org = clean(b.org_name, 120), name = clean(b.contact_name, 120), phone = clean(b.phone, 40);
  const email = clean(b.email, 200).toLowerCase(), password = String(b.password ?? "");
  if (org.length < 2 || name.length < 2 || !/^\+?[\d\s\-().]{6,20}$/.test(phone)) return { state: "bad" };
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || password.length < 8 || password.length > 72) return { state: "bad" };
  const { data, error } = await admin.auth.admin.createUser({
    email, password, email_confirm: true,
    user_metadata: { account_type: "organizer", org_name: org, contact_name: name, phone },
  });
  if (data?.user?.id) return { state: "ok" };
  if (/already|exists|registered/i.test(error?.message ?? "")) return { state: "taken" };
  console.error("signup", error);
  return { state: "error" };
}

// A one-time code that links the caller's Telegram to their account. It works once, within 15 minutes.
async function connect(req: Request) {
  const jwt = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
  const { data: who } = await admin.auth.getUser(jwt);
  const id = who?.user?.id;
  if (!id) return { state: "signin" };
  await admin.from("login_links").delete().eq("user_id", id).eq("purpose", "connect").is("used_at", null);
  const b = crypto.getRandomValues(new Uint8Array(24));
  const code = btoa(String.fromCharCode(...b)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  const { error } = await admin.from("login_links").insert({
    purpose: "connect", user_id: id, code_hash: await sha256(code), expires_at: new Date(Date.now() + 15 * 60_000).toISOString(),
  });
  if (error) {
    console.error("connect", error);
    return { state: "error" };
  }
  return { state: "ok", code };
}
