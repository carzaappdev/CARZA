-- Times the app can show: a time zone both the database and the app know by name, and an event that
-- starts within five years.

-- As it was (20261024223759_foundation_extensions_enums_helpers.sql), for real names only. Postgres also
-- takes an abbreviation ("PDT") and reads any word with a number behind it as a rule of its own
-- ("Foo+5"); the app knows neither. What is left is Area/City, which has no digits, Etc/GMT with its
-- offset, and the few plain names a device in the US can still report.
create or replace function private.is_valid_timezone(tz text)
returns boolean
language plpgsql
immutable
set search_path = ''
as $$
begin
  if tz !~ '^[A-Z][A-Za-z_]*(/[A-Z][A-Za-z_-]*)+$'
     and tz !~ '^Etc/GMT(\+([0-9]|1[0-2])|-([0-9]|1[0-4]))$'
     and tz not in ('UTC', 'GMT', 'EST', 'MST', 'HST', 'EST5EDT', 'CST6CDT', 'MST7MDT', 'PST8PDT') then
    return false;
  end if;
  perform now() at time zone tz;
  return true;
exception when others then
  return false;
end;
$$;

-- (The form says so first, in words. The end is at most a week after the start already.)
alter table public.events
  add constraint events_start_not_far_off
  check (starts_at - created_at < interval '1826 days');
