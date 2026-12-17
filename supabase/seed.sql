-- =============================================================================
-- Carza DEV seed. LOCAL / DEV ONLY. Never run against production.
-- `supabase db reset` runs this after migrations.
--
-- All seed users sign in with password: password1234
--   admin@carza.test (admin) · buyer1..3@carza.test (consumers / private sellers)
--   owner+staff for each dealership: lakeside-owner@, lakeside-staff@, metro-owner@, metro-staff@,
--   volt-owner@, volt-staff@, demo-owner@, demo-staff@ (all @carza.test)
--   CARZA Demo Motors (demo-*) carries the approved Dealer Tools demo's sample cars and views.
--   service shops: apex-owner@, apex-staff@ (Apex Detailing, approved, sells no cars) and rescue-owner@
--   (Roadside Rescue Towing, still waiting for Carza). Lakeside Toyota Honda also has a service shop.
--   parts shops: torque-owner@, torque-staff@ (Torque House Performance, approved, sells no cars, with
--   prices on catalog parts) and gearbox-owner@ (Gearbox Garage Supply, still waiting for Carza).
--
-- METRO: placeholder until the launch city is chosen. Change ONLY the center below; everything else is
-- generated relative to it (dealerships, listings, users).
-- =============================================================================

-- Everything runs in ONE transaction: if the guard below fails, nothing after it can take effect, even
-- when run with plain `psql -f` (no ON_ERROR_STOP).
begin;

-- Hard stop: refuse to run anywhere but a fresh LOCAL stack. The local CLI stack uses the well-known
-- dev JWT secret; hosted projects never do. Seeding creates a known-password admin, so this must not
-- run against carza-dev or carza-prod (e.g. via `db push --include-seed`).
do $$
begin
  if current_setting('app.settings.jwt_secret', true) is distinct from 'super-secret-jwt-token-with-at-least-32-characters-long'
     or exists (select 1 from auth.users) then
    raise exception 'seed.sql refused: only runs on an empty local Supabase stack';
  end if;
end $$;

create temporary table seed_config as
select
  'Austin'::text as city,           -- {{METRO}} display city
  'TX'::text as region,             -- {{METRO}} state
  30.2672::double precision as lat, -- {{METRO}} center latitude
  -97.7431::double precision as lng, -- {{METRO}} center longitude
  'America/Chicago'::text as tz;    -- {{METRO}} IANA timezone

select setseed(0.42);

-- Deterministic ids so the seed is reproducible and easy to reference.
create function pg_temp.sid(label text) returns uuid language sql immutable as $$ select md5('carza-seed:' || label)::uuid $$;

-- A point `north_km` / `east_km` away from the metro center.
create function pg_temp.pt(north_km double precision, east_km double precision)
returns extensions.geography language sql stable as $$
  select extensions.st_setsrid(extensions.st_makepoint(
    c.lng + east_km / (111.32 * cos(radians(c.lat))),
    c.lat + north_km / 110.574
  ), 4326)::extensions.geography
  from seed_config c
$$;

-- -----------------------------------------------------------------------------
-- Users (auth.users + identities). The signup trigger creates profiles.
-- -----------------------------------------------------------------------------
create temporary table seed_users (label text primary key, email text, display_name text);
insert into seed_users values
  ('admin',          'admin@carza.test',          'Carza Admin'),
  ('buyer1',         'buyer1@carza.test',         'Jordan Reyes'),
  ('buyer2',         'buyer2@carza.test',         'Priya Shah'),
  ('buyer3',         'buyer3@carza.test',         'Marcus Lee'),
  ('lakeside-owner', 'lakeside-owner@carza.test', 'Dana Whitfield'),
  ('lakeside-staff', 'lakeside-staff@carza.test', 'Chris Novak'),
  ('metro-owner',    'metro-owner@carza.test',    'Luis Ortega'),
  ('metro-staff',    'metro-staff@carza.test',    'Ashley Kim'),
  ('volt-owner',     'volt-owner@carza.test',     'Elena Petrova'),
  ('volt-staff',     'volt-staff@carza.test',     'Sam Okafor'),
  ('demo-owner',     'demo-owner@carza.test',     'Avery Collins'),
  ('demo-staff',     'demo-staff@carza.test',     'Jamie Park');

insert into auth.users (
  instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
  confirmation_token, email_change, email_change_token_new, recovery_token
)
select
  '00000000-0000-0000-0000-000000000000', pg_temp.sid(u.label), 'authenticated', 'authenticated', u.email,
  extensions.crypt('password1234', extensions.gen_salt('bf')), now(),
  '{"provider":"email","providers":["email"]}'::jsonb,
  jsonb_build_object('display_name', u.display_name),
  now() - interval '90 days', now(), '', '', '', ''
from seed_users u;

