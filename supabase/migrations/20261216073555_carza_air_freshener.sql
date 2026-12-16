-- Carza's air freshener: the first part Carza sells itself (the owner, 2026-12-16: "Add this air
-- freshener as featured in the parts section, sold by Carza. Price: $9.99"; its scent is named
-- "Original", his answer the same day).
--
-- A change of its own, after the one that brought the columns it fills and the screens that show it
-- (20261216063947_carza_sells_parts.sql), so that it reaches the live database only once those
-- screens are deployed. Screens older than those would show it as one more part with no price,
-- offer a web search for it, and list it under every car's "Parts that fit".
--
-- One catalog part and its fitment, nothing else. It hangs inside any car, so it is listed for every
-- car and sits on the Interior shelf, ranked above the rest of the catalog. Nothing can be ordered:
-- there is no cart yet. (The local seed carried this row until now; it goes from there with this.)

insert into public.parts (slug, category, brand, name, blurb, rank, carza_price_cents, photo) values
  (
    'carza-air-freshener', 'interior', 'Carza', 'Air freshener',
    'Carza''s own hanging air freshener, shaped like a car. Scent: Original.',
    100, 999, 'carza-air-freshener.jpg'
  );

insert into public.part_fitments (part_id, make_id, model_id, year_from, year_to)
select p.id, null, null, null, null from public.parts p where p.slug = 'carza-air-freshener';
