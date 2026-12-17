-- Cruise Radar (the owner, 2026-12-17: "implement cruise radar for events that will have a cruise for
-- multiple people. Cruise Radar will show the route on the app with live location for each person in
-- the cruise"). The owner's answers the same day: the map is Mapbox; the host sets the route with pins
-- on a map; and only members who tapped Going see the radar, each one choosing to share their location
-- (off by default), only while the host has the cruise live, with Carza keeping just the latest
-- position, deleted when the cruise ends.
--
-- Purely additive: three new columns on events, one new table, and the functions, policies, triggers
-- and a cleanup job around them. Nothing the live app calls changes. The radar reads positions every
-- few seconds through the API, with these policies; the table is not added to Realtime, whose delete
-- events would reach every subscriber whatever the policies say.

-- -----------------------------------------------------------------------------
-- The route, and whether the cruise is live
-- -----------------------------------------------------------------------------
-- { stops: [{ lat, lng }], line: [[lng, lat], ...], distanceM, durationS } and nothing else: the
-- host's pins, start first and finish last (2 to 12), and the driving route between them (2 to 5,000
-- points). Every value is checked, so whatever the database holds, the app can read.
create function private.is_valid_cruise_route(p_route jsonb)
returns boolean
language plpgsql
immutable
set search_path = ''
as $$
declare
  v jsonb;
begin
  -- One check at a time: SQL doesn't promise the order of the parts of a single expression.
  if jsonb_typeof(p_route) is distinct from 'object' then return false; end if;
  if (select count(*) from jsonb_object_keys(p_route)) <> 4
    or not p_route ?& array['stops', 'line', 'distanceM', 'durationS'] then return false; end if;
  if jsonb_typeof(p_route -> 'distanceM') <> 'number'
    or jsonb_typeof(p_route -> 'durationS') <> 'number' then return false; end if;
  if (p_route ->> 'distanceM')::numeric < 0 or (p_route ->> 'durationS')::numeric < 0 then
    return false;
  end if;
  if jsonb_typeof(p_route -> 'stops') <> 'array' or jsonb_typeof(p_route -> 'line') <> 'array' then
    return false;
  end if;
  if jsonb_array_length(p_route -> 'stops') not between 2 and 12
    or jsonb_array_length(p_route -> 'line') not between 2 and 5000 then return false; end if;
  for v in select value from jsonb_array_elements(p_route -> 'stops') loop
    if jsonb_typeof(v) <> 'object' then return false; end if;
    if (select count(*) from jsonb_object_keys(v)) <> 2 or not v ?& array['lat', 'lng'] then
      return false;
    end if;
    if jsonb_typeof(v -> 'lat') <> 'number' or jsonb_typeof(v -> 'lng') <> 'number' then
      return false;
    end if;
    if (v ->> 'lat')::float8 not between -90 and 90 or (v ->> 'lng')::float8 not between -180 and 180 then
      return false;
    end if;
  end loop;
  for v in select value from jsonb_array_elements(p_route -> 'line') loop
    if jsonb_typeof(v) <> 'array' then return false; end if;
    if jsonb_array_length(v) <> 2 then return false; end if;
    if jsonb_typeof(v -> 0) <> 'number' or jsonb_typeof(v -> 1) <> 'number' then return false; end if;
    if (v ->> 0)::float8 not between -180 and 180 or (v ->> 1)::float8 not between -90 and 90 then
      return false;
    end if;
  end loop;
  return octet_length(p_route::text) <= 250000;
end;
$$;

-- The check below runs as whoever writes an event row (a member, Carza's server, the database's own
-- functions), so every role keeps the right to run it: it only reads its input, and the API doesn't
-- serve the private schema.

alter table public.events
  -- Null: the event isn't a cruise. Public, like the event's venue.
  add column cruise_route jsonb constraint events_cruise_route_shape
    check (cruise_route is null or private.is_valid_cruise_route(cruise_route)),
  -- When the host started and ended the cruise. Only start_cruise and end_cruise write them.
  add column cruise_started_at timestamptz,
  add column cruise_ended_at timestamptz;

-- A host hosts a cruise in one step: the route goes in with the new event. Changing it later goes
-- through set_cruise_route.
grant insert (cruise_route) on public.events to authenticated;

