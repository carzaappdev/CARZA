-- Part reviews (the owner, 2026-12-16: "Reviews for parts at the bottom", and his answer the same
-- day: stars and comments, from any member). A signed-in member reviews a catalog part once: 1 to 5
-- stars and, if they like, a comment. A part's screen shows the reviews at its bottom, with their
-- average and how many there are, and marks a review whose author has the part on a car in their
-- garage.
--
-- Purely additive: one new table, its trigger, two functions to read it, and a new kind of thing a
-- report can be about (the enum value was added by the migration before this one). Nothing the
-- deployed screens read changes: the report function and policy keep every branch they had.

-- ---------------------------------------------------------------------------
-- part_reviews
-- ---------------------------------------------------------------------------
create table public.part_reviews (
  id uuid primary key default gen_random_uuid(),
  part_id smallint not null references public.parts (id) on delete cascade,
  -- Goes with the account: deleting an account takes its reviews with it.
  author_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  rating smallint not null check (rating between 1 and 5),
  -- The comment is optional: '' where there is none. Stored trimmed (the trigger below).
  body text not null default '' check (char_length(body) <= 1000),
  created_at timestamptz not null default now(),
  -- Moves only when the stars or the comment change: later than created_at means "edited".
  updated_at timestamptz not null default now(),
  constraint part_reviews_one_per_member unique (part_id, author_id)
);

-- A part's reviews are found through the unique (part_id, author_id) index. This one covers the
-- author foreign key (an account being deleted), and "my reviews".
create index part_reviews_author_idx on public.part_reviews (author_id);

alter table public.part_reviews enable row level security;

revoke all on public.part_reviews from anon, authenticated;
grant select on public.part_reviews to anon, authenticated;
-- Only what a review is made of: never whose it is, or when it was written.
grant insert (part_id, rating, body) on public.part_reviews to authenticated;
grant update (rating, body) on public.part_reviews to authenticated;
grant delete on public.part_reviews to authenticated;

-- Public like the catalog they are about, visitors included (Parts is open without an account),
-- minus people you have blocked or who have blocked you, as everywhere.
create policy "Reviews are public, minus blocked people" on public.part_reviews
  for select to anon, authenticated
  using (author_id <> all (coalesce((select private.blocked_ids()), '{}')));
-- Carza reads every review, whoever has blocked whom: an admin has to see one to take it down, and
-- blocking Carza's admins must not put a review out of their reach.
create policy "Carza reads every review" on public.part_reviews
  for select to authenticated using ((select private.is_admin()));
create policy "Members write their own review" on public.part_reviews
  for insert to authenticated with check (author_id = (select auth.uid()));
create policy "Members change their own review" on public.part_reviews
  for update to authenticated
  using (author_id = (select auth.uid()))
  with check (author_id = (select auth.uid()));
-- Carza takes a review down by deleting it, from the report on it.
create policy "Members delete their own review; Carza removes any" on public.part_reviews
  for delete to authenticated
  using (author_id = (select auth.uid()) or (select private.is_admin()));

insert into private.rate_limit_buckets (bucket, max_count, window_seconds) values
  ('part_review_write', 20, 3600),
  ('part_review_write', 60, 86400);

-- What a review may be, whoever writes it and however:
--   * not of a part Carza sells itself, while nothing of Carza's can be bought yet (nobody has one).
--     The change that lets Carza take orders has to lift this, or reviews of what it sells never
--     open;
--   * not by one of Carza's own accounts (the official account and admins): Carza doesn't write
--     reviews on its own marketplace, as it isn't ranked on its own leaderboard;
--   * not by someone on the team of a business that sells the part: a seller doesn't review what it
--     sells.
-- The last two are checked when a review is written or changed. Someone who becomes one of them
-- afterwards keeps the review they wrote before, and can no longer change it (they can delete it).
create function private.part_reviews_before_write()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- Far over the limit is refused before anything looks at it (the column's own check comes after
  -- this function, and counts what is left once the ends are trimmed).
  if char_length(new.body) > 4000 then
    raise exception 'A review can be up to 1,000 characters.' using errcode = '22001';
  end if;
  -- Trimmed of every kind of white space at both ends, as the form trims it.
  new.body := regexp_replace(coalesce(new.body, ''), '^\s+|\s+$', '', 'g');
  if tg_op = 'UPDATE' then
    if new.part_id is distinct from old.part_id or new.author_id is distinct from old.author_id then
      raise exception 'A review''s part and author can''t be changed.' using errcode = '42501';
    end if;
    new.created_at := old.created_at;
    -- Saving a review as it was is not an edit.
    if new.rating = old.rating and new.body = old.body then
      new.updated_at := old.updated_at;
      return new;
    end if;
    new.updated_at := now();
  end if;

  perform private.enforce_rate_limit('part_review_write');

  if exists (
    select 1 from public.parts p where p.id = new.part_id and p.carza_price_cents is not null
  ) then
    raise exception 'Reviews open once this is on sale.' using errcode = '22023';
  end if;
  if exists (
    select 1 from public.profiles a
    where a.id = new.author_id and (a.official or a.role = 'admin')
  ) then
    raise exception 'Carza staff accounts do not review parts.' using errcode = '22023';
  end if;
  if exists (
    select 1
    from public.part_offers o
    join public.dealership_members m on m.dealership_id = o.dealership_id
    where o.part_id = new.part_id and m.user_id = new.author_id
  ) then
    raise exception 'Your business sells this part, so it is not yours to review.'
      using errcode = '22023';
  end if;
  return new;
