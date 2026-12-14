-- A service shop's portfolio: photos and videos of the shop's work, on the shop's page (the owner,
-- 2026-12-13). Claude's reading: its owner and admins manage it from Service Tools; up to 24 items; a
-- video follows the rules a reel does (mp4, mov or webm, up to 1 GB and 3 minutes, stored and played
-- as uploaded, with a poster image).
--
-- Purely additive: two new buckets, one new table with its triggers, four new functions for the app
-- to call, one more rate limit, and public.reserve_upload learning the two buckets. Nothing the live
-- app calls changes what it does.

-- ---------------------------------------------------------------------------
-- Storage: {dealership_id}/{uuid}.{ext}
-- ---------------------------------------------------------------------------
-- Two buckets on purpose, so that each bucket's own size and type limits do the work: photos and video
-- posters in shop-photos (10 MB, images only), videos in shop-videos (1 GB, videos only). No trigger on
-- storage.objects is needed (compare private.reel_covers_stay_small, which exists only because a reel and
-- its cover share one bucket). Supabase's own global file size limit has to be 1 GB for the video limit
-- to hold (see 20261210083253_bigger_reels.sql).
--
-- As for every bucket: NO direct client uploads. Files arrive only through public.reserve_upload() and a
-- signed upload URL made by the server for exactly that path (see 20261024223816_storage_buckets.sql).
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values
  ('shop-photos', 'shop-photos', true, 10485760, array['image/jpeg', 'image/png', 'image/webp']),
  ('shop-videos', 'shop-videos', true, 1073741824, array['video/mp4', 'video/quicktime', 'video/webm'])
on conflict (id) do update set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

-- Seeing the files (needed for the delete to find them) asks for membership only, as for logo files;
-- deleting them, for the owner or an admin of an approved shop.
create policy "Shop admins see portfolio photo files" on storage.objects
  for select to authenticated
  using (bucket_id = 'shop-photos' and private.is_dealership_member(private.try_uuid((storage.foldername(name))[1]), 'admin'));
create policy "Shop admins delete portfolio photo files" on storage.objects
  for delete to authenticated
  using (bucket_id = 'shop-photos' and private.can_act_for_service_shop(private.try_uuid((storage.foldername(name))[1]), 'admin'));
create policy "Shop admins see portfolio video files" on storage.objects
  for select to authenticated
  using (bucket_id = 'shop-videos' and private.is_dealership_member(private.try_uuid((storage.foldername(name))[1]), 'admin'));
create policy "Shop admins delete portfolio video files" on storage.objects
  for delete to authenticated
  using (bucket_id = 'shop-videos' and private.can_act_for_service_shop(private.try_uuid((storage.foldername(name))[1]), 'admin'));

-- ---------------------------------------------------------------------------
-- service_shop_portfolio
-- ---------------------------------------------------------------------------
create table public.service_shop_portfolio (
  id uuid primary key default gen_random_uuid(),
  dealership_id uuid not null references public.service_shops (dealership_id) on delete cascade,
  kind text not null check (kind in ('photo', 'video')),
  -- The photo (in shop-photos) or the video (in shop-videos), under the shop's own folder.
  storage_path text not null unique,
  -- A video's still image, in shop-photos. None for a photo.
  poster_path text unique,
  width integer check (width between 1 and 20000),
  height integer check (height between 1 and 20000),
  -- Videos only. Three minutes, with the same second of slack reels have.
  duration_seconds numeric(5, 2),
  -- 0..23 + unique(dealership_id, position) caps a portfolio at 24 items.
  position smallint not null check (position between 0 and 23),
  created_at timestamptz not null default now(),
  -- coalesce: a missing poster or duration makes the comparison null, and a null check passes.
  constraint service_shop_portfolio_kind_fits check (coalesce(
    case kind
      when 'photo' then
        storage_path ~ ('^' || dealership_id::text || '/[0-9a-f-]{36}\.(jpg|png|webp)$')
        and poster_path is null
        and duration_seconds is null
      when 'video' then
        storage_path ~ ('^' || dealership_id::text || '/[0-9a-f-]{36}\.(mp4|mov|webm)$')
        and poster_path ~ ('^' || dealership_id::text || '/[0-9a-f-]{36}\.(jpg|png|webp)$')
        and width is not null
        and height is not null
        and duration_seconds > 0 and duration_seconds <= 181
    end,
    false
  )),
  constraint service_shop_portfolio_position_uniq unique (dealership_id, position) deferrable initially deferred
);

