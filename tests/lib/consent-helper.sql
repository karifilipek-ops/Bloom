-- t_consent(uid): records health-data consent for a test user (C9), so fixtures that write health rows as that user
-- pass the consent trigger (supabase/migrations/20261220000200_consent.sql). Inserts a health_consents row, and a
-- photo_consents row only when that table exists. Any other required photo_consents column gets a plain test value
-- by type, so this keeps working whatever columns the photos migration gives that table. Safe to call twice.
-- Loaded by the DB harnesses in front of their test SQL. Tests only; never run against a real project.
create or replace function public.t_consent(u uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  cols text := 'user_id';
  vals text := '$1';
  c record;
begin
  if to_regclass('public.health_consents') is not null then
    execute 'insert into public.health_consents (user_id, version) values ($1, ''test'') on conflict (user_id) do nothing' using u;
  end if;
  if to_regclass('public.photo_consents') is not null then
    for c in
      select a.attname, format_type(a.atttypid, a.atttypmod) as typ
      from pg_attribute a
      where a.attrelid = 'public.photo_consents'::regclass and a.attnum > 0 and not a.attisdropped
        and a.attnotnull and not a.atthasdef and a.attidentity = '' and a.attgenerated = '' and a.attname <> 'user_id'
    loop
      cols := cols || ', ' || quote_ident(c.attname);
      vals := vals || ', ' || case
        when c.typ = 'boolean' then 'true'
        when c.typ in ('integer', 'smallint', 'bigint', 'numeric') then '18'
        when c.typ like 'timestamp%' then 'now()'
        when c.typ = 'date' then 'current_date'
        else quote_literal('test') || '::' || c.typ
      end;
    end loop;
    execute format('insert into public.photo_consents (%s) values (%s) on conflict do nothing', cols, vals) using u;
  end if;
end $$;
grant execute on function public.t_consent(uuid) to authenticated, anon, service_role;
