-- Dealer inventory: paused listings, recorded sales (on Carza or elsewhere), listing views, the audit
-- trail for everything that happens to a car, and the functions the inventory screens use.
--
-- * A dealer can pause a listing (off the Marketplace, nothing lost) and resume it.
-- * A dealer listing becomes "sold" only by recording the sale: where it sold, for how much, and when.
--   One sale per listing, enforced by the table's key, so a car can't be sold twice. Sold listings stay
--   in the dealer's Past list; nothing is deleted.
-- * Views are real: one per signed-in member per car per day, never the dealer's own staff.
-- * Every change to a dealer's car (added, edited, price, paused, resumed, photos, sold, removed) is
--   written to dealership_audit_log by triggers, whichever screen or API call made it.
-- * Exotic and ultra-luxury makes join the catalog, so their dealers can list what they sell.
--
-- Additive. The one rule that tightens: a DEALER listing can no longer be flipped to "sold" directly; it
-- has to go through record_listing_sale(). Nothing deployed does that (the dealer area is 404 in
-- production), and private sellers are unaffected.

-- ---------------------------------------------------------------------------
-- Catalog: makes the first catalog left out
-- ---------------------------------------------------------------------------
insert into public.vehicle_makes (name, slug) values
  ('Aston Martin', 'aston-martin'),
  ('Bentley', 'bentley'),
  ('Bugatti', 'bugatti'),
  ('Ferrari', 'ferrari'),
  ('Lamborghini', 'lamborghini'),
  ('Lotus', 'lotus'),
  ('McLaren', 'mclaren'),
  ('Rolls-Royce', 'rolls-royce')
on conflict do nothing;

insert into public.vehicle_models (make_id, name, slug)
select mk.id, m.name, m.slug
from (values
  ('Aston Martin', 'DB11', 'db11'), ('Aston Martin', 'DB12', 'db12'), ('Aston Martin', 'DBS', 'dbs'),
  ('Aston Martin', 'DBX', 'dbx'), ('Aston Martin', 'Vantage', 'vantage'),
  ('Aston Martin', 'Vanquish', 'vanquish'),
  ('Bentley', 'Bentayga', 'bentayga'), ('Bentley', 'Continental GT', 'continental-gt'),
  ('Bentley', 'Flying Spur', 'flying-spur'),
  ('Bugatti', 'Chiron', 'chiron'), ('Bugatti', 'Veyron', 'veyron'),
  ('Ferrari', '296 GTB', '296-gtb'), ('Ferrari', '296 GTS', '296-gts'),
  ('Ferrari', '458 Italia', '458-italia'), ('Ferrari', '488 GTB', '488-gtb'),
  ('Ferrari', '812 Superfast', '812-superfast'), ('Ferrari', 'California', 'california'),
  ('Ferrari', 'F8 Tributo', 'f8-tributo'), ('Ferrari', 'Portofino', 'portofino'),
  ('Ferrari', 'Purosangue', 'purosangue'), ('Ferrari', 'Roma', 'roma'),
  ('Ferrari', 'SF90 Stradale', 'sf90-stradale'),
  ('Lamborghini', 'Aventador', 'aventador'), ('Lamborghini', 'Gallardo', 'gallardo'),
  ('Lamborghini', 'Huracán', 'huracan'), ('Lamborghini', 'Revuelto', 'revuelto'),
  ('Lamborghini', 'Urus', 'urus'),
  ('Lotus', 'Eletre', 'eletre'), ('Lotus', 'Emira', 'emira'), ('Lotus', 'Evora', 'evora'),
  ('McLaren', '570S', '570s'), ('McLaren', '720S', '720s'), ('McLaren', '750S', '750s'),
  ('McLaren', '765LT', '765lt'), ('McLaren', 'Artura', 'artura'), ('McLaren', 'GT', 'gt'),
  ('Rolls-Royce', 'Cullinan', 'cullinan'), ('Rolls-Royce', 'Dawn', 'dawn'),
  ('Rolls-Royce', 'Ghost', 'ghost'), ('Rolls-Royce', 'Phantom', 'phantom'),
  ('Rolls-Royce', 'Spectre', 'spectre'), ('Rolls-Royce', 'Wraith', 'wraith'),
  ('Mercedes-Benz', 'AMG GT', 'amg-gt'), ('Mercedes-Benz', 'Maybach S-Class', 'maybach-s-class')
) as m(make, name, slug)
join public.vehicle_makes mk on mk.name = m.make
on conflict do nothing;

