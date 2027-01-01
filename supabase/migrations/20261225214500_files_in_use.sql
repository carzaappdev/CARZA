-- The nightly backup of photos, videos and 3D models (Mahdy, 2026-12-25) asks the database which files
-- something on Carza uses: those are saved, one nothing uses anymore leaves the backup in time, and one
-- that is used but gone from storage can be put back. A business's papers (`dealer-documents`) are left
-- out, and so is what Carza has taken down, even where a page still points to it.
--
-- A new column that holds a file belongs in `files_in_use` too; a database test says so.

create function public.files_taken_down()
returns table (file text)
language sql
stable
security definer
set search_path = ''
as $$
  -- Held as "<report or request id>/<file>", and where a request took over what a report had held, as
  -- "<request id>/removed-content/<report id>/<file>".
  select distinct regexp_replace(name, '^[^/]+/(removed-content/[^/]+/)*', '')
  from storage.objects
  where bucket_id = 'removed-content';
$$;

comment on function public.files_taken_down() is
  'What Carza took down and holds in removed-content, as the "<bucket>/<path>" it had in public, for the backup. For the server''s own key only.';

create function public.files_in_use()
returns table (file text, bytes bigint, type text)
language sql
stable
security definer
set search_path = ''
as $$
  with used (file) as (
    select 'post-photos/' || (photo ->> 'path')
      from public.posts, jsonb_array_elements(photos) as photo
    union select 'post-photos/' || cover_path from public.events
    union select 'post-photos/' || unnest(photo_path || gallery_paths) from public.garage_cars
    union select 'post-photos/' || unnest(array[photo_front, photo_rear, photo_side, photo_top])
      from public.collection_vehicles
    union select 'vehicle-models/' || storage_path from public.collection_vehicle_models
    union select 'reels/' || unnest(array[video_path, poster_path]) from public.reels
    union select 'avatars/' || unnest(array[avatar_path, cover_path]) from public.profiles
    union select 'listing-photos/' || photo.storage_path
      from public.listing_photos photo join public.listings car on car.id = photo.listing_id
      where car.status <> 'removed' -- off Carza for good; its row stays as a record
    union select 'part-photos/' || storage_path from public.part_offer_photos
    union select case kind when 'video' then 'shop-videos/' else 'shop-photos/' end || storage_path
      from public.service_shop_portfolio
    union select 'shop-photos/' || poster_path from public.service_shop_portfolio
    union select 'dealership-logos/' || unnest(array[logo_path, cover_path]) from public.dealerships
    union select 'dealership-logos/' || unnest(array[logo_path, cover_path]) from public.service_shops
    union select 'dealership-logos/' || unnest(array[logo_path, cover_path]) from public.parts_shops
  )
  select used.file, (stored.metadata ->> 'size')::bigint,
    split_part(stored.metadata ->> 'mimetype', ';', 1)
  from used
  left join storage.objects stored
    on stored.bucket_id = split_part(used.file, '/', 1)
    and stored.name = substr(used.file, strpos(used.file, '/') + 1)
  where used.file is not null
    and not exists (select from public.files_taken_down() down where down.file = used.file);
$$;

comment on function public.files_in_use() is
  'Every file something on Carza uses, as "<bucket>/<path>", for the backup. bytes and type are null for one that is not in storage. For the server''s own key only.';

revoke all on function public.files_taken_down(), public.files_in_use()
  from public, anon, authenticated;
grant execute on function public.files_taken_down(), public.files_in_use() to service_role;
