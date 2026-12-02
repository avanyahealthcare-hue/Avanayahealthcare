// Shared helpers for the CMS server functions. Files under api/_cms are not exposed as routes.
const SB_URL = () => (process.env.SUPABASE_URL || "").replace(/\/+$/, "");
const SECRET = () => process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY || "";
const PUBLISHABLE = () => process.env.SUPABASE_PUBLISHABLE_KEY || process.env.SUPABASE_ANON_KEY || SECRET();
const authHeaders = key => (key.startsWith("eyJ") ? { apikey: key, Authorization: `Bearer ${key}` } : { apikey: key });
const configured = () => !!(SB_URL() && SECRET());

async function sbFetch(path, opts = {}, timeoutMs = 4000) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    return await fetch(`${SB_URL()}${path}`, {
      ...opts,
      signal: ctl.signal,
      headers: { ...authHeaders(SECRET()), "Content-Type": "application/json", ...(opts.headers || {}) },
    });
  } finally { clearTimeout(t); }
}

async function rest(path, opts) {
  const r = await sbFetch(`/rest/v1/${path}`, opts);
  if (!r.ok) throw new Error(`Supabase ${r.status}: ${(await r.text()).slice(0, 200)}`);
  const txt = await r.text();
  return txt ? JSON.parse(txt) : null;
}

// Verify a signed-in admin user's access token and return { id, email, role } or null.
async function verifyUser(token) {
  if (!token || !configured()) return null;
  const r = await fetch(`${SB_URL()}/auth/v1/user`, { headers: { apikey: PUBLISHABLE(), Authorization: `Bearer ${token}` } });
  if (!r.ok) return null;
  const u = await r.json();
  if (!u || !u.id) return null;
  const staff = await rest(`staff?select=role,active&user_id=eq.${encodeURIComponent(u.id)}`);
  let role = staff && staff[0] && staff[0].active ? staff[0].role : null;
  if (!role && u.email) {
    const legacy = await rest(`admin_users?select=email&email=ilike.${encodeURIComponent(u.email)}`);
    if (legacy && legacy.length) role = "admin";
  }
  return role ? { id: u.id, email: u.email, role } : null;
}

const bearer = req => String(req.headers.authorization || "").replace(/^Bearer\s+/i, "") || null;
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const LS = new RegExp(String.fromCharCode(0x2028), "g"), PS = new RegExp(String.fromCharCode(0x2029), "g");
const safeJson = v => JSON.stringify(v).replace(/</g, "\\u003c").replace(LS, "\\u2028").replace(PS, "\\u2029");

module.exports = { SB_URL, SECRET, PUBLISHABLE, authHeaders, configured, sbFetch, rest, verifyUser, bearer, esc, safeJson };
