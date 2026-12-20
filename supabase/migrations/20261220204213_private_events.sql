-- Private, invite-only events (the owner, 2026-12-20: "Users need the option to host private events that are
-- invite only"; their answers the same day: invites both ways, the host's own and a private link; the host
-- names up to 3 admins who invite too; anyone else who opens the event sees a locked page).
--
-- A private event, its RSVPs, the cars brought to it and its discussion are seen only by its host, its
-- guests (event_invites) and Carza's admins. Guests are invited by the host or one of the event's admins
-- (picked by the host among its guests), or join through the private link the host or an admin turns on.
-- Anyone else learns only that the event is private and who hosts it (public.private_event_host).

-- ---------------------------------------------------------------------------
-- The event's privacy, and its guest list.
-- ---------------------------------------------------------------------------
alter table public.events add column is_private boolean not null default false;
grant insert (is_private) on public.events to authenticated;
grant update (is_private) on public.events to authenticated;

-- The event a reply's thread belongs to (replies have no event_id of their own), set when the reply is
-- written. Posts never move, so the read policy checks this one column instead of walking up the thread.
-- No foreign key: a second link from posts to events would make the app's `event:events (...)` embeds
-- ambiguous. Replies go with their thread's first post (reply_to_id cascades), which goes with its event.
alter table public.posts add column thread_event_id uuid;
-- The replies already in events' threads (event posts are always top level).
with recursive thread (id, event_id) as (
  select p.id, p.event_id from public.posts p where p.event_id is not null
  union all
  select r.id, thread.event_id from public.posts r join thread on r.reply_to_id = thread.id
)
update public.posts p set thread_event_id = thread.event_id
from thread where p.id = thread.id and p.reply_to_id is not null;

