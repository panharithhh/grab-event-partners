// Signs people in on the Event Partner website with a one-time link from Telegram: <app>/?once=<code> or ?join=<code>.
// The bot's link buttons and the chat messages make the links (supabase/functions/tg-bot and notify).
// A link works once, within 15 minutes. The database keeps only a SHA-256 hash of each code (public.login_links).
//   exchange   a sign-in link: if it is new and unused, it is marked used, and the browser gets a one-time sign-in
//              token for that account. A sign-up link for someone new answers { state: "join", name } and stays
//              unused until register. A used, old or unknown link gets { state: "invalid" }.
//   register   a new organizer sends the sign-up link with their organization, contact name and phone.
//              The account is made, linked to their Telegram, and signed in.
//   signup     a new organizer signs up on the website with their organization, contact name, phone, email and
//              password, and the code of the bot's Open Event Partner link (?bind=), opened in that browser. The
//              link is used up, the account is made and linked to that Telegram, and the browser then signs in with
//              the password. Without a good link: { state: "nolink" }. Sign-up only happens through the bot.
//   connect    a signed-in person asks for a one-time code to link their Telegram (t.me/<bot>?start=c_<code>).
//              The bot then sends them an alert for each new message.
//   bind       the bot's "Add another account" link (?bind=<code>): once the person signs in or signs up on the
//              website, that account is linked to their Telegram, and the bot says so.
//   openbind   the bot's add-account link (?bind=) is opened. Like a sign-up link, it opens once: a second open,
//              or a copy of it opened somewhere else, gets { state: "invalid" }.
//   unlink     the signed-in person unlinks their Telegram: no more alerts there, the bot forgets the chat if no
//              other account is linked to it, and says so in Telegram. The website then ends its other sign-ins.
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
    if (body.action === "bind") return reply(await bind(req, String(body.code ?? "")));
    if (body.action === "unlink") return reply(await unlink(req));
    if (body.action === "openbind") {
      const code = String(body.code ?? "");
      return reply({ state: goodCode(code) && (await openOnce(await sha256(code), "bind")) ? "ok" : "invalid" });
    }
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
  // A sign-up link opens once: the first open marks it opened, and it is used up when the account is made.
  if (row.purpose === "join") return (await openOnce(hash, "join")) ? { state: "join", name: row.tg_name ?? "" } : { state: "invalid" };
  // One update marks the link used, only if it is still unused and new enough. Two browsers can't both get in.
  const { data: rows, error } = await admin.from("login_links").update({ used_at: now })
    .eq("code_hash", hash).eq("purpose", "login").is("used_at", null).gt("expires_at", now)
    .select("user_id");
  if (error) throw error;
  const used = rows?.[0];
  return used?.user_id ? token(used.user_id) : { state: "invalid" };
}

// Marks a sign-up or add-account link opened. Only the first open gets true: a copied or reopened link is refused.
async function openOnce(hash: string, purpose: string) {
  const now = new Date().toISOString();
  const { data, error } = await admin.from("login_links").update({ opened_at: now })
    .eq("code_hash", hash).eq("purpose", purpose).is("used_at", null).is("opened_at", null).gt("expires_at", now).select("code_hash");
  if (error) throw error;
  return !!data?.length;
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

// Sign-up on the website, only with the bot's link. The email is confirmed at once, so the organizer can sign in right
// away. The new-user trigger makes the organizer row from the details.
// Answers { state: "ok", linked: true } or { state: "nolink" | "bad" | "taken" | "error" }.
async function signup(b: Record<string, unknown>) {
  const org = clean(b.org_name, 120), name = clean(b.contact_name, 120), phone = clean(b.phone, 40);
  const email = clean(b.email, 200).toLowerCase(), password = String(b.password ?? "");
  const code = String(b.code ?? "");
  if (!goodCode(code)) return { state: "nolink" };
  if (org.length < 2 || name.length < 2 || !/^\+?[\d\s\-().]{6,20}$/.test(phone)) return { state: "bad" };
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || password.length < 8 || password.length > 72) return { state: "bad" };
  // One update takes the link: it must be opened, unused and new enough. Two sign-ups can't both use it.
  const hash = await sha256(code), now = new Date().toISOString();
  const { data: rows, error: le } = await admin.from("login_links").update({ used_at: now })
    .eq("code_hash", hash).eq("purpose", "bind").is("used_at", null).not("opened_at", "is", null).gt("expires_at", now).select("tg_id");
  if (le) throw le;
  const tg = Number(rows?.[0]?.tg_id);
  if (!tg) return { state: "nolink" };
  const { data, error } = await admin.auth.admin.createUser({
    email, password, email_confirm: true,
    user_metadata: { account_type: "organizer", org_name: org, contact_name: name, phone },
  });
  const id = data?.user?.id;
  if (!id) {
    // No account was made: the link works again, for example to log in to the account that has this email.
    await admin.from("login_links").update({ used_at: null }).eq("code_hash", hash);
    if (/already|exists|registered/i.test(error?.message ?? "")) return { state: "taken" };
    console.error("signup", error);
    return { state: "error" };
  }
  // The new account is linked to the Telegram that sent the link. One Telegram links to one organizer account.
  await admin.from("organizers").update({ tg_chat_id: null }).eq("tg_chat_id", tg).neq("id", id);
  const { error: e } = await admin.from("organizers").update({ tg_chat_id: tg }).eq("id", id);
  if (e) {
    console.error("signup link", e);
    return { state: "ok", linked: false };
  }
  await admin.from("tg_signin").upsert({ tg_id: tg, account: "organizer", updated_at: now });
  await connectedMessage(tg, org);
  return { state: "ok", linked: true };
}

