-- The nightly backup of photos, videos and 3D models (Mahdy, 2026-12-25) asks the database which files
-- something on Carza uses: those are saved, one nothing uses anymore leaves the backup in time, and one
-- that is used but gone from storage can be put back. What Carza has taken down (it is held in
-- `removed-content`) isn't in use, even where a page still points to it, so it is never put back; and a
-- business's papers (`dealer-documents`) are left out: neither is backed up.
--
-- A new column that holds a file belongs here too; a database test says so.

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
    union select 'listing-photos/' || storage_path from public.listing_photos
    union select 'part-photos/' || storage_path from public.part_offer_photos
    union select case kind when 'video' then 'shop-videos/' else 'shop-photos/' end || storage_path
      from public.service_shop_portfolio
    union select 'shop-photos/' || poster_path from public.service_shop_portfolio
    union select 'dealership-logos/' || unnest(array[logo_path, cover_path]) from public.dealerships
    union select 'dealership-logos/' || unnest(array[logo_path, cover_path]) from public.service_shops
    union select 'dealership-logos/' || unnest(array[logo_path, cover_path]) from public.parts_shops
  )
  select used.file, (stored.metadata ->> 'size')::bigint, stored.metadata ->> 'mimetype'
  from used
  left join storage.objects stored
    on stored.bucket_id = split_part(used.file, '/', 1)
    and stored.name = substr(used.file, strpos(used.file, '/') + 1)
  where used.file is not null
    -- Held as "<request or report id>/<file>".
    and not exists (
      select from storage.objects held
      where held.bucket_id = 'removed-content'
        and substr(held.name, strpos(held.name, '/') + 1) = used.file
    );
$$;

comment on function public.files_in_use() is
  'Every file something on Carza uses, as "<bucket>/<path>", for the backup. bytes and type are null for one that is not in storage. For the server''s own key only.';

revoke all on function public.files_in_use() from public, anon, authenticated;
grant execute on function public.files_in_use() to service_role;
