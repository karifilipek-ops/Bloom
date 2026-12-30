# Members beta: invite-only (test project only)

The staging gate, `010_staging_gate.sql`, makes Profile and Weight invite-only on the **test** Supabase project
(`bodymath-test`). It is part of `supabase/staging/setup-all.sql` (it replaces the old 008 and 009 files, which are
gone: never run them again). `010_staging_gate_down.sql` undoes it exactly. Every file here runs only on a project
marked 'staging' (see `supabase/staging/README.md`) and stops with nothing changed anywhere else.

What it does
- `member_invites`: the invitation list, by email. Only you (SQL editor) can add or revoke. The site can't read it.
- Every private member table (profiles, weight log, saved results, measurements, progress photos) gets a "members only"
  rule on top of the existing "own rows only" rule. The database checks it on every request, so revoking works at once,
  even for someone already signed in.
- Existing Habits testers count as members (their four tabs keep working). An invitation never adds anyone to Habits.
- Signed out, and signed in without an invitation: every calculator stays free; nothing private can be read or saved.
- Deleting an account by any route (Settings > Delete account, or Authentication > Users > Delete user) also removes
  its invitation.
- `is_member_id()` gets the invitation rule (the production migration says "every account is a member"); the undo file
  gives the production rule back.

Files in this folder
- `010_preflight.sql`: read-only checks to run **before** the gate. One SELECT over table definitions and security
  settings; it changes nothing, reads no one's rows and shows no secrets.
- `010_staging_gate.sql`: turns the rule on. One transaction (all of it or none of it). It stops with nothing changed
  on a project not marked 'staging', or on a project missing the member tables. You normally run it as part of
  `setup-all.sql`.
- `010_staging_gate_down.sql`: turns it off again. One transaction, with the same guard.

Tested on throwaway local databases: `node tests/members/db.test.js` (invites, ownership, revocation, testers, the
invite-cleanup trigger, the preflight on good and deliberately broken projects, the guards, and a forced failure
part-way through each file leaving nothing changed). In the browser against a stand-in with the same rules:
`node tests/members-access.browser.js` (31 checks).

## Who does what
| Step | Who |
|---|---|
| Write and test the SQL, guards, preflight and this guide; keep the site code ready | Done (Claude, locally) |
| Anything in Supabase, Vercel or Google: running SQL, inviting, settings, redeploying | **You** (Claude has no access, by design) |
| Signing in with real accounts, testing on your iPhone and an Android phone | **You** |
| Reading your screenshots or the preflight output and telling you what to do next | Claude |

Time, realistically: parts 1 to 5 about 20 to 30 minutes; Google sign-in (part 6), if you need it, 30 to 45
minutes; the test checklist (parts 7 and 8) about 1.5 to 2 hours across computer and phones.

## Part 1: confirm you're in the test project (2 minutes)
1. Go to supabase.com and sign in.
2. Top-left bar: click the project name (next to the small cube icon) and pick **bodymath-test**.
3. Check both: the top bar says **bodymath-test**, and your browser address contains `ybhxqpeylfomfprdbkud`.
   If it says **bodymath** (no "-test") or the address has `ibuoklisbfeomrtjedui`, that's production: stop and switch.
4. If the project isn't marked 'staging' yet, do the one-time marker step first (`supabase/staging/README.md`, steps
   1 to 3). Until then the preflight below stops with "UNMARKED existing database" and changes nothing.

## Part 2: run the read-only preflight (5 minutes)
1. Left sidebar: click the `>_` icon (**SQL Editor**). In the panel next to it, click **+** then **Create a new snippet**
   (or **+ New query**, depending on your screen).
2. Open `supabase/staging/overlay/010_preflight.sql` on GitHub (branch `claude/gallant-sagan-rn0rsd`), click the
   **Copy raw file** icon (two overlapping squares, top right of the file), paste into the editor.
