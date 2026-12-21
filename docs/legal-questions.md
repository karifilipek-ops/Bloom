# Legal questions

Every `TONY:` item in `docs/data-inventory.md` and the draft legal pages, once each. Fill in the answer, then
replace the matching `TONY:` text in each file listed under "Where". Keep the source of each answer (a dashboard
screen, a contract, a documentation link) in the inventory's `source` cell.

The drafts: `docs/drafts/privacy.html` (the /privacy/ rewrite), `terms/index.html`, `consumer-health-data/index.html`.

Proposed answers were pre-filled on 2026-12-20 for Tony to skim. There is no lawyer: Tony approves them himself
(see `docs/legal-signoff.md`). Each one picks the cautious, privacy-protective option that matches what the site
already does. They describe what the site does; they don't claim it meets any law. Nothing replaces a `TONY:` line
in the drafts until Tony confirms the answer. "Only you know this" marks facts that only Tony can read or decide.

## Facts only you have

**1. Effective date for all three pages** (one date, for example 2027-01-15)
- Where it comes from: your choice, after sign-off.
- Where: all three drafts (`data-effective` spans, including each "What changed" line).

**Only you know this:** pick one date. Cautious default: the day accounts switch on for everyone, after you've said
yes in `docs/legal-signoff.md`, so the pages never describe features that aren't live yet.

Answered 2026-12-21: yes: all three pages take effect the day accounts open to everyone (the date is filled in on that day) (Tony, sign-off page)

**2. Bloom Training LLC: state of formation and postal address**
- Where it comes from: formation documents.
- Where: privacy sections 1 and 13; Terms section 12; consumer health data section 8.

**Only you know this:** the state on your formation documents and a postal address where you actually get mail.
It will be public on three pages, so if you'd rather not show a home address, use a business mailing address.

**3. Privacy contact address:** keep anthony@trainbloom.com or switch to privacy@bodymath.io once it exists
- Where it comes from: your email setup.
- Where: privacy section 1; `CONTACT_EMAIL` in `assets/js/legal.js`; every mailto link.

**Proposed answer (Tony to confirm):** keep anthony@trainbloom.com for now (decision D24, default). Switch to
privacy@bodymath.io only after it exists and you've sent it a test email, and then change `CONTACT_EMAIL` and every
mailto link in one go.

**4. Supabase region of the production project, and of the staging project**
- Where it comes from: Supabase > Project Settings > General.
- Where: inventory rows Account, Production database host, Test database host; privacy sections 5 and 11, and the
  "Where" item in the privacy draft's Progress photos and body measurements section (#photos), where photos and
  measurements are stored.

**Only you know this:** copy the region name shown for each project (both projects, as written there). Don't guess
it from the project address.

**5. Supabase backup retention on your plan**
- Where it comes from: Supabase > Database > Backups.
- Where: privacy section 7.

**Only you know this:** the number of days shown on the Backups screen (or the point-in-time window, if that's on).
That number replaces "TONY (S15)" in section 7.

**6. Supabase Auth sign-in records:** what they hold (IP address?), how long they're kept, and whether they're
removed with the account
- Where it comes from: Supabase > Authentication > Audit logs, and Supabase's docs.
- Where: inventory row Sign-in records; privacy section 3 (Your account) and section 7.

**Only you know this:** open one sign-in entry in the audit log and note what it shows. Cautious default until
you've checked: say the records may include your IP address and browser, are kept for Supabase's log period, and
aren't removed with the account.

Answered 2026-12-21: yes: sign-in records may include IP address and browser, are kept for Supabase's log period, and aren't removed with the account (Tony, sign-off page)

**7. Whether Supabase stores the Google profile picture for Google sign-ins**
- Where it comes from: Supabase > Authentication > Users > a Google user's metadata.
- Where: privacy section 3 (Your account).

**Only you know this:** look at your own Google user's metadata for a picture link. Cautious default: keep the
draft's wording, which already says the picture link is received and kept with your sign-in but never shown or used.

Answered 2026-12-21: yes: keep the Google profile picture wording (the link is received, never shown or used) (Tony, sign-off page)

**8. Supabase encryption at rest:** the documentation link that states it
- Where it comes from: Supabase docs (security page).
- Where: privacy section 9.

**Proposed answer (Tony to confirm):** leave the encryption-at-rest sentence out until you've opened Supabase's
security page and pasted its link here. The session couldn't open supabase.com, so this needs your check.

Answered 2026-12-21: yes: leave out any encryption-at-rest claim (Tony, sign-off page)

**9. Name of the email (SMTP) provider that sends sign-in codes, and how long it keeps email logs**
- Where it comes from: Supabase > Authentication > SMTP settings; the provider's dashboard.
- Where: inventory row Email codes; privacy sections 3, 5 and 7.

**Only you know this:** the provider named in Supabase's SMTP settings (if none is set, Supabase's own sender),
and the log period in that provider's dashboard.

