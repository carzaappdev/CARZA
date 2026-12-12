-- A member's own banner across the top of their profile (the owner's report of 2026-12-12: "There's no
-- way to upload a banner here"). The picture sits in the member's own folder of the avatars bucket,
-- beside their profile photo. Like every column of profiles, it is public.
--
-- The path has to be exactly what an upload gives: `<member id>/<file id>.<jpg|png|webp>`. That is
-- stricter than avatar_path's rule (inside the folder, no ".."), which lets through a path that climbs
-- out of the folder with encoded dots ("%2e%2e") and so could borrow a picture from another bucket.

alter table public.profiles
  add column cover_path text
  check (cover_path ~ ('^' || id::text || '/[0-9a-f-]{36}\.(jpg|png|webp)$'));

-- Column-level, as for the rest of a profile: a member changes their own banner and nothing else new.
grant update (cover_path) on public.profiles to authenticated;
