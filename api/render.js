// Renders every public page: template + published CMS content (or drafts in preview).
const fs = require("fs");
const path = require("path");
const { configured, rest, verifyUser } = require("./_cms/lib");
const { render, normPath } = require("./_cms/render-core");

// Templates are read on first use (not at load time) so a missing file shows a clear error instead of a crash.
let TPL = null, NOT_FOUND = null;
function readTemplate(name) {
  const tries = [path.join(__dirname, "..", "templates", name), path.join(process.cwd(), "templates", name)];
  for (const f of tries) { try { return fs.readFileSync(f, "utf8"); } catch (e) { /* try next */ } }
  throw new Error(`Template ${name} not found (looked in ${tries.join(", ")})`);
}

async function loadData() {
  if (!configured()) return { fields: [], seo: [], settings: [], pages: [], redirects: [] };
  const [fields, seo, settings, pages, redirects] = await Promise.all([
    rest("cms_fields?select=page,key,published,draft"),
    rest("cms_seo?select=route,published,draft"),
    rest("cms_settings?select=key,published,draft"),
    rest("cms_pages?select=id,type,slug,status,published,draft,published_at,created_at&status=neq.archived"),
    rest("cms_redirects?select=from_path,to_path,code&active=eq.true"),
  ]);
  return { fields, seo, settings, pages, redirects };
}

module.exports = async (req, res) => {
  try { return await handle(req, res); }
  catch (e) {
    console.error("render failed", e && e.stack || e);
    if (res.headersSent) return res.end();
    res.statusCode = 500;
    res.setHeader("Content-Type", "text/html; charset=utf-8");
    res.setHeader("Cache-Control", "no-store");
    res.end(`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Avanya Healthcare</title><body style="font-family:system-ui;padding:40px;color:#1E0B2A"><h1>We’ll be right back</h1><p>Please call or WhatsApp <a href="tel:+916283853567">62838 53567</a> to book an appointment.</p>`);
  }
};

async function handle(req, res) {
  if (!TPL) { TPL = readTemplate("site.html"); NOT_FOUND = readTemplate("404.html"); }
  const url = new URL(req.url, "http://x");
  const q = req.query || {};
  const p = normPath(q.path || url.searchParams.get("path") || url.pathname);
  const token = q.preview || url.searchParams.get("preview");
  let preview = false;

  if (token) {
    const user = await verifyUser(token).catch(() => null);
    if (!user || !["admin", "editor", "seo"].includes(user.role)) {
      res.setHeader("Cache-Control", "no-store");
      res.statusCode = 401;
      return res.end("Preview link expired. Open the preview again from the admin dashboard.");
    }
    preview = true;
  }

  let data;
  try { data = await loadData(); }
  catch (e) { console.error("CMS load failed, serving built-in content", e.message); data = { fields: [], seo: [], settings: [], pages: [], redirects: [] }; }

  let out;
  try { out = render(TPL, data, { path: p, preview }); }
  catch (e) { console.error("render with CMS data failed, serving built-in content", e && e.stack || e); out = render(TPL, { fields: [], seo: [], settings: [], pages: [], redirects: [] }, { path: p, preview }); }
  if (out.status === 301 || out.status === 302) {
    res.statusCode = out.status;
    res.setHeader("Location", out.location);
    res.setHeader("Cache-Control", "public, s-maxage=300");
    return res.end();
  }
  res.setHeader("Content-Type", "text/html; charset=utf-8");
  if (preview) { res.setHeader("Cache-Control", "no-store"); res.setHeader("X-Robots-Tag", "noindex"); res.setHeader("Referrer-Policy", "no-referrer"); }
  else res.setHeader("Cache-Control", "public, s-maxage=60, stale-while-revalidate=600");
  if (out.status === 404) { res.statusCode = 404; return res.end(NOT_FOUND); }
  res.statusCode = 200;
  res.end(out.html);
}

module.exports.loadData = loadData;
module.exports.readTemplate = readTemplate;