3. Check the top bar still says **bodymath-test**, then click **Run** (bottom right).
4. The **Results** tab shows about 48 rows with three columns: `result`, `area`, `detail`.
   - Expected: every `result` is **OK**, **SKIP** or **INFO**, and the second row says "Staging gate not applied yet."
     (After a `setup-all.sql` run it says "already applied": that's expected too.)
   - Any **STOP** or **FAIL**: don't continue. Screenshot the results and send them to Claude.

## Part 3: apply the staging gate (3 minutes)
1. In the SQL Editor, start another new query (same as Part 2, step 1).
2. Copy `supabase/staging/setup-all.sql` from GitHub the same way (it includes the gate), paste, check
   **bodymath-test**, click **Run**.
3. Expected: "Success. No rows returned". Anything in red: screenshot it and stop. The gate is one transaction, so
   an error in it means the gate changed nothing.
4. Run the preflight (Part 2) once more. The second row should now say "The staging gate is already applied", with still no STOP
   or FAIL.

## Part 4: invite your own test accounts (3 minutes)
You need two addresses you control that are **not** on the Habits list:
- **Account A, invited**, for example your second Gmail.
- **Account B, not invited**: a third address. Never run `member_invite` for it.

Your own Supabase email is already a Habits tester, so it counts as a member without an invitation. Keep it for the
Habits checks; don't use it as A or B.

New query, replace the address, **Run**:
```
select public.member_invite('account-a@example.com');
```
Check it (shows emails only, no data):
```
select * from public.member_invites order by invited_at;
```

## Part 5: set HABITS_MEMBERS_RULE on the preview and redeploy (10 minutes)
1. vercel.com → the **trainbloom-calculators** project → **Settings** (top tabs) → **Environment Variables** (left menu).
2. Click **Add Environment Variable** (white button, top right of the list).
3. Fill in, in this order, then click **Save** right away (the form has frozen before when left open):
   - **Key**: `HABITS_MEMBERS_RULE`
   - **Value**: `required`
   - **Environments**: click the box (it says **Production**), click the row **Environments ›**, untick
     **Production**, tick **Preview**. Leave Development unticked.
   - You can't pick the single branch (that list didn't respond last time). Preview-wide is still limited to this
     branch: the setting is only read on hosts listed in `HABITS_ALLOWED_HOSTS`, which is only this branch's address.
     Production never reads it.
4. Redeploy: top tabs → **Deployments**. Find the newest row whose branch reads `claude/gallant-sagan-rn0rsd`. Click
   the **⋯** at the right end of that row → **Redeploy** → in the dialog, click **Redeploy**. Wait until it shows
   **Ready** (2 to 3 minutes).
5. Check: open
   `https://trainbloom-calculators-git-claude-gallant-sag-0b3b56-bloom-f5b2.vercel.app/api/habits/env` in your
   browser. The text should end with `"membersRule":true};`. If it says `false`, the redeploy didn't pick it up: repeat
   step 4.

## Part 6: how each account signs in
- **Emailed link (no setup)**: on the test site's `/habits/` page, type the email, click **Email me a sign-in code**,
  then click **Sign in** in the email, in the same browser. This signs you in on the whole test site. Supabase's
  built-in email only sends to members of your Supabase organization and only a few emails per hour, so in practice it
  works for your Supabase email only.
- **Google (for accounts A and B)**: needs the one-time setup in "Real Google sign-in on the test project" below. Then
  use **Continue with Google** in the sign-in sheet (the **sign in** button at the foot of any page, under Tiny).
- If you'd rather not set up Google: send Claude a note and we'll pick another way. Don't invite anyone else to your
  Supabase organization for this.

## Part 7: test checklist on a computer (about 1 hour)
Use the preview address above. A private/incognito window per account avoids mixing sessions.

**Account A (invited, not Habits)**
1. Sign in. Expected: Profile, Weight and Calculators tabs; no Habits tab.
2. Open TDEE, fill it in, **Calculate**, then **Save ▸** under "Save as your calorie goal?". Expected: one
   confirmation ("Saved ✓"); Profile shows the new calorie goal.
3. Protein: calculate and save. A newer result replaces the older one on Profile.
4. Weight tab: log a weigh-in for today, then edit it (tap it in the logbook), then add a past date. The chart and
   logbook match after a reload.
5. Profile: change your name, reload. It stays.

**Account B (not invited)**
6. Sign in. Expected: Profile and Weight show "Members beta: invite-only", with no data and no tabs.
7. Any calculator: **Calculate** works; the save card says saving is part of the invite-only beta, and nothing is saved.

**Switching accounts in one browser**
8. Signed in as A: Profile → gear icon (Settings) → **Sign out**. Sign in as B. Expected: none of A's data appears,
   only the invite-only screen. B signs out from the round letter button at the top right of the page → **Sign out**
   (the invite-only screen has no Settings). Sign back in as A: A's data is all there.

**Revoking while signed in**
9. Keep A signed in. In Supabase, run `select public.member_revoke('account-a@example.com');`.
10. Back on the site, reload Profile. Expected: the invite-only screen. Weight shows the same. A's data still exists
    (step 12 brings it back).
