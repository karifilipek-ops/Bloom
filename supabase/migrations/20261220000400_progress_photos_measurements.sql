-- bodymath.io: body measurements and progress photos. The single source of the photo and measurement schema, for
-- production and (through setup-all.sql) staging alike.
--
--   * body_measurements: one dated value per measurement, side (left/right) and day; how it was taken (method).
--   * progress_photo_sessions (one per account per date) and progress_photos (front, side and back, one each per date).
--     The files live in the private Storage bucket progress-photos, in a folder named after the account id.
--   * photo_consents: the account's photo consent (version and time), one row per account.
--   * Per-account limits (photo_limits), the future-date guards, and the storage limit rule.
--   * The client functions: save_progress_photo, delete_progress_photos, photo_usage, withdraw_photo_consent.
--     The server-only function photo_orphans (the daily file sweep).
-- Every table is "own rows only". No environment checks, no invite gate (the staging overlay adds the members rule),
-- no schedules. Safe to run more than once, and on a staging project that already has the older staging tables:
-- every table, constraint, policy and the bucket converge to what is written here.

-- unique ... nulls not distinct (body_measurements) needs PostgreSQL 15 or later
do $$
begin
  if current_setting('server_version_num')::int < 150000 then
    raise exception 'Needs PostgreSQL 15+ (unique nulls not distinct)';
  end if;
end $$;

-- ============================================================================================================
-- body_measurements
-- ============================================================================================================
create table if not exists public.body_measurements (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  kind        text not null,
  measured_on date not null,
  value       numeric(5, 1) not null,
  unit        text not null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  side        text,                                   -- left or right (upper arm, thigh); null for the others
  method      text                                    -- how it was taken, e.g. mid_relaxed
);
alter table public.body_measurements add column if not exists side text;
alter table public.body_measurements add column if not exists method text;

alter table public.body_measurements drop constraint if exists body_measurements_kind_check;
alter table public.body_measurements add constraint body_measurements_kind_check
  check (kind in ('waist', 'hips', 'chest', 'neck', 'arm', 'forearm', 'thigh', 'calf', 'shoulders'));
alter table public.body_measurements drop constraint if exists body_measurements_measured_on_check;
alter table public.body_measurements add constraint body_measurements_measured_on_check check (measured_on >= date '2000-01-01');
alter table public.body_measurements drop constraint if exists body_measurements_value_check;
alter table public.body_measurements add constraint body_measurements_value_check check (value > 0 and value < 500);
alter table public.body_measurements drop constraint if exists body_measurements_unit_check;
alter table public.body_measurements add constraint body_measurements_unit_check check (unit in ('in', 'cm'));
alter table public.body_measurements drop constraint if exists body_measurements_side_check;
alter table public.body_measurements add constraint body_measurements_side_check check (side is null or side in ('left', 'right'));
alter table public.body_measurements drop constraint if exists body_measurements_method_check;
alter table public.body_measurements add constraint body_measurements_method_check check (method is null or method ~ '^[a-z][a-z0-9_]{0,23}$');

-- one reading per measurement, side and day; left and right of one day are two readings, a null side is one value
do $$
begin
  if not exists (select 1 from pg_constraint where conrelid = 'public.body_measurements'::regclass and conname = 'body_measurements_one_per_day'
                   and pg_get_constraintdef(oid) = 'UNIQUE NULLS NOT DISTINCT (user_id, kind, side, measured_on)') then
    alter table public.body_measurements drop constraint if exists body_measurements_one_per_day;
    alter table public.body_measurements add constraint body_measurements_one_per_day unique nulls not distinct (user_id, kind, side, measured_on);
  end if;
end $$;

drop trigger if exists body_measurements_set_updated_at on public.body_measurements;
create trigger body_measurements_set_updated_at before update on public.body_measurements
  for each row execute function public.set_updated_at();

-- A reading may be dated at most one day after today in UTC (the day after covers every time zone already on
-- tomorrow). It reads no limits, so it runs as the caller (security invoker). If it ever reads photo_limits or calls
-- photo_limit, it must become `security definer set search_path = ''` like progress_photo_sessions_guard below.
create or replace function public.body_measurements_date_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.measured_on > (now() at time zone 'utc')::date + 1 then
    raise exception 'That date is in the future' using errcode = 'P0001', hint = 'measure_future_date';
  end if;
  return new;
