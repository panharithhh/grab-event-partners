// Organizers used to open Event Partner in a browser with a private link from the bot. The app now runs only
// inside Telegram (see supabase/functions/tma), so this old endpoint gives a clear answer. Deploy with JWT verification off.
const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

Deno.serve((req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  return new Response(JSON.stringify({ error: "Event Partner opens in Telegram now." }), {
    status: 410,
    headers: { ...cors, "Content-Type": "application/json" },
  });
});
