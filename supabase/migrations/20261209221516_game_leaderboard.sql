-- Coastal Drive leaderboard: each member's best score, and the ten best for everyone to see.
--
-- The game runs in the player's browser and counts the score there, so a score can be made up. Two
-- things keep the board honest. The database notes when a run starts and refuses a score that is more
-- than that much time could have earned, and a started run counts once. And Carza admins can take a
-- member off the board. The first stops impossible scores, not patient ones: someone who lets the
-- clock run can still hand in a number that fits the time, which is what the second is for.
--
-- The board ranks members only. Carza's own accounts (the official account and admins) are never on
-- it, whatever they score. And it is one board, the same for everyone who looks: blocks do not change
-- it. A board that hid people from each other would let a member hide from the admins who police it,
-- and would show different people different places.
--
-- Nothing is written through the API directly: the table is closed to it, and the four functions
-- below are the only way in. Each acts for whoever is signed in (never for an id the browser sent),
-- so the rules hold for someone calling them straight through the API as well.
--
-- Additive. Inserts no scores: the sample ones on local builds come from supabase/seed.sql.

-- ---------------------------------------------------------------------------
-- game_scores: one row per member who has started a run.
-- ---------------------------------------------------------------------------
create table public.game_scores (
  -- Deleting an account takes its score with it.
  user_id uuid primary key references public.profiles (id) on delete cascade,
  -- The same ceiling as GAME_SCORE_MAX in @carza/shared.
  best_score integer not null default 0 check (best_score between 0 and 1000000),
  -- When the best was set. Earlier wins a tie.
  best_at timestamptz,
  -- When the run in progress started, by the database's clock. Null when there is none.
  run_started_at timestamptz,
  -- Set when a Carza admin takes this member off the board. The score is kept for the record.
  removed_at timestamptz,
  -- Which Carza admin did. Not granted to API roles (see below): Carza's record, not theirs.
  removed_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now()
);

-- The board in the order it is shown: highest score first, the earlier one first on a tie, then by id
-- so the order never wavers. Only rows that can be on the board are in it.
create index game_scores_board_idx on public.game_scores (best_score desc, best_at, user_id)
  where removed_at is null and best_score > 0;
-- Covers the removed_by foreign key. Nearly every row has none, so only the ones that do are in it.
create index game_scores_removed_by_idx on public.game_scores (removed_by)
  where removed_by is not null;

alter table public.game_scores enable row level security;

revoke all on public.game_scores from anon, authenticated;
-- Every column but removed_by.
grant select (user_id, best_score, best_at, run_started_at, removed_at, created_at)
  on public.game_scores to authenticated;

-- One policy for both readers. No insert, update or delete policy, and no grant for them either: the
-- functions below are the only way to change a row.
create policy "Members read their own game score, Carza reads all" on public.game_scores
  for select to authenticated
  using (user_id = (select auth.uid()) or (select private.is_admin()));

-- ---------------------------------------------------------------------------
-- A run starts
-- ---------------------------------------------------------------------------
-- Notes the start of a run for whoever is signed in, by the database's clock. Starting again moves
-- the mark to now, so a run can never be made to look longer than it was. Changes nothing for a member
-- who was taken off the board.
--
-- Limited like every other write a member can repeat at will: 30 starts a minute and 1,000 an hour,
-- far more than the game can be played (a run lasts a few seconds at the very least). A score needs a
-- started run, so this one limit bounds both.
insert into private.rate_limit_buckets (bucket, max_count, window_seconds) values
  ('game_run', 30, 60),
  ('game_run', 1000, 3600);

create function public.start_game_run()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'Not signed in' using errcode = '42501';
  end if;
  perform private.enforce_rate_limit('game_run');
  insert into public.game_scores as s (user_id, run_started_at)
  values (v_uid, clock_timestamp())
  on conflict (user_id) do update set run_started_at = excluded.run_started_at
  where s.removed_at is null;
end;
$$;

