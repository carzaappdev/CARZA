import {
  GAME_NAME_STATUSES,
  GAME_SCORE_STATUSES,
  type GameBoardRow,
  type GameNameStatus,
  type GameScoreStatus,
} from '@carza/shared';
import type { TypedClient } from '../index';

// The waitlist's Coastal Drive board. Its players have no account: each is a play pass, whose id the
// server has checked. Nothing but the server can vouch for a pass, so the first four functions are
// callable with the secret-key client only, and the database decides what is allowed whoever calls.

/**
 * Notes the start of this play pass's run, by the database's clock. `senderHash` is only for the limit
 * on how many new players one sender can add (CZ429 beyond it).
 */
export async function startWaitlistRun(secret: TypedClient, pass: string, senderHash: string) {
  const { error } = await secret.rpc('waitlist_game_start', {
    p_pass: pass,
    p_sender_hash: senderHash,
  });
  if (error) throw error;
}

/**
 * Hands in the top speed of the run in progress: what became of it, and the player's best as it now
 * stands. A run counts once, and a speed the run was too short to reach is refused.
 */
export async function submitWaitlistSpeed(
  secret: TypedClient,
  pass: string,
  speed: number,
): Promise<{ status: GameScoreStatus; best: number }> {
  const { data, error } = await secret
    .rpc('waitlist_game_submit', { p_pass: pass, p_score: speed })
    .single();
  if (error) throw error;
  const status = GAME_SCORE_STATUSES.find((s) => s === data.status);
  if (!status) throw new Error(`waitlist_game_submit: unknown status ${data.status}`);
  return { status, best: data.best };
}

/** The player's chosen name, once. The database says whether it is theirs now, and why not otherwise. */
export async function nameWaitlistPlayer(
  secret: TypedClient,
  pass: string,
  name: string,
): Promise<GameNameStatus> {
  const { data, error } = await secret.rpc('waitlist_game_name', { p_pass: pass, p_name: name });
  if (error) throw error;
  const status = GAME_NAME_STATUSES.find((s) => s === data);
  if (!status) throw new Error(`waitlist_game_name: unknown status ${data}`);
  return status;
}

/**
 * The ten fastest named players, in order. For the play pass given: their own best when it is not among
 * the ten, and whether they still have to choose a name before it shows.
 */
export async function getWaitlistBoard(
  secret: TypedClient,
  pass: string | null,
): Promise<{ rows: GameBoardRow[]; yourBest: number | null; needsName: boolean }> {
  const { data, error } = await secret.rpc('waitlist_game_board', pass ? { p_pass: pass } : {});
  if (error) throw error;
  // The caller's own row comes last, without a place, when they are outside the ten, and without a name
  // until they choose one (the generated types say neither can be null).
  type Loose = { place: number | null; username: string | null; score: number };
  const own = (data as Loose[]).find((row) => row.place === null);
  return {
    rows: data.filter((row: Loose) => row.place !== null),
    yourBest: own?.score ?? null,
    needsName: own?.username === null,
  };
}

/**
 * Takes a player off the board. Called as the signed-in admin themselves, not with the secret key: the
 * database refuses anyone else (42501).
 */
export async function removeWaitlistPlayer(client: TypedClient, name: string) {
  const { error } = await client.rpc('waitlist_game_remove', { p_name: name });
  if (error) throw error;
}
