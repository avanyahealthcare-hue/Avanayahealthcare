// POST /api/password-reset { email } — emails a reset link through Resend to team members only.
// Always answers the same way, so it can't be used to find out which emails have accounts.
const { configured, rest } = require("./_cms/lib");
const { sendReset } = require("./_cms/mail");

const hits = new Map(); // simple per-instance rate limit: key -> [timestamps]
function limited(key, max, ms) {
  const now = Date.now(), list = (hits.get(key) || []).filter(t => now - t < ms);
  list.push(now); hits.set(key, list);
  return list.length > max;
}

module.exports = async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST") { res.setHeader("Allow", "POST"); return res.status(405).json({ ok: false }); }
  let b = req.body;
  if (typeof b === "string") { try { b = JSON.parse(b); } catch (e) { b = {}; } }
  const email = String((b && b.email) || "").trim().toLowerCase();
  const done = () => res.json({ ok: true, message: "If this email belongs to a team member, a reset link is on its way." });
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) || email.length > 200) return res.status(400).json({ ok: false, error: "Enter a valid email." });
  const ip = String(req.headers["x-forwarded-for"] || "").split(",")[0].trim() || "unknown";
  if (limited("ip:" + ip, 5, 15 * 60e3) || limited("em:" + email, 3, 60 * 60e3)) return done();
  if (!configured()) { console.error("password-reset: Supabase not configured"); return done(); }
  try {
    const staff = await rest(`staff?select=active&email=ilike.${encodeURIComponent(email)}`);
    const legacy = staff && staff.length ? [] : await rest(`admin_users?select=email&email=ilike.${encodeURIComponent(email)}`);
    const allowed = (staff && staff.some(s => s.active)) || (legacy && legacy.length);
    if (allowed) await sendReset(req, email);
  } catch (e) { console.error("password-reset failed", e.message); }
  return done();
};