**10. PostHog data retention setting**
- Where it comes from: PostHog > Project settings.
- Where: inventory rows PostHog ingest, PostHog library; privacy section 7.

**Only you know this:** the retention shown in PostHog's project settings. The data is kept and the page says so
(decision D23, default).

**11. PostHog session replay:** on or off, and its retention (a screenshot)
- Where it comes from: PostHog > Session replay settings.
- Where: inventory row Session recordings; privacy section 3 (Session recordings paragraph).

**Only you know this:** whether replay is on in the project. Cautious default: turn it off there (the site's code
already turns it off, and cookieless mode can't record). Then the privacy line becomes "We don't record sessions",
plus how long any older recordings are kept (the retention shown on that screen).

**12. PostHog GeoIP enrichment:** on or off
- Where it comes from: PostHog > Project settings.
- Where: inventory row PostHog ingest; privacy section 3 (Visiting the site).

**Only you know this:** the setting in PostHog. Cautious default: keep the draft's wording ("an approximate
location (country or region)"), which is right if it's on and over-discloses only slightly if it's off.

**13. PostHog cookieless server hash mode turned on, and a posthog-js version that supports `cookieless_mode`**
- Where it comes from: PostHog > Project settings; the loaded /ingest/static/array.js.
- Where: inventory "Decisions recorded here".

**Proposed answer (Tony to confirm):** the library half is answered: on 2026-12-20, www.bodymath.io loaded
posthog-js 1.467.2 from /ingest/static/array.js, and that file contains `cookieless_mode`. **Only you know this:**
whether the cookieless server hash mode is switched on in PostHog's project settings. It needs to be on before the
cookieless change ships.

**14. The exact PostHog browser storage key names today (before cookieless ships)**
- Where it comes from: browser devtools > Application > Local storage on www.bodymath.io.
- Where: inventory row Analytics visitor id.

**Proposed answer (Tony to confirm):** checked from a fresh browser on 2026-12-20: local storage holds
`ph_<project key>_posthog`; session storage holds `ph_<project key>_posthog`, `ph_<project key>_window_id`,
`ph_<project key>_primary_window_exists` and `ph_<project key>_session_registered_properties`. No cookies were set.
`<project key>` is the public PostHog key in `assets/js/analytics.js`.

**15. How to have one person's analytics data deleted in PostHog**
- Where it comes from: PostHog docs or support.
- Where: inventory rows PostHog ingest, Session recordings.

**Proposed answer (Tony to confirm):** PostHog data isn't linked to an account (no identify, and cookieless mode
from launch), so for most requests there's nothing to find; say so in the reply. For older data that carried a
random account ID, find that person in PostHog's People screen and delete them with their events. Check those steps
in PostHog's docs once, then write them here.

Answered 2026-12-21: yes: analytics deletion requests are answered "not linked to you, nothing to delete" (Tony, sign-off page)

**16. Vercel log retention on your plan, the region functions run in, and how to ask Vercel to delete logs**
- Where it comes from: Vercel > Settings > plan details.
- Where: inventory row Hosting and request logs; privacy sections 5 and 7.

**Only you know this:** the log retention and function region on your Vercel plan (`vercel.json` doesn't set a
region, so it's Vercel's default for the project). For deletion, the cautious answer is "we ask Vercel support".

Answered 2026-12-21: yes: server log deletion: we ask Vercel support (Tony, sign-off page)

**17. That plain HTTP redirects to HTTPS on every host**
- Where it comes from: open http://bodymath.io and http://www.bodymath.io.
- Where: privacy section 9.

