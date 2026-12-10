// The Telegram Mini App only opens the Event Partner website. Telegram signs the launch data (initData) with the
// bot token, so the server knows who the Telegram user is.
//   launch    a one-time link that opens the website signed in to the account this Telegram user has open
//             (an organizer, or Grab staff who linked their Telegram). It works once, within 15 minutes.
//             Someone new gets a sign-up link for the website instead ({ state: "new" }).
//             After a sign-out: { state: "out", accounts }, and the Mini App asks which account to open.
//   pick      the person chose one of their accounts. It opens from now on.
//   signout   the person signed out. Their Telegram stays linked, so Event Partner messages still arrive.
//             The bot's /logout does the same.
// The portal function turns a link into a sign-in on the website (supabase/functions/portal).
//
// Secret: TELEGRAM_BOT_TOKEN, the same one as tg-bot.
// Deploy with JWT verification off: Telegram's signature on the launch data proves who the person is.
import { createClient } from "jsr:@supabase/supabase-js@2";

const TOKEN = Deno.env.get("TELEGRAM_BOT_TOKEN") ?? "";
const MAX_AGE_SECONDS = 24 * 3600; // launch data older than a day is refused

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

const enc = new TextEncoder();
async function hmac(key: BufferSource, data: string) {
  const k = await crypto.subtle.importKey("raw", key, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return new Uint8Array(await crypto.subtle.sign("HMAC", k, enc.encode(data)));
}
const hex = (b: Uint8Array) => [...b].map((x) => x.toString(16).padStart(2, "0")).join("");
const sameText = (a: string, b: string) => {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
};

export type TgUser = { id: number; first_name?: string; last_name?: string; username?: string; language_code?: string };

// Checks Telegram's signature on the launch data, as described in core.telegram.org/bots/webapps
// ("Validating data received via the Mini App"), and returns the Telegram user. Returns null if anything is off.
export async function verifyInitData(raw: string, token: string, nowSeconds = Date.now() / 1000): Promise<TgUser | null> {
  if (!raw || !token) return null;
  const params = new URLSearchParams(raw);
  const hash = params.get("hash") ?? "";
  params.delete("hash");
  const check = [...params.entries()]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([k, v]) => `${k}=${v}`)
    .join("\n");
  const secret = await hmac(enc.encode("WebAppData"), token);
  if (!sameText(hex(await hmac(secret, check)), hash)) return null;
  const authDate = Number(params.get("auth_date"));
  if (!authDate || nowSeconds - authDate > MAX_AGE_SECONDS) return null;
  try {
    const user = JSON.parse(params.get("user") ?? "null");
    return user && Number.isSafeInteger(user.id) && user.id > 0 ? user : null;
  } catch {
    return null;
  }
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
  const tgUser = await verifyInitData(String(body.init ?? ""), TOKEN);
  if (!tgUser) return reply({ state: "invalid" });
  try {
    switch (body.action) {
      case "launch": return reply(await launch(tgUser));
      case "pick": return reply(await pick(tgUser, body.kind));
      case "signout": return reply({ ok: !(await signOut(tgUser.id)).error });
    }
  } catch (e) {
    console.error(e);
    return reply({ state: "error" }, 500);
  }
  return reply({ error: "Unknown action." }, 400);
});

type Kind = "organizer" | "staff";
type Account = { kind: Kind; id: string; name: string };

// The accounts linked to this Telegram user (organizer first), the one they have open (undefined if they never
// chose, null after they signed out), and when they last signed out. A Grab account that an admin turned off is left out.
async function accountsOf(tgId: number) {
  const [o, s, c] = await Promise.all([
    admin.from("organizers").select("id, org_name").eq("tg_chat_id", tgId).maybeSingle(),
    admin.from("staff").select("user_id, display_name").eq("tg_user_id", tgId).is("disabled_at", null).maybeSingle(),
    admin.from("tg_signin").select("account, signed_out_at").eq("tg_id", tgId).maybeSingle(),
  ]);
  const list: Account[] = [];
  if (o.data) list.push({ kind: "organizer", id: o.data.id, name: o.data.org_name });
  if (s.data) list.push({ kind: "staff", id: s.data.user_id, name: s.data.display_name });
  return { list, open: c.data ? (c.data.account as Kind | null) : undefined };
}
const setOpen = (tgId: number, account: Kind | null) =>
  admin.from("tg_signin").upsert({ tg_id: tgId, account, updated_at: new Date().toISOString() });
const signOut = (tgId: number) => {
  const now = new Date().toISOString();
  return admin.from("tg_signin").upsert({ tg_id: tgId, account: null, signed_out_at: now, updated_at: now });
};

const LINK_MINUTES = 15;
const randomCode = () => {
  const b = crypto.getRandomValues(new Uint8Array(32));
  return btoa(String.fromCharCode(...b)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
};
async function sha256(text: string) {
  const d = await crypto.subtle.digest("SHA-256", enc.encode(text));
  return hex(new Uint8Array(d));
}
// A new one-time link. Only one works at a time: the older unused ones of the same account or person stop.
// Links older than a day are cleared out.
async function newLink(row: Record<string, unknown>, older: [string, unknown]) {
  await admin.from("login_links").delete().eq(older[0], older[1]).is("used_at", null);
  await admin.from("login_links").delete().lt("created_at", new Date(Date.now() - 24 * 3600_000).toISOString());
  const code = randomCode();
  const { error } = await admin.from("login_links").insert({
    ...row, code_hash: await sha256(code), expires_at: new Date(Date.now() + LINK_MINUTES * 60_000).toISOString(),
  });
  if (error) throw error;
  return code;
}

async function launch(u: TgUser): Promise<Record<string, unknown>> {
  const { list, open } = await accountsOf(u.id);
  const name = [u.first_name, u.last_name].filter(Boolean).join(" ").slice(0, 120);
  if (open === null && list.length) return { state: "out", name, accounts: list.map((a) => ({ kind: a.kind, name: a.name })) };
  const a = list.find((x) => x.kind === open) ?? list[0];
  if (a) return { state: "link", kind: a.kind, name: a.name, code: await newLink({ purpose: "login", user_id: a.id }, ["user_id", a.id]) };
  const code = await newLink({ purpose: "join", tg_id: u.id, tg_name: name, tg_username: u.username ?? "" }, ["tg_id", u.id]);
  return { state: "new", name, code };
}

async function pick(u: TgUser, kind: unknown) {
  const { list } = await accountsOf(u.id);
  const a = list.find((x) => x.kind === kind);
  if (!a) return { ok: false };
  const { error } = await setOpen(u.id, a.kind);
  return { ok: !error };
}
