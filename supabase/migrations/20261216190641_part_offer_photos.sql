-- Sellers' photos on parts (the owner, 2026-12-16: "photos come from the sellers", and, asked how:
-- up to 4 photos per part per seller, shown on the part's screen for the seller whose price leads,
-- shown right away because Carza has already approved the business, and Carza can take one down).
--
-- An approved parts business adds photos to a part it has a price on. The photos belong to that
-- price: they are seen exactly when it is, and go when it goes.
--
-- Purely additive: one new bucket, one new table with its trigger, two new functions for the app to
-- call, one more rate limit, and public.reserve_upload learning the bucket. Nothing the live app
-- calls changes what it does.

-- ---------------------------------------------------------------------------
-- Storage: part-photos/{dealership_id}/{uuid}.{ext}
-- ---------------------------------------------------------------------------
-- A bucket of its own, so that its size and type limits do the work (10 MB, images only) and its
-- rules are the parts team's, not the service shop's (shop-photos).
--
-- As for every bucket: NO direct client uploads. Files arrive only through public.reserve_upload()
-- and a signed upload URL made by the server for exactly that path.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values
  ('part-photos', 'part-photos', true, 10485760, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

-- (Who sees and deletes the files is below, after the table their rule looks at.)

-- ---------------------------------------------------------------------------
-- part_offer_photos
-- ---------------------------------------------------------------------------
create table public.part_offer_photos (
  -- Ever-growing, so photos added together keep the order they were picked in.
  id bigint generated always as identity primary key,
  -- The price the photos belong to (a shop's price on a part: part_offers). They go with it.
  dealership_id uuid not null,
  part_id smallint not null,
  -- In part-photos, under the business's own folder.
  storage_path text not null unique,
  -- The order members see them in: lowest first, then the oldest. The first is the one shown where
  -- there is room for one.
  position integer not null default 0 check (position >= 0),
  created_at timestamptz not null default now(),
  constraint part_offer_photos_offer_fkey foreign key (dealership_id, part_id)
    references public.part_offers (dealership_id, part_id) on delete cascade,
  constraint part_offer_photos_path_fits check (
    storage_path ~ ('^' || dealership_id::text || '/[0-9a-f-]{36}\.(jpg|png|webp)$')
  )
);

-- A price's photos, in order: what every screen asks for.
create index part_offer_photos_offer_idx
  on public.part_offer_photos (dealership_id, part_id, position, id);

alter table public.part_offer_photos enable row level security;

-- Nobody writes a row directly: photos are added and put in order through the two functions below,
-- which hold the cap of 4. Removing one is a plain delete.
revoke all on public.part_offer_photos from anon, authenticated;
grant select on public.part_offer_photos to anon, authenticated;
grant delete on public.part_offer_photos to authenticated;

-- A photo is seen exactly when its price is: the select policy on part_offers decides (a listed
-- shop's price by everyone, any other by the shop's own team and by Carza). So a paused or suspended
-- shop's photos leave with its prices, and come back with them.
create policy "Part photos are seen with their price" on public.part_offer_photos
  for select to anon, authenticated
  using (
    exists (
      select 1 from public.part_offers o
      where o.dealership_id = part_offer_photos.dealership_id
        and o.part_id = part_offer_photos.part_id
    )
  );
-- Anyone on the team of an approved parts shop, as for its prices.
create policy "Team of an approved parts shop removes photos" on public.part_offer_photos
  for delete to authenticated
  using (private.can_act_for_parts_shop(dealership_id));
-- Carza takes one photo down without taking the price or the shop down. Removing only, and never for
-- a business the admin belongs to, as with a price ("Carza removes an offer").
create policy "Carza removes a part photo" on public.part_offer_photos
  for delete to authenticated
  using ((select private.is_admin()) and not private.is_dealership_member(dealership_id));

-- ---------------------------------------------------------------------------
-- The files
-- ---------------------------------------------------------------------------
-- Seeing the files (needed for a delete to find them) asks for membership; deleting them, for the
-- team of an approved parts shop, as for its prices. Carza sees any and deletes them too: taking a
-- photo down has to take its file out of public reach. Never for a business the admin belongs to,
-- as with the photo's row above.
--
-- And only a file no photo points to any more. A photo comes off a part by removing its row, which
-- goes on the business's record; its file goes after it. So nobody empties a photo from under its
-- row, unrecorded, and nothing deletes the file of a photo that is still on a part.
create policy "Parts teams and Carza see part photo files" on storage.objects
  for select to authenticated
  using (
    bucket_id = 'part-photos'
    and (
      private.is_dealership_member(private.try_uuid((storage.foldername(name))[1]))
      or (select private.is_admin())
    )
  );
create policy "Parts teams and Carza delete part photo files" on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'part-photos'
    and (
      private.can_act_for_parts_shop(private.try_uuid((storage.foldername(name))[1]))
      or (
        (select private.is_admin())
        and not private.is_dealership_member(private.try_uuid((storage.foldername(name))[1]))
      )
    )
    and not exists (
      select 1 from public.part_offer_photos p where p.storage_path = objects.name
    )
  );

-- ---------------------------------------------------------------------------
-- The allowance and the record
-- ---------------------------------------------------------------------------
-- Adding and ordering are counted per shop, not per person, like changes to a portfolio. A removal
-- is never counted: the allowance never stops a shop taking something down.
insert into private.rate_limit_buckets (bucket, max_count, window_seconds) values
  ('part_photo_update', 120, 3600),
  ('part_photo_update', 600, 86400);

-- A photo removed is on the business's record, and the record says so when it was Carza. Not when
-- the price itself is going (its photos go with it, and the price's own line says it went), and so
-- not when the whole shop is.
create function private.part_offer_photos_removed()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_offer uuid;
  v_part text;
begin
  select o.id into v_offer from public.part_offers o
  where o.dealership_id = old.dealership_id and o.part_id = old.part_id;
  if v_offer is null then
    return null;
  end if;
  select p.brand || ' ' || p.name into v_part from public.parts p where p.id = old.part_id;
  perform private.audit(
    old.dealership_id,
    'part_offer.photo_removed',
    'part_offer', v_offer,
    case when private.is_admin() and not private.is_dealership_member(old.dealership_id)
      then 'Photo removed by Carza for ' else 'Photo removed for ' end
      || coalesce(v_part, 'a part no longer in the catalog'),
    null,
    jsonb_build_object('part_id', old.part_id, 'storage_path', old.storage_path)
  );
  return null;
end;
$$;

revoke all on function private.part_offer_photos_removed() from public, anon, authenticated;

create trigger part_offer_photos_removed
  after delete on public.part_offer_photos
  for each row execute function private.part_offer_photos_removed();

-- ---------------------------------------------------------------------------
-- Adding photos and putting them in order
-- ---------------------------------------------------------------------------
-- Both check the caller themselves (definer rights: the table takes no direct insert or update) and
-- take the lock on the price's row before anything else, so two people changing one price's photos
-- at the same moment wait for each other and the cap of 4 holds. It is the lock an ordinary update
-- takes (no key update), so nothing that merely points at the price waits for it.

-- Adds photos that were just uploaded to the business's folder of part-photos, after the ones the
-- price already has. All or nothing.
create function public.add_part_offer_photos(
  p_dealership_id uuid,
  p_part_id smallint,
  p_paths text[]
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_offer uuid;
  v_have integer;
  v_last integer;
  v_added integer := cardinality(p_paths);
  v_part text;
begin
  if not private.can_act_for_parts_shop(p_dealership_id) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if p_paths is null or v_added not between 1 and 4 then
    raise exception 'Add between 1 and 4 photos at a time.' using errcode = '22023';
  end if;
  select o.id into v_offer from public.part_offers o
  where o.dealership_id = p_dealership_id and o.part_id = p_part_id
  for no key update;
  if v_offer is null then
    raise exception 'Set a price on this part first.' using errcode = 'P0002';
  end if;
  perform private.enforce_rate_limit('part_photo_update', p_dealership_id);

  select count(*), coalesce(max(p.position), -1) into v_have, v_last
  from public.part_offer_photos p
  where p.dealership_id = p_dealership_id and p.part_id = p_part_id;
  if v_have + v_added > 4 then
    raise exception 'A part can have up to 4 photos.' using errcode = 'CZ409';
  end if;
  -- Only files that really are in this business's own folder of the bucket, which holds nothing but
  -- images of up to 10 MB. One answer for "not there" and "not yours", so nobody learns from it what
  -- is in another business's folder. (The table's own check holds the folder and the name too.)
  if exists (
    select 1 from unnest(p_paths) as x(path)
    where left(x.path, 37) is distinct from p_dealership_id::text || '/'
      or not exists (
        select 1 from storage.objects f where f.bucket_id = 'part-photos' and f.name = x.path
      )
  ) then
    raise exception 'That upload could not be found.' using errcode = '22023';
  end if;

  insert into public.part_offer_photos (dealership_id, part_id, storage_path, position)
  select p_dealership_id, p_part_id, x.path, v_last + x.ord::integer
  from unnest(p_paths) with ordinality as x(path, ord)
  order by x.ord;

  select p.brand || ' ' || p.name into v_part from public.parts p where p.id = p_part_id;
  perform private.audit(
    p_dealership_id,
    'part_offer.photos_added',
    'part_offer', v_offer,
    'Photos added for ' || coalesce(v_part, 'a part no longer in the catalog'),
    case v_added when 1 then '1 photo' else v_added || ' photos' end,
    jsonb_build_object('part_id', p_part_id, 'photos', v_added)
  );
end;
$$;

-- Puts a price's photos in a new order: every one of them, once, first to last.
create function public.reorder_part_offer_photos(
  p_dealership_id uuid,
  p_part_id smallint,
  p_photo_ids bigint[]
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_offer uuid;
  v_part text;
begin
  if not private.can_act_for_parts_shop(p_dealership_id) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  select o.id into v_offer from public.part_offers o
  where o.dealership_id = p_dealership_id and o.part_id = p_part_id
  for no key update;
  if v_offer is null then
    raise exception 'Price not found' using errcode = 'P0002';
  end if;
  -- The list has to be exactly what is there: someone else on the team may have changed it since.
  if p_photo_ids is null
     or cardinality(p_photo_ids) not between 1 and 4
     or (select count(distinct x.id) from unnest(p_photo_ids) as x(id)) <> cardinality(p_photo_ids)
     or cardinality(p_photo_ids) <> (
       select count(*) from public.part_offer_photos p
       where p.dealership_id = p_dealership_id and p.part_id = p_part_id
     )
     or exists (
       select 1 from unnest(p_photo_ids) as x(id)
       where not exists (
         select 1 from public.part_offer_photos p
         where p.id = x.id and p.dealership_id = p_dealership_id and p.part_id = p_part_id
       )
     )
  then
    raise exception 'The photos changed. Reload and try again.' using errcode = '22023';
  end if;
  perform private.enforce_rate_limit('part_photo_update', p_dealership_id);

  update public.part_offer_photos p set position = x.ord::integer - 1
  from unnest(p_photo_ids) with ordinality as x(id, ord)
  where p.id = x.id;

  select p.brand || ' ' || p.name into v_part from public.parts p where p.id = p_part_id;
  perform private.audit(
    p_dealership_id,
    'part_offer.photos_reordered',
    'part_offer', v_offer,
    'Photos reordered for ' || coalesce(v_part, 'a part no longer in the catalog'),
    null,
    jsonb_build_object('part_id', p_part_id)
  );
end;
$$;

revoke all on function public.add_part_offer_photos(uuid, smallint, text[]) from public, anon;
revoke all on function public.reorder_part_offer_photos(uuid, smallint, bigint[]) from public, anon;
grant execute on function public.add_part_offer_photos(uuid, smallint, text[]) to authenticated;
grant execute on function public.reorder_part_offer_photos(uuid, smallint, bigint[]) to authenticated;

-- ---------------------------------------------------------------------------
-- Reserve an upload slot. Unchanged, except the part-photos bucket: anyone on the team of an
-- approved parts shop uploads to the business's folder, counted as a photo.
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
  elsif p_bucket = 'part-photos' and private.can_act_for_parts_shop(p_target_id) then
    perform private.enforce_rate_limit('photo_upload');
  else
    raise exception 'Not allowed to upload here' using errcode = '42501';
  end if;

  return p_target_id::text || '/' || gen_random_uuid()::text || '.' || v_ext;
end;
$$;