create table public.event_invites (
  event_id uuid not null references public.events (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  -- Who invited them; null for someone who came by the private link.
  invited_by uuid references public.profiles (id) on delete set null,
  -- One of the event's admins (3 at most): they invite and remove guests and share the link.
  is_admin boolean not null default false,
  created_at timestamptz not null default now(),
  primary key (event_id, user_id)
);

create index event_invites_user_idx on public.event_invites (user_id);

alter table public.event_invites enable row level security;
revoke all on public.event_invites from anon, authenticated;
grant select, delete on public.event_invites to authenticated;
grant insert (event_id, user_id) on public.event_invites to authenticated;
grant update (is_admin) on public.event_invites to authenticated;

-- The private link: anyone signed in who opens it joins the guest list. Turning it off and on again makes a
-- new one, so an old link stops working.
create table public.event_invite_links (
  event_id uuid primary key references public.events (id) on delete cascade,
  token text not null unique check (token ~ '^[A-Za-z0-9_-]{24}$'),
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now()
);

alter table public.event_invite_links enable row level security;
revoke all on public.event_invite_links from anon, authenticated;
grant select on public.event_invite_links to authenticated;

-- Guests the host or an admin took off the list: the private link doesn't bring them back, an invite does.
create table private.event_removed_guests (
  event_id uuid not null references public.events (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  primary key (event_id, user_id)
);
create index event_removed_guests_user_idx on private.event_removed_guests (user_id);
alter table private.event_removed_guests enable row level security;

-- ---------------------------------------------------------------------------
-- Who sees what. Security definer, so the policies on events, invites, RSVPs and posts can call them
-- without calling each other.
-- ---------------------------------------------------------------------------

-- Whether the viewer (the caller unless named) may see the event: a public one anyone, a private one its
-- host, its guests and Carza's admins.
create function private.can_see_event(p_event_id uuid, p_viewer uuid default auth.uid())
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.events e
    where e.id = p_event_id
      and (
        not e.is_private
        or e.host_id = p_viewer
        or exists (select 1 from public.event_invites i where i.event_id = e.id and i.user_id = p_viewer)
        or (p_viewer = (select auth.uid()) and private.is_admin())
      )
  );
$$;

create function private.is_event_guest(p_event_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.event_invites i where i.event_id = p_event_id and i.user_id = (select auth.uid())
  );
$$;

create function private.is_event_host(p_event_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.events e where e.id = p_event_id and e.host_id = (select auth.uid()));
$$;

-- The host or one of the event's admins, while the event is private: who runs its guest list.
create function private.can_manage_guests(p_event_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.events e
    where e.id = p_event_id
      and e.is_private
      and (
        e.host_id = (select auth.uid())
        or exists (
          select 1 from public.event_invites i
          where i.event_id = e.id and i.user_id = (select auth.uid()) and i.is_admin
        )
      )
  );
$$;

revoke all on function private.can_see_event(uuid, uuid), private.is_event_guest(uuid), private.is_event_host(uuid),
  private.can_manage_guests(uuid) from public;
grant execute on function private.can_see_event(uuid, uuid), private.is_event_guest(uuid), private.is_event_host(uuid),
  private.can_manage_guests(uuid) to anon, authenticated;

-- ---------------------------------------------------------------------------
-- Policies.
-- ---------------------------------------------------------------------------
drop policy "Events are public, minus blocked hosts" on public.events;
create policy "Public events minus blocked hosts; private ones for their host and guests" on public.events
  for select to anon, authenticated using (
    case
      when is_private then host_id = (select auth.uid()) or private.is_event_guest(id)
      else host_id <> all (coalesce((select private.blocked_ids()), '{}'))
    end
  );

drop policy "RSVPs are public" on public.event_rsvps;
create policy "RSVPs are seen by whoever sees the event" on public.event_rsvps
  for select to anon, authenticated using (private.can_see_event(event_id));

drop policy "Event cars are public, minus blocked people" on public.event_rsvp_cars;
create policy "Event cars are seen by whoever sees the event, minus blocked people" on public.event_rsvp_cars
  for select to anon, authenticated using (
    user_id <> all (coalesce((select private.blocked_ids()), '{}')) and private.can_see_event(event_id)
  );

drop policy "Posts are public, minus blocked people" on public.posts;
create policy "Posts are public, minus blocked people and private events' discussions" on public.posts
  for select to anon, authenticated using (
    -- Authors always see their own, to delete or download them, whatever became of the event.
    author_id = (select auth.uid())
    or (
      author_id <> all (coalesce((select private.blocked_ids()), '{}'))
      and (
        coalesce(event_id, thread_event_id) is null
        or private.can_see_event(coalesce(event_id, thread_event_id))
      )
    )
  );

-- Likes follow their post: nobody sees or adds a like on a post they can't see (foreign keys skip RLS, but
-- this subquery doesn't).
drop policy "Likes are public" on public.post_likes;
create policy "Likes are seen with their post" on public.post_likes
  for select to anon, authenticated using (exists (select 1 from public.posts p where p.id = post_id));
drop policy "Users like as themselves" on public.post_likes;
create policy "Users like posts they see, as themselves" on public.post_likes
  for insert to authenticated with check (
    user_id = (select auth.uid()) and exists (select 1 from public.posts p where p.id = post_id)
  );

create policy "Guests see their own invite; the host and admins see the list" on public.event_invites
  for select to authenticated using (
    user_id = (select auth.uid()) or private.can_manage_guests(event_id) or private.is_admin()
  );
create policy "The host and admins invite" on public.event_invites
  for insert to authenticated with check (private.can_manage_guests(event_id));
create policy "The host picks admins" on public.event_invites
  for update to authenticated
  using (private.is_event_host(event_id))
  with check (private.is_event_host(event_id));
create policy "Guests leave; the host removes anyone and admins remove guests" on public.event_invites
  for delete to authenticated using (
    user_id = (select auth.uid())
    or (private.can_manage_guests(event_id) and (not is_admin or private.is_event_host(event_id)))
  );

create policy "The host and admins see the link" on public.event_invite_links
  for select to authenticated using (private.can_manage_guests(event_id));

-- ---------------------------------------------------------------------------
-- Writes. Foreign keys skip RLS, so the checks for RSVPs and posts live in their insert triggers.
-- ---------------------------------------------------------------------------

-- As before, with the privacy among what a host's update changes.
create or replace function private.events_before_write()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_postal record;
begin
  if tg_op = 'INSERT' then
    perform private.enforce_rate_limit('event_create');
    if new.starts_at <= now() then
      raise exception 'Events must start in the future' using errcode = '22023';
    end if;
  else
    -- Count-only updates come from the RSVP triggers.
    if (new.title, new.description, new.starts_at, new.ends_at, new.timezone, new.venue_name, new.address,
        new.postal_code, new.cover_path, new.capacity, new.cancelled_at, new.is_private)
       is not distinct from
       (old.title, old.description, old.starts_at, old.ends_at, old.timezone, old.venue_name, old.address,
        old.postal_code, old.cover_path, old.capacity, old.cancelled_at, old.is_private) then
      return new;
    end if;
    if old.cancelled_at is not null then
      raise exception 'Cancelled events can''t be changed' using errcode = '42501';
    end if;
    -- Everyone going stays, as the guests of an event turning private: 500 at most.
    if new.is_private and not old.is_private and (
      select count(*) from public.event_rsvps r where r.event_id = new.id and r.user_id <> new.host_id
    ) > 500 then
      raise exception 'A private event has 500 guests at most' using errcode = 'CZ409';
    end if;
    -- Cancelling is one-way, and the time is the server's.
    if new.cancelled_at is not null then
      new.cancelled_at := now();
    end if;
    if new.starts_at is distinct from old.starts_at and new.starts_at <= now() then
      raise exception 'Events must start in the future' using errcode = '22023';
    end if;
  end if;

  if tg_op = 'INSERT' or new.postal_code is distinct from old.postal_code then
    select p.city, p.region, p.lat, p.lng into v_postal from public.postal_codes p where p.code = new.postal_code;
    if not found then
      raise exception 'Unknown ZIP code' using errcode = '22023';
    end if;
    new.city := v_postal.city;
    new.region := v_postal.region;
    new.location := extensions.st_setsrid(extensions.st_makepoint(v_postal.lng, v_postal.lat), 4326)::extensions.geography;
  end if;
  return new;
end;
$$;

-- As before, and only the host and the guests go to a private event.
create or replace function private.event_rsvps_before_insert()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_event record;
begin
  perform private.enforce_rate_limit('event_rsvp');
  -- Lock the event so two last-seat RSVPs can't both get in.
  select e.host_id, e.is_private, e.cancelled_at, e.starts_at, e.ends_at, e.capacity, e.going_count into v_event
  from public.events e where e.id = new.event_id for update;
  if not found then
    raise exception 'Event not found' using errcode = '23503';
  end if;
  if private.is_blocked_pair(new.user_id, v_event.host_id) then
    raise exception 'You can’t RSVP to this event' using errcode = '42501';
  end if;
  if v_event.is_private and new.user_id <> v_event.host_id and not exists (
    select 1 from public.event_invites i where i.event_id = new.event_id and i.user_id = new.user_id
  ) then
    raise exception 'This event is invite only' using errcode = '42501';
  end if;
  if v_event.cancelled_at is not null then
    raise exception 'This event was cancelled' using errcode = '22023';
  end if;
  if coalesce(v_event.ends_at, v_event.starts_at + interval '6 hours') <= now() then
    raise exception 'This event has ended' using errcode = '22023';
  end if;
  if v_event.capacity is not null and v_event.going_count >= v_event.capacity then
    raise exception 'This event is full' using errcode = 'CZ409';
  end if;
  return new;
end;
$$;

-- As before, and a private event's discussion (a reply belongs to its thread's event) is for its host and
-- guests: Carza's admins read it, they don't take part.
create or replace function private.posts_before_insert()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_event uuid;
  v_thread uuid;