end;
$$;
revoke all on function public.body_measurements_date_guard() from public, anon, authenticated;
drop trigger if exists body_measurements_date_guard on public.body_measurements;
create trigger body_measurements_date_guard before insert or update of measured_on on public.body_measurements
  for each row execute function public.body_measurements_date_guard();

alter table public.body_measurements enable row level security;
drop policy if exists "Users can read their own measurements" on public.body_measurements;
create policy "Users can read their own measurements" on public.body_measurements for select to authenticated
  using ((select auth.uid()) = user_id);
drop policy if exists "Users can add their own measurements" on public.body_measurements;
create policy "Users can add their own measurements" on public.body_measurements for insert to authenticated
  with check ((select auth.uid()) = user_id);
drop policy if exists "Users can change their own measurements" on public.body_measurements;
create policy "Users can change their own measurements" on public.body_measurements for update to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
drop policy if exists "Users can delete their own measurements" on public.body_measurements;
create policy "Users can delete their own measurements" on public.body_measurements for delete to authenticated
  using ((select auth.uid()) = user_id);
revoke all on table public.body_measurements from public, anon, authenticated;
grant select, insert, update, delete on table public.body_measurements to authenticated, service_role;

-- ============================================================================================================
-- progress photo sessions (one per account per date) and photos (one per angle per session)
-- ============================================================================================================
create table if not exists public.progress_photo_sessions (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  taken_on   date not null,                           -- the date the photos were taken (local date)
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint progress_photo_sessions_one_per_day unique (user_id, taken_on),
  constraint progress_photo_sessions_id_user unique (id, user_id)
);
alter table public.progress_photo_sessions drop constraint if exists progress_photo_sessions_taken_on_check;
alter table public.progress_photo_sessions add constraint progress_photo_sessions_taken_on_check check (taken_on >= date '2000-01-01');

