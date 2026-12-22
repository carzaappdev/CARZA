-- Dealer access: a dealership is an application until Carza approves it.
--
-- * Creating an account, or applying, opens nothing. Dealer Tools work only for members of a dealership
--   Carza has approved (verification_status = 'verified'), and stop the moment it is suspended. Until now
--   a pending dealership's members could already work on drafts; private.can_act_for_dealership now says no.
-- * The application carries what Carza needs to check the business (legal name, dealer license and the
--   state that issued it, lot size, the authorized representative) in dealer_applications, which only the
--   dealership's owner and Carza admins can read. Supporting documents go to a private storage bucket.
-- * Only a Carza admin can decide, through review_dealer_application(), and never for a dealership they
--   belong to. Every decision is written to the audit log.
-- * dealership_audit_log is the durable record the rest of Dealer Tools writes to. Rows are added by
--   triggers and functions only, can't be edited by anyone, and can't be deleted through the API.
--
-- Additive, except: apply_for_dealership() and set_dealership_verification() can no longer be called
-- through the API (the new functions replace them; nothing deployed can reach the old ones, because the
-- dealer area answers 404 in production). They are dropped in a later migration.

-- ---------------------------------------------------------------------------
-- Who can act for a dealership: approved dealerships only.
-- ---------------------------------------------------------------------------
create or replace function private.can_act_for_dealership(
  p_dealership_id uuid,
  p_min_role public.dealer_role default 'staff'
)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.is_dealership_member(p_dealership_id, p_min_role)
    and private.is_verified_dealership(p_dealership_id);
$$;