end;
$$;

revoke all on function private.part_reviews_before_write() from public, anon, authenticated;

create trigger part_reviews_before_write
  before insert or update on public.part_reviews
  for each row execute function private.part_reviews_before_write();

-- ---------------------------------------------------------------------------
-- Reading a part's reviews
-- ---------------------------------------------------------------------------
-- Both run with the caller's own rights, so they answer with exactly what the caller may read: a
-- review by someone the caller has blocked (or who has blocked the caller) is neither listed nor
-- counted.

-- A part's reviews: the caller's own first, then the newest. Each comes with its author as a profile
-- shows them and, where the author has the part on a car in their garage (the rule of
-- parts_for_car: the build names it), that car.
create function public.part_reviews_for(p_part_id smallint, p_limit integer default 50)
returns table (
  id uuid,
  author_id uuid,
  rating smallint,
  body text,
  created_at timestamptz,
  edited boolean,
  username text,
  display_name text,
  avatar_path text,
  badge public.profile_badge,
  car_year smallint,
  car_make text,
  car_model text
)
language sql
stable
set search_path = ''
as $$
  -- The reviews to show first, so that the car is looked up for those only.
  with shown as (
    select r.*, r.author_id = (select auth.uid()) as mine
    from public.part_reviews r
    where r.part_id = p_part_id
    order by mine desc nulls last, r.created_at desc, r.id
    limit least(greatest(coalesce(p_limit, 50), 1), 100)
  )
  select
    r.id, r.author_id, r.rating, r.body, r.created_at, r.updated_at > r.created_at,
    a.username, a.display_name, a.avatar_path, a.badge,
    c.year, c.make, c.model
  from shown r
  join public.parts p on p.id = r.part_id
  join public.profiles a on a.id = r.author_id
  left join lateral (
    select gc.year, mk.name as make, md.name as model
    from public.garage_mods m
    join public.garage_cars gc on gc.id = m.car_id
    join public.vehicle_makes mk on mk.id = gc.make_id
    join public.vehicle_models md on md.id = gc.model_id
    where m.owner_id = r.author_id and lower(m.name) = lower(p.brand || ' ' || p.name)
    order by gc.created_at, gc.id
    limit 1
  ) c on true
  order by r.mine desc nulls last, r.created_at desc, r.id;
$$;

-- How many reviews a part has, and their average to one decimal (null with none).
create function public.part_review_summary(p_part_id smallint)
returns table (reviews integer, average numeric)
language sql
stable
set search_path = ''
as $$
  select count(*)::integer, round(avg(r.rating), 1)
  from public.part_reviews r
  where r.part_id = p_part_id;
$$;

revoke all on function public.part_reviews_for(smallint, integer) from public;
revoke all on function public.part_review_summary(smallint) from public;
grant execute on function public.part_reviews_for(smallint, integer) to anon, authenticated;
grant execute on function public.part_review_summary(smallint) to anon, authenticated;

