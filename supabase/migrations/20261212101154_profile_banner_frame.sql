-- How a member's banner sits in its frame (Mahdy, 2026-12-12: "when editing the banner image allow
-- users to adjust the photo like in the other photo editors across Carza").
--
-- The same three numbers as a garage car's cover (garage_cover_frame): which point of the photo sits
-- at the centre of the banner (0 = left/top edge, 1 = right/bottom edge) and how far it is zoomed in.
-- The photo file is never changed. The defaults are a centred, un-zoomed banner, so every banner
-- already up looks exactly as it does today. Like every column of profiles, these are public.
alter table public.profiles
  add column cover_x real not null default 0.5 check (cover_x between 0 and 1),
  add column cover_y real not null default 0.5 check (cover_y between 0 and 1),
  add column cover_zoom real not null default 1 check (cover_zoom between 1 and 4);

-- Column-level, as for the rest of a profile: a member frames their own banner and nothing else new.
grant update (cover_x, cover_y, cover_zoom) on public.profiles to authenticated;
