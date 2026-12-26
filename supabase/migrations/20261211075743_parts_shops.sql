-- Parts shops: the second business login besides Dealer (the owner, 2026-12-10).
--
-- "An approved parts business gets a public shop page and can put its own price and a link to its
-- website on parts in the catalog. Members buy on the seller's site. No payments on Carza."
--
-- This is the Service login's model (20261210205906_service_shops.sql) for a second kind of shop:
-- * A parts shop is a row in parts_shops, keyed by its business, with its own status. That row is the
--   public shop page: the name Carza approved, what it sells (catalog categories), the city and state it
--   is based in, a phone number, the logo, the cover and the reviewed website. No street address, no
--   hours and no messages: members buy on the shop's own site.
-- * What the business tells Carza is in shop_applications with kind = 'parts', as for a service shop.
-- * A shop's price on one catalog part is a row in part_offers: the price and a link to that part on
--   the shop's OWN website. The catalog itself (public.parts) stays Carza's, changed by migrations only.
-- * Carza decides through the same review_shop_application(), with p_kind = 'parts'.
-- * The business-wide checks (its team, invitations, details, logo, record) count an approved parts shop
--   as an approved kind: private.has_approved_shop() now looks at both kinds of shop.
--
-- Additive. Every function replaced below gives a service shop and a dealership exactly the answer it
-- gave before; each one says what is new.

-- ---------------------------------------------------------------------------
-- Links: is this URL on that website?
-- ---------------------------------------------------------------------------
-- The host of an http(s) URL, in lower case, or NULL when it is not a plain host name: no user name or
-- password before it ("https://example.com@evil.com" has the host evil.com), no port, no IP address
-- (the last label must start with a letter, so "127.0.0.1" and "0x7f.1" are out), at least one dot.
-- Pure, so it can sit in a CHECK constraint and in a read policy; left executable for that reason. The
-- private schema isn't served by the API.
create function private.url_host(p_url text)
returns text
language sql
immutable
parallel safe
set search_path = ''
as $$
  select case
    when char_length(h) <= 253
      and h ~ '^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]([a-z0-9-]{0,61}[a-z0-9])?$'
    then h
  end
  from (select substring(lower(p_url) from '^https?://([^/?#]*)') as h) as x;
$$;

-- Is p_url on p_website? Two things have to hold.
--
-- The same host. One leading "www." is ignored on either side (only when a name with a dot is left, so
-- "www.com" never becomes "com"). Nothing else is the same host: not a subdomain (a business whose
-- store is at shop.example.com gives that as its website), so not evil-example.com,
-- example.com.evil.com, a redirector like l.example.com, or every site under a suffix like co.uk.
--
-- And, when the website is a page rather than a whole site, under that page. A business whose website
-- is "https://www.market.example/str/myshop" has that store and what is beneath it, not the rest of
-- the marketplace: "/str/myshop/item-1" is its own, "/itm/someone-elses" is not. Paths are compared as
-- they are written (a link's path can hold no "." or ".." step: see part_offers.url).
--
-- A missing or unreadable URL or website matches nothing.
create function private.same_site(p_url text, p_website text)
returns boolean
language sql
immutable
parallel safe
set search_path = ''
as $$
  select coalesce(
    x.u = x.w
    and (x.wp = '' or x.up = x.wp or left(x.up, char_length(x.wp) + 1) = x.wp || '/'),
    false
  )
  from (
    select
      case when h.u ~ '^www\.[^.]+\.' then substr(h.u, 5) else h.u end as u,
      case when h.w ~ '^www\.[^.]+\.' then substr(h.w, 5) else h.w end as w,
      -- The path of each, without what follows "?" or "#". The website's loses its trailing slashes:
      -- "" means the whole site is the business's.
      coalesce(substring(p_url from '^[A-Za-z]+://[^/?#]*([^?#]*)'), '') as up,
      rtrim(coalesce(substring(p_website from '^[A-Za-z]+://[^/?#]*([^?#]*)'), ''), '/') as wp
    from (select private.url_host(p_url) as u, private.url_host(p_website) as w) as h
  ) as x;
$$;

-- A business's website has a plain host (private.url_host) and nothing a browser would read another
-- way: printable characters only, no spaces, no backslash. Until now only "http(s)://" was asked of
-- it, in the app's own forms as well, so "https://bank.example\@elsewhere.example" could be stored by
-- an approved business writing its row directly, and would read as one site and open another. NOT
-- VALID: rows that are there already are not checked now (none is known to break it), only what is
-- written from here on.
alter table public.dealerships add constraint dealerships_website_plain check (
  website is null
  or (private.url_host(website) is not null and website ~ '^[!-~]+$' and position(E'\\' in website) = 0)
) not valid;

-- ---------------------------------------------------------------------------
-- parts_shops: a business's parts shop page
-- ---------------------------------------------------------------------------
create table public.parts_shops (
  -- One parts shop per business: the business is the key.
  dealership_id uuid primary key references public.dealerships (id) on delete cascade,
  -- The business's slug, copied when the shop is made (parts_shops_before_write). Never client-set.
  slug text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and char_length(slug) between 3 and 60),
  -- The name on the page: what Carza approved. Nobody at the shop can change it afterwards.
  name text not null check (char_length(btrim(name)) between 2 and 100 and name !~ '[[:cntrl:]]'),
  description text check (char_length(description) <= 2000 and char_length(btrim(description)) >= 1),
  -- What it sells, as catalog categories. The trigger keeps them in catalog order, without repeats.
  categories public.part_category[] not null check (
    cardinality(categories) between 1 and 11 and array_position(categories, null) is null
  ),
  -- The number the shop wants customers to call. The business's own phone and email (on dealerships)
  -- are how Carza reaches it, and are never published for a shop.
  phone text check (
    char_length(phone) <= 30 and char_length(btrim(phone)) >= 1 and phone !~ '[[:cntrl:]]'
  ),
  -- Where the shop is based: the page says "Based in City, ST". The city, the state and the point come
  -- from our own ZIP table (trigger), never from the caller. No street address is kept for a parts
  -- shop: it sells on its own site, and the business's address stays Carza's.
  postal_code text not null check (postal_code ~ '^[0-9]{5}$'),
  city text not null check (char_length(city) between 1 and 80),
  region text not null check (char_length(region) between 1 and 80),
  location extensions.geography(point, 4326) not null,
  -- The business's logo and cover image, copied from its dealerships row by trigger, so the public can
  -- see them without seeing that row. And the business's website as Carza reviewed it FOR THIS SHOP:
  -- every price is matched to it, so only a review of the parts shop itself sets it
  -- (review_shop_application), with the shop's prices in front of the reviewer. A review of the
  -- business's dealership or service shop never does. It is dropped the moment the business's website
  -- stops being that one.
  logo_path text,
  cover_path text,
  website text,
  -- Where the shop stands with Carza. Only update_parts_application() and review_shop_application()
  -- change it.
  status public.verification_status not null default 'pending',
  -- The shop's own switch: its page and its prices are off Carza for now, nothing lost.
  paused boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Carza's review queue. (No map or category index: nothing searches parts shops by place or category
-- yet. The page is found by its slug, which is unique, and its prices by part.)
create index parts_shops_status_idx on public.parts_shops (status, created_at);

