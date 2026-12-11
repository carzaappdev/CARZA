-- My Garage: how a car's cover photo is framed inside its 16:9 card.
--
-- The photo file is never changed. These three numbers say which point of the photo sits at the centre
-- of the card (0 = left/top edge, 1 = right/bottom edge) and how far it is zoomed in. The defaults are
-- a centred, un-zoomed cover, so every existing car looks exactly as it does today.
alter table public.garage_cars
  add column cover_x real not null default 0.5 check (cover_x between 0 and 1),
  add column cover_y real not null default 0.5 check (cover_y between 0 and 1),
  add column cover_zoom real not null default 1 check (cover_zoom between 1 and 4);

-- Owners set these on their own cars; the existing insert/update policies on garage_cars already limit
-- writes to rows they own.
grant insert (cover_x, cover_y, cover_zoom) on public.garage_cars to authenticated;
grant update (cover_x, cover_y, cover_zoom) on public.garage_cars to authenticated;
