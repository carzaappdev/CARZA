-- Putting right what a dealership got wrong (Mahdy, 2026-12-23: "Fix everything"):
--   1. its owner or an admin undoes a sale: the car goes back to Paused, and the record keeps both;
--   2. a deleted car gives its stock number back (deleting a car that has been on sale is the move to
--      `removed`, which only an owner or admin may make; until now no screen offered it);
--   3. two of its cars can't have one VIN at the same time.
-- The app that is live today keeps working with all of it.

-- 1. The same function as before (20261222184657), but for the way back from `sold`.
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
  -- One way back: a dealer's car whose sale has been taken off the record (undo_listing_sale) is paused.
  if tg_op = 'UPDATE' and old.status in ('sold', 'removed')
     and not (old.status = 'sold' and new.status = 'removed' and private.is_admin())
     and not (
       old.status = 'sold' and new.status = 'paused' and new.seller_dealership_id is not null
       and not exists (select 1 from public.listing_sales s where s.listing_id = new.id)
     ) then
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
       ('paused', 'active'), ('paused', 'sold'), ('paused', 'removed'),
       ('sold', 'paused')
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

create function public.undo_listing_sale(p_listing_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_listing public.listings;
  v_sale public.listing_sales;
begin
  select * into v_listing from public.listings l where l.id = p_listing_id for update;
  -- Same answer for "no such listing" and "not yours", so ids can't be probed.
  if v_listing.id is null or v_listing.seller_dealership_id is null
     or not private.can_act_for_dealership(v_listing.seller_dealership_id) then
    raise exception 'Listing not found' using errcode = 'P0002';
  end if;
  if not private.can_act_for_dealership(v_listing.seller_dealership_id, 'admin') then
    raise exception 'Only the dealership''s owner or an admin can undo a sale.' using errcode = '42501';
  end if;

  delete from public.listing_sales s where s.listing_id = p_listing_id returning * into v_sale;
  if v_sale.listing_id is null then
    raise exception 'There is no sale to undo for this car.' using errcode = 'P0001';
  end if;
  -- The dealership may have added the car again since (section 3).
  perform private.one_car_per_vin(v) from public.vehicles v where v.id = v_listing.vehicle_id;
  update public.listings set status = 'paused' where id = p_listing_id;

  perform private.audit(
    v_listing.seller_dealership_id, 'sale.undone', 'listing', p_listing_id,
    coalesce(private.listing_title(p_listing_id), 'Vehicle') || ' sale undone',
    case v_sale.source when 'carza' then 'Was: sold on CARZA' else 'Was: sold elsewhere' end
      || ' · $' || to_char(round(v_sale.amount_cents / 100.0), 'FM999,999,999,990'),
    jsonb_build_object(
      'source', v_sale.source, 'amount_cents', v_sale.amount_cents, 'sold_at', v_sale.sold_at
    )
  );
end;
$$;
revoke all on function public.undo_listing_sale(uuid) from public, anon;
grant execute on function public.undo_listing_sale(uuid) to authenticated;

-- 2. As it was (20261223092551), but for the cars a dealership has deleted.
create unique index listings_dealer_stock_number_kept_uniq
  on public.listings (seller_dealership_id, md5(stock_number)) where status <> 'removed';
drop index public.listings_dealer_stock_number_uniq;

-- 3. A VIN is one car's. A car that sold and came back is added again, so only the cars a dealership
-- still has count. Cars that share a VIN today stay as they are, and can still be edited.
create function private.one_car_per_vin(p_vehicle public.vehicles)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_other text;
begin
  -- Two people adding the same car at the same moment take turns, so the second sees the first.
  perform pg_advisory_xact_lock(
    hashtext('dealer_vin:' || p_vehicle.owner_dealership_id || ':' || p_vehicle.vin)
  );
  select private.listing_title(l.id) || coalesce(' (stock ' || l.stock_number || ')', '') into v_other
  from public.vehicles v
  join public.listings l on l.vehicle_id = v.id and l.status in ('draft', 'active', 'pending', 'paused')
  where v.owner_dealership_id = p_vehicle.owner_dealership_id and v.vin = p_vehicle.vin
    and v.id <> p_vehicle.id
  limit 1;
  if v_other is not null then
    raise exception 'That VIN is already on your %.', v_other using errcode = 'P0001';
  end if;
end;
$$;
revoke all on function private.one_car_per_vin(public.vehicles) from public, anon, authenticated;

create function private.vehicles_one_vin()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' and new.vin is not distinct from old.vin then
    return new;
  end if;
  -- The table's policies run after this trigger: a request that names somebody else's dealership is
  -- refused there, and must learn nothing here.
  if not private.can_act_for_dealership(new.owner_dealership_id) then
    return new;
  end if;
  perform private.one_car_per_vin(new);
  return new;
end;
$$;
revoke all on function private.vehicles_one_vin() from public, anon, authenticated;

create trigger vehicles_one_vin before insert or update of vin on public.vehicles
  for each row when (new.owner_dealership_id is not null and new.vin is not null)
  execute function private.vehicles_one_vin();
