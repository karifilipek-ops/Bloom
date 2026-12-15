# Members beta: invite-only (test project only)

`008_member_invites.sql` makes Profile and Weight invite-only on the **test** Supabase project (`bodymath-test`).
`008_member_invites_down.sql` undoes it exactly. Neither ever runs on the production project; 008 stops by itself if
it sees a production-like database.

What it does
- `member_invites`: the invitation list, by email. Only you (SQL editor) can add or revoke. The site can't read it.
- Every private member table (profiles, weight log, saved results, measurements, progress photos) gets a "members only"
  rule on top of the existing "own rows only" rule. The database checks it on every request, so revoking works at once,
  even for someone already signed in.
- Existing Habits testers count as members (their four tabs keep working). An invitation never adds anyone to Habits.
- Signed out, and signed in without an invitation: every calculator stays free; nothing private can be read or saved.

Tested on throwaway local databases: `node tests/members/db.test.js` (48 checks), and in the browser against a
stand-in with the same rules: `node tests/members-access.browser.js` (31 checks).

## Turn it on (about 5 minutes, on a computer)
1. Go to supabase.com and open the **bodymath-test** project. Check the project name at the top says **bodymath-test**.
2. Left sidebar: **SQL Editor** (the `>_` icon), then **+ New query**.
3. Open `supabase/staging/members/008_member_invites.sql` on GitHub (branch `claude/gallant-sagan-rn0rsd`), click
   **Copy raw file**, paste it into the editor, click **Run**. Expected: "Success. No rows returned".
4. Invite yourself (and only who you choose) in a new query, one line per person, then **Run**:
   `select public.member_invite('you@example.com');`
5. Vercel → the **trainbloom-calculators** project → **Settings** → **Environment Variables** → **Add Environment
   Variable**: Key `HABITS_MEMBERS_RULE`, Value `required`, Environments **Preview** only. **Save**, then redeploy the
   branch (Deployments → the latest `claude/gallant-sagan-rn0rsd` build → **⋯** → **Redeploy**).
   This tells the site the rule is installed, so it never falls back to the open preview behaviour (see below).
6. Done. Anyone signed in on the test site without an invitation now sees "Members beta: invite-only".

Revoke someone: `select public.member_revoke('them@example.com');`  (their data stays; inviting again restores access)
See the list: `select * from public.member_invites order by invited_at;`

## If the membership check fails
The database is the real gate: every private read and write runs the "members only" rule itself, so nothing on
the site can let an uninvited account in. The site's own check (`member_me()`) only picks which screen to show.
- **The check errors or can't be reached** (network, timeout, a 5xx): Profile and Weight say "We couldn't check your
  account just now" with **Try again**, show no data and no tabs, and read nothing. Calculators keep working; their save
  card says it couldn't check and sends nothing until a retry succeeds. Nothing is cached from a failed check.
- **The check function doesn't exist on the project**:
  - before 008 (today's preview): treated as "member", so the preview works as it does now; the database has no invite
    rule either, so this changes nothing about who can read what;
  - after 008 with `HABITS_MEMBERS_RULE=required` (step 5): treated as a failed check (closed), as above.
- **Removing the rule by accident**: the database refuses to drop `is_member()` while the "members only" rules use it
  ("cannot drop function is_member() because other objects depend on it"). Only the undo file removes them together.
- Signed out: no member data is ever requested.

## Undo (rollback)
Same steps as above with `008_member_invites_down.sql`, then delete the `HABITS_MEMBERS_RULE` variable in Vercel and
redeploy. Every table is back to exactly how it was before 008; the
invitation list is deleted (run `select * from public.member_invites;` first if you want a copy).

## Real Google sign-in on the test project (needed for the real sign-in checks)
Today the test site signs in with an emailed link only. To test "Continue with Google" for real:
1. console.cloud.google.com → pick (or create) a project → **APIs & Services** → **Credentials** →
   **+ Create credentials** → **OAuth client ID** → Application type **Web application**, name `bodymath-test`.
2. Under **Authorized redirect URIs** click **+ Add URI** and paste:
   `https://ybhxqpeylfomfprdbkud.supabase.co/auth/v1/callback`  → **Create**. Keep the window with the Client ID and
   Client secret open.
3. supabase.com → **bodymath-test** → **Authentication** (person-with-lock icon) → **Sign In / Providers** → **Google**:
   switch it on, paste the Client ID and Client secret, **Save**. (Type the secret into Supabase yourself; never send it.)
4. Same Authentication menu → **URL Configuration**: the branch address
   `https://trainbloom-calculators-git-claude-gallant-sag-0b3b56-bloom-f5b2.vercel.app/**` should already be in
   Redirect URLs from the earlier setup. If not, **Add URL**, paste it, **Save URLs**.
5. If the Google screen says the app is in "Testing", add the Google accounts you'll test with under
   **OAuth consent screen** → **Test users**.

Rollback for Google: switch the Google provider off in step 3.
