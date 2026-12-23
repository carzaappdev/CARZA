-- Suspending a member (Mahdy, 2026-12-23): a Carza admin can suspend a member, and lift it again.
--
-- A suspended member is signed out everywhere and can't sign in. Only Carza's admins still see their
-- profile and what they made: posts, reels, events, garage, collections, reviews and cars for sale.
-- Nothing they made is deleted, so lifting it brings it all back. A business they work at isn't
-- touched: Carza suspends a business on its own review page.
--
-- It builds on blocks: for everyone but Carza's admins a suspended member counts as blocked, so
-- whatever a block hides (private.blocked_ids) or stops (private.is_blocked_pair) follows by itself.
-- What a block leaves alone is added here: the profile, cars for sale, private events, the game's
-- Top 10 and event reminders.
-- Additive: the app that is live today suspends nobody, and works as before.

-- Give up, with nothing changed, if something else holds one of these tables for two seconds. Then run it
-- again.
set local lock_timeout = '2s';

create table public.suspensions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  -- For Carza's admins only.
  reason text not null check (char_length(btrim(reason)) between 1 and 500),
  suspended_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  lifted_by uuid references public.profiles (id) on delete set null,
  lifted_at timestamptz
);
-- One at a time for each member. The ones that were lifted stay, as the record.
create unique index suspensions_current_uniq on public.suspensions (user_id) where lifted_at is null;
-- No statistics are kept on this column.
alter table public.suspensions alter column reason set statistics 0;

alter table public.suspensions enable row level security;
create policy "Suspensions are only for Carza" on public.suspensions
  for select to authenticated using ((select private.is_admin()));
-- Written by the two functions at the end, and by nothing else.
revoke all on public.suspensions from anon, authenticated;
grant select on public.suspensions to authenticated;

create function private.is_suspended(p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.suspensions s where s.user_id = p_user_id and s.lifted_at is null
  );
$$;

-- Whose things are hidden from the viewer because they are suspended: nobody's, for a Carza admin.
create function private.suspended_ids()
returns uuid[]
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(array_agg(s.user_id), '{}')
  from public.suspensions s
  where s.lifted_at is null and not (select private.is_admin());
$$;
revoke all on function private.is_suspended(uuid), private.suspended_ids() from public;
grant execute on function private.suspended_ids() to anon, authenticated;

-- As they were (20261028010100_blocks_and_social_reports.sql), with suspended members.
create or replace function private.blocked_ids()
returns uuid[]
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(array_agg(s.id), '{}')
  from (
    select b.blocked_id as id from public.blocks b where b.blocker_id = (select auth.uid())
    union
    select b.blocker_id from public.blocks b where b.blocked_id = (select auth.uid())
    union
    select unnest(private.suspended_ids())
  ) s;
$$;