-- ---------------------------------------------------------------------------
-- Reports: a review can be reported
-- ---------------------------------------------------------------------------
-- As before. New: the part_review target, with a copy of the review as it read.
create or replace function private.reports_before_insert()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.enforce_rate_limit('report_create');
  new.status := 'open';
  new.resolved_by := null;
  new.resolved_at := null;
  new.target_snapshot := case new.target_type
    when 'listing' then (
      select jsonb_build_object(
        'status', l.status, 'price_cents', l.price_cents, 'description', l.description,
        'seller_user_id', l.seller_user_id, 'seller_dealership_id', l.seller_dealership_id,
        'vehicle', jsonb_build_object('year', v.year, 'make_id', v.make_id, 'model_id', v.model_id, 'vin', v.vin)
      )
      from public.listings l join public.vehicles v on v.id = l.vehicle_id where l.id = new.target_id
    )
    when 'message' then (
      select jsonb_build_object('conversation_id', m.conversation_id, 'sender_id', m.sender_id, 'body', m.body, 'sent_at', m.created_at)
      from public.messages m where m.id = new.target_id
    )
    when 'user' then (
      select jsonb_build_object('username', p.username, 'display_name', p.display_name, 'bio', p.bio)
      from public.profiles p where p.id = new.target_id
    )
    when 'dealership' then (
      select jsonb_build_object('name', d.name, 'slug', d.slug, 'website', d.website, 'phone', d.phone)
      from public.dealerships d where d.id = new.target_id
    )
    when 'post' then (
      select jsonb_build_object('author_id', p.author_id, 'body', p.body, 'photos', p.photos, 'reply_to_id', p.reply_to_id, 'created_at', p.created_at)
      from public.posts p where p.id = new.target_id
    )
    when 'reel' then (
      select jsonb_build_object('author_id', r.author_id, 'caption', r.caption, 'video_path', r.video_path, 'poster_path', r.poster_path, 'created_at', r.created_at)
      from public.reels r where r.id = new.target_id
    )
    when 'event' then (
      select jsonb_build_object('host_id', e.host_id, 'title', e.title, 'description', e.description, 'venue_name', e.venue_name, 'starts_at', e.starts_at)
      from public.events e where e.id = new.target_id
    )
    when 'service_shop' then (
      select jsonb_build_object(
        'name', s.name, 'slug', s.slug, 'description', s.description, 'categories', s.categories,
        'phone', s.phone, 'website', s.website, 'address_line1', s.address_line1,
        'address_line2', s.address_line2, 'postal_code', s.postal_code, 'city', s.city, 'region', s.region
      )
      from public.service_shops s where s.dealership_id = new.target_id
    )
    -- With its prices and links as the public saw them: what a parts shop is most likely to be reported
    -- for, and the shop can change them the moment after. (One row per catalog part at most.) Only
    -- what the public could see: the reporter can read their own report back, so a price the shop has
    -- hidden, or a link on a website Carza has not reviewed, must not reach them this way. (Carza reads
    -- every price a shop has set on its review page.)
    when 'parts_shop' then (
      select jsonb_build_object(
        'name', s.name, 'slug', s.slug, 'description', s.description, 'categories', s.categories,
        'phone', s.phone, 'website', s.website, 'postal_code', s.postal_code, 'city', s.city,
        'region', s.region,
        'offers', coalesce((
          select jsonb_agg(
            jsonb_build_object('part_id', o.part_id, 'price_cents', o.price_cents, 'url', o.url)
            order by o.part_id
          )
          from public.part_offers o
          where o.dealership_id = s.dealership_id
            and s.status = 'verified' and not s.paused
            and s.website is not null
            and private.same_site(o.url, s.website)
        ), '[]'::jsonb)
      )
      from public.parts_shops s where s.dealership_id = new.target_id
    )
    -- The review as it read, with the part it is about: its author can change or delete it the
    -- moment after.
    when 'part_review' then (
      select jsonb_build_object(
        'author_id', r.author_id, 'rating', r.rating, 'body', r.body,
        'part_id', r.part_id, 'part_slug', p.slug, 'part', p.brand || ' ' || p.name,
        'created_at', r.created_at, 'updated_at', r.updated_at
      )
      from public.part_reviews r join public.parts p on p.id = r.part_id where r.id = new.target_id
    )
  end;
  return new;
end;
$$;

-- You can only report things you can see (the subqueries run under your own RLS), and not your own.
-- As before. New: a review of a part.
drop policy "Users report visible content" on public.reports;
create policy "Users report visible content" on public.reports
  for insert to authenticated
  with check (
    reporter_id = (select auth.uid())
    and case target_type
      when 'listing' then exists (select 1 from public.listings l where l.id = target_id)
      when 'message' then exists (
        select 1 from public.messages m where m.id = target_id and m.sender_id <> (select auth.uid())
      )
      when 'user' then exists (select 1 from public.profiles p where p.id = target_id and p.id <> (select auth.uid()))
      when 'dealership' then exists (select 1 from public.dealerships d where d.id = target_id)
      when 'post' then exists (select 1 from public.posts p where p.id = target_id and p.author_id <> (select auth.uid()))
      when 'reel' then exists (select 1 from public.reels r where r.id = target_id and r.author_id <> (select auth.uid()))
      when 'event' then exists (select 1 from public.events e where e.id = target_id and e.host_id <> (select auth.uid()))
      when 'service_shop' then exists (
        select 1 from public.service_shops s
        where s.dealership_id = target_id and not private.is_dealership_member(s.dealership_id)
      )
      when 'parts_shop' then exists (
        select 1 from public.parts_shops s
        where s.dealership_id = target_id and not private.is_dealership_member(s.dealership_id)
      )
      when 'part_review' then exists (
        select 1 from public.part_reviews r
        where r.id = target_id and r.author_id <> (select auth.uid())
      )
    end
  );