**Proposed answer (Tony to confirm):** yes. Checked on 2026-12-20: http://bodymath.io, http://www.bodymath.io and
http://trainbloom-calculators.vercel.app each answer with a 308 redirect to their https address. Section 9 can say
"The site is served over HTTPS, and plain HTTP redirects to it."

Answered 2026-12-21: yes: "The site is served over HTTPS, and plain HTTP redirects to it." (Tony, sign-off page)

**18. Data Processing Agreements accepted with Supabase, Vercel, PostHog, Google and the email provider** (links or
PDFs)
- Where it comes from: each dashboard's legal or billing section.
- Where: inventory rows Hosting and request logs, PostHog ingest, Production database host, Google sign-in host;
  privacy section 5; consumer health data section 4.

**Only you know this:** which agreements you've accepted. Save a link or PDF for each. Where a provider asks you to
sign its agreement separately, do that before launch. Until a provider's agreement is saved, the pages shouldn't say
it processes data "under contract".

Answered 2026-12-21: all five marked done on the sign-off page (Supabase 19:51:35, Vercel 19:52:04, PostHog 19:55:22, Google 19:56:40, Postmark 19:57:28 UTC); the saved copies are kept by Tony offline (Tony, sign-off page)

**19. Supplement Check submissions:** are `SC_SUBMISSIONS_REPO` and `SC_SUBMISSIONS_TOKEN` set in Production, how
long issues are kept, and how you delete one on request
- Where it comes from: Vercel > Environment Variables; the private queue repository.
- Where: inventory row Supplement Check submissions; privacy section 7.

**Only you know this:** whether both settings exist in Vercel's Production environment. Proposed rule: delete each
issue (not just close it) once you've dealt with it, and delete it the same way when someone asks. That matches the
draft's "until we've dealt with them".

Answered 2026-12-21: yes: Supplement Check submissions are deleted once handled, and on request (Tony, sign-off page)

**20. Error reports:** one sentence on what a report holds (kept 30 days), once error reporting ships
- Where it comes from: the error-reporting change.
- Where: privacy section 3 (Error reports).

**Proposed answer (Tony to confirm):** already shipped and already written in privacy section 3. One correction for
accuracy: the database deletes a report once that error hasn't happened for 30 days, so section 7 should say
"Error reports: deleted once the error hasn't happened for 30 days."

Answered 2026-12-21: yes: "Error reports: deleted once the error hasn't happened for 30 days." (Tony, sign-off page)

**21. The wording of "Download my data" once the account download ships**
- Where it comes from: the export change.
- Where: privacy section 8.

**Proposed answer (Tony to confirm):** already shipped and already in section 8: "Settings (the gear, top right) >
Privacy & support > Download my data gives you one file (JSON) with everything in your account." Keep it.

**22. The Supabase Auth audit log documentation link** (it couldn't be opened while drafting)
- Where it comes from: supabase.com docs.
- Where: inventory row Sign-in records, `source` cell.

**Proposed answer (Tony to confirm):** https://supabase.com/docs/guides/auth/audit-logs (the link already in that
cell). The session still couldn't open supabase.com, so open it once to check it loads before you call it done.

## For counsel (or your written self-approval)

**23. Legal basis for analytics:** consent or legitimate interests (with cookieless mode and no analytics on health
pages)
- Where: inventory rows Analytics visitor id, PostHog ingest, Session recordings.

**Proposed answer (Tony to confirm):** legitimate interests. From launch, analytics stores nothing on the device
(cookieless mode), never names an account, doesn't run on health pages, records no sessions, and is skipped for
anyone sending Global Privacy Control or opening a page with ?notrack=1. If you ever add cookies, session replay or
identify, switch to asking for consent first.

Answered 2026-12-21: yes: legitimate interests for analytics, no consent pop-up (Tony, sign-off page)

**24. Disclaimers and limitation of liability text**
- Where: Terms section 9.

**Proposed answer (Tony to confirm):** use this plain text: "Bodymath is free and provided as it is. We work to
keep it accurate and available, but we can't promise it's free of errors or always online. Its numbers are
estimates, and we're not responsible for decisions you make from them or for indirect losses. Nothing here limits
rights you have by law that can't be limited."

Answered 2026-12-21: yes: use the text above as written (Tony, sign-off page)

