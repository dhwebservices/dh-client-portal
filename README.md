# DH client area

https://app.dhwebsiteservices.co.uk. This is the Cloudflare Pages project `dh-client-portal`. A push to `main` deploys it.

- **Sign-in (since 29 Nov 2026):** email and password (`lib/auth.js`). Passwords are PBKDF2-SHA256, 100,000 rounds, random salt.
  - Nobody chooses a password for anyone. People get a single-use link: an invite lasts 7 days, a reset 2 hours. Staff set theirs with "Forgot your password?".
  - 8 wrong passwords for an email in an hour locks it for the hour and alerts clients@. 30 failures from one connection in an hour blocks it.
  - Each client has a branded sign-in link, `app.dhwebsiteservices.co.uk/<slug>`.
  - Sessions last 30 days, in an HttpOnly cookie. Changing a password signs out everywhere else.
- **Roles inside a client** (`lib/core.js`): admin (everything, including Billing and People), editor (website, enquiries, requests), limited (only the website sections ticked), viewer (read only). The server checks them on every call.
- **Data:** stored in the private D1 database `dh-client-area` (`schema.sql`). Only this project's Functions can read it, so none of it is in the shared Supabase.
- **Staff:** owners (`OWNERS` in wrangler.toml, David) and anyone an owner adds on the **Team** page (the `staff` table) see every client and can edit. Only owners can add or remove staff, and removing someone signs them out at once. Staff can:
  - website links and the "now" line;
  - updates, requests, invoices, documents;
  - who can sign in, with an optional invite email.
- **Email:** sent through the main site's relay, `DH-Website-New/functions/api/client-mail.js`. This project only queues a one-time job in `mail_jobs`; the relay collects it from `/api/mail-job/<id>` and sends it.
  - There are five templates: code, invite, request, notify and alert. Request and alert emails go to clients@.
- **Invoices:** add a pay-by-card link per invoice (for example a Stripe payment link), or leave it blank for bank transfer.

## What's in it (v3, Nov 2026)
**Clients** get one area with these tabs:
- **Home:** website up/down, visits and enquiries this month, a 30-day chart, the latest update, project stage, and anything waiting on them (invoices to pay, designs to approve).
- **Website:** uptime and load time (checked when the page opens, at most every 10 minutes), plus visits over 30 or 90 days or 12 months, top pages and traffic sources.
- **Requests:** quick forms (opening hours, offer, menu/prices, photos, something else) with attachments. Each request is a back-and-forth thread with a status.
- **Files:** "from you" and "from DH". Up to 10 MB each, stored in D1 in 1 MB chunks because R2 isn't enabled on the account. HTML and SVG are refused.
- **Project:** the six stages (brief → live), designs to approve or send back with changes, and updates.
- **Billing:** what's due and what's paid, the plan and its renewal date, and pay-by-card links.
- **Help:** guides and contact details.
- **Settings:** their name, and email notifications on or off.

**Staff** get:
- **Inbox:** requests that need a reply, design changes asked for, overdue invoices, renewals due within 30 days, and new client files.
- **Clients**, **Activity** (who did what) and **Team**.
- Every client tab with edit controls, plus **Access & notes**: who can sign in, private notes and that client's history.

**Emails:**
- The client is emailed (relay template `notify`) when we post an update, reply to a request, add an invoice, send a design for approval, add a file, or move the project stage.
- We're emailed at clients@ (template `alert`) when a client replies, uploads a file, or answers an approval.

**Visit stats:** add `<script defer src="https://app.dhwebsiteservices.co.uk/t.js" data-site="SITE_KEY"></script>` to the client's site. The key is on the client's Website tab (staff view). It uses no cookies and no personal data. To count enquiries, add `data-dh-enquiry` to the contact form.

**Database changes:** go in `migrations/`. Apply them with `npx wrangler d1 execute dh-client-area --remote --file migrations/000N_x.sql`. Keep them additive (no drops or renames), because preview branches share the production database: the account is at its D1 limit, so there's no separate preview database.

## Website platform (since 29 Nov 2026)
Clients on the platform edit their own website here. There's no separate admin on their site.
- **Blueprints** (`lib/blueprints.js`) say what each client can edit: sections, collections and fields, plus the rules every save is checked against. RCT Pride is `rctpride`.
- **Content** is in `site_content`. Every save keeps the previous value in `site_versions` (the last 30), which is what Undo uses. Photos go in `site_photos` and `site_photo_chunks`.
- **The site kit** on the client's site (RCT-Pride `lib/kit.js`) fetches `GET /api/site/content` using the site key plus a secret. Only the secret's sha256 is stored here, as `clients.site_secret_hash`.
  - It caches for 20s in memory and 60s at the edge, and keeps a last-good copy in its own KV. If app. is down, the site keeps working.
  - After a save, app. POSTs `<site_origin>/dh-kit/refresh`, signed with sha256(hash:timestamp), so changes show within seconds.
- **Enquiries:** site forms are copied to `POST /api/site/enquiry` and show on the Enquiries tab.
- **Staff setup:** set this per client under Access & notes → Website platform: the sign-in link, editor and site address, plus "Make a new secret". The secret goes on the site with `wrangler pages secret put DH_SITE_SECRET`.

## Local
```
npm install && npm run build
npx wrangler d1 execute dh-client-area --local --file schema.sql
npx wrangler d1 execute dh-client-area --local --file migrations/0002_features.sql
npx wrangler d1 execute dh-client-area --local --file migrations/0003_platform.sql
npx wrangler pages dev dist --binding DEV_ECHO=1 --port 8788   # set-password links are returned instead of emailed
```
