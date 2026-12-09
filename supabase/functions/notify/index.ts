// Tells the other side of a chat when someone sends a message:
// the organizer when Grab writes, and every Grab staff member when the organizer writes.
// Organizers who joined through Telegram get a message from the bot. Everyone else gets an email.
// The app calls it right after it saves a message. JWT verification stays on.
//
// Telegram uses TELEGRAM_BOT_TOKEN, the same secret as the tg-bot function.
// Email needs one key, set as an Edge Function secret:
//   RESEND_API_KEY  (resend.com; without your own domain it only delivers to your own email)
//   or BREVO_API_KEY (brevo.com; send to anyone after you verify the sender email)
// Optional: MAIL_FROM, for example "Event Partner <you@example.com>", and APP_URL for the link.
// Without an email key no email goes out, and the chat still works.
import { createClient } from "jsr:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const reply = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] as string);

// One email per chat and per side in this time, so a burst of messages sends one email.
const QUIET_MINUTES = 10;

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return reply({ error: "Use POST." }, 405);

  const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
    auth: { persistSession: false },
  });

  // The caller must be signed in, and must be the person who sent the message.
  const token = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
  const { data: who } = await admin.auth.getUser(token);
  if (!who?.user) return reply({ error: "Sign in first." }, 401);

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return reply({ error: "Send JSON." }, 400);
  }
  const { data: m } = await admin.from("messages").select("*").eq("id", String(body.message_id ?? "")).maybeSingle();
  if (!m || m.sender_id !== who.user.id) return reply({ error: "Message not found." }, 404);
  if (m.emailed_at) return reply({ sent: false, reason: "already sent" });

  const { data: r } = await admin.from("requests").select("id, name, organizer_id").eq("id", m.request_id).single();
  if (!r) return reply({ error: "Request not found." }, 404);
  const { data: org } = await admin.from("organizers").select("org_name, email, tg_chat_id").eq("id", r.organizer_id).single();
  const app = (Deno.env.get("APP_URL") || req.headers.get("origin") || "").replace(/\/$/, "");

  // An organizer who joined through Telegram gets every message from Grab there.
  if (m.from_staff && org?.tg_chat_id) {
    const result = await telegram(admin, org.tg_chat_id, r, m, app);
    if (result.sent) await admin.from("messages").update({ emailed_at: new Date().toISOString() }).eq("id", m.id);
    return reply(result);
  }

  const since = new Date(Date.now() - QUIET_MINUTES * 60_000).toISOString();
  const { count } = await admin.from("messages").select("id", { count: "exact", head: true })
    .eq("request_id", m.request_id).eq("from_staff", m.from_staff).gte("emailed_at", since);
  if (count) return reply({ sent: false, reason: "emailed less than 10 minutes ago" });

  const to: string[] = [];
  if (m.from_staff) {
    if (org?.email) to.push(org.email);
  } else {
    const { data: staff } = await admin.from("staff").select("user_id");
    for (const s of staff ?? []) {
      const { data } = await admin.auth.admin.getUserById(s.user_id);
      if (data?.user?.email) to.push(data.user.email);
    }
  }
  if (!to.length) return reply({ sent: false, reason: "no one to email" });

  const link = app + (m.from_staff ? "/#messages/" : "/#grab/messages/") + r.id;
  const sender = m.from_staff ? "Grab" : (org?.org_name || "The organizer");
  const subject = `New message from ${sender} about ${r.name}`;
  const text = `${sender} wrote about ${r.name}:\n\n${m.body}\n\nOpen the chat: ${link}`;
  const html = `<div style="font-family:Arial,sans-serif;font-size:15px;line-height:1.5;color:#1C1C1C">` +
    `<p><b>${esc(sender)}</b> wrote about <b>${esc(r.name)}</b>:</p>` +
    `<p style="margin:0 0 16px;padding:10px 14px;background:#F6F7F8;border-left:3px solid #00B14F;border-radius:6px">${esc(m.body).replace(/\n/g, "<br>")}</p>` +
    `<p><a href="${esc(link)}" style="display:inline-block;background:#00B14F;color:#fff;padding:10px 16px;border-radius:8px;text-decoration:none;font-weight:bold">Open the chat</a></p></div>`;

  const result = await send(to, subject, text, html);
  if (result.sent) await admin.from("messages").update({ emailed_at: new Date().toISOString() }).eq("id", m.id);
  return reply(result);
});

// The bot's message, with a button that opens the chat through the organizer's portal link.
async function telegram(
  // deno-lint-ignore no-explicit-any
  admin: any,
  chat: number,
  r: { id: string; name: string; organizer_id: string },
  m: { body: string; kind: string | null },
  app: string,
) {
  const token = Deno.env.get("TELEGRAM_BOT_TOKEN");
  if (!token) return { sent: false, reason: "no bot token set" };
  const site = /^https:\/\//.test(app) ? app : "https://grab-event-partners.onrender.com";
  const { data: link } = await admin.from("portal_links").select("code").eq("organizer_id", r.organizer_id).maybeSingle();
  const url = site + (link ? "/?p=" + link.code : "/") + "#messages/" + r.id;
  const name = `<b>${esc(r.name)}</b>`;
  const head = m.kind === "approve" ? `Grab approved ${name}.`
    : m.kind === "decline" ? `Grab declined ${name}.`
    : m.kind === "info" ? `Grab needs more details about ${name}.`
    : `New message from Grab about ${name}:`;
  try {
    const res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        chat_id: chat, parse_mode: "HTML", text: `${head}\n\n${esc(m.body)}`, link_preview_options: { is_disabled: true },
        reply_markup: { inline_keyboard: [[{ text: "Open the chat", url }]] },
      }),
    });
    const j = await res.json();
    return j.ok ? { sent: true } : { sent: false, reason: `telegram: ${String(j.description ?? res.status).slice(0, 200)}` };
  } catch (e) {
    return { sent: false, reason: String(e).slice(0, 200) };
  }
}

async function send(to: string[], subject: string, text: string, html: string) {
  const resend = Deno.env.get("RESEND_API_KEY");
  const brevo = Deno.env.get("BREVO_API_KEY");
  const from = Deno.env.get("MAIL_FROM") || "Event Partner <onboarding@resend.dev>";
  try {
    if (resend) {
      const res = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: { Authorization: `Bearer ${resend}`, "Content-Type": "application/json" },
        body: JSON.stringify({ from, to, subject, text, html }),
      });
      return res.ok ? { sent: true } : { sent: false, reason: `resend ${res.status}: ${(await res.text()).slice(0, 200)}` };
    }
    if (brevo) {
      const mm = from.match(/^(.*)<([^>]+)>$/);
      const senderObj = mm ? { name: mm[1].trim() || "Event Partner", email: mm[2].trim() } : { name: "Event Partner", email: from.trim() };
      const res = await fetch("https://api.brevo.com/v3/smtp/email", {
        method: "POST",
        headers: { "api-key": brevo, "Content-Type": "application/json", accept: "application/json" },
        body: JSON.stringify({ sender: senderObj, to: to.map((email) => ({ email })), subject, textContent: text, htmlContent: html }),
      });
      return res.ok ? { sent: true } : { sent: false, reason: `brevo ${res.status}: ${(await res.text()).slice(0, 200)}` };
    }
    return { sent: false, reason: "no email key set" };
  } catch (e) {
    return { sent: false, reason: String(e).slice(0, 200) };
  }
}
