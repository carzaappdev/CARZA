-- The waitlist's Coastal Drive leaderboard (Coming Soon mode): the ten fastest waitlist members, each
-- under a name they chose.
--
-- Who can be on it: someone who joined the waitlist in that browser. Joining hands the browser a play
-- pass, a signed cookie holding a random id and no personal data (apps/web/src/lib/play-pass.ts). The
-- server checks the signature and passes that id in here. There are no accounts on the waitlist, so
-- nothing here can lean on auth.uid(): the functions that write are callable with the server's secret key
-- only, like join_waitlist. The id is not linked to the signup, to an email or to a person.
--
-- What is ranked: the top speed of a player's best run, in whole MPH, as the game shows it when a run
-- ends. The game runs in the player's browser, so a speed can be made up. The car speeds up on its own,
-- by a fixed rule, so the speed a run can have reached depends only on how long it has lasted:
--   metres a second after t seconds = -45 + sqrt(4900 + 522 t)   (game.js: starts at 25, gains 5.8/(1 + v/45))
-- which the game shows as MPH (times 2.237, rounded). The database notes when a run starts, so it knows
-- the highest speed that run can have reached, and a started run counts once. A made-up speed is
-- accepted only from someone who waited as long as driving there would have taken; for those, a Carza
-- admin can take a player off the board.
--
-- Names: chosen once, 3 to 20 lowercase letters, digits or underscores, unique, and never one of Carza's
-- own handles or a member's username. A name is shown to everyone; nothing else about a player is.
--
-- This board ends with the waitlist. Additive, and inserts no rows.

-- ---------------------------------------------------------------------------
-- waitlist_game_scores: one row per play pass that has started a run.
-- ---------------------------------------------------------------------------
create table public.waitlist_game_scores (
  -- The play pass's random id.
  pass_id uuid primary key,
  -- The player's chosen name. Null until they choose one, and off the board until then.
  name text unique check (name ~ '^[a-z0-9_]{3,20}$'),
  -- The top speed of the player's best run, in whole MPH. 0 until a run has counted. The same ceiling
  -- as GAME_SCORE_MAX in @carza/shared.
  best_score integer not null default 0 check (best_score between 0 and 2000),
  -- When the best was set. Earlier wins a tie.
  best_at timestamptz,
  -- When the run in progress started, by the database's clock. Null when there is none.
  run_started_at timestamptz,
  -- Set when a Carza admin takes this player off the board. The row is kept, so they stay off.
  removed_at timestamptz,
  -- Which Carza admin did.
  removed_by uuid references public.profiles (id) on delete set null,
  -- A keyed hash of the network address the player first played from, used only to limit how many new
  -- players one sender can add. Never the address itself, and made under the board's own label, so it
  -- matches no hash in waitlist_signups.
  sender_hash text not null check (sender_hash ~ '^[0-9a-f]{64}$'),
  created_at timestamptz not null default now()
);

-- The board in the order it is shown: fastest first, the earlier one first on a tie, then by id so the
-- order never wavers. Only rows that can be on the board are in it.
create index waitlist_game_scores_board_idx
  on public.waitlist_game_scores (best_score desc, best_at, pass_id)
  where removed_at is null and name is not null and best_score > 0;
-- The per-sender limit on new players.
create index waitlist_game_scores_sender_idx
  on public.waitlist_game_scores (sender_hash, created_at desc);
-- Covers the removed_by foreign key. Nearly every row has none.
create index waitlist_game_scores_removed_by_idx on public.waitlist_game_scores (removed_by)
  where removed_by is not null;

alter table public.waitlist_game_scores enable row level security;

revoke all on public.waitlist_game_scores from anon, authenticated;
-- What Carza admins can look at: names, speeds and who was taken off. Not the pass id or the sender
-- hash, and not when a row was made or a best was set: times could be lined up against the waitlist's
-- signups to guess whose row it is.
grant select (name, best_score, removed_at) on public.waitlist_game_scores to authenticated;

create policy "Admins read the waitlist game board" on public.waitlist_game_scores
  for select to authenticated using ((select private.is_admin()));
-- No insert, update or delete policy, and no grant for them: the functions below are the only way in.

