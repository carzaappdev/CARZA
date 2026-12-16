-- Parts Carza sells itself (the owner, 2026-12-16: "Add this air freshener as featured in the parts
-- section, sold by Carza. Price: $9.99"). The catalog learns two things about a part: what Carza asks
-- for it, where Carza is the one selling it, and Carza's own picture of it.
--
-- Purely additive, and nothing anyone can see: two nullable columns and one new trigger on
-- part_offers. No part is Carza's yet. The first one, the air freshener, arrives in a migration of its
-- own, in the change that follows this one: it goes into the live database only once the screens
-- that know what to do with it are live. (Screens older than these would show it as one more part
-- with no price, offer a web search for it, and list it under every car's "Parts that fit".) Until
-- then the local seed carries it, so these screens are tested with it.
--
-- Nothing can be ordered: taking an order waits for the cart, and until then the screens say
-- "Coming soon".

alter table public.parts
  -- In cents, as a seller's price is (part_offers.price_cents). Set only on a part Carza sells itself:
  -- that is what "Sold by Carza" means on a screen, and such a part is what Parts features.
  add column carza_price_cents integer check (carza_price_cents between 1 and 10000000),
  -- Carza's own picture of a part it sells: a file the site serves from /catalog, three wide by two
  -- high. (Other sellers' pictures are to come with their prices.)
  add column photo text check (photo ~ '^[a-z0-9-]{1,80}\.(jpg|png|webp)$'),
  add constraint parts_photo_is_carzas check (photo is null or carza_price_cents is not null);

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
