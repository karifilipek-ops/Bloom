-- Tests only: a minimal stand-in for the pg_cron extension (schema cron), for the tests that need it: the Habits ops
-- status and the supabase/ops scheduling scripts. Never loaded by tests/habits/supabase-stub.sql, never run against a
-- real project. Unlike real pg_cron, cron.schedule() always adds a new job (it never replaces one with the same
-- name), so a script that forgets to unschedule first shows up as a duplicate.
create schema if not exists cron;
create table if not exists cron.job (
  jobid serial primary key,
  jobname text,
  schedule text not null,
  command text not null,
  active boolean not null default true
);
create table if not exists cron.job_run_details (
  jobid int,
  status text,
  start_time timestamptz,
  end_time timestamptz
);
create or replace function cron.schedule(job_name text, schedule text, command text) returns bigint
language sql as $$ insert into cron.job (jobname, schedule, command) values (job_name, schedule, command) returning jobid $$;
create or replace function cron.unschedule(job_id bigint) returns boolean
language plpgsql as $$
begin
  delete from cron.job where jobid = job_id;
  if not found then raise exception 'could not find valid entry for job %', job_id; end if;
  return true;
end $$;
