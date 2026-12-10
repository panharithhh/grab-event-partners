// The Admin page: the team that runs Event Partner makes the Grab accounts. Grab staff cannot make accounts.
// Only an admin can call it (app_metadata.admin on the signed-in user; see the end of supabase/schema.sql).
//   list       the Grab accounts: name, email, last sign-in, on or off, Telegram linked, demo
//   add        { name, email, password } a new Grab account
//   off / on   { user_id } turn a Grab account off (it cannot sign in, and its sessions end) or on again
//   password   { user_id, password } a new password for a Grab account
// Each change goes into the history (public.activity).
// Deploy with JWT verification on.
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
const FOREVER = "876000h"; // a turned-off account stays off until an admin turns it on

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return reply({ error: "Use POST." }, 405);
  const jwt = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
  const { data: who } = await admin.auth.getUser(jwt);
  const me = who?.user;
  if (!me) return reply({ error: "Sign in first." }, 401);
  if (me.app_metadata?.admin !== true) return reply({ error: "Only an admin can do this." }, 403);
  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return reply({ error: "Send JSON." }, 400);
  }
  const actor = { id: me.id, name: String(me.user_metadata?.name || me.email || "Admin") };
  try {
    switch (body.action) {
      case "list": return reply(await list());
      case "add": return reply(await add(actor, body));
      case "off": return reply(await turn(actor, String(body.user_id ?? ""), false));
      case "on": return reply(await turn(actor, String(body.user_id ?? ""), true));
      case "password": return reply(await password(actor, String(body.user_id ?? ""), String(body.password ?? "")));
    }
  } catch (e) {
    console.error(e);
    return reply({ error: "Something went wrong. Try again." }, 500);
  }
  return reply({ error: "Unknown action." }, 400);
});

type Actor = { id: string; name: string };
const log = (a: Actor, action: string, subject: string, details: Record<string, unknown> = {}) =>
  admin.from("activity").insert({ actor: a.id, actor_name: a.name, action, subject, details });

async function list() {
  const { data: staff, error } = await admin.from("staff").select("user_id, display_name, tg_user_id, disabled_at, created_at").order("created_at");
  if (error) throw error;
  const { data: users } = await admin.auth.admin.listUsers({ page: 1, perPage: 1000 });
  type User = { id: string; email?: string; last_sign_in_at?: string | null; app_metadata?: Record<string, unknown> };
  type Row = { user_id: string; display_name: string; tg_user_id: number | null; disabled_at: string | null; created_at: string };
  const byId = new Map<string, User>((users?.users ?? []).map((u: User) => [u.id, u]));
  return {
    accounts: (staff ?? []).map((s: Row) => {
      const u = byId.get(s.user_id);
      return {
        user_id: s.user_id, name: s.display_name, email: u?.email ?? "", created_at: s.created_at,
        last_sign_in_at: u?.last_sign_in_at ?? null, off: !!s.disabled_at, telegram: !!s.tg_user_id, demo: u?.app_metadata?.demo === true,
      };
    }),
  };
}

const okEmail = (e: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e) && e.length <= 200;
const okPassword = (p: string) => p.length >= 8 && p.length <= 72;

async function add(a: Actor, b: Record<string, unknown>) {
  const name = String(b.name ?? "").trim().slice(0, 120), email = String(b.email ?? "").trim().toLowerCase(), pw = String(b.password ?? "");
  if (name.length < 2) return { error: "name" };
  if (!okEmail(email)) return { error: "email" };
  if (!okPassword(pw)) return { error: "password" };
  // account_type staff: the sign-up trigger does not make an organizer account for it.
  const { data, error } = await admin.auth.admin.createUser({
    email, password: pw, email_confirm: true, user_metadata: { account_type: "staff", name },
  });
  if (error || !data?.user) return { error: /already|exists|registered/i.test(error?.message ?? "") ? "taken" : "failed" };
  const { error: rowErr } = await admin.from("staff").insert({ user_id: data.user.id, display_name: name });
  if (rowErr) {
    await admin.auth.admin.deleteUser(data.user.id);
    throw rowErr;
  }
  await log(a, "account_add", name, { email });
  return { ok: true, user_id: data.user.id };
}

async function staffRow(id: string) {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const { data } = await admin.from("staff").select("user_id, display_name, disabled_at").eq("user_id", id).maybeSingle();
  return data;
}

async function turn(a: Actor, id: string, on: boolean) {
  const s = await staffRow(id);
  if (!s) return { error: "not_found" };
  if (id === a.id) return { error: "self" };
  const { error } = await admin.auth.admin.updateUserById(id, { ban_duration: on ? "none" : FOREVER });
  if (error) throw error;
  await admin.from("staff").update({ disabled_at: on ? null : new Date().toISOString() }).eq("user_id", id);
  if (!on) await admin.rpc("end_user_sessions", { p_user: id });
  await log(a, on ? "account_on" : "account_off", s.display_name);
  return { ok: true };
}

async function password(a: Actor, id: string, pw: string) {
  const s = await staffRow(id);
  if (!s) return { error: "not_found" };
  if (!okPassword(pw)) return { error: "password" };
  const { error } = await admin.auth.admin.updateUserById(id, { password: pw });
  if (error) throw error;
  await log(a, "password", s.display_name);
  return { ok: true };
}
