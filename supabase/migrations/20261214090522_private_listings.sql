-- Private listings: members sell their own cars in Marketplace → Cars (Mahdy, 2026-12-14).
--
-- Mahdy's answers the same day: only members with the blue badge can sell; up to 5 cars at once;
-- a buyer reaches the seller through Carza messages, and the seller may also show a phone number.
--
-- The tables for this were here from the start (listings.seller_user_id, the approximate public
-- point, listing_private_locations), and until now any signed-in member could add a private
-- listing through the API. This puts the rules on the table itself, so they hold however a
-- listing is written, and adds what the screens need:
--   * who may sell, how many cars, and what it takes to put one on sale (the listings trigger)
--   * a member's cars come off sale when Carza takes their badge back
--   * a sold or removed car's facts are final for a private seller too
--   * the optional phone number, kept with the seller's private details and shown to members only
--   * create_private_listing / update_private_listing: the car, its listing and its place together
--
-- Claude's reading: the official account's white badge counts as well as a member's blue one; a
-- draft or paused car counts towards the 5; a car needs a photo to be put on sale; the phone
-- number is for signed-in members while the car is on sale, never for visitors, up to 20 different
-- cars' numbers a day for one member, and Carza forgets it when the seller ends the listing;
-- taking a badge back pauses that member's cars (nothing is deleted, and they can come back if the
-- badge does).
--
-- Additive. The code that is live keeps working: it has no way to add or change a private listing.
-- Any member's car that was put on sale through the API before these rules is brought under them
-- at the end of this file (there are none on the live database).

-- ---------------------------------------------------------------------------
-- The seller's phone number (optional)
-- ---------------------------------------------------------------------------
-- With the seller's exact place: that table is the seller's alone (its policies let nobody else
-- read it), which keeps the number out of the public listings row. Members read it through
-- listing_seller_phone() below.
alter table public.listing_private_locations
  -- Digits and the usual punctuation, with at least seven digits among them.
  add column phone text check (phone ~ '^[0-9()+. -]{7,20}$' and phone ~ '([0-9].*){7}');

-- Which member was shown which car's number on which day. Only ever read by listing_seller_phone(),
-- so that a car counts once a day however often its page is opened, and one member can't collect
-- sellers' numbers by the hundred. Never exposed.
create table private.seller_phone_lookups (
  viewer uuid not null references public.profiles (id) on delete cascade,
  day date not null,
  listing_id uuid not null references public.listings (id) on delete cascade,
  primary key (viewer, day, listing_id)
);
create index seller_phone_lookups_listing_idx on private.seller_phone_lookups (listing_id);
-- Not reachable through the API (unexposed schema, no grants), but RLS on by convention.
alter table private.seller_phone_lookups enable row level security;

-- ---------------------------------------------------------------------------
-- The listing rules, with the private seller's added
-- ---------------------------------------------------------------------------
-- The same function as before (20261208130000), plus the block marked "Private sellers" below.
-- Those rules are for people using the app or the API. The seed and SQL run by Carza are trusted
-- and skip them, the same line the rate limits draw.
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
    -- Private sellers: the public point is ALWAYS approximate, whatever the client sends.
    new.location := private.approximate_point(new.location);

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

-- ---------------------------------------------------------------------------
-- A badge taken back takes the member's cars off sale
-- ---------------------------------------------------------------------------
-- Paused, not removed: nothing is lost, and the member can put them back if the badge returns.
create function private.pause_listings_without_badge()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.listings set status = 'paused'
  where seller_user_id = new.id and status in ('active', 'pending');
  return null;
end;
$$;

create trigger profiles_pause_listings_without_badge
  after update of verified_at, official on public.profiles
  for each row
  when (new.verified_at is null and not new.official and (old.verified_at is not null or old.official))
  execute function private.pause_listings_without_badge();

-- ---------------------------------------------------------------------------
-- A sold or removed car's facts are final, whoever sold it
-- ---------------------------------------------------------------------------
-- 20261208130000 made this so for a dealership's car. A private seller could still rewrite the
-- VIN, mileage, year, model and trim of a car after it sold, and with them what its public sold
-- page says.
drop policy "Owners update vehicles" on public.vehicles;
create policy "Owners update vehicles" on public.vehicles
  for update to authenticated
  using (
    (
      owner_user_id = (select auth.uid())
      or (owner_dealership_id is not null and private.can_act_for_dealership(owner_dealership_id))
    )
    and not exists (
      select 1 from public.listings l
      where l.vehicle_id = vehicles.id and l.status in ('sold', 'removed')
    )
  )
  with check (
    (
      owner_user_id = (select auth.uid())
      or (owner_dealership_id is not null and private.can_act_for_dealership(owner_dealership_id))
    )
    and not exists (
      select 1 from public.listings l
      where l.vehicle_id = vehicles.id and l.status in ('sold', 'removed')
    )
  );

