-- A car's photos keep the places 0, 1, 2 and so on, with none left empty.
--
-- The app removes a photo by deleting its row, and until now that left the photo's place empty.
-- Places stop at 29 (thirty photos a car), and add_listing_photos puts new photos after the highest
-- place in use. So a car with thirty photos that lost one from anywhere but the end could not take
-- another ("A listing can have up to 30 photos") until somebody reordered its photos by hand.
--
-- From here on, when photos are removed, the ones after them move up, in the order they were in.
-- Thirty then means thirty photos. Nothing else about photos changes: add_listing_photos and
-- reorder_listing_photos are as they were.

-- Moving up is not a new order, so it is not written to the dealership's record as one: the removal
-- that caused it already is. The function is as it was (20261208130000_dealer_inventory.sql) but for
-- the check at the top.
create or replace function private.listing_photos_audit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row record;
begin
  -- Closing the places removed photos left (private.listing_photos_close_gaps, below) is not a new
  -- order: the removal that caused it is already on the record.
  if tg_op = 'UPDATE' and pg_trigger_depth() > 1 then
    return null;
  end if;
  for v_row in
    select l.id, l.seller_dealership_id as dealership_id, c.n
    from (select listing_id, count(*) as n from changed group by listing_id) c
    -- Joined to the listing: photos that go because their listing was deleted aren't worth a line.
    join public.listings l on l.id = c.listing_id
    where l.seller_dealership_id is not null
  loop
    perform private.audit(
      v_row.dealership_id,
      case tg_op when 'INSERT' then 'listing.photos_added' when 'DELETE' then 'listing.photos_removed'
        else 'listing.photos_reordered' end,
      'listing', v_row.id,
      case tg_op when 'INSERT' then 'Photos added' when 'DELETE' then 'Photos removed'
        else 'Photos reordered' end,
      coalesce(private.listing_title(v_row.id), 'Vehicle')
        || case when tg_op = 'UPDATE' then '' else ' · ' || v_row.n || case when v_row.n = 1 then ' photo' else ' photos' end end,
      jsonb_build_object('count', v_row.n)
    );
  end loop;
  return null;
end;
$$;

-- After photos are removed, the car's other photos take the places 0, 1, 2 … in the order they had.
-- With its own rights: whoever was allowed to remove the photo, the rest move up.
create function private.listing_photos_close_gaps()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- The lock add_listing_photos takes before it looks for the highest place in use. An upload at the
  -- same moment waits for this and then counts from what it left; this waits for an upload that got
  -- there first, and then moves its photos up with the rest. (A listing that was deleted, taking its
  -- photos with it, is no longer there to lock, and has no photos left to move.)
  --
  -- Two removals from the same car at the same moment, or a removal and a reorder, can still meet in
  -- a deadlock: each holds a photo the other has to move. The database stops one of them, which fails
  -- and can be tried again; nothing is left half done. Closing that would take removing photos through
  -- a function that locks the listing before it touches a photo, as add_listing_photos does.
  perform 1 from public.listings l
  where l.id in (select changed.listing_id from changed)
  order by l.id
  for no key update;
  update public.listing_photos p set position = o.position
  from (
    select q.id,
      (row_number() over (partition by q.listing_id order by q.position, q.created_at, q.id) - 1)::smallint
        as position
    from public.listing_photos q
    where q.listing_id in (select changed.listing_id from changed)
  ) o
  where p.id = o.id and p.position <> o.position;
  return null;
end;
$$;

revoke all on function private.listing_photos_close_gaps() from public, anon, authenticated;

create trigger listing_photos_close_gaps
  after delete on public.listing_photos
  referencing old table as changed
  for each statement execute function private.listing_photos_close_gaps();

-- Once, for photos removed before this. A dealership's car that had an empty place gets one "Photos
-- reordered" line from the system for it: its photos did move. (Creating the trigger above keeps
-- other writes to the table waiting until this migration is done, so nothing lands in between.)
update public.listing_photos p set position = o.position
from (
  select q.id,
    (row_number() over (partition by q.listing_id order by q.position, q.created_at, q.id) - 1)::smallint
      as position
  from public.listing_photos q
) o
where p.id = o.id and p.position <> o.position;
