// GET /api/health — setup diagnostics. Shows WHICH settings exist and whether each table is reachable.
// Never returns key values.
module.exports = async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  const url = (process.env.SUPABASE_URL || "").replace(/\/+$/, "");
  const key = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY || "";
  const keyType = !key ? "missing" : key.startsWith("sb_secret_") ? "secret (sb_secret_…) OK" : key.startsWith("eyJ") ? "legacy service_role JWT" : key.startsWith("sb_publishable_") ? "WRONG: this is the publishable key, use the secret key" : "unrecognised format";
  const out = {
    env: {
      SUPABASE_URL: url ? url : "missing",
      SUPABASE_SECRET_KEY: keyType,
      SUPABASE_PUBLISHABLE_KEY: (process.env.SUPABASE_PUBLISHABLE_KEY || process.env.SUPABASE_ANON_KEY) ? "set" : "missing",
      RESEND_API_KEY: process.env.RESEND_API_KEY ? "set" : "not set (email alerts off)",
      NOTIFY_TO: process.env.NOTIFY_TO || "default (avanyahealthcare@gmail.com)",
      CRON_SECRET: process.env.CRON_SECRET ? "set" : "not set",
    },
    tables: {},
  };
  if (url && key) {
    const headers = key.startsWith("eyJ") ? { apikey: key, Authorization: `Bearer ${key}` } : { apikey: key };
    for (const t of ["appointments", "enquiries", "callbacks", "admin_users", "staff", "cms_fields", "cms_seo", "cms_pages", "cms_settings", "cms_redirects", "cms_revisions"]) {
      try {
        const r = await fetch(`${url}/rest/v1/${t}?select=*&limit=1`, { headers });
        let detail = "";
        if (!r.ok) { const txt = await r.text(); try { const j = JSON.parse(txt); detail = j.message || j.msg || j.error || txt; } catch { detail = txt || r.statusText; } }
        out.tables[t] = r.ok ? "OK" : `HTTP ${r.status}: ${String(detail).slice(0, 160)}`;
      } catch (e) { out.tables[t] = `network error: ${e.message}`; }
    }
  }
  // Render self-test: builds the home page with the live CMS content, without caching.
  try {
    const R = require("./render.js");
    const { render } = require("./_cms/render-core");
    const tpl = R.readTemplate("site.html");
    let data, source = "live CMS content";
    try { data = await R.loadData(); } catch (e) { data = { fields: [], seo: [], settings: [], pages: [], redirects: [] }; source = "built-in content (CMS load failed: " + String(e.message).slice(0, 140) + ")"; }
    const o = render(tpl, data, { path: "/" });
    out.render = o.status === 200 && o.html.length > 10000 ? `OK (${source})` : `unexpected status ${o.status}`;
  } catch (e) { out.render = "FAILED: " + String(e && e.message || e).slice(0, 300); }
  const allOk = out.env.SUPABASE_URL !== "missing" && (keyType.endsWith("OK") || keyType.startsWith("legacy"));
  out.ready = allOk && Object.values(out.tables).every(v => v === "OK") && String(out.render).startsWith("OK");
  res.status(200).json(out);
};
