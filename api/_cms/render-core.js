// Pure rendering: template + CMS data -> HTML. No network access here (easy to test).
const { cleanRich } = require("./sanitize");
const { esc, safeJson } = require("./lib");
const SCHEMA = require("./schema.json");

const SITE = "https://avanyahealthcare.com";
const ROUTE_TO_PAGE = Object.fromEntries(SCHEMA.pages.map(p => [p.route, p.id]));
const FIELD_INDEX = Object.fromEntries(SCHEMA.fields.map(f => [`${f.page}|${f.key}`, f]));
const RESERVED = new Set(["blog", "admin", "api", "img", "videos", "media", "templates", "about", "conditions", "services", "health-check", "gallery", "contact", "book-appointment", "privacy-policy", "sitemap.xml", "robots.txt"]);

const para = v => esc(v).replace(/\r?\n/g, "<br>");
const fmtPhone = p => `${p.slice(0, 5)} ${p.slice(5)}`;
const normPath = p => { p = String(p || "/").split("?")[0].split("#")[0]; p = p.replace(/\/+$/, "") || "/"; return p.replace(/\/{2,}/g, "/"); };

// pick the value to show: published, or draft-over-published in preview
const pick = (row, preview) => (preview ? (row.draft !== null && row.draft !== undefined ? row.draft : row.published) : row.published);

function indexData(data, preview) {
  const fields = {}, collections = {}, images = {}, settings = { ...SCHEMA.settings }, seo = {};
  for (const r of data.fields || []) {
    const v = pick(r, preview);
    if (v === null || v === undefined) continue;
    if (r.page === "collections") collections[r.key] = v;
    else if (r.page === "images") images[r.key] = v;
    else fields[`${r.page}|${r.key}`] = v;
  }
  for (const r of data.settings || []) { const v = pick(r, preview); if (v !== null && v !== undefined) settings[r.key] = v; }
  for (const r of data.seo || []) { const v = pick(r, preview); if (v) seo[r.route] = v; }
  const pages = (data.pages || []).map(p => {
    const v = preview ? (p.draft || p.published) : (p.status === "published" ? p.published : null);
    return v ? { id: p.id, type: p.type, slug: p.slug, date: p.published_at || p.created_at, ...v } : null;
  }).filter(Boolean);
  return { fields, collections, images, settings, seo, pages };
}

function renderList(kind, value) {
  if (!Array.isArray(value)) return null;
  if (kind === "tags") return value.filter(Boolean).map(t => `<span>${esc(t)}</span>`).join("");
  if (kind === "timeline") return value.filter(x => x && (x.title || x.place)).map(x =>
    `<li><span class="yr">${esc(x.year)}</span><div><h4>${esc(x.title)}</h4><p class="t-small">${esc(x.place)}</p></div></li>`).join("");
  return null;
}

function replaceMarkers(html, D) {
  return html.replace(/<!--cms:([^|>]+)\|([^>]+?)-->([\s\S]*?)<!--\/cms-->/g, (m, page, key, inner) => {
    const f = FIELD_INDEX[`${page}|${key}`];
    const v = D.fields[`${page}|${key}`];
    if (!f || v === undefined || v === null || v === "") return inner;
    if (f.kind === "tags" || f.kind === "timeline") return renderList(f.kind, v) ?? inner;
    return f.kind === "textarea" ? para(v) : esc(v);
  });
}

function applySettings(html, S) {
  const D = SCHEMA.settings;
  const phone = /^[6-9]\d{9}$/.test(String(S.phone || "")) ? String(S.phone) : D.phone;
  let out = html;
  if (phone !== D.phone) out = out.split(fmtPhone(D.phone)).join(fmtPhone(phone)).split(D.phone).join(phone);
  const swap = (from, to) => { if (to && to !== from) out = out.split(from).join(to); };
  swap(D.email, esc(S.email));
  // the long address contains the short one: protect it first
  if (S.address && S.address !== D.address) {
    const street = JSON.stringify(String(S.address).replace(/,\s*Mohali\s*$/i, "")).slice(1, -1).replace(/</g, "\\u003c");
    out = out.split(`"streetAddress":"${D.address.replace(/,\s*Mohali\s*$/i, "")}"`).join(`"streetAddress":"${street}"`);
  }
  const TOKEN = "@@AVANYA_ADDR@@";
  out = out.split(D.address).join(TOKEN);
  swap(D.address_short, esc(S.address_short));
  out = out.split(TOKEN).join(esc(S.address || D.address));
  if (S.address && S.address !== D.address) out = out.split(D.address.replace(/[ ,]+/g, "+")).join(encodeURIComponent(S.address).replace(/%20/g, "+"));
  swap(D.instagram, esc(S.instagram));
  swap(D.facebook, esc(S.facebook));
  swap(D.topbar_note, esc(S.topbar_note));
  return out;
}

