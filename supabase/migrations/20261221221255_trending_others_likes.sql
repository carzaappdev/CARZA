-- Trending counts the likes other people gave (the owner, 2026-12-21: "Don't count a member's own
-- like"). A member can still like their own post or reel, and like_count, the number shown on it,
-- still counts that like. Community's Trending carousel reads others_like_count: the same count
-- without the author's own like, so nobody puts their own posts in the row by liking them.
--
-- Additive: one column on posts and one on reels, kept by the two triggers that already keep
-- like_count. Nothing reads it but the code that comes with this migration, and the code deployed
-- before it is untouched. Members can't write either counter: they hold no update right on posts or
-- reels, and insert only the columns they were granted.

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
where p.like_count > 0;

update public.reels r
set others_like_count = (
  select count(*) from public.reel_likes l where l.reel_id = r.id and l.user_id <> r.author_id
)
where r.like_count > 0;
