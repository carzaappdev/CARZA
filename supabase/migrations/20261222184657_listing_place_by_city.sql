-- A member's car for sale is placed at the middle of its city.
--
-- What the public can read about where a member's car is: its city, and a point that is the same for
-- every member's car in that city. The Marketplace measures distances from that point. The seller's
-- ZIP code and exact place stay in listing_private_locations, which only the seller reads. Dealers'
-- cars are at their dealership, as before.

-- The middle of a city: the median of its ZIP codes' centers, so that a far-off ZIP code doesn't
-- pull it out of town. Null for a city Carza doesn't know.
create function private.city_middle(p_city text, p_region text)
returns extensions.geography
language sql
stable
set search_path = ''
as $$
  select extensions.st_setsrid(
    extensions.st_makepoint(
      percentile_cont(0.5) within group (order by p.lng),
      percentile_cont(0.5) within group (order by p.lat)
    ),
    4326
  )::extensions.geography
  from public.postal_codes p
  where p.city = p_city and p.region = p_region;
$$;

-- Only the trigger below calls it.
revoke all on function private.city_middle(text, text) from public;

-- The same function as before (20261214090522), but for the private seller's point.
create or replace function private.listings_before_write()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_dealer record;
  v_badged boolean;
  -- Put on sale for the first time, or brought back from paused. (A car whose sale was pending is
  -- on sale already: coming back from that publishes nothing new.)
  v_going_on_sale boolean :=
    new.status = 'active' and (tg_op = 'INSERT' or old.status not in ('active', 'pending'));
