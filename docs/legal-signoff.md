# Legal sign-off

**Status: self-approved by Tony on the G1/G3 page, 2026-12-21 19:57 UTC.** No lawyer reviewed it. The answers and
the agreements behind this approval are recorded below.

Nothing ships as final legal text until it has a row here. One row per approval of a policy version. Fill every
column; write "self-approved by Tony" in the reviewer column when no counsel reviewed it.

- **Policy version** must equal `POLICY_VERSION` in `assets/js/legal.js` and the version shown on each page.
- **Scope decision and reason**: which data counts as consumer health data and sits behind the consent step
  (the `health: yes` rows of `docs/data-inventory.md`). If any category is left out, say which and why.
- **Pages**: which of /privacy/, /terms/ and /consumer-health-data/ this approval covers.
- **Google OAuth consent screen URLs set**: yes or no. After launch, the privacy policy and terms URLs must be set
  on the Google OAuth consent screen.

| Reviewer | Date | Policy version | Pages | Scope decision and reason | Google OAuth consent screen URLs set |
|---|---|---|---|---|---|
| stage 1a, interim: approved by the session under Tony's handover (2026-12-20, "take over everything in section 2", L3) | 2026-12-20 | stage 1a (PR #3, "Last updated: December 2026") | /privacy/ (the interim page) and the footer Privacy link | Interim text only, live before the full rewrite; the full rewrite above still waits for Tony's yes (G3). | no |
| self-approved by Tony on the G1/G3 page, 2026-12-21 19:57 UTC (no lawyer, decided 2026-12-20) | 2026-12-21 | 2027-01-a | /privacy/ (the rewrite in `docs/drafts/privacy.html`), /terms/, /consumer-health-data/ | Every `health: yes` row counts as consumer health data and sits behind the same consent: saved calculator results, weight goal, weigh-ins, body measurements, progress photo sessions, progress photos and their files, and habits. Saved calculator results and weight goals are included on purpose: it's the cautious reading of Washington's My Health My Data Act, and it's how the site is already built (the database refuses to store them without consent). Nothing is left out. Tony answered yes to this scope (q28) on 2026-12-21 at 19:47:25 UTC. The answers behind this row are in `docs/legal-questions.md` and below. | no (set them once the pages are live) |

## Sign-off record for policy version 2027-01-a

- **Status:** self-approved by Tony on the G1/G3 page, 2026-12-21 19:57 UTC.
- **Where:** Tony's private sign-off page, https://claude.ai/artifact/FaW9HkLfbVPim7ZMeoL9ZW. Times are UTC, 2026-12-21.
- **Policy version:** 2027-01-a (`BMLegal.POLICY_VERSION` in `assets/js/legal.js`, and the version shown on each page).
- **Pages:** /privacy/ (the rewrite in `docs/drafts/privacy.html`), /terms/ and /consumer-health-data/.
- **Effective date:** not set yet. By q1 all three pages take effect the day accounts open to everyone; the date is
  filled in on that day.

**Consent scope (q28).** Saved calculator results and weight goals count as consumer health data and sit behind the
consent step, with every other `health: yes` row of `docs/data-inventory.md`. Reason: it's the cautious reading of
Washington's My Health My Data Act (weight and body measurements are health information), and it's how the site is
already built: the database refuses to store them without consent. Nothing is left out.

### Answers as recorded on the sign-off page

| Answer | Time (UTC) | What was asked |
|---|---|---|
| q28 yes | 19:47:25 | Saved calculator results and weight goals count as health data behind consent |
| q29 yes | 19:47:25 | Describe what the site does; claim compliance with no specific law |
| q29eu no | 19:47:25 | No ads, content or pricing aimed at the EU or UK, so no EU or UK representative is needed now |
| q29rev yes | 19:47:26 | Yearly revenue under $25 million |
| q23 yes | 19:47:26 | Analytics on legitimate interests, no consent pop-up |
| q24 yes | 19:47:26 | Terms disclaimer, the exact text from `docs/legal-questions.md` question 24 |
| q25 yes | 19:47:26 | Governed by California law, disputes heard in California courts |
| q30 yes | 19:47:27 | Reply within one month; appeal process as drafted |
| q6 yes | 19:47:27 | Sign-in records may include IP address and browser, kept for Supabase's log period, not removed with the account |
| q7 yes | 19:47:27 | Keep the Google profile picture wording (link received, never shown or used) |
| q8 yes | 19:47:27 | Leave out any encryption-at-rest claim |
| q15 yes | 19:47:27 | Analytics deletion requests answered "not linked to you, nothing to delete" |
| q16 yes | 19:47:28 | Server log deletion: we ask Vercel support |
| q17 yes | 19:47:28 | "The site is served over HTTPS, and plain HTTP redirects to it." |
| q19 yes | 19:47:28 | Supplement Check submissions deleted once handled and on request |
| q20 yes | 19:47:28 | "Error reports: deleted once the error hasn't happened for 30 days." |
| q26 yes | 19:47:29 | Rely on the Standard Contractual Clauses in processors' data processing agreements |
| q27 yes | 19:47:29 | Only Supabase and Vercel listed as handling health data under contract; push services moved out of that line |
| q1 yes | 19:47:29 | All three pages take effect the day accounts open to everyone |
| t_consent yes | 19:47:29 | Consent sheet text approved as written |
| t_photo yes | 19:47:29 | First-photo notice (10-minute links) approved |
| t_delete yes | 19:47:30 | Delete-account screen approved |
| final yes | 19:57:31 | Approve the privacy policy, terms and health-data page with these answers, as his own sign-off with no lawyer |

### Data Processing Agreements (G4)

The saved copies are kept by Tony offline.

| Processor | Agreement | Recorded |
|---|---|---|
| Supabase | Supabase's DPA, incorporated into its Terms of Service (no separate signature) | accepted, marked done on the sign-off page at 19:51:35 |
| Vercel | Vercel's DPA, incorporated into Vercel's terms | accepted, marked done on the sign-off page at 19:52:04 |
| PostHog | PostHog DPA, generated in PostHog > Legal documents and signed through PandaDoc | accepted, marked done on the sign-off page at 19:55:22 |
| Google | Google Cloud Data Processing Addendum, incorporated into the Cloud terms | accepted, marked done on the sign-off page at 19:56:40 |
| Postmark | Postmark DPA | accepted, marked done on the sign-off page at 19:57:28 |
