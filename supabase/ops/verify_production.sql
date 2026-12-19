-- verify_production.sql: read-only checks of the PRODUCTION database after the migrations (checklist L7 step 7).
-- One result table with the columns: check, platform, ok, detail. Pass = every row reads ok = true.
--   check     what is checked
--   platform  true for rows that depend on the Supabase platform itself (extensions, cron, storage settings);
--             false for rows that hold on any database built from supabase/migrations (CI checks those)
--   ok        true when the check passes
--   detail    what was found (for a failing row: what is missing or wrong)
--
-- It reads only the catalog (no table rows, no emails, no user ids) and changes nothing. Run it in the SQL Editor,
-- or: psql "$DB_URL" -X -v ON_ERROR_STOP=1 -f supabase/ops/verify_production.sql
-- Staging variant: `\set target staging` before running (rows that differ on staging check the staging shape
-- instead; the rows below hold on both).
--
-- CI runs this file on a database built from tests/habits/supabase-stub.sql plus supabase/migrations/* and compares
-- the non-platform rows (check|platform|ok) with supabase/ops/verify_production.ci.expected.
--
-- The list of functions signed-in clients (role authenticated) may call sits between the BEGIN client_functions and
-- END client_functions lines below, one signature per line. It is the single source for every test that checks
-- grants; add a function there in the same change that grants it.

with
client_functions as (
  select pg_catalog.to_regprocedure(btrim(line)) as fn, btrim(line) as sig
  from pg_catalog.regexp_split_to_table($client_functions$
-- BEGIN client_functions
public.delete_my_account()
public.delete_progress_photos(uuid, text)
public.habit_access_ok()
public.habit_add_amount(uuid, date, integer, uuid)
public.habit_am_i_tester()
public.habit_archive(uuid)
public.habit_create(jsonb)
public.habit_delete(uuid)
public.habit_device_status(uuid, text)
public.habit_lifetime_stats(date)
public.habit_me()
public.habit_save_settings(text, boolean, boolean)
public.habit_set_amount(uuid, date, integer, integer)
public.habit_set_done(uuid, date, boolean, integer)
public.habit_set_skip(uuid, date, boolean)
public.habit_set_week_pause(uuid, date, boolean)
public.habit_set_xp_goal(uuid)
public.habit_status()
public.habit_unarchive(uuid)
public.habit_update(uuid, jsonb, integer)
public.habit_valid_tz(text)
public.habit_xp_state()
public.is_member()
public.photo_storage_ok()
public.photo_usage()
public.save_progress_photo(date, text, text, text, integer, integer, text, timestamp with time zone, boolean, text[])
public.withdraw_photo_consent()
-- END client_functions
$client_functions$, E'\n') as line
  where btrim(line) <> '' and btrim(line) !~ '^--'
),
member_tables(t) as (values ('profiles'), ('saved_results'), ('weight_log')),
-- the own-rows policies each member table must have, by name, for role authenticated
own_policies(t, name, cmd) as (values
  ('profiles', 'Users can read their own profile', 'SELECT'),
  ('profiles', 'Users can create their own profile', 'INSERT'),
  ('profiles', 'Users can update their own profile', 'UPDATE'),
  ('profiles', 'Users can delete their own profile', 'DELETE'),
  ('saved_results', 'Users can read their own saved results', 'SELECT'),
  ('saved_results', 'Users can save their own results', 'INSERT'),
  ('saved_results', 'Users can delete their own saved results', 'DELETE'),
  ('weight_log', 'Users can read their own weight log', 'SELECT'),
  ('weight_log', 'Users can add to their own weight log', 'INSERT'),
  ('weight_log', 'Users can change their own weight log', 'UPDATE'),
  ('weight_log', 'Users can delete from their own weight log', 'DELETE')
),
-- functions in public and bm_private that are not part of an extension
own_functions as (
  select p.oid, p.oid::pg_catalog.regprocedure::text as sig, p.prorettype,
         exists (select 1 from pg_catalog.unnest(p.proconfig) c where c like 'search_path=%') as pinned
  from pg_catalog.pg_proc p
  join pg_catalog.pg_namespace n on n.oid = p.pronamespace
  where n.nspname in ('public', 'bm_private')
    and not exists (select 1 from pg_catalog.pg_depend d
                    where d.classid = 'pg_catalog.pg_proc'::pg_catalog.regclass and d.objid = p.oid and d.deptype = 'e')
),
rows("check", platform, ok, detail, n) as (
  -- ===== P8: row-level security, signed-out access, own-rows policies =====
  select 'rls on ' || t, false,
         coalesce((select c.relrowsecurity from pg_catalog.pg_class c where c.oid = pg_catalog.to_regclass('public.' || t)), false),
         coalesce((select case when c.relrowsecurity then 'row-level security on' else 'row-level security OFF' end
                   from pg_catalog.pg_class c where c.oid = pg_catalog.to_regclass('public.' || t)), 'table missing'),
         100 + row_number() over ()
  from member_tables
  union all
  select 'anon has no access to ' || t, false,
         case when pg_catalog.to_regclass('public.' || t) is null then false
              else not pg_catalog.has_table_privilege('anon', 'public.' || t, 'select')
               and not pg_catalog.has_table_privilege('anon', 'public.' || t, 'insert')
               and not pg_catalog.has_table_privilege('anon', 'public.' || t, 'update')
               and not pg_catalog.has_table_privilege('anon', 'public.' || t, 'delete') end,
         case when pg_catalog.to_regclass('public.' || t) is null then 'table missing'
              else coalesce(nullif(concat_ws(', ',
                case when pg_catalog.has_table_privilege('anon', 'public.' || t, 'select') then 'select' end,
                case when pg_catalog.has_table_privilege('anon', 'public.' || t, 'insert') then 'insert' end,
                case when pg_catalog.has_table_privilege('anon', 'public.' || t, 'update') then 'update' end,
                case when pg_catalog.has_table_privilege('anon', 'public.' || t, 'delete') then 'delete' end), ''), 'none')
                   || ' granted to anon' end,
         200 + row_number() over ()
  from member_tables
  union all
  select 'own-rows policies on ' || t, false,
         count(*) filter (where pp.policyname is null) = 0,
         coalesce('missing or not for authenticated: ' || string_agg(o.name, '; ') filter (where pp.policyname is null),
                  count(*) || ' policies for authenticated'),
         300 + row_number() over (order by t)
  from own_policies o
  left join pg_catalog.pg_policies pp
    on pp.schemaname = 'public' and pp.tablename = o.t and pp.policyname = o.name and pp.cmd = o.cmd
   and pp.roles = array['authenticated']::name[] and pp.permissive = 'PERMISSIVE'
   and (coalesce(pp.qual, '') || coalesce(pp.with_check, '')) ~ 'auth\.uid\(\)'
  group by o.t
  union all
  -- ===== P8: delete_my_account() =====
  select 'delete_my_account is security definer with search_path pinned', false,
         coalesce((select p.prosecdef and p.proconfig @> array['search_path=""'] from pg_catalog.pg_proc p
                   where p.oid = pg_catalog.to_regprocedure('public.delete_my_account()')), false),
         coalesce((select 'security definer: ' || p.prosecdef || ', config: ' || coalesce(array_to_string(p.proconfig, ' '), 'none')
                   from pg_catalog.pg_proc p where p.oid = pg_catalog.to_regprocedure('public.delete_my_account()')), 'function missing'),
         401
  union all
  select 'delete_my_account callable by authenticated, not by anon', false,
         case when pg_catalog.to_regprocedure('public.delete_my_account()') is null then false
              else pg_catalog.has_function_privilege('authenticated', 'public.delete_my_account()', 'execute')
               and not pg_catalog.has_function_privilege('anon', 'public.delete_my_account()', 'execute') end,
         case when pg_catalog.to_regprocedure('public.delete_my_account()') is null then 'function missing'
              else 'authenticated: ' || pg_catalog.has_function_privilege('authenticated', 'public.delete_my_account()', 'execute')
                   || ', anon: ' || pg_catalog.has_function_privilege('anon', 'public.delete_my_account()', 'execute') end,
         402
  union all
  -- ===== P8: limits (20261218000000_limits.sql) =====
  select 'trigger bm_20_saved_results_cap enabled on saved_results', false,
         coalesce((select tg.tgenabled <> 'D' and tg.tgfoid = pg_catalog.to_regprocedure('public.saved_results_guard()')
                   from pg_catalog.pg_trigger tg
                   where tg.tgrelid = pg_catalog.to_regclass('public.saved_results') and tg.tgname = 'bm_20_saved_results_cap'), false),
         coalesce((select 'enabled: ' || (tg.tgenabled <> 'D') || ', function: ' || tg.tgfoid::pg_catalog.regprocedure::text
                   from pg_catalog.pg_trigger tg
                   where tg.tgrelid = pg_catalog.to_regclass('public.saved_results') and tg.tgname = 'bm_20_saved_results_cap'), 'trigger missing'),
         501
  union all
  select 'saved_results_guard has search_path pinned', false,
         coalesce((select p.proconfig @> array['search_path=""'] and not p.prosecdef from pg_catalog.pg_proc p
                   where p.oid = pg_catalog.to_regprocedure('public.saved_results_guard()')), false),
         coalesce((select 'security definer: ' || p.prosecdef || ', config: ' || coalesce(array_to_string(p.proconfig, ' '), 'none')
                   from pg_catalog.pg_proc p where p.oid = pg_catalog.to_regprocedure('public.saved_results_guard()')), 'function missing'),
         502
  union all
  select 'constraint profiles_display_name_chars validated', false,
         coalesce((select c.convalidated from pg_catalog.pg_constraint c
                   where c.conrelid = pg_catalog.to_regclass('public.profiles') and c.conname = 'profiles_display_name_chars'), false),
         coalesce((select case when c.convalidated then 'present and validated' else 'present, NOT validated' end
                   from pg_catalog.pg_constraint c
                   where c.conrelid = pg_catalog.to_regclass('public.profiles') and c.conname = 'profiles_display_name_chars'), 'constraint missing'),
         503
  union all
  -- ===== P8: every function pins search_path (Security Advisor: function_search_path_mutable) =====
  select 'every function in public and bm_private pins search_path', false,
         count(*) filter (where not f.pinned) = 0,
         coalesce('no search_path: ' || string_agg(f.sig, ', ' order by f.sig) filter (where not f.pinned),
                  count(*) || ' functions, all pinned'),
         601
  from own_functions f
  union all
  -- ===== client functions: what signed-in clients may call =====
  select 'authenticated can call only the client_functions list', false,
         count(*) filter (where cf.fn is null) = 0,
         coalesce('callable but not listed: ' || string_agg(f.sig, ', ' order by f.sig) filter (where cf.fn is null),
                  count(*) || ' callable, all listed'),
         701
  from own_functions f
  left join client_functions cf on cf.fn = f.oid
  where f.prorettype <> 'pg_catalog.trigger'::pg_catalog.regtype
    and pg_catalog.has_function_privilege('authenticated', f.oid, 'execute')
)
select "check", platform, ok, detail from rows order by n;