begin
  if new.seller_dealership_id is not null then
    -- Dealer listings always sit at the dealership.
    select d.location, d.city, d.region into v_dealer from public.dealerships d where d.id = new.seller_dealership_id;
    new.location := v_dealer.location;
    new.city := v_dealer.city;
    new.region := v_dealer.region;
  else
    -- Private sellers: the public point is ALWAYS the middle of the car's city, whatever the client
    -- sends. It is set when the city is, and kept otherwise: a car can still be paused or taken down
    -- if the ZIP code table ever loses its city.
    if tg_op = 'UPDATE' and (new.city, new.region) = (old.city, old.region) then
      new.location := old.location;
    else
      new.location := private.city_middle(new.city, new.region);
      if new.location is null then
        raise exception 'We don''t recognize that city.' using errcode = '22023';
      end if;
    end if;

    if coalesce(current_setting('role', true), 'none') in ('anon', 'authenticated') then
      -- A member's own car is a used car: "new" and "certified" are a dealer's to claim.
      new.condition := 'used';

      if tg_op = 'INSERT' and new.status <> 'draft' then
        raise exception 'A new listing starts as a draft.' using errcode = 'P0001';
      end if;

      if tg_op = 'INSERT' or v_going_on_sale then
        -- Only the seller adds or publishes their own car. Asked here, before anything is looked
        -- up about the seller: the table's policies run after this trigger, and a request that
        -- names someone else as the seller must learn nothing about them, and lock nothing of theirs.
        if new.seller_user_id is distinct from auth.uid() then
          raise exception 'You can only list your own car.' using errcode = '42501';
        end if;

        -- Selling is for members Carza has given its badge. The seller's row is locked until this
        -- write is done: two requests can't both add a fifth car, and a badge taken back at the
        -- same moment is seen here (that change waits for this lock, or this waits for it).
        select p.badge is not null into v_badged
        from public.profiles p where p.id = new.seller_user_id
        for no key update;
        if not coalesce(v_badged, false) then
          raise exception 'Selling a car on Carza is for verified members.' using errcode = '42501';
        end if;
      end if;

      -- Five cars at a time. A draft or a paused car is one of the five; a sold or removed one isn't.
      if tg_op = 'INSERT' and (
        select count(*) from public.listings l
        where l.seller_user_id = new.seller_user_id and l.status in ('draft', 'active', 'pending', 'paused')
      ) >= 5 then
        raise exception 'You can have up to 5 cars listed at a time. Mark one sold or remove it to add another.'
          using errcode = 'CZ409';
      end if;

      if v_going_on_sale and not exists (
        select 1 from public.listing_photos ph where ph.listing_id = new.id
      ) then
        raise exception 'Add at least one photo before you put this car on sale.' using errcode = 'P0001';
      end if;
    end if;
  end if;

  -- Status machine. `sold` and `removed` are final (relisting = a new listing), and nothing goes back to
  -- `draft` once published. This keeps sales history and moderated/reported listings intact, and means
  -- "only drafts can be deleted" can't be dodged by flipping the status first.
  -- App admins may remove anything (via admin_remove_listing).
  -- Sold and removed listings are frozen (content + status): they're sales history and moderation evidence.
  if tg_op = 'UPDATE' and old.status in ('sold', 'removed')
     and not (old.status = 'sold' and new.status = 'removed' and private.is_admin()) then
    raise exception 'A % listing can''t be changed.', old.status using errcode = 'P0001';
  end if;

  -- Taking a dealer's car down for good closes its offers and test drives and can't be undone, so it is
  -- for the dealership's owner and admins (and Carza), not for every staff login. Staff pause instead.
  if tg_op = 'UPDATE' and new.status = 'removed' and old.status <> 'removed'
     and new.seller_dealership_id is not null and auth.uid() is not null
     and not (private.is_admin() or private.can_act_for_dealership(new.seller_dealership_id, 'admin')) then
    raise exception 'Only the dealership''s owner or an admin can remove a listing. Pause it instead.'
      using errcode = '42501';
  end if;

  -- `paused`: off the Marketplace for now. It can come back, be sold, or be removed.
  if tg_op = 'UPDATE' and new.status is distinct from old.status
     and not (new.status = 'removed' and private.is_admin())
     and not (old.status, new.status) in (
       ('draft', 'active'), ('draft', 'removed'),
       ('active', 'pending'), ('active', 'paused'), ('active', 'sold'), ('active', 'removed'),
       ('pending', 'active'), ('pending', 'paused'), ('pending', 'sold'), ('pending', 'removed'),
       ('paused', 'active'), ('paused', 'sold'), ('paused', 'removed')
     )
  then
    raise exception 'A listing can''t go from % to %.', old.status, new.status using errcode = 'P0001';
  end if;

  -- A dealer's car is sold when the sale is on record (record_listing_sale), not by a status change.
  if new.status = 'sold' and new.seller_dealership_id is not null
     and (tg_op = 'INSERT' or old.status <> 'sold')
     and not exists (select 1 from public.listing_sales s where s.listing_id = new.id) then
    raise exception 'Record the sale to mark this car sold.' using errcode = 'P0001';
  end if;

  if new.status = 'active' and new.published_at is null then
    new.published_at := now();
  end if;
  if new.status = 'sold' and (tg_op = 'INSERT' or old.status <> 'sold') then
    new.sold_at := now();
  elsif new.status <> 'sold' then
    new.sold_at := null;
  end if;

  -- A private seller's phone number is for while the car is on sale. When the seller ends the
  -- listing (sold, or removed by them), Carza forgets the number. A listing Carza takes down keeps
  -- what it had: it may be needed to look into what happened.
  if tg_op = 'UPDATE' and new.seller_user_id = auth.uid()
     and new.status in ('sold', 'removed') and old.status not in ('sold', 'removed') then
    update public.listing_private_locations set phone = null
    where listing_id = new.id and phone is not null;
  end if;

  if tg_op = 'INSERT' then
    if new.seller_dealership_id is not null then
      perform private.enforce_rate_limit('dealer_listing_create', new.seller_dealership_id);
    else
      perform private.enforce_rate_limit('listing_create');
    end if;
  end if;
  return new;
end;
$$;

-- Cars already listed move there too, sold ones included: anyone can still read those. A sold or
-- removed listing is final, so its rules are off for this one change.
alter table public.listings disable trigger listings_before_write;
update public.listings set location = coalesce(private.city_middle(city, region), location)
where seller_user_id is not null;
alter table public.listings enable trigger listings_before_write;

-- Nothing uses the old rounding any more.
drop function private.approximate_point(extensions.geography);
