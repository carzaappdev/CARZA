-- Service shops: the first business login besides Dealer (the owner, 2026-12-10).
--
-- A row in `dealerships` is a BUSINESS. Until now every business sold cars. From here on one business
-- can hold up to three kinds (Dealer, Service and, later, Parts) under one login and one team. Carza
-- approves each kind by itself, and nothing of a kind is public before that.
--
-- * dealerships.verification_status stays what it was: where the business stands AS A DEALER. It can
--   now be empty. NULL means "this business never applied to sell cars". Every dealer rule compares
--   the column with a value, and nothing compares equal to NULL, so such a business has no Dealer
--   Tools, is not in Carza's dealer queue and is not public as a dealership, with no dealer rule
--   rewritten. private.can_act_for_dealership() and private.is_verified_dealership() are untouched.
-- * A service shop is a row in service_shops, with its own status. That row is the public listing:
--   the name, the services, the area, hours, a phone number, the website. The business's own row stays
--   private for a shop (its registered address, its email, the phone Carza reaches it on): the read
--   policy on dealerships is unchanged, so only an approved DEALER's business row is ever public.
-- * What a shop tells Carza so it can be checked (legal name, registration, who is applying) is in
--   shop_applications, readable by the owner and by Carza only.
-- * Only a Carza admin decides, through review_shop_application(): the same decisions, the same
--   guards and the same record as for a dealership. Suspending is how Carza takes a listing down.
-- * What belongs to the business rather than to one kind (its team and invitations, its own details,
--   its logo, the record of what happened) no longer asks "is this an approved dealer?" but "is any
--   kind of this business approved?": private.can_act_for_business(). For a business that only sells
--   cars the answer is the same as before.
--
-- Additive. Nothing a dealer could do is taken away, and every dealer rule gives a dealer-only business
-- the answer it gave before. The existing functions and policies that change are named where they do.

-- ---------------------------------------------------------------------------
-- A business that does not sell cars
-- ---------------------------------------------------------------------------
-- NULL = never applied to sell cars. The default stays 'pending': submit_dealer_application() relies on
-- it. The functions below, which create a business for a shop, write NULL themselves.
alter table public.dealerships alter column verification_status drop not null;

-- ---------------------------------------------------------------------------
-- The services a shop can be listed under
-- ---------------------------------------------------------------------------
-- The same slugs as SERVICE_CATEGORIES in @carza/shared, which is what /parts/services/[service] uses.
create type public.service_category as enum (
  'mechanics', 'auto-body', 'detailing', 'tires-wheels', 'tint-wraps', 'towing'
);

-- ---------------------------------------------------------------------------
-- service_shops: a business's service listing
-- ---------------------------------------------------------------------------
create table public.service_shops (
  -- One service listing per business: the business is the key.
  dealership_id uuid primary key references public.dealerships (id) on delete cascade,
  -- The business's slug, copied when the shop is made (service_shops_before_write). Never client-set.
  slug text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and char_length(slug) between 3 and 60),
  -- The name on the listing: what Carza approved. Nobody at the shop can change it afterwards.
  name text not null check (char_length(btrim(name)) between 2 and 100 and name !~ '[[:cntrl:]]'),
  description text check (char_length(description) <= 2000 and char_length(btrim(description)) >= 1),
  -- The services it is listed under. The trigger keeps them in catalog order, without repeats.
  categories public.service_category[] not null check (
    cardinality(categories) between 1 and 6 and array_position(categories, null) is null
  ),
  -- The number the shop wants customers to call. The business's own phone and email (on dealerships)
  -- are how Carza reaches it, and are never published for a shop.
  phone text check (
    char_length(phone) <= 30 and char_length(btrim(phone)) >= 1 and phone !~ '[[:cntrl:]]'
  ),
  -- An optional street address, shown on the listing. A storefront fills it in. A mobile service
  -- leaves it empty, and only its city and state show. It does not place the shop: the ZIP code does.
  address_line1 text check (
    char_length(address_line1) <= 200 and char_length(btrim(address_line1)) >= 1
    and address_line1 !~ '[[:cntrl:]]'
  ),
  address_line2 text check (
    char_length(address_line2) <= 200 and char_length(btrim(address_line2)) >= 1
    and address_line2 !~ '[[:cntrl:]]'
  ),
  -- The same shape as dealerships.opening_hours, in the shop's own time zone.
  opening_hours jsonb check (opening_hours is null or private.is_valid_opening_hours(opening_hours)),
  timezone text not null check (private.is_valid_timezone(timezone)),
  -- Where the shop is found. The city, the state and the map point come from our own ZIP table
  -- (trigger), never from the caller. The point is the middle of the ZIP code, not the shop's door.
  postal_code text not null check (postal_code ~ '^[0-9]{5}$'),
  city text not null check (char_length(city) between 1 and 80),
  region text not null check (char_length(region) between 1 and 80),
  location extensions.geography(point, 4326) not null,
  -- The business's logo, cover image and website, copied from its dealerships row by trigger, so the
  -- public can see them without seeing that row. The website only while Carza has reviewed it.
  logo_path text,
  cover_path text,
  website text,
  -- Where the listing stands with Carza. Only update_service_application() and
  -- review_shop_application() change it.
  status public.verification_status not null default 'pending',
  -- The shop's own switch: off the directory for now, nothing lost.
  paused boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint service_shops_address_lines check (address_line2 is null or address_line1 is not null)
);

-- "Shops near me" and "shops that do this". Only listings the public can see are in these two.
create index service_shops_location_idx on public.service_shops using gist (location)
  where status = 'verified' and not paused;
create index service_shops_categories_idx on public.service_shops using gin (categories)
  where status = 'verified' and not paused;
-- Carza's review queue.
create index service_shops_status_idx on public.service_shops (status, created_at);

