-- One business, several kinds (the owner, 2026-12-10): "A business can add Dealer, Service and Parts
-- under the same login and team. Carza approves each kind separately."
--
-- Until now the only way to apply for a shop was as a NEW business (submit_service_application,
-- submit_parts_application). add_service_shop() and add_parts_shop() apply for a shop UNDER a business
-- the caller already owns: a dealership adds its service department or its parts counter, a service
-- shop adds parts, a parts shop adds services. The business, its login and its team stay what they
-- are; the new shop waits (pending, private, no tools) for Carza like any other, and the same review
-- decides.
--
-- Two rules hold it together:
--   1. A shop is added only to a business Carza has already approved for something. Carza then knows
--      the business, and its owner can open its settings, which is where the business's own details
--      are kept right from then on.
--   2. A shop that was added says nothing about the business itself. Its application, and every
--      correction of it (update_added_service_shop, update_added_parts_shop), writes the shop and who
--      applied, never the business's name, address, contacts or website.
--
-- Additive: new functions, and one condition more in update_service_application().

-- The legal name and state a business is already known to Carza by: from its dealer application, or
-- from an application for its other shop. (A business with neither does not exist: every business is
-- made by one of the three applications.)
create function private.business_identity(p_dealership_id uuid)
returns table (legal_name text, registration_state text)
language sql
stable
security definer
set search_path = ''
as $$
  select x.legal_name, x.registration_state
  from (
    select a.legal_name, a.license_state as registration_state, 0 as rank, a.created_at
    from public.dealer_applications a where a.dealership_id = p_dealership_id
    union all
    select a.legal_name, a.registration_state, 1, a.created_at
    from public.shop_applications a where a.dealership_id = p_dealership_id
  ) as x
  order by x.rank, x.created_at
  limit 1;
$$;

revoke all on function private.business_identity(uuid) from public, anon, authenticated;

-- What both functions check before anything is made, and what they then need of the business. Raises
-- for anyone who may not apply for this business. Locks the business row, as every application edit
-- and every decision does first.
create function private.business_for_new_shop(p_dealership_id uuid, p_kind text)
returns public.dealerships
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_business public.dealerships;
begin
  if v_uid is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;
  if not exists (select 1 from auth.users u where u.id = v_uid and u.email_confirmed_at is not null) then
    raise exception 'Confirm your email address first.' using errcode = '42501';
  end if;
  -- The owner only, and the same answer whether the business doesn't exist or isn't theirs.
  select d.* into v_business from public.dealerships d where d.id = p_dealership_id for update;
  if v_business.id is null or not private.is_dealership_member(p_dealership_id, 'owner') then
    raise exception 'Only the owner of a business can add a shop to it.' using errcode = '42501';
  end if;
  -- Rule 1: Carza has approved the business for something (its dealership, or its other shop). Until
  -- then the way to apply for a shop is as a new business.
  if not private.is_approved_business(p_dealership_id) then
    raise exception 'A shop can be added once Carza has approved this business.' using errcode = 'P0001';
  end if;
  perform private.enforce_rate_limit('shop_apply');

  if (p_kind = 'service' and exists (
        select 1 from public.service_shops s where s.dealership_id = p_dealership_id))
     or (p_kind = 'parts' and exists (
        select 1 from public.parts_shops s where s.dealership_id = p_dealership_id)) then
    raise exception 'This business already has a % shop.', p_kind using errcode = 'P0001';
  end if;
  -- One open application of a kind at a time, across everything they own: the rule a new business's
  -- application follows (submit_service_application, submit_parts_application).
  if (p_kind = 'service' and exists (
        select 1 from public.service_shops s
        join public.dealership_members m on m.dealership_id = s.dealership_id
        where m.user_id = v_uid and m.role = 'owner' and s.status in ('pending', 'needs_info')))
     or (p_kind = 'parts' and exists (
        select 1 from public.parts_shops s
        join public.dealership_members m on m.dealership_id = s.dealership_id
        where m.user_id = v_uid and m.role = 'owner' and s.status in ('pending', 'needs_info'))) then
    raise exception 'You already have a % shop application in review.', p_kind using errcode = 'P0001';
  end if;
  return v_business;
