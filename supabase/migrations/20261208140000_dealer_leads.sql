-- Dealer leads and test drives.
--
-- * A buyer's conversation with a dealership is a lead, with a status the dealer manages: new,
--   in progress (set automatically on the dealer's first reply), won, lost.
-- * A confirmed test drive can be moved to another time, and the buyer is told.
-- * Leads and test drives hold buyers' names and messages. A dealership that isn't approved right now
--   (pending, declined, suspended) can no longer read them through the API, not just "not act on them".
-- * New leads, lead status changes and every test-drive step are written to the audit log.
--
-- Additive, except the two access rules above, which only narrow who can read.

-- ---------------------------------------------------------------------------
-- Lead status
-- ---------------------------------------------------------------------------
create type public.lead_status as enum ('new', 'in_progress', 'won', 'lost');

-- Only meaningful for conversations with a dealership; direct messages ignore it.
alter table public.conversations add column lead_status public.lead_status not null default 'new';

-- "Jordan Reyes · 2024 Toyota Camry", for the audit trail.
create function private.lead_label(p_conversation public.conversations)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select concat_ws(
    ' · ',
    (select p.display_name from public.profiles p where p.id = p_conversation.created_by),
    private.listing_title(p_conversation.listing_id)
  );
$$;

revoke all on function private.lead_label(public.conversations) from public;

-- Dealer staff read and answer a lead only while Carza approves of the dealership.
create or replace function private.is_conversation_member(p_conversation_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.conversation_participants p
    where p.conversation_id = p_conversation_id and p.user_id = (select auth.uid())
  ) or exists (
    select 1 from public.conversations c
    where c.id = p_conversation_id
      and c.dealership_id is not null
      and private.can_act_for_dealership(c.dealership_id)
  );
$$;

-- A new lead goes on the record.
create function private.conversations_audit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.audit(
    new.dealership_id, 'lead.received', 'lead', new.id, 'New lead', private.lead_label(new)
  );
  return null;
end;
$$;

create trigger conversations_audit
  after insert on public.conversations
  for each row
  when (new.dealership_id is not null)
  execute function private.conversations_audit();

-- Marks a lead in progress, won or lost. Any member of the approved dealership.
create function public.set_lead_status(p_conversation_id uuid, p_status public.lead_status)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_conv public.conversations;
begin
  select * into v_conv from public.conversations c where c.id = p_conversation_id for update;
  -- Same answer for "no such lead" and "not yours".
  if v_conv.id is null or v_conv.dealership_id is null
     or not private.can_act_for_dealership(v_conv.dealership_id) then
    raise exception 'Lead not found' using errcode = 'P0002';
  end if;
  if v_conv.lead_status = p_status then
    return;
  end if;
  update public.conversations set lead_status = p_status where id = p_conversation_id;
  perform private.audit(
    v_conv.dealership_id, 'lead.status_changed', 'lead', p_conversation_id,
    'Lead marked ' || replace(p_status::text, '_', ' '), private.lead_label(v_conv),
    jsonb_build_object('from', v_conv.lead_status, 'to', p_status)
  );
end;
$$;

revoke all on function public.set_lead_status(uuid, public.lead_status) from public, anon;
grant execute on function public.set_lead_status(uuid, public.lead_status) to authenticated;

-- Message bookkeeping, as before, plus: the dealer's first reply moves a new lead to in progress.
create or replace function private.messages_after_insert()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_conv public.conversations;
  v_sender_is_dealer boolean;
  v_sender_name text;
  v_data jsonb;
  v_recipient uuid;
  v_to_dealer boolean;
begin
  select * into v_conv from public.conversations where id = new.conversation_id;

  -- A dealership that has lost its approval takes no new messages: its team can no longer read the
  -- thread, so nothing a buyer writes should reach them (or their phones and inboxes) either.
  if v_conv.dealership_id is not null and not private.is_verified_dealership(v_conv.dealership_id) then
    raise exception 'This dealership isn''t taking messages on Carza right now.' using errcode = 'P0001';
  end if;

  v_sender_is_dealer := v_conv.dealership_id is not null and exists (
    select 1 from public.dealership_members m
    where m.dealership_id = v_conv.dealership_id and m.user_id = new.sender_id
  );

  if v_sender_is_dealer then
    select d.name into v_sender_name from public.dealerships d where d.id = v_conv.dealership_id;
    update public.conversations
      set last_message_at = new.created_at,
          dealership_last_read_at = new.created_at,
          lead_status = case when lead_status = 'new' then 'in_progress' else lead_status end
      where id = v_conv.id;
    if v_conv.lead_status = 'new' then
      perform private.audit(
        v_conv.dealership_id, 'lead.status_changed', 'lead', v_conv.id, 'Lead answered',
        private.lead_label(v_conv), jsonb_build_object('from', 'new', 'to', 'in_progress')
      );
    end if;
  else
    select p.display_name into v_sender_name from public.profiles p where p.id = new.sender_id;
    update public.conversations set last_message_at = new.created_at where id = v_conv.id;
    update public.conversation_participants set last_read_at = new.created_at
      where conversation_id = v_conv.id and user_id = new.sender_id;
  end if;

  v_data := jsonb_build_object(
    'conversation_id', v_conv.id,
    'listing_id', v_conv.listing_id,
    'dealership_id', v_conv.dealership_id,
    'sender_name', coalesce(v_sender_name, 'Someone'),
    'preview', left(new.body, 100)
  );

  -- `to_dealer` tells the app which side the recipient is on, so the notification opens the right screen.
  for v_recipient, v_to_dealer in
    select p.user_id, false from public.conversation_participants p
    where p.conversation_id = v_conv.id and p.user_id is distinct from new.sender_id
    union
    select m.user_id, true from public.dealership_members m
    where v_conv.dealership_id is not null and not v_sender_is_dealer
      and m.dealership_id = v_conv.dealership_id and m.user_id is distinct from new.sender_id
  loop
    -- One unread notification per thread: bump it instead of piling up.
    insert into public.notifications (user_id, type, data)
    values (v_recipient, 'new_message', v_data || jsonb_build_object('to_dealer', v_to_dealer))
    on conflict (user_id, (data ->> 'conversation_id')) where type = 'new_message' and read_at is null
    do update set data = excluded.data, created_at = now();
  end loop;

  return null;
end;
$$;

-- ---------------------------------------------------------------------------
-- Test drives
-- ---------------------------------------------------------------------------
drop policy "Requesters and the dealership see test drives" on public.test_drive_requests;
create policy "Requesters and the approved dealership see test drives" on public.test_drive_requests
  for select to authenticated
  using (
    requester_id = (select auth.uid()) or private.can_act_for_dealership(dealership_id)
  );

-- Test-drive notifications, as before, plus which side the recipient is on (`to_dealer`), so the app
-- opens the dealer's screen for staff and the member's own list for the buyer.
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
  v_data jsonb;
  v_member uuid;
begin
  v_data := jsonb_build_object(
    'test_drive_id', p_request.id,
    'listing_id', p_request.listing_id,
    'dealership_id', p_request.dealership_id,
    'confirmed_time', p_request.confirmed_time,
    'to_dealer', p_to_dealer
  );
  if p_to_dealer then
    for v_member in select m.user_id from public.dealership_members m where m.dealership_id = p_request.dealership_id loop
      perform private.notify(v_member, p_type, v_data);
    end loop;
  else
    perform private.notify(p_request.requester_id, p_type, v_data);
  end if;
end;
$$;

insert into private.rate_limit_buckets (bucket, max_count, window_seconds) values
  ('test_drive_reschedule', 12, 3600);

-- Moves a confirmed test drive to another time and tells the buyer. Dealership staff only.
create function public.reschedule_test_drive(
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
    jsonb_build_object(
      'test_drive_id', v_request.id,
      'listing_id', v_request.listing_id,
      'dealership_id', v_request.dealership_id,
      'confirmed_time', v_request.confirmed_time,
      'to_dealer', false,
      'rescheduled', true
    )
  );
end;
$$;

revoke all on function public.reschedule_test_drive(uuid, timestamptz, text) from public, anon;
grant execute on function public.reschedule_test_drive(uuid, timestamptz, text) to authenticated;

-- Every step of a test drive goes on the record.
create function private.test_drive_requests_audit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_title text := coalesce(private.listing_title(new.listing_id), 'Vehicle');
  v_action text;
  v_summary text;
begin
  if tg_op = 'INSERT' then
    v_action := 'requested';
    v_summary := 'Test drive requested';
  elsif new.status is distinct from old.status then
    v_action := new.status::text;
    v_summary := 'Test drive ' || new.status::text;
  elsif new.confirmed_time is distinct from old.confirmed_time then
    v_action := 'rescheduled';
    v_summary := 'Test drive moved';
  else
    return null;
  end if;
  perform private.audit(
    new.dealership_id, 'test_drive.' || v_action, 'test_drive', new.id, v_summary,
    v_title || coalesce(
      ' · ' || to_char(
        new.confirmed_time at time zone (
          select d.timezone from public.dealerships d where d.id = new.dealership_id
        ),
        'Mon FMDD, FMHH12:MI AM'
      ),
      ''
    ),
    jsonb_build_object('status', new.status, 'confirmed_time', new.confirmed_time)
  );
  return null;
end;
$$;

create trigger test_drive_requests_audit
  after insert or update on public.test_drive_requests
  for each row execute function private.test_drive_requests_audit();
