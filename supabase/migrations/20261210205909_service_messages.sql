-- Service messages: a member can message a service shop inside Carza, and the shop's team answers from
-- one inbox, as a dealership's team does for leads (the owner, 2026-12-10).
--
-- This is the messaging that already exists, not a second one. A service conversation is a row in
-- conversations with the business in dealership_id (so the team inbox, its shared read state, the
-- notifications and the email all work as they do for a lead) and the shop in the new service_shop_id
-- (so it can be told apart from a car lead). It is between one member and the business, and it is not
-- about a car.
--
-- * The column is needed: "has a dealership and no listing" does not mean "service". A car lead looks
--   the same once its listing has been deleted.
-- * One thread per member per shop. A new one needs a listing the public can see.
-- * The team reads and answers while the SHOP is approved, whatever the business's standing as a dealer.
--   (A car lead still needs the dealer approval, whatever the shop's.) A shop that is suspended or
--   declined takes no new messages. One its owner has merely paused keeps the threads it has.
-- * A new thread and the shop's first answer go on the business's record as an inquiry.
--
-- Additive. For car leads and direct messages every function below does exactly what it did; each
-- changed one says what is new.

alter table public.conversations
  add column service_shop_id uuid references public.service_shops (dealership_id) on delete cascade,
  -- A service thread belongs to that shop's business and is about no car. (Direct messages have no
  -- business at all, so conversations_dm_pair already keeps them from being one.)
  add constraint conversations_service_shop check (
    service_shop_id is null
    or (dealership_id is not distinct from service_shop_id and listing_id is null)
  );

-- One thread per (shop, member).
create unique index conversations_service_member_uniq on public.conversations (service_shop_id, created_by)
  where service_shop_id is not null;
-- The shop's inbox, newest first. Also covers the foreign key.
create index conversations_service_shop_idx on public.conversations (service_shop_id, last_message_at desc)
  where service_shop_id is not null;

-- ---------------------------------------------------------------------------
-- Who is in a conversation
-- ---------------------------------------------------------------------------
-- As before for participants and for a dealership's staff on a lead. New: on a service thread the
-- team is in while Carza approves of the SHOP.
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
      and case when c.service_shop_id is null
        then private.can_act_for_dealership(c.dealership_id)
        else private.can_act_for_service_shop(c.dealership_id)
      end
  );
$$;

-- Write-side, the same way.
create or replace function private.can_post_in_conversation(p_conversation_id uuid)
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
      and case when c.service_shop_id is null
        then private.can_act_for_dealership(c.dealership_id)
        else private.can_act_for_service_shop(c.dealership_id)
      end
  );
$$;

-- ---------------------------------------------------------------------------
-- The record
-- ---------------------------------------------------------------------------
-- A new lead goes on the record, as before. New: a new service thread goes on it as an inquiry.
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
  else
    perform private.audit(
      new.dealership_id, 'lead.received', 'lead', new.id, 'New lead', private.lead_label(new)
    );
  end if;
  return null;
end;
$$;

-- Marks a lead in progress, won or lost, as before. New: a service inquiry is not a lead (won and lost
-- are about selling a car), so it gets the answer a stranger's lead gets.
create or replace function public.set_lead_status(p_conversation_id uuid, p_status public.lead_status)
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
  if v_conv.id is null or v_conv.dealership_id is null or v_conv.service_shop_id is not null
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