-- ---------------------------------------------------------------------------
-- part_offers: a shop's own price and link on one catalog part
-- ---------------------------------------------------------------------------
create table public.part_offers (
  id uuid primary key default gen_random_uuid(),
  -- The shop, not the business: an offer exists only where a parts shop does. (Also what lets the API
  -- embed part_offers -> parts_shops.)
  dealership_id uuid not null references public.parts_shops (dealership_id) on delete cascade,
  part_id smallint not null references public.parts (id) on delete cascade,
  -- US dollars, in cents (one country). Carza shows it; it never takes it.
  price_cents integer not null check (price_cents between 1 and 10000000),
  -- Where the member buys it: a page on the shop's own website. The format is checked here; that it is
  -- on the shop's website is checked when it is written (part_offers_before_write) and again whenever
  -- the public reads it (the read policy), against the website Carza has reviewed.
  -- Written so that it means what it reads, to the database, to the app and to a browser alike:
  -- printable characters only (no spaces, nothing a browser would drop or rewrite), no backslash (a
  -- browser reads it as "/"), no "." or ".." step and no encoded dot, slash or backslash (so a path
  -- cannot climb out of where it says it is).
  url text not null check (
    char_length(url) between 12 and 500
    and url ~ '^https://'
    and url ~ '^[!-~]+$'
    and position(E'\\' in url) = 0
    and url !~ '/\.{1,2}(/|[?#]|$)'
    and url !~* '%(2e|2f|5c)'
    and private.url_host(url) is not null
  ),
  -- Who on the team added it. Set by trigger, never by the caller, and not readable through the API:
  -- the record (dealership_audit_log) says who did what.
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- One price per shop per part. Also the index for "this shop's prices".
  unique (dealership_id, part_id)
);

-- "Who sells this part", and the summary by part.
create index part_offers_part_idx on public.part_offers (part_id);
-- For the foreign key: deleting an account looks here.
create index part_offers_created_by_idx on public.part_offers (created_by);

