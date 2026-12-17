-- Cruise Radar (the owner, 2026-12-17: "implement cruise radar for events that will have a cruise for
-- multiple people. Cruise Radar will show the route on the app with live location for each person in
-- the cruise"). The owner's answers the same day: the map is Mapbox; the host sets the route with pins
-- on a map; and only members who tapped Going see the radar, each one choosing to share their location
-- (off by default), only while the host has the cruise live, with Carza keeping just the latest
-- position, deleted when the cruise ends.
--
-- Purely additive: three new columns on events (only these functions write them), one new table, and
-- the functions, policies, triggers and a cleanup job around them. Nothing the live app calls changes.
-- The radar reads positions every few seconds through the API, with these policies; the table is not
-- added to Realtime, whose delete events would reach every subscriber whatever the policies say.

-- -----------------------------------------------------------------------------
-- The route, and whether the cruise is live
-- -----------------------------------------------------------------------------
alter table public.events
  -- { stops: [{ lat, lng }], line: [[lng, lat], ...], distanceM, durationS }: the host's pins, start
  -- first and finish last, and the driving route between them. Null: the event isn't a cruise. Public,
  -- like the event's venue. Its shape is checked here, and the app reads it through its own schema.
  add column cruise_route jsonb constraint events_cruise_route_shape check (
    cruise_route is null or (
      case when jsonb_typeof(cruise_route) = 'object'
        and jsonb_typeof(cruise_route -> 'stops') = 'array'
        and jsonb_typeof(cruise_route -> 'line') = 'array'
      then jsonb_array_length(cruise_route -> 'stops') between 2 and 12
        and jsonb_array_length(cruise_route -> 'line') between 2 and 5000
        and octet_length(cruise_route::text) <= 250000
      else false end
    )
  ),
  -- When the host started and ended the cruise. Only start_cruise and end_cruise write them.
  add column cruise_started_at timestamptz,
  add column cruise_ended_at timestamptz;

-- A host hosts a cruise in one step: the route goes in with the new event (its shape checked above).
-- Changing it later goes through set_cruise_route.
grant insert (cruise_route) on public.events to authenticated;

-- Live: a cruise the host has started and not ended, that isn't cancelled or over. An event is over at
-- its end, or 6 hours after its start when it has none, as everywhere else for events.
create function private.cruise_is_live(p_event_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.events e
    where e.id = p_event_id
      and e.cruise_route is not null
      and e.cancelled_at is null
      and e.cruise_started_at is not null
      and e.cruise_ended_at is null
      and now() < coalesce(e.ends_at, e.starts_at + interval '6 hours')
  );
$$;

revoke all on function private.cruise_is_live(uuid) from public, anon, authenticated;

-- -----------------------------------------------------------------------------
-- Live positions: the latest one of each member sharing, and nothing older
-- -----------------------------------------------------------------------------
create table public.cruise_positions (
  event_id uuid not null references public.events (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  lat double precision not null check (lat between -90 and 90),
  lng double precision not null check (lng between -180 and 180),
  -- Degrees from north, metres a second and metres, as the phone reports them; any may be unknown.
  heading real check (heading >= 0 and heading < 360),
  speed real check (speed >= 0 and speed <= 150),
  accuracy real check (accuracy >= 0 and accuracy <= 10000),
  updated_at timestamptz not null default now(),
  primary key (event_id, user_id)
);

alter table public.cruise_positions enable row level security;

revoke all on public.cruise_positions from anon, authenticated;
grant select, delete on public.cruise_positions to authenticated;

-- Who sees a member's position: someone going to that cruise, while it is live, and never across a
-- block between the two of them. (A block with the host already takes the member off Going.)
create function private.can_see_cruise_position(p_event_id uuid, p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select (select auth.uid()) is not null
    and exists (
      select 1 from public.event_rsvps r
      where r.event_id = p_event_id and r.user_id = (select auth.uid())
    )
    and private.cruise_is_live(p_event_id)
    and not private.is_blocked_pair((select auth.uid()), p_user_id);
$$;

revoke all on function private.can_see_cruise_position(uuid, uuid) from public, anon;
grant execute on function private.can_see_cruise_position(uuid, uuid) to authenticated;

create policy "Members see their own position" on public.cruise_positions
  for select to authenticated
  using (user_id = (select auth.uid()));
create policy "Going members see each other on a live cruise" on public.cruise_positions
  for select to authenticated
  using (private.can_see_cruise_position(event_id, user_id));
-- Stopping sharing deletes the member's position.
create policy "Members stop sharing" on public.cruise_positions
  for delete to authenticated
  using (user_id = (select auth.uid()));

-- One position every few seconds from each member sharing: generous for a long cruise, not for a flood.
insert into private.rate_limit_buckets (bucket, max_count, window_seconds) values
  ('cruise_position', 1200, 3600),
  ('cruise_position', 6000, 86400),
  ('cruise_route', 60, 3600);

-- The member's phone shares where it is: allowed for someone going, while the cruise is live.
create function public.share_cruise_position(
  p_event_id uuid,
  p_lat double precision,
  p_lng double precision,
  p_heading real default null,
  p_speed real default null,
  p_accuracy real default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null
    or not exists (
      select 1 from public.event_rsvps r where r.event_id = p_event_id and r.user_id = v_uid
    ) then
    raise exception 'Only people going share their location on this cruise' using errcode = '42501';
  end if;
  if not private.cruise_is_live(p_event_id) then
    raise exception 'The cruise isn''t live' using errcode = '55000';
  end if;
  perform private.enforce_rate_limit('cruise_position');
  insert into public.cruise_positions (event_id, user_id, lat, lng, heading, speed, accuracy, updated_at)
  values (p_event_id, v_uid, p_lat, p_lng, p_heading, p_speed, p_accuracy, now())
  on conflict (event_id, user_id) do update
    set lat = excluded.lat, lng = excluded.lng, heading = excluded.heading, speed = excluded.speed,
        accuracy = excluded.accuracy, updated_at = now();
end;
$$;

revoke all on function public.share_cruise_position(uuid, double precision, double precision, real, real, real)
  from public, anon;
grant execute on function public.share_cruise_position(uuid, double precision, double precision, real, real, real)
  to authenticated;

-- -----------------------------------------------------------------------------
-- The host's controls
-- -----------------------------------------------------------------------------
-- Sets the route (or, with null, makes the event an ordinary one again: the radar and everything
-- shared on it go with it). Not on a cancelled or finished event.
create function public.set_cruise_route(p_event_id uuid, p_route jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_event record;
begin
  select e.host_id, e.cancelled_at, e.starts_at, e.ends_at into v_event
  from public.events e where e.id = p_event_id for update;
  if not found or v_event.host_id is distinct from auth.uid() then
    raise exception 'Only the host sets the cruise route' using errcode = '42501';
  end if;
  if v_event.cancelled_at is not null then
    raise exception 'Cancelled events can''t be changed' using errcode = '42501';
  end if;
  if now() >= coalesce(v_event.ends_at, v_event.starts_at + interval '6 hours') then
    raise exception 'This event is over' using errcode = '55000';
  end if;
  perform private.enforce_rate_limit('cruise_route');
  update public.events
  set cruise_route = p_route,
      cruise_started_at = case when p_route is null then null else cruise_started_at end,
      cruise_ended_at = case when p_route is null then null else cruise_ended_at end
  where id = p_event_id;
  if p_route is null then
    delete from public.cruise_positions where event_id = p_event_id;
  end if;
end;
$$;

-- Goes live: from 2 hours before the start until the event is over. Starting again after an end is
-- allowed while the event lasts.
create function public.start_cruise(p_event_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_event record;
begin
  select e.host_id, e.cruise_route, e.cancelled_at, e.starts_at, e.ends_at into v_event
  from public.events e where e.id = p_event_id for update;
  if not found or v_event.host_id is distinct from auth.uid() then
    raise exception 'Only the host starts the cruise' using errcode = '42501';
  end if;
  if v_event.cruise_route is null then
    raise exception 'This event has no cruise route' using errcode = '22023';
  end if;
  if v_event.cancelled_at is not null then
    raise exception 'Cancelled events can''t be changed' using errcode = '42501';
  end if;
  if now() < v_event.starts_at - interval '2 hours' then
    raise exception 'A cruise can go live from 2 hours before it starts' using errcode = '55000';
  end if;
  if now() >= coalesce(v_event.ends_at, v_event.starts_at + interval '6 hours') then
    raise exception 'This event is over' using errcode = '55000';
  end if;
  update public.events set cruise_started_at = now(), cruise_ended_at = null where id = p_event_id;
end;
$$;

-- Ends it: everything shared on it is deleted at once.
create function public.end_cruise(p_event_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.events set cruise_ended_at = now()
  where id = p_event_id and host_id = auth.uid()
    and cruise_started_at is not null and cruise_ended_at is null;
  if not found then
    raise exception 'Only the host ends a live cruise' using errcode = '42501';
  end if;
  delete from public.cruise_positions where event_id = p_event_id;
end;
$$;

revoke all on function public.set_cruise_route(uuid, jsonb), public.start_cruise(uuid), public.end_cruise(uuid)
  from public, anon;
grant execute on function public.set_cruise_route(uuid, jsonb), public.start_cruise(uuid), public.end_cruise(uuid)
  to authenticated;

-- -----------------------------------------------------------------------------
-- Positions never outlive the cruise, or the member's place on it
-- -----------------------------------------------------------------------------
-- Leaving Going (or being taken off it by a block) takes the member's position with it.
create function private.event_rsvps_forget_position()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.cruise_positions where event_id = old.event_id and user_id = old.user_id;
  return null;
end;
$$;

revoke all on function private.event_rsvps_forget_position() from public, anon, authenticated;

create trigger event_rsvps_forget_position after delete on public.event_rsvps
  for each row execute function private.event_rsvps_forget_position();

-- Cancelling the event ends the cruise with it.
create function private.events_cancel_forgets_positions()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.cruise_positions where event_id = new.id;
  return null;
end;
$$;

revoke all on function private.events_cancel_forgets_positions() from public, anon, authenticated;

create trigger events_cancel_forgets_positions after update of cancelled_at on public.events
  for each row when (old.cancelled_at is null and new.cancelled_at is not null)
  execute function private.events_cancel_forgets_positions();

-- A cruise that is over without the host ending it, or a phone that stopped sending
-- half an hour ago: the cleanup every 15 minutes deletes those positions. (Nobody sees them meanwhile.)
select cron.schedule(
  'cruise-positions-cleanup',
  '*/15 * * * *',
  $$delete from public.cruise_positions p
    where not private.cruise_is_live(p.event_id) or p.updated_at < now() - interval '30 minutes'$$
);