begin
  perform private.enforce_rate_limit('post_create');
  if new.reply_to_id is not null and exists (
    select 1 from public.posts p
    where p.id = new.reply_to_id and private.is_blocked_pair(new.author_id, p.author_id)
  ) then
    raise exception 'You can’t reply to this account' using errcode = '42501';
  end if;
  if new.event_id is not null and exists (
    select 1 from public.events e
    where e.id = new.event_id and private.is_blocked_pair(new.author_id, e.host_id)
  ) then
    raise exception 'You can’t post to this event' using errcode = '42501';
  end if;
  if new.reel_id is not null and exists (
    select 1 from public.reels r
    where r.id = new.reel_id and private.is_blocked_pair(new.author_id, r.author_id)
  ) then
    raise exception 'You can’t comment on this reel' using errcode = '42501';
  end if;
  if new.reply_to_id is not null then
    select coalesce(p.event_id, p.thread_event_id) into v_thread from public.posts p where p.id = new.reply_to_id;
  end if;
  new.thread_event_id := v_thread;
  v_event := coalesce(new.event_id, v_thread);
  if v_event is not null and exists (
    select 1 from public.events e
    where e.id = v_event
      and e.is_private
      and e.host_id <> new.author_id
      and not exists (select 1 from public.event_invites i where i.event_id = e.id and i.user_id = new.author_id)
  ) then
    raise exception 'This event is invite only' using errcode = '42501';
  end if;
  return new;
