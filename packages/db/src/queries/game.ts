import { GAME_SCORE_STATUSES, type GameBoardRow, type GameScoreStatus } from '@carza/shared';
import type { TypedClient } from '../index';

// Coastal Drive's board. The table is closed to the API: everything goes through these four database
// functions, each acting for whoever the client is signed in as, and the database decides what is
// allowed (and which scores are possible) whoever calls.

/** Notes the start of the signed-in member's run, by the database's clock. */
export async function startGameRun(client: TypedClient) {
  const { error } = await client.rpc('start_game_run');
  if (error) throw error;
}

/**
 * Hands in the score of the run in progress: what became of it, and the member's best as it now stands.
 * A run counts once, and a score the run was too short to earn is refused.
 */
export async function submitGameScore(
  client: TypedClient,
  score: number,
): Promise<{ status: GameScoreStatus; best: number }> {
  const { data, error } = await client.rpc('submit_game_score', { p_score: score }).single();
  if (error) throw error;
  const status = GAME_SCORE_STATUSES.find((s) => s === data.status);
  if (!status) throw new Error(`submit_game_score: unknown status ${data.status}`);
  return { status, best: data.best };
}

/** The ten best, in order, and the caller's own best when it is not among them. */
export async function getGameBoard(
  client: TypedClient,
): Promise<{ rows: GameBoardRow[]; yourBest: number | null }> {
  const { data, error } = await client.rpc('game_leaderboard');
  if (error) throw error;
  // The caller's own row comes last and without a place when they are outside the ten (the generated
  // type says `number`, but that row's place is null).
  const placed = (row: { place: number | null }) => row.place !== null;
  return {
    rows: data.filter(placed),
    yourBest: data.find((row) => !placed(row))?.score ?? null,
  };
}

/** Takes a member off the board. Carza admins only: the database refuses anyone else (42501). */
export async function removeGameScore(client: TypedClient, username: string) {
  const { error } = await client.rpc('remove_game_score', { p_username: username });
  if (error) throw error;
}