end;
$$;

revoke all on function private.business_for_new_shop(uuid, text) from public, anon, authenticated;

-- Applies for a service shop under a business the caller owns. The listing is named for the business
-- unless another name is given ("Lakeside Toyota Honda Service"), is placed by the business's ZIP code
-- unless another is given, and keeps the business's clock. The business's own row is not touched.
create function public.add_service_shop(
  p_dealership_id uuid,
  p_representative_name text,
  p_representative_title text,
  p_categories public.service_category[],
  p_name text default null,
  p_description text default null,
  p_shop_phone text default null,
  p_shop_postal_code text default null,
  p_shop_address_line1 text default null,
  p_shop_address_line2 text default null,
  p_opening_hours jsonb default null,
  p_registration_number text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_business public.dealerships := private.business_for_new_shop(p_dealership_id, 'service');
  v_name text := coalesce(nullif(btrim(p_name), ''), v_business.name);
begin
  if coalesce(cardinality(p_categories), 0) = 0 then
    raise exception 'Choose at least one service.' using errcode = '22023';
  end if;

  insert into public.service_shops (
    dealership_id, name, description, categories, phone, address_line1, address_line2, opening_hours,
    timezone, postal_code
  ) values (
    p_dealership_id, v_name, nullif(btrim(p_description), ''), p_categories,
    nullif(btrim(p_shop_phone), ''), nullif(btrim(p_shop_address_line1), ''),
    nullif(btrim(p_shop_address_line2), ''), p_opening_hours, v_business.timezone,
    coalesce(nullif(btrim(p_shop_postal_code), ''), substring(v_business.postal_code from '^[0-9]{5}'))
  );

  insert into public.shop_applications (
    dealership_id, kind, legal_name, registration_state, registration_number, representative_name,
    representative_title
  )
  select p_dealership_id, 'service', i.legal_name, i.registration_state,
    nullif(upper(btrim(p_registration_number)), ''), btrim(p_representative_name),
    btrim(p_representative_title)
  from private.business_identity(p_dealership_id) as i;

  perform private.audit(
    p_dealership_id, 'application.submitted', 'application', p_dealership_id,
    'Service shop application submitted', v_name, jsonb_build_object('kind', 'service', 'added', true)
  );
end;
$$;

-- Applies for a parts shop under a business the caller owns. Every price will link to the business's
-- website, so it must have one already (its settings), on a plain host: the shop does not get a
-- website of its own.
create function public.add_parts_shop(
  p_dealership_id uuid,
  p_representative_name text,
  p_representative_title text,
  p_categories public.part_category[],
  p_name text default null,
  p_description text default null,
  p_shop_phone text default null,
  p_shop_postal_code text default null,
  p_registration_number text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_business public.dealerships := private.business_for_new_shop(p_dealership_id, 'parts');
  v_name text := coalesce(nullif(btrim(p_name), ''), v_business.name);
begin
  if private.url_host(v_business.website) is null then
    raise exception 'Add your website in your business settings first: every price links to it.'
      using errcode = '22023';
  end if;
  if coalesce(cardinality(p_categories), 0) = 0 then
    raise exception 'Choose at least one category.' using errcode = '22023';
  end if;

  insert into public.parts_shops (dealership_id, name, description, categories, phone, postal_code)
  values (
    p_dealership_id, v_name, nullif(btrim(p_description), ''), p_categories,
    nullif(btrim(p_shop_phone), ''),
    coalesce(nullif(btrim(p_shop_postal_code), ''), substring(v_business.postal_code from '^[0-9]{5}'))
  );

  insert into public.shop_applications (
    dealership_id, kind, legal_name, registration_state, registration_number, representative_name,
    representative_title
  )
  select p_dealership_id, 'parts', i.legal_name, i.registration_state,
    nullif(upper(btrim(p_registration_number)), ''), btrim(p_representative_name),
    btrim(p_representative_title)
  from private.business_identity(p_dealership_id) as i;

  perform private.audit(
    p_dealership_id, 'application.submitted', 'application', p_dealership_id,
    'Parts shop application submitted', v_name, jsonb_build_object('kind', 'parts', 'added', true)
  );
end;
$$;

revoke all on function public.add_service_shop(
  uuid, text, text, public.service_category[], text, text, text, text, text, text, jsonb, text
) from public, anon;
revoke all on function public.add_parts_shop(
  uuid, text, text, public.part_category[], text, text, text, text, text
) from public, anon;
grant execute on function public.add_service_shop(
  uuid, text, text, public.service_category[], text, text, text, text, text, text, jsonb, text
) to authenticated;
grant execute on function public.add_parts_shop(
  uuid, text, text, public.part_category[], text, text, text, text, text
) to authenticated;

-- ---------------------------------------------------------------------------
-- Correcting the application of a shop that was added to a business
-- ---------------------------------------------------------------------------

-- Whether a shop was added to a business, rather than being all the business is: the business has
-- applied to sell cars, or runs the other kind of shop as well. Null for a business that doesn't exist.
create function private.is_added_shop(p_dealership_id uuid, p_kind text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select d.verification_status is not null
    or case p_kind
      when 'service' then exists (
        select 1 from public.parts_shops s where s.dealership_id = d.id)
      when 'parts' then exists (
        select 1 from public.service_shops s where s.dealership_id = d.id)
      else false
    end
  from public.dealerships d
  where d.id = p_dealership_id;
$$;

revoke all on function private.is_added_shop(uuid, text) from public, anon, authenticated;

-- What both corrections below check before anything is written, and what they then need of the
-- business. Locks the business row, then the shop's: the order Carza's decision locks them in, so a
-- correction and a decision take turns.
create function private.business_for_added_shop(p_dealership_id uuid, p_kind text)
returns public.dealerships
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_business public.dealerships;
begin
  select d.* into v_business from public.dealerships d where d.id = p_dealership_id for update;
  if p_kind = 'service' then
    perform 1 from public.service_shops s where s.dealership_id = p_dealership_id for update;
  else
    perform 1 from public.parts_shops s where s.dealership_id = p_dealership_id for update;
  end if;
  -- The owner only, and only while Carza hasn't decided: the rule every shop application follows. And
  -- only a shop that was added: the application of a shop that is all its business is carries the
  -- business's own details too, and is corrected whole (update_service_application,
  -- update_parts_application). One answer for all of it, and for a shop that doesn't exist.
  if not coalesce(
    private.can_edit_shop_application(p_dealership_id, p_kind)
      and private.is_added_shop(p_dealership_id, p_kind),
    false
  ) then
    raise exception 'This application can''t be changed.' using errcode = '42501';
  end if;
  perform private.enforce_rate_limit('shop_application_update');
  return v_business;
end;
$$;

revoke all on function private.business_for_added_shop(uuid, text) from public, anon, authenticated;

-- Corrects the open application of a service shop that was added to a business, and sends it back to
-- Carza. It takes what add_service_shop() takes and a note for the reviewer, and writes what that
-- wrote: the listing and who applied. Rule 2: nothing of the business itself.
create function public.update_added_service_shop(
  p_dealership_id uuid,
  p_representative_name text,
  p_representative_title text,
  p_categories public.service_category[],
  p_name text default null,
  p_description text default null,
  p_shop_phone text default null,
  p_shop_postal_code text default null,
  p_shop_address_line1 text default null,
  p_shop_address_line2 text default null,
  p_opening_hours jsonb default null,
  p_registration_number text default null,
  p_note text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_business public.dealerships := private.business_for_added_shop(p_dealership_id, 'service');
  v_status public.verification_status;
begin
  if coalesce(cardinality(p_categories), 0) = 0 then
    raise exception 'Choose at least one service.' using errcode = '22023';
  end if;

  select s.status into v_status from public.service_shops s where s.dealership_id = p_dealership_id;
  update public.service_shops set
    name = coalesce(nullif(btrim(p_name), ''), v_business.name),
    description = nullif(btrim(p_description), ''),
    categories = p_categories,
    phone = nullif(btrim(p_shop_phone), ''),
    address_line1 = nullif(btrim(p_shop_address_line1), ''),
    address_line2 = nullif(btrim(p_shop_address_line2), ''),
    opening_hours = p_opening_hours,
    postal_code = coalesce(
      nullif(btrim(p_shop_postal_code), ''), substring(v_business.postal_code from '^[0-9]{5}')),
    status = 'pending'
  where dealership_id = p_dealership_id;

  update public.shop_applications set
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
    jsonb_build_object('kind', 'service', 'added', true)
  );
end;
$$;

-- The same for a parts shop that was added to a business.
create function public.update_added_parts_shop(
  p_dealership_id uuid,
  p_representative_name text,
  p_representative_title text,
  p_categories public.part_category[],
  p_name text default null,
  p_description text default null,
  p_shop_phone text default null,
  p_shop_postal_code text default null,
  p_registration_number text default null,
  p_note text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_business public.dealerships := private.business_for_added_shop(p_dealership_id, 'parts');
  v_status public.verification_status;
begin
  if private.url_host(v_business.website) is null then
    raise exception 'Add your website in your business settings first: every price links to it.'
      using errcode = '22023';
  end if;
  if coalesce(cardinality(p_categories), 0) = 0 then
    raise exception 'Choose at least one category.' using errcode = '22023';
  end if;

  select s.status into v_status from public.parts_shops s where s.dealership_id = p_dealership_id;
  update public.parts_shops set
    name = coalesce(nullif(btrim(p_name), ''), v_business.name),
    description = nullif(btrim(p_description), ''),
    categories = p_categories,
    phone = nullif(btrim(p_shop_phone), ''),
    postal_code = coalesce(
      nullif(btrim(p_shop_postal_code), ''), substring(v_business.postal_code from '^[0-9]{5}')),
    status = 'pending'
  where dealership_id = p_dealership_id;

  update public.shop_applications set
    registration_number = nullif(upper(btrim(p_registration_number)), ''),
    representative_name = btrim(p_representative_name),
    representative_title = btrim(p_representative_title),
    applicant_note = nullif(btrim(p_note), ''),
    submitted_at = now()
  where dealership_id = p_dealership_id and kind = 'parts';

  perform private.audit(
    p_dealership_id,
    case when v_status = 'needs_info' then 'application.resubmitted' else 'application.updated' end,
    'application', p_dealership_id,
    case when v_status = 'needs_info' then 'Parts shop application sent back to Carza'
      else 'Parts shop application updated' end,
    nullif(btrim(p_note), ''),
    jsonb_build_object('kind', 'parts', 'added', true)
  );
end;
$$;

revoke all on function public.update_added_service_shop(
  uuid, text, text, public.service_category[], text, text, text, text, text, text, jsonb, text, text
) from public, anon;
revoke all on function public.update_added_parts_shop(
  uuid, text, text, public.part_category[], text, text, text, text, text, text
) from public, anon;
grant execute on function public.update_added_service_shop(
  uuid, text, text, public.service_category[], text, text, text, text, text, text, jsonb, text, text
) to authenticated;
grant execute on function public.update_added_parts_shop(
  uuid, text, text, public.part_category[], text, text, text, text, text, text
) to authenticated;

-- ---------------------------------------------------------------------------
-- The whole application of a shop that is all its business is
-- ---------------------------------------------------------------------------
-- update_service_application() rewrites the business's own row from the application, because for a
-- business that IS its service shop the two are one thing. It already left a dealership's row alone.
-- Now that a business can hold a parts shop too, it leaves that business's row alone as well: word
-- for word the function it replaces, but for the one condition marked "New". (update_parts_application
-- has the same condition for a business with a service shop, where it is defined.) Replacing it keeps
-- its grants.
--
-- The app corrects an added shop with update_added_service_shop() above, which asks for nothing of the
-- business. This function still answers for one if it is called directly, and rule 2 holds here too.
create or replace function public.update_service_application(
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
  where id = p_dealership_id
    and verification_status is null
    -- New: nor once the business runs a parts shop as well. Its name and details are then not this
    -- application's to rewrite either (an added service shop has its own name on its listing).
    and not exists (select 1 from public.parts_shops p where p.dealership_id = p_dealership_id);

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