end;
$$;

-- As before, and nobody is told about a post in a private event they're out of.
create or replace function private.notify_on_mention()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_parent_author uuid;
  v_event uuid := coalesce(new.event_id, new.thread_event_id);
begin
  if new.reply_to_id is not null then
    select p.author_id into v_parent_author from public.posts p where p.id = new.reply_to_id;
  end if;
  insert into public.notifications (user_id, type, data)
  select pr.id, 'mention', jsonb_build_object(
    'actor_id', new.author_id, 'post_id', new.id, 'snippet', private.snippet(new.body)
  )
  from (
    select distinct lower(m[1]) as username
    from regexp_matches(new.body, '(?:^|[^A-Za-z0-9_])@([A-Za-z0-9_]{3,30})(?![A-Za-z0-9_])', 'g') as m
    limit 10
  ) u
  join public.profiles pr on pr.username = u.username
  where pr.id <> new.author_id
    -- The parent's author already gets a reply notification.
    and pr.id is distinct from v_parent_author
    and not private.is_blocked_pair(pr.id, new.author_id)
    and (v_event is null or private.can_see_event(v_event, pr.id));
  return null;
end;
$$;

create or replace function private.notify_on_reply()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_parent_author uuid;
  v_event uuid;
begin
  if new.reply_to_id is null then
    return null;
  end if;
  select p.author_id into v_parent_author from public.posts p where p.id = new.reply_to_id;
  v_event := new.thread_event_id;
  if v_parent_author is not null and v_parent_author <> new.author_id
     and (v_event is null or private.can_see_event(v_event, v_parent_author)) then
    perform private.notify(v_parent_author, 'post_reply', jsonb_build_object(
      'actor_id', new.author_id, 'post_id', new.id, 'parent_id', new.reply_to_id, 'snippet', private.snippet(new.body)
    ));
  end if;
  return null;
end;
$$;

