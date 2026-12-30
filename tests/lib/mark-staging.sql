-- Tests only: mark a throwaway local database 'staging', exactly as the existing staging project is marked by hand
-- (supabase/staging/README.md, "Mark the existing staging project"). Loaded right after tests/habits/supabase-stub.sql
-- and before the files from `node tools/build-staging-setup.mjs --list`.
create schema if not exists bm_private;
create table if not exists bm_private.environment(id boolean primary key default true check (id), name text not null check (name in ('production','staging')));
insert into bm_private.environment values (true,'staging') on conflict (id) do nothing;
