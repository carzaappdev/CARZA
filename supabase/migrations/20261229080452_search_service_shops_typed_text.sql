-- Marketplace → Services: find a shop by what someone types ("oil change", "window tint austin", its name).
--
-- search_service_shops gets one more filter, p_q. Every typed word has to start a word of what the shop
-- says about itself (its name, its description and its place) or of what people call the services it is
-- listed under. Or what was typed starts the shop's name, wherever its spaces are: "tint pros" finds
-- "TintPros". Only shops anyone can already see are ever found.
--
-- p_q is the last parameter and has a default, so the calls the app already makes work unchanged. A
-- function can't be given a parameter in place, so the old one is dropped and this one created in the
-- same transaction: the same body, SECURITY INVOKER as before (service_shops RLS still applies), the
-- same grants. Nothing else in the database calls it.

-- Text as the search compares it: lower-case letters and digits with one space between words, so "Joe's
-- Tint & Wraps" is "joes tint wraps". Accents are read as plain letters (the Western European ones, as in
-- search_listings), an apostrophe is left out, "A/C" is the word "ac", and anything else counts as a space.
create function private.search_text(p_text text)
returns text
language sql
immutable
set search_path = ''
as $$
  select btrim(regexp_replace(
    translate(
      regexp_replace(lower(p_text), '\ma[/. ]c\M', 'ac', 'g'),
      'àáâãäåçèéêëìíîïñòóôõöùúûüýÿ''’', 'aaaaaaceeeeiiiinooooouuuuyy'
    ),
    '[^a-z0-9]+', ' ', 'g'
  ));
$$;

revoke all on function private.search_text(text) from public;
grant execute on function private.search_text(text) to anon, authenticated;

drop function public.search_service_shops(
  public.service_category, double precision, double precision, integer, integer, integer
);

