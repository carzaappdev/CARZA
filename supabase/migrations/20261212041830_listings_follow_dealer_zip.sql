-- A dealer's cars carry the dealership's city, state and map point, and a trigger moves them when the
-- dealership moves. Since dealer_access the place is no longer sent by anyone: a BEFORE trigger fills
-- it in from the ZIP code, and Settings updates the ZIP code alone. A trigger declared
-- "after update of location, city, region" fires only when one of those columns is in the UPDATE's own
-- SET list, so it stopped firing and the cars kept the old city and stayed in the old "near you" area
-- until each one was edited.
--
-- Fire on any update of the dealership. The WHEN clause is unchanged, so the cars are still touched
-- only when the place really changed. Sold and removed cars stay where they were, as before.
drop trigger dealerships_sync_listing_locations on public.dealerships;

create trigger dealerships_sync_listing_locations
  after update on public.dealerships
  for each row
  when (old.location is distinct from new.location or old.city is distinct from new.city or old.region is distinct from new.region)
  execute function private.sync_dealer_listing_locations();

-- Cars left behind while the trigger was not firing: put them where their dealership is. These are the
-- values a save of each car would set, and nothing else about the car changes. Sold and removed cars
-- stay where they were.
update public.listings l
set location = d.location, city = d.city, region = d.region
from public.dealerships d
where l.seller_dealership_id = d.id
  and l.status not in ('sold', 'removed')
  and (l.location is distinct from d.location or l.city is distinct from d.city or l.region is distinct from d.region);