// The bot says in Telegram that the account is connected.
async function connectedMessage(tg: number, name: string) {
  const token = Deno.env.get("TELEGRAM_BOT_TOKEN");
  if (!token) return;
  try {
    await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        chat_id: tg, parse_mode: "HTML",
        text: `✅ Telegram is connected to <b>${esc(name)}</b>. Send /link to open it, and the bot will tell you about new messages.\n` +
          `✅ Telegram បានភ្ជាប់ជាមួយ <b>${esc(name)}</b> ហើយ។ ផ្ញើ /link ដើម្បីបើកវា ហើយបូតនឹងប្រាប់អ្នកពេលមានសារថ្មី។`,
      }),
    });
  } catch (e) {
    console.error("connected message", e);
  }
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

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c] as string);

// Links the Telegram from a bind code to the signed-in account: a Grab staff account or an organizer. One Telegram
// links to one account of each kind, so an older link of the same kind moves here.
async function bind(req: Request, code: string) {
  const jwt = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
  const { data: who } = await admin.auth.getUser(jwt);
  const id = who?.user?.id;
  if (!id) return { state: "signin" };
  if (!goodCode(code)) return { state: "invalid" };
  const now = new Date().toISOString();
  const { data: rows, error } = await admin.from("login_links").update({ used_at: now })
    .eq("code_hash", await sha256(code)).eq("purpose", "bind").is("used_at", null).gt("expires_at", now).select("tg_id");
  if (error) throw error;
  const tg = Number(rows?.[0]?.tg_id);
  if (!tg) return { state: "invalid" };
  const { data: st } = await admin.from("staff").select("user_id, display_name, disabled_at").eq("user_id", id).maybeSingle();
  let name = "", kind = "organizer";
  if (st && !st.disabled_at) {
    await admin.from("staff").update({ tg_user_id: null }).eq("tg_user_id", tg).neq("user_id", id);
    const { error: e } = await admin.from("staff").update({ tg_user_id: tg }).eq("user_id", id);
    if (e) throw e;
    name = st.display_name; kind = "staff";
  } else {
    const { data: o } = await admin.from("organizers").select("id, org_name").eq("id", id).maybeSingle();
    if (!o) return { state: "invalid" };
    await admin.from("organizers").update({ tg_chat_id: null }).eq("tg_chat_id", tg).neq("id", id);
    const { error: e } = await admin.from("organizers").update({ tg_chat_id: tg }).eq("id", id);
    if (e) throw e;
    name = o.org_name;
  }
  await admin.from("tg_signin").upsert({ tg_id: tg, account: kind, updated_at: now });
  await connectedMessage(tg, name);
  return { state: "ok", kind, name };
}

// Unlinks the signed-in account from its Telegram. Unused links of the account stop working.
async function unlink(req: Request) {
  const jwt = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
  const { data: who } = await admin.auth.getUser(jwt);
  const id = who?.user?.id;
  if (!id) return { state: "signin" };
  const [{ data: o }, { data: st }] = await Promise.all([
    admin.from("organizers").select("tg_chat_id").eq("id", id).maybeSingle(),
    admin.from("staff").select("tg_user_id").eq("user_id", id).maybeSingle(),
  ]);
  const tg = Number(o?.tg_chat_id || st?.tg_user_id || 0);
  if (o?.tg_chat_id) { const { error } = await admin.from("organizers").update({ tg_chat_id: null }).eq("id", id); if (error) throw error; }
  if (st?.tg_user_id) { const { error } = await admin.from("staff").update({ tg_user_id: null }).eq("user_id", id); if (error) throw error; }
  await admin.from("login_links").delete().eq("user_id", id).is("used_at", null);
  if (!tg) return { state: "ok" };
  // The bot forgets the chat when nothing else is linked to it.
  const [{ count: oc }, { count: sc }] = await Promise.all([
    admin.from("organizers").select("id", { count: "exact", head: true }).eq("tg_chat_id", tg),
    admin.from("staff").select("user_id", { count: "exact", head: true }).eq("tg_user_id", tg),
  ]);
  if (!oc && !sc) {
    await admin.from("tg_signin").delete().eq("tg_id", tg);
    await admin.from("login_links").delete().eq("tg_id", tg).is("used_at", null);
  }
  const token = Deno.env.get("TELEGRAM_BOT_TOKEN");
  if (token) {
    try {
      await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          chat_id: tg,
          text: "This Telegram is no longer linked to Event Partner. Alerts will not come here. Send /start to link it again.\n" +
            "Telegram នេះលែងភ្ជាប់ជាមួយ Event Partner ទៀតហើយ។ ការជូនដំណឹងនឹងមិនមកទីនេះទៀតទេ។ ផ្ញើ /start ដើម្បីភ្ជាប់ម្តងទៀត។",
        }),
      });
    } catch (e) {
      console.error("unlink message", e);
    }
  }
  return { state: "ok" };
}