-- As before, minus private events' posts for anyone not invited.
create or replace function public.for_you_feed(p_offset integer default 0, p_limit integer default 20)
returns setof public.posts
language sql
stable
security definer
set search_path = ''
as $$
  with me as (
    select
      (select auth.uid()) as id,
      (select pp.location from public.profile_private pp where pp.user_id = (select auth.uid())) as location
  ),
  candidates as (
    select p.*
    from public.posts p
    where p.reply_to_id is null
      and p.reel_id is null
      and p.author_id <> all (coalesce(private.blocked_ids(), '{}'))
      and (p.event_id is null or private.can_see_event(p.event_id))
    order by p.created_at desc
    limit 1000
  )
  select c.id, c.author_id, c.reply_to_id, c.body, c.photos, c.like_count, c.reply_count, c.created_at,
    c.event_id, c.reel_id, c.tags, c.thread_event_id
  from candidates c
  left join public.profile_private ap on ap.user_id = c.author_id
  order by
    (c.like_count + 2 * c.reply_count + 1)::double precision
      * (case when (select location from me) is not null and ap.location is not null
          and extensions.st_dwithin(ap.location, (select location from me), 80467) then 1.5 else 1 end)
      * (case when exists (
          select 1 from public.follows f where f.follower_id = (select id from me) and f.followee_id = c.author_id
        ) then 1.3 else 1 end)
      * (case when jsonb_array_length(c.photos) > 0 then 1.2 else 1 end)
      / power(extract(epoch from (now() - c.created_at)) / 3600 + 2, 1.5)
    desc,
    c.created_at desc,
    c.id desc
  offset least(greatest(coalesce(p_offset, 0), 0), 1000)
  limit least(greatest(coalesce(p_limit, 20), 1), 50);
$$;

-- As before, and a block also takes the blocked person off the blocker's guest lists, and the blocker off
-- the blocked person's.
create or replace function private.blocks_after_insert()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.follows
  where (follower_id = new.blocker_id and followee_id = new.blocked_id)
     or (follower_id = new.blocked_id and followee_id = new.blocker_id);
  delete from public.event_rsvps r
  using public.events e
  where r.event_id = e.id and e.host_id = new.blocker_id and r.user_id = new.blocked_id;
  delete from public.event_invites i
  using public.events e
  where i.event_id = e.id
    and ((e.host_id = new.blocker_id and i.user_id = new.blocked_id)
      or (e.host_id = new.blocked_id and i.user_id = new.blocker_id));
  return null;
end;
$$;

-- ---------------------------------------------------------------------------
-- The guest list.
-- ---------------------------------------------------------------------------
create function private.event_invites_before_insert()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_event record;
  v_by uuid := (select auth.uid());
  -- Set by join_event_by_link, around its own insert.
  v_link boolean := coalesce(current_setting('carza.event_join_by_link', true), '') = 'on';
begin
  new.is_admin := false;
  -- The people going come along when an event turns private (events_went_private).
  if coalesce(current_setting('carza.event_went_private', true), '') = 'on' then
    new.invited_by := (select e.host_id from public.events e where e.id = new.event_id);
    return new;
  end if;
  -- Who may add whom comes first, so a refusal tells nobody else anything about the event.
  if v_link then
    if new.user_id is distinct from v_by then
      raise exception 'A private link adds only you' using errcode = '42501';
    end if;
  elsif not private.can_manage_guests(new.event_id) then
    raise exception 'Only the host and the event’s admins invite people' using errcode = '42501';
  end if;
  -- Lock the event, so the guest count holds.
  select e.host_id, e.is_private, e.cancelled_at, e.starts_at, e.ends_at into v_event
  from public.events e where e.id = new.event_id for update;
  if not found then
    raise exception 'Event not found' using errcode = '23503';
  end if;
  if not v_event.is_private then
    raise exception 'Only a private event has a guest list' using errcode = '22023';
  end if;
  if v_event.cancelled_at is not null then
    raise exception 'This event was cancelled' using errcode = '22023';
  end if;
  if coalesce(v_event.ends_at, v_event.starts_at + interval '6 hours') <= now() then
    raise exception 'This event has ended' using errcode = '22023';
  end if;
  if new.user_id = v_event.host_id then
    raise exception 'The host is always on the guest list' using errcode = '22023';
  end if;
  if private.is_blocked_pair(new.user_id, v_event.host_id)
     or (v_by is not null and private.is_blocked_pair(new.user_id, v_by)) then
    raise exception 'You can’t invite this account' using errcode = '42501';
  end if;
  -- Nobody invited someone who came by the private link.
  new.invited_by := case when v_link then null else v_by end;
  if new.invited_by is not null then
    perform private.enforce_rate_limit('event_invite');
  end if;
  if (select count(*) from public.event_invites i where i.event_id = new.event_id) >= 500 then
    raise exception 'A private event has 500 guests at most' using errcode = 'CZ409';
  end if;
  return new;
