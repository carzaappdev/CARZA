-- A read of a private row checks the access rule before the contents of its private columns, for what a
-- member keeps to themselves (their ZIP code, alerts, devices, recent searches, game score), a report to
-- Carza, a test drive, a sale, and a car or a shop that isn't published, as it does for messages, private
-- events and applications (20261223042248_access_rules_first_events_business.sql). Who may read what stays
-- the same: each policy below lets through every row the policies already there allow, and those still
-- decide.

-- Give up, with nothing changed, if something else holds one of these tables for two seconds. Then run it
-- again.
set local lock_timeout = '2s';

-- The checks count as the cheapest condition there is. `create or replace function` puts the cost back to
-- the default: give it again there. Each is one flat query or one comparison: a function that calls
-- another costs ten times as much a row.

-- private.is_me works out who the viewer is for every row; here it comes as a value, worked out once.
create function private.is_viewer(p_user_id uuid, p_viewer uuid)
returns boolean
language plpgsql
immutable
set search_path = ''
cost 0.0001
as $$ begin return p_user_id = p_viewer; end $$;

create function private.is_published(p_status public.listing_status)
returns boolean
language plpgsql
immutable
set search_path = ''
cost 0.0001
as $$ begin return p_status in ('active', 'pending', 'sold'); end $$;

create function private.is_published(p_status public.verification_status)
returns boolean
language plpgsql
immutable
set search_path = ''
cost 0.0001
as $$ begin return p_status = 'verified'; end $$;

