-- Staging gate preflight: READ-ONLY checks to run on the bodymath-test project BEFORE applying the staging gate
-- (supabase/staging/overlay/010_staging_gate.sql, part of setup-all.sql).
-- One SELECT over the database catalog (table definitions, security switches, rules, privileges). It changes nothing,
-- reads no one's rows and shows no secrets. Each line is a check with a result:
--   OK    as expected
--   STOP  do not apply the staging gate here
--   FAIL  a protection the staging gate relies on is missing: fix it first (or ask)
--   SKIP  an optional part that isn't on this project (nothing to protect there)
--   INFO  for your information
-- Expected on the test project: every line OK, SKIP or INFO, and none STOP or FAIL.
-- It runs only on a project marked 'staging'; anywhere else the guard below stops it before any check.
-- X5a guard: runs only on a project marked 'staging' (see supabase/staging/README.md). Anything else: nothing changes.
do $x5a$
begin
  if to_regclass('bm_private.environment') is null then
    if to_regclass('public.profiles') is not null then
      raise exception 'UNMARKED existing database: run the marker step first (see supabase/staging/README.md). Nothing changed.';
    end if;
    raise exception 'Run setup-all.sql on a brand-new project first. Nothing changed.';
  elsif coalesce((select name from bm_private.environment), 'unknown') <> 'staging' then
    raise exception 'STAGING ONLY: this database is not marked staging. Nothing changed.';
  end if;
end $x5a$;

