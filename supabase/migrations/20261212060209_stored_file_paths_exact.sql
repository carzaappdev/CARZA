-- A stored file path has to be exactly what an upload gives: `<owner id>/<file id>.<type>`.
-- public.reserve_upload hands out nothing else, and the app's own checks (the Zod schemas) refuse
-- anything else. Events, garage cars, reels and the profile banner say so in the database too.
--
-- Five older columns only said "inside the owner's folder, and no '..'". That lets through a path that
-- climbs out of the folder with encoded dots ("%2e%2e"): the address built from it is read as ".." by
-- browsers, the image optimizer and Storage. Sent straight to the API, such a path could put a picture
-- from someone else's folder or another public bucket on a profile, a dealership or a listing, or
-- point Carza's reviewer at a file that is not the applicant's document.
--
-- Found in the security review of the profile banner (2026-12-12). Nothing stored breaks the new rule:
-- the live database has two profile photos, both uploads, and no dealership pictures, listing photos
-- or documents yet.

-- Four of the rules being replaced have names Postgres made up. Make sure each one is the rule it is
-- taken for before it is dropped.
do $$
declare
  r record;
begin
  for r in
    select * from (values
      ('public.profiles', 'profiles_check', 'avatar_path'),
      ('public.dealerships', 'dealerships_check', 'logo_path'),
      ('public.dealerships', 'dealerships_check1', 'cover_path'),
      ('public.listing_photos', 'listing_photos_path_in_listing_folder', 'storage_path'),
      ('public.dealer_documents', 'dealer_documents_check', 'storage_path')
    ) as old_rule (on_table, name, about)
  loop
    if not exists (
      select 1 from pg_constraint c
      where c.conrelid = r.on_table::regclass
        and c.conname = r.name
        and pg_get_constraintdef(c.oid) like '%' || r.about || '%'
    ) then
      raise exception '% on % is not the rule for %', r.name, r.on_table, r.about;
    end if;
  end loop;
end $$;

alter table public.profiles
  drop constraint profiles_check,
  add constraint profiles_avatar_path_check
    check (avatar_path ~ ('^' || id::text || '/[0-9a-f-]{36}\.(jpg|png|webp)$'));

alter table public.dealerships
  drop constraint dealerships_check,
  drop constraint dealerships_check1,
  add constraint dealerships_logo_path_check
    check (logo_path ~ ('^' || id::text || '/[0-9a-f-]{36}\.(jpg|png|webp)$')),
  add constraint dealerships_cover_path_check
    check (cover_path ~ ('^' || id::text || '/[0-9a-f-]{36}\.(jpg|png|webp)$'));

alter table public.listing_photos
  drop constraint listing_photos_path_in_listing_folder,
  add constraint listing_photos_path_in_listing_folder
    check (storage_path ~ ('^' || listing_id::text || '/[0-9a-f-]{36}\.(jpg|png|webp)$'));

-- A verification document can also be a PDF.
alter table public.dealer_documents
  drop constraint dealer_documents_check,
  add constraint dealer_documents_storage_path_check
    check (storage_path ~ ('^' || dealership_id::text || '/[0-9a-f-]{36}\.(jpg|png|webp|pdf)$'));