**25. Governing law and venue** (the state Bloom Training LLC is formed in)
- Where: Terms section 10.

**Only you know this:** your LLC's state (from question 2). Proposed text: "These terms are governed by the laws of
[state]. Disputes are heard in the courts of [state]." Keep the existing line that nothing removes rights you have
where you live.

Answered 2026-12-21: yes: governed by California law, disputes heard in California courts (Tony, sign-off page)

**26. International transfer safeguard** (for example the Standard Contractual Clauses in the processors'
agreements)
- Where: privacy section 11.

**Proposed answer (Tony to confirm):** say "We rely on the safeguards in our processors' data processing
agreements, such as the Standard Contractual Clauses." This holds only once question 18 is done and those agreements
include the clauses; check that when you save each one.

Answered 2026-12-21: yes: rely on the Standard Contractual Clauses in the processors' data processing agreements (Tony, sign-off page)

**27. The processor list on the consumer health data page matches the signed agreements**
- Where: consumer health data section 4.

**Proposed answer (Tony to confirm):** the list matches what the code does: Supabase stores health data, Vercel
carries the requests, and push services only deliver encrypted reminders once reminders are on (they're off at
launch). PostHog, Google and the email provider never receive health data. Once question 18 is done, Supabase and
Vercel are the two that need a saved agreement. The push services have no agreement with you, so consider moving them
out from under the "under contract" line.

Answered 2026-12-21: yes: only Supabase and Vercel are listed as handling health data under contract; the push services are moved out of that line (Tony, sign-off page)

**28. Consent scope:** do saved calculator results and weight goals count as consumer health data? The drafts say
yes. If counsel narrows it, the inventory's `health` column, the consumer health data page and the consent trigger
change together, and the reason goes in `docs/legal-signoff.md`.
- Where: inventory `health` column; consumer health data section 1.

**Proposed answer (Tony to confirm):** yes, keep them in. It's the cautious reading of Washington's My Health My
Data Act (weight and body measurements are health information), and it's how the site is already built: the
database refuses to store them without consent. Nothing in the inventory, the page or the trigger changes.

Answered 2026-12-21: yes: saved calculator results and weight goals count as health data behind consent (Tony, sign-off page)

**29. Washington My Health My Data Act, Nevada SB 370, Connecticut consumer health data rules, GDPR and UK GDPR
Article 9 explicit consent, whether an EU or UK representative is needed, and whether CCPA applies**
- Where: all three drafts.

**Proposed answer (Tony to confirm):** don't claim compliance with any of them; let the pages say what the site
does. It already does what the strictest of these ask for health data: explicit opt-in before storing, recorded
with the date and policy version and enforced by the database; a separate consumer health data page; no selling or
ads; download, delete and withdraw in Settings; Global Privacy Control honoured. **Only you know this:** whether
you market to people in the EU or UK (ads, content or pricing aimed at them), and your yearly revenue. Cautious
defaults: if you aim at EU or UK visitors, the representative question stays open and is yours to decide; CCPA's
main thresholds are about revenue size and selling or sharing personal data, and the site never sells or shares,
so it most likely doesn't apply, but the privacy page gives US visitors those rights anyway.

Answered 2026-12-21: yes: describe what the site does and claim compliance with no specific law; no ads, content or pricing aimed at the EU or UK, so no EU or UK representative is needed now; yearly revenue under $25 million (Tony, sign-off page)

**30. Response times stated:** one month (GDPR and UK GDPR) and 45 days (US state laws), and the appeal process
- Where: privacy section 8; consumer health data sections 6 and 7.

**Proposed answer (Tony to confirm):** keep both numbers and the appeal process as drafted (reply "appeal", answered
within 45 days, then the state Attorney General). In practice, answer everyone within one month, the shorter of the
two.

Answered 2026-12-21: yes: reply within one month; appeal process as drafted (Tony, sign-off page)

## Still to decide (not legal text)

- Where the Privacy, Health data and Terms links go in the footer and member settings (choose from screenshots).
  Until then the three pages stay unlinked and `noindex`.

  **Proposed answer (Tony to confirm):** footer placement A (the links under the "Built by Tony" credit), which you
  picked on 2026-12-19 ("A11a placement A"). The links stay switched off until you say yes to the sign-off.
