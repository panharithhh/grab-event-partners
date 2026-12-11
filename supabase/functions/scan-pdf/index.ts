// Reads an event proposal PDF with Gemini and returns the request form fields: { fields, model, usage }.
// The same prompt and clean-up as dev-server.mjs (POST /api/scan-pdf), which does this on a laptop.
// The app calls it with sb.functions.invoke('scan-pdf', { body: { pdfBase64, fileName } }).
// JWT verification stays on: only signed-in people can use it.
// Secret: GEMINI_API_KEY (Supabase Dashboard > Edge Functions > Secrets). Optional: GEMINI_MODEL.
// The key stays on the server. It is never sent to the browser.

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const reply = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

const MODEL = Deno.env.get("GEMINI_MODEL") || "gemini-3.5-flash-lite";
// A 10 MB PDF is about 13.4 MB as base64.
const MAX_B64 = 14 * 1024 * 1024;

const CITIES = [
  "Phnom Penh", "Siem Reap", "Sihanoukville", "Battambang", "Kampot", "Bavet",
  "Kampong Cham", "Kampong Chhnang", "Kampong Speu", "Kampong Thom", "Kandal",
  "Koh Kong", "Kratie", "Mondul Kiri", "Poipet", "Preah Vihear", "Pursat",
  "Ratanak Kiri", "Serei Saophoan", "Stung Treng", "Takeo",
];

const PROMPT = `You extract structured fields from an event sponsorship proposal PDF for Grab Cambodia's Event Partner form.
Return a single JSON object with these keys (use null when the document does not clearly state it):
- name: string (event name, max 140 chars) or null
- event_type: integer 0..6 (0=Education or university, 1=Concert or festival, 2=Tech or business, 3=Sports, 4=Community market, 5=Car or motor show, 6=Other) or null
- city: string (exact match from ${JSON.stringify(CITIES)}, or "_other" if outside those cities) or null
- event_date: string "YYYY-MM-DD" or null
- end_date: string "YYYY-MM-DD" (only if multi-day event) or null
- start_time: string "HH:MM" (24h) or null
- end_time: string "HH:MM" (24h) or null
- venue: string (venue name, max 160 chars) or null
- people: integer (expected attendees) or null
- rival_sponsor: boolean (true only if a competing ride-hailing app sponsors, false if none, null if silent)
- audience_groups: array of integers from 0..7 (0=High school students, 1=University students, 2=Working professionals, 3=Business owners / entrepreneurs, 4=Families, 5=Community / interest groups, 6=General public / mixed audience, 7=Other) or null
- main_group: integer (0..7 matching audience_groups, 8=Mixed / no main group, 9=Not sure yet) or null
- main_share: integer (0=Less than 25%, 1=25 to 49%, 2=50 to 74%, 3=75 to 100%, 4=Not sure yet) or null
- intl: integer (0=Expats, 1=International visitors, 2=Both, 3=Neither, 4=Not sure) or null
- minors: integer (0=Yes under 18 present, 1=No, 2=Not sure) or null
- age_groups: array of integers from 0..4 (0=15 to 24, 1=25 to 34, 2=35 to 44, 3=45 to 54, 4=55 and over) or null
- audience_note: string (short note on who attends, max 500 chars) or null
- travel_modes: array of integers from 0..3 (0=Own car or motorbike, 1=Grab ride-hailing, 2=Organizer-provided vehicles or shuttles, 3=Fully sponsored Grab rides) or null
- parking: integer (0=Easy and free, 2=Limited, 3=Very hard or none) or null
- pudo: integer (0=Confirmed pickup/drop-off area, 1=Possible but needs coordination, 2=None identified, 3=Not sure yet) or null
- travel_note: string (short note on parking or how guests travel, max 500 chars) or null
- visibility: array of integers from 0..3 (0=Booth on main walking path, 1=Stage slot or mention, 2=Grab logo on posters/tickets, 3=Grab pickup point at venue) or null
- est_reach: integer (estimated people who will see Grab) or null
- est_rides: integer (estimated Grab rides expected) or null
- measure_note: string (short note on anything else Grab gets, max 500 chars) or null
- ask_rides: boolean (true if asking Grab for ride discounts/promo codes) or null
- ask_app: boolean (true if asking Grab for in-app promotion) or null
- booth_fee: integer (booth fee in USD for Grab to pay, 0 if free/not asked) or null

Return ONLY valid JSON.`;

// The clean-up: only the values the form knows are kept. Anything else becomes null.
const intIn = (v: unknown, allowed: number[]) => (typeof v === "number" && Number.isInteger(v) && allowed.includes(v) ? v : null);
const intArr = (v: unknown, allowed: number[]) =>
  Array.isArray(v) ? [...new Set(v.filter((x) => Number.isInteger(x) && allowed.includes(x)))] : null;
const nonNegInt = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? Math.round(v) : null);
const boolOrNull = (v: unknown) => (typeof v === "boolean" ? v : null);
const strOrNull = (v: unknown, max: number) => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null);
const dateOrNull = (v: unknown) => (typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v.trim()) ? v.trim() : null);
const timeOrNull = (v: unknown) => (typeof v === "string" && /^\d{2}:\d{2}$/.test(v.trim().slice(0, 5)) ? v.trim().slice(0, 5) : null);

