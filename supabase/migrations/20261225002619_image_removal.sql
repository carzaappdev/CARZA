-- Image removal (Mahdy, 2026-12-25): anyone, with or without an account, can ask Carza to take down an
-- intimate image or video of them that was shared without their consent (the page /image-removal).
--
-- A request is private: nobody but Carza's admins reads one, and nothing about it says which member's post
-- it is about. Every admin is told at once, in the app, on their devices and by email (one an hour at most,
-- like the alerts about reports). An admin takes the image down and closes the request with what was done.
-- Purely additive: the app that is live today knows nothing about it, and leaves it alone.

create table public.removal_requests (
  id uuid primary key default gen_random_uuid(),
  -- Where the image is, in the person's own words: a link, or whose post or profile it is on.
  location text not null check (char_length(btrim(location)) between 1 and 2000),
  details text check (char_length(details) <= 2000),
  -- The person shown was under 18, says whoever asks, or the admin who closed it.
  minor boolean not null,
  -- Asked by someone acting for the person shown.
  for_someone_else boolean not null,
  -- Typed by whoever asks, as their signature.
  name text not null check (char_length(btrim(name)) between 1 and 120),
  email text not null check (
    email = lower(btrim(email))
    and char_length(email) <= 254
    and email ~ '^[^@[:space:][:cntrl:]]+@[^@[:space:][:cntrl:]]+\.[^@[:space:][:cntrl:]]{2,}$'
  ),
  -- A keyed hash of the sender's network address, only for the limit on one sender in a day. Never the
  -- address itself, and gone the night after that day.
  sender_hash text check (sender_hash ~ '^[0-9a-f]{64}$'),
  created_at timestamptz not null default now(),
  -- How Carza closed it. All empty while it is open.
  closed_at timestamptz,
  closed_by uuid references public.profiles (id) on delete set null,
  taken_down boolean,
  note text check (char_length(note) <= 1000),
  check ((closed_at is null) = (taken_down is null))
);
-- No statistics are kept on what people write here.
alter table public.removal_requests
  alter column location set statistics 0,
  alter column details set statistics 0,
  alter column name set statistics 0,
  alter column email set statistics 0,
  alter column note set statistics 0;
create index removal_requests_sender_idx on public.removal_requests (sender_hash, created_at);
create index removal_requests_closed_by_idx on public.removal_requests (closed_by);

alter table public.removal_requests enable row level security;
create policy "Removal requests are only for Carza" on public.removal_requests
  for select to authenticated using ((select private.is_admin()));
-- Written by the functions below, and by nothing else.
revoke all on public.removal_requests from anon, authenticated;
grant select (
  id, location, details, minor, for_someone_else, name, email, created_at, closed_at, closed_by, taken_down, note
) on public.removal_requests to authenticated;

