-- A stored file path has to be exactly what an upload gives: `<folder id>/<file id>.<type>`, where the
-- folder is the member's, the listing's or the dealership's. public.reserve_upload hands out nothing
-- else, and the app's own checks (the Zod schemas) refuse anything else. Post photos, events, garage
-- cars, reels, collections and the profile banner say so in the database too.
--
-- Five older columns only said "inside the folder, and no '..'". That lets through a path that climbs
-- out of the folder with encoded dots ("%2e%2e"): the address built from it is read as ".." by
-- browsers, the image optimizer and Storage. Sent straight to the API, such a path could put a picture
-- from someone else's folder or another public bucket on a profile, a dealership or a listing. For a
-- verification document it is worse: the link is made by the server as whoever opens the document,
-- Carza's reviewer included, so a path that climbs out of Storage altogether made the server send
-- that request, with the reviewer's sign-in, to another address on the same host.
--
-- Found in the security review of the profile banner (2026-12-12). Nothing stored breaks the new rule:
-- the live database has two profile photos, both uploads, and no dealership pictures, listing photos
-- or documents yet. (Staging has one placeholder document row with a hand-made name. It needs an
-- upload's name before this runs there.)

-- Four of the rules being replaced have names Postgres made up. Make sure each one is the old folder
-- rule for its column ("<column> LIKE <id>/%") before it is dropped.
do $$
declare
  r record;
begin
  for r in
    select * from (values
      ('public.dealer_documents', 'dealer_documents_check', 'storage_path'),
      ('public.listing_photos', 'listing_photos_path_in_listing_folder', 'storage_path'),
      ('public.dealerships', 'dealerships_check', 'logo_path'),
      ('public.dealerships', 'dealerships_check1', 'cover_path'),
      ('public.profiles', 'profiles_check', 'avatar_path')
    ) as old_rule (on_table, name, about)
  loop
    if not exists (
      select 1 from pg_constraint c
      where c.conrelid = r.on_table::regclass
        and c.conname = r.name
        and c.contype = 'c'
        and position('(' || r.about || ' ~~ ' in pg_get_constraintdef(c.oid)) > 0
    ) then
      raise exception '% on % is not the folder rule for %', r.name, r.on_table, r.about;
    end if;
  end loop;
end $$;

-- Each of these locks its table for a moment. The busiest table, profiles, goes last, so it is held
-- for the shortest time.

-- A verification document can also be a PDF.
alter table public.dealer_documents
  drop constraint dealer_documents_check,
  add constraint dealer_documents_storage_path_check
    check (storage_path ~ ('^' || dealership_id::text || '/[0-9a-f-]{36}\.(jpg|png|webp|pdf)$'));

alter table public.listing_photos
  drop constraint listing_photos_path_in_listing_folder,
  add constraint listing_photos_path_in_listing_folder
    check (storage_path ~ ('^' || listing_id::text || '/[0-9a-f-]{36}\.(jpg|png|webp)$'));

alter table public.dealerships
  drop constraint dealerships_check,
  drop constraint dealerships_check1,
  add constraint dealerships_logo_path_check
    check (logo_path ~ ('^' || id::text || '/[0-9a-f-]{36}\.(jpg|png|webp)$')),
  add constraint dealerships_cover_path_check
    check (cover_path ~ ('^' || id::text || '/[0-9a-f-]{36}\.(jpg|png|webp)$'));

alter table public.profiles
  drop constraint profiles_check,
  add constraint profiles_avatar_path_check
    check (avatar_path ~ ('^' || id::text || '/[0-9a-f-]{36}\.(jpg|png|webp)$'));
