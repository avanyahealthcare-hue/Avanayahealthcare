// POST /api/submit
// Validates website form submissions, stores them in Supabase and emails the clinic.
// Env vars (Vercel > Project > Settings > Environment Variables):
//   SUPABASE_URL, SUPABASE_SECRET_KEY (sb_secret_…)   (required; legacy SUPABASE_SERVICE_ROLE_KEY also accepted)
//   RESEND_API_KEY, NOTIFY_TO, NOTIFY_FROM     (optional, for email alerts)

const TABLES = { appointment: "appointments", enquiry: "enquiries", callback: "callbacks" };
const CONCERNS = ["Diabetes", "Thyroid", "PCOD", "Weight or obesity", "Bone health", "Child growth or puberty", "Other hormonal problem"];
const VISITS = ["First visit", "Follow-up"];
const MODES = ["Online consultation", "In-clinic visit"];
const TIMES = ["Morning", "Afternoon", "Evening", "Any time"];
const LABELS = { appointment: "Appointment request", enquiry: "Website enquiry", callback: "Callback request (health check)" };
const MAX_PER_IP = 5;           // submissions per table per IP...
const WINDOW_MIN = 10;          // ...within this many minutes
const MIN_FILL_MS = 2500;       // bots submit instantly

const clean = (v, max = 500) => (typeof v === "string" ? v.replace(/[\u0000-\u0008\u000B-\u001F\u007F]/g, " ").trim().slice(0, max) : "");
const normPhone = v => String(v || "").replace(/\D/g, "").replace(/^(91|0)(?=\d{10}$)/, "");
const escHtml = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

function makeRef() {
  const d = new Date(Date.now() + 5.5 * 3600e3); // IST
  const ymd = d.toISOString().slice(2, 10).replace(/-/g, "");
  return `AV-${ymd}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
}

const SECRET = () => process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
// New sb_secret_ keys are not JWTs: send them on the apikey header only.
// Legacy service_role keys (JWTs starting with "eyJ") also need the Authorization header.
function authHeaders(key) { return key.startsWith("eyJ") ? { apikey: key, Authorization: `Bearer ${key}` } : { apikey: key }; }

function supabase(path, opts = {}) {
  const url = process.env.SUPABASE_URL.replace(/\/+$/, "");
  return fetch(`${url}/rest/v1/${path}`, {
    ...opts,
    headers: { ...authHeaders(SECRET()), "Content-Type": "application/json", ...(opts.headers || {}) },
  });
}

function bad(res, status, error) { return res.status(status).json({ ok: false, error }); }

function buildRow(type, b) {
  const phone = normPhone(b.phone);
  if (!/^[6-9]\d{9}$/.test(phone)) return { error: "Please enter a valid 10-digit Indian mobile number." };
  if (type === "appointment") {
    const patient_name = clean(b.patient_name, 100);
    if (patient_name.length < 2) return { error: "Please enter the patient’s name." };
    const concern = CONCERNS.includes(b.concern) ? b.concern : null;
    if (!concern) return { error: "Please choose a concern." };
    const age = b.age === null || b.age === "" || b.age === undefined ? null : Number(b.age);
    if (age !== null && !(Number.isInteger(age) && age >= 0 && age <= 110)) return { error: "Please enter a valid age." };
    const preferred_date = /^\d{4}-\d{2}-\d{2}$/.test(b.preferred_date || "") ? b.preferred_date : null;
    if (!preferred_date) return { error: "Please choose a preferred date." };
    return { row: {
      patient_name, phone, age, concern,
      visit_type: VISITS.includes(b.visit_type) ? b.visit_type : "First visit",
      consult_mode: MODES.includes(b.consult_mode) ? b.consult_mode : "Online consultation",
      preferred_date,
      preferred_time: TIMES.includes(b.preferred_time) ? b.preferred_time : "Any time",
      notes: clean(b.notes, 1500) || null,
    } };
  }
  if (type === "enquiry") {
    const name = clean(b.name, 100);
    if (name.length < 2) return { error: "Please enter your name." };
    return { row: { name, phone, message: clean(b.message, 2000) || null } };
  }
  if (type === "callback") {
    const name = clean(b.name, 100);
    if (name.length < 2) return { error: "Please enter your name." };
    let quiz_answers = null;
    if (b.quiz_answers && typeof b.quiz_answers === "object") {
      const s = JSON.stringify(b.quiz_answers);
      if (s.length <= 4000) quiz_answers = JSON.parse(s);
    }
    return { row: { name, phone, concern: clean(b.concern, 100) || null, quiz_summary: clean(b.quiz_summary, 1500) || null, quiz_answers } };
  }
  return { error: "Unknown form." };
}

async function notify(type, row) {
  const key = process.env.RESEND_API_KEY;
  if (!key) return;
  const to = (process.env.NOTIFY_TO || "avanyahealthcare@gmail.com").split(",").map(s => s.trim()).filter(Boolean);
  const from = process.env.NOTIFY_FROM || "Avanya Website <onboarding@resend.dev>";
  const skip = ["ip", "user_agent", "consent", "source", "quiz_answers"];
  const rows = Object.entries(row).filter(([k, v]) => !skip.includes(k) && v !== null && v !== "")
    .map(([k, v]) => `<tr><td style="padding:6px 12px;color:#5B4A66;white-space:nowrap">${escHtml(k.replace(/_/g, " "))}</td><td style="padding:6px 12px;color:#1E0B2A"><b>${escHtml(v)}</b></td></tr>`).join("");
  const who = row.patient_name || row.name;
  const wa = `https://wa.me/91${row.phone}`;
  const html = `<div style="font-family:Arial,sans-serif;max-width:560px">
    <h2 style="color:#5C1777;margin:0 0 8px">${escHtml(LABELS[type])}</h2>
    <p style="color:#5B4A66;margin:0 0 16px">Received from the website. Reference <b>${escHtml(row.ref)}</b>.</p>
    <table style="border-collapse:collapse;background:#FAF7FB;border-radius:8px">${rows}</table>
    <p style="margin:20px 0 0"><a href="tel:+91${row.phone}" style="background:#5C1777;color:#fff;padding:10px 16px;border-radius:20px;text-decoration:none">Call ${escHtml(who)}</a>
    &nbsp; <a href="${wa}" style="background:#25D366;color:#fff;padding:10px 16px;border-radius:20px;text-decoration:none">WhatsApp</a></p></div>`;
  const r = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from, to, subject: `${LABELS[type]}: ${who}${row.concern ? ` (${row.concern})` : ""}`, html }),
  });
  if (!r.ok) console.error("Resend error", r.status, await r.text());
}

