import { z } from 'zod';

/** The highest score the Coastal Drive board accepts. The database has the same ceiling. */
export const GAME_SCORE_MAX = 1_000_000;

/**
 * What the game asks of its board: mark the start of a run, hand in the score when it ends, or (Carza
 * admins) take a member off the board. A run and its score always belong to whoever is signed in, so
 * nothing here says whose they are.
 */
export const gameActionSchema = z.discriminatedUnion('do', [
  z.object({ do: z.literal('start') }),
  z.object({ do: z.literal('score'), score: z.int().min(0).max(GAME_SCORE_MAX) }),
  z.object({ do: z.literal('remove'), username: z.string().regex(/^[a-z0-9_]{3,30}$/) }),
]);
export type GameAction = z.infer<typeof gameActionSchema>;

/** One line of the board: `place` runs from 1 to 10. */
export type GameBoardRow = { place: number; username: string; score: number; you: boolean };

export type GameBoard = {
  rows: GameBoardRow[];
  /** The signed-in member's best score when it is not among the ten; null otherwise. */
  yourBest: number | null;
  signedIn: boolean;
  /** Carza admins can take a member off the board. */
  canRemove: boolean;
  /** False for Carza's own accounts (the official account and admins): they play, but are never ranked. */
  ranked: boolean;
};

/**
 * What became of a score: a new personal `best`; `kept` (the old best stands); `no_run` (no started run
 * to count it for); `refused` (more points than the run was long enough to earn); `removed` (an admin
 * took this member off the board).
 */
export const GAME_SCORE_STATUSES = ['best', 'kept', 'no_run', 'refused', 'removed'] as const;
export type GameScoreStatus = (typeof GAME_SCORE_STATUSES)[number];

/** What the player is told after a run. `best` is their best score as it now stands. */
export function gameScoreMessage(status: GameScoreStatus, best: number) {
  switch (status) {
    case 'best':
      return 'New personal best saved.';
    case 'kept':
      return `Your best is still ${best.toLocaleString('en-US')}.`;
    case 'no_run':
      return 'That run wasn’t counted. Your next one will be.';
    case 'refused':
      return 'That score couldn’t be confirmed, so it wasn’t saved.';
    case 'removed':
      return 'Your scores are no longer shown on the board.';
  }
}
