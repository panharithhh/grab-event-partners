// Organizers no longer sign up on the website: the Telegram bot (supabase/functions/tg-bot) creates their
// account and sends them a private portal link. This old endpoint stays so that old pages get a clear answer.
// Deploy with JWT verification off.
const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

Deno.serve((req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  return new Response(JSON.stringify({ error: "Organizers join through our Telegram bot now." }), {
    status: 410,
    headers: { ...cors, "Content-Type": "application/json" },
  });
});