create function public.search_service_shops(
  p_category public.service_category default null,
  p_lat double precision default null,
  p_lng double precision default null,
  p_radius_miles integer default 50,
  p_limit integer default 24,
  p_offset integer default 0,
  p_q text default null
)
returns table (
  dealership_id uuid,
  slug text,
  name text,
  description text,
  categories public.service_category[],
  phone text,
  website text,
  address_line1 text,
  address_line2 text,
  city text,
  region text,
  postal_code text,
  opening_hours jsonb,
  timezone text,
  logo_path text,
  cover_path text,
  distance_m double precision,
  total_count bigint
)
language sql
stable
security invoker
set search_path = ''
as $$
  with params as (
    select
      case when p_lat is not null and p_lng is not null
        then extensions.st_setsrid(extensions.st_makepoint(p_lng, p_lat), 4326)::extensions.geography
      end as origin,
      least(greatest(coalesce(p_radius_miles, 50), 1), 500) * 1609.344 as radius_m,
      least(greatest(coalesce(p_limit, 24), 1), 48) as lim,
      least(greatest(coalesce(p_offset, 0), 0), 1000) as off,
      -- The first 100 characters typed. Null when that is blank, which is no search. Empty when none of it
      -- can be read ("!!!"), which finds nothing.
      private.search_text(left(nullif(btrim(p_q), ''), 100)) as typed
  ),
  -- What people call each kind of service, so that "oil change" finds the shops under Auto Repair whether
  -- or not they wrote it themselves. A word is found from its start ("tint" in "tinting"), so a form that
  -- only starts another one here is left out.
  kinds (category, words) as (
    values
      ('mechanics'::public.service_category,
        'repairs repairing mechanics mechanical maintenance servicing garages oil lube changes changing '
        'brakes pads rotors engines transmissions clutches diagnostics lights headlights checks checkups '
        'state inspections emissions smog tests testing tune ups tuneups belts spark plugs filters fluids '
        'flushes leaks leaking suspension shocks struts power steering axles bearings exhausts mufflers '
        'battery batteries alternators starters electrical radiators coolant heaters heating air '
        'conditioning conditioners ac recharges recharging pumps replacements replacing installation '
        'installers installing'),
      ('auto-body'::public.service_category,
        'body bodywork bodyshops painting painters paintwork collisions accidents dents dings paintless '
        'removal pdr scratches bumpers fenders doors panels frames hail damage rust repairs repairing '
        'restoration restores restoring replacements replacing'),
      ('detailing'::public.service_category,
        'detailing details detailers hand washing washes carwashes waxing waxes polishing polishes buffing '
        'cleaning cleaners interior exterior ceramic coatings paint correction protection shampoo steam '
        'vacuuming leather stains odors smells scratches swirls removal headlights restoration restores'),
      ('tires-wheels'::public.service_category,
        'tires tyres wheels rims alignments aligning balancing balance rotations rotating mounting flats '
        'punctures plugs patches patching changes changing repairs repairing replacements replacing '
        'installation installers installing'),
      ('tint-wraps'::public.service_category,
        'tints tinting tinted windows wraps wrapping wrapped vinyl films ppf paint protection clear bra '
        'ceramic chrome delete decals graphics color changes removal installation installers installing'),
      ('towing'::public.service_category,
        'towing tows towed towtrucks wreckers roadside help assistance jump starts jumpstarts dead battery '
        'batteries lockouts locked out keys flats tires changes changing gas fuel delivery winching '
        'winches stuck recovery flatbeds hauling hauls haulers shipping transportation transporting '
        'transports breakdowns broken down emergency')
  ),
  -- A shop's state by its name as well: "tint texas" finds the ones in TX.
  states (region, name) as (
    values
      ('AL', 'Alabama'), ('AK', 'Alaska'), ('AZ', 'Arizona'), ('AR', 'Arkansas'), ('CA', 'California'),
      ('CO', 'Colorado'), ('CT', 'Connecticut'), ('DE', 'Delaware'), ('DC', 'District of Columbia'),
      ('FL', 'Florida'), ('GA', 'Georgia'), ('HI', 'Hawaii'), ('ID', 'Idaho'), ('IL', 'Illinois'),
      ('IN', 'Indiana'), ('IA', 'Iowa'), ('KS', 'Kansas'), ('KY', 'Kentucky'), ('LA', 'Louisiana'),
      ('ME', 'Maine'), ('MD', 'Maryland'), ('MA', 'Massachusetts'), ('MI', 'Michigan'), ('MN', 'Minnesota'),
      ('MS', 'Mississippi'), ('MO', 'Missouri'), ('MT', 'Montana'), ('NE', 'Nebraska'), ('NV', 'Nevada'),
      ('NH', 'New Hampshire'), ('NJ', 'New Jersey'), ('NM', 'New Mexico'), ('NY', 'New York'),
      ('NC', 'North Carolina'), ('ND', 'North Dakota'), ('OH', 'Ohio'), ('OK', 'Oklahoma'), ('OR', 'Oregon'),
      ('PA', 'Pennsylvania'), ('RI', 'Rhode Island'), ('SC', 'South Carolina'), ('SD', 'South Dakota'),
      ('TN', 'Tennessee'), ('TX', 'Texas'), ('UT', 'Utah'), ('VT', 'Vermont'), ('VA', 'Virginia'),
      ('WA', 'Washington'), ('WV', 'West Virginia'), ('WI', 'Wisconsin'), ('WY', 'Wyoming'),
      ('AS', 'American Samoa'), ('GU', 'Guam'), ('MP', 'Northern Mariana Islands'), ('PR', 'Puerto Rico'),
      ('VI', 'U.S. Virgin Islands')
  ),
  matches as (
    select
      s.dealership_id, s.slug, s.name, s.description, s.categories, s.phone, s.website,
      s.address_line1, s.address_line2, s.city, s.region, s.postal_code, s.opening_hours, s.timezone,
      s.logo_path, s.cover_path,
      case when p.origin is not null then extensions.st_distance(s.location, p.origin) end as distance_m
    from public.service_shops s
    cross join params p
    -- "offset 0" keeps this a step of its own: a shop's text is read once, not again for every word, and
    -- only for the shops within reach of a typed search.
    left join lateral (
      select
        ' ' || private.search_text(s.name) as name,
        ' ' || private.search_text(concat_ws(
          ' ', s.name, s.description, s.city, s.region, s.postal_code,
          (select st.name from states st where st.region = s.region),
          (select string_agg(k.words, ' ') from kinds k where k.category = any (s.categories)),
          -- Said with every service ("car", "shop", "near me"): these narrow nothing.
          'a affordable an and any at autos automotive best by can cars centers cheapest closest company '
          'costs do does fast fixed fixes fixing for get good hours how i in is it jobs local me much my '
          'nearby nearest need new now of on open or places prices quick services shops suvs that the to '
          'today top trucks up used vans vehicles want where who with work 24 7 24hours 24hrs'
        )) || ' ' as words
      where p.typed <> ''
      offset 0
    ) said on true
    where s.status = 'verified'
      and not s.paused
      and (p_category is null or s.categories @> array[p_category])
      and (p.origin is null or extensions.st_dwithin(s.location, p.origin, p.radius_m))
      and (
        p.typed is null
        or (p.typed <> '' and (
          -- It starts the shop's name, or starts it at one of its words, with or without the spaces.
          said.name ~ (' ' || regexp_replace(replace(p.typed, ' ', ''), '(.)', '\1 ?', 'g'))
          -- Or none of its first ten words is missing from the shop's words. One or two letters have to be
          -- the whole word: "ac" is not the start of "accidents".
          or not exists (
            select 1
            from unnest((string_to_array(p.typed, ' '))[1:10]) as typed (word)
            where strpos(
              said.words, ' ' || typed.word || case when length(typed.word) < 3 then ' ' else '' end
            ) = 0
          )
        ))
      )
  )
  select m.*, count(*) over () as total_count
  from matches m
  order by m.distance_m asc nulls last, m.name, m.dealership_id
  limit (select lim from params)
  offset (select off from params);
$$;

revoke all on function public.search_service_shops(
  public.service_category, double precision, double precision, integer, integer, integer, text
) from public;
grant execute on function public.search_service_shops(
  public.service_category, double precision, double precision, integer, integer, integer, text
) to anon, authenticated;
