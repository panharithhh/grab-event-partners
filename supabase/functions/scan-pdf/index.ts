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
const RUBRIC_VERSION = "2026-04-v1";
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
- proposal: object matching the sponsorship packages in the PDF, or null:
  {
    "shared": array of short strings describing shared goals/benefits,
    "packs": array of packages [
      {
        "tier": "gold" | "silver" | "bronze" | "other",
        "name": string (custom tier name when tier is "other", else null),
        "value": number (requested value in USD) or null,
        "benefits": { "logo": string, "stage": string, "app": string, "sampling": string, "usage": number (0-100) },
        "support": {
          "rides": { "users": integer, "rides_per_user": integer, "pct": number (0-100), "khr": integer, "text": string },
          "app": { "text": string },
          "booth": { "usd": number },
          "other": { "name": string, "text": string, "usd": number }
        }
      }
    ]
  }
- sources: object mapping extracted key names to { "page": integer or null, "quote": string (short verbatim snippet, max 120 chars) }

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

function sanitizeProposal(raw: any) {
  if (!raw || typeof raw !== "object") return null;
  const shared = Array.isArray(raw.shared) ? raw.shared.map((x: unknown) => strOrNull(x, 600)).filter(Boolean).slice(0, 6) : [];
  const tiers = ["gold", "silver", "bronze", "other"];
  const packs = Array.isArray(raw.packs) ? raw.packs.slice(0, 6).map((p: any) => {
    if (!p || typeof p !== "object") return null;
    const tier = typeof p.tier === "string" && tiers.includes(p.tier.toLowerCase()) ? p.tier.toLowerCase() : "other";
    const val = typeof p.value === "number" && Number.isFinite(p.value) && p.value >= 0 ? Math.round(p.value * 100) / 100 : null;
    const ben: Record<string, unknown> = {};
    if (p.benefits && typeof p.benefits === "object") {
      for (const k of ["logo", "stage", "app", "sampling"]) {
        const s = strOrNull(p.benefits[k], 600);
        if (s) ben[k] = { text: s };
      }
      if (typeof p.benefits.usage === "number" && p.benefits.usage >= 0 && p.benefits.usage <= 100) {
        ben.usage = { pct: Math.round(p.benefits.usage * 10) / 10 };
      }
    }
    const sup: Record<string, unknown> = {};
    if (p.support && typeof p.support === "object") {
      const sp = p.support;
      if (sp.rides && typeof sp.rides === "object") {
        sup.rides = {
          users: nonNegInt(sp.rides.users),
          rides_per_user: nonNegInt(sp.rides.rides_per_user),
          pct: typeof sp.rides.pct === "number" && sp.rides.pct >= 0 && sp.rides.pct <= 100 ? Math.round(sp.rides.pct * 10) / 10 : null,
          khr: nonNegInt(sp.rides.khr),
          text: strOrNull(sp.rides.text, 600) || "",
        };
      }
      if (sp.app && typeof sp.app === "object") sup.app = { text: strOrNull(sp.app.text, 600) || "" };
      if (sp.booth && typeof sp.booth === "object") sup.booth = { usd: typeof sp.booth.usd === "number" && sp.booth.usd >= 0 ? Math.round(sp.booth.usd * 100) / 100 : null };
      if (sp.other && typeof sp.other === "object") sup.other = { name: strOrNull(sp.other.name, 80) || "", text: strOrNull(sp.other.text, 600) || "", usd: typeof sp.other.usd === "number" && sp.other.usd >= 0 ? Math.round(sp.other.usd * 100) / 100 : null };
    }
    return { tier, name: tier === "other" ? strOrNull(p.name, 60) : null, value: val, ben, support: sup };
  }).filter(Boolean) : [];
  if (!shared.length && !packs.length) return null;
  return { shared, packs };
}