11. Status check in Supabase (shows access flags only, no data):
    `select public.member_access_status('account-a@example.com');` Expected: `"invited": false`, `"revoked": true`,
    `"profile_and_weight_access": false`.
12. Restore: `select public.member_invite('account-a@example.com');`, reload: A's data is back.

**Sign-out and deletion (last, because deletion is permanent)**
13. Sign out as A: you land signed out, and Profile and Weight no longer show A's data. Also press the browser's Back
    button a few times: A's data shouldn't reappear. If it does, screenshot it for Claude.
14. Deletion, with account A at the very end: sign in as A → Profile → gear icon → **Delete account** → follow the
    confirmation. Expected: you're signed out, and signing in again starts an empty profile. In Supabase,
    **Authentication** (person-with-lock icon) → **Users**: A's old account is gone. A's invitation row is gone too
    (deleting an account removes its invitation), so invite them again if they should come back. Uninvited accounts can't reach Settings in the beta, so they
    can't delete from the site; remove them in **Authentication → Users** (the **⋯** on their row → **Delete user**).

## Part 8: real phones (30 to 45 minutes)
Do this before the deletion step in Part 7 (or with a fresh invited account afterwards). On an **iPhone in Safari**
and an **Android phone in Chrome**, signed in as account A (Google sign-in), repeat Part 7 steps 1 to 5, and check:
- The bottom tab bar sits above the home indicator / gesture bar, and nothing scrolls sideways.
- Switching tabs glides; the weight chart grows once; the log sheet opens and closes cleanly; the keyboard doesn't
  cover the weight box.
- "Today's habits" fits on one line (your own Supabase account, the Habits tester, on the iPhone).
- Sign out works, and reopening the preview link afterwards shows you signed out.
If the preview link won't open on the phone, sign in to vercel.com in that phone's browser first (preview links are
protected).
Send Claude screenshots of anything that looks off, with the phone model.

## Habits testers who are also invited, and removing someone completely
Tested (`tests/members/db.test.js`):
- A Habits tester who is also invited: `member_access_status` shows both.
- Revoking that person's invitation does **not** remove access: they are still a Habits tester, and testers count as
  members, so Profile, Weight and Habits all keep working. The status shows `"revoked": true` but
  `"habits_tester": true` and access kept.
- Removing them from the Habits list too (`habit_remove_tester`) removes all access at once: they read nothing in
  Profile, Weight or Habits. Their data is kept (nothing deleted).
- Re-adding either one (`member_invite` or `habit_enroll_tester`) restores access with their data intact.

To fully remove someone's access without deleting their data, run both in one query:
```
select public.member_revoke('them@example.com');
select public.habit_remove_tester('them@example.com');
```
Then check: `select public.member_access_status('them@example.com');` → `profile_and_weight_access` and
`habits_access` both `false`. To restore Profile and Weight only: `member_invite`. To restore Habits too:
`habit_enroll_tester`. Only `member_access_status`, `member_invite` and `member_revoke` change nothing for current
testers; none of them ever adds or removes anyone from the Habits list.

## If the membership check fails
The database is the real gate: every private read and write runs the "members only" rule itself, so nothing on
the site can let an uninvited account in. The site's own check (`member_me()`) only picks which screen to show.
- **The check errors or can't be reached** (network, timeout, a 5xx): Profile and Weight say "We couldn't check your
  account just now" with **Try again**, show no data and no tabs, and read nothing. Calculators keep working; their save
  card says it couldn't check and sends nothing until a retry succeeds. Nothing is cached from a failed check.
- **The check function doesn't exist on the project**:
  - before the gate: treated as "member"; the database has no invite rule either, so this changes nothing about who
    can read what;
  - after the gate with `HABITS_MEMBERS_RULE=required` (step 5): treated as a failed check (closed), as above.
- **Removing the rule by accident**: the database refuses to drop `is_member()` while the "members only" rules use it
  ("cannot drop function is_member() because other objects depend on it"). Only the undo file removes them together.
- Signed out: no member data is ever requested.

## Undo (rollback)
Part 1, then run `010_staging_gate_down.sql` the way Part 2 runs the preflight (one transaction; it stops with
nothing changed on a project not marked 'staging', and says "nothing to undo" if the gate isn't applied). Running
`setup-all.sql` again turns the gate back on. Then in Vercel delete the
`HABITS_MEMBERS_RULE` variable (its **⋯** → **Remove**) and redeploy (Part 5, step 4). Every table is back to exactly how it was before the gate; the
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