function setMeta(html, m) {
  const rep = (re, val) => { html = html.replace(re, val); };
  rep(/<title>[\s\S]*?<\/title>/, `<title>${esc(m.title)}</title>`);
  rep(/<meta name="description" content="[^"]*">/, `<meta name="description" content="${esc(m.description)}">`);
  rep(/<meta name="robots" content="[^"]*">/, `<meta name="robots" content="${m.noindex ? "noindex,nofollow" : "index,follow,max-image-preview:large"}">`);
  rep(/<link rel="canonical" href="[^"]*">/, `<link rel="canonical" href="${esc(m.canonical)}">`);
  rep(/<meta property="og:url" content="[^"]*">/, `<meta property="og:url" content="${esc(m.canonical)}">`);
  rep(/<meta property="og:title" content="[^"]*">/, `<meta property="og:title" content="${esc(m.ogTitle)}">`);
  rep(/<meta property="og:description" content="[^"]*">/, `<meta property="og:description" content="${esc(m.ogDescription)}">`);
  rep(/<meta property="og:image" content="[^"]*">/, `<meta property="og:image" content="${esc(m.ogImage)}">`);
  rep(/<meta name="twitter:title" content="[^"]*">/, `<meta name="twitter:title" content="${esc(m.ogTitle)}">`);
  rep(/<meta name="twitter:description" content="[^"]*">/, `<meta name="twitter:description" content="${esc(m.ogDescription)}">`);
  rep(/<meta name="twitter:image" content="[^"]*">/, `<meta name="twitter:image" content="${esc(m.ogImage)}">`);
  if (m.type) rep(/<meta property="og:type" content="[^"]*">/, `<meta property="og:type" content="${m.type}">`);
  return html;
}

