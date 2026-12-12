-- Answering an offer takes the car's row before the offer's.
--
-- A sale (record_listing_sale) and a removal lock the car and then close its offers, in that order
-- (the listings_close_offers trigger). The two functions that answer an offer locked the offer and
-- only read the car. So an answer and a sale of the same car could cross: the dealership accepts an
-- offer (or the buyer accepts the counter) while a colleague records the sale on Carza, the sale
-- finds no accepted offer to complete because the acceptance is not in yet, and then closes it as if
-- the car had gone to someone else. The buyer is told "accepted" and, a moment later, "sold".
--
-- Now both take the car first, as make_offer already does ("for share": answers to different offers
-- on one car don't wait for each other, a sale or removal waits for them and they wait for it). An
-- answer and a sale then happen one after the other, whichever comes first: the sale completes the
-- offer accepted just before it, or the answer finds the car sold and is refused.
--
-- Found in the code review of the full app (December 2026). The two functions are otherwise
-- unchanged, word for word, and keep their grants.

-- The dealership answers an offer: accept, counter (with an amount), or decline.
--   accept   open -> accepted
--   counter  open -> countered
--   decline  open | countered | accepted -> declined   (declining an accepted offer: the deal fell through)
create or replace function public.respond_to_offer(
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
  -- The car's row first, then the offer's: the order a sale or removal takes them in. An answer and
  -- a sale of the same car then happen one after the other, and never cross.
  perform 1 from public.listings l
  where l.id = (select o.listing_id from public.offers o where o.id = p_offer_id)
  for share;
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
create or replace function public.answer_offer(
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
  -- The car's row first, then the offer's: the order a sale or removal takes them in. An answer and
  -- a sale of the same car then happen one after the other, and never cross.
  perform 1 from public.listings l
  where l.id = (select o.listing_id from public.offers o where o.id = p_offer_id)
  for share;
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