insert into auth.identities (id, user_id, provider_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
select
  gen_random_uuid(), pg_temp.sid(u.label), pg_temp.sid(u.label)::text,
  jsonb_build_object('sub', pg_temp.sid(u.label)::text, 'email', u.email, 'email_verified', true),
  'email', now(), now(), now()
from seed_users u;

-- Staff first: only staff and the official account can take names like 'admin'.
update public.profiles set role = 'admin' where id = pg_temp.sid('admin');

-- Verified badges (the blue check on a profile picture; only Carza gives them). A few sample
-- members have one and the rest don't, so screens show both.
update public.profiles set verified_at = now() - interval '30 days'
where id in (
  pg_temp.sid('buyer1'), pg_temp.sid('buyer2'), pg_temp.sid('demo-owner'), pg_temp.sid('lakeside-owner')
);

-- Readable usernames + home areas.
update public.profiles p
set username = replace(u.label, '-', '_'), city = c.city, region = c.region
from seed_users u, seed_config c
where p.id = pg_temp.sid(u.label);

update public.profile_private pp
set postal_code = '78701', location = private.approximate_point(pg_temp.pt(3, -2))
where pp.user_id in (pg_temp.sid('buyer1'), pg_temp.sid('buyer2'), pg_temp.sid('buyer3'));

-- -----------------------------------------------------------------------------
-- Dealerships (3 verified, 1 pending) + members
-- -----------------------------------------------------------------------------
insert into public.dealerships (
  id, slug, name, description, phone, email, website, address_line1, city, region, postal_code,
  location, timezone, verification_status, verified_at, created_by
)
select pg_temp.sid(d.label), d.slug, d.name, d.description, d.phone, d.email, d.website, d.address,
  c.city, c.region, d.postal_code, pg_temp.pt(d.north_km, d.east_km), c.tz, d.status::public.verification_status,
  case when d.status = 'verified' then now() - interval '60 days' end, pg_temp.sid(d.label || '-owner')
from seed_config c, (values
  ('lakeside', 'lakeside-toyota-honda', 'Lakeside Toyota Honda',
   'Family-owned Toyota and Honda dealer. New, certified pre-owned, and a full service department.',
   '(512) 555-0141', 'sales@lakeside.example', 'https://lakeside.example', '4100 Lakeside Blvd', '78731',
   'verified', 8.0, -6.0),
  ('metro', 'metro-auto-exchange', 'Metro Auto Exchange',
   'Independent used-car lot. Every car inspected, financing for all credit types.',
   '(512) 555-0177', 'hello@metroauto.example', 'https://metroauto.example', '920 E Industrial Pkwy', '78741',
   'verified', -5.0, 4.0),
  ('volt', 'volt-velvet-motors', 'Volt & Velvet Motors',
   'Luxury and EV specialist. Hand-picked German performance cars and electric vehicles.',
   '(512) 555-0102', 'concierge@voltvelvet.example', 'https://voltvelvet.example', '300 Congress Ave', '78701',
   'pending', 1.0, 0.5),
  ('demo', 'carza-demo-motors', 'CARZA Demo Motors',
   'Sample dealership for reviewing Dealer Tools. Not a real business: its cars are not for sale.',
   '(512) 555-0100', 'sales@demo-motors.example', null, '1200 Demo Way', '78701',
   'verified', 2.0, 1.5)
) as d(label, slug, name, description, phone, email, website, address, postal_code, status, north_km, east_km);

insert into public.dealership_members (dealership_id, user_id, role)
select pg_temp.sid(d), pg_temp.sid(d || '-' || r), r::public.dealer_role
from unnest(array['lakeside', 'metro', 'volt', 'demo']) as d, unnest(array['owner', 'staff']) as r;

-- The applications behind them: what Carza approved (the verified ones, website included) and what
-- is still waiting in its review queue (Volt & Velvet).
update public.dealerships set website_reviewed_at = verified_at where verification_status = 'verified';

insert into public.dealer_applications (
  dealership_id, legal_name, license_state, license_number, lot_size, representative_name,
  representative_title, submitted_at, approved_at, reviewed_at
)
select d.id, d.name || ' LLC', c.region, a.license, a.lot::public.dealer_lot_size, p.display_name,
  'General Manager', d.created_at, d.verified_at, d.verified_at
from seed_config c, (values
  ('lakeside', 'P104417', '101-250'),
  ('metro', 'P118203', '51-100'),
  ('volt', 'P131990', '11-25'),
  ('demo', 'P140001', '1-10')
) as a(label, license, lot)
join public.dealerships d on d.id = pg_temp.sid(a.label)
join public.profiles p on p.id = pg_temp.sid(a.label || '-owner');

-- -----------------------------------------------------------------------------
-- Vehicles + listings (~180 dealer, ~30 private)
-- -----------------------------------------------------------------------------
create temporary table seed_catalog (
  make text, model text, body public.body_style, fuel public.fuel_type, drive public.drivetrain,
  trans public.transmission, msrp integer, pool text
);
insert into seed_catalog values
  ('Toyota', 'Camry', 'sedan', 'gasoline', 'fwd', 'automatic', 29000, 'lakeside'),
  ('Toyota', 'Corolla', 'sedan', 'gasoline', 'fwd', 'cvt', 23000, 'lakeside'),
  ('Toyota', 'RAV4', 'suv', 'gasoline', 'awd', 'automatic', 32000, 'lakeside'),
  ('Toyota', 'Tacoma', 'pickup', 'gasoline', '4wd', 'automatic', 38000, 'lakeside'),
  ('Toyota', 'Highlander', 'suv', 'gasoline', 'awd', 'automatic', 42000, 'lakeside'),
  ('Toyota', 'Prius', 'hatchback', 'hybrid', 'fwd', 'cvt', 29000, 'lakeside'),
  ('Toyota', 'Tundra', 'pickup', 'gasoline', '4wd', 'automatic', 52000, 'lakeside'),
  ('Honda', 'Civic', 'sedan', 'gasoline', 'fwd', 'cvt', 25000, 'lakeside'),
  ('Honda', 'Accord', 'sedan', 'gasoline', 'fwd', 'cvt', 30000, 'lakeside'),
  ('Honda', 'CR-V', 'suv', 'gasoline', 'awd', 'cvt', 33000, 'lakeside'),
  ('Honda', 'Pilot', 'suv', 'gasoline', 'awd', 'automatic', 42000, 'lakeside'),
  ('Honda', 'Odyssey', 'minivan', 'gasoline', 'fwd', 'automatic', 40000, 'lakeside'),
  ('Ford', 'F-150', 'pickup', 'gasoline', '4wd', 'automatic', 50000, 'metro'),
  ('Ford', 'Explorer', 'suv', 'gasoline', 'awd', 'automatic', 40000, 'metro'),
  ('Ford', 'Mustang', 'coupe', 'gasoline', 'rwd', 'manual', 35000, 'metro'),
  ('Chevrolet', 'Silverado 1500', 'pickup', 'gasoline', '4wd', 'automatic', 48000, 'metro'),
  ('Chevrolet', 'Equinox', 'suv', 'gasoline', 'fwd', 'automatic', 29000, 'metro'),
  ('Jeep', 'Wrangler', 'suv', 'gasoline', '4wd', 'manual', 38000, 'metro'),
  ('Jeep', 'Grand Cherokee', 'suv', 'gasoline', '4wd', 'automatic', 44000, 'metro'),
  ('Subaru', 'Outback', 'wagon', 'gasoline', 'awd', 'cvt', 32000, 'metro'),
  ('Subaru', 'Crosstrek', 'crossover', 'gasoline', 'awd', 'cvt', 27000, 'metro'),
  ('Nissan', 'Rogue', 'suv', 'gasoline', 'awd', 'cvt', 30000, 'metro'),
  ('Hyundai', 'Tucson', 'suv', 'gasoline', 'awd', 'automatic', 30000, 'metro'),
  ('Kia', 'Telluride', 'suv', 'gasoline', 'awd', 'automatic', 40000, 'metro'),
  ('Mazda', 'CX-5', 'suv', 'gasoline', 'awd', 'automatic', 30000, 'metro'),
  ('Ram', '1500', 'pickup', 'gasoline', '4wd', 'automatic', 48000, 'metro'),
  ('Volkswagen', 'Golf GTI', 'hatchback', 'gasoline', 'fwd', 'manual', 33000, 'metro'),
  ('Tesla', 'Model 3', 'sedan', 'electric', 'rwd', 'automatic', 42000, 'volt'),
  ('Tesla', 'Model Y', 'suv', 'electric', 'awd', 'automatic', 48000, 'volt'),
  ('BMW', '3 Series', 'sedan', 'gasoline', 'rwd', 'automatic', 46000, 'volt'),
  ('BMW', 'X5', 'suv', 'gasoline', 'awd', 'automatic', 66000, 'volt'),
  ('Mercedes-Benz', 'C-Class', 'sedan', 'gasoline', 'rwd', 'automatic', 48000, 'volt'),
  ('Mercedes-Benz', 'GLE', 'suv', 'gasoline', 'awd', 'automatic', 63000, 'volt'),
  ('Audi', 'Q5', 'suv', 'gasoline', 'awd', 'dct', 47000, 'volt'),
  ('Lexus', 'RX', 'suv', 'hybrid', 'awd', 'cvt', 52000, 'volt'),
  ('Porsche', 'Macan', 'suv', 'gasoline', 'awd', 'dct', 65000, 'volt'),
  ('Rivian', 'R1T', 'pickup', 'electric', 'awd', 'automatic', 75000, 'volt'),
  ('Ford', 'Mustang Mach-E', 'suv', 'electric', 'awd', 'automatic', 45000, 'volt'),
  ('Hyundai', 'Ioniq 5', 'crossover', 'electric', 'awd', 'automatic', 46000, 'volt');

create temporary table seed_listings (
  n integer primary key, seller text, is_dealer boolean, make text, model text, body public.body_style,
  fuel public.fuel_type, drive public.drivetrain, trans public.transmission, msrp integer,
  year smallint, mileage integer, condition public.listing_condition, status public.listing_status,
  price_cents bigint, north_km double precision, east_km double precision, published_days_ago integer
);

do $$
declare
  v_plan text[] := array[]::text[];
  v_seller text;
  v_cat record;
  v_age integer;
  v_year smallint;
  v_miles integer;
  v_cond public.listing_condition;
  v_status public.listing_status;
  v_price numeric;
  v_n integer := 0;
  v_r double precision;
  v_this_year integer := extract(year from now())::integer;
begin
  -- 90 Lakeside, 80 Metro, 8 Volt (pending → drafts), 30 private (10 per buyer). Enough cars per model that
  -- price estimates (listing_insights needs 5+ comparables) show up in dev.
  v_plan := v_plan || array_fill('lakeside'::text, array[90]) || array_fill('metro'::text, array[80])
    || array_fill('volt'::text, array[8])
    || array_fill('buyer1'::text, array[10]) || array_fill('buyer2'::text, array[10]) || array_fill('buyer3'::text, array[10]);

  foreach v_seller in array v_plan loop
    v_n := v_n + 1;
    select * into v_cat from seed_catalog c
    where c.pool = case when v_seller like 'buyer%' then c.pool else v_seller end
    order by random() limit 1;

    v_r := random();
    if v_seller = 'lakeside' and v_r < 0.35 then
      v_age := 0; v_cond := 'new';
    elsif v_seller = 'lakeside' and v_r < 0.65 then
      v_age := 1 + floor(random() * 4)::integer; v_cond := 'certified';
    else
      v_age := 1 + floor(random() * 12)::integer; v_cond := 'used';
    end if;
    v_year := (v_this_year + 1 - v_age)::smallint;
    v_miles := case when v_cond = 'new' then 5 + floor(random() * 40)::integer
      else greatest(1500, (v_age * (9000 + random() * 6000))::integer) end;
    v_price := v_cat.msrp * power(0.92, v_age) * (0.92 + random() * 0.16)
      - case when v_cond = 'new' then 0 else v_miles * 0.02 end;
    v_price := greatest(3500, round(v_price / 100) * 100);

    v_r := random();
    v_status := case
      when v_seller = 'volt' then 'draft'
      when v_r < 0.80 then 'active'
      when v_r < 0.88 then 'pending'
      when v_r < 0.95 then 'sold'
      else 'draft' end;

    insert into seed_listings values (
      v_n, v_seller, v_seller not like 'buyer%', v_cat.make, v_cat.model, v_cat.body, v_cat.fuel, v_cat.drive,
      v_cat.trans, v_cat.msrp, v_year, v_miles, v_cond, v_status, (v_price * 100)::bigint,
      (random() - 0.5) * 50, (random() - 0.5) * 50, floor(random() * 45)::integer
    );
  end loop;
end $$;

insert into public.vehicles (
  id, owner_user_id, owner_dealership_id, vin, year, make_id, model_id, mileage, body_style, drivetrain,
  transmission, fuel_type, exterior_color, interior_color, trim_level
)
select
  pg_temp.sid('vehicle-' || s.n),
  case when s.is_dealer then null else pg_temp.sid(s.seller) end,
  case when s.is_dealer then pg_temp.sid(s.seller) end,
  (select string_agg(substr('ABCDEFGHJKLMNPRSTUVWXYZ0123456789', 1 + floor(random() * 33)::integer, 1), '')
   from generate_series(1, 17 + s.n * 0)),
  s.year, mk.id, md.id, s.mileage, s.body, s.drive, s.trans, s.fuel,
  (array['White', 'Black', 'Silver', 'Gray', 'Blue', 'Red', 'Green', 'Pearl'])[1 + floor(random() * 8)::integer],
  (array['Black', 'Gray', 'Beige', 'Brown'])[1 + floor(random() * 4)::integer],
  (array['Base', 'Sport', 'Limited', 'Premium', 'XLE', 'EX-L', 'Touring', null])[1 + floor(random() * 8)::integer]
from seed_listings s
join public.vehicle_makes mk on mk.name = s.make
join public.vehicle_models md on md.make_id = mk.id and md.name = s.model;

insert into public.listings (
  id, vehicle_id, seller_user_id, seller_dealership_id, status, condition, price_cents, description,
  stock_number, location, city, region, published_at, created_at
)
select
  pg_temp.sid('listing-' || s.n),
  pg_temp.sid('vehicle-' || s.n),
  case when s.is_dealer then null else pg_temp.sid(s.seller) end,
  case when s.is_dealer then pg_temp.sid(s.seller) end,
  -- A dealer's car is sold by recording the sale (below), so those start out on sale.
  case when s.is_dealer and s.status = 'sold' then 'active' else s.status end,
  s.condition, s.price_cents,
  case when s.is_dealer
    then format('%s %s %s in great shape. %s miles. Clean title, inspected, ready for a test drive.',
                s.year, s.make, s.model, to_char(s.mileage, 'FM999,999'))
    else format('Selling my %s %s %s. %s miles, always garage kept, all service records. Price is firm-ish, serious buyers only.',
                s.year, s.make, s.model, to_char(s.mileage, 'FM999,999'))
  end,
  case when s.is_dealer then upper(left(s.seller, 1)) || lpad(s.n::text, 5, '0') end,
  -- The listings trigger replaces this with the dealership location (dealer) or snaps it to the grid (private).
  pg_temp.pt(s.north_km, s.east_km), c.city, c.region,
  case when s.status <> 'draft' then now() - make_interval(days => s.published_days_ago) end,
  now() - make_interval(days => s.published_days_ago + 2)
from seed_listings s, seed_config c;

insert into public.listing_private_locations (listing_id, location, postal_code)
select pg_temp.sid('listing-' || s.n), pg_temp.pt(s.north_km, s.east_km), '78701'
from seed_listings s where not s.is_dealer;

-- Dealer cars that have sold: each has its sale on record (some on Carza, some elsewhere, a little
-- under asking), which is what moves a dealer listing to sold.
insert into public.listing_sales (listing_id, dealership_id, source, amount_cents, sold_at)
select pg_temp.sid('listing-' || s.n), pg_temp.sid(s.seller),
  (case when s.n % 3 = 0 then 'elsewhere' else 'carza' end)::public.sale_source,
  (s.price_cents * (0.94 + (s.n % 5) * 0.01) / 10000)::bigint * 10000,
  now() - make_interval(days => greatest(1, s.published_days_ago / 2))
from seed_listings s where s.is_dealer and s.status = 'sold';

update public.listings l set status = 'sold'
from seed_listings s
where l.id = pg_temp.sid('listing-' || s.n) and s.is_dealer and s.status = 'sold';

-- -----------------------------------------------------------------------------
-- Dealer Tools demo: the sample data from the approved Dealer Tools demo, at its own dealership
-- (CARZA Demo Motors). LOCAL ONLY, like everything in this file: these cars and view counts are
-- samples and never reach production.
--
-- Made with the app's own functions, acting as the people involved, so the sale, the activity feed
-- and the audit log are exactly what the app writes when a dealer does this. (No offers: they are
-- switched off.)
-- -----------------------------------------------------------------------------
create function pg_temp.act_as(label text) returns void language sql as $$
  select set_config(
    'request.jwt.claims',
    case when label is null then ''
      else json_build_object('sub', pg_temp.sid(label), 'role', 'authenticated')::text end,
    true
  );
$$;

select pg_temp.act_as('demo-owner');

create temporary table demo_cars as
select c.stock, c.views, public.create_dealer_listing(
  p_dealership_id => pg_temp.sid('demo'),
  p_year => c.year::smallint,
  p_make_id => mk.id,
  p_model_id => m.id,
  p_mileage => c.mileage,
  p_price_cents => c.price::bigint * 100,
  p_condition => 'used',
  p_publish => true,
  p_trim_level => c.trim,
  p_stock_number => c.stock,
  p_body_style => c.body::public.body_style,
  p_fuel_type => c.fuel::public.fuel_type
) as listing_id
from (values
  ('F1048', 2023, 'Ferrari', 'SF90 Stradale', null, 2482, 459950, 246, 'coupe', 'plug_in_hybrid'),
  ('R2087', 2024, 'Land Rover', 'Range Rover', 'SV P530', 6140, 219900, 328, 'suv', 'gasoline'),
  ('P1062', 2024, 'Porsche', '911', 'Turbo S', 3118, 248500, 187, 'coupe', 'gasoline'),
  ('M1137', 2023, 'Mercedes-Benz', 'G-Class', 'AMG G 63', 8750, 189500, 154, 'suv', 'gasoline')
) as c(stock, year, make, model, trim, mileage, price, views, body, fuel)
join public.vehicle_makes mk on mk.name = c.make
join public.vehicle_models m on m.make_id = mk.id and m.name = c.model;

-- Sample views, spread over the last two weeks (most recent days busiest).
insert into public.listing_views_daily (listing_id, day, views)
select c.listing_id, current_date - d.n,
  case when d.n = 0 then c.views - (c.views / 20) * 13 else c.views / 20 end
from demo_cars c, generate_series(0, 13) as d(n);

-- The Ferrari sold on Carza, a little under asking.
select pg_temp.act_as('demo-owner');
select public.record_listing_sale(c.listing_id, 'carza', 44900000) from demo_cars c where c.stock = 'F1048';

select pg_temp.act_as(null);

-- -----------------------------------------------------------------------------
-- Conversations + messages (8 consumer↔dealer, 4 consumer↔consumer)
-- -----------------------------------------------------------------------------
create temporary table seed_threads as
with dealer_targets as (
  select s.n, row_number() over (order by s.n) as k from seed_listings s
  where s.is_dealer and s.seller <> 'volt' and s.status = 'active'
), private_targets as (
  select s.n, s.seller, row_number() over (order by s.n) as k from seed_listings s
  where not s.is_dealer and s.status = 'active'
)
select 'dealer'::text as kind, d.n, (array['buyer1', 'buyer2', 'buyer3'])[1 + (d.k % 3)] as buyer, null::text as seller, d.k
from dealer_targets d where d.k <= 8
union all
select 'private', p.n,
  (array['buyer1', 'buyer2', 'buyer3'])[1 + ((array_position(array['buyer1', 'buyer2', 'buyer3'], p.seller)) % 3)],
  p.seller, p.k
from private_targets p where p.k <= 4;

insert into public.conversations (id, listing_id, dealership_id, created_by, created_at)
select pg_temp.sid('conv-' || t.n), pg_temp.sid('listing-' || t.n), l.seller_dealership_id, pg_temp.sid(t.buyer),
  now() - make_interval(days => 6 + t.k::integer)
from seed_threads t join public.listings l on l.id = pg_temp.sid('listing-' || t.n);

insert into public.conversation_participants (conversation_id, user_id)
select pg_temp.sid('conv-' || t.n), pg_temp.sid(t.buyer) from seed_threads t
union all
select pg_temp.sid('conv-' || t.n), pg_temp.sid(t.seller) from seed_threads t where t.kind = 'private';

do $$
declare
  v_t record;
  v_lines text[];
  v_i integer;
  v_seller_user uuid;
  v_dealer_staff uuid;
begin
  for v_t in select * from seed_threads order by kind, k loop
    v_lines := case v_t.kind
      when 'dealer' then array[
        'Hi! Is this one still available?',
        'It is! Would you like to come see it this week?',
        'Yes please. Any flexibility on the price?',
        'We can talk numbers when you''re here. We also have financing options.',
        'Great. Does it have any accident history?',
        'Clean history report, I can send it over. Saturday morning works for us.'
      ]
      else array[
        'Hey, is your car still for sale?',
        'Yes, still available.',
        'Would you be open to a pre-purchase inspection?',
        'Sure, as long as it''s at a shop nearby.',
        'Perfect, I''ll set one up.'
      ] end;
    select l.seller_user_id into v_seller_user from public.listings l where l.id = pg_temp.sid('listing-' || v_t.n);
    v_dealer_staff := case when v_t.kind = 'dealer' then (
      select m.user_id from public.dealership_members m
      join public.listings l on l.seller_dealership_id = m.dealership_id
      where l.id = pg_temp.sid('listing-' || v_t.n) and m.role = 'staff') end;

    for v_i in 1 .. (3 + (v_t.k::integer % (cardinality(v_lines) - 2))) loop
      insert into public.messages (conversation_id, sender_id, body, created_at)
      values (
        pg_temp.sid('conv-' || v_t.n),
        case when v_i % 2 = 1 then pg_temp.sid(v_t.buyer) else coalesce(v_dealer_staff, v_seller_user) end,
        v_lines[v_i],
        now() - make_interval(days => 6 + v_t.k::integer) + make_interval(hours => v_i * 3)
      );
    end loop;
  end loop;
end $$;

-- -----------------------------------------------------------------------------
-- Test drives (dealer listings, dealership-local business hours, all statuses)
-- -----------------------------------------------------------------------------
create temporary table seed_drives as
select s.n, row_number() over (order by s.n) as k,
  (array['buyer1', 'buyer2', 'buyer3'])[1 + (row_number() over (order by s.n) % 3)::integer] as buyer
from seed_listings s
where s.is_dealer and s.seller <> 'volt' and s.status = 'active'
order by s.n
limit 8;

-- Local wall-clock time `days` from today at `hour`:00 in the dealership timezone, as an absolute instant.
create function pg_temp.local_slot(days integer, hour integer) returns timestamptz language sql stable as $$
  select ((date_trunc('day', now() at time zone c.tz) + make_interval(days => days, hours => hour)) at time zone c.tz)
  from seed_config c
$$;

insert into public.test_drive_requests (
  id, listing_id, dealership_id, requester_id, proposed_times, confirmed_time, confirmed_end, status,
  requester_note, dealer_note, created_at
)
select
  pg_temp.sid('drive-' || d.n),
  l.id, l.seller_dealership_id, pg_temp.sid(d.buyer),
  case when x.status = 'completed'
    then array[pg_temp.local_slot(-3, 10), pg_temp.local_slot(-3, 14)]
    else array[pg_temp.local_slot(2 + d.k::integer, 10), pg_temp.local_slot(2 + d.k::integer, 15), pg_temp.local_slot(3 + d.k::integer, 11)]
  end,
  case when x.status in ('confirmed', 'completed')
    then case when x.status = 'completed' then pg_temp.local_slot(-3, 10) else pg_temp.local_slot(2 + d.k::integer, 15) end end,
  case when x.status in ('confirmed', 'completed')
    then case when x.status = 'completed' then pg_temp.local_slot(-3, 10) else pg_temp.local_slot(2 + d.k::integer, 15) end
         + interval '30 minutes' end,
  x.status::public.test_drive_status,
  'I''d like to bring my partner along if that''s ok.',
  case x.status when 'confirmed' then 'See you then! Ask for Chris at the front desk.'
                when 'declined' then 'Sorry, that car has a pending deal.' end,
  now() - make_interval(days => 5 - d.k::integer % 4)
from seed_drives d
join public.listings l on l.id = pg_temp.sid('listing-' || d.n)
join (values (1, 'requested'), (2, 'requested'), (3, 'confirmed'), (4, 'confirmed'), (5, 'declined'),
             (6, 'cancelled'), (7, 'completed'), (8, 'requested')) as x(k, status) on x.k = d.k;

-- Matching in-app notifications for the dealer side (the RPCs create these in real use).
insert into public.notifications (user_id, type, data, created_at)
select m.user_id, 'test_drive_requested',
  jsonb_build_object('test_drive_id', t.id, 'listing_id', t.listing_id, 'dealership_id', t.dealership_id),
  t.created_at
from public.test_drive_requests t
join public.dealership_members m on m.dealership_id = t.dealership_id
where t.status = 'requested';

-- -----------------------------------------------------------------------------
-- Saved listings + reports
-- -----------------------------------------------------------------------------
insert into public.saved_listings (user_id, listing_id)
select pg_temp.sid(b), pg_temp.sid('listing-' || s.n)
from seed_listings s, unnest(array['buyer1', 'buyer2']) as b
where s.status = 'active' and s.n % 7 = 0
  and not exists (select 1 from seed_listings x where x.n = s.n and x.seller = b);

insert into public.reports (reporter_id, target_type, target_id, reason, details)
select pg_temp.sid('buyer3'), 'listing', pg_temp.sid('listing-' || s.n), 'scam',
  'Seller asked me to pay a deposit by gift card before seeing the car.'
from seed_listings s where not s.is_dealer and s.seller <> 'buyer3' and s.status = 'active'
order by s.n limit 1;

insert into public.reports (reporter_id, target_type, target_id, reason, details)
select pg_temp.sid('buyer2'), 'listing', pg_temp.sid('listing-' || s.n), 'misleading',
  'Photos don''t match the trim listed.'
from seed_listings s where s.is_dealer and s.seller = 'metro' and s.status = 'active'
order by s.n desc limit 1;

-- -----------------------------------------------------------------------------
-- Social feed: follows, posts, replies, likes (text only; no seeded images)
-- -----------------------------------------------------------------------------
update public.profiles p
set bio = b.bio
from (values
  ('buyer1', 'Weekend canyon runs. Currently daily-driving a 2016 WRX.'),
  ('buyer2', 'EV convert. Ask me about road trips in a Model 3.'),
  ('buyer3', 'Truck guy. Overlanding, mods, and too many recovery boards.')
) as b(label, bio)
where p.id = pg_temp.sid(b.label);

insert into public.follows (follower_id, followee_id)
select pg_temp.sid(f), pg_temp.sid(t)
from (values ('buyer1', 'buyer2'), ('buyer1', 'buyer3'), ('buyer2', 'buyer1'), ('buyer3', 'buyer1'),
  ('lakeside-owner', 'buyer3'), ('metro-owner', 'buyer1')) as x(f, t);

insert into public.posts (id, author_id, body, created_at)
select pg_temp.sid('post-' || x.n), pg_temp.sid(x.author), x.body, now() - x.age
from (values
  (1, 'buyer1', 'Cars and coffee this Saturday at 8. Who''s in? Bringing the WRX, freshly detailed.', interval '25 minutes'),
  (2, 'buyer2', 'Hit 1,000 miles on a single road trip without range anxiety once. The charging map is finally good enough.', interval '2 hours'),
  (3, 'buyer3', 'Installed a 2" lift and 33s on the Tacoma this weekend. Took 6 hours and two trips to the parts store.', interval '5 hours'),
  (4, 'buyer1', 'Unpopular opinion: manual transmissions make every commute more fun, even in traffic.', interval '1 day'),
  (5, 'lakeside-owner', 'Detailing tip: clay bar before you wax. Your paint will thank you.', interval '2 days'),
  (6, 'buyer2', 'What''s the best scenic drive within two hours of here? Looking for curves, not highways.', interval '3 days')
) as x(n, author, body, age);

insert into public.posts (author_id, reply_to_id, body, created_at)
select pg_temp.sid(x.author), pg_temp.sid('post-' || x.parent), x.body, now() - x.age
from (values
  ('buyer3', 1, 'I''m in. Truck will be the one with mud on it.', interval '20 minutes'),
  ('buyer2', 1, 'Count me in. Bringing donuts.', interval '15 minutes'),
  ('buyer1', 3, 'Looks mean. Any rubbing at full lock?', interval '4 hours'),
  ('buyer3', 6, 'The back roads out west through the hill country. Go early on a Sunday.', interval '2 days')
) as x(author, parent, body, age);

insert into public.post_likes (post_id, user_id)
select pg_temp.sid('post-' || x.n), pg_temp.sid(x.who)
from (values (1, 'buyer2'), (1, 'buyer3'), (1, 'metro-owner'), (2, 'buyer1'), (3, 'buyer1'),
  (3, 'lakeside-owner'), (4, 'buyer3'), (5, 'buyer1'), (6, 'buyer3')) as x(n, who);

-- -----------------------------------------------------------------------------
-- Events + RSVPs (the host's own RSVP is added by trigger)
-- -----------------------------------------------------------------------------
insert into public.events (id, host_id, title, description, starts_at, ends_at, timezone, venue_name, address, postal_code, capacity)
select pg_temp.sid('event-' || x.n), pg_temp.sid(x.host), x.title, x.description,
  -- Day offsets from today, at local wall-clock hours in the metro's timezone.
  (date_trunc('day', now() at time zone c.tz) + x.starts_in) at time zone c.tz,
  (date_trunc('day', now() at time zone c.tz) + x.starts_in + x.duration) at time zone c.tz,
  c.tz, x.venue, x.address, x.zip, x.capacity
from seed_config c, (values
  (1, 'buyer1', 'Cars & Coffee',
   'Bring whatever you drive. Coffee''s on the shop, donuts are on Priya. Park nose-out, no burnouts.',
   interval '3 days 8 hours', interval '3 hours', 'Fleet Street Coffee', '1200 S Lamar Blvd', '78704', null::integer),
  (2, 'buyer3', 'Hill Country Cruise',
   'A relaxed 90-mile loop through the hills with a lunch stop. We leave at 9 sharp, so fuel up first.',
   interval '6 days 9 hours', interval '6 hours', 'Shell on Bee Cave Rd', '5700 Bee Cave Rd', '78746', 25),
  (3, 'lakeside-owner', 'Detailing Night: Clay & Wax 101',
   'Hands-on detailing basics in our service bay. Bring a microfiber or two; we supply the rest.',
   interval '9 days 18 hours', interval '2 hours', 'Lakeside Toyota Honda', '4100 Lakeside Blvd', '78731', 15),
  (4, 'buyer2', 'EV Meetup & Range Talk',
   'Owners and the EV-curious. Bring questions about charging, road trips and home chargers.',
   interval '13 days 18 hours', interval '2 hours', 'Downtown Library Plaza', null, '78701', null)
) as x(n, host, title, description, starts_in, duration, venue, address, zip, capacity);

insert into public.event_rsvps (event_id, user_id)
select pg_temp.sid('event-' || x.n), pg_temp.sid(x.who)
from (values (1, 'buyer2'), (1, 'buyer3'), (1, 'metro-owner'), (1, 'lakeside-staff'), (2, 'buyer1'),
  (2, 'buyer2'), (3, 'buyer1'), (4, 'buyer1')) as x(n, who);

-- Cruise Radar: the Hill Country Cruise gets a route, and a Sunset Cruise starts an hour after the
-- database is reset, so its host (Jordan, buyer1) can take it live in tests; Priya (buyer2) is going.
-- The lines are straight between the pins: the local stack draws no real driving routes.
insert into public.events (id, host_id, title, description, starts_at, ends_at, timezone, venue_name, address, postal_code, capacity)
select pg_temp.sid('event-5'), pg_temp.sid('buyer1'), 'Sunset Cruise',
  'Downtown to the hills and back while the light lasts. Stay together, no racing.',
  now() + interval '1 hour', now() + interval '4 hours', c.tz, 'Congress Ave Bridge', '100 S Congress Ave', '78701', 20
from seed_config c;

insert into public.event_rsvps (event_id, user_id) values (pg_temp.sid('event-5'), pg_temp.sid('buyer2'));

update public.events e
set cruise_route = jsonb_build_object(
  'stops', (select jsonb_agg(jsonb_build_object('lat', p.lat, 'lng', p.lng) order by p.n) from unnest(r.lats, r.lngs) with ordinality as p(lat, lng, n)),
  'line', (select jsonb_agg(jsonb_build_array(p.lng, p.lat) order by p.n) from unnest(r.lats, r.lngs) with ordinality as p(lat, lng, n)),
  'distanceM', r.distance_m, 'durationS', r.duration_s)
from (values
  ('event-5', array[30.2616, 30.3216, 30.2669], array[-97.7451, -97.7731, -97.7729], 16500, 1800),
  ('event-2', array[30.2849, 30.3929, 30.4405, 30.2849], array[-97.8178, -98.0565, -97.9442, -97.8178], 145000, 9000)
) as r(event, lats, lngs, distance_m, duration_s)
where e.id = pg_temp.sid(r.event);

-- -----------------------------------------------------------------------------
-- Service shops: sample businesses for the Service login. LOCAL ONLY, like everything in this file.
--
--   * Lakeside Toyota Honda, an approved dealer, also runs an approved service shop: a storefront, with
--     a street address and hours.
--   * Apex Detailing sells no cars (its standing as a dealer is empty). An approved mobile service, so
--     no street address: only its city shows. apex-owner@ and apex-staff@carza.test.
--   * Roadside Rescue Towing has applied and is still waiting for Carza. rescue-owner@carza.test.
--
-- Their people are created here, after everything above, so the random numbers that shape the cars and
-- listings stay exactly as they were (every new account draws one for its first username).
-- -----------------------------------------------------------------------------
create temporary table seed_shop_users (label text primary key, email text, display_name text);
insert into seed_shop_users values
  ('apex-owner',   'apex-owner@carza.test',   'Nia Carter'),
  ('apex-staff',   'apex-staff@carza.test',   'Diego Ramos'),
  ('rescue-owner', 'rescue-owner@carza.test', 'Hank Morrison');

insert into auth.users (
  instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
  confirmation_token, email_change, email_change_token_new, recovery_token
)
select
  '00000000-0000-0000-0000-000000000000', pg_temp.sid(u.label), 'authenticated', 'authenticated', u.email,
  extensions.crypt('password1234', extensions.gen_salt('bf')), now(),
  '{"provider":"email","providers":["email"]}'::jsonb,
  jsonb_build_object('display_name', u.display_name),
  now() - interval '30 days', now(), '', '', '', ''
from seed_shop_users u;

insert into auth.identities (id, user_id, provider_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
select
  gen_random_uuid(), pg_temp.sid(u.label), pg_temp.sid(u.label)::text,
  jsonb_build_object('sub', pg_temp.sid(u.label)::text, 'email', u.email, 'email_verified', true),
  'email', now(), now(), now()
from seed_shop_users u;

update public.profiles p
set username = replace(u.label, '-', '_'), city = c.city, region = c.region
from seed_shop_users u, seed_config c
where p.id = pg_temp.sid(u.label);

-- The two businesses that sell no cars. verification_status is empty on purpose: neither has applied to
-- be a dealer. The address, phone and email here are the business's own (how Carza reaches it), not
-- what the listing shows. City, state and map point come from the ZIP code (trigger).
insert into public.dealerships (
  id, slug, name, phone, email, website, address_line1, postal_code, timezone, verification_status,
  created_by
)
select pg_temp.sid(b.label), b.slug, b.name, b.phone, b.email, b.website, b.address, b.postal_code, c.tz,
  null::public.verification_status, pg_temp.sid(b.label || '-owner')
from seed_config c, (values
  ('apex', 'apex-detailing', 'Apex Detailing', '(512) 555-0162', 'nia@apexdetailing.example',
   'https://apexdetailing.example', '2207 Kinney Ave', '78704'),
  ('rescue', 'roadside-rescue-towing', 'Roadside Rescue Towing', '(512) 555-0188',
   'dispatch@roadsiderescue.example', null, '6100 S Congress Ave', '78745')
) as b(label, slug, name, phone, email, website, address, postal_code);

insert into public.dealership_members (dealership_id, user_id, role) values
  (pg_temp.sid('apex'), pg_temp.sid('apex-owner'), 'owner'),
  (pg_temp.sid('apex'), pg_temp.sid('apex-staff'), 'staff'),
  (pg_temp.sid('rescue'), pg_temp.sid('rescue-owner'), 'owner');

-- The listings, as they were applied for. Each takes its slug, logo and (reviewed) website from its
-- business, and its city, state and map point from its ZIP code (triggers). All three ZIP codes are in
-- the metro, so a search around 78701 finds the approved ones.
insert into public.service_shops (
  dealership_id, name, description, categories, phone, address_line1, opening_hours, timezone,
  postal_code
)
select pg_temp.sid(s.label), s.name, s.description, s.categories::public.service_category[], s.phone,
  s.address, s.hours::jsonb, c.tz, s.postal_code
from seed_config c, (values
  ('lakeside', 'Lakeside Toyota Honda Service',
   'Factory-trained technicians for Toyota and Honda, and happy to work on anything else. Oil changes, brakes, alignments, tires and state inspections. Loaner cars by appointment.',
   '{mechanics,tires-wheels}', '(512) 555-0143', '4100 Lakeside Blvd',
   '{"mon":{"open":"07:30","close":"18:00"},"tue":{"open":"07:30","close":"18:00"},"wed":{"open":"07:30","close":"18:00"},"thu":{"open":"07:30","close":"18:00"},"fri":{"open":"07:30","close":"18:00"},"sat":{"open":"08:00","close":"16:00"},"sun":null}',
   '78731'),
  ('apex', 'Apex Detailing',
   'Mobile detailing that comes to your home or office. Paint correction, ceramic coating, window tint and paint protection film.',
   '{detailing,tint-wraps}', '(512) 555-0163', null,
   '{"mon":{"open":"08:00","close":"17:00"},"tue":{"open":"08:00","close":"17:00"},"wed":{"open":"08:00","close":"17:00"},"thu":{"open":"08:00","close":"17:00"},"fri":{"open":"08:00","close":"17:00"},"sat":{"open":"09:00","close":"14:00"},"sun":null}',
   '78704'),
  ('rescue', 'Roadside Rescue Towing',
   'Towing, jump starts, lockouts and flatbed transport across the metro, day and night.',
   '{towing}', '(512) 555-0189', null, null, '78745')
) as s(label, name, description, categories, phone, address, hours, postal_code);

insert into public.shop_applications (
  dealership_id, kind, legal_name, registration_state, registration_number, representative_name,
  representative_title
)
select pg_temp.sid(a.label), 'service', a.legal_name, c.region, a.registration, p.display_name, a.title
from seed_config c, (values
  ('lakeside', 'Lakeside Toyota Honda LLC', 'TX-0804417', 'Service Director'),
  ('apex', 'Apex Detailing LLC', 'TX-0931172', 'Owner'),
  ('rescue', 'Roadside Rescue Towing Inc', null, 'Owner')
) as a(label, legal_name, registration, title)
join public.profiles p on p.id = pg_temp.sid(a.label || '-owner');

-- Carza approves Lakeside's shop and Apex Detailing with the app's own function, the way the review
-- screen does: on the version the reviewer has just loaded. That puts the decision on the record,
-- tells the owners and clears Apex's website to be shown. Roadside Rescue stays in the queue.
select pg_temp.act_as('admin');
select public.review_shop_application(
  pg_temp.sid(x), 'service', 'approve', public.shop_review_version(pg_temp.sid(x), 'service')
)
from unnest(array['lakeside', 'apex']) as x;

-- A member asks Apex Detailing a question, and the shop answers.
select pg_temp.act_as('buyer2');
create temporary table seed_service_thread as
select public.start_service_conversation(
  pg_temp.sid('apex'),
  'Hi! Do you do ceramic coating on a Model 3? And do you come out to downtown (78701)?'
) as id;

-- Asked three hours ago, not this instant.
update public.messages m set created_at = now() - interval '3 hours'
from seed_service_thread t where m.conversation_id = t.id;
update public.conversations c
set created_at = now() - interval '3 hours', last_message_at = now() - interval '3 hours'
from seed_service_thread t where c.id = t.id;
update public.conversation_participants p set last_read_at = now() - interval '3 hours'
from seed_service_thread t where p.conversation_id = t.id;

select pg_temp.act_as('apex-staff');
select public.mark_conversation_read(t.id) from seed_service_thread t;
insert into public.messages (conversation_id, body, created_at)
select t.id,
  'We do! A full ceramic package on a Model 3 takes about a day, and yes, we come to you anywhere downtown. Want a quote?',
  now() - interval '2 hours'
from seed_service_thread t;

select pg_temp.act_as(null);

-- -----------------------------------------------------------------------------
-- Parts shops: sample businesses for the Parts login. LOCAL ONLY, like everything in this file.
--
--   * Torque House Performance sells no cars. An approved parts shop with prices on a few catalog
--     parts, each linking to its own website. torque-owner@ and torque-staff@carza.test.
--   * Gearbox Garage Supply has applied and is still waiting for Carza. gearbox-owner@carza.test.
--
-- Made with the app's own functions, acting as the people involved, so the businesses, the
-- applications, Carza's decision and the record are what the app writes. (So their ids are not fixed:
-- find them by slug, torque-house-performance and gearbox-garage-supply.) After everything above, for
-- the same reason as the service shops.
-- -----------------------------------------------------------------------------
create temporary table seed_parts_users (label text primary key, email text, display_name text);
insert into seed_parts_users values
  ('torque-owner',  'torque-owner@carza.test',  'Marcus Bell'),
  ('torque-staff',  'torque-staff@carza.test',  'Lena Ortiz'),
  ('gearbox-owner', 'gearbox-owner@carza.test', 'Tom Becker');

insert into auth.users (
  instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
  confirmation_token, email_change, email_change_token_new, recovery_token
)
select
  '00000000-0000-0000-0000-000000000000', pg_temp.sid(u.label), 'authenticated', 'authenticated', u.email,
  extensions.crypt('password1234', extensions.gen_salt('bf')), now(),
  '{"provider":"email","providers":["email"]}'::jsonb,
  jsonb_build_object('display_name', u.display_name),
  now() - interval '30 days', now(), '', '', '', ''
from seed_parts_users u;

insert into auth.identities (id, user_id, provider_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
select
  gen_random_uuid(), pg_temp.sid(u.label), pg_temp.sid(u.label)::text,
  jsonb_build_object('sub', pg_temp.sid(u.label)::text, 'email', u.email, 'email_verified', true),
  'email', now(), now(), now()
from seed_parts_users u;

update public.profiles p
set username = replace(u.label, '-', '_'), city = c.city, region = c.region
from seed_parts_users u, seed_config c
where p.id = pg_temp.sid(u.label);

-- Each owner applies, as the Parts login's form does. The business's own address, phone and email are
-- how Carza reaches it; the page shows the shop phone and "Based in" the ZIP code's city.
create temporary table seed_parts_shops (label text primary key, id uuid);

select pg_temp.act_as('torque-owner');
insert into seed_parts_shops
select 'torque', public.submit_parts_application(
  p_name => 'Torque House Performance',
  p_legal_name => 'Torque House Performance LLC',
  p_registration_state => c.region,
  p_representative_name => 'Marcus Bell',
  p_representative_title => 'Owner',
  p_address_line1 => '1912 S 1st St',
  p_postal_code => '78704',
  p_timezone => c.tz,
  p_phone => '(512) 555-0171',
  p_email => 'marcus@torquehouse.example',
  p_website => 'https://torquehouse.example',
  p_categories => '{tuning,intake_exhaust,suspension,wheels_tires,brakes}',
  p_registration_number => 'TX-0962208',
  p_description => 'Performance parts for street and track: tunes, intakes, exhausts, suspension, wheels and brakes. Order online, or pick up at our South Austin warehouse.',
  p_shop_phone => '(512) 555-0172'
)
from seed_config c;

select pg_temp.act_as('gearbox-owner');
insert into seed_parts_shops
select 'gearbox', public.submit_parts_application(
  p_name => 'Gearbox Garage Supply',
  p_legal_name => 'Gearbox Garage Supply Inc',
  p_registration_state => c.region,
  p_representative_name => 'Tom Becker',
  p_representative_title => 'President',
  p_address_line1 => '7400 S Congress Ave',
  p_postal_code => '78745',
  p_timezone => c.tz,
  p_phone => '(512) 555-0194',
  p_email => 'tom@gearboxgarage.example',
  p_website => 'https://www.gearboxgarage.example',
  p_categories => '{interior,electronics,care}',
  p_description => 'Interior upgrades, electronics and detailing supplies for every car.'
)
from seed_config c;

-- Torque House's second person, on its team from the start (as Apex Detailing's is).
select pg_temp.act_as(null);
insert into public.dealership_members (dealership_id, user_id, role)
select s.id, pg_temp.sid('torque-staff'), 'staff' from seed_parts_shops s where s.label = 'torque';

-- Carza approves Torque House on the version the reviewer has just loaded, which also clears its
-- website to be shown. Gearbox stays in the queue.
select pg_temp.act_as('admin');
select public.review_shop_application(
  s.id, 'parts', 'approve', public.shop_review_version(s.id, 'parts')
)
from seed_parts_shops s where s.label = 'torque';

-- Its team prices a few catalog parts, each linking to the part's page on its own website.
select pg_temp.act_as('torque-owner');
insert into public.part_offers (dealership_id, part_id, price_cents, url)
select s.id, p.id, x.price_cents, 'https://torquehouse.example/products/' || p.slug
from seed_parts_shops s, (values
  ('cobb-accessport', 72500),
  ('bootmod3-tuning', 59500),
  ('invidia-q300-catback', 64900),
  ('cobb-sf-intake', 37500)
) as x(slug, price_cents)
join public.parts p on p.slug = x.slug
where s.label = 'torque';

select pg_temp.act_as('torque-staff');
insert into public.part_offers (dealership_id, part_id, price_cents, url)
select s.id, p.id, x.price_cents, 'https://torquehouse.example/products/' || p.slug
from seed_parts_shops s, (values
  ('borla-atak-catback', 149900),
  ('whiteline-sway-bars', 42900),
  ('bilstein-5100', 49900),
  ('bfg-ko2', 25499)
) as x(slug, price_cents)
join public.parts p on p.slug = x.slug
where s.label = 'torque';

select pg_temp.act_as(null);

-- -----------------------------------------------------------------------------
-- Coastal Drive leaderboard: sample top speeds (whole MPH), so the board isn't empty. LOCAL ONLY, like
-- everything in this file.
--
-- Only the three ordinary members: no admin and no dealer account. Never more than five rows, so a new
-- member's first run still lands in the top ten here (an end-to-end test relies on that).
-- -----------------------------------------------------------------------------
insert into public.game_scores (user_id, best_score, best_at)
select pg_temp.sid(x.who), x.mph, now() - x.age
from (values
  ('buyer1', 212, interval '6 days'),
  ('buyer2', 187, interval '3 days'),
  ('buyer3', 164, interval '20 hours')
) as x(who, mph, age);

commit;