-- ---------------------------------------------------------------------------
-- Message bookkeeping
-- ---------------------------------------------------------------------------
-- As before for leads and direct messages. New, for a service thread: the shop's approval is what
-- decides whether messages are taken; the team's replies carry the name on the listing; the shop's
-- first answer goes on the record as an inquiry answered; and the notification says kind = 'service'
-- (with the listing's name, and no listing_id) so the app opens the right inbox.
-- New for every thread with a business: whoever started it is the customer in it, even if they have
-- joined that business's team since. Their messages are theirs, not the business's, and the rest of
-- the team is told about them.
create or replace function private.messages_after_insert()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_conv public.conversations;
  v_service boolean;
  v_shop_name text;
  v_sender_is_dealer boolean;
  v_sender_name text;
  v_data jsonb;
  v_recipient uuid;
  v_to_dealer boolean;
begin
  select * into v_conv from public.conversations where id = new.conversation_id;
  v_service := v_conv.service_shop_id is not null;

  -- A business that has lost its approval takes no new messages: its team can no longer read the
  -- thread, so nothing a member writes should reach them (or their phones and inboxes) either. For a
  -- lead that is the dealer approval; for a service thread, the shop's.
  if v_service then
    select s.name into v_shop_name from public.service_shops s
    where s.dealership_id = v_conv.service_shop_id and s.status = 'verified';
    if v_shop_name is null then
      raise exception 'This shop isn''t taking messages on Carza right now.' using errcode = 'P0001';
    end if;
  elsif v_conv.dealership_id is not null and not private.is_verified_dealership(v_conv.dealership_id) then
    raise exception 'This dealership isn''t taking messages on Carza right now.' using errcode = 'P0001';
  end if;

  v_sender_is_dealer := v_conv.dealership_id is not null
    and new.sender_id is distinct from v_conv.created_by
    and exists (
      select 1 from public.dealership_members m
      where m.dealership_id = v_conv.dealership_id and m.user_id = new.sender_id
    );

  if v_sender_is_dealer then
    if v_service then
      v_sender_name := v_shop_name;
    else
      select d.name into v_sender_name from public.dealerships d where d.id = v_conv.dealership_id;
    end if;
    update public.conversations
      set last_message_at = new.created_at,
          dealership_last_read_at = new.created_at,
          lead_status = case when lead_status = 'new' then 'in_progress' else lead_status end
      where id = v_conv.id;
    if v_conv.lead_status = 'new' then
      if v_service then
        perform private.audit(
          v_conv.dealership_id, 'inquiry.answered', 'inquiry', v_conv.id, 'Inquiry answered',
          private.lead_label(v_conv), jsonb_build_object('from', 'new', 'to', 'in_progress')
        );
      else
        perform private.audit(
          v_conv.dealership_id, 'lead.status_changed', 'lead', v_conv.id, 'Lead answered',
          private.lead_label(v_conv), jsonb_build_object('from', 'new', 'to', 'in_progress')
        );
      end if;
    end if;
  else
    select p.display_name into v_sender_name from public.profiles p where p.id = new.sender_id;
    update public.conversations set last_message_at = new.created_at where id = v_conv.id;
    update public.conversation_participants set last_read_at = new.created_at
      where conversation_id = v_conv.id and user_id = new.sender_id;
  end if;

  if v_service then
    v_data := jsonb_build_object(
      'conversation_id', v_conv.id,
      'dealership_id', v_conv.dealership_id,
      'dealership_name', v_shop_name,
      'sender_name', coalesce(v_sender_name, 'Someone'),
      'preview', left(new.body, 100),
      'kind', 'service'
    );
  else
    v_data := jsonb_build_object(
      'conversation_id', v_conv.id,
      'listing_id', v_conv.listing_id,
      'dealership_id', v_conv.dealership_id,
      'sender_name', coalesce(v_sender_name, 'Someone'),
      'preview', left(new.body, 100)
    );
  end if;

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
-- Starting a thread with a shop
-- ---------------------------------------------------------------------------
-- Sends a member's message to a service shop and returns the thread's id. The first message opens the
-- thread (the shop has to be listed: approved, and not paused); later ones continue it. Starting is
-- rate limited, like any conversation; every message is, by the trigger on messages.
create function public.start_service_conversation(p_dealership_id uuid, p_body text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_conv_id uuid;
begin
  if v_uid is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;
  if private.is_dealership_member(p_dealership_id) then
    raise exception 'You can''t message your own shop.' using errcode = 'P0001';
  end if;

  select c.id into v_conv_id from public.conversations c
  where c.service_shop_id = p_dealership_id and c.created_by = v_uid;

  if v_conv_id is null then
    -- Same answer for "no such shop" and "not listed right now", so ids can't be probed.
    if not exists (
      select 1 from public.service_shops s
      where s.dealership_id = p_dealership_id and s.status = 'verified' and not s.paused
    ) then
      raise exception 'This shop is not available.' using errcode = 'P0002';
    end if;
    perform private.enforce_rate_limit('conversation_start');

    -- ON CONFLICT: two first messages sent at the same moment land in one thread instead of failing.
    insert into public.conversations (dealership_id, service_shop_id, created_by)
    values (p_dealership_id, p_dealership_id, v_uid)
    on conflict (service_shop_id, created_by) where service_shop_id is not null do nothing
    returning id into v_conv_id;

    if v_conv_id is null then
      select c.id into v_conv_id from public.conversations c
      where c.service_shop_id = p_dealership_id and c.created_by = v_uid;
    end if;

    insert into public.conversation_participants (conversation_id, user_id)
    values (v_conv_id, v_uid)
    on conflict do nothing;
  end if;

  -- The trigger on messages refuses this if the shop has lost its approval since the thread began.
  insert into public.messages (conversation_id, sender_id, body) values (v_conv_id, v_uid, p_body);
  return v_conv_id;
end;
$$;

revoke all on function public.start_service_conversation(uuid, text) from public, anon;
grant execute on function public.start_service_conversation(uuid, text) to authenticated;

-- ---------------------------------------------------------------------------
-- A member's own threads with shops
-- ---------------------------------------------------------------------------
-- Who each of the caller's service threads is with, whether that shop is still listed, and whether it
-- still takes messages. A member can read a listing only while it is public, so without this a thread
-- would lose its name the day the shop paused its listing (which it may do at any time, and the thread
-- stays open) or lost its approval. This gives the member what they already knew when they wrote: the
-- shop's name and its page's address, and nothing else about it. Only ever the caller's own threads;
-- p_conversation_id narrows it to one.
create function public.my_service_threads(p_conversation_id uuid default null)
returns table (
  conversation_id uuid,
  shop_id uuid,
  shop_name text,
  shop_slug text,
  -- In Services right now: approved, and not paused. Its page can be opened.
  listed boolean,
  -- Still takes messages: approved, paused or not.
  open boolean,
  last_message_at timestamptz,
  last_read_at timestamptz
)
language sql
stable
security definer
set search_path = ''
as $$
  select c.id, s.dealership_id, s.name, s.slug,
    s.status = 'verified' and not s.paused,
    s.status = 'verified',
    c.last_message_at, p.last_read_at
  from public.conversations c
  join public.service_shops s on s.dealership_id = c.service_shop_id
  join public.conversation_participants p
    on p.conversation_id = c.id and p.user_id = (select auth.uid())
  where c.created_by = (select auth.uid())
    and (p_conversation_id is null or c.id = p_conversation_id)
  order by c.last_message_at desc
  limit 50;
$$;

revoke all on function public.my_service_threads(uuid) from public, anon;
grant execute on function public.my_service_threads(uuid) to authenticated;