const absUrl = u => (!u ? "" : /^https?:\/\//.test(u) ? u : SITE + (u.startsWith("/") ? u : "/" + u));

function headExtras(S, seoRow, extraLd, preview) {
  let x = "";
  if (/^[A-Za-z0-9_-]{10,100}$/.test(S.gsc_verification || "")) x += `<meta name="google-site-verification" content="${S.gsc_verification}">\n`;
  if (/^[A-Za-z0-9_-]{10,100}$/.test(S.bing_verification || "")) x += `<meta name="msvalidate.01" content="${S.bing_verification}">\n`;
  if (!preview && /^G-[A-Z0-9]{4,20}$/.test(S.ga4_id || "")) x += `<script async src="https://www.googletagmanager.com/gtag/js?id=${S.ga4_id}"></script>\n<script>window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments)}gtag("js",new Date());gtag("config","${S.ga4_id}");</script>\n`;
  for (const ld of extraLd) x += `<script type="application/ld+json">${safeJson(ld)}</script>\n`;
  if (seoRow && seoRow.schema) { try { x += `<script type="application/ld+json">${safeJson(JSON.parse(seoRow.schema))}</script>\n`; } catch (e) { /* invalid JSON-LD is skipped */ } }
  if (S.head_code && !preview) x += String(S.head_code) + "\n";
  return x;
}

const fmtDate = d => (d ? new Date(d).toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric" }) : "");
const readMins = html => Math.max(1, Math.round(String(html).replace(/<[^>]+>/g, " ").split(/\s+/).filter(Boolean).length / 200));
const GLOW = '<div class="glow-bg" aria-hidden="true"><span></span><span></span></div>';
const CTA = '<div class="cta reveal" style="margin-top:var(--s6)"><div><h2>Talk to Dr. Akanksha</h2><p>Book an online consultation in under a minute.</p></div><div class="actions"><a class="btn btn-light" href="/book-appointment">Book appointment</a><a class="btn btn-ghost-light" href="/health-check">Take the health check</a></div></div>';

function customHtml(kind, item, posts) {
  if (kind === "blog") {
    const cards = posts.map(p => `<a class="bcard reveal" href="/blog/${esc(p.slug)}">${p.cover ? `<span class="bimg"><img src="${esc(p.cover)}" alt="" loading="lazy"></span>` : ""}<span class="bbody"><span class="t-small">${esc(fmtDate(p.date))}</span><h3>${esc(p.title)}</h3><span class="t-small">${esc(p.excerpt || "")}</span></span></a>`).join("");
    return `<section class="phero">${GLOW}<div class="wrap"><p class="crumbs"><a href="/">Home</a> / Blog</p><h1>${esc(item.title)}</h1><p class="t-lead">${esc(item.excerpt)}</p></div></section>
<section class="flush"><div class="wrap">${cards ? `<div class="blog-grid">${cards}</div>` : '<p class="blog-empty">New articles are on their way. Check back soon.</p>'}${CTA}</div></section>`;
  }
  const isPost = kind === "post";
  const crumbs = isPost ? `<a href="/">Home</a> / <a href="/blog">Blog</a> / ${esc(item.title)}` : `<a href="/">Home</a> / ${esc(item.title)}`;
  const meta = isPost ? `<div class="post-meta"><span>${esc(fmtDate(item.date))}</span>${item.author ? `<span>By ${esc(item.author)}</span>` : ""}<span>${readMins(item.body)} min read</span></div>` : "";
  const cover = item.cover ? `<div class="post-cover reveal"><img src="${esc(item.cover)}" alt="${esc(item.title)}"></div>` : "";
  return `<section class="phero">${GLOW}<div class="wrap"><p class="crumbs">${crumbs}</p><h1>${esc(item.title)}</h1>${item.excerpt ? `<p class="t-lead">${esc(item.excerpt)}</p>` : ""}${meta}</div></section>
<section class="flush"><div class="wrap">${cover}<article class="prose">${cleanRich(item.body)}</article>${item.hide_cta ? "" : CTA}</div></section>`;
}

/**
 * Resolve a path against CMS data.
 * Returns { status, location? } for redirects/404, or { page, custom } to render.
 */
function resolve(path, D, redirects) {
  const p = normPath(path);
  const r = (redirects || []).find(x => normPath(x.from_path) === p);
  if (r) return { status: r.code === 302 ? 302 : 301, location: r.to_path };
  if (ROUTE_TO_PAGE[p]) return { page: ROUTE_TO_PAGE[p] };
  const posts = D.pages.filter(x => x.type === "post").sort((a, b) => new Date(b.date) - new Date(a.date));
  if (p === "/blog") return { page: "custom", custom: { kind: "blog", route: p, item: { title: D.settings.blog_title || "Health blog", excerpt: D.settings.blog_intro || "Practical articles on diabetes, thyroid, hormones and everyday health from Dr. Akanksha Gautam." }, posts } };
  let m = p.match(/^\/blog\/([a-z0-9-]+)$/);
  if (m) { const post = posts.find(x => x.slug === m[1]); return post ? { page: "custom", custom: { kind: "post", route: p, item: post, posts } } : { status: 404 }; }
  m = p.match(/^\/([a-z0-9-]+)$/);
  if (m && !RESERVED.has(m[1])) { const pg = D.pages.find(x => x.type === "page" && x.slug === m[1]); if (pg) return { page: "custom", custom: { kind: "page", route: p, item: pg, posts } }; }
  return { status: 404 };
}

function render(tpl, data, { path = "/", preview = false } = {}) {
  const D = indexData(data, preview);
  const res = resolve(path, D, data.redirects);
  if (res.status) return res;
  const pageId = res.page, route = res.custom ? res.custom.route : SCHEMA.pages.find(x => x.id === pageId).route;
  let html = tpl;

  // text, lists, settings
  html = replaceMarkers(html, D);
  html = applySettings(html, D.settings);

  // active page + custom page content
  if (res.custom) {
    const c = res.custom;
    html = html.replace("<!--cms:__custom__-->", customHtml(c.kind, c.item, c.posts));
    html = html.replace('<div class="page" data-page="custom" data-path="" data-title="" data-desc="">',
      `<div class="page active" data-page="custom" data-path="${esc(c.route)}" data-title="${esc(c.item.seo_title || c.item.title)}" data-desc="${esc(c.item.excerpt || "")}">`);
  } else {
    html = html.replace("<!--cms:__custom__-->", "");
    html = html.replace(`<div class="page" data-page="${pageId}"`, `<div class="page active" data-page="${pageId}"`);
  }

  // blog link in navigation when there are posts
  if (D.pages.some(x => x.type === "post")) {
    html = html.replace('<li><a href="/videos">Videos</a></li>', '<li><a href="/videos">Videos</a></li>\n      <li><a href="/blog">Blog</a></li>');
    html = html.replace('<a href="/videos">Videos</a><a href="/gallery">Gallery</a>', '<a href="/videos">Videos</a><a href="/blog">Blog</a><a href="/gallery">Gallery</a>');
  }

  // SEO
  const tm = html.match(new RegExp(`data-page="${res.custom ? "custom" : pageId}"[^>]*?data-title="([^"]*)"(?: data-desc="([^"]*)")?`));
  const decode = s => String(s || "").replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">");
  const seo = D.seo[route] || {};
  const item = res.custom ? res.custom.item : null;
  const baseTitle = item ? `${item.title} | ${D.settings.site_title_suffix || "Avanya Healthcare"}` : decode(tm && tm[1]);
  const baseDesc = item ? (item.excerpt || "") : decode(tm && tm[2]);
  const title = seo.title || baseTitle, description = seo.description || baseDesc;
  const ogImage = absUrl(seo.og_image || (item && item.cover) || D.settings.default_og_image || "/img/og-image.jpg");
  html = setMeta(html, {
    title, description, noindex: !!seo.noindex || preview,
    canonical: seo.canonical || SITE + (route === "/" ? "/" : route),
    ogTitle: seo.og_title || title, ogDescription: seo.og_description || description, ogImage,
    type: res.custom && res.custom.kind === "post" ? "article" : null,
  });
  const ld = [];
  if (res.custom && res.custom.kind === "post") ld.push({ "@context": "https://schema.org", "@type": "BlogPosting", headline: item.title, description: item.excerpt || "", datePublished: item.date, image: ogImage, author: { "@type": "Person", name: item.author || "Dr. Akanksha Gautam" }, publisher: { "@id": SITE + "/#clinic" }, mainEntityOfPage: SITE + route });
  if (route !== "/") ld.push({ "@context": "https://schema.org", "@type": "BreadcrumbList", itemListElement: [{ "@type": "ListItem", position: 1, name: "Home", item: SITE + "/" }, { "@type": "ListItem", position: 2, name: item ? item.title : decode(tm && tm[1]).split(" | ")[0], item: SITE + route }] });
  html = html.replace("</head>", headExtras(D.settings, seo, ld, preview) + "</head>");

  // data for the page script (lists, images, flags)
  const cmsData = { c: D.collections, images: D.images, inClinic: !!D.settings.in_clinic };
  html = html.replace("<script>\nconst __CMS=", `<script>window.__CMS=${safeJson(cmsData)};</script>\n<script>\nconst __CMS=`);

  if (preview) {
    html = html.replace("</body>", `<div class="cms-preview-bar">Preview: draft changes, not live yet</div>
<script>(function(){var t=new URLSearchParams(location.search).get("preview");if(!t)return;document.addEventListener("click",function(e){var a=e.target.closest("a[href^='/']");if(!a||a.dataset.pv)return;a.dataset.pv=1;var u=new URL(a.getAttribute("href"),location.origin);u.searchParams.set("preview",t);a.setAttribute("href",u.pathname+u.search);},true);})();</script>
</body>`);
  }
  return { status: 200, html, route, page: pageId };
}

module.exports = { render, resolve, indexData, cleanRich, normPath, RESERVED, SITE };
