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
  -- The person shown was under 18, says whoever asks.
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
  -- A keyed hash of the sender's network address, only for the limit on one sender. Never the address
  -- itself, and gone once the request is closed.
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
-- Written by the two functions below, and by nothing else.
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

-- An admin closes a request, once, with whether the image was taken down and what was done.
create function public.close_removal_request(p_id uuid, p_taken_down boolean, p_note text)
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
      note = nullif(btrim(p_note), ''), sender_hash = null
  where r.id = p_id and r.closed_at is null;
  if not found then
    raise exception 'That request isn’t open' using errcode = 'P0002';
  end if;
end;
$$;

-- A public file and its identical copies, wherever on Carza they are: storage keeps a fingerprint of
-- every file, and theirs is the same. Nothing for an address with no public file. For the server only.
create function public.identical_public_files(p_bucket text, p_path text)
returns table (bucket text, path text)
language sql
stable
security definer
set search_path = ''
as $$
  select o.bucket_id, o.name
  from storage.objects f
  join storage.objects o
    on o.id = f.id
    or (o.metadata ->> 'eTag' = f.metadata ->> 'eTag' and o.metadata ->> 'size' = f.metadata ->> 'size')
  join storage.buckets b on b.id = o.bucket_id and b.public
  where f.bucket_id = p_bucket and f.name = p_path;
$$;

revoke all on function
  public.request_image_removal(text, text, boolean, boolean, text, text, text),
  public.close_removal_request(uuid, boolean, text),
  public.identical_public_files(text, text)
  from public, anon, authenticated;
grant execute on function
  public.request_image_removal(text, text, boolean, boolean, text, text, text),
  public.identical_public_files(text, text)
  to service_role;
grant execute on function public.close_removal_request(uuid, boolean, text) to authenticated;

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