// deno-lint-ignore no-explicit-any
function sanitizeSources(raw: any) {
  if (!raw || typeof raw !== "object") return null;
  const out: Record<string, { page: number | null; quote: string | null }> = {};
  for (const [k, v] of Object.entries(raw)) {
    if (!v || typeof v !== "object") continue;
    const obj = v as Record<string, unknown>;
    out[k] = { page: nonNegInt(obj.page), quote: strOrNull(obj.quote, 120) };
  }
  return Object.keys(out).length ? out : null;
}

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
    proposal: sanitizeProposal(raw.proposal),
    sources: sanitizeSources(raw.sources),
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
  const pdfBase64 = typeof body.pdfBase64 === "string" ? body.pdfBase64.replace(/\s+/g, "") : "";
  const reqData = body.requestData && typeof body.requestData === "object" ? body.requestData as Record<string, unknown> : null;
  if (!pdfBase64 && !reqData) return reply({ error: "Missing pdfBase64 or requestData." }, 400);
  if (pdfBase64) {
    if (pdfBase64.length > MAX_B64) return reply({ error: "PDF payload too large." }, 413);
    let bytes: Uint8Array;
    try {
      const bin = atob(pdfBase64);
      bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    } catch {
      return reply({ error: "Invalid base64 PDF." }, 400);
    }
    if (bytes.length > 10 * 1024 * 1024) return reply({ error: "The PDF must be 10 MB or smaller." }, 413);
    if (bytes.length < 5 || bytes[0] !== 0x25 || bytes[1] !== 0x50 || bytes[2] !== 0x44 || bytes[3] !== 0x46 || bytes[4] !== 0x2d) {
      return reply({ error: "The file must be a valid PDF." }, 400);
    }
  }

  // One retry list: the model, then a fallback. Busy answers (429, 5xx) are tried again after a short wait.
  const models = [MODEL, ...(MODEL === "gemini-3.5-flash-lite" ? ["gemini-3.1-flash-lite"] : [])];
  const callGeminiParts = (m: string, partsIn: unknown[], withThinkZero: boolean) => {
    const generationConfig: Record<string, unknown> = { temperature: 0, maxOutputTokens: 2048, responseMimeType: "application/json" };
    if (withThinkZero) generationConfig.thinkingConfig = { thinkingBudget: 0 };
    return fetch(`https://generativelanguage.googleapis.com/v1beta/models/${m}:generateContent`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": key },
      body: JSON.stringify({
        contents: [{ role: "user", parts: partsIn }],
        generationConfig,
      }),
    });
  };
  const runGemini = async (partsIn: unknown[]) => {
    let res: Response | null = null;
    let mUsed = MODEL;
    for (const m of models) {
      mUsed = m;
      for (let attempt = 0; attempt < 3; attempt++) {
        res = await callGeminiParts(m, partsIn, true);
        if (res.status === 400) res = await callGeminiParts(m, partsIn, false);
        if (res.ok) break;
        if (![429, 500, 502, 503, 504].includes(res.status)) break;
        await new Promise((r) => setTimeout(r, 1500 * (attempt + 1)));
      }
      if (res?.ok) break;
    }
    return { res, model: mUsed };
  };
  // deno-lint-ignore no-explicit-any
  const parseGeminiJson = async (res: Response | null): Promise<any> => {
    if (!res || !res.ok) return null;
    const d = await res.json();
    // deno-lint-ignore no-explicit-any
    const ps: any[] = d?.candidates?.[0]?.content?.parts || [];
    const txt = ps.filter((p) => typeof p.text === "string" && !p.thought).map((p) => p.text).join("");
    const cl = txt.replace(/^\s*```(?:json)?\s*/i, "").replace(/\s*```\s*$/i, "").trim();
    try { return { json: JSON.parse(cl), usage: d?.usageMetadata || null }; } catch { return null; }
  };

  // Stage 1: PDF extraction (when a PDF is provided)
  // deno-lint-ignore no-explicit-any
  let fields: any = null;
  let usedModel = MODEL;
  // deno-lint-ignore no-explicit-any
  let usage1: any = null;
  if (pdfBase64) {
    let stage1: { res: Response | null; model: string };
    try {
      stage1 = await runGemini([{ inlineData: { mimeType: "application/pdf", data: pdfBase64 } }, { text: PROMPT }]);
    } catch (e) {
      console.error("gemini fetch", e);
      return reply({ error: "Could not reach Gemini." }, 502);
    }
    const gRes = stage1.res;
    usedModel = stage1.model;
    if (!gRes || !gRes.ok) {
      const detail = gRes ? await gRes.text().catch(() => "") : "";
      console.error("Gemini error:", gRes?.status, detail.slice(0, 300));
      return reply({ error: `Gemini API error (${gRes ? gRes.status : "unknown"}).` }, 502);
    }
    const parsed1 = await parseGeminiJson(gRes);
    if (!parsed1) return reply({ error: "Could not parse JSON from Gemini." }, 422);
    fields = sanitize(parsed1.json ?? {});
    usage1 = parsed1.usage;
  }

  // Stages 2 & 3: Assessment & Verification (when staff requestData is provided)
  if (!reqData) {
    return reply({ fields, status: "done", rubric_version: RUBRIC_VERSION, model: usedModel, usage: usage1 });
  }

  // Stage 2: Assessment against form submission, written notes, waiting-for-organizer context, and rubric scoring criteria
  const assessPrompt = `You are Grab Cambodia's sponsorship reviewer (${RUBRIC_VERSION}).
Analyze the organizer's request text, sponsorship offer, scoring criteria, and (if present) PDF extracted fields.
${reqData.status === "info" ? "This request is currently in WAITING FOR THE ORGANIZER (Grab previously asked for details: " + JSON.stringify(reqData.decision_note || "") + "). Summarize what is still pending and whether Grab can approve, keep waiting, or decline." : ""}
PDF fields: ${JSON.stringify(fields)}
Submitted request & rubric evaluation: ${JSON.stringify(reqData)}
Return ONLY valid JSON:
{
  "verified": boolean (true if the request details and any PDF are consistent with no major discrepancies),
  "mismatches": array of short strings describing any concrete mismatch between PDF and form (empty array if none or no PDF),
  "evidence": array of up to 4 short factual evidence bullets from the PDF/written text/scoring criteria supporting the assessment,
  "risk_flags": array of short risk strings (e.g. rival sponsor, low attendance, missing PUDO, over-budget, missing details) or empty array,
  "summary": string (1-2 sentence plain-English assessment for Grab staff)
}`;
  // deno-lint-ignore no-explicit-any
  let assessment: any = null;
  try {
    const s2 = await runGemini([{ text: assessPrompt }]);
    usedModel = s2.model;
    const p2 = await parseGeminiJson(s2.res);
    if (p2?.json && typeof p2.json === "object") assessment = p2.json;
  } catch (e) {
    console.error("stage 2 assess error", e);
  }
  if (!assessment) {
    const mm: string[] = [];
    if (fields) {
      if (fields.people != null && typeof reqData.people === "number" && Math.abs(fields.people - reqData.people) > Math.max(50, reqData.people * 0.25)) {
        mm.push(`PDF says ${fields.people} people (form says ${reqData.people})`);
      }
      if (fields.event_date && reqData.event_date && fields.event_date !== reqData.event_date) {
        mm.push(`PDF date is ${fields.event_date} (form says ${reqData.event_date})`);
      }
      if (fields.city && reqData.city && fields.city !== reqData.city) {
        mm.push(`PDF city is ${fields.city} (form says ${reqData.city})`);
      }
      if (fields.rival_sponsor === true && !reqData.rival_sponsor) {
        mm.push("PDF mentions a rival ride app sponsor");
      }
    }
    assessment = {
      verified: mm.length === 0,
      mismatches: mm,
      evidence: fields?.venue ? [`Venue in PDF: ${fields.venue}`] : [],
      risk_flags: fields?.rival_sponsor ? ["rival_sponsor"] : [],
      summary: mm.length ? mm.join("; ") : (fields ? "PDF details match the submitted form." : "Assessed from submitted form text and scoring rubric."),
    };
  }

  // Stage 3: Verification, Gemini Scoring & Recommendation
  const verifyPrompt = `You are the final scoring and decision stage for Grab Cambodia Event Partners (${RUBRIC_VERSION}).
Using the Stage 2 assessment, the organizer's written request, and budget metrics, compute the event's score yourself and decide whether Grab should approve, ask for details ("info"), or decline.
Assessment: ${JSON.stringify(assessment)}
Request & budget context: ${JSON.stringify({ name: reqData.name, venue: reqData.venue, people: reqData.people, cost: reqData.cost, budget_left: reqData.budget_left, review_line: reqData.review_line, fi: reqData.fi, status: reqData.status, decision_note: reqData.decision_note, audience_note: reqData.audience_note, travel_note: reqData.travel_note, measure_note: reqData.measure_note })}
Score each of the 4 criteria from 0 to 5:
1. audience_fit (young/university/urban riders, high Grab adoption)
2. mobility_demand (limited parking, late finish, PUDO plan, high ride need)
3. measurable_value (realistic reach/rides estimates, ticket proof, clear outcomes)
4. brand_visibility (booth, stage, logo, pickup zone, exclusivity)
Then compute an overall score from 0 to 100 and decide "approve", "info", or "decline":
- If mismatches is non-empty, recommend "info" and ask the organizer to clarify.
- If budget_left < cost and score < 70, recommend "decline".
- If budget_left < cost and score >= 70, recommend "info" asking to lower the ask.
- If score >= 75 and cost <= budget_left and verified is true, recommend "approve".
- Otherwise recommend "info" asking for more visibility/proof.
Return ONLY valid JSON:
{
  "score": integer (0..100),
  "criteria_scores": [number, number, number, number] (each 0..5),
  "recommendation": "approve" | "info" | "decline",
  "confidence": "high" | "medium" | "low",
  "reason": string (concise staff-facing reason),
  "ask_message": string (polite organizer-facing message if action is "info", empty string otherwise)
}`;
  // deno-lint-ignore no-explicit-any
  let verification: any = null;
  try {
    const s3 = await runGemini([{ text: verifyPrompt }]);
    const p3 = await parseGeminiJson(s3.res);
    if (p3?.json && ["approve", "info", "decline"].includes(p3.json.recommendation)) {
      verification = p3.json;
      if (typeof verification.score === "number" && Number.isFinite(verification.score)) {
        verification.score = Math.max(0, Math.min(100, Math.round(verification.score)));
      }
      if (Array.isArray(verification.criteria_scores) && verification.criteria_scores.length === 4) {
        verification.criteria_scores = verification.criteria_scores.map((n: unknown) => Math.max(0, Math.min(5, Number(n) || 0)));
      }
    }
  } catch (e) {
    console.error("stage 3 verify error", e);
  }
  if (!verification) {
    const mm = Array.isArray(assessment.mismatches) ? assessment.mismatches : [];
    const sc = Number(reqData.score || 0), cost = Number(reqData.cost || 0), left = Number(reqData.budget_left || 0);
    let rec = "info";
    if (mm.length) rec = "info";
    else if (left < cost) rec = sc < 70 ? "decline" : "info";
    else if (sc >= 75) rec = "approve";
    verification = {
      score: Math.max(0, Math.min(100, Math.round(sc))),
      criteria_scores: Array.isArray(reqData.criteria_scores) ? reqData.criteria_scores : null,
      recommendation: rec,
      confidence: mm.length ? "high" : "medium",
      reason: assessment.summary || `Score ${sc}, cost $${cost}, budget left $${left}.`,
      ask_message: mm.length ? `Please clarify the following details from your proposal PDF: ${mm.join("; ")}.` : "",
    };
  }
  verification.rubric_version = RUBRIC_VERSION;
  verification.status = "done";
  verification.stages = pdfBase64 ? ["extract", "assess", "verify"] : ["assess", "verify"];

  return reply({
    fields,
    assessment,
    verification,
    rubric_version: RUBRIC_VERSION,
    status: "done",
    model: usedModel,
    usage: usage1,
  });
});