-- ---------------------------------------------------------------------------
-- A run ends
-- ---------------------------------------------------------------------------
-- Hands in the score of the run in progress. Says what became of it, with the member's best score as
-- it now stands:
--   'best'     a new personal best, saved
--   'kept'     not higher than their best, which stands
--   'refused'  more points than the time since the start could have earned; not saved
--   'no_run'   no started run to count it for (none was started, or its score is already in)
--   'removed'  a Carza admin took this member off the board; nothing is saved, and best is 0
-- A run counts once: 'best', 'kept' and 'refused' all use it up.
--
-- The time allowed is 250 points for every second since the start, plus 250 for a start request that
-- was slow to arrive. The game's own scoring comes to under 220 a second over any run of up to an
-- hour, and its clock never runs faster than the real one (pausing only makes a run longer), so an
-- honest score fits.
create function public.submit_game_score(p_score integer)
returns table (status text, best integer)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_best integer;
  v_started timestamptz;
  v_removed timestamptz;
  v_now timestamptz;
  v_status text;
begin
  if v_uid is null then
    raise exception 'Not signed in' using errcode = '42501';
  end if;
  if p_score is null or p_score < 0 or p_score > 1000000 then
    raise exception 'Score out of range' using errcode = '22023';
  end if;

  -- Lock the member's row: of two scores sent at the same moment, the second waits here and then
  -- finds the run already used.
  select s.best_score, s.run_started_at, s.removed_at into v_best, v_started, v_removed
  from public.game_scores s
  where s.user_id = v_uid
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

  -- The real time, read after any wait for the lock. now() would be when this call began: had it
  -- queued behind a new start, that is earlier than the start it is measured from.
  v_now := clock_timestamp();
  if p_score > 250 + 250 * greatest(extract(epoch from v_now - v_started), 0) then
    v_status := 'refused';
  elsif p_score > v_best then
    v_status := 'best';
    v_best := p_score;
  else
    v_status := 'kept';
  end if;

  -- Whatever became of the score, the run is used up.
  update public.game_scores s
  set run_started_at = null,
      best_score = v_best,
      best_at = case when v_status = 'best' then v_now else s.best_at end
  where s.user_id = v_uid;

  return query select v_status, v_best;
end;
$$;

-- ---------------------------------------------------------------------------
-- The board
-- ---------------------------------------------------------------------------
-- The ten best members: place, username and score. Anyone can read it, signed in or not. `you` marks
-- the caller's own row, and a member whose best is not among the ten gets their own row added last,
-- with no place. Nothing else leaves the table: no ids, no times, and no sign of who was removed.
-- Carza's own accounts (the official account and admins) can play and see their own best that way,
-- but are never ranked: the board is for members.
-- The ten are the same for every caller. Blocks are deliberately not applied (see the top of the file).
create function public.game_leaderboard()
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

-- ---------------------------------------------------------------------------
-- Taking a member off the board
-- ---------------------------------------------------------------------------
-- Carza admins only. The member no longer appears, their best score is kept for the record, and
-- scores they hand in afterwards are not saved. Removing someone who is already off changes nothing.
-- There is no function to put someone back: clear removed_at and removed_by by hand.
create function public.remove_game_score(p_username text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid;
begin
  if not private.is_admin() then
    raise exception 'Only Carza admins can take a member off the board' using errcode = '42501';
  end if;

  select s.user_id into v_user_id
  from public.game_scores s
  join public.profiles p on p.id = s.user_id
  where p.username = p_username;
  if not found then
    raise exception 'No score for that username' using errcode = 'P0002';
  end if;

  update public.game_scores s
  set removed_at = now(), removed_by = auth.uid(), run_started_at = null
  where s.user_id = v_user_id and s.removed_at is null;
end;
$$;

revoke all on function public.start_game_run() from public, anon, authenticated;
revoke all on function public.submit_game_score(integer) from public, anon, authenticated;
revoke all on function public.game_leaderboard() from public, anon, authenticated;
revoke all on function public.remove_game_score(text) from public, anon, authenticated;
grant execute on function public.start_game_run() to authenticated;
grant execute on function public.submit_game_score(integer) to authenticated;
grant execute on function public.game_leaderboard() to anon, authenticated;
grant execute on function public.remove_game_score(text) to authenticated;