-- ---------------------------------------------------------------------------
-- Paused listings
-- ---------------------------------------------------------------------------
-- A paused listing is still the vehicle's one live listing.
drop index public.listings_one_live_per_vehicle;
create unique index listings_one_live_per_vehicle on public.listings (vehicle_id)
  where status in ('draft', 'active', 'pending', 'paused');

-- "2024 Land Rover Range Rover SV P530", for the audit trail and notifications.
create function private.listing_title(p_listing_id uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select concat_ws(' ', v.year::text, mk.name, md.name, nullif(btrim(v.trim_level), ''))
  from public.listings l
  join public.vehicles v on v.id = l.vehicle_id
  join public.vehicle_models md on md.id = v.model_id
  join public.vehicle_makes mk on mk.id = md.make_id
  where l.id = p_listing_id;
$$;

revoke all on function private.listing_title(uuid) from public;

-- ---------------------------------------------------------------------------
-- Sales
-- ---------------------------------------------------------------------------
-- carza: the buyer came through Carza. elsewhere: the car sold some other way.
create type public.sale_source as enum ('carza', 'elsewhere');

create table public.listing_sales (
  -- The key is the listing: a car can have one sale, ever.
  listing_id uuid primary key references public.listings (id) on delete cascade,
  dealership_id uuid not null references public.dealerships (id) on delete cascade,
  source public.sale_source not null,
  amount_cents bigint not null check (amount_cents between 100 and 1000000000),
  -- When the car sold, as the dealer reported it (defaults to the moment it was recorded).
  sold_at timestamptz not null default now(),
  note text check (char_length(note) <= 500),
  recorded_by uuid default auth.uid() references public.profiles (id) on delete set null,
  created_at timestamptz not null default now()
);

create index listing_sales_dealership_idx on public.listing_sales (dealership_id, sold_at desc);
create index listing_sales_recorded_by_idx on public.listing_sales (recorded_by);

alter table public.listing_sales enable row level security;

revoke all on public.listing_sales from anon, authenticated;
grant select on public.listing_sales to authenticated;

-- What a car sold for is the dealership's business: its staff and Carza admins only.
-- No write policies: record_listing_sale() is the only way in, and a sale is never edited or removed.
create policy "Dealership staff read their sales" on public.listing_sales
  for select to authenticated
  using (private.can_act_for_dealership(dealership_id) or (select private.is_admin()));

-- The listing status machine, with paused added and the sale rule for dealers.
create or replace function private.listings_before_write()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_dealer record;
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

-- A sold or removed listing is frozen (above), but the facts buyers relied on (VIN, mileage, year,
-- model, trim) live on the car's own row. Until now a dealership could still rewrite those after the
-- sale, changing what the public sold page and Carza's own records say. A dealer's car is one vehicle
-- per listing, so once that listing is sold or removed the car's facts are final too.
drop policy "Owners update vehicles" on public.vehicles;
create policy "Owners update vehicles" on public.vehicles
  for update to authenticated
  using (
    owner_user_id = (select auth.uid())
    or (
      owner_dealership_id is not null
      and private.can_act_for_dealership(owner_dealership_id)
      and not exists (
        select 1 from public.listings l
        where l.vehicle_id = vehicles.id and l.status in ('sold', 'removed')
      )
    )
  )
  with check (
    owner_user_id = (select auth.uid())
    or (
      owner_dealership_id is not null
      and private.can_act_for_dealership(owner_dealership_id)
      and not exists (
        select 1 from public.listings l
        where l.vehicle_id = vehicles.id and l.status in ('sold', 'removed')
      )
    )
  );

-- Records that a dealer's car has sold: on Carza or elsewhere, for how much, and when. Moves the
-- listing to sold (the dealer's Past list). Any member of the approved dealership can do it; the row
-- lock and the table's key make sure it happens once, however many people press the button.
create function public.record_listing_sale(
  p_listing_id uuid,
  p_source public.sale_source,
  p_amount_cents bigint,
  p_sold_at timestamptz default null,
  p_note text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_listing public.listings;
  v_title text;
begin
  select * into v_listing from public.listings l where l.id = p_listing_id for update;
  -- Same answer for "no such listing" and "not yours", so ids can't be probed.
  if v_listing.id is null or v_listing.seller_dealership_id is null
     or not private.can_act_for_dealership(v_listing.seller_dealership_id) then
    raise exception 'Listing not found' using errcode = 'P0002';
  end if;
  if v_listing.status = 'sold' then
    raise exception 'A sale has already been recorded for this car.' using errcode = 'P0001';
  end if;
  if v_listing.status not in ('active', 'paused', 'pending') then
    raise exception 'Only a listed car can be marked sold.' using errcode = 'P0001';
  end if;
  if p_amount_cents is null or p_amount_cents not between 100 and 1000000000 then
    raise exception 'Enter the price the car sold for.' using errcode = '22023';
  end if;
  if p_sold_at > now() + interval '1 day' or p_sold_at < v_listing.created_at - interval '1 day' then
    raise exception 'The sale date must be between the day the car was added and today.' using errcode = '22023';
  end if;

  insert into public.listing_sales (listing_id, dealership_id, source, amount_cents, sold_at, note)
  values (
    p_listing_id, v_listing.seller_dealership_id, p_source, p_amount_cents,
    coalesce(p_sold_at, now()), nullif(btrim(p_note), '')
  );
  update public.listings set status = 'sold' where id = p_listing_id;

  v_title := private.listing_title(p_listing_id);
  perform private.audit(
    v_listing.seller_dealership_id, 'sale.recorded', 'listing', p_listing_id,
    coalesce(v_title, 'Vehicle') || ' marked sold',
    case p_source when 'carza' then 'Sold on CARZA' else 'Sold elsewhere' end
      || ' · $' || to_char(round(p_amount_cents / 100.0), 'FM999,999,999,990'),
    jsonb_build_object(
      'source', p_source, 'amount_cents', p_amount_cents, 'asking_cents', v_listing.price_cents,
      'sold_at', coalesce(p_sold_at, now())
    )
  );
end;
$$;

revoke all on function public.record_listing_sale(uuid, public.sale_source, bigint, timestamptz, text)
  from public, anon;
grant execute on function public.record_listing_sale(uuid, public.sale_source, bigint, timestamptz, text)
  to authenticated;

-- ---------------------------------------------------------------------------
-- The audit trail for cars
-- ---------------------------------------------------------------------------
create function private.listings_audit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_dealership uuid := coalesce(new.seller_dealership_id, old.seller_dealership_id);
  v_title text;
  v_fields text[] := '{}';
  v_money text := 'FM$999,999,999,990';
begin
  if v_dealership is null then
    return null;
  end if;

  if tg_op = 'DELETE' then
    -- Not when the whole dealership is going: its log goes with it.
    if exists (select 1 from public.dealerships d where d.id = v_dealership) then
      perform private.audit(
        v_dealership, 'listing.deleted', 'listing', old.id,
        -- Dealers can delete drafts only; anything else was removed by Carza.
        case when old.status = 'draft' then 'Draft deleted' else 'Listing deleted' end,
        nullif('Stock ' || old.stock_number, 'Stock ')
      );
    end if;
    return null;
  end if;

  v_title := coalesce(private.listing_title(new.id), 'Vehicle');

  if tg_op = 'INSERT' then
    perform private.audit(
      v_dealership, 'listing.created', 'listing', new.id,
      case when new.status = 'active' then 'Vehicle added and published' else 'Vehicle added' end,
      v_title, jsonb_build_object('status', new.status, 'price_cents', new.price_cents)
    );
    return null;
  end if;

  if new.status is distinct from old.status and new.status <> 'sold' then
    perform private.audit(
      v_dealership,
      'listing.' || case
        when new.status = 'paused' then 'paused'
        when new.status = 'removed' then 'removed'
        when new.status = 'pending' then 'sale_pending'
        when old.status = 'draft' then 'published'
        when old.status = 'paused' then 'resumed'
        else 'relisted'
      end,
      'listing', new.id,
      case
        when new.status = 'paused' then 'Listing paused'
        when new.status = 'removed' then 'Listing removed'
        when new.status = 'pending' then 'Marked sale pending'
        when old.status = 'draft' then 'Listing published'
        when old.status = 'paused' then 'Listing reactivated'
        else 'Back on sale'
      end,
      v_title, jsonb_build_object('from', old.status, 'to', new.status)
    );
  end if;

  if new.price_cents is distinct from old.price_cents then
    perform private.audit(
      v_dealership, 'listing.price_changed', 'listing', new.id, 'Price changed',
      v_title || ' · ' || to_char(round(old.price_cents / 100.0), v_money) || ' → '
        || to_char(round(new.price_cents / 100.0), v_money),
      jsonb_build_object('old_cents', old.price_cents, 'new_cents', new.price_cents)
    );
  end if;

  if new.description is distinct from old.description then
    v_fields := array_append(v_fields, 'description');
  end if;
  if new.condition is distinct from old.condition then
    v_fields := array_append(v_fields, 'condition');
  end if;
  if new.stock_number is distinct from old.stock_number then
    v_fields := array_append(v_fields, 'stock number');
  end if;
  if cardinality(v_fields) > 0 then
    perform private.audit(
      v_dealership, 'listing.updated', 'listing', new.id, 'Listing updated',
      v_title || ' · ' || array_to_string(v_fields, ', '), jsonb_build_object('fields', v_fields)
    );
  end if;
  return null;
end;
$$;

create trigger listings_audit
  after insert or update or delete on public.listings
  for each row execute function private.listings_audit();

-- Changes to the car itself (year, mileage, trim, VIN, colors...) show on the listing it belongs to.
create function private.vehicles_audit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_field text;
  v_before jsonb := to_jsonb(old);
  v_after jsonb := to_jsonb(new);
  v_fields text[] := '{}';
  v_listing uuid;
begin
  foreach v_field in array array[
    'year', 'make_id', 'model_id', 'trim_level', 'mileage', 'vin', 'body_style', 'drivetrain',
    'transmission', 'fuel_type', 'exterior_color', 'interior_color'
  ] loop
    if v_before -> v_field is distinct from v_after -> v_field then
      v_fields := array_append(v_fields, replace(replace(v_field, '_id', ''), '_', ' '));
    end if;
  end loop;
  if cardinality(v_fields) = 0 then
    return null;
  end if;
  for v_listing in
    select l.id from public.listings l where l.vehicle_id = new.id and l.status <> 'removed'
  loop
    perform private.audit(
      new.owner_dealership_id, 'listing.details_changed', 'listing', v_listing, 'Vehicle details updated',
      coalesce(private.listing_title(v_listing), 'Vehicle') || ' · ' || array_to_string(v_fields, ', '),
      jsonb_build_object('fields', v_fields)
    );
  end loop;
  return null;
end;
$$;

create trigger vehicles_audit
  after update on public.vehicles
  for each row
  when (new.owner_dealership_id is not null)
  execute function private.vehicles_audit();

-- Photos: one entry per batch (ten photos uploaded together are one line, not ten).
create function private.listing_photos_audit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row record;
begin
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

create trigger listing_photos_audit_insert
  after insert on public.listing_photos
  referencing new table as changed
  for each statement execute function private.listing_photos_audit();
create trigger listing_photos_audit_delete
  after delete on public.listing_photos
  referencing old table as changed
  for each statement execute function private.listing_photos_audit();
create trigger listing_photos_audit_update
  after update on public.listing_photos
  referencing new table as changed
  for each statement execute function private.listing_photos_audit();

-- ---------------------------------------------------------------------------
-- Adding and editing cars
-- ---------------------------------------------------------------------------
-- These run as the caller (security invoker), so every row they touch goes through the same RLS
-- policies and triggers as a direct write: only staff of an approved dealership get anywhere. They
-- exist to make a multi-row change all-or-nothing.

-- Adds a car to a dealership's inventory: the vehicle and its listing together. Draft unless p_publish.
create function public.create_dealer_listing(
  p_dealership_id uuid,
  p_year smallint,
  p_make_id smallint,
  p_model_id integer,
  p_mileage integer,
  p_price_cents bigint,
  p_condition public.listing_condition,
  p_publish boolean,
  p_trim_level text default null,
  p_vin text default null,
  p_stock_number text default null,
  p_body_style public.body_style default null,
  p_drivetrain public.drivetrain default null,
  p_transmission public.transmission default null,
  p_fuel_type public.fuel_type default null,
  p_exterior_color text default null,
  p_interior_color text default null,
  p_description text default null
)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_vehicle uuid;
  v_listing uuid;
begin
  insert into public.vehicles (
    owner_dealership_id, year, make_id, model_id, trim_level, mileage, vin, body_style, drivetrain,
    transmission, fuel_type, exterior_color, interior_color
  ) values (
    p_dealership_id, p_year, p_make_id, p_model_id, nullif(btrim(p_trim_level), ''), p_mileage,
    nullif(upper(btrim(p_vin)), ''), p_body_style, p_drivetrain, p_transmission, p_fuel_type,
    nullif(btrim(p_exterior_color), ''), nullif(btrim(p_interior_color), '')
  ) returning id into v_vehicle;

  -- The listings trigger puts the car at the dealership, whatever is passed as its place here.
  insert into public.listings (
    vehicle_id, seller_dealership_id, status, condition, price_cents, description, stock_number,
    location, city, region
  )
  select v_vehicle, d.id, case when p_publish then 'active' else 'draft' end::public.listing_status,
    p_condition, p_price_cents, nullif(btrim(p_description), ''), nullif(btrim(p_stock_number), ''),
    d.location, d.city, d.region
  from public.dealerships d where d.id = p_dealership_id
  returning id into v_listing;
  if v_listing is null then
    raise exception 'Dealership not found' using errcode = 'P0002';
  end if;
  return v_listing;
end;
$$;

-- Saves an edit to a car: its details and its listing together.
create function public.update_dealer_listing(
  p_listing_id uuid,
  p_year smallint,
  p_make_id smallint,
  p_model_id integer,
  p_mileage integer,
  p_price_cents bigint,
  p_condition public.listing_condition,
  p_trim_level text default null,
  p_vin text default null,
  p_stock_number text default null,
  p_body_style public.body_style default null,
  p_drivetrain public.drivetrain default null,
  p_transmission public.transmission default null,
  p_fuel_type public.fuel_type default null,
  p_exterior_color text default null,
  p_interior_color text default null,
  p_description text default null
)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_vehicle uuid;
begin
  update public.listings set
    price_cents = p_price_cents,
    condition = p_condition,
    description = nullif(btrim(p_description), ''),
    stock_number = nullif(btrim(p_stock_number), '')
  where id = p_listing_id and seller_dealership_id is not null
  returning vehicle_id into v_vehicle;
  -- RLS hid the row (not this dealership's car, or the dealership isn't approved), or it doesn't exist.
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
end;
$$;

-- Adds photos that were just uploaded to the listing's folder, after the ones already there. One
-- statement, so one line in the audit trail, and the lock keeps two uploaders from colliding.
create function public.add_listing_photos(
  p_listing_id uuid,
  p_paths text[],
  p_widths integer[] default null,
  p_heights integer[] default null
)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_next integer;
begin
  if p_paths is null or cardinality(p_paths) not between 1 and 30 then
    raise exception 'Add between 1 and 30 photos at a time.' using errcode = '22023';
  end if;
  -- Locks the listing (as the caller, so only someone who may edit it gets this far).
  perform 1 from public.listings l where l.id = p_listing_id for update;
  if not found then
    raise exception 'Listing not found' using errcode = 'P0002';
  end if;
  select coalesce(max(p.position) + 1, 0) into v_next
  from public.listing_photos p where p.listing_id = p_listing_id;
  if v_next + cardinality(p_paths) > 30 then
    raise exception 'A listing can have up to 30 photos.' using errcode = 'P0001';
  end if;
  insert into public.listing_photos (listing_id, storage_path, position, width, height)
  select p_listing_id, x.path, v_next + x.ord::integer - 1, p_widths[x.ord::integer], p_heights[x.ord::integer]
  from unnest(p_paths) with ordinality as x(path, ord);
end;
$$;

-- Puts a listing's photos in the given order. The first one is the cover.
create function public.reorder_listing_photos(p_listing_id uuid, p_photo_ids uuid[])
returns void
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if p_photo_ids is null
     or cardinality(p_photo_ids) <> (select count(distinct x) from unnest(p_photo_ids) as x)
     or cardinality(p_photo_ids) <> (
       select count(*) from public.listing_photos p where p.listing_id = p_listing_id
     )
     or exists (
       select 1 from unnest(p_photo_ids) as x
       where not exists (
         select 1 from public.listing_photos p where p.id = x and p.listing_id = p_listing_id
       )
     )
  then
    raise exception 'List every photo of this listing exactly once.' using errcode = '22023';
  end if;
  update public.listing_photos p set position = o.ord - 1
  from unnest(p_photo_ids) with ordinality as o(id, ord)
  where p.id = o.id and p.listing_id = p_listing_id;
end;
$$;

revoke all on function public.create_dealer_listing(
  uuid, smallint, smallint, integer, integer, bigint, public.listing_condition, boolean, text, text, text,
  public.body_style, public.drivetrain, public.transmission, public.fuel_type, text, text, text
) from public, anon;
revoke all on function public.update_dealer_listing(
  uuid, smallint, smallint, integer, integer, bigint, public.listing_condition, text, text, text,
  public.body_style, public.drivetrain, public.transmission, public.fuel_type, text, text, text
) from public, anon;
revoke all on function public.add_listing_photos(uuid, text[], integer[], integer[]) from public, anon;
revoke all on function public.reorder_listing_photos(uuid, uuid[]) from public, anon;
grant execute on function public.create_dealer_listing(
  uuid, smallint, smallint, integer, integer, bigint, public.listing_condition, boolean, text, text, text,
  public.body_style, public.drivetrain, public.transmission, public.fuel_type, text, text, text
) to authenticated;
grant execute on function public.update_dealer_listing(
  uuid, smallint, smallint, integer, integer, bigint, public.listing_condition, text, text, text,
  public.body_style, public.drivetrain, public.transmission, public.fuel_type, text, text, text
) to authenticated;
grant execute on function public.add_listing_photos(uuid, text[], integer[], integer[]) to authenticated;
grant execute on function public.reorder_listing_photos(uuid, uuid[]) to authenticated;

-- ---------------------------------------------------------------------------
-- Listing views
-- ---------------------------------------------------------------------------
-- Who looked at which car on which day. Only ever read by record_listing_view, to count each
-- signed-in member once a day. Never exposed.
create table private.listing_viewers (
  listing_id uuid not null references public.listings (id) on delete cascade,
  viewer uuid not null references public.profiles (id) on delete cascade,
  day date not null,
  primary key (listing_id, viewer, day)
);
create index listing_viewers_viewer_idx on private.listing_viewers (viewer);
alter table private.listing_viewers enable row level security;

-- The totals dealers see.
create table public.listing_views_daily (
  listing_id uuid not null references public.listings (id) on delete cascade,
  day date not null,
  views integer not null default 0 check (views >= 0),
  primary key (listing_id, day)
);

alter table public.listing_views_daily enable row level security;

revoke all on public.listing_views_daily from anon, authenticated;
grant select on public.listing_views_daily to authenticated;

-- The seller and Carza admins. No write policies: record_listing_view() does the counting.
create policy "Sellers read their listings' views" on public.listing_views_daily
  for select to authenticated
  using (
    (select private.is_admin())
    or exists (
      select 1 from public.listings l
      where l.id = listing_id
        and (
          l.seller_user_id = (select auth.uid())
          or (l.seller_dealership_id is not null and private.can_act_for_dealership(l.seller_dealership_id))
        )
    )
  );

insert into private.rate_limit_buckets (bucket, max_count, window_seconds) values
  ('listing_view', 600, 3600);

-- Counts a view of a car that is on sale: once per signed-in member per car per day, and never for the
-- seller's own visits. Signed-out visits aren't counted, so the numbers can't be inflated by a script.
-- Quietly does nothing when there is nothing to count.
create function public.record_listing_view(p_listing_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_viewer uuid := auth.uid();
  v_listing record;
begin
  if v_viewer is null then
    return;
  end if;
  select l.status, l.seller_user_id, l.seller_dealership_id into v_listing
  from public.listings l where l.id = p_listing_id;
  if v_listing.status is null or v_listing.status not in ('active', 'pending') then
    return;
  end if;
  if v_listing.seller_user_id = v_viewer then
    return;
  end if;
  if v_listing.seller_dealership_id is not null and (
       private.is_dealership_member(v_listing.seller_dealership_id)
       or not private.is_verified_dealership(v_listing.seller_dealership_id)
     ) then
    return;
  end if;

  begin
    perform private.enforce_rate_limit('listing_view', v_viewer);
  exception when sqlstate 'CZ429' then
    return;
  end;

  insert into private.listing_viewers (listing_id, viewer, day)
  values (p_listing_id, v_viewer, current_date)
  on conflict do nothing;
  if found then
    insert into public.listing_views_daily as d (listing_id, day, views)
    values (p_listing_id, current_date, 1)
    on conflict (listing_id, day) do update set views = d.views + 1;
  end if;
end;
$$;

-- Total views per car for a dealership's inventory. Its staff only.
create function public.dealer_listing_views(p_dealership_id uuid)
returns table (listing_id uuid, views bigint)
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
    select l.id, coalesce(sum(d.views), 0)::bigint
    from public.listings l
    left join public.listing_views_daily d on d.listing_id = l.id
    where l.seller_dealership_id = p_dealership_id
    group by l.id;
end;
$$;

revoke all on function public.record_listing_view(uuid) from public, anon;
revoke all on function public.dealer_listing_views(uuid) from public, anon;
grant execute on function public.record_listing_view(uuid) to authenticated;
grant execute on function public.dealer_listing_views(uuid) to authenticated;
