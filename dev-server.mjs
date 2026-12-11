// Local dev server: serves the static site on port 8000 and handles POST /api/scan-pdf
// using GEMINI_API_KEY (or ~/.gemini/api_key) so PDF OCR works locally without Supabase CLI.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 8000);
const MODEL = process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite';

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
};

const CITIES = [
  'Phnom Penh', 'Siem Reap', 'Sihanoukville', 'Battambang', 'Kampot', 'Bavet',
  'Kampong Cham', 'Kampong Chhnang', 'Kampong Speu', 'Kampong Thom', 'Kandal',
  'Koh Kong', 'Kratie', 'Mondul Kiri', 'Poipet', 'Preah Vihear', 'Pursat',
  'Ratanak Kiri', 'Serei Saophoan', 'Stung Treng', 'Takeo',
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

function getGeminiKey() {
  if (process.env.GEMINI_API_KEY) return process.env.GEMINI_API_KEY.trim();
  const p = path.join(os.homedir(), '.gemini', 'api_key');
  if (fs.existsSync(p)) return fs.readFileSync(p, 'utf8').trim();
  return '';
}

const intIn = (v, allowed) => (typeof v === 'number' && Number.isInteger(v) && allowed.includes(v) ? v : null);
const intArr = (v, allowed) => (Array.isArray(v) ? [...new Set(v.filter(x => Number.isInteger(x) && allowed.includes(x)))] : null);
const nonNegInt = v => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.round(v) : null);
const boolOrNull = v => (typeof v === 'boolean' ? v : null);
const strOrNull = (v, max) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null);
const dateOrNull = v => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v.trim()) ? v.trim() : null);
const timeOrNull = v => (typeof v === 'string' && /^\d{2}:\d{2}$/.test(v.trim().slice(0, 5)) ? v.trim().slice(0, 5) : null);

function sanitizeProposal(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const shared = Array.isArray(raw.shared) ? raw.shared.map(x => strOrNull(x, 600)).filter(Boolean).slice(0, 6) : [];
  const tiers = ['gold', 'silver', 'bronze', 'other'];
  const packs = Array.isArray(raw.packs) ? raw.packs.slice(0, 6).map(p => {
    if (!p || typeof p !== 'object') return null;
    const tier = typeof p.tier === 'string' && tiers.includes(p.tier.toLowerCase()) ? p.tier.toLowerCase() : 'other';
    const val = typeof p.value === 'number' && Number.isFinite(p.value) && p.value >= 0 ? Math.round(p.value * 100) / 100 : null;
    const ben = {};
    if (p.benefits && typeof p.benefits === 'object') {
      for (const k of ['logo', 'stage', 'app', 'sampling']) {
        const s = strOrNull(p.benefits[k], 600);
        if (s) ben[k] = { text: s };
      }
      if (typeof p.benefits.usage === 'number' && p.benefits.usage >= 0 && p.benefits.usage <= 100) {
        ben.usage = { pct: Math.round(p.benefits.usage * 10) / 10 };
      }
    }
    const sup = {};
    if (p.support && typeof p.support === 'object') {
      const sp = p.support;
      if (sp.rides && typeof sp.rides === 'object') {
        sup.rides = {
          users: nonNegInt(sp.rides.users),
          rides_per_user: nonNegInt(sp.rides.rides_per_user),
          pct: typeof sp.rides.pct === 'number' && sp.rides.pct >= 0 && sp.rides.pct <= 100 ? Math.round(sp.rides.pct * 10) / 10 : null,
          khr: nonNegInt(sp.rides.khr),
          text: strOrNull(sp.rides.text, 600) || '',
        };
      }
      if (sp.app && typeof sp.app === 'object') sup.app = { text: strOrNull(sp.app.text, 600) || '' };
      if (sp.booth && typeof sp.booth === 'object') sup.booth = { usd: typeof sp.booth.usd === 'number' && sp.booth.usd >= 0 ? Math.round(sp.booth.usd * 100) / 100 : null };
      if (sp.other && typeof sp.other === 'object') sup.other = { name: strOrNull(sp.other.name, 80) || '', text: strOrNull(sp.other.text, 600) || '', usd: typeof sp.other.usd === 'number' && sp.other.usd >= 0 ? Math.round(sp.other.usd * 100) / 100 : null };
    }
    return { tier, name: tier === 'other' ? strOrNull(p.name, 60) : null, value: val, ben, support: sup };
  }).filter(Boolean) : [];
  if (!shared.length && !packs.length) return null;
  return { shared, packs };
}

