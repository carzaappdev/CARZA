-- Suspending a member (Mahdy, 2026-12-23): a Carza admin can suspend a member, and lift it again.
--
-- A suspended member is signed out everywhere and can't sign in. Only Carza's admins still see their
-- profile and what they made: posts, reels, events, garage, collections, reviews and cars for sale.
-- Nothing they made is deleted, so lifting it brings it all back. A business they work at isn't
-- touched: Carza suspends a business on its own review page.
--
-- It builds on blocks. What a block hides (private.blocked_ids) is hidden from everyone but Carza's
-- admins, and what a block stops (private.is_blocked_pair) stops for everyone. What a block leaves
-- alone is added here: the profile, cars for sale, private events, the game's Top 10 and event
-- reminders.
-- Additive: the app that is live today suspends nobody, and works as before.

-- Give up, with nothing changed, if something else holds one of these tables for two seconds. Then run it
-- again.
set local lock_timeout = '2s';

-- Who is suspended now. Lifting a suspension deletes its row.
create table public.suspensions (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  -- For Carza's admins only.
  reason text not null check (char_length(btrim(reason)) between 1 and 500),
  suspended_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now()
);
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
  select exists (select 1 from public.suspensions s where s.user_id = p_user_id);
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
  where not (select private.is_admin());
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
      and not exists (select 1 from public.suspensions x where x.user_id = s.user_id)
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

-- The access token a suspended member already holds would work until it runs out, for up to an hour. The
-- API now asks this before every request, and answers one with that token as it answers a visitor.
create function private.before_request()
returns void
language plpgsql
set search_path = ''
as $$
begin
  if private.is_suspended((select auth.uid())) then
    perform set_config('role', 'anon', true), set_config('request.jwt.claims', '{"role":"anon"}', true);
  end if;
end;
$$;
grant execute on function private.before_request(), private.is_suspended(uuid)
  to anon, authenticated, service_role;
alter role authenticator set pgrst.db_pre_request = 'private.before_request';
notify pgrst, 'reload config';

-- Files, and messages arriving on an open page, don't come through the API: their rules ask for themselves.
create policy "Not for suspended members" on storage.objects as restrictive to authenticated
  using ((select not private.is_suspended((select auth.uid()))));
-- (On messages it is in the rule that was there, so that this one is still checked before anything else.)
alter policy "Members read messages" on public.messages
  using (
    private.is_conversation_member(conversation_id)
    and (select not private.is_suspended((select auth.uid())))
  );

-- Nor is anything sent to them, by push or by email (a business's messages go to everyone who works there).
-- As it was (20261103020000_web_push.sql) otherwise.
create or replace trigger notifications_dispatch_push
  after insert on public.notifications
  for each row when (not private.is_suspended(new.user_id))
  execute function private.dispatch_push();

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
  on conflict (user_id) do nothing;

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
  delete from public.suspensions where user_id = p_user_id;
  if not found then
    raise exception 'That member isn’t suspended' using errcode = 'P0002';
  end if;
  update auth.users set banned_until = null where id = p_user_id;
end;
$$;

revoke all on function public.suspend_member(uuid, text), public.lift_suspension(uuid) from public, anon;
grant execute on function public.suspend_member(uuid, text), public.lift_suspension(uuid) to authenticated;
