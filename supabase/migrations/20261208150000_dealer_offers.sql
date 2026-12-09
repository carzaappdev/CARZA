-- Offers on dealer listings.
--
-- A signed-in buyer can make an offer on a car that is on sale from an approved dealership. The
-- dealership's staff accept it, counter it, or decline it; the buyer can accept a counter, come back
-- with a new amount, or withdraw. Every step is kept (offer_events), told to the other side, and
-- written to the dealership's audit log.
--
-- Rules the database holds, whatever the app does:
--   * One live offer per buyer per car (open, countered or accepted). No duplicates.
--   * One accepted offer per car at a time.
--   * Each step checks the offer's current state under a row lock, so two people answering at once
--     get one answer and one "already answered".
--   * Accepting an offer is not a sale. The car stays listed until the dealer records the sale; when
--     a car is sold or removed, the offers still in play on it are closed and their buyers told. The
--     one exception: a sale recorded on Carza completes the offer that was accepted on that car.
--   * A buyer sees their own offers only. A dealership sees offers on its own cars only.
--   * If a buyer deletes their account, their offers in play are withdrawn; the history stays.
--
-- Purely additive.

create type public.offer_status as enum (
  'open',       -- waiting for the dealer
  'countered',  -- the dealer named another price; waiting for the buyer
  'accepted',   -- agreed (by the dealer, or by the buyer accepting a counter). Not yet a sale.
  'declined',   -- the dealer said no
  'withdrawn',  -- the buyer took it back
  'closed',     -- the car was sold or removed while the offer was in play
  'completed'   -- the car's sale was recorded on Carza while this was its accepted offer
);

create table public.offers (
  id uuid primary key default gen_random_uuid(),
  listing_id uuid not null references public.listings (id) on delete cascade,
  dealership_id uuid not null references public.dealerships (id) on delete cascade,
  -- Kept (as nobody) if the buyer deletes their account: the dealer's history shouldn't have holes.
  buyer_id uuid references public.profiles (id) on delete set null,
  -- The car, as it was named when the offer was made. Kept here because the buyer can no longer read
  -- the listing once it is paused or removed, and their list of offers still has to say which car.
  vehicle_title text not null check (char_length(vehicle_title) between 1 and 200),
  -- The buyer's offer. After a counter is accepted, the agreed price.
  amount_cents bigint not null check (amount_cents between 100 and 1000000000),
  -- The dealer's latest counter, while one is on the table.
  counter_cents bigint check (counter_cents between 100 and 1000000000),
  -- The buyer's note with their latest offer.
  message text check (char_length(message) <= 1000),
  status public.offer_status not null default 'open',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint offers_counter_when_countered check (status <> 'countered' or counter_cents is not null)
);

create unique index offers_one_live_per_buyer on public.offers (listing_id, buyer_id)
  where status in ('open', 'countered', 'accepted');
create unique index offers_one_accepted_per_listing on public.offers (listing_id)
  where status = 'accepted';
create index offers_dealership_idx on public.offers (dealership_id, status, created_at desc);
create index offers_buyer_idx on public.offers (buyer_id, created_at desc);
create index offers_listing_idx on public.offers (listing_id);

create trigger offers_set_updated_at
  before update on public.offers
  for each row execute function private.set_updated_at();

-- The history of an offer: every amount and every answer, in order. Never edited.
create table public.offer_events (
  id bigint generated always as identity primary key,
  offer_id uuid not null references public.offers (id) on delete cascade,
  -- No foreign key: the history outlives accounts.
  actor_id uuid,
  actor_side text not null check (actor_side in ('buyer', 'dealer', 'system')),
  action text not null check (
    action in (
      'offered', 'revised', 'countered', 'accepted', 'declined', 'withdrawn', 'closed', 'completed'
    )
  ),
  -- The amount on the table after this step (the offer, or the counter).
  amount_cents bigint check (amount_cents between 100 and 1000000000),
  note text check (char_length(note) <= 1000),
  created_at timestamptz not null default now()
);

create index offer_events_offer_idx on public.offer_events (offer_id, id);

create trigger offer_events_no_update
  before update on public.offer_events
  for each row execute function private.audit_log_is_append_only();

alter table public.offers enable row level security;
alter table public.offer_events enable row level security;

revoke all on public.offers, public.offer_events from anon, authenticated;
grant select on public.offers, public.offer_events to authenticated;

-- No write policies on either table: the functions below are the only way in.
create policy "Buyers see their offers; a dealership sees offers on its cars" on public.offers
  for select to authenticated
  using (
    buyer_id = (select auth.uid())
    or private.can_act_for_dealership(dealership_id)
    or (select private.is_admin())
  );

