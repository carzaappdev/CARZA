-- Verified badges on profile pictures (Mahdy, 2026-12-12). Two kinds, and only Carza gives either:
--   official  the official Carza account. A white badge. Follows profiles.official, which nobody
--             can set through the API.
--   verified  a member Carza has verified. A blue badge. Follows profiles.verified_at, which only
--             a Carza admin can set, through set_verified(). There is nothing to apply for.
-- Everyone who has an account when this runs is verified ("all the current users"). People who
-- join afterwards start without a badge, until Carza gives them one.

create type public.profile_badge as enum ('official', 'verified');

-- No update grant on verified_at (profiles' update grants are per column), so members can't set it.
-- The column arrives filled, for the rows that exist, with the time this runs: no row is written
-- for it, so no profile's updated_at moves. Then the default goes, and a new member starts empty.
alter table public.profiles add column verified_at timestamptz default now();
alter table public.profiles alter column verified_at drop default;

-- The badge to draw on this person's picture, or null for none. Worked out here so every screen
-- reads one column and they can't disagree: the official account's badge wins over a member's.
alter table public.profiles
  add column badge public.profile_badge generated always as (
    case
      when official then 'official'::public.profile_badge
      when verified_at is not null then 'verified'::public.profile_badge
    end
  ) stored;

-- The official account. Marking it was left to be done by hand, and on the live database it never
-- was, so nothing there could wear the white badge. @carza is Carza's own name: only the official
-- account or an admin can hold it (profiles_reserved_username), and on live an admin does. Being
-- official also turns on what it always meant (20261102033000): the check next to the name, first
-- place in people to follow, and its posts in News. Nothing happens where there is no such account
-- (a fresh local database).
update public.profiles set official = true
where username = 'carza' and role = 'admin' and not official;

-- Give a member the verified badge, or take it back (admins only). Giving it again keeps the first date.
create function public.set_verified(p_user_id uuid, p_verified boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not private.is_admin() then
    raise exception 'Only admins can give a verified badge' using errcode = '42501';
  end if;
  update public.profiles
  set verified_at = case when p_verified then coalesce(verified_at, now()) end
  where id = p_user_id;
  if not found then
    raise exception 'No such member' using errcode = 'P0002';
  end if;
end;
$$;

revoke all on function public.set_verified(uuid, boolean) from public, anon;
grant execute on function public.set_verified(uuid, boolean) to authenticated;

-- ---------------------------------------------------------------------------
-- The two functions that hand back people with their pictures also hand back the badge.
-- (Return types change, so drop and recreate. Nothing else in them changes, and the code that is
-- live today keeps working: it reads the columns it already knew by name.)
-- ---------------------------------------------------------------------------

-- The caller's DM threads that have at least one message, newest first, minus blocked people.
-- Runs as the caller, so RLS on conversations, participants and messages applies.
drop function public.direct_inbox(integer);

create function public.direct_inbox(p_limit integer default 50)
returns table (
  conversation_id uuid,
  other_id uuid,
  other_username text,
  other_display_name text,
  other_avatar_path text,
  other_official boolean,
  last_body text,
  last_sender_id uuid,
  last_message_at timestamptz,
  unread boolean,
  other_badge public.profile_badge
)
language sql
stable
security invoker
set search_path = ''
as $$
  select
    c.id,
    p.id,
    p.username,
    p.display_name,
    p.avatar_path,
    p.official,
    m.body,
    m.sender_id,
    m.created_at,
    c.last_message_at > coalesce(me.last_read_at, '-infinity'::timestamptz),
    p.badge
  from public.conversation_participants me
  join public.conversations c on c.id = me.conversation_id and c.dm_low is not null
  join public.profiles p on p.id = case when c.dm_low = me.user_id then c.dm_high else c.dm_low end
  cross join lateral (
    select x.body, x.sender_id, x.created_at from public.messages x
    where x.conversation_id = c.id
    order by x.created_at desc
    limit 1
  ) m
  where me.user_id = (select auth.uid())
    and p.id <> all (coalesce((select private.blocked_ids()), '{}'))
  order by c.last_message_at desc
  limit least(greatest(coalesce(p_limit, 50), 1), 100);
$$;

revoke all on function public.direct_inbox(integer) from public, anon;
grant execute on function public.direct_inbox(integer) to authenticated;

-- People to follow: the official account first, then featured, nearby, shared makes, followers.
drop function public.suggested_follows(integer);

create function public.suggested_follows(p_limit integer default 12)
returns table (
  id uuid,
  username text,
  display_name text,
  avatar_path text,
  bio text,
  city text,
  region text,
  featured boolean,
  official boolean,
  follower_count bigint,
  shared_makes integer,
  nearby boolean,
  badge public.profile_badge
)
language sql
stable
security definer
set search_path = ''
as $$
  with me as (
    select (select auth.uid()) as id,
      (select pp.location from public.profile_private pp where pp.user_id = (select auth.uid())) as location
  ),
  my_makes as (
    select distinct g.make_id from public.garage_cars g where g.owner_id = (select id from me)
  ),
  candidates as (
    select p.*, pp.location
    from public.profiles p
    left join public.profile_private pp on pp.user_id = p.id
    where p.id <> coalesce((select id from me), '00000000-0000-0000-0000-000000000000'::uuid)
      and not exists (select 1 from public.follows f where f.follower_id = (select id from me) and f.followee_id = p.id)
      and p.id <> all (coalesce(private.blocked_ids(), '{}'))
  )
  select
    c.id, c.username, c.display_name, c.avatar_path, c.bio, c.city, c.region,
    c.featured_at is not null as featured,
    c.official,
    (select count(*) from public.follows f where f.followee_id = c.id) as follower_count,
    (select count(distinct g.make_id)::int from public.garage_cars g where g.owner_id = c.id and g.make_id in (select make_id from my_makes)) as shared_makes,
    -- Within ~50 miles. Only a yes/no, so exact locations can't be worked out.
    coalesce(extensions.st_dwithin(c.location, (select location from me), 80467), false) as nearby,
    c.badge
  from candidates c
  order by
    c.official desc,
    (c.featured_at is not null) desc,
    nearby desc,
    shared_makes desc,
    follower_count desc,
    c.created_at desc
  limit least(greatest(coalesce(p_limit, 12), 1), 50);
$$;

revoke all on function public.suggested_follows(integer) from public;
grant execute on function public.suggested_follows(integer) to anon, authenticated;