-- ---------------------------------------------------------------------------
-- Who can act
-- ---------------------------------------------------------------------------
-- Does this business have a shop Carza approves of right now? New: a parts shop counts as well as a
-- service shop. So a business that only sells parts has its team, invitations, details, logo and record
-- once its shop is approved (private.can_act_for_business, private.is_approved_business), its edits are
-- on the record (the dealerships_audit_shops trigger), and invitation links into it work. For a
-- business without a parts shop the answer is what it was.
create or replace function private.has_approved_shop(p_dealership_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.service_shops s where s.dealership_id = p_dealership_id and s.status = 'verified'
  ) or exists (
    select 1 from public.parts_shops s where s.dealership_id = p_dealership_id and s.status = 'verified'
  );
$$;

-- Write-side check for the parts shop page and its prices: a member, while the shop is approved.
create function private.can_act_for_parts_shop(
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
      select 1 from public.parts_shops s
      where s.dealership_id = p_dealership_id and s.status = 'verified'
    );
$$;

-- The owner of a shop application that is still open. New: the 'parts' kind, on parts_shops. 'service'
-- asks exactly what it asked.
create or replace function private.can_edit_shop_application(p_dealership_id uuid, p_kind text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.is_dealership_member(p_dealership_id, 'owner')
    and case p_kind
      when 'service' then exists (
        select 1 from public.service_shops s
        where s.dealership_id = p_dealership_id and s.status in ('pending', 'needs_info')
      )
      when 'parts' then exists (
        select 1 from public.parts_shops s
        where s.dealership_id = p_dealership_id and s.status in ('pending', 'needs_info')
      )
      else false
    end;
$$;

revoke all on function private.can_act_for_parts_shop(uuid, public.dealer_role) from public;
grant execute on function private.can_act_for_parts_shop(uuid, public.dealer_role) to authenticated;

-- ---------------------------------------------------------------------------
-- parts_shops: what the database fills in, and what it writes down
-- ---------------------------------------------------------------------------
create function private.parts_shops_before_write()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- No repeats, in the catalog's order: the same categories are always the same list.
  new.categories := array(select distinct c from unnest(new.categories) as c order by c);
  if tg_op = 'INSERT' then
    -- What the page takes from its business. The trigger on dealerships keeps the logo and cover in
    -- step afterwards; nobody can write any of these through the API. No website yet, whatever the
    -- business's own standing: Carza reviews it for this shop when it reviews the shop.
    select d.slug, d.logo_path, d.cover_path, null
      into new.slug, new.logo_path, new.cover_path, new.website
    from public.dealerships d where d.id = new.dealership_id;
  end if;
  return new;
end;
$$;

create trigger parts_shops_before_write
  before insert or update on public.parts_shops
  for each row execute function private.parts_shops_before_write();

-- The ZIP code places the shop: the same rule, and the same function, as for a dealership.
create trigger parts_shops_place
  before insert or update on public.parts_shops
  for each row execute function private.dealerships_place();

create trigger parts_shops_set_updated_at
  before update on public.parts_shops
  for each row execute function private.set_updated_at();

-- Tells the owners when Carza decides about their shop, with kind = 'parts'.
create trigger parts_shops_status_change
  after update of status on public.parts_shops
  for each row
  when (old.status is distinct from new.status)
  execute function private.on_shop_status_change('parts');

-- Records what an approved shop changed about its page, with the old and new values, and every time it
-- paused the page or put it back.
create function private.parts_shops_audit()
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
      case when new.paused then 'parts_shop.paused' else 'parts_shop.resumed' end,
      'parts_shop', new.dealership_id,
      case when new.paused then 'Parts shop paused' else 'Parts shop back on' end,
      new.name
    );
  end if;
  -- The logo, the cover and the website are the business's: its own record has those changes.
  foreach v_field in array array['description', 'categories', 'phone', 'postal_code', 'city', 'region'] loop
    if v_before -> v_field is distinct from v_after -> v_field then
      v_old := v_old || jsonb_build_object(v_field, v_before -> v_field);
      v_new := v_new || jsonb_build_object(v_field, v_after -> v_field);
    end if;
  end loop;
  if v_new <> '{}'::jsonb then
    perform private.audit(
      new.dealership_id, 'parts_shop.updated', 'parts_shop', new.dealership_id,
      'Parts shop page changed',
      (select string_agg(replace(k, '_', ' '), ', ' order by k) from jsonb_object_keys(v_new) as k),
      jsonb_build_object('old', v_old, 'new', v_new)
    );
  end if;
  return null;
end;
$$;

-- Only for shops that stay approved: changes made while applying are recorded by
-- update_parts_application(), and Carza's decisions by review_shop_application().
create trigger parts_shops_audit
  after update on public.parts_shops
  for each row
  when (old.status = 'verified' and new.status = 'verified')
  execute function private.parts_shops_audit();

