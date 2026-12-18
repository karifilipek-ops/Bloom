# Launch runbook: Phase 4 (Auth), P1 sign-in steps

Fragment for `docs/launch-runbook.md` (merged into its Phase 4 by the lead). Each step names its checklist ID and a
pass/fail check. Do every Supabase step on **staging first**, then production. Nothing here is done by the session.

| ID | Step | Pass check |
|---|---|---|
| S1 | Choose an SMTP provider (Postmark or Resend), on a paid plan whose daily quota is above 24 x the D12 hourly rate or the expected daily sign-ups, whichever is smaller. Accept its DPA. | The plan, daily quota and monthly cost are sent to the session for `docs/data-inventory.md`. |
| S2 | Add bodymath.io and sender `no-reply@bodymath.io` in the provider; copy its SPF, DKIM and DMARC records into DNS. | The provider shows the domain "verified"; a received code email shows `DMARC: PASS` in Gmail's "Show original". |
| S3 | Supabase > Authentication > Emails > SMTP Settings, on staging AND production: custom SMTP on, sender `no-reply@bodymath.io`, name `Bodymath`, the provider's host, port, user and password. | S4's test passes on both projects. |
| S4 | Supabase > Authentication > Emails > Templates, on staging AND production: paste `supabase/production/email-templates/confirm-signup.html` into "Confirm signup" and `magic-link.html` into "Magic Link" (subject from each file's top comment). Set email OTP expiry to 600 s and OTP length to 6. | A brand-new address AND an existing address each get a 6-digit code with no link, in the inbox (not spam), within 60 s, at Gmail, iCloud and Outlook. |
| S5 | Supabase > Authentication > Rate Limits (production, same on staging): "Rate limit for sending emails" = the D12 answer (default 1,000 per hour); keep the 60 s per-address interval; token verifications at the default or lower. | The dashboard shows these values (screenshot in the runbook). |
| S6 | Production Auth hardening: "Secure email change" on, JWT expiry 3600 s, CAPTCHA per D13 (default off). | Each matches this tick list (screenshot). |
| S7 | Google Cloud Console > APIs & Services: consent screen app name **Bodymath**, logo, authorized domain bodymath.io, privacy URL https://www.bodymath.io/privacy/ and terms URL https://www.bodymath.io/terms/; publishing status **In production**; the site's OAuth client has redirect URI `https://ibuoklisbfeomrtjedui.supabase.co/auth/v1/callback` and JavaScript origin `https://www.bodymath.io`. Submit brand verification once the early privacy PR (L3) is live. | After launch, a Google account NOT on the test-user list signs in on https://www.bodymath.io and the account chooser says "Bodymath", not the supabase.co address. |
| S8 | Supabase > Authentication > URL Configuration. Production: Site URL `https://www.bodymath.io`; Redirect URLs exactly `https://www.bodymath.io/**` and `https://bodymath.io/**` (remove the vercel.app alias, localhost and preview wildcards). Staging: the preview host pattern. | Production lists only those two redirect URLs; staging sign-in works from the preview URL; after launch, sign-in started on https://bodymath.io/protein-calculator-1/ ends signed in on www with the result saved. |
| T1 | Before the production flip, on a staging preview URL with S3 and S4 done on staging: iPhone Safari (Google), Instagram on iOS (email code), Android Chrome (Google), TikTok on Android (email code): calculate, Save, sign in. | Google is hidden inside Instagram and TikTok; the code arrives within 60 s; switching to Mail and back keeps the code screen; the saved result appears on /profile/. |
| T8 | Right after the flip (part of L12): repeat T1 on https://www.bodymath.io with one in-app browser and one normal browser. | Same as T1, on production. |

Order: S1, S2, then S3 and S4 on staging, then T1, then S3 to S8 on production before L11, then T8 within 15 minutes of L11.
The Habits gate switches to the same email codes (BMAuth.emailCode) only after S3 and S4 pass on staging.
