-- Members send a post, a reel or an event to people they follow (Mahdy, 2026-12-22). It arrives in
-- Messages: a message can carry what was sent, and each side sees of it what they may see anywhere
-- else on Carza.

-- Don't queue messages behind this if something else holds them: give up after five seconds with nothing
-- changed, and run it again.
set local lock_timeout = '5s';

create type public.shared_kind as enum ('post', 'reel', 'event');

-- What was sent is kept by its id and is not a foreign key: a message is never changed, so deleting a
-- post leaves the messages it was sent in as they were, and their readers are told it isn't available.
-- Private like the words beside it, so no statistics are kept on it.
alter table public.messages
  add column shared_kind public.shared_kind,
  add column shared_id uuid,
  alter column shared_kind set statistics 0,
  alter column shared_id set statistics 0,
  add constraint messages_shared_whole check ((shared_kind is null) = (shared_id is null)),
  -- As before, but what is sent needs no words with it.
  drop constraint messages_body_check,
  add constraint messages_body_check check (
    char_length(btrim(body)) <= 4000 and (shared_id is not null or char_length(btrim(body)) >= 1)
  ),
  -- Sending can open the thread and write in it at once. The message has to be later than the opening,
  -- which counts as read, or it would arrive as read too.
  alter column created_at set default clock_timestamp();

grant insert (shared_kind, shared_id) on public.messages to authenticated;

-- As before (20261103010000), and what is sent goes only to a person the sender follows: never into a
-- conversation with a business.
create or replace function private.messages_before_insert()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_low uuid;
  v_high uuid;
begin
  perform private.enforce_rate_limit('message_send');
  new.body := btrim(new.body);
  select c.dm_low, c.dm_high into v_low, v_high from public.conversations c where c.id = new.conversation_id;
  if v_low is not null and private.is_blocked_pair(v_low, v_high) then
    raise exception 'You can’t message this account' using errcode = '42501';
  end if;
  -- One of the two is the sender, and nobody follows themselves.
  if new.shared_id is not null and not exists (
    select 1 from public.follows f
    where f.follower_id = new.sender_id and f.followee_id in (v_low, v_high)
  ) then
    raise exception 'You can only send this to people you follow.' using errcode = '42501';
  end if;
  return new;
end;
$$;

-- Whether the person asking can see this post, reel or event. It runs with their own access, so those
-- tables' rules decide.
create function private.can_see_shared(p_kind public.shared_kind, p_id uuid)
returns boolean
language sql
stable
security invoker
set search_path = ''
as $$
  select case p_kind
    when 'post' then exists (select 1 from public.posts p where p.id = p_id)
    when 'reel' then exists (select 1 from public.reels r where r.id = p_id)
    when 'event' then exists (select 1 from public.events e where e.id = p_id)
  end;
$$;

revoke all on function private.can_see_shared(public.shared_kind, uuid) from public;
grant execute on function private.can_see_shared(public.shared_kind, uuid) to authenticated;

-- As before (20261024223810), and nobody sends what they can't see.
alter policy "Members send messages as themselves" on public.messages
  with check (
    sender_id = (select auth.uid())
    and private.can_post_in_conversation(conversation_id)
    and (shared_kind is null or private.can_see_shared(shared_kind, shared_id))
  );

-- Sends one thing to up to 10 people, each in their own thread with the sender and with the same note:
-- to all of them, or to nobody. It runs with the sender's own access: what may be sent, to whom and how
-- often are the table's rules, above.
create function public.share_in_messages(
  p_kind public.shared_kind,
  p_id uuid,
  p_to uuid[],
  p_note text default ''
)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_person uuid;
  v_thread uuid;
begin
  if coalesce(cardinality(p_to), 0) not between 1 and 10 then
    raise exception 'Pick up to 10 people.' using errcode = '22023';
  end if;
  -- The table would refuse it too, but not say why.
  if private.can_see_shared(p_kind, p_id) is not true then
    raise exception 'It isn’t available any more.' using errcode = 'P0002';
  end if;

  -- In one order for everyone, so that people sending to each other at once don't wait in a circle.
  for v_person in select distinct person from unnest(p_to) as person order by person loop
    v_thread := public.start_direct_conversation(v_person);
    insert into public.messages (conversation_id, body, shared_kind, shared_id)
    values (v_thread, coalesce(p_note, ''), p_kind, p_id);
  end loop;
end;
$$;

revoke all on function public.share_in_messages(public.shared_kind, uuid, uuid[], text) from public, anon;
grant execute on function public.share_in_messages(public.shared_kind, uuid, uuid[], text) to authenticated;

-- The inbox as before (20261212105137), with what the last message carried: it may have no words.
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
  other_badge public.profile_badge,
  last_shared_kind public.shared_kind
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
    p.badge,
    m.shared_kind
  from public.conversation_participants me
  join public.conversations c on c.id = me.conversation_id and c.dm_low is not null
  join public.profiles p on p.id = case when c.dm_low = me.user_id then c.dm_high else c.dm_low end
  cross join lateral (
    select x.body, x.sender_id, x.created_at, x.shared_kind from public.messages x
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

-- What a report keeps, as before (20261216081250): a reported message with what was sent in it.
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
      select jsonb_build_object(
        'conversation_id', m.conversation_id, 'sender_id', m.sender_id, 'body', m.body,
        'shared_kind', m.shared_kind, 'shared_id', m.shared_id, 'sent_at', m.created_at
      )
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

-- And the words of what was sent, which its author can delete the moment after. They are read with the
-- access of the person reporting, not with Carza's like the rest of the report: people can read their
-- own reports, so what the message didn't show them stays out.
create function private.reports_keep_shared()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_id uuid := new.target_snapshot ->> 'shared_id';
begin
  new.target_snapshot := new.target_snapshot || jsonb_build_object('shared',
    case new.target_snapshot ->> 'shared_kind'
      when 'post' then (
        select jsonb_build_object('author_id', p.author_id, 'words', p.body)
        from public.posts p where p.id = v_id
      )
      when 'reel' then (
        select jsonb_build_object('author_id', r.author_id, 'words', r.caption)
        from public.reels r where r.id = v_id
      )
      when 'event' then (
        select jsonb_build_object(
          'author_id', e.host_id, 'words', concat_ws(E'\n', e.title, nullif(e.description, ''))
        )
        from public.events e where e.id = v_id
      )
    end
  );
  return new;
end;
$$;

revoke all on function private.reports_keep_shared() from public, anon, authenticated;

-- After reports_before_insert, which starts the snapshot: triggers run in the order of their names.
create trigger reports_before_insert_shared before insert on public.reports
  for each row when (new.target_snapshot ->> 'shared_kind' is not null)
  execute function private.reports_keep_shared();
