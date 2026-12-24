-- A car's views count people without a Carza account too. Cars have been open to visitors since
-- 2026-12-14, and a dealer's numbers left them out.
--
-- A visitor counts once a day per car for each network address. The address itself never reaches the
-- database: the server sends a keyed hash of it together with the day (apps/web/src/lib/sender-hash.ts),
-- so one day's rows can't be matched to another's, and they are deleted the night after. People who share
-- an address count as one: the number may be a little low, never made up.

-- Which addresses looked at which car today. Only ever read by record_listing_visit. Never exposed.
create table private.listing_visitors (
  listing_id uuid not null references public.listings (id) on delete cascade,
  visitor text not null check (visitor ~ '^[0-9a-f]{64}$'),
  day date not null,
  primary key (listing_id, visitor, day)
);
create index listing_visitors_visitor_idx on private.listing_visitors (visitor, day);
alter table private.listing_visitors enable row level security;

-- Counts a visitor's view of a car that is on sale. Only the server may call it: a browser could say it
-- is anyone. Quietly does nothing when there is nothing to count, as record_listing_view does.
create function public.record_listing_visit(p_listing_id uuid, p_visitor text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not exists (
    select 1 from public.listings l
    where l.id = p_listing_id
      and l.status in ('active', 'pending')
      and (l.seller_dealership_id is null or private.is_verified_dealership(l.seller_dealership_id))
  ) then
    return;
  end if;

  -- One address counts for a hundred cars a day at most, so nothing that goes through every page of the
  -- Marketplace moves the numbers much.
  if (
    select count(*) from private.listing_visitors v
    where v.visitor = p_visitor and v.day = current_date
  ) >= 100 then
    return;
  end if;

  insert into private.listing_visitors (listing_id, visitor, day)
  values (p_listing_id, p_visitor, current_date)
  on conflict do nothing;
  if found then
    insert into public.listing_views_daily as d (listing_id, day, views)
    values (p_listing_id, current_date, 1)
    on conflict (listing_id, day) do update set views = d.views + 1;
  end if;
end;
$$;

revoke all on function public.record_listing_visit(uuid, text) from public, anon, authenticated;
grant execute on function public.record_listing_visit(uuid, text) to service_role;

-- Nothing reads a row after its day.
select cron.schedule(
  'prune-listing-visitors',
  '27 4 * * *',
  $$delete from private.listing_visitors where day < current_date$$
);