create or replace function private.is_blocked_pair(p_a uuid, p_b uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.is_suspended(p_a) or private.is_suspended(p_b) or exists (
    select 1 from public.blocks b
    where (b.blocker_id = p_a and b.blocked_id = p_b) or (b.blocker_id = p_b and b.blocked_id = p_a)
  );
$$;

alter policy "Profiles are public" on public.profiles
  using (id <> all (coalesce((select private.suspended_ids()), '{}'::uuid[])));
alter policy "Profiles are public" on public.profiles rename to "Profiles are public, minus suspended members";

-- A dealership's car has no member as its seller, so it is asked for first.
alter policy "Public listings are visible; sellers see their own" on public.listings
  using (
    (
      status in ('active', 'pending', 'sold')
      and case when seller_user_id is null
        then private.is_verified_dealership(seller_dealership_id)
        else seller_user_id <> all (coalesce((select private.suspended_ids()), '{}'::uuid[]))
      end
    )
    or seller_user_id = (select auth.uid())
    or (seller_dealership_id is not null and private.is_dealership_member(seller_dealership_id))
    or (select private.is_admin())
  );

alter policy "Public events minus blocked hosts; private ones for their host " on public.events
  using (
    case when is_private
      then host_id = (select auth.uid()) or (
        private.is_event_guest(id)
        and host_id <> all (coalesce((select private.suspended_ids()), '{}'::uuid[]))
      )
      else host_id <> all (coalesce((select private.blocked_ids()), '{}'::uuid[]))
    end
  );

-- As it was (20261220204213_private_events.sql), and a visitor doesn't get a suspended host either.
create or replace function public.private_event_host(p_event_id uuid)
returns table (username text, display_name text, avatar_path text, badge public.profile_badge)
language sql
stable
security definer
set search_path = ''
as $$
  select p.username, p.display_name, p.avatar_path, p.badge
  from public.events e
  join public.profiles p on p.id = e.host_id
  where e.id = p_event_id
    and e.is_private
    and not private.can_see_event(e.id)
    and not private.is_blocked_pair((select auth.uid()), e.host_id);
$$;

-- As it was (20261209221516_game_leaderboard.sql), minus suspended members.
create or replace function public.game_leaderboard()
returns table (place integer, username text, score integer, you boolean)
language sql
stable
security definer
set search_path = ''
as $$
  with top as (
    select
      s.user_id,
      p.username,
      s.best_score,
      row_number() over (order by s.best_score desc, s.best_at, s.user_id) as place
    from public.game_scores s
    join public.profiles p on p.id = s.user_id
    where s.removed_at is null
      and s.best_score > 0
      and not p.official
      and p.role <> 'admin'
      and not exists (
        select 1 from public.suspensions x where x.user_id = s.user_id and x.lifted_at is null
      )
    order by s.best_score desc, s.best_at, s.user_id
    limit 10
  )
  select b.place, b.username, b.score, b.you
  from (
    select
      t.place::integer as place,
      t.username,
      t.best_score as score,
      coalesce(t.user_id = (select auth.uid()), false) as you
    from top t
    union all
    select null::integer, p.username, s.best_score, true
    from public.game_scores s
    join public.profiles p on p.id = s.user_id
    where s.user_id = (select auth.uid())
      and s.removed_at is null
      and s.best_score > 0
      and not exists (select 1 from top t where t.user_id = s.user_id)
  ) b
  order by b.place nulls last;
$$;

-- As it was (20261028020100_social_notifications.sql): nobody is reminded of an event they can't open.
create or replace function private.send_event_reminders()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count integer;
begin
  with due as (
    update public.events e set reminded_at = now()
    where e.reminded_at is null
      and e.cancelled_at is null
      and e.starts_at > now()
      and e.starts_at <= now() + interval '24 hours'
      and not private.is_suspended(e.host_id)
    returning e.id, e.title, e.starts_at
  )
  insert into public.notifications (user_id, type, data)
  select r.user_id, 'event_reminder', jsonb_build_object(
    'event_id', d.id, 'snippet', private.snippet(d.title), 'starts_at', d.starts_at
  )
  from due d join public.event_rsvps r on r.event_id = d.id;
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

-- The two below are about the token a suspended member already holds: the app stops taking it at once,
-- but the API does for up to an hour, until it runs out.

-- Everything a member makes passes here, so nothing new is made with it.
-- As it was (20261028010100_blocks_and_social_reports.sql) otherwise.
create or replace function private.enforce_rate_limit(p_bucket text, p_subject uuid default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_subject uuid := coalesce(p_subject, auth.uid());
  v_limit record;
  v_window_start timestamptz;
  v_count integer;
begin
  -- Limits apply to API callers, identified by the role PostgREST/Storage switched to (`anon` or
  -- `authenticated`). The `role` setting is unaffected by SECURITY DEFINER, unlike current_user.
  -- Direct SQL (migrations, seed, SQL editor) and the service role are trusted and skip.
  if coalesce(current_setting('role', true), 'none') not in ('anon', 'authenticated') then
    return;
  end if;
  if v_subject is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;
  if private.is_suspended(auth.uid()) then
    raise exception 'This account is suspended' using errcode = '42501';
  end if;

  -- A bucket can have several windows (e.g. per hour and per day).
  for v_limit in
    select b.max_count, b.window_seconds from private.rate_limit_buckets b where b.bucket = p_bucket
  loop
    v_window_start := to_timestamp(floor(extract(epoch from now()) / v_limit.window_seconds) * v_limit.window_seconds);

    insert into private.rate_limits as r (key, window_start)
    values (p_bucket || ':' || v_limit.window_seconds || ':' || v_subject, v_window_start)
    on conflict (key, window_start) do update set count = r.count + 1
    returning r.count into v_count;

    if v_count > v_limit.max_count then
      raise exception 'Rate limit exceeded for %', p_bucket using errcode = 'CZ429';
    end if;
  end loop;

  if not found then
    raise exception 'Unknown rate limit bucket %', p_bucket;
  end if;

  -- Opportunistic cleanup of expired windows (~1% of calls).
  if random() < 0.01 then
    delete from private.rate_limits where window_start < now() - interval '2 days';
  end if;
end;
$$;

-- Nor do they act for a business they work at. As it was (20261024223806_dealerships.sql) otherwise.
create or replace function private.is_dealership_member(p_dealership_id uuid, p_min_role public.dealer_role default 'staff')
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.dealership_members m
    where m.dealership_id = p_dealership_id
      and m.user_id = (select auth.uid())
      and m.role >= p_min_role
      and not private.is_suspended(m.user_id)
  );
$$;

create function public.suspend_member(p_user_id uuid, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_carza boolean;
begin
  if not private.is_admin() then
    raise exception 'Only admins can suspend a member' using errcode = '42501';
  end if;
  select p.official or p.role = 'admin' into v_carza from public.profiles p where p.id = p_user_id;
  if v_carza is null then
    raise exception 'No such member' using errcode = 'P0002';
  end if;
  if v_carza then
    raise exception 'Carza’s own accounts can’t be suspended.' using errcode = 'P0001';
  end if;

  insert into public.suspensions (user_id, reason, suspended_by)
  values (p_user_id, btrim(p_reason), (select auth.uid()))
  on conflict (user_id) where lifted_at is null do nothing;

  -- Signed out on every device, and refused from now on, however they sign in. Their devices get no more
  -- alerts, and the alerts they caused go: each names them, and may quote them.
  update auth.users set banned_until = now() + interval '100 years' where id = p_user_id;
  delete from auth.sessions where user_id = p_user_id;
  delete from public.push_subscriptions where user_id = p_user_id;
  delete from public.notifications where data ->> 'actor_id' = p_user_id::text;

  -- This is Carza's answer to the reports on the account itself and on their messages. The ones on what
  -- they posted stay open: it would be back if the suspension is lifted.
  update public.reports r
  set status = 'resolved', resolved_by = (select auth.uid()), resolved_at = now()
  where r.status in ('open', 'reviewing')
    and (
      (r.target_type = 'user' and r.target_id = p_user_id)
      or (r.target_type = 'message' and r.target_snapshot ->> 'sender_id' = p_user_id::text)
    );
end;
$$;

create function public.lift_suspension(p_user_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not private.is_admin() then
    raise exception 'Only admins can lift a suspension' using errcode = '42501';
  end if;
  update public.suspensions
  set lifted_at = now(), lifted_by = (select auth.uid())
  where user_id = p_user_id and lifted_at is null;
  if not found then
    raise exception 'That member isn’t suspended' using errcode = 'P0002';
  end if;
  update auth.users set banned_until = null where id = p_user_id;
end;
$$;

revoke all on function public.suspend_member(uuid, text), public.lift_suspension(uuid) from public, anon;
grant execute on function public.suspend_member(uuid, text), public.lift_suspension(uuid) to authenticated;