-- ---------------------------------------------------------------------------
-- shop_applications: what Carza checks before a shop goes public
-- ---------------------------------------------------------------------------
-- One row per business per kind of shop. 'parts' is named here for the parts login that follows; this
-- migration only ever writes 'service'.
create table public.shop_applications (
  dealership_id uuid not null references public.dealerships (id) on delete cascade,
  kind text not null check (kind in ('service', 'parts')),
  legal_name text not null check (
    char_length(btrim(legal_name)) between 2 and 100 and legal_name !~ '[[:cntrl:]]'
  ),
  -- The US state or territory the business is registered in, and its registration or license number
  -- there when it has one. Formats differ by state, so the number is only length-checked.
  registration_state text not null check (registration_state ~ '^[A-Z]{2}$'),
  registration_number text check (
    char_length(registration_number) between 3 and 40
    and registration_number = upper(btrim(registration_number))
    and registration_number !~ '[[:cntrl:]]'
  ),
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
  -- When Carza first approved this shop. Reinstating a suspension needs it.
  approved_at timestamptz,
  reviewed_at timestamptz,
  -- Which Carza admin last decided. Not granted to API roles (see below): Carza's record, not theirs.
  reviewed_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (dealership_id, kind)
);

create index shop_applications_reviewed_by_idx on public.shop_applications (reviewed_by);

create trigger shop_applications_set_updated_at
  before update on public.shop_applications
  for each row execute function private.set_updated_at();

-- ---------------------------------------------------------------------------
-- Who can act: for one kind, and for the business whatever its kinds
-- ---------------------------------------------------------------------------
-- Does this business have a shop Carza approves of right now?
-- Left executable (like is_valid_opening_hours): it is called in the WHEN of a trigger on dealerships,
-- and a trigger's WHEN runs as whoever writes the row, the server's own key included. The private
-- schema isn't served by the API, so this can't be called from outside.
create function private.has_approved_shop(p_dealership_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.service_shops s where s.dealership_id = p_dealership_id and s.status = 'verified'
  );
$$;

