# Legal questions

Every `TONY:` item in `docs/data-inventory.md` and the draft legal pages, once each. Fill in the answer, then
replace the matching `TONY:` text in each file listed under "Where". Keep the source of each answer (a dashboard
screen, a contract, a documentation link) in the inventory's `source` cell.

The drafts: `docs/drafts/privacy.html` (the /privacy/ rewrite), `terms/index.html`, `consumer-health-data/index.html`.

## Facts only you have

| # | What to fill in | Where it comes from | Where |
|---|---|---|---|
| 1 | Effective date for all three pages (one date, for example 2027-01-15) | Your choice, after sign-off | All three drafts (`data-effective` spans, including each "What changed" line) |
| 2 | Bloom Training LLC: state of formation and postal address | Formation documents | Privacy sections 1 and 13; Terms section 12; consumer health data section 8 |
| 3 | Privacy contact address: keep anthony@trainbloom.com or switch to privacy@bodymath.io once it exists | Your email setup | Privacy section 1; `CONTACT_EMAIL` in `assets/js/legal.js`; every mailto link |
| 4 | Supabase region of the production project, and of the staging project | Supabase > Project Settings > General | Inventory rows Account, Production database host, Test database host; privacy sections 5 and 11, and the "Where" item in the privacy draft's Progress photos and body measurements section (#photos), where photos and measurements are stored |
| 5 | Supabase backup retention on your plan | Supabase > Database > Backups | Privacy section 7 |
| 6 | Supabase Auth sign-in records: what they hold (IP address?), how long they're kept, and whether they're removed with the account | Supabase > Authentication > Audit logs, and Supabase's docs | Inventory row Sign-in records; privacy section 3 (Your account) and section 7 |
| 7 | Whether Supabase stores the Google profile picture for Google sign-ins | Supabase > Authentication > Users > a Google user's metadata | Privacy section 3 (Your account) |
| 8 | Supabase encryption at rest: the documentation link that states it | Supabase docs (security page) | Privacy section 9 |
| 9 | Name of the email (SMTP) provider that sends sign-in codes, and how long it keeps email logs | Supabase > Authentication > SMTP settings; the provider's dashboard | Inventory row Email codes; privacy sections 3, 5 and 7 |
| 10 | PostHog data retention setting | PostHog > Project settings | Inventory rows PostHog ingest, PostHog library; privacy section 7 |
| 11 | PostHog session replay: on or off, and its retention (a screenshot) | PostHog > Session replay settings | Inventory row Session recordings; privacy section 3 (Session recordings paragraph) |
| 12 | PostHog GeoIP enrichment: on or off | PostHog > Project settings | Inventory row PostHog ingest; privacy section 3 (Visiting the site) |
| 13 | PostHog cookieless server hash mode turned on, and a posthog-js version that supports `cookieless_mode` | PostHog > Project settings; the loaded /ingest/static/array.js | Inventory "Decisions recorded here" |
| 14 | The exact PostHog browser storage key names today (before cookieless ships) | Browser devtools > Application > Local storage on www.bodymath.io | Inventory row Analytics visitor id |
| 15 | How to have one person's analytics data deleted in PostHog | PostHog docs or support | Inventory rows PostHog ingest, Session recordings |
| 16 | Vercel log retention on your plan, the region functions run in, and how to ask Vercel to delete logs | Vercel > Settings > plan details | Inventory row Hosting and request logs; privacy sections 5 and 7 |
| 17 | That plain HTTP redirects to HTTPS on every host | Open http://bodymath.io and http://www.bodymath.io | Privacy section 9 |
| 18 | Data Processing Agreements accepted with Supabase, Vercel, PostHog, Google and the email provider (links or PDFs) | Each dashboard's legal or billing section | Inventory rows Hosting and request logs, PostHog ingest, Production database host, Google sign-in host; privacy section 5; consumer health data section 4 |
| 19 | Supplement Check submissions: are `SC_SUBMISSIONS_REPO` and `SC_SUBMISSIONS_TOKEN` set in Production, how long issues are kept, and how you delete one on request | Vercel > Environment Variables; the private queue repository | Inventory row Supplement Check submissions; privacy section 7 |
| 20 | Error reports: one sentence on what a report holds (kept 30 days), once error reporting ships | The error-reporting change | Privacy section 3 (Error reports) |
| 21 | The wording of "Download my data" once the account download ships | The export change | Privacy section 8 |
| 22 | The Supabase Auth audit log documentation link (it couldn't be opened while drafting) | supabase.com docs | Inventory row Sign-in records, `source` cell |

## For counsel (or your written self-approval)

| # | Question | Where |
|---|---|---|
| 23 | Legal basis for analytics: consent or legitimate interests (with cookieless mode and no analytics on health pages) | Inventory rows Analytics visitor id, PostHog ingest, Session recordings |
| 24 | Disclaimers and limitation of liability text | Terms section 9 |
| 25 | Governing law and venue (the state Bloom Training LLC is formed in) | Terms section 10 |
| 26 | International transfer safeguard (for example the Standard Contractual Clauses in the processors' agreements) | Privacy section 11 |
| 27 | The processor list on the consumer health data page matches the signed agreements | Consumer health data section 4 |
| 28 | Consent scope: do saved calculator results and weight goals count as consumer health data? The drafts say yes. If counsel narrows it, the inventory's `health` column, the consumer health data page and the consent trigger change together, and the reason goes in `docs/legal-signoff.md`. | Inventory `health` column; consumer health data section 1 |
| 29 | Washington My Health My Data Act, Nevada SB 370, Connecticut consumer health data rules, GDPR and UK GDPR Article 9 explicit consent, whether an EU or UK representative is needed, and whether CCPA applies | All three drafts |
| 30 | Response times stated: one month (GDPR and UK GDPR) and 45 days (US state laws), and the appeal process | Privacy section 8; consumer health data sections 6 and 7 |

## Still to decide (not legal text)

- Where the Privacy, Health data and Terms links go in the footer and member settings (choose from screenshots).
  Until then the three pages stay unlinked and `noindex`.