create function private.is_published_listing(p_listing_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
cost 0.0001
as $$
  select true from public.listings l
  where l.id = p_listing_id and l.status in ('active', 'pending', 'sold');
$$;

create function private.is_published_vehicle(p_vehicle_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
cost 0.0001
as $$
  select true from public.listings l
  where l.vehicle_id = p_vehicle_id and l.status in ('active', 'pending', 'sold')
  limit 1;
$$;

create function private.is_published_service_shop(p_dealership_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
cost 0.0001
as $$
  select true from public.service_shops s
  where s.dealership_id = p_dealership_id and s.status = 'verified' and not s.paused;
$$;

create function private.is_published_parts_shop(p_dealership_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
cost 0.0001
as $$
  select true from public.parts_shops s
  where s.dealership_id = p_dealership_id
    and s.status = 'verified' and not s.paused and s.website is not null;
$$;

-- The member selling the car, or anyone on the team of the dealership selling it.
create function private.sells_listing(p_listing_id uuid, p_viewer uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
cost 0.0001
as $$
  select true from public.listings l
  where l.id = p_listing_id
    and (
      l.seller_user_id = p_viewer
      or exists (
        select 1 from public.dealership_members m
        where m.dealership_id = l.seller_dealership_id and m.user_id = p_viewer
      )
    );
$$;

revoke all on function
  private.is_viewer(uuid, uuid),
  private.is_published(public.listing_status),
  private.is_published(public.verification_status),
  private.is_published_listing(uuid),
  private.is_published_vehicle(uuid),
  private.is_published_service_shop(uuid),
  private.is_published_parts_shop(uuid),
  private.sells_listing(uuid, uuid)
from public;
grant execute on function
  private.is_viewer(uuid, uuid),
  private.is_published(public.listing_status),
  private.is_published(public.verification_status),
  private.is_published_listing(uuid),
  private.is_published_vehicle(uuid),
  private.is_published_service_shop(uuid),
  private.is_published_parts_shop(uuid),
  private.sells_listing(uuid, uuid),
  private.works_at(uuid, public.dealer_role, uuid)
to anon, authenticated;

-- No command is named, so updates and deletes start with them too. `is not null` has the planner expect
-- most rows to pass, as they do, so the app's own reads keep the plans they have. What is published is
-- asked first, because most rows are.
create policy "Private details are only for their member" on public.profile_private
  as restrictive to authenticated
  using (private.is_viewer(user_id, (select auth.uid())));
create policy "Alerts are only for their member" on public.notifications
  as restrictive to authenticated
  using (private.is_viewer(user_id, (select auth.uid())));
create policy "Devices are only for their member" on public.push_subscriptions
  as restrictive to authenticated
  using (private.is_viewer(user_id, (select auth.uid())));
create policy "Recent searches are only for their member" on public.vehicle_search_recents
  as restrictive to authenticated
  using (private.is_viewer(user_id, (select auth.uid())));
create policy "A game score is only for its member and Carza" on public.game_scores
  as restrictive to authenticated
  using ((select private.is_admin()) or private.is_viewer(user_id, (select auth.uid())));
create policy "A report is only for its reporter and Carza" on public.reports
  as restrictive to authenticated
  using ((select private.is_admin()) or private.is_viewer(reporter_id, (select auth.uid())));

create policy "A test drive is only for who asked and the dealership's team" on public.test_drive_requests
  as restrictive to authenticated
  using (
    private.is_viewer(requester_id, (select auth.uid()))
    or private.works_at(dealership_id, 'staff', (select auth.uid())) is not null
  );
create policy "A sale is only for the dealership's team and Carza" on public.listing_sales
  as restrictive to authenticated
  using (
    (select private.is_admin())
    or private.works_at(dealership_id, 'staff', (select auth.uid())) is not null
  );
create policy "A car's views are only for its seller and Carza" on public.listing_views_daily
  as restrictive to authenticated
  using (
    (select private.is_admin())
    or private.sells_listing(listing_id, (select auth.uid())) is not null
  );

create policy "An unpublished car is only for its seller and Carza" on public.listings
  as restrictive to anon, authenticated
  using (
    private.is_published(status)
    or (select private.is_admin())
    or private.is_viewer(seller_user_id, (select auth.uid()))
    or private.works_at(seller_dealership_id, 'staff', (select auth.uid())) is not null
  );
create policy "An unpublished car's photos are only for its seller and Carza" on public.listing_photos
  as restrictive to anon, authenticated
  using (
    private.is_published_listing(listing_id) is not null
    or (select private.is_admin())
    or private.sells_listing(listing_id, (select auth.uid())) is not null
  );
create policy "An unpublished car's details are only for its seller and Carza" on public.vehicles
  as restrictive to anon, authenticated
  using (
    private.is_published_vehicle(id) is not null
    or (select private.is_admin())
    or private.is_viewer(owner_user_id, (select auth.uid()))
    or private.works_at(owner_dealership_id, 'staff', (select auth.uid())) is not null
  );

create policy "An unpublished business is only for its team and Carza" on public.dealerships
  as restrictive to anon, authenticated
  using (
    private.is_published(verification_status)
    or (select private.is_admin())
    or private.works_at(id, 'staff', (select auth.uid())) is not null
  );
create policy "An unpublished shop is only for its team and Carza" on public.service_shops
  as restrictive to anon, authenticated
  using (
    (not paused and private.is_published(status))
    or (select private.is_admin())
    or private.works_at(dealership_id, 'staff', (select auth.uid())) is not null
  );
create policy "An unpublished shop's portfolio is only for its team and Carza" on public.service_shop_portfolio
  as restrictive to anon, authenticated
  using (
    private.is_published_service_shop(dealership_id) is not null
    or (select private.is_admin())
    or private.works_at(dealership_id, 'staff', (select auth.uid())) is not null
  );
create policy "An unpublished shop is only for its team and Carza" on public.parts_shops
  as restrictive to anon, authenticated
  using (
    (not paused and private.is_published(status))
    or (select private.is_admin())
    or private.works_at(dealership_id, 'staff', (select auth.uid())) is not null
  );
create policy "An unpublished shop's prices are only for its team and Carza" on public.part_offers
  as restrictive to anon, authenticated
  using (
    private.is_published_parts_shop(dealership_id) is not null
    or (select private.is_admin())
    or private.works_at(dealership_id, 'staff', (select auth.uid())) is not null
  );
create policy "An unpublished shop's photos are only for its team and Carza" on public.part_offer_photos
  as restrictive to anon, authenticated
  using (
    private.is_published_parts_shop(dealership_id) is not null
    or (select private.is_admin())
    or private.works_at(dealership_id, 'staff', (select auth.uid())) is not null
  );

-- The same rule as before, with the listing asked before the team: most vehicles have a published one,
-- and the team is a look at another table.
alter policy "Vehicles visible with their listings, or to their owners" on public.vehicles
  using (
    owner_user_id = (select auth.uid())
    or exists (select 1 from public.listings l where l.vehicle_id = vehicles.id)
    or (owner_dealership_id is not null and private.is_dealership_member(owner_dealership_id))
  );

-- No statistics are kept on these columns.
alter table public.profile_private
  alter column postal_code set statistics 0,
  alter column location set statistics 0,
  alter column invited_by set statistics 0;
alter table public.notifications
  alter column data set statistics 0;
alter table public.push_subscriptions
  alter column endpoint set statistics 0,
  alter column p256dh set statistics 0,
  alter column auth set statistics 0;
alter table public.vehicle_search_recents
  alter column searches set statistics 0;
alter table public.game_scores
  alter column best_score set statistics 0,
  alter column best_at set statistics 0,
  alter column run_started_at set statistics 0,
  alter column removed_at set statistics 0;
alter table public.reports
  alter column reporter_id set statistics 0,
  alter column target_id set statistics 0,
  alter column details set statistics 0,
  alter column target_snapshot set statistics 0,
  alter column resolved_by set statistics 0;
alter table public.test_drive_requests
  alter column proposed_times set statistics 0,
  alter column confirmed_time set statistics 0,
  alter column confirmed_end set statistics 0,
  alter column requester_note set statistics 0,
  alter column dealer_note set statistics 0;
alter table public.listing_sales
  alter column amount_cents set statistics 0,
  alter column note set statistics 0,
  alter column recorded_by set statistics 0;
alter table public.listing_views_daily
  alter column views set statistics 0;
alter table public.listings
  alter column description set statistics 0,
  alter column stock_number set statistics 0;
alter table public.vehicles
  alter column vin set statistics 0;
alter table public.listing_photos
  alter column storage_path set statistics 0;
alter table public.dealerships
  alter column name set statistics 0,
  alter column description set statistics 0,
  alter column phone set statistics 0,
  alter column website set statistics 0,
  alter column address_line1 set statistics 0,
  alter column address_line2 set statistics 0,
  alter column postal_code set statistics 0,
  alter column city set statistics 0,
  alter column region set statistics 0,
  alter column location set statistics 0;
alter table public.service_shops
  alter column name set statistics 0,
  alter column description set statistics 0,
  alter column phone set statistics 0,
  alter column website set statistics 0,
  alter column address_line1 set statistics 0,
  alter column address_line2 set statistics 0,
  alter column postal_code set statistics 0,
  alter column city set statistics 0,
  alter column region set statistics 0;
alter table public.parts_shops
  alter column name set statistics 0,
  alter column description set statistics 0,
  alter column phone set statistics 0,
  alter column website set statistics 0,
  alter column postal_code set statistics 0,
  alter column city set statistics 0,
  alter column region set statistics 0;
alter table public.service_shop_portfolio
  alter column storage_path set statistics 0,
  alter column poster_path set statistics 0;
alter table public.part_offers
  alter column price_cents set statistics 0,
  alter column url set statistics 0;
alter table public.part_offer_photos
  alter column storage_path set statistics 0;

-- That leaves the ones there are. Setting a column to the type it already has drops them, without rewriting
-- the table. It can't be done to a column that a policy or a trigger names: if one of those has any, this
-- stops with nothing changed.
do $$
declare
  v_retype text;
begin
  for v_retype in
    select format(
      'alter table %s alter column %I type %s',
      attrelid::regclass, attname, format_type(atttypid, atttypmod)
    )
    from pg_statistic
    join pg_attribute on attrelid = starelid and attnum = staattnum
    where attstattarget = 0
  loop
    execute v_retype;
  end loop;
end $$;

-- Only now: a new type builds these two again.
alter index public.notifications_unread_message_uniq alter column 2 set statistics 0;
alter index public.notifications_unread_like_uniq alter column 3 set statistics 0;

-- Rows are looked up by their keys, never by a private column. A unique rule on one holds a fingerprint of
-- it instead, which keeps the same rule.
drop index
  public.vehicles_vin_idx,
  public.profile_private_location_idx,
  public.profile_private_invited_by_idx,
  public.game_scores_board_idx,
  public.listing_sales_recorded_by_idx,
  public.reports_target_idx,
  public.reports_resolved_by_idx,
  public.reports_one_per_target_uniq;
create unique index reports_one_per_target_uniq
  on public.reports (md5(reporter_id::text), target_type, md5(target_id::text));
alter table public.listings drop constraint listings_dealer_stock_number_uniq;
create unique index listings_dealer_stock_number_uniq
  on public.listings (seller_dealership_id, md5(stock_number));
alter table public.listing_photos drop constraint listing_photos_storage_path_key;
create unique index listing_photos_storage_path_key on public.listing_photos (md5(storage_path));
alter table public.service_shop_portfolio
  drop constraint service_shop_portfolio_storage_path_key,
  drop constraint service_shop_portfolio_poster_path_key;
create unique index service_shop_portfolio_storage_path_key
  on public.service_shop_portfolio (md5(storage_path));
create unique index service_shop_portfolio_poster_path_key
  on public.service_shop_portfolio (md5(poster_path));
alter table public.part_offer_photos drop constraint part_offer_photos_storage_path_key;
create unique index part_offer_photos_storage_path_key on public.part_offer_photos (md5(storage_path));
alter table public.push_subscriptions drop constraint push_subscriptions_endpoint_key;
create unique index push_subscriptions_endpoint_key on public.push_subscriptions (md5(endpoint));

-- As it was (20261103020000_web_push.sql), but for that fingerprint: a browser has one endpoint.
create or replace function public.save_push_subscription(p_endpoint text, p_p256dh text, p_auth text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := (select auth.uid());
begin
  if v_user is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;

  insert into public.push_subscriptions (user_id, endpoint, p256dh, auth)
  values (v_user, p_endpoint, p_p256dh, p_auth)
  on conflict (md5(endpoint)) do update
    set user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth, created_at = now();

  delete from public.push_subscriptions
  where user_id = v_user
    and id not in (
      select id from public.push_subscriptions where user_id = v_user order by created_at desc limit 10
    );
end;
$$;
