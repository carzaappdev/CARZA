-- Dealer analytics: what buyers did with each of a dealership's cars.
--
-- Everything here is counted from what really happened: views recorded by record_listing_view()
-- (signed-in members, once each per day, never the dealership's own staff), the buyers' own
-- conversations, test drive requests and offers, and the sales the dealership recorded. Nothing is
-- estimated or filled in.
--
-- One function, so a dealership with thousands of leads doesn't need them all sent to the browser to
-- be counted. Its staff only (while the dealership is approved). Additive.

create function public.dealer_listing_stats(p_dealership_id uuid)
returns table (
  listing_id uuid,
  views bigint,
  views_30d bigint,
  leads bigint,
  test_drives bigint,
  offers bigint
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not private.can_act_for_dealership(p_dealership_id) then
    raise exception 'Not found' using errcode = 'P0002';
  end if;
  return query
    select
      l.id,
      coalesce((
        select sum(d.views) from public.listing_views_daily d where d.listing_id = l.id
      ), 0)::bigint,
      coalesce((
        select sum(d.views) from public.listing_views_daily d
        where d.listing_id = l.id and d.day > current_date - 30
      ), 0)::bigint,
      (
        select count(*) from public.conversations c
        where c.listing_id = l.id and c.dealership_id = p_dealership_id
      ),
      (
        select count(*) from public.test_drive_requests t
        where t.listing_id = l.id and t.dealership_id = p_dealership_id
      ),
      (select count(*) from public.offers o where o.listing_id = l.id)
    from public.listings l
    where l.seller_dealership_id = p_dealership_id;
end;
$$;

revoke all on function public.dealer_listing_stats(uuid) from public, anon;
grant execute on function public.dealer_listing_stats(uuid) to authenticated;
