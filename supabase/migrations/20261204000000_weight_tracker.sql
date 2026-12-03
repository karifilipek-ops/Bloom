-- bodymath.io: Trending Weight Tracker.
-- weight_log gains notes, tags and an edit time (used to settle the same date in two places: newest edit wins).
-- profiles gains the tracker's goal settings. weight_goal stays the one target weight, shared with the profile.
-- delete_my_account() already removes weight_log and profiles rows, so nothing new is left behind.
-- Safe to run more than once.

-- ---------- weight_log: notes, tags, last edit ----------
alter table public.weight_log add column if not exists note text;
alter table public.weight_log add column if not exists tags text[] not null default '{}';
alter table public.weight_log add column if not exists updated_at timestamptz not null default now();

alter table public.weight_log drop constraint if exists weight_log_note_length;
alter table public.weight_log add constraint weight_log_note_length
  check (note is null or char_length(note) <= 280);

-- the tag list itself lives in the site's code; the database only keeps it small
alter table public.weight_log drop constraint if exists weight_log_tags_size;
alter table public.weight_log add constraint weight_log_tags_size
  check (cardinality(tags) <= 12 and char_length(array_to_string(tags, ',')) <= 400);

drop trigger if exists weight_log_set_updated_at on public.weight_log;
create trigger weight_log_set_updated_at
  before update on public.weight_log
  for each row execute function public.set_updated_at();

-- ---------- profiles: tracker goal settings ----------
alter table public.profiles add column if not exists goal_mode text;
alter table public.profiles add column if not exists goal_start numeric(5, 1);       -- trend weight when the goal was set
alter table public.profiles add column if not exists milestone_step numeric(4, 1);
alter table public.profiles add column if not exists goal_range_low numeric(5, 1);   -- maintain mode
alter table public.profiles add column if not exists goal_range_high numeric(5, 1);
alter table public.profiles add column if not exists preferred_unit text;
alter table public.profiles add column if not exists notes_notice_seen boolean not null default false;

alter table public.profiles drop constraint if exists profiles_goal_mode_check;
alter table public.profiles add constraint profiles_goal_mode_check
  check (goal_mode is null or goal_mode in ('lose', 'gain', 'maintain'));
alter table public.profiles drop constraint if exists profiles_preferred_unit_check;
alter table public.profiles add constraint profiles_preferred_unit_check
  check (preferred_unit is null or preferred_unit in ('lb', 'kg'));
alter table public.profiles drop constraint if exists profiles_goal_numbers_check;
alter table public.profiles add constraint profiles_goal_numbers_check check (
  (goal_start is null or (goal_start > 0 and goal_start < 1500)) and
  (milestone_step is null or (milestone_step > 0 and milestone_step <= 100)) and
  (goal_range_low is null or (goal_range_low > 0 and goal_range_low < 1500)) and
  (goal_range_high is null or (goal_range_high > 0 and goal_range_high < 1500)) and
  (goal_range_low is null or goal_range_high is null or goal_range_low <= goal_range_high)
);

-- weight_goal_unit is now the unit for every goal number (target, start, step, range), so maintain mode can
-- have a range without a single target. Replaces the old "goal and unit together" rule.
alter table public.profiles drop constraint if exists weight_goal_has_unit;
alter table public.profiles drop constraint if exists goal_numbers_have_unit;
alter table public.profiles add constraint goal_numbers_have_unit check (
  weight_goal_unit is not null or
  (weight_goal is null and goal_start is null and milestone_step is null and goal_range_low is null and goal_range_high is null)
);