create table if not exists public.progress_photos (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  session_id  uuid not null,
  angle       text not null,
  path        text not null,                          -- the photo, in Storage (progress-photos/<user id>/...)
  thumb_path  text not null,                          -- a small copy for the timeline
  mask_path   text,                                   -- the person outline (the camera's silhouette guide), made on the device
  width       int,
  height      int,
  adjust      jsonb not null default '{}'::jsonb,     -- position, uniform scale and rotation, applied when shown
  source      text not null,
  captured_at timestamptz,                            -- from the photo's own metadata, when it had one
  created_at  timestamptz not null default now(),     -- when it was uploaded (not when it was taken)
  updated_at  timestamptz not null default now(),
  constraint progress_photos_one_per_angle unique (session_id, angle),
  constraint progress_photos_session_owner foreign key (session_id, user_id)
    references public.progress_photo_sessions (id, user_id) on delete cascade
);
alter table public.progress_photos drop constraint if exists progress_photos_angle_check;
alter table public.progress_photos add constraint progress_photos_angle_check check (angle in ('front', 'side', 'back'));
alter table public.progress_photos drop constraint if exists progress_photos_width_check;
alter table public.progress_photos add constraint progress_photos_width_check check (width between 1 and 10000);
alter table public.progress_photos drop constraint if exists progress_photos_height_check;
alter table public.progress_photos add constraint progress_photos_height_check check (height between 1 and 10000);
alter table public.progress_photos drop constraint if exists progress_photos_adjust_check;
alter table public.progress_photos add constraint progress_photos_adjust_check
  check (jsonb_typeof(adjust) = 'object' and pg_column_size(adjust) <= 512);
alter table public.progress_photos drop constraint if exists progress_photos_source_check;
alter table public.progress_photos add constraint progress_photos_source_check check (source in ('camera', 'upload'));
alter table public.progress_photos drop constraint if exists progress_photos_paths_own;
alter table public.progress_photos add constraint progress_photos_paths_own check (
  path like user_id::text || '/%' and thumb_path like user_id::text || '/%' and (mask_path is null or mask_path like user_id::text || '/%'));
create index if not exists progress_photos_user_idx on public.progress_photos (user_id);

drop trigger if exists progress_photo_sessions_set_updated_at on public.progress_photo_sessions;
create trigger progress_photo_sessions_set_updated_at before update on public.progress_photo_sessions
  for each row execute function public.set_updated_at();
drop trigger if exists progress_photos_set_updated_at on public.progress_photos;
create trigger progress_photos_set_updated_at before update on public.progress_photos
  for each row execute function public.set_updated_at();

-- ============================================================================================================
-- photo consent (one row per account; the client writes the policy version it showed)
-- ============================================================================================================
create table if not exists public.photo_consents (
  user_id      uuid primary key references auth.users (id) on delete cascade,
  consented_at timestamptz not null default now(),
  version      text not null
);
alter table public.photo_consents drop constraint if exists photo_consents_version_check;
alter table public.photo_consents add constraint photo_consents_version_check check (char_length(version) between 1 and 64);

-- own rows only, for the photo tables and the consent row
do $$
declare t text;
begin
  foreach t in array array['progress_photo_sessions', 'progress_photos', 'photo_consents'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists "%1$s: own select" on public.%1$I', t);
    execute format('create policy "%1$s: own select" on public.%1$I for select to authenticated using ((select auth.uid()) = user_id)', t);
    execute format('drop policy if exists "%1$s: own insert" on public.%1$I', t);
    execute format('create policy "%1$s: own insert" on public.%1$I for insert to authenticated with check ((select auth.uid()) = user_id)', t);
    execute format('drop policy if exists "%1$s: own update" on public.%1$I', t);
    execute format('create policy "%1$s: own update" on public.%1$I for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id)', t);
    execute format('drop policy if exists "%1$s: own delete" on public.%1$I', t);
    execute format('create policy "%1$s: own delete" on public.%1$I for delete to authenticated using ((select auth.uid()) = user_id)', t);
    execute format('revoke all on table public.%I from public, anon, authenticated', t);
    execute format('grant select, insert, update, delete on table public.%I to authenticated, service_role', t);
  end loop;
end $$;

-- ============================================================================================================
-- per-account limits
-- ============================================================================================================
-- One row. The defaults agree with each other: 1,100 dates x 3 angles x 3 files (full, thumbnail, outline mask)
-- = 9,900 files, under 10,000; 1,100 x 3 x (1.2 MB full + 0.05 MB thumbnail + 0.05 MB mask) = about 4.3 GB, under
-- 5 GB. So the date limit is normally the one that binds. Each file is at most 4 MB (the bucket, below).
-- No client can read or change this table; an administrator can (update public.photo_limits set ...).
create table if not exists public.photo_limits (
  id       boolean primary key default true check (id),
  sessions int not null default 1100 check (sessions > 0),
  files    int not null default 10000 check (files > 0),
  bytes    bigint not null default 5368709120 check (bytes > 0)
);
insert into public.photo_limits (id) values (true) on conflict (id) do nothing;
alter table public.photo_limits enable row level security;
revoke all on table public.photo_limits from public, anon, authenticated;
grant select, insert, update, delete on table public.photo_limits to service_role;

-- photo_limit('sessions' | 'files' | 'bytes'). Definer-internal: only the functions below call it.
create or replace function public.photo_limit(p_kind text)
returns bigint
language plpgsql
stable
security definer
set search_path = ''
as $$
declare v bigint;
begin
  select case p_kind when 'sessions' then l.sessions::bigint when 'files' then l.files::bigint when 'bytes' then l.bytes end
    into v from public.photo_limits l where l.id;
  if v is null then
    v := case p_kind when 'sessions' then 1100 when 'files' then 10000 when 'bytes' then 5368709120 end;
  end if;
  if v is null then raise exception 'unknown photo limit %', p_kind using errcode = '22023'; end if;
  return v;
end;
$$;
revoke all on function public.photo_limit(text) from public, anon, authenticated;

-- Sessions: no date after tomorrow (UTC), and at most photo_limit('sessions') dates per account. A new angle or a
-- replacement on an existing date is never refused: an insert for a date the account already has passes through
-- (save_progress_photo's ON CONFLICT handles it). Security definer, so its call to photo_limit runs as the owner,
-- not as the inserting role. The advisory lock makes concurrent inserts for one account count one at a time.
create or replace function public.progress_photo_sessions_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare n bigint;
begin
  if new.taken_on > (now() at time zone 'utc')::date + 1 then
    raise exception 'That date is in the future' using errcode = 'P0001', hint = 'photo_future_date';
  end if;
  if tg_op = 'INSERT' then
    perform pg_advisory_xact_lock(hashtext('progress_photo_sessions:' || new.user_id::text));
    if exists (select 1 from public.progress_photo_sessions s where s.user_id = new.user_id and s.taken_on = new.taken_on) then
      return new;
    end if;
    select count(*) into n from public.progress_photo_sessions s where s.user_id = new.user_id;
    if n >= public.photo_limit('sessions') then
      raise exception 'You have reached the limit of photo dates' using errcode = 'P0001', hint = 'photo_session_limit';
    end if;
  end if;
  return new;
end;
$$;
revoke all on function public.progress_photo_sessions_guard() from public, anon, authenticated;
drop trigger if exists progress_photo_sessions_guard on public.progress_photo_sessions;
create trigger progress_photo_sessions_guard before insert or update of taken_on on public.progress_photo_sessions
  for each row execute function public.progress_photo_sessions_guard();

-- The caller's progress-photos files: fewer than photo_limit('files'), and fewer than photo_limit('bytes') in total.
-- Used by the storage rule below (so signed-in users need EXECUTE).
create or replace function public.photo_storage_ok()
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare u uuid := auth.uid(); n bigint; b bigint;
begin
  if u is null then return false; end if;
  select count(*), coalesce(sum(case when o.metadata->>'size' ~ '^[0-9]{1,18}$' then (o.metadata->>'size')::bigint else 0 end), 0)
    into n, b
    from storage.objects o
   where o.bucket_id = 'progress-photos' and o.name like u::text || '/%';
  return n < public.photo_limit('files') and b < public.photo_limit('bytes');
end;
$$;
revoke all on function public.photo_storage_ok() from public, anon, authenticated;
grant execute on function public.photo_storage_ok() to authenticated;

-- What the signed-in account uses, and its limits: {sessions, files, bytes, limits: {sessions, files, bytes}}
create or replace function public.photo_usage()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare u uuid := auth.uid(); s bigint; n bigint; b bigint;
begin
  if u is null then raise exception 'sign in first' using errcode = '28000'; end if;
  select count(*) into s from public.progress_photo_sessions x where x.user_id = u;
  select count(*), coalesce(sum(case when o.metadata->>'size' ~ '^[0-9]{1,18}$' then (o.metadata->>'size')::bigint else 0 end), 0)
    into n, b
    from storage.objects o
   where o.bucket_id = 'progress-photos' and o.name like u::text || '/%';
  return jsonb_build_object('sessions', s, 'files', n, 'bytes', b,
    'limits', jsonb_build_object('sessions', public.photo_limit('sessions'), 'files', public.photo_limit('files'), 'bytes', public.photo_limit('bytes')));
end;
$$;
revoke all on function public.photo_usage() from public, anon, authenticated;
grant execute on function public.photo_usage() to authenticated;

-- ============================================================================================================
-- the private bucket and its rules: each account reaches only its own folder; uploads stay within the limits
-- ============================================================================================================
do $$
begin
  if to_regclass('storage.buckets') is null or to_regclass('storage.objects') is null then
    raise warning 'Storage not found: progress photos need Supabase Storage';
    return;
  end if;
  insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('progress-photos', 'progress-photos', false, 4194304, array['image/jpeg', 'image/png'])
  on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;
  execute 'drop policy if exists "progress-photos: own read" on storage.objects';
  execute $p$create policy "progress-photos: own read" on storage.objects for select to authenticated
    using (bucket_id = 'progress-photos' and (storage.foldername(name))[1] = (select auth.uid())::text)$p$;
  execute 'drop policy if exists "progress-photos: own upload" on storage.objects';
  execute $p$create policy "progress-photos: own upload" on storage.objects for insert to authenticated
    with check (bucket_id = 'progress-photos' and (storage.foldername(name))[1] = (select auth.uid())::text)$p$;
  execute 'drop policy if exists "progress-photos: own change" on storage.objects';
  execute $p$create policy "progress-photos: own change" on storage.objects for update to authenticated
    using (bucket_id = 'progress-photos' and (storage.foldername(name))[1] = (select auth.uid())::text)
    with check (bucket_id = 'progress-photos' and (storage.foldername(name))[1] = (select auth.uid())::text)$p$;
  execute 'drop policy if exists "progress-photos: own delete" on storage.objects';
  execute $p$create policy "progress-photos: own delete" on storage.objects for delete to authenticated
    using (bucket_id = 'progress-photos' and (storage.foldername(name))[1] = (select auth.uid())::text)$p$;
  -- the account's file count and bytes, and (when Storage records them) the file's own size and type
  execute 'drop policy if exists "progress-photos: within limits" on storage.objects';
  execute $p$create policy "progress-photos: within limits" on storage.objects as restrictive for insert to authenticated
    with check (bucket_id <> 'progress-photos' or ((select public.photo_storage_ok())
      and (metadata is null or (
        (case when metadata->>'size' ~ '^[0-9]{1,18}$' then (metadata->>'size')::bigint else 0 end) <= 4194304
        and coalesce(metadata->>'mimetype', 'image/jpeg') in ('image/jpeg', 'image/png')))))$p$;
end $$;

-- ============================================================================================================
-- client functions (run as the caller: row-level security, the members rule on staging and the consent rule apply)
-- ============================================================================================================
-- Save one photo for a date and angle in one transaction: the date's session (created when missing) and the photo row.
-- An existing photo for that date and angle is replaced only when asked: p_replace, or when it is the caller's own
-- earlier attempt (its path is in p_prior_paths). Otherwise: P0001 with hint photo_exists, and nothing changes.
-- Returns {session: {id, taken_on}, photo: <the row>, old: [the replaced photo's file paths, or none]}.
create or replace function public.save_progress_photo(
  p_taken_on date, p_angle text, p_path text, p_thumb_path text, p_width int, p_height int, p_source text,
  p_captured_at timestamptz, p_replace boolean default false, p_prior_paths text[] default '{}')
returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  u uuid := auth.uid();
  sid uuid;
  o public.progress_photos;
  r public.progress_photos;
  old text[] := '{}';
begin
  if u is null then raise exception 'sign in first' using errcode = '28000'; end if;
  select s.id into sid from public.progress_photo_sessions s where s.user_id = u and s.taken_on = p_taken_on;
  if sid is null then
    insert into public.progress_photo_sessions (user_id, taken_on) values (u, p_taken_on)
      on conflict (user_id, taken_on) do nothing returning id into sid;
    if sid is null then        -- created at the same moment by another request
      select s.id into sid from public.progress_photo_sessions s where s.user_id = u and s.taken_on = p_taken_on;
    end if;
  end if;
  select * into o from public.progress_photos p where p.session_id = sid and p.angle = p_angle for update;
  if o.id is null then
    insert into public.progress_photos (user_id, session_id, angle, path, thumb_path, width, height, source, captured_at)
      values (u, sid, p_angle, p_path, p_thumb_path, p_width, p_height, p_source, p_captured_at)
      on conflict (session_id, angle) do nothing returning * into r;
    if r.id is null then       -- another request saved this date and angle between the read and the insert
      select * into o from public.progress_photos p where p.session_id = sid and p.angle = p_angle for update;
    end if;
  end if;
  if r.id is null then
    if not (coalesce(p_replace, false) or (o.path is not null and o.path = any(coalesce(p_prior_paths, '{}')))) then
      raise exception 'A photo for this date and angle is already saved' using errcode = 'P0001', hint = 'photo_exists';
    end if;
    update public.progress_photos p
       set path = p_path, thumb_path = p_thumb_path, mask_path = null, width = p_width, height = p_height,
           adjust = '{}'::jsonb, source = p_source, captured_at = p_captured_at
     where p.id = o.id
     returning * into r;
    old := array_remove(array[o.path, o.thumb_path, o.mask_path], null);
  end if;
  return jsonb_build_object('session', jsonb_build_object('id', sid, 'taken_on', p_taken_on), 'photo', to_jsonb(r), 'old', to_jsonb(old));
end;
$$;
revoke all on function public.save_progress_photo(date, text, text, text, int, int, text, timestamptz, boolean, text[]) from public, anon, authenticated;
grant execute on function public.save_progress_photo(date, text, text, text, int, int, text, timestamptz, boolean, text[]) to authenticated;

-- Delete one photo (p_angle; the date goes too when it was its last photo) or a whole date (no p_angle).
-- Returns every file path of the deleted rows, so the caller removes exactly those files.
create or replace function public.delete_progress_photos(p_session uuid, p_angle text default null)
returns text[]
language plpgsql
security invoker
set search_path = public
as $$
declare u uuid := auth.uid(); paths text[];
begin
  if u is null then raise exception 'sign in first' using errcode = '28000'; end if;
  with d as (
    delete from public.progress_photos p
     where p.session_id = p_session and p.user_id = u and (p_angle is null or p.angle = p_angle)
     returning p.path, p.thumb_path, p.mask_path)
  select coalesce(array_agg(x order by x) filter (where x is not null), '{}') into paths
    from d, unnest(array[d.path, d.thumb_path, d.mask_path]) as x;
  delete from public.progress_photo_sessions s
   where s.id = p_session and s.user_id = u
     and (p_angle is null or not exists (select 1 from public.progress_photos p where p.session_id = s.id));
  return paths;
end;
$$;
revoke all on function public.delete_progress_photos(uuid, text) from public, anon, authenticated;
grant execute on function public.delete_progress_photos(uuid, text) to authenticated;

-- Withdraw photo consent: deletes all of the caller's photo dates and photos and the consent row.
-- Returns every file path of the deleted photos (the caller then removes the files).
create or replace function public.withdraw_photo_consent()
returns text[]
language plpgsql
security invoker
set search_path = public
as $$
declare u uuid := auth.uid(); paths text[];
begin
  if u is null then raise exception 'sign in first' using errcode = '28000'; end if;
  with d as (
    delete from public.progress_photos p where p.user_id = u returning p.path, p.thumb_path, p.mask_path)
  select coalesce(array_agg(x order by x) filter (where x is not null), '{}') into paths
    from d, unnest(array[d.path, d.thumb_path, d.mask_path]) as x;
  delete from public.progress_photo_sessions s where s.user_id = u;
  delete from public.photo_consents c where c.user_id = u;
  return paths;
end;
$$;
revoke all on function public.withdraw_photo_consent() from public, anon, authenticated;
grant execute on function public.withdraw_photo_consent() to authenticated;

-- ============================================================================================================
-- server only: the daily file sweep (service role)
-- ============================================================================================================
-- Files in progress-photos that should not be there: every file in a folder whose account no longer exists, and
-- files that no photo row names (path, thumbnail or mask) once they are more than 24 hours old.
-- Written as two joins (accounts, and every file name the photo rows hold) so the sweep reads each table once,
-- however many files and photos there are, instead of searching an account's photos once per file.
-- A row's paths always sit in its own account's folder (progress_photos_paths_own), so a name held by any row is held
-- by its owner's row.
create or replace function public.photo_orphans(p_limit int default 1000)
returns table (name text)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  return query
  select o.name
    from storage.objects o
    left join auth.users a
      on a.id = case when split_part(o.name, '/', 1) ~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'
                     then split_part(o.name, '/', 1)::uuid end
    left join (select distinct x.n
                 from public.progress_photos p
                 cross join lateral unnest(array[p.path, p.thumb_path, p.mask_path]) as x(n)
                where x.n is not null) r
      on r.n = o.name
   where o.bucket_id = 'progress-photos'
     and (a.id is null or (r.n is null and o.created_at < now() - interval '24 hours'))
   order by o.name
   limit greatest(1, least(coalesce(p_limit, 1000), 1000));
end;
$$;
revoke all on function public.photo_orphans(int) from public, anon, authenticated;
grant execute on function public.photo_orphans(int) to service_role;

-- ============================================================================================================
-- one-time cleanup: dates with no photo left by the old save flow (an hour's grace for a save in progress)
-- ============================================================================================================
delete from public.progress_photo_sessions s
 where not exists (select 1 from public.progress_photos p where p.session_id = s.id)
   and s.created_at < now() - interval '1 hour';

-- last: the health-consent trigger on the tables above, when the consent migration is installed (before or after this one)
do $$ begin if to_regprocedure('bm_private.attach_health_consent()') is not null then perform bm_private.attach_health_consent(); end if; end $$;