-- Edits to the page and the pause switch, counted per shop (not per person, so a bigger team has no
-- more room), as for a service listing. Carza's decisions and the copies from the business write none
-- of these columns, so a shop that has used up its allowance can still be suspended.
-- Offers are written far more often than the page (a shop prices many parts), so they have their own,
-- larger allowance, also per shop.
insert into private.rate_limit_buckets (bucket, max_count, window_seconds) values
  ('parts_shop_update', 30, 3600),
  ('parts_shop_update', 100, 86400),
  ('part_offer_write', 300, 3600),
  ('part_offer_write', 1500, 86400);

create function private.parts_shops_edit_limit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.enforce_rate_limit('parts_shop_update', new.dealership_id);
  return new;
end;
$$;

revoke all on function private.parts_shops_edit_limit() from public, anon, authenticated;

create trigger parts_shops_edit_limit
  before update of description, categories, phone, postal_code, paused
  on public.parts_shops
  for each row
  when (old.status = 'verified' and new.status = 'verified')
  execute function private.parts_shops_edit_limit();

-- ---------------------------------------------------------------------------
-- part_offers: what the database checks, fills in and writes down
-- ---------------------------------------------------------------------------
-- Every write is counted against the shop's allowance. A new offer records who added it. An offer stays
-- on its shop and its part: a different part is a different offer. And the link has to be on the
-- business's website as it stands right now (Carza may not have reviewed it yet: then the public sees
-- nothing until it has, see the read policy).
create function private.part_offers_before_write()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_website text;
begin
  if tg_op = 'DELETE' then
    -- Not when the whole shop is going (its business is being deleted): nothing to count it against.
    -- And not when Carza takes a price down: a shop that has used up its allowance must not be able to
    -- keep a bad link up because of it. (Carza can only delete here, and never at a business the
    -- admin belongs to: see the policies. An admin on the shop's own team is counted like the team.)
    if not (private.is_admin() and not private.is_dealership_member(old.dealership_id))
       and exists (select 1 from public.parts_shops s where s.dealership_id = old.dealership_id) then
      perform private.enforce_rate_limit('part_offer_write', old.dealership_id);
    end if;
    return old;
  end if;

  if tg_op = 'UPDATE' then
    if new.dealership_id is distinct from old.dealership_id or new.part_id is distinct from old.part_id then
      raise exception 'An offer''s shop and part can''t be changed.' using errcode = '42501';
    end if;
    new.created_by := old.created_by;
  else
    new.created_by := auth.uid();
  end if;

  perform private.enforce_rate_limit('part_offer_write', new.dealership_id);

  select d.website into v_website from public.dealerships d where d.id = new.dealership_id;
  if not private.same_site(new.url, v_website) then
    raise exception 'The link must go to a page on your own website.' using errcode = '22023';
  end if;
  return new;
end;
$$;

revoke all on function private.part_offers_before_write() from public, anon, authenticated;

create trigger part_offers_before_write
  before insert or update or delete on public.part_offers
  for each row execute function private.part_offers_before_write();

create trigger part_offers_set_updated_at
  before update on public.part_offers
  for each row execute function private.set_updated_at();

-- Every price added, changed or removed is on the business's record, with the part and the old and
-- new price. "$1,299.00".
create function private.part_offers_audit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.part_offers := case when tg_op = 'DELETE' then old else new end;
  v_part text;
  v_old text;
  v_new text;
begin
  -- Not when the whole shop is going (its business is being deleted): there is no record to write to.
  if tg_op = 'DELETE'
     and not exists (select 1 from public.parts_shops s where s.dealership_id = old.dealership_id) then
    return null;
  end if;
  if tg_op = 'UPDATE' and new.price_cents = old.price_cents and new.url = old.url then
    return null;
  end if;

  -- The part may be gone already, when Carza removes it from the catalog.
  select p.brand || ' ' || p.name into v_part from public.parts p where p.id = v_row.part_id;
  v_part := coalesce(v_part, 'a part no longer in the catalog');
  if tg_op <> 'INSERT' then
    v_old := to_char(old.price_cents / 100.0, 'FM$999,999,990.00');
  end if;
  if tg_op <> 'DELETE' then
    v_new := to_char(new.price_cents / 100.0, 'FM$999,999,990.00');
  end if;

  perform private.audit(
    v_row.dealership_id,
    case tg_op when 'INSERT' then 'part_offer.added' when 'UPDATE' then 'part_offer.updated'
      else 'part_offer.removed' end,
    'part_offer', v_row.id,
    case tg_op when 'INSERT' then 'Price added for ' when 'UPDATE' then 'Price changed for '
      -- Carza took it down (the "Carza removes an offer" policy): the shop's record says so.
      when 'DELETE' then case
        when private.is_admin() and not private.is_dealership_member(old.dealership_id)
          then 'Price removed by Carza for '
        else 'Price removed for ' end
    end || v_part,
    case tg_op
      when 'INSERT' then v_new
      when 'DELETE' then v_old
      else case when v_old = v_new then 'Link changed' else v_old || ' to ' || v_new end
        || case when v_old <> v_new and new.url <> old.url then ', link changed' else '' end
    end,
    jsonb_build_object(
      'part_id', v_row.part_id,
      'old', case when tg_op <> 'INSERT' then jsonb_build_object('price_cents', old.price_cents, 'url', old.url) end,
      'new', case when tg_op <> 'DELETE' then jsonb_build_object('price_cents', new.price_cents, 'url', new.url) end
    )
  );
  return null;
end;
$$;

create trigger part_offers_audit
  after insert or update or delete on public.part_offers
  for each row execute function private.part_offers_audit();

-- ---------------------------------------------------------------------------
-- RLS + grants
-- ---------------------------------------------------------------------------
alter table public.parts_shops enable row level security;
alter table public.part_offers enable row level security;

revoke all on public.parts_shops, public.part_offers from anon, authenticated;

-- Everything on a shop page is meant to be read. Its name, slug, place, status and the three copies
-- from the business are never client-writable; the rest is the shop's to edit.
grant select on public.parts_shops to anon, authenticated;
grant update (description, categories, phone, postal_code, paused) on public.parts_shops to authenticated;

-- A shop is public while Carza approves of it and the shop has not paused it. A pending, declined,
-- suspended or paused one is seen by the business's own team and by Carza only.
create policy "Listed parts shops are public; team and Carza see their own" on public.parts_shops
  for select to anon, authenticated
  using (
    (status = 'verified' and not paused)
    or private.is_dealership_member(dealership_id)
    or (select private.is_admin())
  );

-- An application is corrected through update_parts_application(), so this only ever applies to an
-- approved shop.
create policy "Owners and admins of an approved parts shop edit its page" on public.parts_shops
  for update to authenticated
  using (private.can_act_for_parts_shop(dealership_id, 'admin'))
  with check (private.can_act_for_parts_shop(dealership_id, 'admin'));
-- Insert only via submit_parts_application(). No delete: Carza suspends, the shop pauses.

-- Every column but created_by (see the table).
grant select (id, dealership_id, part_id, price_cents, url, created_at, updated_at)
  on public.part_offers to anon, authenticated;
grant insert (dealership_id, part_id, price_cents, url) on public.part_offers to authenticated;
grant update (price_cents, url) on public.part_offers to authenticated;
grant delete on public.part_offers to authenticated;

-- The public sees a price while its shop is listed, and its link is on the website Carza has reviewed.
-- So when a business changes its website, its prices leave Carza until Carza has looked at the new one
-- AND the links are on it. The business's own team and Carza see all of theirs, whatever their state.
--
-- That means a team member reading a part's sellers, or their own shop's page, sees their own hidden
-- prices too. Any public view of offers must therefore filter on the public conditions itself, through
-- the embed: part_offers?select=...,shop:parts_shops!inner(...)&shop.status=eq.verified&shop.paused=is.false
-- &shop.website=not.is.null, and drop the rows whose url is not on shop.website (the same rule as
-- private.same_site; part_offer_summary() applies all of it).
create policy "Public offers of listed shops; team and Carza see their own" on public.part_offers
  for select to anon, authenticated
  using (
    exists (
      select 1 from public.parts_shops s
      where s.dealership_id = part_offers.dealership_id
        and s.status = 'verified' and not s.paused
        and s.website is not null
        and private.same_site(part_offers.url, s.website)
    )
    or private.is_dealership_member(dealership_id)
    or (select private.is_admin())
  );

-- Anyone on the team prices parts, while the shop is approved. (Paused or not: a paused shop can get its
-- prices ready before it comes back.)
create policy "Team of an approved parts shop adds offers" on public.part_offers
  for insert to authenticated
  with check (private.can_act_for_parts_shop(dealership_id));

create policy "Team of an approved parts shop changes offers" on public.part_offers
  for update to authenticated
  using (private.can_act_for_parts_shop(dealership_id))
  with check (private.can_act_for_parts_shop(dealership_id));

create policy "Team of an approved parts shop removes offers" on public.part_offers
  for delete to authenticated
  using (private.can_act_for_parts_shop(dealership_id));

-- Carza takes down one price without suspending the whole shop (a link that was repointed to something
-- it should not show, say). Removing only: Carza never sets a shop's prices or links. Never for a
-- business the admin belongs to, as with every other decision. The record says who removed it.
create policy "Carza removes an offer" on public.part_offers
  for delete to authenticated
  using ((select private.is_admin()) and not private.is_dealership_member(dealership_id));

-- ---------------------------------------------------------------------------
-- What a shop takes from its business, kept in step
-- ---------------------------------------------------------------------------
-- As before for a service listing. New: the parts shop gets the same logo and cover. Its website is
-- never taken from here (see the column): this only drops it, when the business's website is no longer
-- the one Carza reviewed for the shop. So marking a business's website reviewed from its dealership's
-- or its service shop's review cannot put a parts shop's prices in front of members.
create or replace function private.sync_business_to_shops()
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
  update public.parts_shops s set
    logo_path = new.logo_path,
    cover_path = new.cover_path,
    website = case
      when new.website_reviewed_at is not null and s.website = new.website then s.website
    end
  where s.dealership_id = new.id;
  return null;
end;
$$;

-- When a business's last owner deletes their account, its approved shops are suspended. New: its parts
-- shop as well as its service shop.
create or replace function private.suspend_shops_without_owner()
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
  update public.parts_shops set status = 'suspended'
  where dealership_id = old.dealership_id and status = 'verified';
  return null;
end;
$$;

-- ---------------------------------------------------------------------------
-- The record
-- ---------------------------------------------------------------------------
-- Who at a business reads which entries. As before for everything else. New: changes to the parts shop
-- page are for its owner and admins, and its prices for its whole team (any of them can set one),
-- while the parts shop is approved.
create or replace function private.can_read_audit_entry(p_dealership_id uuid, p_entity_type text)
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
    when p_entity_type = 'parts_shop' then private.can_act_for_parts_shop(p_dealership_id, 'admin')
    when p_entity_type = 'part_offer' then private.can_act_for_parts_shop(p_dealership_id, 'staff')
    else private.can_act_for_dealership(p_dealership_id, 'staff')
  end;
$$;

-- ---------------------------------------------------------------------------
-- Reports: a parts shop's page can be reported
-- ---------------------------------------------------------------------------
-- As before. New: the parts_shop target, with a copy of the page as it was.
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
    -- With its prices and links as the public saw them: what a parts shop is most likely to be reported
    -- for, and the shop can change them the moment after. (One row per catalog part at most.) Only
    -- what the public could see: the reporter can read their own report back, so a price the shop has
    -- hidden, or a link on a website Carza has not reviewed, must not reach them this way. (Carza reads
    -- every price a shop has set on its review page.)
    when 'parts_shop' then (
      select jsonb_build_object(
        'name', s.name, 'slug', s.slug, 'description', s.description, 'categories', s.categories,
        'phone', s.phone, 'website', s.website, 'postal_code', s.postal_code, 'city', s.city,
        'region', s.region,
        'offers', coalesce((
          select jsonb_agg(
            jsonb_build_object('part_id', o.part_id, 'price_cents', o.price_cents, 'url', o.url)
            order by o.part_id
          )
          from public.part_offers o
          where o.dealership_id = s.dealership_id
            and s.status = 'verified' and not s.paused
            and s.website is not null
            and private.same_site(o.url, s.website)
        ), '[]'::jsonb)
      )
      from public.parts_shops s where s.dealership_id = new.target_id
    )
  end;
  return new;
end;
$$;

-- You can only report things you can see (the subqueries run under your own RLS), and not your own.
-- As before. New: a parts shop, named by its business's id.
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
      when 'parts_shop' then exists (
        select 1 from public.parts_shops s
        where s.dealership_id = target_id and not private.is_dealership_member(s.dealership_id)
      )
    end
  );

