# Legal sign-off

**DRAFT: not signed until Tony replies yes.**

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
| self-approved by Tony (no lawyer, decided 2026-12-20) | <date Tony says yes> | 2027-01-a | /privacy/ (the rewrite in `docs/drafts/privacy.html`), /terms/, /consumer-health-data/ | Every `health: yes` row counts as consumer health data and sits behind the same consent: saved calculator results, weight goal, weigh-ins, body measurements, progress photo sessions, progress photos and their files, and habits. Saved calculator results and weight goals are included on purpose: it's the cautious reading of Washington's My Health My Data Act, and it's how the site is already built (the database refuses to store them without consent). Nothing is left out. The answers behind this row are in `docs/legal-questions.md`. | no (set them once the pages are live) |