-- A shop arranges its portfolio as often as it needs to, but not without end: every change is a line in
-- its record. Counted per shop, not per person, like edits to the listing itself (shop_listing_update),
-- with far more room: putting 24 items in order one step at a time is a lot of changes.
insert into private.rate_limit_buckets (bucket, max_count, window_seconds) values
  ('shop_portfolio_update', 300, 3600),
  ('shop_portfolio_update', 1000, 86400);

-- Additions, removals and new orders: one entry per batch (three photos added together are one line,
-- not three). An addition or a new order is also one count against the shop's allowance, and a refusal
-- there undoes the change. A removal is never counted: the allowance never stops a shop taking
-- something down.
create function private.service_shop_portfolio_audit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row record;
begin
  -- Bringing positions back into line (private.service_shop_portfolio_close_gaps, below) is not a new
  -- order: the change that caused it is already on the record.
  if tg_op = 'UPDATE' and pg_trigger_depth() > 1 then
    return null;
  end if;
  for v_row in
    select c.dealership_id, c.photos, c.videos
    from (
      select dealership_id,
        count(*) filter (where kind = 'photo') as photos,
        count(*) filter (where kind = 'video') as videos
      from changed group by dealership_id
    ) c
    -- Joined to the shop: items that go because their shop was deleted aren't worth a line.
    join public.service_shops s on s.dealership_id = c.dealership_id
  loop
    if tg_op <> 'DELETE' then
      perform private.enforce_rate_limit('shop_portfolio_update', v_row.dealership_id);
    end if;
    perform private.audit(
      v_row.dealership_id,
      case tg_op when 'INSERT' then 'service_shop.portfolio_added' when 'DELETE' then 'service_shop.portfolio_removed'
        else 'service_shop.portfolio_reordered' end,
      'service_shop', v_row.dealership_id,
      case tg_op when 'INSERT' then 'Portfolio: items added' when 'DELETE' then 'Portfolio: items removed'
        else 'Portfolio reordered' end,
      case when tg_op = 'UPDATE' then null else
        concat_ws(', ',
          case when v_row.photos = 1 then '1 photo' when v_row.photos > 1 then v_row.photos || ' photos' end,
          case when v_row.videos = 1 then '1 video' when v_row.videos > 1 then v_row.videos || ' videos' end
        )
      end,
      jsonb_build_object('photos', v_row.photos, 'videos', v_row.videos)
    );
  end loop;
  return null;
end;
$$;

create trigger service_shop_portfolio_audit_insert
  after insert on public.service_shop_portfolio
  referencing new table as changed
  for each statement execute function private.service_shop_portfolio_audit();
create trigger service_shop_portfolio_audit_delete
  after delete on public.service_shop_portfolio
  referencing old table as changed
  for each statement execute function private.service_shop_portfolio_audit();
create trigger service_shop_portfolio_audit_update
  after update on public.service_shop_portfolio
  referencing new table as changed
  for each statement execute function private.service_shop_portfolio_audit();

