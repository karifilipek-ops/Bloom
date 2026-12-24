# Production migrations

Every file here is part of the production schema and also of the staging build (`tools/build-staging-setup.mjs`).
Rules for every file:

- a unique 14-digit version prefix, then `_name.sql` (lower case, digits and underscores);
- idempotent (safe to run again) and applied in one transaction (the Supabase CLI wraps each file in one);
- never refuses by environment, has no invite gate and never calls `cron.schedule` (schedulers live outside migrations);
- a file that creates a health table ends with the guarded consent attach block;
- a Habits file that adds a function ends with a copy of the closing grants block from `20261220000900_habits_ops.sql`
  (with the function added to its client list if pages call it). Rollback of the Habits files:
  `supabase/rollback/habits_down.sql`.

The table lists the files in version order. It is the manifest: the sorted file list must equal it.

| Version | File | Owner part | Purpose |
|---|---|---|---|
| 20261202000000 | 20261202000000_saved_results.sql | existing | Saved calculator results, own-rows policies |
| 20261203000000 | 20261203000000_delete_my_account.sql | existing | First delete_my_account() (superseded by a later definition) |
| 20261203120000 | 20261203120000_profiles_weight_log.sql | existing | Profiles and the weight log, own-rows policies |
| 20261204000000 | 20261204000000_weight_tracker.sql | existing | Weight log notes, tags and edit time; the tracker's goal settings on profiles |
| 20261218000000 | 20261218000000_limits.sql | P8 (P4, P5) | saved_results_guard and trigger bm_20_saved_results_cap (1,000 per account, calculated_at at most a day ahead, retries of a saved client_id pass); profiles_display_name_chars (no control or bidi characters, existing names cleaned). No weight_log trigger |
| 20261219000000 | 20261219000000_weight_log_guards.sql | W9 | weight_log_date_guard: refuses weigh-ins dated after tomorrow (UTC), 23514 with hint logged_on_future; the only weight_log date trigger |
| 20261220000000 | 20261220000000_environment.sql | X5a | bm_private schema and the bm_private.environment marker table (no row) |
| 20261220000100 | 20261220000100_ops.sql | X4 | ops schema (client errors, heartbeats, refused calls, alerts), ops.ops_check/ops.ops_retention, and the four service-role entry points public.ops_report/ops_heartbeat/ops_unauth_hit/ops_health |
| 20261220000200 | 20261220000200_consent.sql | X6 | health_consents (explicit health-data consent), bm_private.require_health_consent() (P0001 consent_required) and attach_health_consent(), trigger bm_10_health_consent on every health table present |
| 20261220000300 | 20261220000300_members.sql | P2 / X5b | Production is_member_id(uuid) and is_member() (every account is a member) |
| 20261220000400 | 20261220000400_progress_photos_measurements.sql | F1 (F4, F5, F7, F8, F9, F10) | body_measurements, progress photo dates and photos, photo_consents, the private progress-photos bucket (4 MB, JPEG/PNG) with owner-folder rules, per-account limits and future-date guards, save/delete/usage/withdraw and photo_orphans functions, guarded consent attach |
| 20261220000500 | 20261220000500_habits_access.sql | H7 | Who may use Habits: habit_config (mode off/testers/members/everyone, starts off), habit_testers, habit_access_ok_id/habit_access_ok, habit_status |
| 20261220000600 | 20261220000600_habits.sql | H7 (H1, H3, H4, H5) | Habits tables, own-rows-with-access policies, client and service functions, habit_require_user, the per-account limits (habit_rate, habit_rate_hits) they call, habit_cleanup |
| 20261220000700 | 20261220000700_habits_xp.sql | H7 (H4, H10) | XP and levels (policy 1): awards, weekly bonus, the recalculation triggers |
| 20261220000800 | 20261220000800_habits_xp_rewards.sql | H7 | XP for weight, measurements, profile and first result (policy 2): triggers only, nothing stored outside the Habits mode |
| 20261220000900 | 20261220000900_habits_ops.sql | H7 (H6, H11) | habit_ops_status (reads the marker), habit_launch_stats, and last the closing grants for every habit_ function |
| 20261220001000 | 20261220001000_delete_my_account_v3.sql | P7 / F8 / H10 | The only delete_my_account(): 42501 when signed out, 'photos remain' (55000) while the caller's progress photo files are in Storage, then delete from auth.users (cascades through every user table) |
| 20261220001100 | 20261220001100_habits_me_has_data.sql | H7 (for P7) | habit_me() again, unchanged except that its no-access answer adds has_data: whether any Habits table still holds a row of the caller's own (the account page's delete warning); ends with the closing grants block |
| 20261220001200 | 20261220001200_anon_sequences.sql | X5b | Tightens default privileges on public sequences |
| 20261222000000 | 20261222000000_rls_auto_enable_revoke.sql | X4 | Revokes EXECUTE on the platform's public.rls_auto_enable() from public, anon and authenticated where it exists (a no-op elsewhere) |

A file not in the manifest takes the next free version
after the last one listed. Each file joins this table in the PR that adds it.
