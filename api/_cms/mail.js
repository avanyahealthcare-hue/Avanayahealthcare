// Account emails (password reset, team invites) sent through Resend, with links that open this site's /admin.
const { sbFetch, esc } = require("./lib");

const FROM = () => process.env.AUTH_FROM || process.env.NOTIFY_FROM || "Avanya Healthcare <onboarding@resend.dev>";
const HOST_OK = /^((www\.)?avanyahealthcare\.com|avanayahealthcare[a-z0-9-]*\.vercel\.app|localhost(:\d+)?|127\.0\.0\.1(:\d+)?)$/i;

// Where links in emails should point: the site the request came from (if it's ours), else SITE_URL, else the domain.
function siteOrigin(req) {
  const host = String((req.headers && (req.headers["x-forwarded-host"] || req.headers.host)) || "").split(",")[0].trim();
  if (HOST_OK.test(host)) return `${/^(localhost|127\.)/.test(host) ? "http" : "https"}://${host}`;
  return (process.env.SITE_URL || "https://avanyahealthcare.com").replace(/\/+$/, "");
}

// Ask Supabase for a one-time recovery token for this email (no email is sent by Supabase).
async function recoveryToken(email) {
  const r = await sbFetch("/auth/v1/admin/generate_link", { method: "POST", body: JSON.stringify({ type: "recovery", email }) }, 8000);
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.msg || j.error_description || j.message || `Supabase ${r.status}`);
  const token = j.hashed_token || (j.properties && j.properties.hashed_token);
  if (!token) throw new Error("Supabase did not return a recovery token");
  return token;
}

async function sendMail({ to, subject, html, text }) {
  const key = process.env.RESEND_API_KEY;
  if (!key) throw new Error("Email is not set up (RESEND_API_KEY missing)");
  const r = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from: FROM(), to: [to], subject, html, text }),
  });
  if (!r.ok) {
    const t = await r.text();
    let m = t; try { m = JSON.parse(t).message || t; } catch (e) { /* keep text */ }
    throw new Error(`Resend: ${String(m).slice(0, 200)}`);
  }
}

function layout({ title, intro, button, link, note }) {
  return `<!doctype html><html><body style="margin:0;background:#F6F2F9;font-family:Arial,Helvetica,sans-serif;color:#1E0B2A">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#F6F2F9;padding:32px 12px"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#ffffff;border-radius:18px;overflow:hidden">
<tr><td style="background:linear-gradient(120deg,#3A0F4E,#6B1A80 50%,#D2407F);background-color:#5C1777;padding:26px 30px;color:#ffffff;font-size:20px;font-weight:bold">Avanya Healthcare</td></tr>
<tr><td style="padding:30px">
<h1 style="font-size:22px;margin:0 0 12px;color:#1E0B2A">${esc(title)}</h1>
<p style="font-size:15px;line-height:1.6;color:#5B4A66;margin:0 0 24px">${intro}</p>
<p style="margin:0 0 24px"><a href="${esc(link)}" style="display:inline-block;background:#5C1777;color:#ffffff;text-decoration:none;font-weight:bold;padding:13px 26px;border-radius:999px">${esc(button)}</a></p>
<p style="font-size:13px;line-height:1.6;color:#8C7C96;margin:0 0 8px">${note}</p>
<p style="font-size:12px;line-height:1.6;color:#8C7C96;margin:0;word-break:break-all">If the button doesn’t work, copy this link into your browser:<br>${esc(link)}</p>
</td></tr></table>
<p style="font-size:12px;color:#8C7C96;margin:16px 0 0">Avanya Healthcare · Admin dashboard</p>
</td></tr></table></body></html>`;
}

async function sendReset(req, email) {
  const link = `${siteOrigin(req)}/admin#recover=${await recoveryToken(email)}`;
  await sendMail({
    to: email,
    subject: "Reset your Avanya admin password",
    html: layout({ title: "Reset your password", intro: "We received a request to reset the password for your Avanya admin account.", button: "Set a new password", link, note: "This link works once and expires in 1 hour. If you didn’t ask for this, you can ignore this email; your password stays the same." }),
    text: `Reset your Avanya admin password: ${link}\n\nThis link works once and expires in 1 hour. If you didn't ask for this, ignore this email.`,
  });
}

async function sendInvite(req, email, name, roleLabel, inviter) {
  const link = `${siteOrigin(req)}/admin#recover=${await recoveryToken(email)}`;
  await sendMail({
    to: email,
    subject: "You’ve been added to the Avanya Healthcare dashboard",
    html: layout({ title: `Welcome${name ? ", " + name.split(" ")[0] : ""}`, intro: `${esc(inviter)} added you to the Avanya Healthcare admin dashboard as <b>${esc(roleLabel)}</b>. Click below to choose your password and sign in.`, button: "Choose my password", link, note: `This link works once and expires in 1 hour. After that, use “Forgot password?” on ${esc(siteOrigin(req))}/admin with this email address.` }),
    text: `You've been added to the Avanya Healthcare dashboard as ${roleLabel}. Choose your password: ${link}\n\nThe link works once and expires in 1 hour.`,
  });
}

module.exports = { siteOrigin, sendReset, sendInvite, sendMail };
