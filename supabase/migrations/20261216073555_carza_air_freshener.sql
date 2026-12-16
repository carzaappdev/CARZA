-- Carza's air freshener: the first part Carza sells itself (the owner, 2026-12-16: "Add this air
-- freshener as featured in the parts section, sold by Carza. Price: $9.99"; its scent is named
-- "Original", his answer the same day).
--
-- GOING LIVE: apply this one AFTER the screens that came with it are deployed, not before. It only
-- adds one catalog part and its fitment, and the new screens work with or without it. The screens
-- that are live before them would show it as one more part with no price, offer a web search for
-- other stores' prices, and list it under every car's "Parts that fit". (The columns it fills were
-- added by the migration before this one, which is applied before the deploy as usual.)
--
-- It hangs inside any car, so it is listed for every car and sits on the Interior shelf, ranked
-- above the rest of the catalog. Nothing can be ordered: there is no cart yet.

insert into public.parts (slug, category, brand, name, blurb, rank, carza_price_cents, photo) values
  (
    'carza-air-freshener', 'interior', 'Carza', 'Air freshener',
    'Carza''s own hanging air freshener, shaped like a car. Scent: Original.',
    100, 999, 'carza-air-freshener.jpg'
  );

insert into public.part_fitments (part_id, make_id, model_id, year_from, year_to)
select p.id, null, null, null, null from public.parts p where p.slug = 'carza-air-freshener';
