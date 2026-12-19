-- Tests only: a stand-in for the parts of pg_cron the ops scripts use (schema cron, cron.job, cron.job_run_details,
-- cron.schedule(name, schedule, command) and cron.unschedule(jobid)). Loaded only by the tests that need cron
-- (tests/ops/db.test.js, tests/ops/api.test.mjs); tests/habits/supabase-stub.sql stays without a cron schema so the
-- "migrations need no pg_cron" property keeps being tested. Never run against a real project.
create schema if not exists cron;
create table if not exists cron.job (
  jobid    bigserial primary key,
  schedule text not null,
  command  text not null,
  nodename text not null default 'localhost',
  nodeport integer not null default 5432,
  database text not null default current_database(),
  username text not null default current_user,
  active   boolean not null default true,
  jobname  text unique
);
create table if not exists cron.job_run_details (
  jobid          bigint,
  runid          bigserial primary key,
  job_pid        integer,
  database       text,
  username       text,
  command        text,
  status         text,
  return_message text,
  start_time     timestamptz,
  end_time       timestamptz
);
-- like pg_cron: scheduling an existing name replaces that job's schedule and command
create or replace function cron.schedule(job_name text, schedule text, command text) returns bigint
language plpgsql as $$
declare v bigint;
begin
  insert into cron.job (jobname, schedule, command) values (job_name, schedule, command)
  on conflict (jobname) do update set schedule = excluded.schedule, command = excluded.command, active = true
  returning jobid into v;
  return v;
end $$;
create or replace function cron.unschedule(job_id bigint) returns boolean
language plpgsql as $$
begin
  delete from cron.job where jobid = job_id;
  if not found then raise exception 'could not find valid entry for job %', job_id; end if;
  return true;
end $$;