-- ---------------------------------------------------------------------------
-- Applying
-- ---------------------------------------------------------------------------
-- Whether a shop is one of several things its business is, rather than all of it: the business has
-- applied to sell cars, or runs the other kind of shop as well. Such a shop's application says nothing
-- about the business itself, so the whole-application corrections (update_service_application,
-- update_parts_application), which rewrite the business from the application, are not for it. Null
-- for a business that doesn't exist.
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

-- Applies for a parts shop, as a new business. The applicant becomes its owner, and the shop waits
-- (pending, private, with no tools) until Carza decides. Returns the new business's id. Shares the
-- shop_apply allowance with service applications.
--
-- Two sets of details, as for a service shop. The business's own (address, ZIP, phone, email, time
-- zone) are how Carza checks and reaches it; they are never published for a shop. The page's (p_shop_*,
-- the description, the categories) are what members will see. The page's ZIP code is the business's
-- unless another is given. The website is required: a parts shop sells on it, and every price links to
-- it.
create function public.submit_parts_application(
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
  p_website text,
  p_categories public.part_category[],
  p_registration_number text default null,
  p_address_line2 text default null,
  p_description text default null,
  p_shop_phone text default null,
  p_shop_postal_code text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_name text := coalesce(nullif(btrim(p_name), ''), btrim(p_legal_name));
  v_website text := nullif(btrim(p_website), '');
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
  if v_website is null or private.url_host(v_website) is null then
    raise exception 'Your website is required, as https://yourshop.com: members buy there.'
      using errcode = '22023';
  end if;
  if coalesce(cardinality(p_categories), 0) = 0 then
    raise exception 'Choose at least one category.' using errcode = '22023';
  end if;

  if exists (
    select 1 from public.parts_shops s
    join public.dealership_members m on m.dealership_id = s.dealership_id
    where m.user_id = v_uid and m.role = 'owner' and s.status in ('pending', 'needs_info')
  ) then
    raise exception 'You already have a parts shop application in review.' using errcode = 'P0001';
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
    v_slug, v_name, btrim(p_phone), lower(btrim(p_email)), v_website,
    btrim(p_address_line1), nullif(btrim(p_address_line2), ''), p_postal_code, p_timezone,
    null, v_uid
  ) returning id into v_id;

  insert into public.dealership_members (dealership_id, user_id, role) values (v_id, v_uid, 'owner');

  insert into public.parts_shops (dealership_id, name, description, categories, phone, postal_code)
  values (
    v_id, v_name, nullif(btrim(p_description), ''), p_categories, nullif(btrim(p_shop_phone), ''),
    coalesce(nullif(btrim(p_shop_postal_code), ''), p_postal_code)
  );

  insert into public.shop_applications (
    dealership_id, kind, legal_name, registration_state, registration_number, representative_name,
    representative_title
  ) values (
    v_id, 'parts', btrim(p_legal_name), p_registration_state,
    nullif(upper(btrim(p_registration_number)), ''), btrim(p_representative_name),
    btrim(p_representative_title)
  );

  perform private.audit(
    v_id, 'application.submitted', 'application', v_id, 'Parts shop application submitted', v_name,
    jsonb_build_object('kind', 'parts')
  );
  return v_id;
