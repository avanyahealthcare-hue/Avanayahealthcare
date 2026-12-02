// GET /api/keepalive — run daily by Vercel Cron so the Supabase free plan never pauses for inactivity.
module.exports = async (req, res) => {
  if (process.env.CRON_SECRET && req.headers.authorization !== `Bearer ${process.env.CRON_SECRET}`) return res.status(401).json({ ok: false });
  const key = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!process.env.SUPABASE_URL || !key) return res.status(500).json({ ok: false, error: "not configured" });
  const headers = key.startsWith("eyJ") ? { apikey: key, Authorization: `Bearer ${key}` } : { apikey: key };
  const r = await fetch(`${process.env.SUPABASE_URL.replace(/\/+$/, "")}/rest/v1/appointments?select=id&limit=1`, { headers });
  res.setHeader("Cache-Control", "no-store");
  res.status(r.ok ? 200 : 502).json({ ok: r.ok });
};