-- The owner of an application that is still open (waiting for Carza, or sent back for more information).
create function private.can_edit_dealer_application(p_dealership_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.is_dealership_member(p_dealership_id, 'owner')
    and exists (
      select 1 from public.dealerships d
      where d.id = p_dealership_id and d.verification_status in ('pending', 'needs_info')
    );
$$;

-- The owner may add supporting documents at any time, except to a declined application.
create function private.can_add_dealer_documents(p_dealership_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.is_dealership_member(p_dealership_id, 'owner')
    and exists (
      select 1 from public.dealerships d
      where d.id = p_dealership_id and d.verification_status <> 'rejected'
    );
$$;

revoke all on function private.can_edit_dealer_application(uuid) from public;
revoke all on function private.can_add_dealer_documents(uuid) from public;
grant execute on function private.can_edit_dealer_application(uuid) to authenticated;
grant execute on function private.can_add_dealer_documents(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- Audit log
-- ---------------------------------------------------------------------------
create table public.dealership_audit_log (
  id bigint generated always as identity primary key,
  dealership_id uuid not null references public.dealerships (id) on delete cascade,
  -- No foreign keys on the actor or the entity: the record must outlive accounts, listings and offers,
  -- and nothing may ever have to rewrite it.
  actor_id uuid,
  -- Which Carza admin acted, for Carza's own accountability. Kept apart from actor_id and granted to
  -- no API role, so a dealership reading its own record can't learn who reviewed it.
  carza_actor_id uuid,
  -- member: someone at the dealership. carza: a Carza admin. buyer: a member of the public.
  -- system: the database itself (a trigger with nobody signed in).
  actor_kind text not null check (actor_kind in ('member', 'carza', 'buyer', 'system')),
  action text not null check (action ~ '^[a-z_]+\.[a-z_]+$' and char_length(action) <= 60),
  entity_type text not null check (
    entity_type in (
      'dealership', 'application', 'document', 'listing', 'sale', 'offer', 'lead', 'test_drive',
      'member', 'invitation'
    )
  ),
  entity_id uuid,
  summary text not null check (char_length(summary) between 1 and 200),
  detail text check (char_length(detail) <= 300),
  data jsonb not null default '{}'::jsonb,
  -- Carza's own notes on a dealership. Never shown to the dealership.
  internal boolean not null default false,
  created_at timestamptz not null default now()
);

create index dealership_audit_log_feed_idx on public.dealership_audit_log (dealership_id, id desc);
create index dealership_audit_log_entity_idx
  on public.dealership_audit_log (entity_type, entity_id, id desc);

create function private.audit_log_is_append_only()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'The audit log can''t be changed.' using errcode = '42501';
end;
$$;

create trigger dealership_audit_log_no_update
  before update on public.dealership_audit_log
  for each row execute function private.audit_log_is_append_only();

alter table public.dealership_audit_log enable row level security;

revoke all on public.dealership_audit_log from anon, authenticated;
-- Every column but carza_actor_id.
grant select (
  id, dealership_id, actor_id, actor_kind, action, entity_type, entity_id, summary, detail, data,
  internal, created_at
) on public.dealership_audit_log to authenticated;

-- Staff see what happened to cars, leads, offers and sales. Who was invited, promoted or removed, and
-- changes to the dealership itself, are for its admins and owner. Carza admins see everything.
-- No insert, update or delete policy: rows come from private.audit() only.
create policy "Members read their dealership's activity" on public.dealership_audit_log
  for select to authenticated
  using (
    (select private.is_admin())
    or (
      not internal
      and private.can_act_for_dealership(
        dealership_id,
        case
          when entity_type in ('dealership', 'application', 'document', 'member', 'invitation')
            then 'admin'::public.dealer_role
          else 'staff'::public.dealer_role
        end
      )
    )
  );

-- Adds one row. Called by triggers and by the functions below, never through the API.
create function private.audit(
  p_dealership_id uuid,
  p_action text,
  p_entity_type text,
  p_entity_id uuid,
  p_summary text,
  p_detail text default null,
  p_data jsonb default '{}'::jsonb,
  p_internal boolean default false
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_kind text;
begin
  if p_dealership_id is null then
    return;
  end if;
  v_kind := case
    when v_uid is null then 'system'
    when exists (
      select 1 from public.dealership_members m
      where m.dealership_id = p_dealership_id and m.user_id = v_uid
    ) then 'member'
    when private.is_admin() then 'carza'
    else 'buyer'
  end;
  insert into public.dealership_audit_log (
    dealership_id, actor_id, carza_actor_id, actor_kind, action, entity_type, entity_id, summary,
    detail, data, internal
  ) values (
    p_dealership_id,
    -- A Carza admin's own account is never put where the dealership can read it.
    case when v_kind = 'carza' then null else v_uid end,
    case when v_kind = 'carza' then v_uid end,
    v_kind,
    p_action, p_entity_type, p_entity_id, left(p_summary, 200), left(p_detail, 300),
    coalesce(p_data, '{}'::jsonb), p_internal
  );
end;
$$;

revoke all on function private.audit(uuid, text, text, uuid, text, text, jsonb, boolean) from public;

-- ---------------------------------------------------------------------------
-- The application
-- ---------------------------------------------------------------------------
-- Roughly how many vehicles the dealership can hold (not acreage). 'online' has no lot.
create type public.dealer_lot_size as enum ('1-10', '11-25', '26-50', '51-100', '101-250', '251+', 'online');

-- A website link is shown to the public only after Carza has looked at it.
alter table public.dealerships add column website_reviewed_at timestamptz;

create table public.dealer_applications (
  dealership_id uuid primary key references public.dealerships (id) on delete cascade,
  legal_name text not null check (
    char_length(btrim(legal_name)) between 2 and 100 and legal_name !~ '[[:cntrl:]]'
  ),
  -- The US state or territory that issued the dealer license. Formats differ by state, so the number
  -- itself is only length-checked; Carza verifies it against the documents.
  license_state text not null check (license_state ~ '^[A-Z]{2}$'),
  license_number text not null check (
    char_length(license_number) between 3 and 40
    and license_number = upper(btrim(license_number))
    and license_number !~ '[[:cntrl:]]'
  ),
  lot_size public.dealer_lot_size not null,
  representative_name text not null check (
    char_length(btrim(representative_name)) between 2 and 100 and representative_name !~ '[[:cntrl:]]'
  ),
  representative_title text not null check (
    char_length(btrim(representative_title)) between 2 and 80 and representative_title !~ '[[:cntrl:]]'
  ),
  -- When the representative confirmed they are authorized to apply and that the details are true.
  acknowledged_at timestamptz not null default now(),
  -- What Carza last told the applicant: what is missing, or why the answer was no. Shown to them.
  review_message text check (char_length(review_message) <= 1000),
  -- What the applicant wrote back when sending the application in again.
  applicant_note text check (char_length(applicant_note) <= 1000),
  submitted_at timestamptz not null default now(),
  -- When Carza first approved this dealership. Reinstating a suspension needs it: only a dealership
  -- that was once approved can be put back.
  approved_at timestamptz,
  reviewed_at timestamptz,
  -- Which Carza admin last decided. Not granted to API roles (see below): Carza's record, not theirs.
  reviewed_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index dealer_applications_license_idx
  on public.dealer_applications (license_state, license_number);
create index dealer_applications_reviewed_by_idx on public.dealer_applications (reviewed_by);

create trigger dealer_applications_set_updated_at
  before update on public.dealer_applications
  for each row execute function private.set_updated_at();

alter table public.dealer_applications enable row level security;

revoke all on public.dealer_applications from anon, authenticated;
-- Every column but reviewed_by.
grant select (
  dealership_id, legal_name, license_state, license_number, lot_size, representative_name,
  representative_title, acknowledged_at, review_message, applicant_note, submitted_at, approved_at,
  reviewed_at, created_at, updated_at
) on public.dealer_applications to authenticated;

-- The owner and Carza only. Other staff see just the dealership's status.
-- No write policies: submit_dealer_application(), update_dealer_application() and
-- review_dealer_application() are the only ways in.
create policy "Owners and Carza read the application" on public.dealer_applications
  for select to authenticated
  using (
    private.is_dealership_member(dealership_id, 'owner') or (select private.is_admin())
  );

insert into private.rate_limit_buckets (bucket, max_count, window_seconds) values
  ('dealer_application_update', 20, 86400),
  ('document_upload', 30, 86400);

-- Applies for a dealership. The applicant becomes its owner, and it waits (pending, private, unable to
-- use Dealer Tools) until Carza decides. Returns the new dealership's id.
create function public.submit_dealer_application(
  p_legal_name text,
  p_license_state text,
  p_license_number text,
  p_lot_size public.dealer_lot_size,
  p_representative_name text,
  p_representative_title text,
  p_address_line1 text,
  p_city text,
  p_region text,
  p_postal_code text,
  p_lat double precision,
  p_lng double precision,
  p_timezone text,
  p_phone text,
  p_email text,
  p_name text default null,
  p_address_line2 text default null,
  p_website text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_name text := coalesce(nullif(btrim(p_name), ''), btrim(p_legal_name));
  v_license text := upper(btrim(p_license_number));
  v_base text;
  v_slug text;
  v_id uuid;
begin
  if v_uid is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;
  -- The business email is how Carza reaches the applicant, so the account's own address must be real.
  if not exists (select 1 from auth.users u where u.id = v_uid and u.email_confirmed_at is not null) then
    raise exception 'Confirm your email address first.' using errcode = '42501';
  end if;
  perform private.enforce_rate_limit('dealer_apply');

  if nullif(btrim(p_phone), '') is null or nullif(btrim(p_email), '') is null then
    raise exception 'A business phone and email are required.' using errcode = '22023';
  end if;
  if p_lat not between -90 and 90 or p_lng not between -180 and 180 then
    raise exception 'Invalid location' using errcode = '22023';
  end if;

  if exists (
    select 1 from public.dealerships d
    join public.dealership_members m on m.dealership_id = d.id
    where m.user_id = v_uid and m.role = 'owner'
      and d.verification_status in ('pending', 'needs_info')
  ) then
    raise exception 'You already have a dealership application in review.' using errcode = 'P0001';
  end if;

  -- One live application per dealer license. The lock makes two at the same moment take turns.
  perform pg_advisory_xact_lock(hashtext('dealer_license:' || p_license_state || ':' || v_license));
  if exists (
    select 1 from public.dealer_applications a
    join public.dealerships d on d.id = a.dealership_id
    where a.license_state = p_license_state and a.license_number = v_license
      and d.verification_status <> 'rejected'
  ) then
    raise exception 'A dealership with this license has already applied. Contact Carza if that''s a mistake.'
      using errcode = 'P0001';
  end if;

  v_base := left(private.slugify(v_name), 50);
  if char_length(v_base) < 3 then
    v_base := 'dealer';
  end if;
  v_slug := v_base;
  while exists (select 1 from public.dealerships where slug = v_slug) loop
    v_slug := v_base || '-' || substr(md5(random()::text), 1, 4);
  end loop;

  insert into public.dealerships (
    slug, name, phone, email, website, address_line1, address_line2, city, region, postal_code,
    location, timezone, created_by
  ) values (
    v_slug, v_name, btrim(p_phone), lower(btrim(p_email)), nullif(btrim(p_website), ''),
    btrim(p_address_line1), nullif(btrim(p_address_line2), ''), p_city, p_region, p_postal_code,
    extensions.st_setsrid(extensions.st_makepoint(p_lng, p_lat), 4326)::extensions.geography,
    p_timezone, v_uid
  ) returning id into v_id;

  insert into public.dealership_members (dealership_id, user_id, role) values (v_id, v_uid, 'owner');

  insert into public.dealer_applications (
    dealership_id, legal_name, license_state, license_number, lot_size, representative_name,
    representative_title
  ) values (
    v_id, btrim(p_legal_name), p_license_state, v_license, p_lot_size, btrim(p_representative_name),
    btrim(p_representative_title)
  );

  perform private.audit(v_id, 'application.submitted', 'application', v_id, 'Application submitted', v_name);
  return v_id;
end;
$$;

-- Corrects an application that is still open and sends it back to Carza. The owner only.
create function public.update_dealer_application(
  p_dealership_id uuid,
  p_legal_name text,
  p_license_state text,
  p_license_number text,
  p_lot_size public.dealer_lot_size,
  p_representative_name text,
  p_representative_title text,
  p_address_line1 text,
  p_city text,
  p_region text,
  p_postal_code text,
  p_lat double precision,
  p_lng double precision,
  p_timezone text,
  p_phone text,
  p_email text,
  p_name text default null,
  p_address_line2 text default null,
  p_website text default null,
  p_note text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_status public.verification_status;
  v_name text := coalesce(nullif(btrim(p_name), ''), btrim(p_legal_name));
  v_license text := upper(btrim(p_license_number));
  v_website text := nullif(btrim(p_website), '');
begin
  -- Same answer whether the dealership doesn't exist, isn't theirs, or is no longer open.
  select d.verification_status into v_status
  from public.dealerships d where d.id = p_dealership_id for update;
  if v_status is null or not private.can_edit_dealer_application(p_dealership_id) then
    raise exception 'This application can''t be changed.' using errcode = '42501';
  end if;
  perform private.enforce_rate_limit('dealer_application_update');

  if nullif(btrim(p_phone), '') is null or nullif(btrim(p_email), '') is null then
    raise exception 'A business phone and email are required.' using errcode = '22023';
  end if;
  if p_lat not between -90 and 90 or p_lng not between -180 and 180 then
    raise exception 'Invalid location' using errcode = '22023';
  end if;

  perform pg_advisory_xact_lock(hashtext('dealer_license:' || p_license_state || ':' || v_license));
  if exists (
    select 1 from public.dealer_applications a
    join public.dealerships d on d.id = a.dealership_id
    where a.license_state = p_license_state and a.license_number = v_license
      and a.dealership_id <> p_dealership_id and d.verification_status <> 'rejected'
  ) then
    raise exception 'A dealership with this license has already applied. Contact Carza if that''s a mistake.'
      using errcode = 'P0001';
  end if;

  update public.dealerships set
    name = v_name,
    phone = btrim(p_phone),
    email = lower(btrim(p_email)),
    website = v_website,
    address_line1 = btrim(p_address_line1),
    address_line2 = nullif(btrim(p_address_line2), ''),
    city = p_city,
    region = p_region,
    postal_code = p_postal_code,
    location = extensions.st_setsrid(extensions.st_makepoint(p_lng, p_lat), 4326)::extensions.geography,
    timezone = p_timezone,
    verification_status = 'pending'
  where id = p_dealership_id;

  update public.dealer_applications set
    legal_name = btrim(p_legal_name),
    license_state = p_license_state,
    license_number = v_license,
    lot_size = p_lot_size,
    representative_name = btrim(p_representative_name),
    representative_title = btrim(p_representative_title),
    applicant_note = nullif(btrim(p_note), ''),
    submitted_at = now()
  where dealership_id = p_dealership_id;

  perform private.audit(
    p_dealership_id,
    case when v_status = 'needs_info' then 'application.resubmitted' else 'application.updated' end,
    'application', p_dealership_id,
    case when v_status = 'needs_info' then 'Application sent back to Carza' else 'Application updated' end,
    nullif(btrim(p_note), '')
  );
end;
$$;

-- Carza's decision on a dealership. Admins only, and never for a dealership they belong to.
--   approve       pending | needs_info -> verified   (needs a confirmed email and at least one document)
--   request_info  pending -> needs_info              (message required: what is missing)
--   decline       pending | needs_info -> rejected   (message required: why)
--   suspend       verified -> suspended              (message required: why; Dealer Tools close at once)
--   reinstate     suspended -> verified
--   reopen        rejected -> pending                (an appeal Carza accepted)
--   review_website  verified, unchanged              (the website link may be shown to the public again)
-- p_message is shown to the dealership. p_internal_note is kept for Carza only.
--
-- p_seen_version is what dealer_review_version() returned when the reviewer's screen was drawn. The
-- applicant can edit an open application and add or remove documents at any moment, so the decision
-- is refused if anything has changed since: Carza only ever decides on what it actually saw.

-- A fingerprint of everything a reviewer looks at: the dealership's row, its application and which
-- documents are attached.
-- (plpgsql, so it can be defined here, before the documents table further down exists.)
create function private.dealer_application_version(p_dealership_id uuid)
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  return md5(
    coalesce((select to_jsonb(d)::text from public.dealerships d where d.id = p_dealership_id), '')
    || coalesce((
      select to_jsonb(a)::text from public.dealer_applications a where a.dealership_id = p_dealership_id
    ), '')
    || coalesce((
      select string_agg(doc.id::text || ':' || doc.storage_path, ',' order by doc.id)
      from public.dealer_documents doc where doc.dealership_id = p_dealership_id
    ), '')
  );
end;
$$;

revoke all on function private.dealer_application_version(uuid) from public;

-- The fingerprint, for the review screen. Carza admins only.
create function public.dealer_review_version(p_dealership_id uuid)
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not private.is_admin() then
    raise exception 'Only Carza admins can review dealerships' using errcode = '42501';
  end if;
  return private.dealer_application_version(p_dealership_id);
end;
$$;

revoke all on function public.dealer_review_version(uuid) from public, anon;
grant execute on function public.dealer_review_version(uuid) to authenticated;

create function public.review_dealer_application(
  p_dealership_id uuid,
  p_action text,
  p_seen_version text,
  p_message text default null,
  p_internal_note text default null
)
returns public.verification_status
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_old public.verification_status;
  v_new public.verification_status;
  v_name text;
  v_message text := nullif(btrim(p_message), '');
  v_note text := nullif(btrim(p_internal_note), '');
begin
  if not private.is_admin() then
    raise exception 'Only Carza admins can review dealerships' using errcode = '42501';
  end if;
  if exists (
    select 1 from public.dealership_members m
    where m.dealership_id = p_dealership_id and m.user_id = auth.uid()
  ) then
    raise exception 'You can''t review a dealership you belong to.' using errcode = '42501';
  end if;
  if char_length(v_message) > 1000 or char_length(v_note) > 1000 then
    raise exception 'Keep messages under 1,000 characters.' using errcode = '22023';
  end if;

  -- The lock makes two reviewers take turns, so a stale screen can't undo a newer decision.
  select d.verification_status, d.name into v_old, v_name
  from public.dealerships d where d.id = p_dealership_id for update;
  if v_old is null then
    raise exception 'Dealership not found' using errcode = 'P0002';
  end if;
  -- Read after the lock: an edit that got in first is seen here, and one that comes later waits.
  if p_seen_version is distinct from private.dealer_application_version(p_dealership_id) then
    raise exception 'This dealership''s details changed while you were reviewing. Look again before deciding.'
      using errcode = 'P0001';
  end if;

  v_new := case
    when p_action = 'approve' and v_old in ('pending', 'needs_info') then 'verified'
    when p_action = 'request_info' and v_old = 'pending' then 'needs_info'
    when p_action = 'decline' and v_old in ('pending', 'needs_info') then 'rejected'
    when p_action = 'suspend' and v_old = 'verified' then 'suspended'
    when p_action = 'reinstate' and v_old = 'suspended' then 'verified'
    when p_action = 'reopen' and v_old = 'rejected' then 'pending'
    when p_action = 'review_website' and v_old = 'verified' then 'verified'
  end;
  if v_new is null then
    raise exception 'That isn''t possible for a dealership that is %.', replace(v_old::text, '_', ' ')
      using errcode = 'P0001';
  end if;
  if p_action in ('request_info', 'decline', 'suspend') and v_message is null then
    raise exception 'Say why, so the dealership knows what to do next.' using errcode = '22023';
  end if;
  -- Only a dealership Carza once approved can be put back. (A suspension can also come from the last
  -- owner's account being deleted; that must never turn an unreviewed application into an approved one.)
  if p_action = 'reinstate' and not exists (
    select 1 from public.dealer_applications a
    where a.dealership_id = p_dealership_id and a.approved_at is not null
  ) then
    raise exception 'This dealership was never approved. Review its application instead.'
      using errcode = 'P0001';
  end if;

  if p_action = 'approve' then
    if not exists (
      select 1 from public.dealership_members m
      join auth.users u on u.id = m.user_id
      where m.dealership_id = p_dealership_id and m.role = 'owner' and u.email_confirmed_at is not null
    ) then
      raise exception 'The applicant hasn''t confirmed their email address yet.' using errcode = 'P0001';
    end if;
    if not exists (select 1 from public.dealer_documents d where d.dealership_id = p_dealership_id) then
      raise exception 'There are no verification documents on this application yet.' using errcode = 'P0001';
    end if;
  end if;

  update public.dealerships set
    verification_status = v_new,
    -- Approving covers the website as it stands. A later change needs another look.
    website_reviewed_at = case
      when p_action in ('approve', 'review_website') and website is not null then now()
      else website_reviewed_at
    end
  where id = p_dealership_id;

  if p_action = 'review_website' then
    perform private.audit(
      p_dealership_id, 'dealership.website_reviewed', 'dealership', p_dealership_id,
      'Website reviewed by Carza'
    );
    return v_new;
  end if;

  update public.dealer_applications set
    review_message = case when p_action in ('request_info', 'decline', 'suspend') then v_message end,
    approved_at = case when p_action = 'approve' then coalesce(approved_at, now()) else approved_at end,
    reviewed_at = now(),
    reviewed_by = auth.uid()
  where dealership_id = p_dealership_id;

  perform private.audit(
    p_dealership_id,
    case p_action
      when 'approve' then 'application.approved'
      when 'request_info' then 'application.info_requested'
      when 'decline' then 'application.declined'
      when 'suspend' then 'dealership.suspended'
      when 'reinstate' then 'dealership.reinstated'
      else 'application.reopened'
    end,
    case when p_action in ('suspend', 'reinstate') then 'dealership' else 'application' end,
    p_dealership_id,
    case p_action
      when 'approve' then 'Approved by Carza'
      when 'request_info' then 'Carza asked for more information'
      when 'decline' then 'Declined by Carza'
      when 'suspend' then 'Suspended by Carza'
      when 'reinstate' then 'Reinstated by Carza'
      else 'Application reopened by Carza'
    end,
    v_message,
    jsonb_build_object('from', v_old, 'to', v_new)
  );
  if v_note is not null then
    perform private.audit(
      p_dealership_id, 'application.note', 'application', p_dealership_id, 'Carza review note', v_note,
      jsonb_build_object('decision', p_action), true
    );
  end if;
  return v_new;
end;
$$;

-- Who to contact about an application, and whether they confirmed their email. Admins only: the
-- account's email address is not readable any other way.
create function public.admin_dealership_owner(p_dealership_id uuid)
returns table (user_id uuid, display_name text, username text, email text, email_confirmed boolean)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not private.is_admin() then
    raise exception 'Only Carza admins can see this' using errcode = '42501';
  end if;
  return query
    select m.user_id, p.display_name, p.username, u.email::text, u.email_confirmed_at is not null
    from public.dealership_members m
    join public.profiles p on p.id = m.user_id
    join auth.users u on u.id = m.user_id
    where m.dealership_id = p_dealership_id and m.role = 'owner'
    order by m.created_at;
end;
$$;

revoke all on function public.submit_dealer_application(
  text, text, text, public.dealer_lot_size, text, text, text, text, text, text, double precision,
  double precision, text, text, text, text, text, text
) from public, anon;
revoke all on function public.update_dealer_application(
  uuid, text, text, text, public.dealer_lot_size, text, text, text, text, text, text, double precision,
  double precision, text, text, text, text, text, text, text
) from public, anon;
revoke all on function public.review_dealer_application(uuid, text, text, text, text) from public, anon;
revoke all on function public.admin_dealership_owner(uuid) from public, anon;
grant execute on function public.submit_dealer_application(
  text, text, text, public.dealer_lot_size, text, text, text, text, text, text, double precision,
  double precision, text, text, text, text, text, text
) to authenticated;
grant execute on function public.update_dealer_application(
  uuid, text, text, text, public.dealer_lot_size, text, text, text, text, text, text, double precision,
  double precision, text, text, text, text, text, text, text
) to authenticated;
grant execute on function public.review_dealer_application(uuid, text, text, text, text) to authenticated;
grant execute on function public.admin_dealership_owner(uuid) to authenticated;

-- Replaced by the functions above. Kept (uncallable) so this migration only adds; dropped later.
revoke execute on function public.apply_for_dealership(
  text, text, text, text, text, double precision, double precision, text, text, text, text, text, text
) from authenticated;
revoke execute on function public.set_dealership_verification(uuid, public.verification_status)
  from authenticated;

-- Tell the owners when Carza decides. (Was: approved and declined only.)
create or replace function private.on_dealership_verification_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_type public.notification_type;
  v_owner uuid;
begin
  if new.verification_status = old.verification_status then
    return new;
  end if;
  new.verified_at := case when new.verification_status = 'verified' then now() else null end;
  v_type := case new.verification_status
    when 'verified' then 'dealership_verified'::public.notification_type
    when 'rejected' then 'dealership_rejected'::public.notification_type
    when 'needs_info' then 'dealership_needs_info'::public.notification_type
    when 'suspended' then 'dealership_suspended'::public.notification_type
    else null
  end;
  if v_type is not null then
    -- Joined to profiles: when the last owner deletes their account the dealership is suspended while
    -- their membership row still exists, and there is nobody left to tell.
    for v_owner in
      select m.user_id from public.dealership_members m
      join public.profiles p on p.id = m.user_id
      where m.dealership_id = new.id and m.role = 'owner'
    loop
      perform private.notify(v_owner, v_type, jsonb_build_object('dealership_id', new.id, 'dealership_name', new.name));
    end loop;
  end if;
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- Changes to an approved dealership's details
-- ---------------------------------------------------------------------------
-- Until now any change to a verified dealership's name, contact details or address sent it back to
-- pending. Pending now means "no Dealer Tools", so correcting a phone number would lock a dealer out of
-- their own inventory. Instead:
--   * the name is fixed once Carza has approved it (a change goes through Carza);
--   * a changed website is hidden from the public until Carza has looked at it;
--   * every other edit is allowed and recorded in the audit log, where Carza can see it.
drop trigger dealerships_reverify_on_identity_change on public.dealerships;
drop function private.reverify_on_identity_change();

revoke update (name) on public.dealerships from authenticated;

-- A dealership's name ends up in email subjects and page titles: one line of ordinary text.
alter table public.dealerships
  add constraint dealerships_name_printable check (name !~ '[[:cntrl:]]');

-- Where a dealership is comes from its ZIP code and our own table, never from the caller. The city and
-- state shown on its cars and the point used for "cars near you" could otherwise be set to anything,
-- by a direct API call, with no review and no trace.
revoke update (location, city, region) on public.dealerships from authenticated;

create function private.dealerships_place()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_place record;
begin
  if tg_op = 'UPDATE'
     and new.postal_code is not distinct from old.postal_code
     and new.city is not distinct from old.city
     and new.region is not distinct from old.region
     and extensions.st_equals(new.location::extensions.geometry, old.location::extensions.geometry) then
    return new;
  end if;
  select p.city, p.region, p.lat, p.lng into v_place
  from public.postal_codes p where p.code = new.postal_code;
  if v_place.city is null then
    raise exception 'We don''t recognize that ZIP code.' using errcode = '22023';
  end if;
  new.city := v_place.city;
  new.region := v_place.region;
  new.location :=
    extensions.st_setsrid(extensions.st_makepoint(v_place.lng, v_place.lat), 4326)::extensions.geography;
  return new;
end;
$$;

create trigger dealerships_place
  before insert or update on public.dealerships
  for each row execute function private.dealerships_place();

-- When a dealership's last owner deletes their account, an APPROVED dealership is suspended (it can
-- be reinstated once someone is in charge again). One that was never approved simply stays where it
-- was in the queue: it must not arrive in "suspended", one click from being reinstated as approved.
create or replace function private.keep_one_owner()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if old.role <> 'owner' or (tg_op = 'UPDATE' and new.role = 'owner') then
    return coalesce(new, old);
  end if;
  -- Serialize owner changes per dealership (two owners demoting each other at once).
  perform 1 from public.dealerships d where d.id = old.dealership_id for update;
  if not found then
    return coalesce(new, old);
  end if;
  if exists (
    select 1 from public.dealership_members m
    where m.dealership_id = old.dealership_id and m.role = 'owner' and m.user_id <> old.user_id
  ) then
    return coalesce(new, old);
  end if;
  if tg_op = 'DELETE' and not exists (select 1 from public.profiles p where p.id = old.user_id) then
    update public.dealerships set verification_status = 'suspended'
    where id = old.dealership_id and verification_status = 'verified';
    return old;
  end if;
  raise exception 'A dealership must have at least one owner. Transfer ownership first.' using errcode = 'P0001';
end;
$$;

create function private.dealerships_website_changed()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.website is distinct from old.website then
    new.website_reviewed_at := null;
  end if;
  return new;
end;
$$;

create trigger dealerships_website_changed
  before update of website on public.dealerships
  for each row execute function private.dealerships_website_changed();

-- Records what an approved dealership changed about itself, with the old and new values.
-- (opening_hours and cover_path arrive in a later migration; naming them here costs nothing.)
create function private.dealerships_audit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_field text;
  v_before jsonb := to_jsonb(old);
  v_after jsonb := to_jsonb(new);
  v_old jsonb := '{}'::jsonb;
  v_new jsonb := '{}'::jsonb;
begin
  foreach v_field in array array[
    'phone', 'email', 'website', 'description', 'address_line1', 'address_line2', 'city', 'region',
    'postal_code', 'timezone', 'logo_path', 'cover_path', 'opening_hours'
  ] loop
    if v_before -> v_field is distinct from v_after -> v_field then
      v_old := v_old || jsonb_build_object(v_field, v_before -> v_field);
      v_new := v_new || jsonb_build_object(v_field, v_after -> v_field);
    end if;
  end loop;
  if v_new <> '{}'::jsonb then
    perform private.audit(
      new.id, 'dealership.updated', 'dealership', new.id, 'Dealership details changed',
      (select string_agg(replace(k, '_', ' '), ', ' order by k) from jsonb_object_keys(v_new) as k),
      jsonb_build_object('old', v_old, 'new', v_new)
    );
  end if;
  return null;
end;
$$;

-- Only for dealerships that stay approved: changes made while applying are recorded by
-- update_dealer_application(), and Carza's decisions by review_dealer_application().
create trigger dealerships_audit
  after update on public.dealerships
  for each row
  when (old.verification_status = 'verified' and new.verification_status = 'verified')
  execute function private.dealerships_audit();

-- ---------------------------------------------------------------------------
-- Verification documents (dealer license, registration, proof of authority)
-- ---------------------------------------------------------------------------
create table public.dealer_documents (
  id uuid primary key default gen_random_uuid(),
  dealership_id uuid not null references public.dealerships (id) on delete cascade,
  kind text not null check (kind in ('license', 'registration', 'authority', 'other')),
  -- In the private dealer-documents bucket, inside the dealership's own folder.
  storage_path text not null unique check (
    char_length(storage_path) <= 300
    and storage_path like dealership_id::text || '/%'
    and position('..' in storage_path) = 0
  ),
  -- The name the file had on the applicant's device, for Carza's reviewer. Never used as a path.
  file_name text not null check (
    char_length(file_name) between 1 and 200 and file_name !~ '[[:cntrl:]/\\]'
  ),
  content_type text not null check (
    content_type in ('application/pdf', 'image/jpeg', 'image/png', 'image/webp')
  ),
  uploaded_by uuid default auth.uid() references public.profiles (id) on delete set null,
  created_at timestamptz not null default now()
);

create index dealer_documents_dealership_idx on public.dealer_documents (dealership_id, created_at);
create index dealer_documents_uploaded_by_idx on public.dealer_documents (uploaded_by);

create function private.dealer_documents_before_write()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_dealership uuid;
begin
  if tg_op = 'DELETE' then
    v_dealership := old.dealership_id;
  else
    v_dealership := new.dealership_id;
  end if;
  -- One dealership at a time: parallel inserts can't all slip under the cap, and a document can't be
  -- added or removed in the middle of Carza's decision (which holds the same lock).
  perform 1 from public.dealerships d where d.id = v_dealership for update;
  if tg_op = 'DELETE' then
    -- Checked again now that the lock is held: the application may have been decided while this
    -- waited, and what Carza decided on stays. (Not when the dealership itself is being deleted.)
    if found and auth.uid() is not null and not private.can_edit_dealer_application(old.dealership_id) then
      raise exception 'This application can''t be changed.' using errcode = '42501';
    end if;
    return old;
  end if;
  if (select count(*) from public.dealer_documents d where d.dealership_id = new.dealership_id) >= 12 then
    raise exception 'An application can have up to 12 documents.' using errcode = 'CZ409';
  end if;
  return new;
end;
$$;

create trigger dealer_documents_before_write
  before insert or delete on public.dealer_documents
  for each row execute function private.dealer_documents_before_write();

create function private.dealer_documents_audit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    perform private.audit(
      new.dealership_id, 'application.document_added', 'document', new.id, 'Document added',
      new.file_name, jsonb_build_object('kind', new.kind)
    );
  -- Not when the whole dealership is being deleted: its log goes with it.
  elsif exists (select 1 from public.dealerships d where d.id = old.dealership_id) then
    perform private.audit(
      old.dealership_id, 'application.document_removed', 'document', old.id, 'Document removed',
      old.file_name, jsonb_build_object('kind', old.kind)
    );
  end if;
  return null;
end;
$$;

create trigger dealer_documents_audit
  after insert or delete on public.dealer_documents
  for each row execute function private.dealer_documents_audit();

alter table public.dealer_documents enable row level security;

revoke all on public.dealer_documents from anon, authenticated;
grant select, delete on public.dealer_documents to authenticated;
grant insert (dealership_id, kind, storage_path, file_name, content_type) on public.dealer_documents
  to authenticated;

-- The owner and Carza only: these are licenses and IDs. Other staff never see them.
create policy "Owners and Carza read documents" on public.dealer_documents
  for select to authenticated
  using (private.is_dealership_member(dealership_id, 'owner') or (select private.is_admin()));

create policy "Owners add documents" on public.dealer_documents
  for insert to authenticated
  with check (private.can_add_dealer_documents(dealership_id));

-- Only while the application is open: once Carza has decided, the evidence it decided on stays.
create policy "Owners remove documents from an open application" on public.dealer_documents
  for delete to authenticated
  using (private.can_edit_dealer_application(dealership_id));

-- dealer-documents: {dealership_id}/{uuid}.{ext}. Private: no public URLs. The owner and Carza open a
-- file through a short-lived signed link they create as themselves, so these rules decide who can.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values
  ('dealer-documents', 'dealer-documents', false, 10485760,
   array['application/pdf', 'image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

create policy "Owners and Carza read dealer document files" on storage.objects
  for select to authenticated
  using (
    bucket_id = 'dealer-documents'
    and (
      private.is_dealership_member(private.try_uuid((storage.foldername(name))[1]), 'owner')
      or (select private.is_admin())
    )
  );
-- No delete policy: an owner who could delete a stored file could put a different one in its place
-- under the same name without the record changing. The server removes a file with its row.

-- Reserve an upload slot. Unchanged for the existing buckets; adds the private documents bucket, the
-- only one that takes PDFs.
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

  -- Videos only ever go to the reels bucket; posters for reels are images in the same bucket.
  if v_video and p_bucket <> 'reels' then
    raise exception 'Unsupported file type' using errcode = '22023';
  end if;
  -- PDFs only ever go to the private documents bucket.
  if v_ext = 'pdf' and p_bucket <> 'dealer-documents' then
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
  elsif p_bucket = 'dealership-logos' and private.can_act_for_dealership(p_target_id, 'admin') then
    perform private.enforce_rate_limit('profile_image_upload');
  elsif p_bucket = 'dealer-documents' and private.can_add_dealer_documents(p_target_id) then
    perform private.enforce_rate_limit('document_upload');
  else
    raise exception 'Not allowed to upload here' using errcode = '42501';
  end if;

  return p_target_id::text || '/' || gen_random_uuid()::text || '.' || v_ext;
end;
$$;
