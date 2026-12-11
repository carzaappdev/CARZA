-- Carza can always suspend.
--
-- A decision on a dealership is refused when the dealership's details changed after the reviewer's
-- screen was drawn (p_seen_version): Carza only ever approves what it actually saw. But an approved
-- dealership can edit its own details whenever it likes, so the same rule let it block its own
-- suspension: keep editing, and every "suspend" arrives with a version that is already old.
--
-- Suspending vouches for nothing the dealership says, so it no longer asks for the latest version.
-- Every other decision still does. (review_shop_application() is written the same way from the start.)
--
-- The function is otherwise word for word what it was (20261208120100_dealer_access.sql). Replacing it
-- keeps its grants.

create or replace function public.review_dealer_application(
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
  -- Not for a suspension (see the top of this file).
  if p_action is distinct from 'suspend'
     and p_seen_version is distinct from private.dealer_application_version(p_dealership_id) then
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
