-- bodymath.io: weight_log date guard. The ONLY date trigger on weight_log.
--
-- A weigh-in may be dated at most one day after today in UTC (the day after covers every time zone that is
-- already on tomorrow). A later date is refused with errcode 23514 (check_violation) and hint 'logged_on_future',
-- which the client maps to its future-date message. 23514 is used, not 22008, so the client can tell a future date
-- from an impossible one (Postgres itself answers 22008 for 2026-04-31). The lower bound (2000-01-01) stays the
-- table's own check constraint.
--
-- Idempotent: safe to run again. No other file adds a date trigger to weight_log.

create or replace function public.weight_log_date_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.logged_on > (now() at time zone 'utc')::date + 1 then
    raise exception 'weigh-in date is in the future'
      using errcode = '23514', hint = 'logged_on_future';
  end if;
  return new;
end;
$$;

comment on function public.weight_log_date_guard() is
  'Refuses weight_log rows dated more than one day after today (UTC): errcode 23514, hint logged_on_future.';

-- A trigger function is never called directly by clients.
revoke all on function public.weight_log_date_guard() from public, anon, authenticated;

drop trigger if exists weight_log_date_guard on public.weight_log;
create trigger weight_log_date_guard
  before insert or update on public.weight_log
  for each row execute function public.weight_log_date_guard();