create policy "An offer's history is visible with the offer" on public.offer_events
  for select to authenticated
  using (
    exists (
      select 1 from public.offers o
      where o.id = offer_id
        and (
          o.buyer_id = (select auth.uid())
          or private.can_act_for_dealership(o.dealership_id)
          or (select private.is_admin())
        )
    )
  );

insert into private.rate_limit_buckets (bucket, max_count, window_seconds) values
  ('offer_make', 10, 3600),
  ('offer_make', 30, 86400);

-- "$210,500"
create function private.money(p_cents bigint)
returns text
language sql
immutable
set search_path = ''
as $$
  select '$' || to_char(round(p_cents / 100.0), 'FM999,999,999,990');
$$;

revoke all on function private.money(bigint) from public;

-- One step in an offer's life: the history row, the audit line, and the word to the other side.
create function private.offer_step(
  p_offer public.offers,
  p_side text,
  p_action text,
  p_amount_cents bigint,
  p_note text,
  p_notify public.notification_type,
  p_reason text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_title text := p_offer.vehicle_title;
  v_buyer text := coalesce(
    (select p.display_name from public.profiles p where p.id = p_offer.buyer_id), 'A former member'
  );
  v_data jsonb := jsonb_build_object(
    'offer_id', p_offer.id,
    'listing_id', p_offer.listing_id,
    'dealership_id', p_offer.dealership_id,
    'amount_cents', p_amount_cents,
    'vehicle', left(v_title, 100)
  );
  v_member uuid;
begin
  insert into public.offer_events (offer_id, actor_id, actor_side, action, amount_cents, note)
  values (
    p_offer.id, case when p_side = 'system' then null else auth.uid() end, p_side, p_action,
    p_amount_cents, nullif(btrim(p_note), '')
  );

  perform private.audit(
    p_offer.dealership_id,
    'offer.' || case p_action when 'offered' then 'received' else p_action end,
    'offer', p_offer.id,
    case p_action
      when 'offered' then v_title || ' received an offer'
      when 'revised' then v_title || ' received a new offer'
      when 'countered' then 'Counteroffer sent'
      when 'accepted' then case when p_side = 'buyer' then 'Counteroffer accepted' else 'Offer accepted' end
      when 'declined' then 'Offer declined'
      when 'withdrawn' then 'Offer withdrawn'
      when 'completed' then 'Offer completed by the sale'
      else 'Offer closed'
    end,
    case when p_action in ('offered', 'revised') then v_buyer else v_title || ' · ' || v_buyer end
      || ' · ' || private.money(p_amount_cents),
    jsonb_build_object('status', p_offer.status, 'amount_cents', p_amount_cents, 'listing_id', p_offer.listing_id)
  );

  if p_notify is null then
    return;
  end if;
  if p_side = 'buyer' then
    -- From the buyer: tell everyone at the dealership (while it has Dealer Tools to read it in).
    for v_member in
      select m.user_id from public.dealership_members m
      where m.dealership_id = p_offer.dealership_id
        and private.is_verified_dealership(p_offer.dealership_id)
    loop
      perform private.notify(v_member, p_notify, v_data || jsonb_build_object('to_dealer', true));
    end loop;
  elsif p_offer.buyer_id is not null then
    perform private.notify(
      p_offer.buyer_id, p_notify,
      v_data || jsonb_build_object('to_dealer', false)
        || case when p_reason is null then '{}'::jsonb else jsonb_build_object('reason', p_reason) end
    );
  end if;
end;
$$;

revoke all on function private.offer_step(public.offers, text, text, bigint, text, public.notification_type, text)
  from public;

-- A buyer makes an offer on a car. Returns the offer's id.
create function public.make_offer(p_listing_id uuid, p_amount_cents bigint, p_message text default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_listing public.listings;
  v_offer public.offers;
begin
  if v_uid is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;
  perform private.enforce_rate_limit('offer_make');

  -- "for share": a sale or removal of this car waits until this offer is in (and then closes it), or
  -- this waits for the sale and finds the car gone. Either way no offer is left open on a sold car.
  select l.* into v_listing from public.listings l
  where l.id = p_listing_id
    and l.status = 'active'
    and l.seller_dealership_id is not null
    and private.is_verified_dealership(l.seller_dealership_id)
  for share;
  if v_listing.id is null then
    raise exception 'Offers can only be made on cars that are on sale from a dealer.' using errcode = 'P0002';
  end if;
  if private.is_dealership_member(v_listing.seller_dealership_id) then
    raise exception 'You can''t make an offer on your own dealership''s car.' using errcode = 'P0001';
  end if;
  if p_amount_cents is null or p_amount_cents not between 100 and 1000000000 then
    raise exception 'Enter the amount you''re offering.' using errcode = '22023';
  end if;

  begin
    insert into public.offers (listing_id, dealership_id, buyer_id, vehicle_title, amount_cents, message)
    values (
      p_listing_id, v_listing.seller_dealership_id, v_uid,
      coalesce(private.listing_title(p_listing_id), 'Vehicle'), p_amount_cents, nullif(btrim(p_message), '')
    )
    returning * into v_offer;
  exception when unique_violation then
    -- offers_one_live_per_buyer: also catches two taps arriving at the same moment.
    raise exception 'You already have an offer on this car.' using errcode = 'P0001';
  end;

  perform private.offer_step(v_offer, 'buyer', 'offered', p_amount_cents, p_message, 'offer_received');
  return v_offer.id;
end;
$$;

-- The dealership answers an offer: accept, counter (with an amount), or decline.
--   accept   open -> accepted
--   counter  open -> countered
--   decline  open | countered | accepted -> declined   (declining an accepted offer: the deal fell through)
create function public.respond_to_offer(
  p_offer_id uuid,
  p_action text,
  p_counter_cents bigint default null,
  p_note text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_offer public.offers;
begin
  select * into v_offer from public.offers o where o.id = p_offer_id for update;
  -- Same answer for "no such offer" and "not yours".
  if v_offer.id is null or not private.can_act_for_dealership(v_offer.dealership_id) then
    raise exception 'Offer not found' using errcode = 'P0002';
  end if;
  -- Someone who made an offer and later joined the dealership doesn't get to answer it themselves.
  if v_offer.buyer_id = auth.uid() then
    raise exception 'You can''t answer your own offer. Ask a colleague.' using errcode = 'P0001';
  end if;

  if p_action = 'accept' then
    if v_offer.status <> 'open' then
      raise exception 'This offer has already been answered.' using errcode = 'P0001';
    end if;
    if not exists (
      select 1 from public.listings l
      where l.id = v_offer.listing_id and l.status in ('active', 'pending', 'paused')
    ) then
      raise exception 'This car is no longer listed.' using errcode = 'P0001';
    end if;
    begin
      update public.offers set status = 'accepted', counter_cents = null where id = p_offer_id
      returning * into v_offer;
    exception when unique_violation then
      raise exception 'Another offer on this car is already accepted. Decline that one first.'
        using errcode = 'P0001';
    end;
    perform private.offer_step(v_offer, 'dealer', 'accepted', v_offer.amount_cents, p_note, 'offer_accepted');

  elsif p_action = 'counter' then
    if v_offer.status <> 'open' then
      raise exception 'This offer has already been answered.' using errcode = 'P0001';
    end if;
    if p_counter_cents is null or p_counter_cents not between 100 and 1000000000 then
      raise exception 'Enter your counteroffer.' using errcode = '22023';
    end if;
    if p_counter_cents = v_offer.amount_cents then
      raise exception 'That is the buyer''s offer. Accept it, or name a different price.' using errcode = '22023';
    end if;
    update public.offers set status = 'countered', counter_cents = p_counter_cents where id = p_offer_id
    returning * into v_offer;
    perform private.offer_step(v_offer, 'dealer', 'countered', p_counter_cents, p_note, 'offer_countered');

  elsif p_action = 'decline' then
    if v_offer.status not in ('open', 'countered', 'accepted') then
      raise exception 'This offer is already closed.' using errcode = 'P0001';
    end if;
    update public.offers set status = 'declined' where id = p_offer_id returning * into v_offer;
    perform private.offer_step(v_offer, 'dealer', 'declined', v_offer.amount_cents, p_note, 'offer_declined');

  else
    raise exception 'Unknown answer' using errcode = '22023';
  end if;
end;
$$;

-- The buyer answers: accept the dealer's counter, come back with a new amount, or withdraw.
--   accept    countered -> accepted   (at the dealer's price)
--   revise    open | countered -> open (a new amount from the buyer)
--   withdraw  open | countered | accepted -> withdrawn
create function public.answer_offer(
  p_offer_id uuid,
  p_action text,
  p_amount_cents bigint default null,
  p_message text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_offer public.offers;
begin
  select * into v_offer from public.offers o where o.id = p_offer_id for update;
  if v_offer.id is null or v_offer.buyer_id is distinct from auth.uid() then
    raise exception 'Offer not found' using errcode = 'P0002';
  end if;

  if p_action = 'accept' then
    if v_offer.status <> 'countered' then
      raise exception 'There is no counteroffer to accept.' using errcode = 'P0001';
    end if;
    if not exists (
      select 1 from public.listings l
      where l.id = v_offer.listing_id
        and l.status in ('active', 'pending')
        and private.is_verified_dealership(l.seller_dealership_id)
    ) then
      raise exception 'This car is no longer available.' using errcode = 'P0001';
    end if;
    begin
      update public.offers
      set status = 'accepted', amount_cents = counter_cents, counter_cents = null
      where id = p_offer_id
      returning * into v_offer;
    exception when unique_violation then
      raise exception 'The dealer has accepted another offer on this car.' using errcode = 'P0001';
    end;
    perform private.offer_step(v_offer, 'buyer', 'accepted', v_offer.amount_cents, p_message, 'offer_accepted');

  elsif p_action = 'revise' then
    if v_offer.status not in ('open', 'countered') then
      raise exception 'This offer can no longer be changed.' using errcode = 'P0001';
    end if;
    if p_amount_cents is null or p_amount_cents not between 100 and 1000000000 then
      raise exception 'Enter the amount you''re offering.' using errcode = '22023';
    end if;
    if p_amount_cents = v_offer.amount_cents and v_offer.status = 'open' then
      raise exception 'That is the offer you already made.' using errcode = '22023';
    end if;
    if not exists (
      select 1 from public.listings l
      where l.id = v_offer.listing_id
        and l.status in ('active', 'pending')
        and private.is_verified_dealership(l.seller_dealership_id)
    ) then
      raise exception 'This car is no longer available.' using errcode = 'P0001';
    end if;
    perform private.enforce_rate_limit('offer_make');
    update public.offers
    set status = 'open', amount_cents = p_amount_cents, counter_cents = null,
        message = nullif(btrim(p_message), '')
    where id = p_offer_id
    returning * into v_offer;
    perform private.offer_step(v_offer, 'buyer', 'revised', p_amount_cents, p_message, 'offer_received');

  elsif p_action = 'withdraw' then
    if v_offer.status not in ('open', 'countered', 'accepted') then
      raise exception 'This offer is already closed.' using errcode = 'P0001';
    end if;
    update public.offers set status = 'withdrawn' where id = p_offer_id returning * into v_offer;
    perform private.offer_step(v_offer, 'buyer', 'withdrawn', v_offer.amount_cents, p_message, 'offer_withdrawn');

  else
    raise exception 'Unknown answer' using errcode = '22023';
  end if;
end;
$$;

revoke all on function public.make_offer(uuid, bigint, text) from public, anon;
revoke all on function public.respond_to_offer(uuid, text, bigint, text) from public, anon;
revoke all on function public.answer_offer(uuid, text, bigint, text) from public, anon;
grant execute on function public.make_offer(uuid, bigint, text) to authenticated;
grant execute on function public.respond_to_offer(uuid, text, bigint, text) to authenticated;
grant execute on function public.answer_offer(uuid, text, bigint, text) to authenticated;

-- When a car is sold or removed, the offers still in play on it are closed and their buyers told.
-- A sale recorded on Carza completes the accepted offer instead (that is the deal being done).
create function private.close_offers_for_listing()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_offer public.offers;
  v_sold_on_carza boolean := new.status = 'sold' and exists (
    select 1 from public.listing_sales s where s.listing_id = new.id and s.source = 'carza'
  );
begin
  if v_sold_on_carza then
    update public.offers o set status = 'completed'
    where o.listing_id = new.id and o.status = 'accepted'
    returning * into v_offer;
    if v_offer.id is not null then
      perform private.offer_step(v_offer, 'system', 'completed', v_offer.amount_cents, null, null);
    end if;
  end if;

  for v_offer in
    update public.offers o set status = 'closed'
    where o.listing_id = new.id and o.status in ('open', 'countered', 'accepted')
    returning *
  loop
    perform private.offer_step(
      v_offer, 'system', 'closed', v_offer.amount_cents, null, 'offer_declined',
      case when new.status = 'sold' then 'sold' else 'removed' end
    );
  end loop;
  return null;
end;
$$;

create trigger listings_close_offers
  after update of status on public.listings
  for each row
  when (new.status in ('sold', 'removed') and old.status is distinct from new.status)
  execute function private.close_offers_for_listing();

-- A buyer who deletes their account takes their offers in play with them: the row stays for the
-- dealer's history (buyer_id goes to null through the foreign key), marked withdrawn.
create function private.offers_buyer_left()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_when = 'BEFORE' then
    if new.status in ('open', 'countered', 'accepted') then
      new.status := 'withdrawn';
    end if;
    return new;
  end if;
  if new.status = 'withdrawn' and old.status <> 'withdrawn' then
    perform private.offer_step(new, 'system', 'withdrawn', new.amount_cents, null, null);
  end if;
  return null;
end;
$$;

create trigger offers_buyer_left_before
  before update of buyer_id on public.offers
  for each row
  when (old.buyer_id is not null and new.buyer_id is null)
  execute function private.offers_buyer_left();

create trigger offers_buyer_left_after
  after update of buyer_id on public.offers
  for each row
  when (old.buyer_id is not null and new.buyer_id is null)
  execute function private.offers_buyer_left();