end;
$$;

-- Corrects a parts shop application that is still open and sends it back to Carza. The owner only.
-- Takes everything the application holds, as it should now read: the shop and the business it is all
-- of. So it is not for a shop that is one of several things its business is (is_added_shop): that
-- business's name, address, contacts and website are not an application's to rewrite, nor is what
-- Carza knows it by.
create function public.update_parts_application(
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
  p_website text,
  p_categories public.part_category[],
  p_registration_number text default null,
  p_address_line2 text default null,
  p_description text default null,
  p_shop_phone text default null,
  p_shop_postal_code text default null,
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
  v_website text := nullif(btrim(p_website), '');
begin
  -- The business first, then its shop: the order Carza's decision locks them in, so an edit and a
  -- decision take turns. Same answer whether the shop doesn't exist, isn't theirs, or is no longer open.
  perform 1 from public.dealerships d where d.id = p_dealership_id for update;
  select s.status into v_status
  from public.parts_shops s where s.dealership_id = p_dealership_id for update;
  if v_status is null
     or not private.can_edit_shop_application(p_dealership_id, 'parts')
     or private.is_added_shop(p_dealership_id, 'parts') then
    raise exception 'This application can''t be changed.' using errcode = '42501';
  end if;
  perform private.enforce_rate_limit('shop_application_update');

  if nullif(btrim(p_phone), '') is null or nullif(btrim(p_email), '') is null then
    raise exception 'A business phone and email are required.' using errcode = '22023';
  end if;
  if v_website is null or private.url_host(v_website) is null then
    raise exception 'Your website is required, as https://yourshop.com: members buy there.'
      using errcode = '22023';
  end if;
  if coalesce(cardinality(p_categories), 0) = 0 then
    raise exception 'Choose at least one category.' using errcode = '22023';
  end if;

  -- The business is this shop and nothing else (checked above), so its own details follow the
  -- application.
  update public.dealerships set
    name = v_name,
    phone = btrim(p_phone),
    email = lower(btrim(p_email)),
    website = v_website,
    address_line1 = btrim(p_address_line1),
    address_line2 = nullif(btrim(p_address_line2), ''),
    postal_code = p_postal_code,
    timezone = p_timezone
  where id = p_dealership_id;

  update public.parts_shops set
    name = v_name,
    description = nullif(btrim(p_description), ''),
    categories = p_categories,
    phone = nullif(btrim(p_shop_phone), ''),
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
  where dealership_id = p_dealership_id and kind = 'parts';

  perform private.audit(
    p_dealership_id,
    case when v_status = 'needs_info' then 'application.resubmitted' else 'application.updated' end,
    'application', p_dealership_id,
    case when v_status = 'needs_info' then 'Parts shop application sent back to Carza'
      else 'Parts shop application updated' end,
    nullif(btrim(p_note), ''),
    jsonb_build_object('kind', 'parts')
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- Carza's review
-- ---------------------------------------------------------------------------
-- The fingerprint of what a reviewer looks at. New: for kind 'parts', the parts shop. For 'service' the
-- added part is always empty, so a service shop's fingerprint is exactly what it was.
create or replace function private.shop_application_version(p_dealership_id uuid, p_kind text)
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
    || coalesce((
      select to_jsonb(s)::text from public.parts_shops s
      where s.dealership_id = p_dealership_id and p_kind = 'parts'
    ), '')
  );
$$;

-- Carza's decision on a shop. As before, word for word, for a service shop. New: p_kind = 'parts'
-- decides about the parts shop, with the same actions and the same rules, and its record says "Parts
-- shop" (parts_shop.suspended, parts_shop.reinstated). See 20261210205906_service_shops.sql for the
-- actions, and for why a suspension is the one decision that does not ask for p_seen_version.
-- Replacing it keeps its grants.
create or replace function public.review_shop_application(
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
  -- How the record names the shop: "Service shop ...", "Parts shop ...".
  v_label text := case p_kind when 'service' then 'Service' when 'parts' then 'Parts' end;
begin
  if not private.is_admin() then
    raise exception 'Only Carza admins can review applications' using errcode = '42501';
  end if;
  if v_label is null then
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
  if p_kind = 'service' then
    select s.status into v_old
    from public.service_shops s where s.dealership_id = p_dealership_id for update;
  else
    select s.status into v_old
    from public.parts_shops s where s.dealership_id = p_dealership_id for update;
  end if;
  if v_old is null then
    -- A business with a shop, but not of this kind: the kind is what is wrong, and nothing is decided.
    -- (Only possible now that there are two kinds. Without any shop the answer is what it was.)
    if exists (select 1 from public.service_shops s where s.dealership_id = p_dealership_id)
       or exists (select 1 from public.parts_shops s where s.dealership_id = p_dealership_id) then
      raise exception 'This business has no shop of that kind.' using errcode = '22023';
    end if;
    raise exception 'Shop not found' using errcode = 'P0002';
  end if;
  -- Read after the locks: an edit that got in first is seen here, and one that comes later waits.
  -- Not for a suspension.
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
    -- And for a parts shop, it is the website its prices are matched to from now on: set here and
    -- nowhere else, because this reviewer is the one who was shown the prices.
    if p_kind = 'parts' then
      update public.parts_shops s set website = d.website
      from public.dealerships d
      where d.id = p_dealership_id and s.dealership_id = d.id;
    end if;
  end if;

  if p_action = 'review_website' then
    perform private.audit(
      p_dealership_id, 'dealership.website_reviewed', 'dealership', p_dealership_id,
      'Website reviewed by Carza'
    );
    return v_new;
  end if;

  if p_kind = 'service' then
    update public.service_shops set status = v_new where dealership_id = p_dealership_id;
  else
    update public.parts_shops set status = v_new where dealership_id = p_dealership_id;
  end if;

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
      when 'suspend' then p_kind || '_shop.suspended'
      when 'reinstate' then p_kind || '_shop.reinstated'
      else 'application.reopened'
    end,
    case when p_action in ('suspend', 'reinstate') then p_kind || '_shop' else 'application' end,
    p_dealership_id,
    case p_action
      when 'approve' then v_label || ' shop approved by Carza'
      when 'request_info' then 'Carza asked for more information about the ' || lower(v_label) || ' shop'
      when 'decline' then v_label || ' shop declined by Carza'
      when 'suspend' then v_label || ' shop suspended by Carza'
      when 'reinstate' then v_label || ' shop reinstated by Carza'
      else v_label || ' shop application reopened by Carza'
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
-- Prices, by part
-- ---------------------------------------------------------------------------
-- For each catalog part with at least one price the public can see: the lowest, and how many shops
-- have one. SECURITY INVOKER, and it asks for the public conditions itself as well, so a shop's own
-- team and Carza get what everyone gets here, never their hidden prices.
create function public.part_offer_summary()
returns table (part_id smallint, from_cents integer, sellers integer)
language sql
stable
security invoker
set search_path = ''
as $$
  select o.part_id, min(o.price_cents)::integer, count(*)::integer
  from public.part_offers o
  join public.parts_shops s on s.dealership_id = o.dealership_id
  where s.status = 'verified'
    and not s.paused
    and s.website is not null
    and private.same_site(o.url, s.website)
  group by o.part_id;
$$;

revoke all on function public.submit_parts_application(
  text, text, text, text, text, text, text, text, text, text, text, public.part_category[], text, text,
  text, text, text
) from public, anon;
revoke all on function public.update_parts_application(
  uuid, text, text, text, text, text, text, text, text, text, text, text, public.part_category[], text,
  text, text, text, text, text
) from public, anon;
revoke all on function public.part_offer_summary() from public;
grant execute on function public.submit_parts_application(
  text, text, text, text, text, text, text, text, text, text, text, public.part_category[], text, text,
  text, text, text
) to authenticated;
grant execute on function public.update_parts_application(
  uuid, text, text, text, text, text, text, text, text, text, text, text, public.part_category[], text,
  text, text, text, text, text
) to authenticated;
grant execute on function public.part_offer_summary() to anon, authenticated;