-- A portfolio's positions are always 0, 1, 2 and so on with no gaps, whatever wrote to it: after a
-- removal the ones behind move up, and a row put or moved somewhere out of line (a direct write can name
-- any free position) is brought into line, keeping the order. So the highest position is always the
-- count less one, which is what the cap of 24 counts on: a shop with 24 that removes one from the
-- middle can add another straight away, and a 25th can never be squeezed in (its place would be 24,
-- which the column refuses).
create function private.service_shop_portfolio_close_gaps()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- Not for the renumbering below, which is itself an update of this table.
  if pg_trigger_depth() > 1 then
    return null;
  end if;
  -- One change to a portfolio at a time. The functions the app calls (below) take this lock before
  -- they touch anything; a write made directly takes it here, so that the renumbering sees whatever the
  -- change it waited for left.
  perform 1 from public.service_shops s
  where s.dealership_id in (select changed.dealership_id from changed)
  for no key update;
  update public.service_shop_portfolio p set position = o.position
  from (
    select q.id,
      (row_number() over (partition by q.dealership_id order by q.position, q.created_at, q.id) - 1)::smallint
        as position
    from public.service_shop_portfolio q
    where q.dealership_id in (select changed.dealership_id from changed)
  ) o
  where p.id = o.id and p.position <> o.position;
  return null;
end;
$$;

create trigger service_shop_portfolio_close_gaps_insert
  after insert on public.service_shop_portfolio
  referencing new table as changed
  for each statement execute function private.service_shop_portfolio_close_gaps();
create trigger service_shop_portfolio_close_gaps_update
  after update on public.service_shop_portfolio
  referencing new table as changed
  for each statement execute function private.service_shop_portfolio_close_gaps();
create trigger service_shop_portfolio_close_gaps_delete
  after delete on public.service_shop_portfolio
  referencing old table as changed
  for each statement execute function private.service_shop_portfolio_close_gaps();

revoke all on function private.service_shop_portfolio_audit() from public, anon, authenticated;
revoke all on function private.service_shop_portfolio_close_gaps() from public, anon, authenticated;

alter table public.service_shop_portfolio enable row level security;

revoke all on public.service_shop_portfolio from anon, authenticated;
grant select on public.service_shop_portfolio to anon, authenticated;
grant insert (dealership_id, kind, storage_path, poster_path, width, height, duration_seconds, position),
  update (position), delete
  on public.service_shop_portfolio to authenticated;

-- A portfolio is seen exactly when its shop is: a listed shop's by everyone, a shop in any other state
-- by its own team and by Carza (the select policy on service_shops decides).
create policy "Portfolio visible with its shop" on public.service_shop_portfolio
  for select to anon, authenticated
  using (exists (select 1 from public.service_shops s where s.dealership_id = service_shop_portfolio.dealership_id));
-- The owner and admins of an approved shop (paused or not). Not before Carza has approved it, and not
-- while it is suspended.
create policy "Shop admins add portfolio items" on public.service_shop_portfolio
  for insert to authenticated with check (private.can_act_for_service_shop(dealership_id, 'admin'));
create policy "Shop admins reorder portfolio items" on public.service_shop_portfolio
  for update to authenticated
  using (private.can_act_for_service_shop(dealership_id, 'admin'))
  with check (private.can_act_for_service_shop(dealership_id, 'admin'));
create policy "Shop admins delete portfolio items" on public.service_shop_portfolio
  for delete to authenticated using (private.can_act_for_service_shop(dealership_id, 'admin'));

-- ---------------------------------------------------------------------------
-- Adding, ordering and removing portfolio items
-- ---------------------------------------------------------------------------
-- These run as the caller (security invoker), so every row they touch goes through the same RLS
-- policies and triggers as a direct write. They exist to make a multi-row change all-or-nothing, and
-- to take the lock on the shop's row before anything else: two people changing one portfolio at the
-- same moment wait for each other, in the same order, so neither works around the other's rows. It is
-- the lock an ordinary update takes (no key update), so nothing that merely points at the shop waits
-- for it.

