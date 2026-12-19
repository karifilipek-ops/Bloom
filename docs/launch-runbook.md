# Launch runbook

The one runbook for the members launch (phases, checklist IDs, pass/fail checks and rollback). Each area adds its own
section here; this file is not deployed (`docs/` is in `.vercelignore`). Every production step needs Tony's explicit
"go" in chat first (CLAUDE.md).

## Habits rollout

Who may use Habits is decided by the database, `habit_config.mode`: `off` (nobody), `testers` (the accounts in
`habit_testers`), `members`, `everyone`. Signed-out visitors learn only the mode, through `habit_status()`. The server
switch `HABITS_MODE` (Vercel env: `off`, `staging`, `live`) only says the server side is configured; it never opens
Habits on its own. Decided defaults: testers for about a week, then everyone (D9-A); push reminders built but off on
production (D10-A, Track A: never set `HABITS_PUSH_ENABLED`, VAPID or dispatch variables); the app is named
"Bodymath Habits" / "Habits" and stays noindex (D44).

Run the steps in this order. Each one has a pass check; stop at the first one that fails.

1. **X2 merge.** The X2 branch (fonts and shared fixes) is merged into the working branch.
   Pass: the working branch contains the X2 merge commit and CI is green.

2. **Staging marker and setup (S9).** In the staging SQL editor, run the S9 marker SQL, then the regenerated
   `supabase/staging/setup-all.sql`.
   Pass: `select name from bm_private.environment` returns `staging` and `select mode from habit_config` returns
   `testers`.

3. **Enable pg_cron on production.** Supabase dashboard, production project, Database, Extensions: turn on `pg_cron`.
   Pass: `select extname from pg_extension where extname = 'pg_cron'` returns one row.

4. **Production migrations, then the production marker (L7).** Run `supabase db push` for production (or paste the
   files in `supabase/migrations/` in filename order). The Habits files are 20261220000500_habits_access.sql through
   20261220000900_habits_ops.sql; they start Habits with the database mode `off`. Right after the migrations, insert the
   production marker: `insert into bm_private.environment values (true,'production');`, then run
   `supabase/ops/ops_cron_enable.sql`.
   Pass: `select count(*) from pg_tables where tablename like 'habit%'` is at least 12; `select mode from habit_config`
   returns `off`; `select name from bm_private.environment` returns `production`;
   `select to_regprocedure('public.is_member_id(uuid)') is not null` is true;
   `select has_function_privilege('authenticated','public.habit_access_ok_id(uuid)','execute')` is false.

5. **Vercel Production environment (L8).** Set `HABITS_MODE=live`, the production project's `SUPABASE_URL`
   (https://ibuoklisbfeomrtjedui.supabase.co), `SUPABASE_PUBLISHABLE_KEY` and `SUPABASE_SECRET_KEY` (the shared names;
   never set the legacy `HABITS_SUPABASE_*` names on Production), and `OPS_HEALTH_SECRET`. Keep `HABITS_MODE=staging`
   on Preview.
   Pass: the Production environment lists exactly these values and no `HABITS_PUSH_ENABLED`.

6. **Launch deploy, with the database mode still `off`.** The deploy that removes the six `/habits` redirects from
   `vercel.json` (flip `LAUNCHED` to `true` in `tests/habits/vercel-config.test.js` in the same change), keeps the
   `/habits/demo` redirects and the `/habits` no-store and noindex headers, and sets `window.BM_XP_ON = true`. Needs
   deploy approval.
   Pass, checked BOTH signed out (a private window) AND signed in as a member:
   - https://bodymath.io/habits/ returns 200 and shows "Habits isn’t available right now." (signed out: no sign-in
     form);
   - https://bodymath.io/habits/demo/ redirects to /habits/;
   - the signed-in member sees no Habits tab.

7. **Production API checks (L12).** `GET https://bodymath.io/api/habits/env` returns `enabled:true, live:true` and no
   project URL or key. `curl -H 'Authorization: Bearer <OPS_HEALTH_SECRET>' https://www.bodymath.io/api/health`
   returns `habits.projectRef` `ibuoklisbfeomrtjedui`, `habits.environment` `production` and `habits.mode` `off`; then
   run the ops-watch simulate alert test (`/api/health?simulate=fail` answers 503).
   Pass: all three answers match.

8. **Testers (L10).** Enroll two testers and open the testers stage (a database change, no deploy):
   `select public.habit_enroll_tester('<email A>'), public.habit_enroll_tester('<email B>');` then
   `update habit_config set mode='testers';`.
   Pass, checked signed out AND signed in:
   - signed out (a private window), /habits/ shows "Habits is open to a small group of testers right now. Sign in if
     you’re one of them.";
   - signed in as a non-tester, /habits/ shows "Habits isn’t on for this account yet. It’s open to a small group of
     testers right now." and there is no Habits tab;
   - the real-phone smoke test with a tester account on bodymath.io: sign in, create "Take creatine", tick, Undo,
     check Progress; no "Test" text anywhere; /habits/demo/ redirects to /habits/;
   - the RLS probe (`node tools/habits-rls-probe.mjs` with two tester tokens) ends with `ALL DENIED`;
   - the 1,500-row staging check passes;
   - `select count(*) from habit_testers` returns 2.

9. **Privacy and legal sign-off.** The Habits privacy text is approved (H10/X6). If the approved text isn't live
   yet, deploy it first (deploy approval).
   Pass: the sign-off is recorded in `docs/legal-signoff.md` and the live privacy page has the Habits paragraph.

10. **Everyone (L14).** `update habit_config set mode='everyone';` This is a database change only: no deploy.
    Pass: `select mode from habit_config` returns `everyone`; a private window shows "Sign in to track your habits.
    It’s free."; a member who is not a tester sees the Habits tab within 5 minutes.

### Kill switch

`update habit_config set mode='off';` No deploy. Any page load more than 5 minutes later, or in a new tab, shows no
Habits tab (the client remembers a yes for at most 5 minutes and never remembers a no), and /habits/ says "Habits isn’t
available right now." on its next load, signed in or out. To take the server side down as well, set `HABITS_MODE=off`
on Production and redeploy: every /api/habits/* answer is then 404.
