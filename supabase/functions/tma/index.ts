// Signs people in inside the Telegram Mini App. Telegram signs the launch data (initData) with the bot token,
// so the server knows who the Telegram user is, with no password and no link.
//   signin    the account this Telegram user has open (an organizer, or Grab staff who linked their Telegram)
//             gets a one-time sign-in token. After a sign-out: { state: "out", accounts } and the app shows
//             the accounts to choose from. Someone new gets { state: "new" } and the app shows the sign-up form.
//   pick      after a sign-out, the person chose one of their accounts. It opens from now on.
//   signout   the person signed out. Their Telegram stays linked, so Event Partner messages still arrive.
//             The bot's /logout does the same. Every signin answer says when this Telegram last signed out (out_at),
//             so the Mini App also ends an email or demo session that started before then.
//   register  a new organizer sends their organization, contact name and phone. The account is made and signed in.
//   link      someone who signed in with email inside the Mini App links their Telegram,
//             so next time the Mini App signs them in by itself. Demo accounts (app_metadata.demo) are never linked.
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
      case "signin": return reply(await signin(tgUser));
      case "pick": return reply(await pick(tgUser, body.kind));
      case "signout": return reply({ ok: !(await signOut(tgUser.id)).error });
      case "register": return reply(await register(tgUser, body));
      case "link": return reply(await link(req, tgUser));
    }
  } catch (e) {
    console.error(e);
    return reply({ state: "error" }, 500);
  }
  return reply({ error: "Unknown action." }, 400);
});

// A one-time sign-in token for the account. The app exchanges it for a session.
async function token(userId: string) {
  const { data: u } = await admin.auth.admin.getUserById(userId);
  const email = u?.user?.email;
  if (!email) return { state: "error" };
  const { data, error } = await admin.auth.admin.generateLink({ type: "magiclink", email });
  if (error || !data?.properties?.hashed_token) {
    console.error("generateLink", error);
    return { state: "error" };
  }
  return { state: "approved", token_hash: data.properties.hashed_token, user: userId };
}

type Kind = "organizer" | "staff";
type Account = { kind: Kind; id: string; name: string };

// The accounts linked to this Telegram user (organizer first), the one they have open (undefined if they never
// chose, null after they signed out), and when they last signed out.
async function accountsOf(tgId: number) {
  const [o, s, c] = await Promise.all([
    admin.from("organizers").select("id, org_name").eq("tg_chat_id", tgId).maybeSingle(),
    admin.from("staff").select("user_id, display_name").eq("tg_user_id", tgId).maybeSingle(),
    admin.from("tg_signin").select("account, signed_out_at").eq("tg_id", tgId).maybeSingle(),
  ]);
  const list: Account[] = [];
  if (o.data) list.push({ kind: "organizer", id: o.data.id, name: o.data.org_name });
  if (s.data) list.push({ kind: "staff", id: s.data.user_id, name: s.data.display_name });
  return { list, open: c.data ? (c.data.account as Kind | null) : undefined, outAt: (c.data?.signed_out_at ?? null) as string | null };
}
const setOpen = (tgId: number, account: Kind | null) =>
  admin.from("tg_signin").upsert({ tg_id: tgId, account, updated_at: new Date().toISOString() });
const signOut = (tgId: number) => {
  const now = new Date().toISOString();
  return admin.from("tg_signin").upsert({ tg_id: tgId, account: null, signed_out_at: now, updated_at: now });
};

async function signin(u: TgUser): Promise<Record<string, unknown>> {
  const { list, open, outAt } = await accountsOf(u.id);
  const name = [u.first_name, u.last_name].filter(Boolean).join(" ").slice(0, 120);
  if (open === null && list.length) return { state: "out", name, out_at: outAt, accounts: list.map((a) => ({ kind: a.kind, name: a.name })) };
  const a = list.find((x) => x.kind === open) ?? list[0];
  return a ? { ...(await token(a.id)), out_at: outAt } : { state: "new", name, out_at: outAt };
}

async function pick(u: TgUser, kind: unknown) {
  const { list } = await accountsOf(u.id);
  const a = list.find((x) => x.kind === kind);
  if (!a) return { ok: false };
  const { error } = await setOpen(u.id, a.kind);
  return { ok: !error };
}

const clean = (v: unknown, max: number) => String(v ?? "").trim().slice(0, max);

async function register(u: TgUser, b: Record<string, unknown>) {
  const org = clean(b.org_name, 120), name = clean(b.contact_name, 120), phone = clean(b.phone, 40);
  if (org.length < 2 || name.length < 2 || !/^\+?[\d\s\-().]{6,20}$/.test(phone)) return { state: "bad" };
  const { list } = await accountsOf(u.id);
  const known = list.find((a) => a.kind === "organizer");
  if (known) { // already has an organizer account: sign in instead
    await setOpen(u.id, "organizer");
    return token(known.id);
  }

  // The sign-in system needs an email address. This one is never used to send mail.
  const email = `tg-${u.id}@telegram.example.com`;
  const { data, error } = await admin.auth.admin.createUser({
    email,
    email_confirm: true,
    user_metadata: { account_type: "organizer", org_name: org, contact_name: name, phone, telegram: u.username ? "@" + u.username : "" },
  });
  let id = data?.user?.id ?? "";
  if (!id) {
    // An earlier try may have stopped half way. Then finish that account.
    const { data: half } = await admin.from("organizers").select("id").eq("email", email).maybeSingle();
    if (!half) {
      console.error("createUser", error);
      return { state: "error" };
    }
    id = half.id;
  }
  const { error: linkErr } = await admin.from("organizers").update({ tg_chat_id: u.id, email: "" }).eq("id", id);
  if (linkErr) {
    console.error("link chat", linkErr);
    return { state: "error" };
  }
  await setOpen(u.id, "organizer");
  return token(id);
}

// Grab staff, or an organizer who joined with email, signed in with email inside the Mini App.
// Their Telegram is linked to that account, and it is the one that opens next time.
async function link(req: Request, u: TgUser) {
  const r = await linkAccount(req, u);
  if (r.ok && r.as) await setOpen(u.id, r.as as Kind);
  return r;
}
async function linkAccount(req: Request, u: TgUser): Promise<{ ok: boolean; as?: Kind; demo?: boolean }> {
  const jwt = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
  const { data } = await admin.auth.getUser(jwt);
  const who = data?.user;
  if (!who) return { ok: false };
  // The demo accounts are shared, so they are never linked to one person's Telegram.
  if (who.app_metadata?.demo === true) return { ok: false, demo: true };
  const { data: staff } = await admin.from("staff").select("user_id, tg_user_id").eq("user_id", who.id).maybeSingle();
  if (staff) {
    if (Number(staff.tg_user_id) === u.id) return { ok: true, as: "staff" };
    // One Telegram account opens one staff account.
    await admin.from("staff").update({ tg_user_id: null }).eq("tg_user_id", u.id);
    const { error } = await admin.from("staff").update({ tg_user_id: u.id }).eq("user_id", who.id);
    return { ok: !error, as: "staff" };
  }
  const { data: org } = await admin.from("organizers").select("id, tg_chat_id").eq("id", who.id).maybeSingle();
  if (!org) return { ok: false };
  if (org.tg_chat_id) return { ok: Number(org.tg_chat_id) === u.id, as: "organizer" };
  const { data: taken } = await admin.from("organizers").select("id").eq("tg_chat_id", u.id).maybeSingle();
  if (taken) return { ok: false, as: "organizer" };
  const { error } = await admin.from("organizers").update({ tg_chat_id: u.id }).eq("id", who.id);
  return { ok: !error, as: "organizer" };
}