-- Adds photos that were just uploaded to the shop's folder of shop-photos, after the items already
-- there. One statement, so one line in the audit trail.
create function public.add_shop_portfolio_photos(
  p_dealership_id uuid,
  p_paths text[],
  p_widths integer[] default null,
  p_heights integer[] default null
)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_next integer;
begin
  if p_paths is null or cardinality(p_paths) not between 1 and 24 then
    raise exception 'Add between 1 and 24 photos at a time.' using errcode = '22023';
  end if;
  -- Locks the shop (as the caller: the UPDATE policy on service_shops lets only the owner and admins of
  -- an approved shop get this far). Positions are always 0 to the count less one, so the count is where
  -- the next item goes.
  perform 1 from public.service_shops s where s.dealership_id = p_dealership_id for no key update;
  if not found then
    raise exception 'Shop not found' using errcode = 'P0002';
  end if;
  select count(*) into v_next
  from public.service_shop_portfolio p where p.dealership_id = p_dealership_id;
  if v_next + cardinality(p_paths) > 24 then
    raise exception 'A portfolio can have up to 24 photos and videos.' using errcode = 'CZ409';
  end if;
  insert into public.service_shop_portfolio (dealership_id, kind, storage_path, position, width, height)
  select p_dealership_id, 'photo', x.path, v_next + x.ord::integer - 1, p_widths[x.ord::integer], p_heights[x.ord::integer]
  from unnest(p_paths) with ordinality as x(path, ord);
end;
$$;

-- Adds a video that was just uploaded to the shop's folder of shop-videos, with its poster (in
-- shop-photos), after the items already there. Returns the new item's id.
create function public.add_shop_portfolio_video(
  p_dealership_id uuid,
  p_video_path text,
  p_poster_path text,
  p_width integer,
  p_height integer,
  p_duration_seconds numeric
)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_next integer;
  v_id uuid;
begin
  perform 1 from public.service_shops s where s.dealership_id = p_dealership_id for no key update;
  if not found then
    raise exception 'Shop not found' using errcode = 'P0002';
  end if;
  select count(*) into v_next
  from public.service_shop_portfolio p where p.dealership_id = p_dealership_id;
  if v_next + 1 > 24 then
    raise exception 'A portfolio can have up to 24 photos and videos.' using errcode = 'CZ409';
  end if;
  insert into public.service_shop_portfolio (
    dealership_id, kind, storage_path, poster_path, width, height, duration_seconds, position
  ) values (
    p_dealership_id, 'video', p_video_path, p_poster_path, p_width, p_height, p_duration_seconds, v_next
  )
  returning id into v_id;
  return v_id;
end;
$$;

-- Puts a shop's portfolio in the given order. The first one comes first on the shop's page.
create function public.reorder_shop_portfolio(p_dealership_id uuid, p_item_ids uuid[])
returns void
language plpgsql
security invoker
set search_path = ''
as $$
begin
  perform 1 from public.service_shops s where s.dealership_id = p_dealership_id for no key update;
  if not found then
    raise exception 'Shop not found' using errcode = 'P0002';
  end if;
  if p_item_ids is null
     or cardinality(p_item_ids) <> (select count(distinct x) from unnest(p_item_ids) as x)
     or cardinality(p_item_ids) <> (
       select count(*) from public.service_shop_portfolio p where p.dealership_id = p_dealership_id
     )
     or exists (
       select 1 from unnest(p_item_ids) as x
       where not exists (
         select 1 from public.service_shop_portfolio p where p.id = x and p.dealership_id = p_dealership_id
       )
     )
  then
    raise exception 'List every item of this portfolio exactly once.' using errcode = '22023';
  end if;
  update public.service_shop_portfolio p set position = o.ord - 1
  from unnest(p_item_ids) with ordinality as o(id, ord)
  where p.id = o.id and p.dealership_id = p_dealership_id;
end;
$$;

-- Takes one item out of a portfolio and returns it, so that whoever asked can delete its files. The
-- items behind it move up (private.service_shop_portfolio_close_gaps). Returns nothing when the item
-- is already gone.
create function public.remove_shop_portfolio_item(p_item_id uuid)
returns setof public.service_shop_portfolio
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_dealership_id uuid;
begin
  select p.dealership_id into v_dealership_id
  from public.service_shop_portfolio p where p.id = p_item_id;
  if not found then
    return;
  end if;
  perform 1 from public.service_shops s where s.dealership_id = v_dealership_id for no key update;
  if not found then
    raise exception 'Shop not found' using errcode = 'P0002';
  end if;
  -- Still there after the wait? Someone else on the team may have just removed it.
  return query
    delete from public.service_shop_portfolio p where p.id = p_item_id returning p.*;
