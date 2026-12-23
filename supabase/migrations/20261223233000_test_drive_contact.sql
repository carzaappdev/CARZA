-- Test drives (Mahdy, 2026-12-23: "Fix everything", to the self-test of Dealer Tools). A dealership can
-- write to a buyer who asked for a test drive without sending a message, and the alerts about a test
-- drive say who asked, which car and when.
--
-- Additive: the app that is live today calls none of the new function and ignores what is new in the
-- alerts, so it works as before.

-- ---------------------------------------------------------------------------
-- Writing to the buyer
-- ---------------------------------------------------------------------------

-- The dealership's message to the buyer of one of its test drives. It goes into their one thread about
-- that car, and opens it when there is none: from then on it is a lead like any other, which the buyer
-- can answer. Staff of the approved dealership only.
create function public.message_test_drive_buyer(p_request_id uuid, p_body text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_request public.test_drive_requests;
  v_conversation_id uuid;
begin
  select * into v_request from public.test_drive_requests where id = p_request_id;
  if v_request.id is null or not private.can_act_for_dealership(v_request.dealership_id) then
    raise exception 'Test drive request not found' using errcode = 'P0002';
  end if;
  -- Nobody can write to a member Carza has suspended. They aren't shown to the dealership either.
  if private.is_suspended(v_request.requester_id) then
    raise exception 'This member can''t be messaged.' using errcode = 'P0001';
  end if;

  select c.id into v_conversation_id from public.conversations c
  where c.listing_id = v_request.listing_id and c.created_by = v_request.requester_id;

  if v_conversation_id is null then
    perform private.enforce_rate_limit('conversation_start');

    -- The buyer's thread, as start_conversation makes it, so that whichever side writes first there is
    -- one. In progress from the start: the dealership has already answered. ON CONFLICT: the buyer (or
    -- a colleague) can write at the same moment.
    insert into public.conversations (listing_id, dealership_id, created_by, lead_status)
    values (v_request.listing_id, v_request.dealership_id, v_request.requester_id, 'in_progress')
    on conflict (listing_id, created_by) where listing_id is not null do nothing
    returning id into v_conversation_id;

    if v_conversation_id is null then
      select c.id into v_conversation_id from public.conversations c
      where c.listing_id = v_request.listing_id and c.created_by = v_request.requester_id;
    end if;

    insert into public.conversation_participants (conversation_id, user_id)
    values (v_conversation_id, v_request.requester_id)
    on conflict do nothing;
  end if;

  insert into public.messages (conversation_id, sender_id, body)
  values (v_conversation_id, auth.uid(), p_body);
  return v_conversation_id;
end;
$$;

revoke all on function public.message_test_drive_buyer(uuid, text) from public, anon;
grant execute on function public.message_test_drive_buyer(uuid, text) to authenticated;

-- As it was (20261210205909_service_messages.sql), with a line of its own for a lead the dealership
-- opened itself: "New lead" is a buyer writing in.
create or replace function private.conversations_audit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.service_shop_id is not null then
    perform private.audit(
      new.dealership_id, 'inquiry.received', 'inquiry', new.id, 'New inquiry', private.lead_label(new)
    );
  elsif new.lead_status = 'in_progress' then
    perform private.audit(
      new.dealership_id, 'lead.opened', 'lead', new.id, 'Buyer messaged', private.lead_label(new)
    );
  else
    perform private.audit(
      new.dealership_id, 'lead.received', 'lead', new.id, 'New lead', private.lead_label(new)
    );
  end if;
  return null;
end;
$$;

-- ---------------------------------------------------------------------------
-- What an alert about a test drive says
-- ---------------------------------------------------------------------------

-- The car is year, make and model, from Carza's own catalog, and the dealership's name is the one Carza
-- approved: both are fit for an email from Carza's address. The buyer's name is whatever they typed: the
-- app shows it, and leaves it out of the email.
create function private.test_drive_data(p_request public.test_drive_requests, p_to_dealer boolean)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_strip_nulls(jsonb_build_object(
    'test_drive_id', p_request.id,
    'listing_id', p_request.listing_id,
    'dealership_id', p_request.dealership_id,
    'dealership_name', d.name,
    'time_zone', d.timezone,
    'proposed_times', p_request.proposed_times,
    'confirmed_time', p_request.confirmed_time,
    'car', (
      select concat_ws(' ', v.year::text, mk.name, md.name)
      from public.listings l
      join public.vehicles v on v.id = l.vehicle_id
      join public.vehicle_models md on md.id = v.model_id
      join public.vehicle_makes mk on mk.id = md.make_id
      where l.id = p_request.listing_id
    ),
    'member_name', case when p_to_dealer then (
      select p.display_name from public.profiles p where p.id = p_request.requester_id
    ) end,
    'to_dealer', p_to_dealer
  ))
  from public.dealerships d
  where d.id = p_request.dealership_id;
$$;
revoke all on function private.test_drive_data(public.test_drive_requests, boolean) from public;

-- As it was (20261208140000_dealer_leads.sql), with the new data.
create or replace function private.test_drive_notify(
  p_request public.test_drive_requests,
  p_type public.notification_type,
  p_to_dealer boolean
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_data jsonb := private.test_drive_data(p_request, p_to_dealer);
  v_member uuid;
begin
  if p_to_dealer then
    for v_member in select m.user_id from public.dealership_members m where m.dealership_id = p_request.dealership_id loop
      perform private.notify(v_member, p_type, v_data);
    end loop;
  else
    perform private.notify(p_request.requester_id, p_type, v_data);
  end if;
end;
$$;

-- As it was (20261208140000_dealer_leads.sql), with the new data.
create or replace function public.reschedule_test_drive(
  p_request_id uuid,
  p_time timestamptz,
  p_note text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_request public.test_drive_requests;
begin
  select * into v_request from public.test_drive_requests where id = p_request_id for update;
  if v_request.id is null or not private.can_act_for_dealership(v_request.dealership_id) then
    raise exception 'Test drive request not found' using errcode = 'P0002';
  end if;
  if v_request.status <> 'confirmed' then
    raise exception 'Only a confirmed test drive can be moved.' using errcode = 'P0001';
  end if;
  if p_time is null or p_time < now() then
    raise exception 'Choose a time in the future.' using errcode = '22023';
  end if;
  if p_time = v_request.confirmed_time then
    return;
  end if;
  -- Each move tells the buyer, so one person can only do it so often.
  perform private.enforce_rate_limit('test_drive_reschedule');

  update public.test_drive_requests
    set confirmed_time = p_time,
        confirmed_end = p_time + make_interval(mins => duration_minutes),
        dealer_note = coalesce(nullif(btrim(p_note), ''), dealer_note)
    where id = p_request_id
    returning * into v_request;

  perform private.notify(
    v_request.requester_id, 'test_drive_confirmed',
    private.test_drive_data(v_request, false) || jsonb_build_object('rescheduled', true)
  );
end;
$$;
