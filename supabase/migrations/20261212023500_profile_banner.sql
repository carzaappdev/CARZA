-- A member's own banner across the top of their profile (the owner's report of 2026-12-12: "There's no
-- way to upload a banner here"). The picture sits in the member's own folder of the avatars bucket,
-- beside their profile photo, under the same rule as avatar_path: the path can only point inside that
-- folder. Like every column of profiles, it is public.

alter table public.profiles
  add column cover_path text
  check (
    char_length(cover_path) <= 300
    and cover_path like id::text || '/%'
    and position('..' in cover_path) = 0
  );

-- Column-level, as for the rest of a profile: a member changes their own banner and nothing else new.
grant update (cover_path) on public.profiles to authenticated;