-- Live: a cruise the host has started and not ended, that isn't cancelled or over, from 2 hours before
-- its start and for 12 hours at most from when the host started it (moving the event later doesn't keep
-- it live). An event is over at its end, or 6 hours after its start when it has none, as everywhere else
-- for events. `cruiseStatus` in @carza/shared mirrors this.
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
      and now() >= e.starts_at - interval '2 hours'
      and now() < least(
        coalesce(e.ends_at, e.starts_at + interval '6 hours'),
        e.cruise_started_at + interval '12 hours'
      )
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
  updated_at timestamptz not null default now(),
  primary key (event_id, user_id)
);

alter table public.cruise_positions enable row level security;

revoke all on public.cruise_positions from anon, authenticated;
grant select, delete on public.cruise_positions to authenticated;

-- Who sees a member's position: someone going to that cruise, while the member is going too and the
-- cruise is live, and never across a block between the two of them.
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
    and exists (
      select 1 from public.event_rsvps r where r.event_id = p_event_id and r.user_id = p_user_id
    )
    and private.cruise_is_live(p_event_id)
    and not private.is_blocked_pair((select auth.uid()), p_user_id);
$$;

revoke all on function private.can_see_cruise_position(uuid, uuid) from public, anon;
grant execute on function private.can_see_cruise_position(uuid, uuid) to authenticated;

create policy "Members see their own position" on public.cruise_positions
  for select to authenticated
  using (user_id = (select auth.uid()));
-- A position 10 minutes old (a phone that stopped sending: closed, out of signal) is nobody else's.
create policy "Going members see each other on a live cruise" on public.cruise_positions
  for select to authenticated
  using (
    updated_at > now() - interval '10 minutes'
    and private.can_see_cruise_position(event_id, user_id)
  );
-- Stopping sharing deletes the member's position.
create policy "Members stop sharing" on public.cruise_positions
  for delete to authenticated
  using (user_id = (select auth.uid()));

-- One position every few seconds from each member sharing: enough for a 12-hour cruise, not for a
-- flood. A host takes a cruise live 30 times an hour at most.
insert into private.rate_limit_buckets (bucket, max_count, window_seconds) values
  ('cruise_position', 1200, 3600),
  ('cruise_position', 10000, 86400),
  ('cruise_route', 60, 3600),
  ('cruise_live', 30, 3600);

-- The member's phone shares where it is: allowed for someone going, while the cruise is live.
create function public.share_cruise_position(
  p_event_id uuid,
  p_lat double precision,
  p_lng double precision
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_host uuid;
begin
  -- The member's place on Going and the event stay as they are until this is written: leaving Going,
  -- ending, cancelling or clearing the route waits for it, then deletes what it wrote.
  perform 1 from public.event_rsvps r
  where r.event_id = p_event_id and r.user_id = v_uid
  for key share;
  if v_uid is null or not found then
    raise exception 'Only people going share their location on this cruise' using errcode = '42501';
  end if;
  select e.host_id into v_host from public.events e where e.id = p_event_id for share;
  if private.is_blocked_pair(v_uid, v_host) then
    raise exception 'Only people going share their location on this cruise' using errcode = '42501';
  end if;
  if not private.cruise_is_live(p_event_id) then
    raise exception 'The cruise isn''t live' using errcode = '55000';
  end if;
  perform private.enforce_rate_limit('cruise_position');
  insert into public.cruise_positions (event_id, user_id, lat, lng, updated_at)
  values (p_event_id, v_uid, p_lat, p_lng, now())
  on conflict (event_id, user_id) do update
    set lat = excluded.lat, lng = excluded.lng, updated_at = now();
end;
$$;

revoke all on function public.share_cruise_position(uuid, double precision, double precision)
  from public, anon;
grant execute on function public.share_cruise_position(uuid, double precision, double precision)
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
-- allowed while the event lasts, from a clean radar.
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
  perform private.enforce_rate_limit('cruise_live');
  delete from public.cruise_positions where event_id = p_event_id;
  update public.events set cruise_started_at = now(), cruise_ended_at = null where id = p_event_id;
end;
$$;

-- Ends it: everything shared on it is deleted at once. (Never rate-limited: ending must always work.)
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
-- Leaving Going (or being taken off it by the host's block) takes the member's position with it.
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

-- What nobody may see any more: positions on a cruise that isn't live (over without the host ending it,
-- or past its 12 hours) and positions 10 minutes old. The cleanup every 15 minutes deletes them.
select cron.schedule(
  'cruise-positions-cleanup',
  '*/15 * * * *',
  $$delete from public.cruise_positions p
    where not private.cruise_is_live(p.event_id) or p.updated_at < now() - interval '10 minutes'$$
);
