-- Recent car searches, kept with the member's account (the owner, 2026-12-16, on the plan for the
-- Marketplace's search screen: "Recent searches are saved to the member's account (up to five; they
-- appear in the member's data download and go when the account is deleted)").
--
-- One row a member: the list itself, newest first, as the search screen shows it. It is the
-- member's own and nobody else's: no admin screen reads it, and no one but its owner can.
--
-- Purely additive: one new table with its policies, a trigger and a rate limit. Nothing the live
-- app calls changes what it does.

create table public.vehicle_search_recents (
  -- Goes with the account.
  user_id uuid primary key references public.profiles (id) on delete cascade,
  -- [{ "id", "label", "extraFilters", "params" }], newest first. `params` is a query
  -- string of filters a search can show (no place, no page). The app writes it and reads it back
  -- through the same rules (packages/shared/src/logic/vehicle-search.ts), so nothing in here is
  -- trusted as it stands: a member can write anything into their own row, and only they see it.
  searches jsonb not null default '[]'::jsonb,
  updated_at timestamptz not null default now(),
  constraint vehicle_search_recents_short_list check (
    case
      when jsonb_typeof(searches) = 'array'
        then jsonb_array_length(searches) <= 5 and octet_length(searches::text) <= 16000
      else false
    end
  )
);

alter table public.vehicle_search_recents enable row level security;

revoke all on public.vehicle_search_recents from anon, authenticated;
grant select, insert, update, delete on public.vehicle_search_recents to authenticated;

create policy "Members read their own recent searches" on public.vehicle_search_recents
  for select to authenticated
  using (user_id = (select auth.uid()));
create policy "Members save their own recent searches" on public.vehicle_search_recents
  for insert to authenticated
  with check (user_id = (select auth.uid()));
create policy "Members change their own recent searches" on public.vehicle_search_recents
  for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));
create policy "Members clear their own recent searches" on public.vehicle_search_recents
  for delete to authenticated
  using (user_id = (select auth.uid()));

-- A search, a removal, "Clear all" and "Undo" each save the list once. Clearing by deleting the row
-- is never counted.
insert into private.rate_limit_buckets (bucket, max_count, window_seconds) values
  ('vehicle_search_save', 120, 3600),
  ('vehicle_search_save', 600, 86400);

-- Stamps the time before a write and counts the save after it. After, because only then has the
-- row passed the member's own-row rule (a count taken before would answer for anyone's row, and
-- say whether they had one); and a save over a list already there (insert ... on conflict do
-- update) fires the after trigger once, for the insert or for the update, never both.
create function private.vehicle_search_recents_write()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_when = 'BEFORE' then
    new.updated_at := now();
    return new;
  end if;
  perform private.enforce_rate_limit('vehicle_search_save');
  return null;
end;
$$;

revoke all on function private.vehicle_search_recents_write() from public, anon, authenticated;

create trigger vehicle_search_recents_stamp
  before insert or update on public.vehicle_search_recents
  for each row execute function private.vehicle_search_recents_write();

create trigger vehicle_search_recents_count
  after insert or update on public.vehicle_search_recents
  for each row execute function private.vehicle_search_recents_write();
