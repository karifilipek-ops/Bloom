-- bodymath.io: the environment marker. Tells every script which project it is running on.
--
-- Creates the private schema bm_private (never exposed to the API) and the one-row table bm_private.environment.
-- It inserts NO row: this migration runs on every project. Each project is marked once, by hand:
--   production: insert into bm_private.environment values (true, 'production');   (launch runbook, right after the migrations)
--   staging:    insert into bm_private.environment values (true, 'staging');      (supabase/staging/README.md)
-- Staging-only SQL refuses to run unless the row says 'staging'; an empty table is treated as "not marked".
-- Safe to run more than once.

create schema if not exists bm_private;
revoke all on schema bm_private from public, anon, authenticated;

create table if not exists bm_private.environment (
  id   boolean primary key default true check (id),                     -- at most one row
  name text not null check (name in ('production', 'staging'))
);
revoke all on table bm_private.environment from public, anon, authenticated;

comment on table bm_private.environment is
  'Which project this is (one row: production or staging). Set once by hand; never by a migration.';
