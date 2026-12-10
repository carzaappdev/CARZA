-- The Coastal Drive board ranks by top speed, not points (the owner's change, 2026-12-10).
--
-- A member's score is now the top speed of their best run, in whole MPH, as the game shows it when a run
-- ends. Nothing else about the board changes: the same table, the same four functions, the same rules
-- about who is ranked and who can take a member off.
--
-- Top speed also makes the honesty check far tighter than it was for points. The car speeds up on its
-- own, by a fixed rule, so the speed a run can have reached depends only on how long it has lasted:
--   metres a second after t seconds = -45 + sqrt(4900 + 522 t)   (game.js: starts at 25, gains 5.8/(1 + v/45))
-- which the game shows as MPH (times 2.237, rounded). The database knows when the run started, so it
-- knows the highest speed that run can have reached. A made-up speed is accepted only from someone who
-- waited as long as driving there would have taken. Removal by a Carza admin is still there for those.
--
-- Scores handed in as points mean nothing as speeds, so every score goes back to none; removals stay.
-- The table comes from the previous migration and is in no released build: on production it is empty
-- when this runs.

update public.game_scores set best_score = 0, best_at = null, run_started_at = null;

-- The ceiling follows the unit: 2,000 MPH is 28 minutes of unbroken driving. The same number as
-- GAME_SCORE_MAX in @carza/shared.
alter table public.game_scores drop constraint game_scores_best_score_check;
alter table public.game_scores
  add constraint game_scores_best_score_check check (best_score between 0 and 2000);

comment on column public.game_scores.best_score is
  'The top speed of the member''s best run, in whole MPH. 0 until a run has counted. The board ranks by it.';

-- ---------------------------------------------------------------------------
-- A run ends
-- ---------------------------------------------------------------------------
-- Hands in the top speed of the run in progress, in whole MPH. The answers are the same as before, with
-- the member's best speed as it now stands:
--   'best'     a new personal best, saved
--   'kept'     not higher than their best, which stands
--   'refused'  faster than the time since the start allows; not saved
--   'no_run'   no started run to count it for (none was started, or its speed is already in)
--   'removed'  a Carza admin took this member off the board; nothing is saved, and best is 0
-- A run counts once: 'best', 'kept' and 'refused' all use it up.
--
-- The speed allowed is the one the game's own rule gives for the time since the start, plus ten seconds
-- for a start request that was slow to arrive and 2 MPH for rounding. The game's clock never runs faster
-- than the real one (pausing only makes a run longer), and its small steps overshoot the rule by less
-- than a tenth of a mile an hour, so an honest speed always fits.
create or replace function public.submit_game_score(p_score integer)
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
  v_seconds numeric;
  v_status text;
begin
  if v_uid is null then
    raise exception 'Not signed in' using errcode = '42501';
  end if;
  if p_score is null or p_score < 0 or p_score > 2000 then
    raise exception 'Speed out of range' using errcode = '22023';
  end if;

  -- Lock the member's row: of two speeds sent at the same moment, the second waits here and then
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
  update public.game_scores s
  set run_started_at = null,
      best_score = v_best,
      best_at = case when v_status = 'best' then v_now else s.best_at end
  where s.user_id = v_uid;

  return query select v_status, v_best;
end;
$$;
