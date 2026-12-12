-- The first dealership on Carza has a 1969 Pontiac Firebird and a 1949 Cadillac Series 62 for sale. The
-- catalog had no Pontiac at all and no Series 62, so neither car could be listed, and no member could
-- add a Pontiac to their garage. This adds the make with the models it is known for, and the Cadillac.
-- (A Trans Am is a Firebird: the model is Firebird and Trans Am goes in the trim.)
-- Reference data only: nothing is changed or removed. A make that is already there, or a model already
-- there under the same slug, stops the whole migration, so a catalog that is not what the migrations
-- say it is gets looked at.

insert into public.vehicle_makes (name, slug) values ('Pontiac', 'pontiac');

create temporary table catalog_models_to_add (make_name text, name text, slug text);

insert into catalog_models_to_add (make_name, name, slug) values
  ('Cadillac', 'Series 62', 'series-62'),
  ('Pontiac', '6000', '6000'),
  ('Pontiac', 'Aztek', 'aztek'),
  ('Pontiac', 'Bonneville', 'bonneville'),
  ('Pontiac', 'Catalina', 'catalina'),
  ('Pontiac', 'Chieftain', 'chieftain'),
  ('Pontiac', 'Fiero', 'fiero'),
  ('Pontiac', 'Firebird', 'firebird'),
  ('Pontiac', 'G5', 'g5'),
  ('Pontiac', 'G6', 'g6'),
  ('Pontiac', 'G8', 'g8'),
  ('Pontiac', 'Grand Am', 'grand-am'),
  ('Pontiac', 'Grand Prix', 'grand-prix'),
  ('Pontiac', 'Grand Ville', 'grand-ville'),
  ('Pontiac', 'GTO', 'gto'),
  ('Pontiac', 'LeMans', 'lemans'),
  ('Pontiac', 'Montana', 'montana'),
  ('Pontiac', 'Parisienne', 'parisienne'),
  ('Pontiac', 'Solstice', 'solstice'),
  ('Pontiac', 'Star Chief', 'star-chief'),
  ('Pontiac', 'Sunbird', 'sunbird'),
  ('Pontiac', 'Sunfire', 'sunfire'),
  ('Pontiac', 'Tempest', 'tempest'),
  ('Pontiac', 'Torrent', 'torrent'),
  ('Pontiac', 'Ventura', 'ventura'),
  ('Pontiac', 'Vibe', 'vibe');

-- A make spelled differently from the catalog would drop its models without a word: stop instead.
do $$
declare
  unknown text;
begin
  select string_agg(distinct t.make_name, ', ' order by t.make_name) into unknown
  from catalog_models_to_add t
  where not exists (select 1 from public.vehicle_makes mk where mk.name = t.make_name);
  if unknown is not null then
    raise exception 'catalog_pontiac_series_62: no such make: %', unknown;
  end if;
end $$;

insert into public.vehicle_models (make_id, name, slug)
select mk.id, t.name, t.slug
from catalog_models_to_add t
join public.vehicle_makes mk on mk.name = t.make_name;

drop table catalog_models_to_add;
