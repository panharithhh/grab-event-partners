// Tells the other side of a chat when someone sends a message:
// the organizer when Grab writes, and every Grab staff member when the organizer writes.
// People linked to Telegram get a message from the bot, in English and Khmer, with a button that opens the chat on the
// website, signed in. Telegram opens it in its own browser. The button is a one-time link: it works once, within
// 15 minutes (public.login_links keeps only a hash of it). After that, /link in the bot gives a new one.
// Everyone else gets an email.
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

// The quiet time for email: one email per chat and per side in this time.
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
  const site = /^https:\/\//.test(app) ? app : "https://grab-event-partners.onrender.com";
  const sender = m.from_staff ? "Grab" : (org?.org_name || "The organizer");

  // People linked to Telegram get every message there. Everyone else gets an email.
  let telegramSent = 0;
  const emailTo: string[] = [];
  if (m.from_staff) {
    // Grab asked for details: the button opens the request form, to edit it and send it again.
    const ask = m.kind === "info";
    if (org?.tg_chat_id) {
      telegramSent += await telegram(org.tg_chat_id, headFor(m, r.name), m.body, await linkTo(admin, r.organizer_id, site, (ask ? "edit/" : "messages/") + r.id),
        ask ? "Edit and send again / កែ ហើយផ្ញើម្តងទៀត" : undefined);
    }
    else if (org?.email) emailTo.push(org.email);
  } else {
    // A Grab account that an admin turned off gets nothing.
    const { data: staff } = await admin.from("staff").select("user_id, tg_user_id").is("disabled_at", null);
    for (const s of staff ?? []) {
      if (s.tg_user_id) {
        const author = `<b>${esc(sender)}</b>`, event = `<b>${esc(r.name)}</b>`;
        telegramSent += await telegram(s.tg_user_id, `${author} wrote about ${event}:\n${author} បានសរសេរអំពី ${event}៖`, m.body, await linkTo(admin, s.user_id, site, "grab/messages/" + r.id));
      } else {
        const { data } = await admin.auth.admin.getUserById(s.user_id);
        if (data?.user?.email) emailTo.push(data.user.email);
      }
    }
  }

  let email: Record<string, unknown> = { sent: false, reason: "no one to email" };
  if (emailTo.length) {
    // One email per chat and per side in the quiet time, so a burst of messages sends one email.
    const since = new Date(Date.now() - QUIET_MINUTES * 60_000).toISOString();
    const { count } = await admin.from("messages").select("id", { count: "exact", head: true })
      .eq("request_id", m.request_id).eq("from_staff", m.from_staff).gte("emailed_at", since);
    if (count) email = { sent: false, reason: "emailed less than 10 minutes ago" };
    else {
      const link = app + (m.kind === "info" ? "/#edit/" : m.from_staff ? "/#messages/" : "/#grab/messages/") + r.id;
      const open = m.kind === "info" ? "Edit and send again" : "Open the chat";
      const subject = `New message from ${sender} about ${r.name}`;
      const text = `${sender} wrote about ${r.name}:\n\n${m.body}\n\n${open}: ${link}`;
      const html = `<div style="font-family:Arial,sans-serif;font-size:15px;line-height:1.5;color:#1C1C1C">` +
        `<p><b>${esc(sender)}</b> wrote about <b>${esc(r.name)}</b>:</p>` +
        `<p style="margin:0 0 16px;padding:10px 14px;background:#F6F7F8;border-left:3px solid #00B14F;border-radius:6px">${esc(m.body).replace(/\n/g, "<br>")}</p>` +
        `<p><a href="${esc(link)}" style="display:inline-block;background:#00B14F;color:#fff;padding:10px 16px;border-radius:8px;text-decoration:none;font-weight:bold">${open}</a></p></div>`;
      email = await send(emailTo, subject, text, html);
    }
  }
  if (telegramSent || email.sent) await admin.from("messages").update({ emailed_at: new Date().toISOString() }).eq("id", m.id);
  return reply({ sent: !!(telegramSent || email.sent), telegram: telegramSent, email });
});

// The first lines of the bot's message to an organizer, in English and Khmer: what Grab decided, or that Grab wrote.
function headFor(m: { kind: string | null }, event: string) {
  const name = `<b>${esc(event)}</b>`;
  return m.kind === "approve" ? `Grab approved ${name}.\nGrab បានអនុម័ត ${name}។`
    : m.kind === "decline" ? `Grab declined ${name}.\nGrab បានបដិសេធ ${name}។`
    : m.kind === "info" ? `Grab needs more details about ${name}.\nGrab ត្រូវការព័ត៌មានបន្ថែមអំពី ${name}។`
    : `New message from Grab about ${name}:\nសារថ្មីពី Grab អំពី ${name}៖`;
}

// A one-time link that opens this page of the website, signed in to the account. Only one works at a time: the older
// unused ones of the account stop. If it can't be made, the link opens the page without signing in.
const LINK_MINUTES = 15;
async function linkTo(admin: ReturnType<typeof createClient>, userId: string, site: string, page: string) {
  const b = crypto.getRandomValues(new Uint8Array(32));
  const code = btoa(String.fromCharCode(...b)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(code));
  const hash = [...new Uint8Array(d)].map((x) => x.toString(16).padStart(2, "0")).join("");
  await admin.from("login_links").delete().eq("user_id", userId).is("used_at", null);
  const { error } = await admin.from("login_links").insert({
    purpose: "login", user_id: userId, code_hash: hash, expires_at: new Date(Date.now() + LINK_MINUTES * 60_000).toISOString(),
  });
  if (error) console.error("link", error);
  return site + "/" + (error ? "" : "?once=" + code) + "#" + page;
}

// The alert on top of every message from the bot, in English and Khmer.
const ALERT = "🔔 <b>You have a new message in Event Partner.</b>\n🔔 <b>អ្នកមានសារថ្មីក្នុង Event Partner។</b>";
// A long message (an approval with its terms) shows its start. The button opens the whole message.
const preview = (s: string) => (s.length > 300 ? s.slice(0, 300).trimEnd() + "…" : s);

// One message from the bot, with a button that opens the chat (or the request form). Telegram does not let anyone forward or save it,
// because the button signs in. Returns 1 when Telegram took it.
async function telegram(chat: number, head: string, body: string, url: string, button = "Open the chat / បើកការជជែក") {
  const token = Deno.env.get("TELEGRAM_BOT_TOKEN");
  if (!token) return 0;
  try {
    const res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        chat_id: chat, parse_mode: "HTML", text: `${ALERT}\n\n${head}\n\n${esc(preview(body))}`, link_preview_options: { is_disabled: true }, protect_content: true,
        reply_markup: { inline_keyboard: [[{ text: button, url }]] },
      }),
    });
    const j = await res.json();
    if (!j.ok) console.error("telegram", j.description ?? res.status);
    return j.ok ? 1 : 0;
  } catch (e) {
    console.error("telegram", e);
    return 0;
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
