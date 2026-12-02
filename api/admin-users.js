// POST /api/admin-users — team management for admins: list, create, update role/name/active, set password, delete.
const { configured, rest, sbFetch, verifyUser, bearer } = require("./_cms/lib");
const { sendInvite, sendReset } = require("./_cms/mail");
const ROLE_LABEL = { admin: "Admin", editor: "Content editor", seo: "SEO specialist", staff: "Front desk" };
const ROLES = ["admin", "editor", "seo", "staff"];
const strongEnough = p => typeof p === "string" && p.length >= 10 && /[A-Za-z]/.test(p) && /\d/.test(p);
const fail = (res, code, error) => res.status(code).json({ ok: false, error });

async function auth(path, opts = {}) {
  const r = await sbFetch(`/auth/v1/admin/${path}`, opts);
  const txt = await r.text();
  let body = null; try { body = txt ? JSON.parse(txt) : null; } catch { body = txt; }
  if (!r.ok) throw new Error((body && (body.msg || body.message || body.error_description || body.error)) || `Auth error ${r.status}`);
  return body;
}

module.exports = async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST") return fail(res, 405, "Method not allowed");
  if (!configured()) return fail(res, 500, "Server is not configured.");
  const me = await verifyUser(bearer(req)).catch(() => null);
  if (!me) return fail(res, 401, "Please sign in again.");
  if (me.role !== "admin") return fail(res, 403, "Only admins can manage the team.");
  // admins who only exist in the older admin_users list get a team record on first use
  await rest("staff?on_conflict=user_id", { method: "POST", headers: { Prefer: "resolution=ignore-duplicates,return=minimal" }, body: JSON.stringify({ user_id: me.id, email: me.email, role: "admin" }) }).catch(() => {});
  let b = req.body; if (typeof b === "string") { try { b = JSON.parse(b); } catch { b = {}; } } b = b || {};

  try {
    if (b.action === "list") {
      const [staff, users] = await Promise.all([rest("staff?select=*&order=created_at.asc"), auth("users?per_page=200")]);
      const last = Object.fromEntries(((users && users.users) || []).map(u => [u.id, u.last_sign_in_at]));
      return res.json({ ok: true, users: staff.map(s => ({ ...s, last_sign_in_at: last[s.user_id] || null })) });
    }

    if (b.action === "create") {
      const email = String(b.email || "").trim().toLowerCase(), full_name = String(b.full_name || "").trim().slice(0, 100), role = b.role;
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return fail(res, 400, "Enter a valid email.");
      if (!ROLES.includes(role)) return fail(res, 400, "Choose a role.");
      const invite = b.invite !== false;
      // With an invite, the person chooses their own password from the email; a random one is set meanwhile.
      const password = invite && !b.password ? require("crypto").randomBytes(18).toString("base64url") + "9a" : b.password;
      if (!strongEnough(password)) return fail(res, 400, "Password must be at least 10 characters and include letters and numbers.");
      const u = await auth("users", { method: "POST", body: JSON.stringify({ email, password, email_confirm: true, user_metadata: { full_name } }) });
      await rest("staff", { method: "POST", headers: { Prefer: "return=minimal" }, body: JSON.stringify({ user_id: u.id, email, full_name, role }) });
      if (invite) {
        try { await sendInvite(req, email, full_name, ROLE_LABEL[role], me.email); }
        catch (e) { return res.json({ ok: true, emailed: false, emailError: e.message }); }
        return res.json({ ok: true, emailed: true });
      }
      return res.json({ ok: true, emailed: false });
    }

    const id = String(b.user_id || "");
    if (!/^[0-9a-f-]{36}$/.test(id)) return fail(res, 400, "Unknown user.");
    const admins = await rest("staff?select=user_id&role=eq.admin&active=eq.true");
    const lastAdmin = admins.length === 1 && admins[0].user_id === id;

    if (b.action === "send-reset") {
      const row = await rest(`staff?select=email&user_id=eq.${id}`);
      if (!row || !row[0]) return fail(res, 404, "Unknown user.");
      try { await sendReset(req, row[0].email); } catch (e) { return fail(res, 502, e.message); }
      return res.json({ ok: true });
    }

    if (b.action === "update") {
      const patch = {};
      if (b.role !== undefined) { if (!ROLES.includes(b.role)) return fail(res, 400, "Invalid role."); patch.role = b.role; }
      if (b.full_name !== undefined) patch.full_name = String(b.full_name).trim().slice(0, 100);
      if (b.active !== undefined) patch.active = !!b.active;
      if (lastAdmin && (patch.role && patch.role !== "admin" || patch.active === false)) return fail(res, 400, "There must always be at least one active admin.");
      if (id === me.id && patch.active === false) return fail(res, 400, "You can’t deactivate your own account.");
      await rest(`staff?user_id=eq.${id}`, { method: "PATCH", headers: { Prefer: "return=minimal" }, body: JSON.stringify(patch) });
      if (patch.active === false || (patch.role && patch.role !== "admin")) {
        const row = await rest(`staff?select=email&user_id=eq.${id}`);
        if (row && row[0]) await rest(`admin_users?email=ilike.${encodeURIComponent(row[0].email)}`, { method: "DELETE", headers: { Prefer: "return=minimal" } }).catch(() => {});
      }
      if (patch.active !== undefined) await auth(`users/${id}`, { method: "PUT", body: JSON.stringify({ ban_duration: patch.active ? "none" : "876000h" }) });
      return res.json({ ok: true });
    }

    if (b.action === "password") {
      if (!strongEnough(b.password)) return fail(res, 400, "Password must be at least 10 characters and include letters and numbers.");
      await auth(`users/${id}`, { method: "PUT", body: JSON.stringify({ password: b.password }) });
      return res.json({ ok: true });
    }

    if (b.action === "delete") {
      if (id === me.id) return fail(res, 400, "You can’t delete your own account.");
      if (lastAdmin) return fail(res, 400, "There must always be at least one active admin.");
      const row = await rest(`staff?select=email&user_id=eq.${id}`);
      if (row && row[0]) await rest(`admin_users?email=ilike.${encodeURIComponent(row[0].email)}`, { method: "DELETE", headers: { Prefer: "return=minimal" } }).catch(() => {});
      await auth(`users/${id}`, { method: "DELETE" });
      return res.json({ ok: true });
    }
    return fail(res, 400, "Unknown action.");
  } catch (e) {
    console.error("admin-users", e.message);
    const msg = /already been registered|already exists/i.test(e.message) ? "A user with this email already exists." : e.message;
    return fail(res, 400, msg);
  }
};