-- ---------------------------------------------------------------------------
-- Adding and editing a member's own car
-- ---------------------------------------------------------------------------
-- Like the dealer's pair (20261208130000), these run as the caller, so every row goes through the
-- same policies and triggers as a direct write. They exist to make the change all-or-nothing and
-- to turn the seller's ZIP code into the car's place.

-- Where a ZIP code is: its city, state and centre. The centre is what Carza keeps as the seller's
-- "exact" place; the listing itself only ever shows a point near it (the listings trigger).
create function private.postal_code_place(p_postal_code text)
returns table (city text, region text, location extensions.geography)
language plpgsql
stable
security invoker
set search_path = ''
as $$
begin
  return query
    select p.city, p.region,
      extensions.st_setsrid(extensions.st_makepoint(p.lng, p.lat), 4326)::extensions.geography
    from public.postal_codes p
    where p.code = p_postal_code and p.city is not null and p.region is not null;
  if not found then
    raise exception 'We don''t recognize that ZIP code.' using errcode = '22023';
  end if;
end;
$$;

revoke all on function private.postal_code_place(text) from public;
grant execute on function private.postal_code_place(text) to authenticated;

-- Adds the caller's own car: the vehicle, its listing (a draft, to which photos are then added)
-- and the seller's private details together.
create function public.create_private_listing(
  p_year smallint,
  p_make_id smallint,
  p_model_id integer,
  p_mileage integer,
  p_price_cents bigint,
  p_postal_code text,
  p_trim_level text default null,
  p_vin text default null,
  p_body_style public.body_style default null,
  p_drivetrain public.drivetrain default null,
  p_transmission public.transmission default null,
  p_fuel_type public.fuel_type default null,
  p_exterior_color text default null,
  p_interior_color text default null,
  p_description text default null,
  p_phone text default null
)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_place record;
  v_vehicle uuid;
  v_listing uuid;
begin
  select * into v_place from private.postal_code_place(p_postal_code);

  insert into public.vehicles (
    owner_user_id, year, make_id, model_id, trim_level, mileage, vin, body_style, drivetrain,
    transmission, fuel_type, exterior_color, interior_color
  ) values (
    (select auth.uid()), p_year, p_make_id, p_model_id, nullif(btrim(p_trim_level), ''), p_mileage,
    nullif(upper(btrim(p_vin)), ''), p_body_style, p_drivetrain, p_transmission, p_fuel_type,
    nullif(btrim(p_exterior_color), ''), nullif(btrim(p_interior_color), '')
  ) returning id into v_vehicle;

  insert into public.listings (
    vehicle_id, seller_user_id, status, condition, price_cents, description, location, city, region
  ) values (
    v_vehicle, (select auth.uid()), 'draft', 'used', p_price_cents, nullif(btrim(p_description), ''),
    v_place.location, v_place.city, v_place.region
  ) returning id into v_listing;

  insert into public.listing_private_locations (listing_id, location, postal_code, phone)
  values (v_listing, v_place.location, p_postal_code, nullif(btrim(p_phone), ''));
  return v_listing;
end;
$$;

-- Saves an edit to the caller's own car: its details, its listing and its place together.
create function public.update_private_listing(
  p_listing_id uuid,
  p_year smallint,
  p_make_id smallint,
  p_model_id integer,
  p_mileage integer,
  p_price_cents bigint,
  p_postal_code text,
  p_trim_level text default null,
  p_vin text default null,
  p_body_style public.body_style default null,
  p_drivetrain public.drivetrain default null,
  p_transmission public.transmission default null,
  p_fuel_type public.fuel_type default null,
  p_exterior_color text default null,
  p_interior_color text default null,
  p_description text default null,
  p_phone text default null
)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_place record;
  v_vehicle uuid;
