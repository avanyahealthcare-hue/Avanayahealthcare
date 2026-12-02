// GET /sitemap.xml — built from the page list plus published CMS pages and blog posts.
const { configured, rest } = require("./_cms/lib");
const SCHEMA = require("./_cms/schema.json");
const SITE = "https://avanyahealthcare.com";
const PRIORITY = { "/": "1.0", "/book-appointment": "0.9", "/about": "0.8", "/conditions": "0.8", "/services": "0.8", "/videos": "0.8", "/blog": "0.8", "/health-check": "0.7", "/contact": "0.7", "/gallery": "0.5", "/privacy-policy": "0.3" };

module.exports = async (req, res) => {
  let seo = [], pages = [];
  if (configured()) {
    try {
      [seo, pages] = await Promise.all([
        rest("cms_seo?select=route,published"),
        rest("cms_pages?select=type,slug,published,published_at&status=eq.published"),
      ]);
    } catch (e) { console.error("sitemap", e.message); }
  }
  const noindex = new Set(seo.filter(r => r.published && r.published.noindex).map(r => r.route));
  const today = new Date().toISOString().slice(0, 10);
  const urls = SCHEMA.pages.map(p => ({ loc: p.route, lastmod: today }));
  const posts = pages.filter(p => p.type === "post" && p.published);
  if (posts.length) urls.push({ loc: "/blog", lastmod: (posts.map(p => p.published_at).sort().pop() || today).slice(0, 10) });
  for (const p of pages) if (p.published) urls.push({ loc: p.type === "post" ? `/blog/${p.slug}` : `/${p.slug}`, lastmod: String(p.published_at || today).slice(0, 10) });
  const xml = '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
    urls.filter(u => !noindex.has(u.loc)).map(u => `  <url><loc>${SITE}${u.loc === "/" ? "/" : u.loc}</loc><lastmod>${u.lastmod}</lastmod><priority>${PRIORITY[u.loc] || "0.6"}</priority></url>`).join("\n") +
    "\n</urlset>\n";
  res.setHeader("Content-Type", "application/xml; charset=utf-8");
  res.setHeader("Cache-Control", "public, s-maxage=3600, stale-while-revalidate=86400");
  res.status(200).send(xml);
};