-- ---------------------------------------------------------------------------
-- A run starts
-- ---------------------------------------------------------------------------
-- Notes the start of a run for this play pass, by the database's clock. Starting again moves the mark
-- to now, so a run can never be made to look longer than it was. Changes nothing for a player who was
-- taken off the board.
--
-- Two limits, both far beyond what the game can be played: a start within a second of the last one
-- changes nothing while that run is still open (a run lasts a few seconds at the very least), so an
-- open run's mark moves at most once a second (a start that follows a handed-in speed is taken at
-- once); and one sender can add 20 new players an hour (joining the waitlist is itself held to 10 new
-- signups an hour per sender).
create function public.waitlist_game_start(p_pass uuid, p_sender_hash text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_started timestamptz;
  v_removed timestamptz;
begin
  if p_pass is null or p_sender_hash is null then
    raise exception 'A play pass and a sender are required' using errcode = '22023';
  end if;

  select s.run_started_at, s.removed_at into v_started, v_removed
  from public.waitlist_game_scores s
  where s.pass_id = p_pass
  for update;

  if found then
    if v_removed is not null
       or (v_started is not null and v_started > clock_timestamp() - interval '1 second') then
      return;
    end if;
    update public.waitlist_game_scores s set run_started_at = clock_timestamp() where s.pass_id = p_pass;
    return;
  end if;

  -- A new player. One sender at a time, so parallel requests can't all slip under the limit.
  perform pg_advisory_xact_lock(hashtext('waitlist-game:' || p_sender_hash));
  if (
    select count(*) from public.waitlist_game_scores s
    where s.sender_hash = p_sender_hash and s.created_at > now() - interval '1 hour'
  ) >= 20 then
    raise exception 'Too many new players' using errcode = 'CZ429';
  end if;

  insert into public.waitlist_game_scores as s (pass_id, sender_hash, run_started_at)
  values (p_pass, p_sender_hash, clock_timestamp())
  on conflict (pass_id) do update set run_started_at = excluded.run_started_at
  where s.removed_at is null;
end;
$$;

-- ---------------------------------------------------------------------------
-- A run ends
-- ---------------------------------------------------------------------------
-- Hands in the top speed of the run in progress, in whole MPH. Says what became of it, with the
-- player's best speed as it now stands:
--   'best'     a new personal best, saved
--   'kept'     not higher than their best, which stands
--   'refused'  faster than the time since the start allows; not saved
--   'no_run'   no started run to count it for (none was started, or its speed is already in)
--   'removed'  a Carza admin took this player off the board; nothing is saved, and best is 0
-- A run counts once: 'best', 'kept' and 'refused' all use it up.
--
-- The speed allowed is the one the game's own rule gives for the time since the start, plus ten seconds
-- for a start request that was slow to arrive and 2 MPH for rounding. The game's clock never runs faster
-- than the real one (pausing only makes a run longer), and its small steps overshoot the rule by less
-- than a tenth of a mile an hour, so an honest speed always fits.
create function public.waitlist_game_submit(p_pass uuid, p_score integer)
returns table (status text, best integer)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_best integer;
  v_started timestamptz;
  v_removed timestamptz;
  v_now timestamptz;
  v_seconds numeric;
  v_status text;
begin
  if p_pass is null then
    raise exception 'A play pass is required' using errcode = '22023';
  end if;
  if p_score is null or p_score < 0 or p_score > 2000 then
    raise exception 'Speed out of range' using errcode = '22023';
  end if;

  -- Lock the player's row: of two speeds sent at the same moment, the second waits here and then
  -- finds the run already used.
  select s.best_score, s.run_started_at, s.removed_at into v_best, v_started, v_removed
  from public.waitlist_game_scores s
  where s.pass_id = p_pass
  for update;

  if v_removed is not null then
    return query select 'removed'::text, 0;
    return;
  end if;
  -- No row at all lands here too.
  if v_started is null then
    return query select 'no_run'::text, coalesce(v_best, 0);
    return;
  end if;

  -- The real time, read after any wait for the lock.
  v_now := clock_timestamp();
  v_seconds := greatest(extract(epoch from v_now - v_started), 0) + 10;
  if p_score > 2 + floor(2.237 * (-45 + sqrt(4900 + 522 * v_seconds))) then
    v_status := 'refused';
  elsif p_score > v_best then
    v_status := 'best';
    v_best := p_score;
  else
    v_status := 'kept';
  end if;

  -- Whatever became of the speed, the run is used up.
  update public.waitlist_game_scores s
  set run_started_at = null,
      best_score = v_best,
      best_at = case when v_status = 'best' then v_now else s.best_at end
  where s.pass_id = p_pass;

  return query select v_status, v_best;
end;
$$;

-- ---------------------------------------------------------------------------
-- A player chooses their name
-- ---------------------------------------------------------------------------
-- Once, after their first run. Says what happened:
--   'saved'    the name is theirs
--   'invalid'  not 3 to 20 lowercase letters, digits or underscores
--   'taken'    another player has it, or it is one of Carza's own handles or a member's username
--   'named'    this player already has a name (it can't be changed)
--   'no_run'   this play pass has not started a run yet
--   'removed'  a Carza admin took this player off the board
create function public.waitlist_game_name(p_pass uuid, p_name text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_name text;
  v_removed timestamptz;
begin
  if p_pass is null then
    raise exception 'A play pass is required' using errcode = '22023';
  end if;
  if p_name is null or p_name !~ '^[a-z0-9_]{3,20}$' then
    return 'invalid';
  end if;

  select s.name, s.removed_at into v_name, v_removed
  from public.waitlist_game_scores s
  where s.pass_id = p_pass
  for update;

  if not found then
    return 'no_run';
  end if;
  if v_removed is not null then
    return 'removed';
  end if;
  if v_name is not null then
    return 'named';
  end if;
  if private.is_reserved_username(p_name)
     or exists (select 1 from public.profiles p where p.username = p_name) then
    return 'taken';
  end if;

  begin
    update public.waitlist_game_scores s set name = p_name where s.pass_id = p_pass;
  exception when unique_violation then
    return 'taken';
  end;
  return 'saved';
end;
$$;

-- ---------------------------------------------------------------------------
-- The board
-- ---------------------------------------------------------------------------
-- The ten fastest named players: place, name and top speed. The same ten for everyone. `you` marks the
-- row of the play pass given (null for a visitor without one). A player who is not among the ten gets
-- their own row added last, with no place; it has no name either until they choose one. Nothing else
-- leaves the table: no ids, no times, and no sign of who was removed.
create function public.waitlist_game_board(p_pass uuid default null)
returns table (place integer, username text, score integer, you boolean)
language sql
stable
security definer
set search_path = ''
as $$
  with top as (
    select
      s.pass_id,
      s.name,
      s.best_score,
      row_number() over (order by s.best_score desc, s.best_at, s.pass_id) as place
    from public.waitlist_game_scores s
    where s.removed_at is null
      and s.name is not null
      and s.best_score > 0
    order by s.best_score desc, s.best_at, s.pass_id
    limit 10
  )
  select b.place, b.username, b.score, b.you
  from (
    select
      t.place::integer as place,
      t.name as username,
      t.best_score as score,
      coalesce(t.pass_id = p_pass, false) as you
    from top t
    union all
    select null::integer, s.name, s.best_score, true
    from public.waitlist_game_scores s
    where s.pass_id = p_pass
      and s.removed_at is null
      and s.best_score > 0
      and not exists (select 1 from top t where t.pass_id = s.pass_id)
  ) b
  order by b.place nulls last;
$$;

-- ---------------------------------------------------------------------------
-- Taking a player off the board
-- ---------------------------------------------------------------------------
-- Carza admins only, signed in as themselves. The player no longer appears, their row is kept, and
-- speeds handed in from that play pass afterwards are not saved. Removing someone who is already off
-- changes nothing. There is no function to put someone back: clear removed_at and removed_by by hand.
create function public.waitlist_game_remove(p_name text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_pass uuid;
begin
  if not private.is_admin() then
    raise exception 'Only Carza admins can take a player off the board' using errcode = '42501';
  end if;

  select s.pass_id into v_pass from public.waitlist_game_scores s where s.name = p_name;
  if not found then
    raise exception 'No player with that name' using errcode = 'P0002';
  end if;

  update public.waitlist_game_scores s
  set removed_at = now(), removed_by = auth.uid(), run_started_at = null
  where s.pass_id = v_pass and s.removed_at is null;
end;
$$;

revoke all on function public.waitlist_game_start(uuid, text) from public, anon, authenticated;
revoke all on function public.waitlist_game_submit(uuid, integer) from public, anon, authenticated;
revoke all on function public.waitlist_game_name(uuid, text) from public, anon, authenticated;
revoke all on function public.waitlist_game_board(uuid) from public, anon, authenticated;
revoke all on function public.waitlist_game_remove(text) from public, anon, authenticated;
grant execute on function public.waitlist_game_start(uuid, text) to service_role;
grant execute on function public.waitlist_game_submit(uuid, integer) to service_role;
grant execute on function public.waitlist_game_name(uuid, text) to service_role;
grant execute on function public.waitlist_game_board(uuid) to service_role;
grant execute on function public.waitlist_game_remove(text) to authenticated;