module.exports = async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST") { res.setHeader("Allow", "POST"); return bad(res, 405, "Method not allowed"); }
  if (!process.env.SUPABASE_URL || !SECRET()) {
    console.error("Missing SUPABASE_URL or SUPABASE_SECRET_KEY");
    return bad(res, 500, "We couldn’t send your request right now.");
  }
  let b = req.body;
  if (typeof b === "string") { try { b = JSON.parse(b); } catch { b = {}; } }
  b = b || {};
  const table = TABLES[b.type];
  if (!table) return bad(res, 400, "Unknown form.");

  // Spam protection: hidden honeypot field and minimum fill time
  if (clean(b.website)) return res.status(200).json({ ok: true, ref: makeRef() });
  if (!(Number(b.elapsed) >= MIN_FILL_MS)) return bad(res, 400, "Please take a moment and try again.");
  if (b.consent !== true) return bad(res, 400, "Please tick the consent box.");

  const built = buildRow(b.type, b);
  if (built.error) return bad(res, 400, built.error);

  const ip = String(req.headers["x-forwarded-for"] || "").split(",")[0].trim() || null;
  try {
    if (ip) {
      const since = new Date(Date.now() - WINDOW_MIN * 60e3).toISOString();
      const r = await supabase(`${table}?select=id&ip=eq.${encodeURIComponent(ip)}&created_at=gte.${encodeURIComponent(since)}`, { method: "HEAD", headers: { Prefer: "count=exact" } });
      const count = Number(String(r.headers.get("content-range") || "").split("/")[1] || 0);
      if (count >= MAX_PER_IP) return bad(res, 429, "Too many requests. Please try again later or call us.");
    }
    const ref = makeRef();
    const row = { ref, ...built.row, consent: true, source: "website", ip, user_agent: clean(req.headers["user-agent"], 300) || null };
    const ins = await supabase(table, { method: "POST", headers: { Prefer: "return=minimal" }, body: JSON.stringify(row) });
    if (!ins.ok) { const t = await ins.text(); console.error("Supabase insert failed", ins.status, t); return res.status(500).json({ ok: false, error: "We couldn’t send your request right now.", code: `DB_${ins.status}` }); }
    try { await notify(b.type, row); } catch (e) { console.error("Notify failed", e); }
    return res.status(200).json({ ok: true, ref });
  } catch (e) {
    console.error("Submit error", e);
    return bad(res, 500, "We couldn’t send your request right now.");
  }
};
