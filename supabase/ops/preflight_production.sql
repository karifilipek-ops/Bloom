-- bodymath.io: production preflight. READ ONLY: it reads, it never writes.
--
-- Run it before and after the production migrations (docs/launch-runbook.md, Phase 3, checklist L7 steps 2 and 7)
-- and paste both outputs to the session, which compares them. The output holds counts, names and versions only:
-- no rows of user data and no secrets.
--
-- From a terminal (preferred; the output goes to a file):
--   psql "$PROD_DB_URL" -X -v ON_ERROR_STOP=1 -f supabase/ops/preflight_production.sql > preflight-before.txt
-- In the SQL Editor: paste the whole file and Run. If the result pane shows "Success. No rows returned" (the editor
-- shows the last statement, which is the rollback), select everything from "begin" down to the end of the big select
-- (all but the last line), press Run again, then run "rollback;" on its own.
--
-- Why it can never write: everything runs inside "begin transaction read only", so Postgres itself refuses any
-- insert, update, delete or schema change, and the file ends with "rollback". The only statements are that begin,
-- a statement timeout for this transaction, one select, and the rollback.
--
-- What it reports, one row per (section, item):
--   preflight              transaction_read_only (must read "on"), the database name and the time of the run
--   server                 server_version and version()
--   extension              every installed extension and its version
--   public table rows      exact row count of every table in the public schema (found from the catalog, so new
--                          tables show up without editing this file), plus how many public tables there are
--   migration versions     the versions in supabase_migrations.schema_migrations, if that table exists
--   auth users             count of auth.users, if that table exists
--   storage bucket         each bucket with its public flag, size limit and allowed types, if storage exists
--   storage objects        total object count and the count per bucket, if storage exists
--   cron jobs              each pg_cron job name and whether it is active, if pg_cron is installed
--   environment marker     the row in bm_private.environment ("production", "staging", "(no row)" or absent)
-- Tables and schemas that may not exist yet are only read through query_to_xml() behind a to_regclass() check, so the
-- same file runs on a brand-new project, on production before the migrations and on production after them.

begin transaction read only;
set local statement_timeout = '60s';

with
-- every table in the public schema, from the catalog (partitions are counted through their parent)
public_tables as (
  select c.relname::text as t
  from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public' and c.relkind in ('r', 'p') and not c.relispartition
),
rows_out as (
  select 10 as ord, 'preflight' as section, 'transaction_read_only' as item, current_setting('transaction_read_only') as value
  union all select 10, 'preflight', 'database', current_database()::text
  union all select 10, 'preflight', 'run_at_utc', to_char(now() at time zone 'utc', 'YYYY-MM-DD HH24:MI:SS')

  union all select 20, 'server', 'server_version', current_setting('server_version')
  union all select 20, 'server', 'version', version()

  union all select 30, 'extension', e.extname::text, e.extversion from pg_extension e

  union all select 40, 'public table rows', '(public tables)', count(*)::text from public_tables
  union all
  select 40, 'public table rows', t,
    (xpath('/row/n/text()', query_to_xml(format('select count(*) as n from public.%I', t), false, true, '')))[1]::text
  from public_tables

  union all
  select 50, 'migration versions', 'supabase_migrations.schema_migrations',
    case when to_regclass('supabase_migrations.schema_migrations') is null then '(table absent)'
         else coalesce(nullif(array_to_string(xpath('/table/row/v/text()', query_to_xml(
           'select version::text as v from supabase_migrations.schema_migrations order by 1', false, false, ''))::text[], ', '), ''),
           '(no versions)') end

  union all
  select 60, 'auth users', 'auth.users',
    case when to_regclass('auth.users') is null then '(table absent)'
         else (xpath('/row/n/text()', query_to_xml('select count(*) as n from auth.users', false, true, '')))[1]::text end

  union all
  select 70, 'storage bucket', '(storage.buckets)',
    case when to_regclass('storage.buckets') is null then '(table absent)'
         else (xpath('/row/n/text()', query_to_xml('select count(*) as n from storage.buckets', false, true, '')))[1]::text || ' bucket(s)' end
  union all
  select 70, 'storage bucket', b.id::text, b.d::text
  from unnest(
    case when to_regclass('storage.buckets') is null then '{}'::xml[] else xpath('/table/row/id/text()', query_to_xml(
      'select id::text as id from storage.buckets order by 1', false, false, '')) end,
    case when to_regclass('storage.buckets') is null then '{}'::xml[] else xpath('/table/row/d/text()', query_to_xml(
      'select jsonb_build_object(''public'', j->''public'', ''file_size_limit'', j->''file_size_limit'', ''allowed_mime_types'', j->''allowed_mime_types'')::text as d
         from (select id, to_jsonb(b) as j from storage.buckets b) x order by id', false, false, '')) end
  ) as b(id, d)

  union all
  select 80, 'storage objects', '(storage.objects)',
    case when to_regclass('storage.objects') is null then '(table absent)'
         else (xpath('/row/n/text()', query_to_xml('select count(*) as n from storage.objects', false, true, '')))[1]::text || ' object(s)' end
  union all
  select 80, 'storage objects', o.bucket::text, o.n::text
  from unnest(
    case when to_regclass('storage.objects') is null then '{}'::xml[] else xpath('/table/row/b/text()', query_to_xml(
      'select coalesce(bucket_id::text, ''(none)'') as b, count(*) as n from storage.objects group by 1 order by 1', false, false, '')) end,
    case when to_regclass('storage.objects') is null then '{}'::xml[] else xpath('/table/row/n/text()', query_to_xml(
      'select coalesce(bucket_id::text, ''(none)'') as b, count(*) as n from storage.objects group by 1 order by 1', false, false, '')) end
  ) as o(bucket, n)

  union all
  select 90, 'cron jobs', 'cron.job',
    case when to_regclass('cron.job') is null then '(pg_cron not installed)'
         else coalesce(nullif(array_to_string(xpath('/table/row/j/text()', query_to_xml(
           'select jobname || case when active then '''' else '' (inactive)'' end as j from cron.job order by jobname', false, false, ''))::text[], ', '), ''),
           '(no jobs)') end

  union all
  select 100, 'environment marker', 'bm_private.environment',
    case when to_regclass('bm_private.environment') is null then '(table absent)'
         else (xpath('/row/n/text()', query_to_xml(
           'select coalesce((select name from bm_private.environment), ''(no row)'') as n', false, true, '')))[1]::text end
)
select section, item,
  -- query_to_xml escapes &, < and >; turn them back so names read as typed
  replace(replace(replace(value, '&lt;', '<'), '&gt;', '>'), '&amp;', '&') as value
from rows_out
order by ord, (item like '(%') desc, item;

rollback;
