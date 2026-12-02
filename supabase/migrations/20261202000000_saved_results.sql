-- saved_results: calculator results a signed-in user chose to save.
-- One row per save (every save is a snapshot). Users can only see, add and delete their own rows.

create table if not exists public.saved_results (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null default auth.uid() references auth.users (id) on delete cascade,
  -- Calculator name. Validated against the current list in the site's code; the database only
  -- checks it's a sensible slug, so new calculators need no database change.
  calculator    text not null check (calculator ~ '^[a-z0-9][a-z0-9_-]{0,63}$'),
  inputs        jsonb not null default '{}'::jsonb
                check (jsonb_typeof(inputs) = 'object' and pg_column_size(inputs) <= 8192),
  results       jsonb not null default '{}'::jsonb
                check (jsonb_typeof(results) = 'object' and pg_column_size(results) <= 8192),
  -- Random id made in the browser when Save is tapped; makes uploads safe to retry (no duplicates).
  client_id     uuid not null,
  calculated_at timestamptz not null default now(),
  saved_at      timestamptz not null default now(),
  constraint saved_results_user_client_unique unique (user_id, client_id)
);

create index if not exists saved_results_user_calculated_idx
  on public.saved_results (user_id, calculated_at desc);

-- Row-level security: each signed-in user only touches their own rows.
alter table public.saved_results enable row level security;

drop policy if exists "Users can read their own saved results" on public.saved_results;
create policy "Users can read their own saved results"
  on public.saved_results for select
  to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists "Users can save their own results" on public.saved_results;
create policy "Users can save their own results"
  on public.saved_results for insert
  to authenticated
  with check ((select auth.uid()) = user_id);

drop policy if exists "Users can delete their own saved results" on public.saved_results;
create policy "Users can delete their own saved results"
  on public.saved_results for delete
  to authenticated
  using ((select auth.uid()) = user_id);

-- Data API access: signed-in users only (no updates: saves are snapshots). Logged-out visitors get nothing.
revoke all on table public.saved_results from anon, authenticated;
grant select, insert, delete on table public.saved_results to authenticated;
grant select, insert, update, delete on table public.saved_results to service_role;
