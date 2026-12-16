-- Parts Carza sells itself (the owner, 2026-12-16: "Add this air freshener as featured in the parts
-- section, sold by Carza. Price: $9.99"). The catalog learns two things about a part: what Carza asks
-- for it, where Carza is the one selling it, and Carza's own picture of it. The first is Carza's air
-- freshener.
--
-- Purely additive: two nullable columns, one new catalog part with its fitment, and one new trigger on
-- part_offers. The app that is live names the columns it reads, so until the new screens are deployed
-- the air freshener is one more part on the shelf, with no price. Nothing can be ordered: taking an
-- order waits for the cart, and until then the screens say "Coming soon".
--
-- Not here, on purpose: the scent's name (it comes from the owner), and anything to order with.

alter table public.parts
  -- In cents, as a seller's price is (part_offers.price_cents). Set only on a part Carza sells itself:
  -- that is what "Sold by Carza" means on a screen, and such a part is what Parts features.
  add column carza_price_cents integer check (carza_price_cents between 1 and 10000000),
  -- Carza's own picture of the part: a file the site serves from /catalog, three wide by two high.
  -- (Other sellers' pictures are to come with their prices.)
  add column photo text check (photo ~ '^[a-z0-9-]{1,80}\.(jpg|png|webp)$');

-- A part Carza sells itself is Carza's alone to price: a parts business can't put its own price and
-- link on it. Only inserts need the check, because an offer's part never changes afterwards
-- (private.part_offers_before_write). Definer rights, so the check sees the part whoever is writing.
-- A later migration that makes a part already in the catalog Carza's own has to take the shops'
-- prices off it itself.
create function private.part_offers_not_on_carza_parts()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (
    select 1 from public.parts p where p.id = new.part_id and p.carza_price_cents is not null
  ) then
    raise exception 'Carza sells this part itself.' using errcode = '22023';
  end if;
  return new;
end;
$$;

revoke all on function private.part_offers_not_on_carza_parts() from public, anon, authenticated;

create trigger part_offers_not_on_carza_parts
  before insert on public.part_offers
  for each row execute function private.part_offers_not_on_carza_parts();

-- Carza's air freshener: it hangs inside any car, so it is listed for every car and sits on the
-- Interior shelf, ranked above the rest of the catalog.
insert into public.parts (slug, category, brand, name, blurb, rank, carza_price_cents, photo) values
  (
    'carza-air-freshener', 'interior', 'Carza', 'Air freshener',
    'Carza''s own hanging air freshener, cut in the shape of a car.',
    100, 999, 'carza-air-freshener.jpg'
  );

insert into public.part_fitments (part_id, make_id, model_id, year_from, year_to)
select p.id, null, null, null, null from public.parts p where p.slug = 'carza-air-freshener';