begin
  select * into v_place from private.postal_code_place(p_postal_code);

  update public.listings set
    price_cents = p_price_cents,
    description = nullif(btrim(p_description), ''),
    location = v_place.location,
    city = v_place.city,
    region = v_place.region
  where id = p_listing_id and seller_user_id = (select auth.uid())
  returning vehicle_id into v_vehicle;
  -- Not this member's car, or it doesn't exist.
  if v_vehicle is null then
    raise exception 'Listing not found' using errcode = 'P0002';
  end if;

  update public.vehicles set
    year = p_year,
    make_id = p_make_id,
    model_id = p_model_id,
    trim_level = nullif(btrim(p_trim_level), ''),
    mileage = p_mileage,
    vin = nullif(upper(btrim(p_vin)), ''),
    body_style = p_body_style,
    drivetrain = p_drivetrain,
    transmission = p_transmission,
    fuel_type = p_fuel_type,
    exterior_color = nullif(btrim(p_exterior_color), ''),
    interior_color = nullif(btrim(p_interior_color), '')
  where id = v_vehicle;
  -- The same car was sold or removed in an earlier listing, so its facts are final (the vehicles
  -- policy hid the row). Only reachable by writing the tables directly: the app adds a new car.
  if not found then
    raise exception 'This car''s details can''t be changed.' using errcode = 'P0001';
  end if;

  insert into public.listing_private_locations (listing_id, location, postal_code, phone)
  values (p_listing_id, v_place.location, p_postal_code, nullif(btrim(p_phone), ''))
  on conflict (listing_id) do update
    set location = excluded.location, postal_code = excluded.postal_code, phone = excluded.phone;
end;
$$;

-- The phone number a private seller chose to show, for a signed-in member looking at a car that is
-- on sale (and always for the seller). Nothing for visitors, for a car that is off sale, across a
-- block, or once the member has been shown 20 different cars' numbers today: enough for someone
-- shopping, not for a list. A car they have already been shown today doesn't count again.
create function public.listing_seller_phone(p_listing_id uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_viewer uuid := auth.uid();
  -- One day for everyone, whatever time zone the request asks for.
  v_day date := (now() at time zone 'utc')::date;
  v_listing record;
begin
  if v_viewer is null then
    return null;
  end if;
  select l.seller_user_id, l.status, pl.phone into v_listing
  from public.listings l
  join public.listing_private_locations pl on pl.listing_id = l.id
  where l.id = p_listing_id and l.seller_user_id is not null;
  if v_listing.phone is null then
    return null;
  end if;
  if v_listing.seller_user_id = v_viewer then
    return v_listing.phone;
  end if;
  if v_listing.status not in ('active', 'pending')
     or private.is_blocked_pair(v_viewer, v_listing.seller_user_id) then
    return null;
  end if;

  -- One of this member's lookups at a time, so a burst of requests can't all count themselves in
  -- before any of them is on record.
  perform pg_advisory_xact_lock(hashtextextended('seller_phone:' || v_viewer::text, 0));
  if not exists (
    select 1 from private.seller_phone_lookups k
    where k.viewer = v_viewer and k.day = v_day and k.listing_id = p_listing_id
  ) then
    if (
      select count(*) from private.seller_phone_lookups k
      where k.viewer = v_viewer and k.day = v_day
    ) >= 20 then
      return null;
    end if;
    insert into private.seller_phone_lookups (viewer, day, listing_id)
    values (v_viewer, v_day, p_listing_id)
    on conflict do nothing;
    -- Earlier days' lookups have done their job (about one call in a hundred sweeps them out).
    if random() < 0.01 then
      delete from private.seller_phone_lookups where day < v_day - 1;
    end if;
  end if;
  return v_listing.phone;
end;
$$;

revoke all on function public.create_private_listing(
  smallint, smallint, integer, integer, bigint, text, text, text, public.body_style, public.drivetrain,
  public.transmission, public.fuel_type, text, text, text, text
) from public, anon;
revoke all on function public.update_private_listing(
  uuid, smallint, smallint, integer, integer, bigint, text, text, text, public.body_style,
  public.drivetrain, public.transmission, public.fuel_type, text, text, text, text
) from public, anon;
revoke all on function public.listing_seller_phone(uuid) from public, anon;
grant execute on function public.create_private_listing(
  smallint, smallint, integer, integer, bigint, text, text, text, public.body_style, public.drivetrain,
  public.transmission, public.fuel_type, text, text, text, text
) to authenticated;
grant execute on function public.update_private_listing(
  uuid, smallint, smallint, integer, integer, bigint, text, text, text, public.body_style,
  public.drivetrain, public.transmission, public.fuel_type, text, text, text, text
) to authenticated;
grant execute on function public.listing_seller_phone(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- Cars that were put on sale before these rules
-- ---------------------------------------------------------------------------
-- Until now any member could add a private listing through the API, on sale at once and marked new
-- or certified. Whatever is there is brought under the rules, as trusted SQL (the rules above are
-- for the API): a car on sale from a member without the badge is paused, as it would be had the
-- badge been taken back, and a member's car is a used car. A sold or removed listing stays as it was.
update public.listings l set status = 'paused'
from public.profiles p
where p.id = l.seller_user_id and p.badge is null and l.status in ('active', 'pending');

update public.listings set condition = 'used'
where seller_user_id is not null and condition <> 'used' and status not in ('sold', 'removed');