with
private(tbl, required, cmds) as (values
  ('profiles', true, array['SELECT', 'INSERT', 'UPDATE', 'DELETE']),
  ('weight_log', true, array['SELECT', 'INSERT', 'UPDATE', 'DELETE']),
  ('saved_results', true, array['SELECT', 'INSERT', 'DELETE']),           -- saved results are never edited, by design
  ('body_measurements', false, array['SELECT', 'INSERT', 'UPDATE', 'DELETE']),
  ('progress_photo_sessions', false, array['SELECT', 'INSERT', 'UPDATE', 'DELETE']),
  ('progress_photos', false, array['SELECT', 'INSERT', 'UPDATE', 'DELETE']),
  ('photo_consents', false, array['SELECT', 'INSERT', 'UPDATE', 'DELETE'])
),
tbls as (
  select p.tbl, p.required, p.cmds, c.oid, c.relrowsecurity as rls
  from private p left join pg_class c on c.relname = p.tbl and c.relnamespace = 'public'::regnamespace and c.relkind = 'r'
),
own as (                                                 -- a permissive "own rows" rule per command, for signed-in users
  select t.tbl, x.want as cmd,
    exists (
      select 1 from pg_policies pp
      where pp.schemaname = 'public' and pp.tablename = t.tbl and pp.permissive = 'PERMISSIVE'
        and (pp.cmd = x.want or pp.cmd = 'ALL') and 'authenticated' = any(pp.roles)
        and coalesce(case when x.want = 'INSERT' then pp.with_check else pp.qual end, '') ~ 'auth\.uid\(\)'
        and coalesce(case when x.want = 'INSERT' then pp.with_check else pp.qual end, '') ~ 'user_id'
        and (x.want <> 'UPDATE' or coalesce(pp.with_check, '') ~ 'auth\.uid\(\)')
    ) as ok
  from tbls t, unnest(t.cmds) as x(want)
  where t.oid is not null
),
bucket(state) as (                                       -- the photo bucket, read only if Storage exists on this project
  select (xpath('//s/text()', query_to_xml(
    case when to_regclass('storage.buckets') is null then 'select null::text as s'
         else 'select case when public then ''public'' else ''private'' end as s from storage.buckets where id = ''progress-photos''' end,
    false, false, '')))[1]::text
),
checks(ord, area, result, detail) as (
  -- 1. which project this is
  select 1, 'Project',
    case when (select name from bm_private.environment) is distinct from 'staging' then 'STOP'
         when to_regclass('public.habits') is not null and to_regclass('public.habit_testers') is not null then 'OK'
         else 'STOP' end,
    case when (select name from bm_private.environment) is distinct from 'staging' then 'Not marked staging. Do not apply the staging gate here.'
         when to_regclass('public.habits') is not null and to_regclass('public.habit_testers') is not null then 'Looks like the test project (marked staging, Habits tables present).'
         else 'Habits tables missing: not the set-up test project. Run setup-all.sql here first.' end
  union all
  select 2, 'Already applied?',
    'INFO',
    case when to_regclass('public.member_invites') is not null then 'The staging gate is already applied (member_invites exists). Running it again is safe; it changes nothing that is already there.'
         else 'Staging gate not applied yet.' end
  -- 2. each private table: present, row-level security on, signed-out visitors have no access
  union all
  select 10, 'Table ' || t.tbl,
    case when t.oid is null and t.required then 'FAIL' when t.oid is null then 'SKIP' else 'OK' end,
    case when t.oid is null and t.required then 'Missing (required).' when t.oid is null then 'Not on this project (optional).' else 'Present.' end
  from tbls t
  union all
  select 11, 'Row-level security on ' || t.tbl, case when t.rls then 'OK' else 'FAIL' end,
    case when t.rls then 'On.' else 'OFF: every signed-in user could reach every row. Turn it on before the staging gate.' end
  from tbls t where t.oid is not null
  union all
  select 12, 'Own-rows rule on ' || o.tbl || ' (' || lower(o.cmd) || ')', case when o.ok then 'OK' else 'FAIL' end,
    case when o.ok then 'Signed-in users only reach their own rows.' else 'No rule limiting this to the user''s own rows.' end
  from own o
  union all
  select 13, 'Signed-out access to ' || t.tbl,
    case when has_table_privilege('anon', t.oid, 'SELECT') or has_table_privilege('anon', t.oid, 'INSERT')
           or has_table_privilege('anon', t.oid, 'UPDATE') or has_table_privilege('anon', t.oid, 'DELETE') then 'FAIL' else 'OK' end,
    case when has_table_privilege('anon', t.oid, 'SELECT') or has_table_privilege('anon', t.oid, 'INSERT')
           or has_table_privilege('anon', t.oid, 'UPDATE') or has_table_privilege('anon', t.oid, 'DELETE') then 'Signed-out visitors have privileges on this table.' else 'None.' end
  from tbls t where t.oid is not null
  union all
  select 14, 'Edits to saved_results',
    case when (select oid from tbls where tbl = 'saved_results') is null then 'SKIP'
         when has_table_privilege('authenticated', (select oid from tbls where tbl = 'saved_results'), 'UPDATE') then 'INFO' else 'OK' end,
    'Saved results are snapshots: signed-in users can save and delete, not edit.'
  -- 3. the Habits list (its own rule; the staging gate never adds anyone to it)
  union all
  select 20, 'Habits list (habit_testers)',
    case when to_regclass('public.habit_testers') is null then 'FAIL'
         when (select relrowsecurity from pg_class where oid = to_regclass('public.habit_testers'))
          and not has_table_privilege('authenticated', to_regclass('public.habit_testers'), 'SELECT')
          and not has_table_privilege('authenticated', to_regclass('public.habit_testers'), 'INSERT')
          and not has_table_privilege('anon', to_regclass('public.habit_testers'), 'SELECT') then 'OK' else 'FAIL' end,
    'Clients can neither read nor change who is on the Habits list.'
  -- 4. progress photo files in Storage
  union all
  select 30, 'Photo storage bucket',
    case when b.state is null then 'SKIP' when b.state = 'private' then 'OK' else 'FAIL' end,
    case when b.state is null then 'No progress-photos bucket on this project.'
         when b.state = 'private' then 'progress-photos is private (not public).' else 'progress-photos is PUBLIC: anyone with a link could see photos.' end
  from bucket b
  union all
  select 31, 'Photo storage rules',
    case when b.state is null then 'SKIP'
         when (select count(*) from pg_policies where schemaname = 'storage' and tablename = 'objects' and policyname like 'progress-photos: own %'
                 and coalesce(qual, with_check, '') ~ 'auth\.uid\(\)') >= 4
          and (select relrowsecurity from pg_class where oid = to_regclass('storage.objects')) then 'OK' else 'FAIL' end,
    'Each person reaches only files in their own folder (read, upload, change, delete).'
  from bucket b
  -- 5. the pieces the staging gate depends on
  union all
  select 40, 'Account emails', case when exists (select 1 from information_schema.columns where table_schema = 'auth' and table_name = 'users' and column_name = 'email_confirmed_at') then 'OK' else 'FAIL' end,
    'auth.users has email_confirmed_at (an invitation only counts for a confirmed email).'
)
select result, area, detail from checks order by ord, area;
