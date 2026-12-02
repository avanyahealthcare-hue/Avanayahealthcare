// Small allow-list HTML sanitizer for blog/page bodies. No dependencies.
// Keeps only the tags and attributes below; everything else is removed (text inside unknown tags is kept,
// text inside dangerous tags such as <script> is dropped). Attribute values are re-escaped.
const TAGS = new Set(["h2", "h3", "h4", "p", "br", "strong", "b", "em", "i", "u", "a", "ul", "ol", "li", "blockquote", "img", "figure", "figcaption", "hr", "span"]);
const VOID = new Set(["br", "img", "hr"]);
const ATTRS = { a: ["href", "target"], img: ["src", "alt", "width", "height"] };
const DROP_WITH_CONTENT = /<(script|style|iframe|object|embed|noscript|template|svg|math|textarea|select|form|head|title|xmp|noembed|noframes|plaintext)\b[\s\S]*?(<\/\1\s*>|$)/gi;
const ENTITY = /^&(#\d{1,7}|#x[0-9a-f]{1,6}|[a-z][a-z0-9]{1,31});/i;

const escText = s => s.replace(/&/g, (m, i) => (ENTITY.test(s.slice(i)) ? "&" : "&amp;")).replace(/</g, "&lt;").replace(/>/g, "&gt;");
const escAttr = s => String(s).replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
function decode(v) {
  return String(v)
    .replace(/&#x([0-9a-f]+);?/gi, (_, h) => String.fromCodePoint(parseInt(h, 16) || 0))
    .replace(/&#(\d+);?/g, (_, d) => String.fromCodePoint(+d || 0))
    .replace(/&(colon|tab|newline);/gi, m => ({ "&colon;": ":", "&tab;": "\t", "&newline;": "\n" }[m.toLowerCase()]))
    .replace(/&amp;/gi, "&").replace(/&quot;/gi, '"').replace(/&#39;|&apos;/gi, "'").replace(/&lt;/gi, "<").replace(/&gt;/gi, ">");
}
function safeUrl(v, kind) {
  const u = decode(v).replace(/[\u0000- \u007f-\u009f]+/g, "");
  if (kind === "src") return /^(https:\/\/|\/(?!\/))/i.test(u) ? u : null;
  return /^(https?:\/\/|mailto:|tel:|\/(?!\/)|#)/i.test(u) ? u : null;
}

function cleanRich(input) {
  let html = String(input || "").replace(/<!--[\s\S]*?(-->|$)/g, "").replace(DROP_WITH_CONTENT, "");
  const re = /<(\/?)([a-zA-Z][a-zA-Z0-9]*)((?:[^>"']|"[^"]*"|'[^']*')*)>/g;
  let out = "", last = 0, m;
  const open = [];
  while ((m = re.exec(html))) {
    out += escText(html.slice(last, m.index));
    last = re.lastIndex;
    const closing = m[1] === "/", tag = m[2].toLowerCase();
    if (!TAGS.has(tag)) continue;
    if (closing) {
      if (VOID.has(tag)) continue;
      const i = open.lastIndexOf(tag);
      if (i === -1) continue;
      while (open.length > i) out += `</${open.pop()}>`;
      continue;
    }
    let attrs = "";
    const allowed = ATTRS[tag] || [];
    const ar = /([a-zA-Z_:][-a-zA-Z0-9_:.]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
    let a, target = false;
    while ((a = ar.exec(m[3]))) {
      const name = a[1].toLowerCase();
      if (!allowed.includes(name)) continue;
      let val = a[2] ?? a[3] ?? a[4] ?? "";
      if (name === "href" || name === "src") { val = safeUrl(val, name); if (val === null) continue; }
      else if (name === "target") { if (decode(val).trim() !== "_blank") continue; val = "_blank"; target = true; }
      else if (name === "width" || name === "height") { if (!/^\d{1,4}$/.test(val.trim())) continue; val = val.trim(); }
      else val = decode(val);
      attrs += ` ${name}="${escAttr(val)}"`;
    }
    if (tag === "img" && !/ src="/.test(attrs)) continue;
    if (tag === "img") attrs += ' loading="lazy"';
    if (tag === "a" && target) attrs += ' rel="noopener"';
    out += `<${tag}${attrs}>`;
    if (!VOID.has(tag)) open.push(tag);
  }
  out += escText(html.slice(last));
  while (open.length) out += `</${open.pop()}>`;
  return out;
}

module.exports = { cleanRich };
