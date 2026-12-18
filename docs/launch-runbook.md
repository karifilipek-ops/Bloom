# Bodymath members launch runbook

The one runbook for turning members on for the public. Every step carries its checklist ID and a pass/fail check.
Phases follow the launch steps (L-numbers). Phases without content yet are written by the parts that own them.

## Phase 0: Gates (L6)

## Phase 1

## Phase 2

## Phase 3: Production database (L7)

## Phase 4: Production Auth settings (L8)

### Auth hardening (S5, S6; P8)

Supabase Dashboard, **production** project (apply the same values on staging). Tick each line and keep a screenshot.

| Check | Where | Value | Pass |
|---|---|---|---|
| S4 | Authentication > Emails | Email OTP expiry **600** seconds | Dashboard shows 600 |
| S4 | Authentication > Emails | Email OTP length **6** | Dashboard shows 6 |
| S5 | Authentication > Rate Limits | "Rate limit for sending emails": **1,000 per hour** (D12 default A), keeping the **60-second** per-address interval | Dashboard shows 1,000/hour and 60 s |
| S5 | Authentication > Rate Limits | "Rate limit for token verifications": the default or lower | Dashboard value is at or below the default |
| S6 | Authentication > Emails (or Sign In / Providers > Email) | "Secure email change" **on** | Toggle is on |
| S6 | Authentication > Sessions (JWT settings) | JWT expiry **3600** seconds (the default) | Dashboard shows 3600 |
| S6 | Authentication > Attack Protection | CAPTCHA **off** (D13 default A). Turn it on only if abuse appears; Turnstile would first need a privacy policy update | Toggle is off, or on with the privacy update recorded |

Pass for the section: every row matches (screenshot or ticks recorded here). This unblocks P8.

### Sign-up policy (D8; P2)

- Decision: **public launch = open sign-up (D8-A); the invite gate stays staging-only (X5a overlay).**
- Kill switch: Supabase Dashboard > Authentication > Sign In / Providers > **'Allow new users to sign up' OFF**. Existing users keep signing in and keep their data; new sign-ups see the paused copy.
- Turning it back on: the same toggle ON.
- Practice it on staging first (S11). Pass: with the toggle off, a brand-new Google account and a new email both show the paused copy, an existing account still signs in, and sign-ups work again once it is back on.

## Phase 5

## Phase 6

## Phase 7: The launch PR (L11)

## Phase 8: Live checks (L12)

## Phase 9

## Rollback

- Stop new sign-ups without touching existing accounts: use the kill switch in [Sign-up policy](#sign-up-policy-d8-p2).