end;
$$;

create function private.event_invites_after_insert()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- Back on the list, by an invite: the private link works for them again too.
  delete from private.event_removed_guests r where r.event_id = new.event_id and r.user_id = new.user_id;
  if new.invited_by is not null and coalesce(current_setting('carza.event_went_private', true), '') <> 'on' then
    perform private.notify(new.user_id, 'event_invite', jsonb_build_object(
      'actor_id', new.invited_by,
      'event_id', new.event_id,
      'snippet', (select private.snippet(e.title) from public.events e where e.id = new.event_id)
    ));
  end if;
  return null;
end;
$$;

-- Only the host changes a guest, and only whether they're an admin: 3 at most.
create function private.event_invites_before_update()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.is_admin and not old.is_admin then
    perform 1 from public.events e where e.id = new.event_id for update;
    if (select count(*) from public.event_invites i where i.event_id = new.event_id and i.is_admin) >= 3 then
      raise exception 'An event has 3 admins at most' using errcode = 'CZ409';
    end if;
  end if;
  return new;
end;
$$;

-- Off a private event's list is off the event: their RSVP goes, and so does the invitation in their
-- notifications. Someone the host or an admin took off can't come back by the private link. (A public
-- event's leftover list changes nothing; neither does an event or an account being deleted.)
create function private.event_invites_after_delete()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (select 1 from public.events e where e.id = old.event_id and e.is_private) then
    delete from public.event_rsvps r where r.event_id = old.event_id and r.user_id = old.user_id;
    if (select auth.uid()) <> old.user_id and exists (select 1 from public.profiles p where p.id = old.user_id) then
      insert into private.event_removed_guests (event_id, user_id) values (old.event_id, old.user_id)
      on conflict do nothing;
    end if;
  end if;
  delete from public.notifications n
  where n.user_id = old.user_id and n.type = 'event_invite' and n.data ->> 'event_id' = old.event_id::text;
  return null;
end;
$$;

-- An event turning private keeps the people going: they're its first guests. One turning public loses its
-- private link (the guest list stays, for if it turns private again).
create function private.events_went_private()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.is_private and not old.is_private then
    perform set_config('carza.event_went_private', 'on', true);
    insert into public.event_invites (event_id, user_id)
    select new.id, r.user_id from public.event_rsvps r
    where r.event_id = new.id and r.user_id <> new.host_id and not private.is_blocked_pair(r.user_id, new.host_id)
    on conflict (event_id, user_id) do nothing;
    perform set_config('carza.event_went_private', '', true);
  elsif old.is_private and not new.is_private then
    delete from public.event_invite_links where event_id = new.id;
  end if;
  return null;
end;
$$;

revoke all on function private.event_invites_before_insert(), private.event_invites_after_insert(),
  private.event_invites_before_update(), private.event_invites_after_delete(), private.events_went_private()
  from public, anon, authenticated;

create trigger event_invites_before_insert before insert on public.event_invites
  for each row execute function private.event_invites_before_insert();
create trigger event_invites_after_insert after insert on public.event_invites
  for each row execute function private.event_invites_after_insert();
create trigger event_invites_before_update before update on public.event_invites
  for each row execute function private.event_invites_before_update();
create trigger event_invites_after_delete after delete on public.event_invites
  for each row execute function private.event_invites_after_delete();
create trigger events_went_private after update of is_private on public.events
  for each row execute function private.events_went_private();

-- ---------------------------------------------------------------------------
-- The private link, and the locked page.
-- ---------------------------------------------------------------------------