end;
$$;

revoke all on function public.add_shop_portfolio_photos(uuid, text[], integer[], integer[]) from public, anon;
revoke all on function public.add_shop_portfolio_video(uuid, text, text, integer, integer, numeric) from public, anon;
revoke all on function public.reorder_shop_portfolio(uuid, uuid[]) from public, anon;
revoke all on function public.remove_shop_portfolio_item(uuid) from public, anon;
grant execute on function public.add_shop_portfolio_photos(uuid, text[], integer[], integer[]) to authenticated;
grant execute on function public.add_shop_portfolio_video(uuid, text, text, integer, integer, numeric) to authenticated;
grant execute on function public.reorder_shop_portfolio(uuid, uuid[]) to authenticated;
grant execute on function public.remove_shop_portfolio_item(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- Reserve an upload slot. Unchanged, except the two portfolio buckets: the owner and admins of an
-- approved shop upload to its folder, a photo or poster counted as a photo and a video as a reel. Videos
-- may now go to shop-videos as well as reels, and shop-videos takes videos only.
-- ---------------------------------------------------------------------------
create or replace function public.reserve_upload(p_bucket text, p_target_id uuid, p_content_type text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ext text := case p_content_type
    when 'image/jpeg' then 'jpg' when 'image/png' then 'png' when 'image/webp' then 'webp'
    when 'video/mp4' then 'mp4' when 'video/quicktime' then 'mov' when 'video/webm' then 'webm'
    when 'application/pdf' then 'pdf' end;
  v_video boolean := p_content_type like 'video/%';
begin
  if auth.uid() is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;
  if v_ext is null then
    raise exception 'Unsupported file type' using errcode = '22023';
  end if;

  -- Videos only ever go to the reels bucket or a shop's portfolio; posters for reels are images in the
  -- same bucket, posters for a portfolio's videos are in shop-photos.
  if v_video and p_bucket not in ('reels', 'shop-videos') then
    raise exception 'Unsupported file type' using errcode = '22023';
  end if;
  -- PDFs only ever go to the private documents bucket.
  if v_ext = 'pdf' and p_bucket <> 'dealer-documents' then
    raise exception 'Unsupported file type' using errcode = '22023';
  end if;
  -- A portfolio's video bucket holds nothing but videos.
  if p_bucket = 'shop-videos' and not v_video then
    raise exception 'Unsupported file type' using errcode = '22023';
  end if;

  if p_bucket = 'reels' and p_target_id = auth.uid() then
    perform private.enforce_rate_limit(case when v_video then 'reel_upload' else 'photo_upload' end);
  elsif p_bucket = 'listing-photos' and private.can_manage_listing(p_target_id) then
    perform private.enforce_rate_limit('photo_upload');
  elsif p_bucket = 'post-photos' and p_target_id = auth.uid() then
    perform private.enforce_rate_limit('photo_upload');
  elsif p_bucket = 'avatars' and p_target_id = auth.uid() then
    perform private.enforce_rate_limit('profile_image_upload');
  elsif p_bucket = 'dealership-logos' and private.can_act_for_business(p_target_id, 'admin') then
    perform private.enforce_rate_limit('profile_image_upload');
  elsif p_bucket = 'dealer-documents' and private.can_add_dealer_documents(p_target_id) then
    perform private.enforce_rate_limit('document_upload');
  elsif p_bucket = 'shop-photos' and private.can_act_for_service_shop(p_target_id, 'admin') then
    perform private.enforce_rate_limit('photo_upload');
  elsif p_bucket = 'shop-videos' and private.can_act_for_service_shop(p_target_id, 'admin') then
    perform private.enforce_rate_limit('reel_upload');
  else
    raise exception 'Not allowed to upload here' using errcode = '42501';
  end if;

  return p_target_id::text || '/' || gen_random_uuid()::text || '.' || v_ext;
end;
$$;
