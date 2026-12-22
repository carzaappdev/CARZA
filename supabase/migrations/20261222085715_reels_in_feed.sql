-- Reels in Community's feed (the owner, 2026-12-22: "Reels posted on the app don't show on the
-- community feed"). For You and Following read posts alone. These two put posts and reels in one
-- order, the order for_you_feed and following_feed put posts in, and answer only with what each one
-- is and its id: the app then reads those posts and reels. Both run as the viewer, so RLS decides
-- what anyone is shown, inside them as everywhere.
--
-- `p_reels` false leaves the reels out: the launch build has a tab of its own for them.
--
-- Additive: three functions, and nothing else changes. for_you_feed and following_feed stay as they
-- are for the code deployed before this, and can go in a later migration, once nothing calls them.

-- The cities within 50 miles of the caller's home (0.7236 degrees of latitude), none for a guest or a
-- member with no home saved. For You uses it to tell who is near by the city their profile shows; a
-- member's own ZIP is theirs alone.
create function private.cities_near_me()
returns table (city text, region text)
language sql
stable
security definer
set search_path = ''
as $$
  select distinct z.city, z.region
  from public.profile_private me
  join public.postal_codes home on home.code = me.postal_code
  join public.postal_codes z
    on (z.lat - home.lat) ^ 2 + ((z.lng - home.lng) * cos(radians(home.lat))) ^ 2 < 0.7236 ^ 2
  where me.user_id = (select auth.uid());
$$;

revoke all on function private.cities_near_me() from public;
grant execute on function private.cities_near_me() to anon, authenticated;

-- For You: every top-level post and every reel, by engagement, freshness, distance and who the viewer
-- follows. A reel ranks as a post with a photo does, its comments counted as replies.
create function public.for_you_items(
  p_offset integer default 0,
  p_limit integer default 20,
  p_reels boolean default true
)
returns table (kind text, id uuid)
language sql
stable
set search_path = ''
as $$
  with candidates as (
    (
      select 'post' as kind, p.id, p.author_id, p.created_at,
        p.like_count + 2 * p.reply_count as engagement,
        jsonb_array_length(p.photos) > 0 as pictured
      from public.posts p
      where p.reply_to_id is null and p.reel_id is null
      order by p.created_at desc
      limit 1000
    )
    union all
    (
      select 'reel', r.id, r.author_id, r.created_at, r.like_count + 2 * r.comment_count, true
      from public.reels r
      where p_reels
      order by r.created_at desc
      limit 1000
    )
  )
  select c.kind, c.id
  from candidates c
  join public.profiles a on a.id = c.author_id
  left join private.cities_near_me() near on near.city = a.city and near.region = a.region
  order by
    (c.engagement + 1)::double precision
      * (case when near.city is not null then 1.5 else 1 end)
      * (case when exists (
          select 1 from public.follows f where f.follower_id = (select auth.uid()) and f.followee_id = c.author_id
        ) then 1.3 else 1 end)
      * (case when c.pictured then 1.2 else 1 end)
      / power(extract(epoch from (now() - c.created_at)) / 3600 + 2, 1.5)
    desc,
    c.created_at desc,
    c.id desc
  offset least(greatest(coalesce(p_offset, 0), 0), 1000)
  limit least(greatest(coalesce(p_limit, 20), 1), 50);
$$;

revoke all on function public.for_you_items(integer, integer, boolean) from public;
grant execute on function public.for_you_items(integer, integer, boolean) to anon, authenticated;

-- Following: the people the viewer follows and the viewer, newest first, a page at a time from the
-- last one seen (`p_before`, `p_before_id`).
create function public.following_items(
  p_before timestamptz default null,
  p_before_id uuid default null,
  p_limit integer default 20,
  p_reels boolean default true
)
returns table (kind text, id uuid)
language sql
stable
set search_path = ''
as $$
  with page as (
    select
      coalesce(p_before, 'infinity'::timestamptz) as before,
      coalesce(p_before_id, 'ffffffff-ffff-ffff-ffff-ffffffffffff'::uuid) as before_id,
      least(greatest(coalesce(p_limit, 20), 1), 50) as size
  ),
  people as (
    select (select auth.uid()) as id
    union all
    select f.followee_id from public.follows f where f.follower_id = (select auth.uid())
  )
  select i.kind, i.id
  from (
    (
      select 'post' as kind, p.id, p.created_at
      from public.posts p
      where p.reply_to_id is null
        and p.reel_id is null
        and p.author_id in (select people.id from people)
        and (p.created_at, p.id) < ((select page.before from page), (select page.before_id from page))
      order by p.created_at desc, p.id desc
      limit (select page.size from page)
    )
    union all
    (
      select 'reel', r.id, r.created_at
      from public.reels r
      where p_reels
        and r.author_id in (select people.id from people)
        and (r.created_at, r.id) < ((select page.before from page), (select page.before_id from page))
      order by r.created_at desc, r.id desc
      limit (select page.size from page)
    )
  ) i
  order by i.created_at desc, i.id desc
  limit (select page.size from page);
$$;

revoke all on function public.following_items(timestamptz, uuid, integer, boolean) from public, anon;
grant execute on function public.following_items(timestamptz, uuid, integer, boolean) to authenticated;
