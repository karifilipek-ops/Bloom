-- bodymath.io: per-account limits on saved results, and which characters a display name may hold.
--
-- 1. saved_results_guard() and its trigger bm_20_saved_results_cap (BEFORE INSERT on saved_results):
--    - a row whose (user_id, client_id) is already saved passes straight through, so a retried upload
--      (insert ... on conflict do nothing) is a no-op even at the cap;
--    - calculated_at more than one day ahead is refused: errcode P0001, message 'calculated_at_future';
--    - at most 1,000 saved results per account: errcode P0001, message 'saved_results_limit'. A per-account
--      transaction advisory lock serialises the count, so concurrent sessions can't pass the cap together, and a
--      multi-row batch that would cross it is refused whole.
--    Security invoker: under row-level security the count sees exactly the caller's own rows, which is what is
--    capped. search_path is pinned to '' and every name is schema-qualified.
--    The trigger name sorts after the health-consent trigger (bm_10_health_consent), so consent is checked first.
-- 2. profiles_display_name_chars: display_name may not hold control characters (U+0001-U+001F, U+007F), zero-width
--    or direction marks (U+200B-U+200F), bidi embeddings and overrides (U+202A-U+202E) or bidi isolates
--    (U+2066-U+2069). Existing names are cleaned first: those characters are removed and surrounding spaces trimmed;
--    a name left empty becomes NULL (never '', which the 1-40 length check would refuse).
--
-- No weight_log trigger here: weight_log's only date guard is weight_log_date_guard (20261219000000).
-- Idempotent: safe to run again (create or replace, drop ... if exists).

-- ---------- 1. saved_results: retry pass-through, calculated_at bound, 1,000 per account ----------
create or replace function public.saved_results_guard()
returns trigger
language plpgsql
volatile
security invoker
set search_path = ''
as $$
begin
  -- (1) an already-saved client_id: let it through so on conflict do nothing can skip it
  if exists (select 1 from public.saved_results s where s.user_id = new.user_id and s.client_id = new.client_id) then
    return new;
  end if;
  -- (2) a calculation time more than a day ahead
  if new.calculated_at > now() + interval '1 day' then
    raise exception 'calculated_at_future' using errcode = 'P0001';
  end if;
  -- (3) one writer per account at a time, until the end of the transaction
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('saved_results:' || new.user_id::text));
  -- (4) the cap
  if (select count(*) from public.saved_results s where s.user_id = new.user_id) >= 1000 then
    raise exception 'saved_results_limit' using errcode = 'P0001';
  end if;
  return new;
end;
$$;

comment on function public.saved_results_guard() is
  'saved_results BEFORE INSERT guard: existing (user_id, client_id) passes; calculated_at > now() + 1 day and the '
  '1,001st row per account are refused with P0001 (calculated_at_future, saved_results_limit).';

-- A trigger function is never called directly by clients.
revoke all on function public.saved_results_guard() from public, anon, authenticated;

drop trigger if exists bm_20_saved_results_cap on public.saved_results;
create trigger bm_20_saved_results_cap
  before insert on public.saved_results
  for each row execute function public.saved_results_guard();

-- ---------- 2. profiles.display_name: no control, zero-width or bidi characters ----------
alter table public.profiles drop constraint if exists profiles_display_name_chars;
alter table public.profiles add constraint profiles_display_name_chars
  check (display_name is null or display_name !~ '[\x01-\x1F\x7F\u200B-\u200F\u202A-\u202E\u2066-\u2069]') not valid;

update public.profiles
   set display_name = nullif(btrim(regexp_replace(display_name, '[\x01-\x1F\x7F\u200B-\u200F\u202A-\u202E\u2066-\u2069]', '', 'g')), '')
 where display_name ~ '[\x01-\x1F\x7F\u200B-\u200F\u202A-\u202E\u2066-\u2069]';

alter table public.profiles validate constraint profiles_display_name_chars;