-- Takes a request, and tells Carza's admins. For the server only: the limit (10 a day) goes by the sender's
-- network address, which nobody but the server knows.
create function public.request_image_removal(
  p_location text,
  p_details text,
  p_minor boolean,
  p_for_someone_else boolean,
  p_name text,
  p_email text,
  p_sender_hash text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  -- One sender at a time, so requests sent together can't all slip under the limit.
  perform pg_advisory_xact_lock(hashtext('image-removal:' || p_sender_hash));
  if (
    select count(*) from public.removal_requests r
    where r.sender_hash = p_sender_hash and r.created_at > now() - interval '1 day'
  ) >= 10 then
    raise exception 'Too many requests' using errcode = 'CZ429';
  end if;

  insert into public.removal_requests
    (location, details, minor, for_someone_else, name, email, sender_hash)
  values
    (btrim(p_location), nullif(btrim(p_details), ''), p_minor, p_for_someone_else, btrim(p_name),
     lower(btrim(p_email)), p_sender_hash)
  returning id into v_id;

  perform private.notify(p.id, 'removal_requested', '{}'::jsonb)
  from public.profiles p
  where p.role = 'admin';
  return v_id;
end;
$$;

-- An admin closes a request, once, with whether the image was taken down, what was done, and whether
-- the person shown looks under 18, which whoever asked may not have said.
create function public.close_removal_request(
  p_id uuid,
  p_taken_down boolean,
  p_note text,
  p_minor boolean
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not (select private.is_admin()) then
    raise exception 'Only Carza admins can do that' using errcode = '42501';
  end if;
  update public.removal_requests r
  set closed_at = now(), closed_by = (select auth.uid()), taken_down = p_taken_down,
      note = nullif(btrim(p_note), ''), minor = r.minor or p_minor
  where r.id = p_id and r.closed_at is null;
  if not found then
    raise exception 'That request isn’t open' using errcode = 'P0002';
  end if;
end;
$$;

-- Every file ("<bucket>/<path>") that goes when Carza takes down a post, a reel, an event or the pictures
-- of a profile (by its username): its own, and the photos of everything said under it, which is deleted
-- with it. Where a report took it down already, the files held for that report. Null where there is
-- nothing of any of these, and for anyone but Carza's admins.
create function public.files_of(p_kind text, p_id text)
returns text[]
language sql
stable
security definer
set search_path = ''
as $$
  with recursive asked (id) as (
    select case when p_kind <> 'profile' then p_id::uuid end
    where (select private.is_admin())
  ),
  said (id, photos) as (
    select p.id, p.photos
    from asked
    join public.posts p on (p_kind = 'post' and p.id = asked.id)
      or (p_kind = 'reel' and p.reel_id = asked.id)
      or (p_kind = 'event' and p.event_id = asked.id)
    union
    select p.id, p.photos
    from said
    join public.posts p on p.reply_to_id = said.id
  ),
  files (file) as (
    -- What is there has a row, with or without a file.
    select 'post-photos/' || (photo.value ->> 'path')
    from said
    left join lateral jsonb_array_elements(said.photos) as photo on true
    union all
    select 'post-photos/' || e.cover_path
    from asked
    join public.events e on p_kind = 'event' and e.id = asked.id
    union all
    select unnest(array['reels/' || r.video_path, 'reels/' || r.poster_path])
    from asked
    join public.reels r on p_kind = 'reel' and r.id = asked.id
    union all
    select unnest(array['avatars/' || pr.avatar_path, 'avatars/' || pr.cover_path])
    from asked
    join public.profiles pr on p_kind = 'profile' and pr.username = p_id
    where coalesce(pr.avatar_path, pr.cover_path) is not null
    union all
    select 'removed-content/' || o.name
    from asked
    join public.reports r on r.target_type::text = p_kind and r.target_id = asked.id
    join storage.objects o on o.bucket_id = 'removed-content' and starts_with(o.name, r.id || '/')
  )
  select coalesce(array_agg(file) filter (where file is not null), '{}')
  from files
  having count(*) > 0;
$$;

-- Where some files ("<bucket>/<path>") are on Carza, and every identical one in public, as addresses
-- without the host: of the post, reel, event or profile it is on, or else its own. `copy` says that only
-- copies are there. The files asked about come first, and one that isn't in public is left out itself.
-- For the server only.
create function public.places_of_files(p_files text[])
returns table (place text, copy boolean)
language sql
stable
security definer
set search_path = ''
as $$
  select
    coalesce(pages.page, '/storage/v1/object/public/' || o.bucket_id || '/' || o.name),
    bool_and(o.id <> f.id)
  from unnest(p_files) with ordinality as asked (file, nr)
  join storage.objects f
    on f.bucket_id = split_part(asked.file, '/', 1)
    and f.name = substr(asked.file, strpos(asked.file, '/') + 1)
  -- Identical: the same length and the same fingerprint. That of a file uploaded in parts (it has a dash)
  -- goes by the parts, and is another once the file has been moved, so there the length has to do.
  join storage.objects o
    on o.id = f.id
    or (
      o.metadata ->> 'size' = f.metadata ->> 'size'
      and (
        o.metadata ->> 'eTag' = f.metadata ->> 'eTag'
        or (o.metadata ->> 'eTag') || (f.metadata ->> 'eTag') like '%-%'
      )
      -- Not by a reel's cover: two videos that begin with the same plain frame have the same one.
      and not ('/' || asked.file like '%/reels/%' and f.metadata ->> 'mimetype' like 'image/%')
    )
  join storage.buckets b on b.id = o.bucket_id and b.public
  left join lateral (
    select '/p/' || p.id from public.posts p
    where o.bucket_id = 'post-photos'
      and p.photos @> jsonb_build_array(jsonb_build_object('path', o.name))
    union all
    select '/events/' || e.id from public.events e
    where o.bucket_id = 'post-photos' and e.cover_path = o.name
    union all
    select '/reels/' || r.id from public.reels r
    where o.bucket_id = 'reels' and o.name in (r.video_path, r.poster_path)
    union all
    select '/u/' || pr.username from public.profiles pr
    where o.bucket_id = 'avatars' and o.name in (pr.avatar_path, pr.cover_path)
    union all
    -- A video in a shop's portfolio and its cover, a still from it: neither goes without the other.
    select '/storage/v1/object/public/' || file
    from public.service_shop_portfolio s,
      unnest(array['shop-videos/' || s.storage_path, 'shop-photos/' || s.poster_path]) as file
    where s.poster_path is not null
      and o.bucket_id || '/' || o.name in ('shop-videos/' || s.storage_path, 'shop-photos/' || s.poster_path)
  ) as pages (page) on true
  group by 1
  order by 2, min(asked.nr);
$$;

-- The files held from what was taken down for a request, to delete once it is closed: Carza doesn't keep
-- an intimate image it was asked to remove. None where the person shown was under 18: that has to be
-- reported, and kept for the authorities. For the server only.
create function public.held_for_removal(p_id uuid)
returns setof text
language sql
stable
security definer
set search_path = ''
as $$
  select o.name
  from public.removal_requests r
  join storage.objects o on o.bucket_id = 'removed-content' and starts_with(o.name, r.id || '/')
  where r.id = p_id and not r.minor;
$$;

revoke all on function
  public.request_image_removal(text, text, boolean, boolean, text, text, text),
  public.close_removal_request(uuid, boolean, text, boolean),
  public.files_of(text, text),
  public.places_of_files(text[]),
  public.held_for_removal(uuid)
  from public, anon, authenticated;
grant execute on function
  public.request_image_removal(text, text, boolean, boolean, text, text, text),
  public.places_of_files(text[]),
  public.held_for_removal(uuid)
  to service_role;
grant execute on function
  public.close_removal_request(uuid, boolean, text, boolean),
  public.files_of(text, text)
  to authenticated;

-- Nothing looks at a sender's code after its day.
select cron.schedule(
  'prune-removal-senders',
  '31 4 * * *',
  $$update public.removal_requests set sender_hash = null
    where sender_hash is not null and created_at < now() - interval '1 day'$$
);

-- These alerts are emailed too. As it was (20261223224105_application_alerts.sql), with the new type.
create or replace function private.is_email_notification(p_type public.notification_type, p_data jsonb)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select p_type::text in (
      'dealership_verified', 'dealership_needs_info', 'dealership_rejected', 'dealership_suspended',
      'shop_approved', 'shop_needs_info', 'shop_declined', 'shop_suspended',
      'test_drive_requested', 'test_drive_confirmed', 'test_drive_declined', 'test_drive_cancelled',
      'offer_received', 'offer_accepted', 'offer_countered', 'offer_declined', 'offer_withdrawn',
      'report_received', 'application_received', 'removal_requested'
    )
    -- Messages: only a member's conversation with a business, never direct messages between members.
    or (p_type::text = 'new_message' and p_data ->> 'dealership_id' is not null);
$$;

-- One email an hour about these too, however many arrive together (email_log_report_hour_uniq).
create unique index email_log_removal_hour_uniq on public.email_log
  (to_address, date_trunc('hour', created_at at time zone 'utc'))
  where dedupe_key = 'removal_requested' and status in ('queued', 'sent', 'logged');
