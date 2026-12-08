// Creates an organizer account that can sign in right away.
// Public endpoint: it only ever creates organizer accounts, never Grab staff.
// Deploy with JWT verification off: supabase functions deploy register --no-verify-jwt
import { createClient } from "jsr:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const reply = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...cors, "Content-Type": "application/json" },
  });

const clean = (value: unknown, max: number) => String(value ?? "").trim().slice(0, max);

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return reply({ error: "Use POST." }, 405);

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return reply({ error: "Send the form as JSON." }, 400);
  }

  const email = clean(body.email, 254).toLowerCase();
  const password = String(body.password ?? "");
  const org_name = clean(body.org_name, 120);
  const contact_name = clean(body.contact_name, 120);
  const phone = clean(body.phone, 40);
  const telegram = clean(body.telegram, 60);

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return reply({ error: "Enter a valid email address." }, 400);
  if (password.length < 8 || password.length > 72) return reply({ error: "Use a password of 8 to 72 characters." }, 400);
  if (org_name.length < 2) return reply({ error: "Enter the name of your organization." }, 400);
  if (contact_name.length < 2) return reply({ error: "Enter the name of the contact person." }, 400);

  const url = Deno.env.get("SUPABASE_URL");
  const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !key) return reply({ error: "The server is not set up yet." }, 500);

  const admin = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  const { error } = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: { account_type: "organizer", org_name, contact_name, phone, telegram },
  });

  if (error) {
    const taken = /already|exists|registered/i.test(error.message);
    return reply(
      { error: taken ? "An account with this email already exists. Sign in instead." : "The account could not be created. Try again." },
      taken ? 409 : 400,
    );
  }
  return reply({ ok: true });
});
