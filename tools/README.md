# tools/

Internal tools. Not part of the website: `.vercelignore` keeps this whole folder out of every deploy.

## Habits RLS probe (`habits-rls-probe.mjs`)

Checks, against a real Supabase project, that one account can't read or change another account's Habits data
through the public API, and that a signed-out visitor learns nothing except the Habits mode. Run it after each
production migration of the Habits database (and whenever the access model changes).

### What you need

- Node 20 or newer, and a checkout of this repo.
- Two **test** accounts, A and B, both enrolled in Habits (mode `testers` with both on the list, or any mode that lets
  both in). B has at least one habit with at least one check-in. A has opened Habits once (so A's time zone is saved).
  If the database ever leaked, the probe's writes would land on B, so never use a real person's account.
- The project URL and its **publishable** key (Supabase -> Project Settings -> API Keys). Never the secret key.

### Copy the two tokens

1. Open two browser profiles (or one normal and one private window). Sign in to the site as A in one and as B in
   the other.
2. In each: DevTools -> Application -> Local Storage -> the site's origin -> key
   `sb-ibuoklisbfeomrtjedui-auth-token` (production; on staging the key has the staging project's ref instead).
3. Its value is JSON. Copy the `access_token` field only (a long string starting `eyJ`). Tokens expire after about an
   hour: if the probe says a token was rejected, copy a fresh one.

### Run it

Tokens go in environment variables only. The probe takes no arguments and writes nothing to disk. Paste the
tokens at the prompts so they don't end up in your shell history:

```bash
read -rs TOKEN_A; read -rs TOKEN_B; export TOKEN_A TOKEN_B
SUPABASE_URL=https://ibuoklisbfeomrtjedui.supabase.co SUPABASE_PUBLISHABLE_KEY=sb_publishable_... \
  node tools/habits-rls-probe.mjs; echo "exit $?"
unset TOKEN_A TOKEN_B
```

It prints one line per attempt, then a single verdict line:

| Last line | Exit | Meaning |
|---|---|---|
| `ALL DENIED` | 0 | Pass. Every attempt returned permission denied ('habit not found' for B's habit) or, on the tables clients may read, 0 rows; and `habit_status()` returned only `{mode}`. |
| `LEAK <attempt> ...` | 1 | Fail. Something was readable or callable that shouldn't be. Stop and report the full output. |
| `unknown function <name>: the probe is out of date` | 2 | Not a pass. A function was renamed or isn't on this project; the probe needs updating. |
| `probe not run: ...` | 2 | Setup problem (missing variable, expired token, B has no habits, A has no Habits access). Fix it and run again. |

What it tries, as A and with no token: every `habit_*` table filtered to B's rows, every client function that takes a
habit id called with B's habit, and the internal functions (every server-side function that takes a user id, such as
`habit_rate`, `habit_access_ok_id`, `habit_log_max_for`, `habit_xp_sync` and `habit_xp_log_max`, plus
`habit_ops_status`), which no client may call. Tables clients have no access to at all (devices, the dispatch queue,
receipts, rate counters, config, the tester list, the XP policy and accounts, and the launch-stats view) must refuse
the request outright; 0 rows is not enough there. B's own `habit_devices` select must be refused too. `tests/habits/rls-probe.test.mjs` checks the probe against a
fake, and checks every function name and argument it uses against `supabase/migrations/`.

## Progress photos probe (`photos/rls-probe.mjs`)

Checks, against the **staging** Supabase project, that each account reaches only its own progress photos (rows and
files), that a signed-out visitor can't call the photo functions, and that a revoked account loses access to its own
photos. It creates its own throwaway accounts (`probe-a-<random>@example.invalid`, `probe-b-...`, random passwords
held in memory only) and always deletes them and their files at the end, even when a check fails or the run stops.

It refuses the production project (checked on the parsed host, so `%`-encoded, fullwidth, uppercase and trailing-dot
spellings are refused too, in `SUPABASE_URL` and in `--allow-host`), and any URL that isn't `https://<ref>.supabase.co`
(pass `--allow-host <host>` only for a local Supabase stack). It needs the Email provider on in staging (Authentication > Sign In / Providers >
Email), because it signs its accounts in with a password; with it off it prints a FAIL before creating anything.

### Run it

It needs both staging keys: `SUPABASE_SECRET_KEY` (to create and delete the throwaway accounts) and
`SUPABASE_PUBLISHABLE_KEY` (to sign them in and to call as a signed-out visitor, as the site does). Without either it
prints `probe not run` and exits 2. Keys go in environment variables only; paste the secret at a prompt so it stays out
of your shell history:

```bash
read -rs SUPABASE_SECRET_KEY; export SUPABASE_SECRET_KEY
SUPABASE_URL=https://<staging ref>.supabase.co SUPABASE_PUBLISHABLE_KEY=sb_publishable_... \
  node tools/photos/rls-probe.mjs; echo "exit $?"
```

Pass: every check line starts with `PASS`, the last line is `cleaned up`, and the exit code is 0. A `FAIL` line (exit 1)
means stop and report the full output. Only an explicit denial passes: a signed-out call must be refused with `42501`
(a `28000 sign in first` answer means the function ran), and a 5xx, 429, HTML page or network error is
`FAIL ... (inconclusive (<status>))`: run it again later, and report it if it repeats. Before B's attempts, A lists,
signs and downloads its own file (`(control)` lines), and B does the same before the revoke; a failed control stops the
run as `inconclusive`, because the denials would prove nothing. `CLEANUP FAILED: <user ids or emails>` means delete
those users (and their folders in Storage > progress-photos) by hand in the staging dashboard; an email there is an
account whose create answer was lost and which the probe couldn't find again. `probe not run: ...` (exit 2) is a setup
problem.

### Account deletion check (`--delete-check`)

Checks a preview deployment's `POST /api/account/delete` end to end: it creates one invited account C with 2 photos
(4 files), calls the endpoint with C's token, then checks with the service role that the files, every photo,
measurement and consent row, and the Auth user are gone.

```bash
read -rs SUPABASE_SECRET_KEY; read -rs VERCEL_BYPASS; export SUPABASE_SECRET_KEY VERCEL_BYPASS
SUPABASE_URL=https://<staging ref>.supabase.co SUPABASE_PUBLISHABLE_KEY=sb_publishable_... \
  PREVIEW_URL=https://<preview>.vercel.app node tools/photos/rls-probe.mjs --delete-check; echo "exit $?"
```

`VERCEL_BYPASS` is the project's Protection Bypass for Automation secret (leave it empty when Deployment Protection
is off). Pass: `PASS removed 4 files`, `PASS no rows for C`, `PASS auth user gone`, and the last line `cleaned up`. If
the preview answers with an HTML page, the probe FAILs naming Vercel Deployment Protection. `PREVIEW_URL` may not be
the production site (`bodymath.io`, `www.bodymath.io` or `trainbloom-calculators.vercel.app`, however spelled). `tests/rls-probe.test.mjs`
checks the probe against an in-memory Supabase.
## Production schema fixture (`normalize-prod-schema.mjs`)

Turns Tony's raw public-schema dump (`pg_dump --schema-only --schema=public`, checklist S17) into
`tests/fixtures/prod-schema.sql`, which `tests/migrations.test.js` case (2) and the launch rehearsal restore:
`node tools/normalize-prod-schema.mjs raw.sql`. It rewrites `CREATE SCHEMA public;` to `IF NOT EXISTS`, drops
`COMMENT ON SCHEMA public`, the `\restrict`/`\unrestrict` lines and every statement naming a Supabase-only role, and
prints a count per rule. It refuses (exit 1, nothing written) a dump with data (INSERT/COPY) or the auth or storage
schema. The raw dump never enters the repo. Tested by `tests/normalize-prod-schema.test.js`.

## Production check allowlist (`sync-verify-allowlist.mjs`)

`supabase/ops/verify_production.sql` compares the functions anon and authenticated may call with allowlists. SQL
can't read files, so the lists are written into the file, one signature per line in the canonical regprocedure
spelling, between `-- BEGIN client_functions` / `-- END client_functions` (authenticated), `-- BEGIN anon_functions`
(anon) and `-- BEGIN staging_functions` (added on staging), generated from their one source (decision C12): the
closing grants block of `supabase/migrations/20261220000900_habits_ops.sql` (client and anon lists) plus the `grant
execute ... to authenticated` statements in `supabase/migrations` and the staging overlay. After changing any of
those, run `node tools/sync-verify-allowlist.mjs`; `--check` (run by `tests/ci/static.sh`) fails when a block is stale
and names what differs; `--json` prints the source lists, the generated blocks and the blocks as the file holds them.
