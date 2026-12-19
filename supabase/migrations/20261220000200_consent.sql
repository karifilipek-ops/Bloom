-- bodymath.io: health-data consent, recorded and enforced by the database.
--
-- public.health_consents: one row per person who agreed to Bodymath storing their health data (the version of the
-- policy they agreed to, and when). The site writes it directly when someone taps 'I agree'; withdrawing deletes the
-- row; deleting the account removes it (on delete cascade).
--
-- bm_private.require_health_consent(): a trigger that refuses to store health data for someone with no consent row,
-- with errcode P0001 and message 'consent_required' (the site keeps the unsent data, asks, and retries). The two
-- progress-photo tables also need a photo_consents row; while that table doesn't exist, nobody has photo consent.
-- The check follows the CALLER's JWT, never current_user, so security definer functions (habit_create and the
-- rest, which run as their owner) are checked too. Exempt only: no JWT claims at all (SQL editor, migrations,
-- maintenance) and the service_role key.
-- Order of the answers, so a refused write always gets the same answer whatever the consent rows say:
--   1. exempt (above): passes.
--   2. a non-member (public.is_member() false) writing a table behind the staging overlay's restrictive "members
--      only" policy: the trigger lets the row through to row-level security, which refuses it. BEFORE triggers run
--      before the row-level security WITH CHECK, so the trigger has to step aside for membership to answer first.
--   3. only then the row owner's consent rows (health_consents, and photo_consents for the photo tables). A row for
--      another account is never answered consent_required: 42501 from the trigger, or from row-level security.
-- The trigger function is security definer (search_path '', every object schema-qualified), so the consent lookup
-- does not depend on what row-level security lets the caller see; it reads only the row owner's consent rows.
-- Nobody can execute it directly (a trigger needs no EXECUTE grant for the writer).
--
-- Health tables (one list, equal to the 'health: yes' tables in docs/data-inventory.md), all BEFORE INSERT OR UPDATE:
--   saved_results, weight_log, body_measurements, progress_photo_sessions, progress_photos, habits: every new row
--   and every edit needs consent. Withdrawing consent stops all new saves, edits of existing rows included (so
--   archiving a habit, an UPDATE, is refused too until the person agrees again). DELETE is never checked: anyone
--   can always remove their data.
--   profiles: refused only when one of the weight-goal columns (goal_cols in the trigger, equal to the inventory's
--   'Weight goal' row: weight_goal, weight_goal_unit, goal_mode, goal_start, milestone_step, goal_range_low,
--   goal_range_high) is set to a new non-null value. A name or character alone always passes, and
--   so does clearing the goal (setting those columns to null).
-- saved_results: an INSERT that retries a row already stored (same user_id and client_id) passes, so uploads stay
-- safe to retry.
--
-- bm_private.attach_health_consent() attaches the trigger, named bm_10_health_consent (it fires before
-- bm_20_saved_results_cap, weight_log_date_guard and the photo guards), to every listed table that exists. Every
-- later file that creates a listed table, and the last staging overlay file, calls it again with the guarded block
-- at the end of this file. Idempotent: safe to run again.

create schema if not exists bm_private;
revoke all on schema bm_private from public, anon, authenticated;

-- ---------- health_consents ----------
create table if not exists public.health_consents (
  user_id      uuid primary key references auth.users (id) on delete cascade,
  version      text not null,
  consented_at timestamptz not null default now()
);

alter table public.health_consents enable row level security;

drop policy if exists "Users can read their own health consent" on public.health_consents;
create policy "Users can read their own health consent" on public.health_consents
  for select to authenticated using ((select auth.uid()) = user_id);

drop policy if exists "Users can record their own health consent" on public.health_consents;
create policy "Users can record their own health consent" on public.health_consents
  for insert to authenticated with check ((select auth.uid()) = user_id);

drop policy if exists "Users can update their own health consent" on public.health_consents;
create policy "Users can update their own health consent" on public.health_consents
  for update to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

drop policy if exists "Users can withdraw their own health consent" on public.health_consents;
create policy "Users can withdraw their own health consent" on public.health_consents
  for delete to authenticated using ((select auth.uid()) = user_id);

revoke all on table public.health_consents from anon, authenticated;
grant select, insert, update, delete on table public.health_consents to authenticated;
grant select, insert, update, delete on table public.health_consents to service_role;

comment on table public.health_consents is
  'Explicit consent to store health data: one row per person (policy version, time). Withdraw = delete the row.';

-- ---------- the list of health tables (the one constant) ----------
create or replace function bm_private.health_tables()
returns text[]
language sql
immutable
set search_path = ''
as $$
  select array['saved_results', 'weight_log', 'body_measurements', 'progress_photo_sessions', 'progress_photos', 'habits', 'profiles']::text[]
$$;
revoke all on function bm_private.health_tables() from public, anon, authenticated;