-- Turns the event's link on (a new one each time) or off; returns the link's token, or null when off.
create function public.set_event_invite_link(p_event_id uuid, p_on boolean)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_event record;
  v_token text;
begin
  if (select auth.uid()) is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;
  if not private.can_manage_guests(p_event_id) then
    raise exception 'Only the host and the event’s admins share its link' using errcode = '42501';
  end if;
  select e.is_private, e.cancelled_at into v_event from public.events e where e.id = p_event_id;
  if not v_event.is_private then
    raise exception 'Only a private event has an invite link' using errcode = '22023';
  end if;
  if v_event.cancelled_at is not null then
    raise exception 'This event was cancelled' using errcode = '22023';
  end if;
  perform private.enforce_rate_limit('event_invite_link');
  delete from public.event_invite_links where event_id = p_event_id;
  if not coalesce(p_on, false) then
    return null;
  end if;
  -- 18 random bytes: 24 characters, with nothing to pad.
  v_token := translate(encode(extensions.gen_random_bytes(18), 'base64'), '+/', '-_');
  insert into public.event_invite_links (event_id, token, created_by)
  values (p_event_id, v_token, (select auth.uid()));
  return v_token;
end;
$$;

-- Joins the guest list of the event the link is for: false when the link doesn't work (it isn't this
-- event's, or it was turned off). Every try counts toward a limit, right or wrong.
create function public.join_event_by_link(p_event_id uuid, p_token text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (select auth.uid()) is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;
  perform private.enforce_rate_limit('event_join');
  if not exists (
    select 1 from public.event_invite_links l where l.event_id = p_event_id and l.token = p_token
  ) then
    return false;
  end if;
  if private.is_event_host(p_event_id) then
    return true;
  end if;
  if exists (
    select 1 from private.event_removed_guests r
    where r.event_id = p_event_id and r.user_id = (select auth.uid())
  ) then
    raise exception 'You were taken off this event’s guest list. Only the host or an admin can invite you back.'
      using errcode = '42501';
  end if;
  perform set_config('carza.event_join_by_link', 'on', true);
  insert into public.event_invites (event_id, user_id) values (p_event_id, (select auth.uid()))
  on conflict (event_id, user_id) do nothing;
  perform set_config('carza.event_join_by_link', '', true);
  return true;
end;
$$;

-- What the locked page shows: that the event is private, and who hosts it. Nothing for someone who may
-- see the event (it shows instead), for a public event, or across a block.
create function public.private_event_host(p_event_id uuid)
returns table (username text, display_name text, avatar_path text, badge public.profile_badge)
language sql
stable
security definer
set search_path = ''
as $$
  select p.username, p.display_name, p.avatar_path, p.badge
  from public.events e
  join public.profiles p on p.id = e.host_id
  where e.id = p_event_id
    and e.is_private
    and not private.can_see_event(e.id)
    and ((select auth.uid()) is null or not private.is_blocked_pair((select auth.uid()), e.host_id));
$$;

-- Supabase grants new functions to anon by default: only the locked page's is for visitors.
revoke all on function public.set_event_invite_link(uuid, boolean), public.join_event_by_link(uuid, text)
  from public, anon;
revoke all on function public.private_event_host(uuid) from public;
grant execute on function public.set_event_invite_link(uuid, boolean), public.join_event_by_link(uuid, text)
  to authenticated;
grant execute on function public.private_event_host(uuid) to anon, authenticated;

insert into private.rate_limit_buckets (bucket, max_count, window_seconds) values
  ('event_invite', 100, 3600),
  ('event_invite', 300, 86400),
  ('event_join', 20, 3600),
  ('event_invite_link', 20, 3600);

-- Invites go with the other event pushes in Settings → Notifications: whoever turned those off isn't
-- pushed invites either.
update public.profile_private
set push_muted = push_muted || 'event_invite'::public.notification_type
where 'event_rsvp' = any (push_muted) and not ('event_invite' = any (push_muted));