function sanitizeSources(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const out = {};
  for (const [k, v] of Object.entries(raw)) {
    if (!v || typeof v !== 'object') continue;
    out[k] = { page: nonNegInt(v.page), quote: strOrNull(v.quote, 120) };
  }
  return Object.keys(out).length ? out : null;
}

function sanitize(raw) {
  const people = nonNegInt(raw.people);
  const cityRaw = typeof raw.city === 'string' ? raw.city.trim() : '';
  const city = CITIES.includes(cityRaw) ? cityRaw : cityRaw === '_other' ? '_other' : null;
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

async function handleScanPdf(req, res) {
  const key = getGeminiKey();
  if (!key) {
    res.writeHead(503, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: 'No GEMINI_API_KEY or ~/.gemini/api_key found.' }));
    return;
  }
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 16 * 1024 * 1024) {
      res.writeHead(413, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'PDF payload too large.' }));
      return;
    }
    chunks.push(chunk);
  }
  let body;
  try {
    body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    res.writeHead(400, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: 'Invalid JSON.' }));
    return;
  }
  const pdfBase64 = typeof body.pdfBase64 === 'string' ? body.pdfBase64.replace(/\s+/g, '') : '';
  const reqData = body.requestData && typeof body.requestData === 'object' ? body.requestData : null;
  if (!pdfBase64 && !reqData) {
    res.writeHead(400, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: 'Missing pdfBase64 or requestData.' }));
    return;
  }
  if (pdfBase64) {
    const bytes = Buffer.from(pdfBase64, 'base64');
    if (!bytes.length || bytes.length > 10 * 1024 * 1024) {
      res.writeHead(bytes.length > 10 * 1024 * 1024 ? 413 : 400, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'The PDF must be 10 MB or smaller.' }));
      return;
    }
    if (bytes.subarray(0, 5).toString('ascii') !== '%PDF-') {
      res.writeHead(400, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'The file must be a valid PDF.' }));
      return;
    }
  }

  const RUBRIC_VERSION = '2026-04-v1';
  const models = [MODEL, ...(MODEL === 'gemini-3.5-flash-lite' ? ['gemini-3.1-flash-lite'] : [])];
  const callGeminiParts = async (m, partsIn, withThinkZero) => {
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${m}:generateContent`;
    const generationConfig = { temperature: 0, maxOutputTokens: 2048, responseMimeType: 'application/json' };
    if (withThinkZero) generationConfig.thinkingConfig = { thinkingBudget: 0 };
    return fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
      body: JSON.stringify({
        contents: [{ role: 'user', parts: partsIn }],
        generationConfig,
      }),
    });
  };
  const runGemini = async (partsIn) => {
    let res = null;
    let mUsed = MODEL;
    for (const m of models) {
      mUsed = m;
      for (let attempt = 0; attempt < 3; attempt++) {
        res = await callGeminiParts(m, partsIn, true);
        if (res.status === 400) res = await callGeminiParts(m, partsIn, false);
        if (res.ok) break;
        if (![429, 500, 502, 503, 504].includes(res.status)) break;
        await new Promise(r => setTimeout(r, 1500 * (attempt + 1)));
      }
      if (res && res.ok) break;
    }
    return { res, model: mUsed };
  };
  const parseGeminiJson = async (res) => {
    if (!res || !res.ok) return null;
    const d = await res.json();
    const ps = d?.candidates?.[0]?.content?.parts || [];
    const txt = ps.filter(p => typeof p.text === 'string' && !p.thought).map(p => p.text).join('');
    const cl = txt.replace(/^\s*```(?:json)?\s*/i, '').replace(/\s*```\s*$/i, '').trim();
    try { return { json: JSON.parse(cl), usage: d?.usageMetadata || null }; } catch { return null; }
  };

  // Stage 1: PDF extraction (when a PDF is provided)
  let fields = null;
  let usedModel = MODEL;
  let usage1 = null;
  if (pdfBase64) {
    const stage1 = await runGemini([{ inlineData: { mimeType: 'application/pdf', data: pdfBase64 } }, { text: PROMPT }]);
    const gRes = stage1.res;
    usedModel = stage1.model;
    if (!gRes || !gRes.ok) {
      const detail = gRes ? await gRes.text().catch(() => '') : '';
      console.error('Gemini error:', gRes && gRes.status, detail.slice(0, 300));
      res.writeHead(502, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: `Gemini API error (${gRes ? gRes.status : 'unknown'}).` }));
      return;
    }
    const parsed1 = await parseGeminiJson(gRes);
    if (!parsed1) {
      res.writeHead(422, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Could not parse JSON from Gemini.' }));
      return;
    }
    fields = sanitize(parsed1.json);
    usage1 = parsed1.usage;
  }

  // Stages 2 & 3: Assessment & Verification when staff requestData is provided
  if (!reqData) {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ fields, status: 'done', rubric_version: RUBRIC_VERSION, model: usedModel, usage: usage1 }));
    return;
  }

  let assessment = null;
  try {
    const assessPrompt = `You are Grab Cambodia's sponsorship reviewer (${RUBRIC_VERSION}).
Analyze the organizer's request text, sponsorship offer, scoring criteria, and (if present) PDF extracted fields.
${reqData.status === 'info' ? 'This request is currently in WAITING FOR THE ORGANIZER (Grab previously asked for details: ' + JSON.stringify(reqData.decision_note || '') + '). Summarize what is still pending and whether Grab can approve, keep waiting, or decline.' : ''}
PDF fields: ${JSON.stringify(fields)}
Submitted request & rubric evaluation: ${JSON.stringify(reqData)}
Return ONLY valid JSON:
{
  "verified": boolean,
  "mismatches": array of short strings describing any mismatch between PDF and form (empty array if none or no PDF),
  "evidence": array of up to 4 short factual evidence bullets from the PDF/written text/scoring criteria,
  "risk_flags": array of short risk strings or empty array,
  "summary": string
}`;
    const s2 = await runGemini([{ text: assessPrompt }]);
    usedModel = s2.model;
    const p2 = await parseGeminiJson(s2.res);
    if (p2?.json && typeof p2.json === 'object') assessment = p2.json;
  } catch (e) { console.error('stage 2 assess error', e); }
  if (!assessment) {
    const mm = [];
    if (fields) {
      if (fields.people != null && typeof reqData.people === 'number' && Math.abs(fields.people - reqData.people) > Math.max(50, reqData.people * 0.25)) {
        mm.push(`PDF says ${fields.people} people (form says ${reqData.people})`);
      }
      if (fields.event_date && reqData.event_date && fields.event_date !== reqData.event_date) {
        mm.push(`PDF date is ${fields.event_date} (form says ${reqData.event_date})`);
      }
      if (fields.city && reqData.city && fields.city !== reqData.city) {
        mm.push(`PDF city is ${fields.city} (form says ${reqData.city})`);
      }
      if (fields.rival_sponsor === true && !reqData.rival_sponsor) mm.push('PDF mentions a rival ride app sponsor');
    }
    assessment = {
      verified: mm.length === 0,
      mismatches: mm,
      evidence: fields?.venue ? [`Venue in PDF: ${fields.venue}`] : [],
      risk_flags: fields?.rival_sponsor ? ['rival_sponsor'] : [],
      summary: mm.length ? mm.join('; ') : (fields ? 'PDF details match the submitted form.' : 'Assessed from submitted form text and scoring rubric.'),
    };
  }

  let verification = null;
  try {
    const verifyPrompt = `You are the final scoring and decision stage for Grab Cambodia Event Partners (${RUBRIC_VERSION}).
Using the Stage 2 assessment, the organizer's written request, and budget metrics, compute the event's score yourself (0..100) and 4 criteria scores (0..5: audience_fit, mobility_demand, measurable_value, brand_visibility) and decide whether Grab should approve, ask for details ("info"), or decline.
Assessment: ${JSON.stringify(assessment)}
Request & budget context: ${JSON.stringify({ name: reqData.name, venue: reqData.venue, people: reqData.people, cost: reqData.cost, budget_left: reqData.budget_left, review_line: reqData.review_line, fi: reqData.fi, status: reqData.status, decision_note: reqData.decision_note, audience_note: reqData.audience_note, travel_note: reqData.travel_note, measure_note: reqData.measure_note })}
Return ONLY valid JSON:
{
  "score": integer (0..100),
  "criteria_scores": [number, number, number, number],
  "recommendation": "approve" | "info" | "decline",
  "confidence": "high" | "medium" | "low",
  "reason": string,
  "ask_message": string
}`;
    const s3 = await runGemini([{ text: verifyPrompt }]);
    const p3 = await parseGeminiJson(s3.res);
    if (p3?.json && ['approve', 'info', 'decline'].includes(p3.json.recommendation)) {
      verification = p3.json;
      if (typeof verification.score === 'number' && Number.isFinite(verification.score)) {
        verification.score = Math.max(0, Math.min(100, Math.round(verification.score)));
      }
      if (Array.isArray(verification.criteria_scores) && verification.criteria_scores.length === 4) {
        verification.criteria_scores = verification.criteria_scores.map(n => Math.max(0, Math.min(5, Number(n) || 0)));
      }
    }
  } catch (e) { console.error('stage 3 verify error', e); }
  if (!verification) {
    const mm = Array.isArray(assessment.mismatches) ? assessment.mismatches : [];
    const sc = Number(reqData.score || 0), cost = Number(reqData.cost || 0), left = Number(reqData.budget_left || 0);
    let rec = 'info';
    if (mm.length) rec = 'info';
    else if (left < cost) rec = sc < 70 ? 'decline' : 'info';
    else if (sc >= 75) rec = 'approve';
    verification = {
      score: Math.max(0, Math.min(100, Math.round(sc))),
      criteria_scores: Array.isArray(reqData.criteria_scores) ? reqData.criteria_scores : null,
      recommendation: rec,
      confidence: mm.length ? 'high' : 'medium',
      reason: assessment.summary || `Score ${sc}, cost $${cost}, budget left $${left}.`,
      ask_message: mm.length ? `Please clarify the following details from your proposal PDF: ${mm.join('; ')}.` : '',
    };
  }
  verification.rubric_version = RUBRIC_VERSION;
  verification.status = 'done';
  verification.stages = pdfBase64 ? ['extract', 'assess', 'verify'] : ['assess', 'verify'];

  res.writeHead(200, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify({ fields, assessment, verification, rubric_version: RUBRIC_VERSION, status: 'done', model: usedModel, usage: usage1 }));
}

const server = http.createServer(async (req, res) => {
  const urlPath = (req.url || '/').split('?')[0];
  if (req.method === 'POST' && urlPath === '/api/scan-pdf') {
    try {
      await handleScanPdf(req, res);
    } catch (e) {
      console.error(e);
      res.writeHead(500, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Server error while scanning PDF.' }));
    }
    return;
  }
  const rel = urlPath === '/' ? 'index.html' : urlPath.replace(/^\/+/, '');
  const full = path.resolve(ROOT, rel);
  if (!full.startsWith(ROOT + path.sep) && full !== path.join(ROOT, 'index.html')) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }
  if (!fs.existsSync(full) || fs.statSync(full).isDirectory()) {
    res.writeHead(404);
    res.end('Not found');
    return;
  }
  const ext = path.extname(full).toLowerCase();
  res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream', 'Cache-Control': 'no-store' });
  fs.createReadStream(full).pipe(res);
});

server.listen(PORT, '127.0.0.1', () => {
  const hasKey = !!getGeminiKey();
  console.log(`Event Partner dev server listening on http://localhost:${PORT} (model=${MODEL}, gemini_key=${hasKey ? 'ready' : 'missing'})`);
});