-- ---------- the trigger ----------
create or replace function bm_private.require_health_consent()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
-- Security definer, so the consent lookup never depends on the caller's row-level security: it reads the consent
-- rows of the row's owner (new.user_id) only, and only once that owner is known to be the caller. Who the caller is
-- comes from the JWT claims alone (inside this function the role is its owner, so the role tells nothing).
declare
  claims text := nullif(pg_catalog.btrim(coalesce(pg_catalog.current_setting('request.jwt.claims', true), '')), '');
  legacy_sub text := nullif(pg_catalog.btrim(coalesce(pg_catalog.current_setting('request.jwt.claim.sub', true), '')), '');
  legacy_role text := nullif(pg_catalog.btrim(coalesce(pg_catalog.current_setting('request.jwt.claim.role', true), '')), '');
  j jsonb;
  owner uuid;
  foreign_row boolean;
  gated boolean;
  member boolean;
  has_photo boolean;
  -- the profiles columns that hold a weight goal (the inventory's 'Weight goal' row)
  goal_cols constant text[] := array['weight_goal', 'weight_goal_unit', 'goal_mode', 'goal_start', 'milestone_step', 'goal_range_low', 'goal_range_high'];
  nj jsonb;
  oj jsonb;
begin
  -- 1. Exempt: no JWT at all (SQL editor, migrations, maintenance), or the service_role key. Decided from the JWT
  --    claims only, never from the database role (security definer functions run as their owner).
  if claims is null and legacy_sub is null and legacy_role is null then
    return new;
  end if;
  if claims is not null then
    begin
      j := claims::jsonb;
    exception when others then
      j := null;                                   -- unreadable claims are never an exemption
    end;
  end if;
  if coalesce(j ->> 'role', legacy_role) = 'service_role' then
    return new;
  end if;

  -- 2. Whose row: the caller's own is the normal case. A row for another account (or for nobody) is never answered
  --    with consent_required: where consent is missing it is refused like row-level security refuses it (42501),
  --    and otherwise row-level security refuses it (42501) itself, so the answer never tells whether another
  --    account has agreed.
  owner := new.user_id;
  foreign_row := owner is null or owner::text is distinct from coalesce(j ->> 'sub', legacy_sub);

  -- 3. Membership answers before consent. Postgres runs BEFORE row triggers ahead of the row-level security WITH
  --    CHECK, so on a table behind the staging overlay's restrictive "members only" policy a non-member would
  --    otherwise hear consent_required for a write that row-level security refuses anyway. When the caller is not a
  --    member (public.is_member(), from the caller's JWT; on production every signed-in account is one) and this
  --    table carries that restrictive policy, the row goes on unchanged and row-level security refuses it. Only
  --    gated tables defer: Habits (no such policy) is always checked here. No security definer function writes a
  --    gated table, so a deferred row always meets row-level security.
  select exists (select 1 from pg_catalog.pg_policy p
                  where p.polrelid = tg_relid and p.polname = 'members only' and not p.polpermissive) into gated;
  if gated and pg_catalog.to_regprocedure('public.is_member()') is not null then
    execute 'select public.is_member()' into member;
    if not coalesce(member, false) then
      return new;
    end if;
  end if;

  -- 4. profiles: only a weight-goal column being set to a new non-null value needs consent; clearing one never does
  if tg_table_name = 'profiles' then
    nj := pg_catalog.to_jsonb(new);
    oj := case when tg_op = 'UPDATE' then pg_catalog.to_jsonb(old) else '{}'::jsonb end;
    if not exists (select 1 from pg_catalog.unnest(goal_cols) col
                   where coalesce(nj -> col, 'null'::jsonb) operator(pg_catalog.<>) 'null'::jsonb
                     and (nj -> col) is distinct from (oj -> col)) then
      return new;
    end if;
  end if;

  -- 5. saved_results: an INSERT that retries the caller's own result already stored (same client_id) passes
  if tg_table_name = 'saved_results' and tg_op = 'INSERT' and not foreign_row then
    if exists (select 1 from public.saved_results s where s.user_id = owner and s.client_id = new.client_id) then
      return new;
    end if;
  end if;

  -- 6. the row owner's consent rows (only theirs), read whatever row-level security would show the caller
  if owner is null or not exists (select 1 from public.health_consents c where c.user_id = owner) then
    if foreign_row then
      raise exception 'new row violates row-level security policy for table "%"', tg_table_name using errcode = '42501';
    end if;
    raise exception 'consent_required' using errcode = 'P0001', hint = 'consent_required';
  end if;

  if tg_table_name in ('progress_photo_sessions', 'progress_photos') then
    has_photo := false;                            -- no photo_consents table yet: nobody has photo consent
    if pg_catalog.to_regclass('public.photo_consents') is not null then
      execute 'select exists (select 1 from public.photo_consents p where p.user_id = $1)' into has_photo using owner;
    end if;
    if not coalesce(has_photo, false) then
      if foreign_row then
        raise exception 'new row violates row-level security policy for table "%"', tg_table_name using errcode = '42501';
      end if;
      raise exception 'consent_required' using errcode = 'P0001', hint = 'consent_required';
    end if;
  end if;

  return new;
end;
$$;

comment on function bm_private.require_health_consent() is
  'Refuses new or edited health rows (P0001 consent_required) for a caller''s JWT without a health_consents row (photos: also photo_consents). Security definer: reads only the row owner''s consent rows, after the exemption and members-only checks; another account''s row is answered 42501, never consent_required. Deletes are never checked. Exempt: no JWT claims, service_role.';
revoke all on function bm_private.require_health_consent() from public, anon, authenticated;

-- ---------- attach it to every health table that exists ----------
create or replace function bm_private.attach_health_consent()
returns void
language plpgsql
set search_path = ''
as $$
declare
  t text;
begin
  foreach t in array bm_private.health_tables() loop
    if to_regclass('public.' || t) is not null then
      execute format('drop trigger if exists bm_10_health_consent on public.%I', t);
      execute format('create trigger bm_10_health_consent before insert or update on public.%I '
                  || 'for each row execute function bm_private.require_health_consent()', t);
    end if;
  end loop;
end;
$$;

comment on function bm_private.attach_health_consent() is
  'Attaches trigger bm_10_health_consent to every health table that exists. Idempotent; called again by each later health-table file.';
revoke all on function bm_private.attach_health_consent() from public, anon, authenticated;

do $$ begin if to_regprocedure('bm_private.attach_health_consent()') is not null then perform bm_private.attach_health_consent(); end if; end $$;
