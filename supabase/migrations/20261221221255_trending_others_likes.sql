-- Trending counts the likes other people gave (the owner, 2026-12-21: "Don't count a member's own
-- like"). A member can still like their own post or reel, and like_count, the number shown on it,
-- still counts that like. Community's Trending carousel reads others_like_count: the same count
-- without the author's own like, so nobody puts their own posts in the row by liking them.
--
-- Additive: one column on posts and one on reels, kept by the two triggers that already keep
-- like_count. Nothing reads it but the code that comes with this migration, and the code deployed
-- before it is untouched. Members can't write either counter: they hold no update right on posts or
-- reels, and insert only the columns they were granted.
--
-- To be applied whole, as one transaction (as `supabase db push` does): the lock that adding a column
-- takes on posts and reels then holds until the counts are in, so no like can slip past them.

-- Don't queue the whole feed behind this if something else holds posts or reels: give up after five
-- seconds with nothing changed, and run it again.
set local lock_timeout = '5s';

-- First, For You: it returns posts rows and named each column, so a new column on posts would have
-- stopped it ("return type mismatch"). It now returns whatever columns posts has, as following_feed
-- does. Nothing else about it changes (20261220204213_private_events.sql has it as it was). It runs
-- with its owner's rights, so it hands back every column: posts has none that isn't public (anyone
-- reads the whole row), and a column that isn't must not go on posts without naming columns here again.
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
  select c.*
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

alter table public.posts
  add column others_like_count integer not null default 0 check (others_like_count >= 0);
alter table public.reels
  add column others_like_count integer not null default 0 check (others_like_count >= 0);

create or replace function private.post_likes_count()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    update public.posts
    set like_count = like_count + 1,
        others_like_count = others_like_count + (author_id <> new.user_id)::integer
    where id = new.post_id;
  else
    update public.posts
    set like_count = greatest(like_count - 1, 0),
        others_like_count = greatest(others_like_count - (author_id <> old.user_id)::integer, 0)
    where id = old.post_id;
  end if;
  return null;
end;
$$;

create or replace function private.reel_likes_count()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    update public.reels
    set like_count = like_count + 1,
        others_like_count = others_like_count + (author_id <> new.user_id)::integer
    where id = new.reel_id;
  else
    update public.reels
    set like_count = greatest(like_count - 1, 0),
        others_like_count = greatest(others_like_count - (author_id <> old.user_id)::integer, 0)
    where id = old.reel_id;
  end if;
  return null;
end;
$$;

-- The likes already given.
update public.posts p
set others_like_count = (
  select count(*) from public.post_likes l where l.post_id = p.id and l.user_id <> p.author_id
)
where exists (select 1 from public.post_likes l where l.post_id = p.id);

update public.reels r
set others_like_count = (
  select count(*) from public.reel_likes l where l.reel_id = r.id and l.user_id <> r.author_id
)
where exists (select 1 from public.reel_likes l where l.reel_id = r.id);
