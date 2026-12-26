-- "Near you" goes by the city a profile shows, everywhere it is used, as For You has done since
-- 20261222085715_reels_in_feed.sql (private.cities_near_me). The home a member saves is theirs alone.
--
-- Two functions replaced where they are, with the names, arguments, answers and grants they had, so the
-- code deployed now works as it did. Nothing else changes.

-- People to follow: the list and order of 20261212105137_verified_badges.sql, with `nearby` as above.
create or replace function public.suggested_follows(p_limit integer default 12)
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
    select (select auth.uid()) as id
  ),
  my_makes as (
    select distinct g.make_id from public.garage_cars g where g.owner_id = (select id from me)
  ),
  candidates as (
    select p.*, near.city is not null as nearby
    from public.profiles p
    left join private.cities_near_me() near on near.city = p.city and near.region = p.region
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
    c.nearby,
    c.badge
  from candidates c
  order by
    c.official desc,
    (c.featured_at is not null) desc,
    c.nearby desc,
    shared_makes desc,
    follower_count desc,
    c.created_at desc
  limit least(greatest(coalesce(p_limit, 12), 1), 50);
$$;

-- For You as it was before reels, which builds made from older branches still call. It hands on
-- for_you_items, posts alone, and runs as the viewer like it. It can go, with following_feed, once no
-- build calls them.
create or replace function public.for_you_feed(p_offset integer default 0, p_limit integer default 20)
returns setof public.posts
language sql
stable
set search_path = ''
as $$
  select p.*
  from public.for_you_items(p_offset, p_limit, false) with ordinality as item (kind, id, place)
  join public.posts p on p.id = item.id
  order by item.place;
$$;