// deno-lint-ignore no-explicit-any
function sanitize(raw: any) {
  const people = nonNegInt(raw.people);
  const cityRaw = typeof raw.city === "string" ? raw.city.trim() : "";
  const city = CITIES.includes(cityRaw) ? cityRaw : cityRaw === "_other" ? "_other" : null;
  return {
    name: strOrNull(raw.name, 140),
    event_type: intIn(raw.event_type, [0, 1, 2, 3, 4, 5, 6]),
    city,
    event_date: dateOrNull(raw.event_date),
    end_date: dateOrNull(raw.end_date),
    start_time: timeOrNull(raw.start_time),
    end_time: timeOrNull(raw.end_time),
    venue: strOrNull(raw.venue, 160),
    people: people && people >= 1 ? people : null,
    rival_sponsor: boolOrNull(raw.rival_sponsor),
    audience_groups: intArr(raw.audience_groups, [0, 1, 2, 3, 4, 5, 6, 7]),
    main_group: intIn(raw.main_group, [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]),
    main_share: intIn(raw.main_share, [0, 1, 2, 3, 4]),
    intl: intIn(raw.intl, [0, 1, 2, 3, 4]),
    minors: intIn(raw.minors, [0, 1, 2]),
    age_groups: intArr(raw.age_groups, [0, 1, 2, 3, 4]),
    audience_note: strOrNull(raw.audience_note, 500),
    travel_modes: intArr(raw.travel_modes, [0, 1, 2, 3]),
    parking: intIn(raw.parking, [0, 2, 3]),
    pudo: intIn(raw.pudo, [0, 1, 2, 3]),
    travel_note: strOrNull(raw.travel_note, 500),
    visibility: intArr(raw.visibility, [0, 1, 2, 3]),
    est_reach: nonNegInt(raw.est_reach),
    est_rides: nonNegInt(raw.est_rides),
    measure_note: strOrNull(raw.measure_note, 500),
    ask_rides: boolOrNull(raw.ask_rides),
    ask_app: boolOrNull(raw.ask_app),
    booth_fee: nonNegInt(raw.booth_fee),
  };
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return reply({ error: "Use POST." }, 405);
  const key = (Deno.env.get("GEMINI_API_KEY") ?? "").trim();
  if (!key) return reply({ error: "GEMINI_API_KEY is not set." }, 503);

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return reply({ error: "Invalid JSON." }, 400);
  }
  const pdfBase64 = typeof body.pdfBase64 === "string" ? body.pdfBase64.trim() : "";
  if (!pdfBase64) return reply({ error: "Missing pdfBase64." }, 400);
  if (pdfBase64.length > MAX_B64) return reply({ error: "PDF payload too large." }, 413);

  // One retry list: the model, then a fallback. Busy answers (429, 5xx) are tried again after a short wait.
  const models = [MODEL, ...(MODEL === "gemini-3.5-flash-lite" ? ["gemini-3.1-flash-lite"] : [])];
  const callGemini = (m: string, withThinkZero: boolean) => {
    const generationConfig: Record<string, unknown> = { temperature: 0, maxOutputTokens: 2048, responseMimeType: "application/json" };
    if (withThinkZero) generationConfig.thinkingConfig = { thinkingBudget: 0 };
    return fetch(`https://generativelanguage.googleapis.com/v1beta/models/${m}:generateContent`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": key },
      body: JSON.stringify({
        contents: [{ role: "user", parts: [{ inlineData: { mimeType: "application/pdf", data: pdfBase64 } }, { text: PROMPT }] }],
        generationConfig,
      }),
    });
  };

  let gRes: Response | null = null;
  let usedModel = MODEL;
  try {
    for (const m of models) {
      usedModel = m;
      for (let attempt = 0; attempt < 3; attempt++) {
        gRes = await callGemini(m, true);
        if (gRes.status === 400) gRes = await callGemini(m, false);
        if (gRes.ok) break;
        if (![429, 500, 502, 503, 504].includes(gRes.status)) break;
        await new Promise((r) => setTimeout(r, 1500 * (attempt + 1)));
      }
      if (gRes?.ok) break;
    }
  } catch (e) {
    console.error("gemini fetch", e);
    return reply({ error: "Could not reach Gemini." }, 502);
  }
  if (!gRes || !gRes.ok) {
    const detail = gRes ? await gRes.text().catch(() => "") : "";
    console.error("Gemini error:", gRes?.status, detail.slice(0, 300));
    return reply({ error: `Gemini API error (${gRes ? gRes.status : "unknown"}).` }, 502);
  }
  const data = await gRes.json();
  // deno-lint-ignore no-explicit-any
  const parts: any[] = data?.candidates?.[0]?.content?.parts || [];
  const text = parts.filter((p) => typeof p.text === "string" && !p.thought).map((p) => p.text).join("");
  const clean = text.replace(/^\s*```(?:json)?\s*/i, "").replace(/\s*```\s*$/i, "").trim();
  let parsed;
  try {
    parsed = JSON.parse(clean);
  } catch {
    return reply({ error: "Could not parse JSON from Gemini." }, 422);
  }
  return reply({ fields: sanitize(parsed ?? {}), model: usedModel, usage: data?.usageMetadata || null });
});
