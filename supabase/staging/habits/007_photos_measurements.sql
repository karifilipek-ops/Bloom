-- Bodymath: body measurement details and progress photos. STAGING / TEST ONLY (see README). Never run on production.
-- Run after 006_xp_rewards.sql (it creates body_measurements). Safe to run more than once.
--
-- * body_measurements gets the side (left/right, for upper arm and thigh) and the method each reading was taken
--   with, so readings taken a different way are never silently mixed.
-- * Progress photos: one dated session per account per date, holding optional front, side and back photos. The image
--   files live in the private Storage bucket "progress-photos", under a folder named after the account's id; rows and
--   files are readable and changeable by their owner only (also for direct API requests). Crop/alignment is stored
--   as numbers next to the photo; the image itself is kept as taken.
-- * Deleting: rows go with the account (cascade); the files are removed by the page through the Storage API before
--   the account is deleted (Supabase doesn't allow deleting Storage files from SQL).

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

-- ---------- measurements: side and method ----------
alter table public.body_measurements add column if not exists side text;
alter table public.body_measurements add column if not exists method text;
alter table public.body_measurements drop constraint if exists body_measurements_side_check;
alter table public.body_measurements add constraint body_measurements_side_check check (side is null or side in ('left', 'right'));
alter table public.body_measurements drop constraint if exists body_measurements_method_check;
alter table public.body_measurements add constraint body_measurements_method_check check (method is null or method ~ '^[a-z][a-z0-9_]{0,23}$');

-- ---------- progress photo sessions ----------
create table if not exists public.progress_photo_sessions (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  taken_on   date not null check (taken_on >= date '2000-01-01'),     -- the date the photos were taken (local date)
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint progress_photo_sessions_one_per_day unique (user_id, taken_on),
  constraint progress_photo_sessions_id_user unique (id, user_id)
);

-- ---------- progress photos (one per angle per session) ----------
create table if not exists public.progress_photos (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  session_id  uuid not null,
  angle       text not null check (angle in ('front', 'side', 'back')),
  path        text not null,                     -- the photo, in Storage (progress-photos/<user id>/...)
  thumb_path  text not null,                     -- a small copy for the timeline
  mask_path   text,                              -- the person outline (for the camera's silhouette guide), made on the device
  width       int check (width between 1 and 10000),
  height      int check (height between 1 and 10000),
  adjust      jsonb not null default '{}'::jsonb   -- position / uniform scale / rotation, applied when shown
              check (jsonb_typeof(adjust) = 'object' and pg_column_size(adjust) <= 512),
  source      text not null check (source in ('camera', 'upload')),
  captured_at timestamptz,                       -- from the photo's own metadata, when it had one
  created_at  timestamptz not null default now(),  -- when it was uploaded (not when it was taken)
  updated_at  timestamptz not null default now(),
  constraint progress_photos_one_per_angle unique (session_id, angle),
  constraint progress_photos_session_owner foreign key (session_id, user_id) references public.progress_photo_sessions (id, user_id) on delete cascade,
  constraint progress_photos_paths_own check (
    path like user_id::text || '/%' and thumb_path like user_id::text || '/%' and (mask_path is null or mask_path like user_id::text || '/%'))
);
create index if not exists progress_photos_user_idx on public.progress_photos (user_id);

drop trigger if exists progress_photo_sessions_set_updated_at on public.progress_photo_sessions;
create trigger progress_photo_sessions_set_updated_at before update on public.progress_photo_sessions for each row execute function public.set_updated_at();
drop trigger if exists progress_photos_set_updated_at on public.progress_photos;
create trigger progress_photos_set_updated_at before update on public.progress_photos for each row execute function public.set_updated_at();

alter table public.progress_photo_sessions enable row level security;
alter table public.progress_photos enable row level security;
do $$
declare t text;
begin
  foreach t in array array['progress_photo_sessions', 'progress_photos'] loop
    execute format('drop policy if exists "%1$s: own select" on public.%1$I', t);
    execute format('create policy "%1$s: own select" on public.%1$I for select to authenticated using ((select auth.uid()) = user_id)', t);
    execute format('drop policy if exists "%1$s: own insert" on public.%1$I', t);
    execute format('create policy "%1$s: own insert" on public.%1$I for insert to authenticated with check ((select auth.uid()) = user_id)', t);
    execute format('drop policy if exists "%1$s: own update" on public.%1$I', t);
    execute format('create policy "%1$s: own update" on public.%1$I for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id)', t);
    execute format('drop policy if exists "%1$s: own delete" on public.%1$I', t);
    execute format('create policy "%1$s: own delete" on public.%1$I for delete to authenticated using ((select auth.uid()) = user_id)', t);
    execute format('revoke all on table public.%I from anon, authenticated', t);
    execute format('grant select, insert, update, delete on table public.%I to authenticated, service_role', t);
  end loop;
end $$;

-- ---------- private Storage bucket, owner-only files ----------
do $$
begin
  if to_regclass('storage.buckets') is null then raise warning 'Storage not found: progress photos need Supabase Storage'; return; end if;
  insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('progress-photos', 'progress-photos', false, 10485760, array['image/jpeg', 'image/png', 'image/webp'])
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
end $$;
