# Avanya Healthcare website: go-live guide (v020)

Pages are rendered by a **Vercel serverless function** from one template plus the content saved in **Supabase**, so the clinic can edit text, photos, lists, blog posts, new pages and SEO from `/admin` without touching code. Forms go into Supabase, with optional email alerts via **Resend**. If Supabase is ever unreachable, the site still serves its built-in content.

```
templates/site.html               the website template (all pages), with editable text marked inside
templates/404.html                "page not found"
api/render.js                     builds every public page: template + published content (or drafts in preview)
api/sitemap.js                    /sitemap.xml, always up to date with published pages and posts
api/cms-schema.js                 list of editable fields for the dashboard
api/admin-users.js                team logins (admins only)
api/submit.js                     validates forms, blocks spam, saves to Supabase, emails the clinic
api/config.js, keepalive.js, health.js
api/_cms/                         shared code (not public): renderer, field list, Supabase helpers
admin.html                        /admin — the dashboard (requests + CMS)
supabase/schema.sql               patient request tables + security rules
supabase/cms.sql                  CMS tables, roles, publishing, history, media storage
img/, videos/                     images and videos
vercel.json                       routing, redirects, security headers, caching, cron
```

## 1. Supabase
1. Project: `https://ycayddbpmbmfmtrxzdyw.supabase.co` (Mumbai).
2. **SQL Editor → New query** → paste all of `supabase/schema.sql` → **Run** (already done for v016/v017; safe to re-run).
3. **New in v018:** **SQL Editor → New query** → paste all of `supabase/cms.sql` → **Run**. Safe to re-run. If you ever re-run `schema.sql`, run `cms.sql` again straight after it.
4. **Authentication → URL Configuration**: Site URL `https://avanyahealthcare.com`; Redirect URLs `https://avanyahealthcare.com/admin` and `https://avanayahealthcare.vercel.app/admin`.
5. **First admin login:** Authentication → Users → **Add user → Create new user** (email + strong password, tick *Auto confirm*). Then add the same email to **Table Editor → admin_users** and run `cms.sql` once more. That person becomes an Admin and can create every other login from **/admin → Team & logins**.
6. Check `https://<your-site>/api/health` → `"ready": true`, every table OK and `"render": "OK (live CMS content)"`. If a page ever fails, the `render` line shows the reason.

## 2. Vercel environment variables
Project → **Settings → Environment Variables** (Production + Preview):

| Name | Value |
|---|---|
| `SUPABASE_URL` | `https://ycayddbpmbmfmtrxzdyw.supabase.co` |
| `SUPABASE_PUBLISHABLE_KEY` | `sb_publishable_…` |
| `SUPABASE_SECRET_KEY` | `sb_secret_…` (**secret**, server only) |
| `RESEND_API_KEY` | optional, for email alerts |
| `NOTIFY_TO` | `avanyahealthcare@gmail.com` (comma-separate for more) |
| `NOTIFY_FROM` | `Avanya Website <bookings@avanyahealthcare.com>` |
| `CRON_SECRET` | any long random string (protects the keep-alive job) |

Redeploy after changing variables.

## 3. Using the dashboard (/admin)
Everything follows the same flow: **edit → it saves as a draft → check the preview → Review & publish**. Nothing goes live until someone publishes, and every publish is kept in **History** with a one-click restore.

| Section | What it does |
|---|---|
| Patient requests | Appointments, callbacks and messages; status, notes, CSV export |
| Website pages | Every text block, photo and list (reviews, FAQs, videos, gallery, conditions, services) on each page, with a live preview (desktop / tablet / phone) |
| Blog & new pages | Write blog posts (`/blog/...`) and new pages (`/your-page`) with a rich-text editor, cover image, summary and auto-redirect when an address changes |
| SEO | Google title, meta description, noindex, canonical, social share title/description/image, JSON-LD schema per page; Google and WhatsApp previews with length checks; GA4, Search Console and Bing codes; redirects; sitemap and tools |
| Media library | Upload photos (auto-resized to WebP), MP4 videos and PDFs to Supabase Storage |
| Site settings | Phone, email, address, social links, top-bar message, in-clinic switch, blog heading, extra head code |
| Team & logins | Create logins with a role, reset passwords, deactivate or delete |
| History | Who published what and when, with before/after and restore |

**Roles**
- **Admin**: everything.
- **Content editor**: pages, blog, media, SEO. No patient data, no team logins, no contact settings.
- **SEO specialist**: SEO fields, redirects, tracking/verification codes, media uploads.
- **Front desk**: patient requests only.

Roles are enforced in the database (row level security), not just hidden in the dashboard.

Published changes appear on the live site within about a minute (pages are cached for 60 seconds).

## 4. Emails through Resend (booking alerts, password resets, team invites)
1. resend.com → **Domains → Add** `avanyahealthcare.com` → add the DNS records it shows at the domain registrar → wait for "Verified".
2. Create an API key → set `RESEND_API_KEY`.
3. Set `NOTIFY_FROM` to an address on the verified domain, e.g. `Avanya Healthcare <hello@avanyahealthcare.com>`. Optional: `AUTH_FROM` for account emails only.

Until the domain is verified, Resend delivers **only to the email address of the Resend account owner**. Password-reset and invite emails to anyone else will fail; the dashboard shows the Resend error when that happens.

Password resets and invites no longer use Supabase's own emails. "Forgot password?" on /admin and "Email reset link" / invites under Team & logins send a branded email through Resend with a one-time link (valid 1 hour) back to the same site address it was requested from.

## 5. Domain
Vercel → **Settings → Domains** → add `avanyahealthcare.com` and `www.avanyahealthcare.com`, then add the DNS records Vercel shows. **Do not change MX records.** Only switch off the old WordPress hosting after the new site is live.

## 6. After launch
- Google Search Console: verify (paste the code in **SEO → Tracking & verification**), then submit `https://avanyahealthcare.com/sitemap.xml`.
- Google Business Profile: new address and website link.
- Test one booking, one contact message and one health-check callback, then check `/admin`.
- Vercel's free Hobby plan is for non-commercial use. For a clinic site, use Vercel Pro or move to another host before launch.