-- Is any kind of this business approved right now: as a dealer, or as a shop?
create function private.is_approved_business(p_dealership_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.is_verified_dealership(p_dealership_id) or private.has_approved_shop(p_dealership_id);
$$;

-- Write-side check for what belongs to the business rather than to one kind: its team, its
-- invitations, its own details and logo. A member, of a business with at least one approved kind.
-- (private.can_act_for_dealership stays the check for everything about selling cars.)
create function private.can_act_for_business(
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
    and private.is_approved_business(p_dealership_id);
$$;

-- Write-side check for the service listing and its inbox: a member, while the shop is approved.
create function private.can_act_for_service_shop(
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
    and exists (
      select 1 from public.service_shops s
      where s.dealership_id = p_dealership_id and s.status = 'verified'
    );
$$;

-- The owner of a shop application that is still open (waiting for Carza, or sent back for more).
create function private.can_edit_shop_application(p_dealership_id uuid, p_kind text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.is_dealership_member(p_dealership_id, 'owner')
    and p_kind = 'service'
    and exists (
      select 1 from public.service_shops s
      where s.dealership_id = p_dealership_id and s.status in ('pending', 'needs_info')
    );
$$;

revoke all on function private.is_approved_business(uuid) from public;
revoke all on function private.can_act_for_business(uuid, public.dealer_role) from public;
revoke all on function private.can_act_for_service_shop(uuid, public.dealer_role) from public;
revoke all on function private.can_edit_shop_application(uuid, text) from public;
grant execute on function private.can_act_for_business(uuid, public.dealer_role) to authenticated;
grant execute on function private.can_act_for_service_shop(uuid, public.dealer_role) to authenticated;

-- ---------------------------------------------------------------------------
-- service_shops: what the database fills in, and what it writes down
-- ---------------------------------------------------------------------------
create function private.service_shops_before_write()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- No repeats, in the catalog's order: the same services are always the same list.
  new.categories := array(select distinct c from unnest(new.categories) as c order by c);
  if tg_op = 'INSERT' then
    -- What the listing takes from its business. The trigger on dealerships keeps the last three in
    -- step afterwards; nobody can write any of them through the API.
    select d.slug, d.logo_path, d.cover_path,
      case when d.website_reviewed_at is not null then d.website end
      into new.slug, new.logo_path, new.cover_path, new.website
    from public.dealerships d where d.id = new.dealership_id;
  end if;
  return new;
end;
$$;

create trigger service_shops_before_write
  before insert or update on public.service_shops
  for each row execute function private.service_shops_before_write();

-- The ZIP code places the shop: the same rule, and the same function, as for a dealership.
create trigger service_shops_place
  before insert or update on public.service_shops
  for each row execute function private.dealerships_place();

create trigger service_shops_set_updated_at
  before update on public.service_shops
  for each row execute function private.set_updated_at();

-- Tells the owners when Carza decides about their shop. One function for every kind of shop: the
-- trigger says which kind it is on.
create function private.on_shop_status_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_type public.notification_type;
  v_owner uuid;
begin
  v_type := case new.status
    when 'verified' then 'shop_approved'::public.notification_type
    when 'needs_info' then 'shop_needs_info'::public.notification_type
    when 'rejected' then 'shop_declined'::public.notification_type
    when 'suspended' then 'shop_suspended'::public.notification_type
    else null
  end;
  if v_type is null then
    return null;
  end if;
  -- Joined to profiles: when the last owner deletes their account the shop is suspended while their
  -- membership row still exists, and there is nobody left to tell.
  for v_owner in
    select m.user_id from public.dealership_members m
    join public.profiles p on p.id = m.user_id
    where m.dealership_id = new.dealership_id and m.role = 'owner'
  loop
    -- dealership_name is the name on the listing; kind says which of the business's shops it is.
    perform private.notify(
      v_owner, v_type,
      jsonb_build_object(
        'dealership_id', new.dealership_id, 'dealership_name', new.name, 'kind', tg_argv[0]
      )
    );
  end loop;
  return null;
end;
$$;

create trigger service_shops_status_change
  after update of status on public.service_shops
  for each row
  when (old.status is distinct from new.status)
  execute function private.on_shop_status_change('service');

-- Records what an approved shop changed about its listing, with the old and new values, and every
-- time it paused the listing or put it back.
create function private.service_shops_audit()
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
  if new.paused is distinct from old.paused then
    perform private.audit(
      new.dealership_id,
      case when new.paused then 'service_shop.paused' else 'service_shop.resumed' end,
      'service_shop', new.dealership_id,
      case when new.paused then 'Service listing paused' else 'Service listing back on' end,
      new.name
    );
  end if;
  -- The logo, the cover and the website are the business's: its own record has those changes.
  foreach v_field in array array[
    'description', 'categories', 'phone', 'address_line1', 'address_line2', 'opening_hours',
    'timezone', 'postal_code', 'city', 'region'
  ] loop
    if v_before -> v_field is distinct from v_after -> v_field then
      v_old := v_old || jsonb_build_object(v_field, v_before -> v_field);
      v_new := v_new || jsonb_build_object(v_field, v_after -> v_field);
    end if;
  end loop;
  if v_new <> '{}'::jsonb then
    perform private.audit(
      new.dealership_id, 'service_shop.updated', 'service_shop', new.dealership_id,
      'Service listing changed',
      (select string_agg(replace(k, '_', ' '), ', ' order by k) from jsonb_object_keys(v_new) as k),
      jsonb_build_object('old', v_old, 'new', v_new)
    );
  end if;
  return null;
end;
$$;

-- Only for shops that stay approved: changes made while applying are recorded by
-- update_service_application(), and Carza's decisions by review_shop_application().
create trigger service_shops_audit
  after update on public.service_shops
  for each row
  when (old.status = 'verified' and new.status = 'verified')
  execute function private.service_shops_audit();

-- An approved shop edits its own listing, and flips its pause switch, as often as it needs to: but not
-- without end. Counted per shop, not per person, so a bigger team has no more room. Carza's decisions
-- and the copies from the business never come through here (they write none of these columns), so a
-- shop that has used up its allowance can still be suspended.
insert into private.rate_limit_buckets (bucket, max_count, window_seconds) values
  ('shop_listing_update', 30, 3600),
  ('shop_listing_update', 100, 86400);

create function private.service_shops_edit_limit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.enforce_rate_limit('shop_listing_update', new.dealership_id);
  return new;
end;
$$;

revoke all on function private.service_shops_edit_limit() from public, anon, authenticated;

create trigger service_shops_edit_limit
  before update of
    description, categories, phone, address_line1, address_line2, opening_hours, timezone, postal_code,
    paused
  on public.service_shops
  for each row
  when (old.status = 'verified' and new.status = 'verified')
  execute function private.service_shops_edit_limit();

-- ---------------------------------------------------------------------------
-- RLS + grants
-- ---------------------------------------------------------------------------
alter table public.service_shops enable row level security;
alter table public.shop_applications enable row level security;

revoke all on public.service_shops, public.shop_applications from anon, authenticated;

-- Everything in a listing is meant to be read. Its name, slug, place, status and the three copies from
-- the business are never client-writable; the rest is the shop's to edit.
grant select on public.service_shops to anon, authenticated;
grant update (
  description, categories, phone, address_line1, address_line2, opening_hours, timezone, postal_code,
  paused
) on public.service_shops to authenticated;

-- A listing is public while Carza approves of it and the shop has not paused it. A pending, declined,
-- suspended or paused one is seen by the business's own team and by Carza only.
create policy "Listed service shops are public; team and Carza see their own" on public.service_shops
  for select to anon, authenticated
  using (
    (status = 'verified' and not paused)
    or private.is_dealership_member(dealership_id)
    or (select private.is_admin())
  );

-- An application is corrected through update_service_application(), so this only ever applies to an
-- approved shop: nothing about a listing can be edited directly before Carza has approved it, or
-- while it is suspended.
create policy "Owners and admins of an approved shop edit its listing" on public.service_shops
  for update to authenticated
  using (private.can_act_for_service_shop(dealership_id, 'admin'))
  with check (private.can_act_for_service_shop(dealership_id, 'admin'));
-- Insert only via submit_service_application(). No delete: Carza suspends, the shop pauses.

-- Every column but reviewed_by.
grant select (
  dealership_id, kind, legal_name, registration_state, registration_number, representative_name,
  representative_title, acknowledged_at, review_message, applicant_note, submitted_at, approved_at,
  reviewed_at, created_at, updated_at
) on public.shop_applications to authenticated;

-- The owner and Carza only. Other staff see just the listing and its status.
-- No write policies: submit_service_application(), update_service_application() and
-- review_shop_application() are the only ways in.
create policy "Owners and Carza read shop applications" on public.shop_applications
  for select to authenticated
  using (private.is_dealership_member(dealership_id, 'owner') or (select private.is_admin()));

-- ---------------------------------------------------------------------------
-- What a listing takes from its business, kept in step
-- ---------------------------------------------------------------------------
-- The logo and the cover are the business's (one upload folder, one settings screen). So is the
-- website, and a changed website is shown again only once Carza has looked at it: the copy on the
-- listing is empty until then, so an unreviewed link can't be read from the listing at all.
create function private.sync_business_to_shops()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.service_shops s set
    logo_path = new.logo_path,
    cover_path = new.cover_path,
    website = case when new.website_reviewed_at is not null then new.website end
  where s.dealership_id = new.id;
  return null;
end;
$$;

create trigger dealerships_sync_shops
  after update on public.dealerships
  for each row
  when (
    old.logo_path is distinct from new.logo_path
    or old.cover_path is distinct from new.cover_path
    or old.website is distinct from new.website
    or old.website_reviewed_at is distinct from new.website_reviewed_at
  )
  execute function private.sync_business_to_shops();

-- ---------------------------------------------------------------------------
-- The business, whatever its kinds: details, team, invitations, logo
-- ---------------------------------------------------------------------------
-- Each of these asked private.can_act_for_dealership(), "a member of an approved DEALER". A shop that
-- sells no cars has a team, details and a logo too, so they now ask private.can_act_for_business(),
-- "a member of a business with any approved kind". For a business that only sells cars that is the
-- same question. Nothing else about them changes.

-- The business's own row is the exception among them, because for a dealership it is more than the
-- business's details: it is the dealership's public page, and what its dealer application says. So a
-- business that is, or has applied to be, a dealership edits its row only while Carza approves of it
-- as a DEALER, exactly as before; an approved shop next to it changes nothing about that. A business
-- that only runs shops edits its own details once a shop of its is approved.
drop policy "Dealership admins update their dealership" on public.dealerships;
create policy "Owners and admins of an approved business update it" on public.dealerships
  for update to authenticated
  using (
    case when verification_status is null
      then private.can_act_for_business(id, 'admin')
      else private.can_act_for_dealership(id, 'admin')
    end
  )
  with check (
    case when verification_status is null
      then private.can_act_for_business(id, 'admin')
      else private.can_act_for_dealership(id, 'admin')
    end
  );

-- Owners manage everyone; admins manage non-owners and can't promote to owner.
drop policy "Owners and admins change roles" on public.dealership_members;
create policy "Owners and admins change roles" on public.dealership_members
  for update to authenticated
  using (
    private.can_act_for_business(dealership_id, 'owner')
    or (private.can_act_for_business(dealership_id, 'admin') and role <> 'owner')
  )
  with check (
    private.can_act_for_business(dealership_id, 'owner')
    or (private.can_act_for_business(dealership_id, 'admin') and role <> 'owner')
  );

drop policy "Owners/admins remove members; anyone can leave" on public.dealership_members;
create policy "Owners/admins remove members; anyone can leave" on public.dealership_members
  for delete to authenticated
  using (
    user_id = (select auth.uid())
    or private.can_act_for_business(dealership_id, 'owner')
    or (private.can_act_for_business(dealership_id, 'admin') and role <> 'owner')
  );

drop policy "Dealership admins see invitations" on public.dealership_invitations;
create policy "Owners and admins see invitations" on public.dealership_invitations
  for select to authenticated using (private.can_act_for_business(dealership_id, 'admin'));

drop policy "Dealership admins revoke invitations" on public.dealership_invitations;
create policy "Owners and admins revoke invitations" on public.dealership_invitations
  for delete to authenticated using (private.can_act_for_business(dealership_id, 'admin'));

-- The logo and cover files. (Seeing them, for the delete to find them, already asks for membership only.)
drop policy "Dealership admins delete logo files" on storage.objects;
create policy "Business admins delete logo files" on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'dealership-logos'
    and private.can_act_for_business(private.try_uuid((storage.foldername(name))[1]), 'admin')
  );

-- Same checks as before, for the owner and admins of a business with any approved kind.
create or replace function public.create_dealership_invitation(
  p_dealership_id uuid,
  p_email text,
  p_role public.dealer_role default 'staff'
)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_token text := encode(extensions.gen_random_bytes(32), 'hex');
  v_email text := lower(btrim(p_email));
begin
  if not private.can_act_for_business(p_dealership_id, 'admin') then
    raise exception 'Only dealership owners and admins can invite' using errcode = '42501';
  end if;
  if p_role = 'owner' then
    raise exception 'Invite as admin, then transfer ownership' using errcode = '22023';
  end if;
  if exists (
    select 1 from public.dealership_members m
    join auth.users u on u.id = m.user_id
    where m.dealership_id = p_dealership_id and lower(u.email) = v_email
  ) then
    raise exception 'That person is already on your team.' using errcode = 'P0001';
  end if;
  perform private.enforce_rate_limit('invite_send');

  -- Replace any previous open invite for the same email: the old link stops working.
  delete from public.dealership_invitations
  where dealership_id = p_dealership_id and email = v_email and accepted_at is null;

  insert into public.dealership_invitations (dealership_id, email, role, invited_by, token_hash)
  values (p_dealership_id, v_email, p_role, auth.uid(), encode(sha256(convert_to(v_token, 'UTF8')), 'hex'));

  return v_token;
end;
$$;

-- As before, for a link into a business with any approved kind. Nothing for a link that is wrong,
-- used, expired or revoked, or whose business has no approved kind left. One column more: `dealer`,
-- whether the business is an approved dealership, so the page can say "Dealer Tools" to a dealership's
-- new hire and not to a shop's. (A new column changes the function's type, so it is dropped and made
-- again, with the grants it had. Callers that read the first five columns are unaffected.)
drop function public.preview_dealership_invitation(text);
create function public.preview_dealership_invitation(p_token text)
returns table (
  dealership_name text, role public.dealer_role, email_hint text, expires_at timestamptz,
  timezone text, dealer boolean
)
language sql
stable
security definer
set search_path = ''
as $$
  select d.name, i.role,
    -- "da***@lakeside.example"
    left(split_part(i.email, '@', 1), 2) || '***@' || split_part(i.email, '@', 2),
    -- The business's time zone, so the page names the expiry day as the inviter sees it.
    i.expires_at, d.timezone,
    private.is_verified_dealership(d.id)
  from public.dealership_invitations i
  join public.dealerships d on d.id = i.dealership_id
  where i.token_hash = encode(sha256(convert_to(coalesce(p_token, ''), 'UTF8')), 'hex')
    and i.accepted_at is null
    and i.expires_at > now()
    and private.is_approved_business(d.id);
$$;

revoke all on function public.preview_dealership_invitation(text) from public;
grant execute on function public.preview_dealership_invitation(text) to anon, authenticated;

-- As before, into a business with any approved kind.
create or replace function public.accept_dealership_invitation(p_token text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_email text;
  v_invite public.dealership_invitations;
begin
  if v_uid is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;

  select lower(u.email) into v_email from auth.users u where u.id = v_uid and u.email_confirmed_at is not null;

  select i.* into v_invite from public.dealership_invitations i
  join public.dealerships d on d.id = i.dealership_id
  where i.token_hash = encode(sha256(convert_to(coalesce(p_token, ''), 'UTF8')), 'hex')
    and i.accepted_at is null
    and i.expires_at > now()
    and private.is_approved_business(d.id)
  for update of i;

  -- Same error for "no such token" and "wrong account" so tokens can't be probed.
  if v_invite.id is null or v_email is null or v_invite.email <> v_email then
    raise exception 'This invitation is invalid or has expired.' using errcode = 'P0001';
  end if;

  insert into public.dealership_members (dealership_id, user_id, role)
  values (v_invite.dealership_id, v_uid, v_invite.role)
  on conflict (dealership_id, user_id) do nothing;

  update public.dealership_invitations set accepted_at = now() where id = v_invite.id;
  return v_invite.dealership_id;
end;
$$;

-- Reserve an upload slot. Unchanged, except who may upload a business's logo or cover: the owner and
-- admins of a business with any approved kind (it was: of an approved dealer).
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
  elsif p_bucket = 'dealership-logos' and private.can_act_for_business(p_target_id, 'admin') then
    perform private.enforce_rate_limit('profile_image_upload');
  elsif p_bucket = 'dealer-documents' and private.can_add_dealer_documents(p_target_id) then
    perform private.enforce_rate_limit('document_upload');
  else
    raise exception 'Not allowed to upload here' using errcode = '42501';
  end if;

  return p_target_id::text || '/' || gen_random_uuid()::text || '.' || v_ext;
end;
$$;

-- Edits to the business's own details are on the record while it is approved. The trigger that does
-- this for a dealer (dealerships_audit) is untouched; this one covers a business that is approved as a
-- shop and not, or not right now, as a dealer. Same function, so the same entry. Exactly one of the
-- two fires for any edit.
create trigger dealerships_audit_shops
  after update on public.dealerships
  for each row
  when (
    (old.verification_status = 'verified' and new.verification_status = 'verified') is not true
    and private.has_approved_shop(new.id)
  )
  execute function private.dealerships_audit();

-- When a business's last owner deletes their account, its approved shop is suspended, as its dealer
-- side already is (private.keep_one_owner, untouched): nobody is in charge of what the listing says.
-- Carza can reinstate it once someone is.
create function private.suspend_shops_without_owner()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- Not when the whole business is being deleted, and not while it still has an owner. (The only way
  -- to be left with none is the owner's account going: keep_one_owner refuses every other way.)
  if not exists (select 1 from public.dealerships d where d.id = old.dealership_id)
     or exists (
       select 1 from public.dealership_members m
       where m.dealership_id = old.dealership_id and m.role = 'owner'
     ) then
    return null;
  end if;
  update public.service_shops set status = 'suspended'
  where dealership_id = old.dealership_id and status = 'verified';
  return null;
end;
$$;

create trigger dealership_members_suspend_shops
  after delete on public.dealership_members
  for each row
  when (old.role = 'owner')
  execute function private.suspend_shops_without_owner();

-- ---------------------------------------------------------------------------
-- The record of what happened, for every kind
-- ---------------------------------------------------------------------------
-- New things to write about: a service listing, a customer's inquiry to a shop, and (named here for
-- the parts login that follows; nothing writes them yet) a parts shop and a part offer.
alter table public.dealership_audit_log
  drop constraint dealership_audit_log_entity_type_check,
  add constraint dealership_audit_log_entity_type_check check (
    entity_type in (
      'dealership', 'application', 'document', 'listing', 'sale', 'offer', 'lead', 'test_drive',
      'member', 'invitation', 'service_shop', 'inquiry', 'parts_shop', 'part_offer'
    )
  );

-- Who at a business reads which entries. As before for a dealer: staff read what happened to cars,
-- leads, offers, sales and test drives, while Carza approves of the business as a dealer. What is about
-- the business itself (its details, applications, documents, team, invitations) is for its owner and
-- admins while any kind of it is approved. A shop's inquiries are for its staff, and changes to the
-- listing for its owner and admins, while the shop is approved.
create function private.can_read_audit_entry(p_dealership_id uuid, p_entity_type text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when p_entity_type in ('dealership', 'application', 'document', 'member', 'invitation')
      then private.can_act_for_business(p_dealership_id, 'admin')
    when p_entity_type = 'service_shop' then private.can_act_for_service_shop(p_dealership_id, 'admin')
    when p_entity_type = 'inquiry' then private.can_act_for_service_shop(p_dealership_id, 'staff')
    else private.can_act_for_dealership(p_dealership_id, 'staff')
  end;
$$;

revoke all on function private.can_read_audit_entry(uuid, text) from public;
grant execute on function private.can_read_audit_entry(uuid, text) to authenticated;

-- Carza admins see everything. No insert, update or delete policy: rows come from private.audit() only.
drop policy "Members read their dealership's activity" on public.dealership_audit_log;
create policy "Members read their business's activity" on public.dealership_audit_log
  for select to authenticated
  using (
    (select private.is_admin())
    or (not internal and private.can_read_audit_entry(dealership_id, entity_type))
  );

-- ---------------------------------------------------------------------------
-- Email: Carza's decision about a shop is always sent, like its decision about a dealership
-- ---------------------------------------------------------------------------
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
      'offer_received', 'offer_accepted', 'offer_countered', 'offer_declined', 'offer_withdrawn'
    )
    -- Messages: only a member's conversation with a business, never direct messages between members.
    or (p_type::text = 'new_message' and p_data ->> 'dealership_id' is not null);
$$;

-- ---------------------------------------------------------------------------
-- Reports: a service shop's listing can be reported
-- ---------------------------------------------------------------------------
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
  end;
  return new;
end;
$$;

-- You can only report things you can see (the subqueries run under your own RLS), and not your own.
-- A service shop is named by its business's id.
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
    end
  );

-- ---------------------------------------------------------------------------
-- Applying
-- ---------------------------------------------------------------------------
insert into private.rate_limit_buckets (bucket, max_count, window_seconds) values
  ('shop_apply', 3, 86400),
  ('shop_application_update', 20, 86400);

-- Applies for a service shop, as a new business. The applicant becomes its owner, and the listing
-- waits (pending, private, with no tools) until Carza decides. Returns the new business's id.
--
-- Two sets of details, on purpose. The business's own (address, ZIP, phone, email) are how Carza
-- checks and reaches it; they are never published for a shop. The listing's (p_shop_*, the
-- description, the hours, the services) are what customers will see. The listing's ZIP code is the
-- business's unless another is given, and places the shop on the map.
create function public.submit_service_application(
  p_name text,
  p_legal_name text,
  p_registration_state text,
  p_representative_name text,
  p_representative_title text,
  p_address_line1 text,
  p_postal_code text,
  p_timezone text,
  p_phone text,
  p_email text,
  p_categories public.service_category[],
  p_registration_number text default null,
  p_address_line2 text default null,
  p_website text default null,
  p_description text default null,
  p_shop_phone text default null,
  p_shop_postal_code text default null,
  p_shop_address_line1 text default null,
  p_shop_address_line2 text default null,
  p_opening_hours jsonb default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_name text := coalesce(nullif(btrim(p_name), ''), btrim(p_legal_name));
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
  perform private.enforce_rate_limit('shop_apply');

  if nullif(btrim(p_phone), '') is null or nullif(btrim(p_email), '') is null then
    raise exception 'A business phone and email are required.' using errcode = '22023';
  end if;
  if coalesce(cardinality(p_categories), 0) = 0 then
    raise exception 'Choose at least one service.' using errcode = '22023';
  end if;

  if exists (
    select 1 from public.service_shops s
    join public.dealership_members m on m.dealership_id = s.dealership_id
    where m.user_id = v_uid and m.role = 'owner' and s.status in ('pending', 'needs_info')
  ) then
    raise exception 'You already have a service shop application in review.' using errcode = 'P0001';
  end if;

  v_base := left(private.slugify(v_name), 50);
  if char_length(v_base) < 3 then
    v_base := 'shop';
  end if;
  v_slug := v_base;
  while exists (select 1 from public.dealerships where slug = v_slug) loop
    v_slug := v_base || '-' || substr(md5(random()::text), 1, 4);
  end loop;

  -- The business. Its standing as a dealer is left empty on purpose: it has not applied to sell cars.
  -- Its city, state and map point come from the ZIP code (the dealerships_place trigger).
  insert into public.dealerships (
    slug, name, phone, email, website, address_line1, address_line2, postal_code, timezone,
    verification_status, created_by
  ) values (
    v_slug, v_name, btrim(p_phone), lower(btrim(p_email)), nullif(btrim(p_website), ''),
    btrim(p_address_line1), nullif(btrim(p_address_line2), ''), p_postal_code, p_timezone,
    null, v_uid
  ) returning id into v_id;

  insert into public.dealership_members (dealership_id, user_id, role) values (v_id, v_uid, 'owner');

  insert into public.service_shops (
    dealership_id, name, description, categories, phone, address_line1, address_line2, opening_hours,
    timezone, postal_code
  ) values (
    v_id, v_name, nullif(btrim(p_description), ''), p_categories, nullif(btrim(p_shop_phone), ''),
    nullif(btrim(p_shop_address_line1), ''), nullif(btrim(p_shop_address_line2), ''), p_opening_hours,
    p_timezone, coalesce(nullif(btrim(p_shop_postal_code), ''), p_postal_code)
  );

  insert into public.shop_applications (
    dealership_id, kind, legal_name, registration_state, registration_number, representative_name,
    representative_title
  ) values (
    v_id, 'service', btrim(p_legal_name), p_registration_state,
    nullif(upper(btrim(p_registration_number)), ''), btrim(p_representative_name),
    btrim(p_representative_title)
  );

  perform private.audit(
    v_id, 'application.submitted', 'application', v_id, 'Service shop application submitted', v_name,
    jsonb_build_object('kind', 'service')
  );
  return v_id;
end;
$$;

-- Corrects a service shop application that is still open and sends it back to Carza. The owner only.
-- Takes everything the application holds, as it should now read.
create function public.update_service_application(
  p_dealership_id uuid,
  p_name text,
  p_legal_name text,
  p_registration_state text,
  p_representative_name text,
  p_representative_title text,
  p_address_line1 text,
  p_postal_code text,
  p_timezone text,
  p_phone text,
  p_email text,
  p_categories public.service_category[],
  p_registration_number text default null,
  p_address_line2 text default null,
  p_website text default null,
  p_description text default null,
  p_shop_phone text default null,
  p_shop_postal_code text default null,
  p_shop_address_line1 text default null,
  p_shop_address_line2 text default null,
  p_opening_hours jsonb default null,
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
begin
  -- The business first, then its shop: the order Carza's decision locks them in, so an edit and a
  -- decision take turns. Same answer whether the shop doesn't exist, isn't theirs, or is no longer open.
  perform 1 from public.dealerships d where d.id = p_dealership_id for update;
  select s.status into v_status
  from public.service_shops s where s.dealership_id = p_dealership_id for update;
  if v_status is null or not private.can_edit_shop_application(p_dealership_id, 'service') then
    raise exception 'This application can''t be changed.' using errcode = '42501';
  end if;
  perform private.enforce_rate_limit('shop_application_update');

  if nullif(btrim(p_phone), '') is null or nullif(btrim(p_email), '') is null then
    raise exception 'A business phone and email are required.' using errcode = '22023';
  end if;
  if coalesce(cardinality(p_categories), 0) = 0 then
    raise exception 'Choose at least one service.' using errcode = '22023';
  end if;

  -- The business's own details follow this application only while nothing else has a say in them. Once
  -- the business has applied to sell cars, its name, address and contact details are the dealership's
  -- (its dealer application's, then its settings'), some of them public: a shop application must not
  -- rewrite them. The listing below takes what it needs either way.
  update public.dealerships set
    name = v_name,
    phone = btrim(p_phone),
    email = lower(btrim(p_email)),
    website = nullif(btrim(p_website), ''),
    address_line1 = btrim(p_address_line1),
    address_line2 = nullif(btrim(p_address_line2), ''),
    postal_code = p_postal_code,
    timezone = p_timezone
  where id = p_dealership_id and verification_status is null;

  update public.service_shops set
    name = v_name,
    description = nullif(btrim(p_description), ''),
    categories = p_categories,
    phone = nullif(btrim(p_shop_phone), ''),
    address_line1 = nullif(btrim(p_shop_address_line1), ''),
    address_line2 = nullif(btrim(p_shop_address_line2), ''),
    opening_hours = p_opening_hours,
    timezone = p_timezone,
    postal_code = coalesce(nullif(btrim(p_shop_postal_code), ''), p_postal_code),
    status = 'pending'
  where dealership_id = p_dealership_id;

  update public.shop_applications set
    legal_name = btrim(p_legal_name),
    registration_state = p_registration_state,
    registration_number = nullif(upper(btrim(p_registration_number)), ''),
    representative_name = btrim(p_representative_name),
    representative_title = btrim(p_representative_title),
    applicant_note = nullif(btrim(p_note), ''),
    submitted_at = now()
  where dealership_id = p_dealership_id and kind = 'service';

  perform private.audit(
    p_dealership_id,
    case when v_status = 'needs_info' then 'application.resubmitted' else 'application.updated' end,
    'application', p_dealership_id,
    case when v_status = 'needs_info' then 'Service shop application sent back to Carza'
      else 'Service shop application updated' end,
    nullif(btrim(p_note), ''),
    jsonb_build_object('kind', 'service')
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- Carza's review
-- ---------------------------------------------------------------------------
-- A fingerprint of everything a reviewer looks at: the business's row, the application and the
-- listing. (No documents: a shop sends none. Carza asks for what it needs through "more information".)
create function private.shop_application_version(p_dealership_id uuid, p_kind text)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select md5(
    coalesce((select to_jsonb(d)::text from public.dealerships d where d.id = p_dealership_id), '')
    || coalesce((
      select to_jsonb(a)::text from public.shop_applications a
      where a.dealership_id = p_dealership_id and a.kind = p_kind
    ), '')
    || coalesce((
      select to_jsonb(s)::text from public.service_shops s
      where s.dealership_id = p_dealership_id and p_kind = 'service'
    ), '')
  );
$$;

revoke all on function private.shop_application_version(uuid, text) from public;

-- The fingerprint, for the review screen. Carza admins only.
create function public.shop_review_version(p_dealership_id uuid, p_kind text)
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not private.is_admin() then
    raise exception 'Only Carza admins can review applications' using errcode = '42501';
  end if;
  return private.shop_application_version(p_dealership_id, p_kind);
end;
$$;

-- Carza's decision on a shop. Admins only, and never for a business they belong to. p_kind says which
-- of the business's shops ('service' is the only kind so far).
--   approve       pending | needs_info -> verified   (needs the owner's email to be confirmed)
--   request_info  pending -> needs_info              (message required: what is missing)
--   decline       pending | needs_info -> rejected   (message required: why)
--   suspend       verified -> suspended              (message required: why; the listing is gone at once)
--   reinstate     suspended -> verified
--   reopen        rejected -> pending                (an appeal Carza accepted)
--   review_website  verified, unchanged              (the business's website may be shown again)
-- p_message is shown to the shop. p_internal_note is kept for Carza only.
--
-- p_seen_version is what shop_review_version() returned when the reviewer's screen was drawn. The
-- applicant can edit an open application at any moment, so the decision is refused if anything has
-- changed since: Carza only ever decides on what it actually saw.
-- A suspension is the one decision that does not ask for it. Taking a listing down vouches for nothing
-- the listing says, and an approved shop can edit its listing whenever it likes: if suspending needed
-- the latest version, a shop could keep itself listed just by editing faster than Carza can click.
create function public.review_shop_application(
  p_dealership_id uuid,
  p_kind text,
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
  v_message text := nullif(btrim(p_message), '');
  v_note text := nullif(btrim(p_internal_note), '');
begin
  if not private.is_admin() then
    raise exception 'Only Carza admins can review applications' using errcode = '42501';
  end if;
  if p_kind is distinct from 'service' then
    raise exception 'Unknown kind of shop' using errcode = '22023';
  end if;
  if exists (
    select 1 from public.dealership_members m
    where m.dealership_id = p_dealership_id and m.user_id = auth.uid()
  ) then
    raise exception 'You can''t review a business you belong to.' using errcode = '42501';
  end if;
  if char_length(v_message) > 1000 or char_length(v_note) > 1000 then
    raise exception 'Keep messages under 1,000 characters.' using errcode = '22023';
  end if;

  -- The business first, then its shop: every decision and every edit takes these locks in this
  -- order, so two reviewers (or a reviewer and the applicant) take turns.
  perform 1 from public.dealerships d where d.id = p_dealership_id for update;
  select s.status into v_old
  from public.service_shops s where s.dealership_id = p_dealership_id for update;
  if v_old is null then
    raise exception 'Shop not found' using errcode = 'P0002';
  end if;
  -- Read after the locks: an edit that got in first is seen here, and one that comes later waits.
  -- Not for a suspension (see above).
  if p_action is distinct from 'suspend'
     and p_seen_version is distinct from private.shop_application_version(p_dealership_id, p_kind) then
    raise exception 'This shop''s details changed while you were reviewing. Look again before deciding.'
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
    raise exception 'That isn''t possible for a shop that is %.', replace(v_old::text, '_', ' ')
      using errcode = 'P0001';
  end if;
  if p_action in ('request_info', 'decline', 'suspend') and v_message is null then
    raise exception 'Say why, so the shop knows what to do next.' using errcode = '22023';
  end if;
  -- Only a shop Carza once approved can be put back. (A suspension can also come from the last owner's
  -- account being deleted; that must never turn an unreviewed application into an approved one.)
  if p_action = 'reinstate' and not exists (
    select 1 from public.shop_applications a
    where a.dealership_id = p_dealership_id and a.kind = p_kind and a.approved_at is not null
  ) then
    raise exception 'This shop was never approved. Review its application instead.'
      using errcode = 'P0001';
  end if;
  if p_action = 'approve' and not exists (
    select 1 from public.dealership_members m
    join auth.users u on u.id = m.user_id
    where m.dealership_id = p_dealership_id and m.role = 'owner' and u.email_confirmed_at is not null
  ) then
    raise exception 'The applicant hasn''t confirmed their email address yet.' using errcode = 'P0001';
  end if;

  -- Approving covers the business's website as it stands. A later change needs another look.
  if p_action in ('approve', 'review_website') then
    update public.dealerships set website_reviewed_at = now()
    where id = p_dealership_id and website is not null;
  end if;

  if p_action = 'review_website' then
    perform private.audit(
      p_dealership_id, 'dealership.website_reviewed', 'dealership', p_dealership_id,
      'Website reviewed by Carza'
    );
    return v_new;
  end if;

  update public.service_shops set status = v_new where dealership_id = p_dealership_id;

  update public.shop_applications set
    review_message = case when p_action in ('request_info', 'decline', 'suspend') then v_message end,
    approved_at = case when p_action = 'approve' then coalesce(approved_at, now()) else approved_at end,
    reviewed_at = now(),
    reviewed_by = auth.uid()
  where dealership_id = p_dealership_id and kind = p_kind;

  perform private.audit(
    p_dealership_id,
    case p_action
      when 'approve' then 'application.approved'
      when 'request_info' then 'application.info_requested'
      when 'decline' then 'application.declined'
      when 'suspend' then 'service_shop.suspended'
      when 'reinstate' then 'service_shop.reinstated'
      else 'application.reopened'
    end,
    case when p_action in ('suspend', 'reinstate') then 'service_shop' else 'application' end,
    p_dealership_id,
    case p_action
      when 'approve' then 'Service shop approved by Carza'
      when 'request_info' then 'Carza asked for more information about the service shop'
      when 'decline' then 'Service shop declined by Carza'
      when 'suspend' then 'Service shop suspended by Carza'
      when 'reinstate' then 'Service shop reinstated by Carza'
      else 'Service shop application reopened by Carza'
    end,
    v_message,
    jsonb_build_object('kind', p_kind, 'from', v_old, 'to', v_new)
  );
  if v_note is not null then
    perform private.audit(
      p_dealership_id, 'application.note', 'application', p_dealership_id, 'Carza review note', v_note,
      jsonb_build_object('kind', p_kind, 'decision', p_action), true
    );
  end if;
  return v_new;
end;
$$;

-- ---------------------------------------------------------------------------
-- Finding a shop
-- ---------------------------------------------------------------------------
-- Service shops the public can see, by service and by distance. With a point: the shops within
-- p_radius_miles of it, nearest first. Without one: every listed shop, by name. p_category narrows
-- either to one service. SECURITY INVOKER, and it asks for listed shops itself as well, so a shop's own
-- team and Carza get what everyone gets here, never their pending or paused listing.
-- Distances in meters; the UI converts from and to miles (@carza/shared), as for cars.
create function public.search_service_shops(
  p_category public.service_category default null,
  p_lat double precision default null,
  p_lng double precision default null,
  p_radius_miles integer default 50,
  p_limit integer default 24,
  p_offset integer default 0
)
returns table (
  dealership_id uuid,
  slug text,
  name text,
  description text,
  categories public.service_category[],
  phone text,
  website text,
  address_line1 text,
  address_line2 text,
  city text,
  region text,
  postal_code text,
  opening_hours jsonb,
  timezone text,
  logo_path text,
  cover_path text,
  distance_m double precision,
  total_count bigint
)
language sql
stable
security invoker
set search_path = ''
as $$
  with params as (
    select
      case when p_lat is not null and p_lng is not null
        then extensions.st_setsrid(extensions.st_makepoint(p_lng, p_lat), 4326)::extensions.geography
      end as origin,
      least(greatest(coalesce(p_radius_miles, 50), 1), 500) * 1609.344 as radius_m,
      least(greatest(coalesce(p_limit, 24), 1), 48) as lim,
      least(greatest(coalesce(p_offset, 0), 0), 1000) as off
  ),
  matches as (
    select
      s.dealership_id, s.slug, s.name, s.description, s.categories, s.phone, s.website,
      s.address_line1, s.address_line2, s.city, s.region, s.postal_code, s.opening_hours, s.timezone,
      s.logo_path, s.cover_path,
      case when p.origin is not null then extensions.st_distance(s.location, p.origin) end as distance_m
    from public.service_shops s
    cross join params p
    where s.status = 'verified'
      and not s.paused
      and (p_category is null or s.categories @> array[p_category])
      and (p.origin is null or extensions.st_dwithin(s.location, p.origin, p.radius_m))
  )
  select m.*, count(*) over () as total_count
  from matches m
  order by m.distance_m asc nulls last, m.name, m.dealership_id
  limit (select lim from params)
  offset (select off from params);
$$;

revoke all on function public.submit_service_application(
  text, text, text, text, text, text, text, text, text, text, public.service_category[], text, text,
  text, text, text, text, text, text, jsonb
) from public, anon;
revoke all on function public.update_service_application(
  uuid, text, text, text, text, text, text, text, text, text, text, public.service_category[], text,
  text, text, text, text, text, text, text, jsonb, text
) from public, anon;
revoke all on function public.shop_review_version(uuid, text) from public, anon;
revoke all on function public.review_shop_application(uuid, text, text, text, text, text) from public, anon;
revoke all on function public.search_service_shops(
  public.service_category, double precision, double precision, integer, integer, integer
) from public;
grant execute on function public.submit_service_application(
  text, text, text, text, text, text, text, text, text, text, public.service_category[], text, text,
  text, text, text, text, text, text, jsonb
) to authenticated;
grant execute on function public.update_service_application(
  uuid, text, text, text, text, text, text, text, text, text, text, public.service_category[], text,
  text, text, text, text, text, text, text, jsonb, text
) to authenticated;
grant execute on function public.shop_review_version(uuid, text) to authenticated;
grant execute on function public.review_shop_application(uuid, text, text, text, text, text) to authenticated;
grant execute on function public.search_service_shops(
  public.service_category, double precision, double precision, integer, integer, integer
) to anon, authenticated;
