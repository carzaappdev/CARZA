import { z } from 'zod';

/**
 * On the Coastal Drive board a score is the top speed of a run, in whole MPH, as the game shows it when
 * the run ends. This is the highest the board accepts (28 minutes of unbroken driving); the database has
 * the same ceiling.
 */
export const GAME_SCORE_MAX = 2_000;

/**
 * What the game asks of its board: mark the start of a run, hand in its top speed when it ends, or (Carza
 * admins) take a member off the board. A run and its score always belong to whoever is signed in, so
 * nothing here says whose they are.
 */
export const gameActionSchema = z.discriminatedUnion('do', [
  z.object({ do: z.literal('start') }),
  z.object({ do: z.literal('score'), score: z.int().min(0).max(GAME_SCORE_MAX) }),
  z.object({ do: z.literal('remove'), username: z.string().regex(/^[a-z0-9_]{3,30}$/) }),
]);
export type GameAction = z.infer<typeof gameActionSchema>;

/** One line of the board: `place` runs from 1 to 10, and `score` is the member's top speed in MPH. */
export type GameBoardRow = { place: number; username: string; score: number; you: boolean };

export type GameBoard = {
  rows: GameBoardRow[];
  /** The signed-in member's best top speed (MPH) when it is not among the ten; null otherwise. */
  yourBest: number | null;
  signedIn: boolean;
  /** Carza admins can take a member off the board. */
  canRemove: boolean;
  /** False for Carza's own accounts (the official account and admins): they play, but are never ranked. */
  ranked: boolean;
};

/**
 * What became of a run's speed: a new personal `best`; `kept` (the old best stands); `no_run` (no started
 * run to count it for); `refused` (faster than the run was long enough to reach); `removed` (an admin
 * took this member off the board).
 */
export const GAME_SCORE_STATUSES = ['best', 'kept', 'no_run', 'refused', 'removed'] as const;
export type GameScoreStatus = (typeof GAME_SCORE_STATUSES)[number];

/** What the player is told after a run. `best` is their best top speed, in MPH, as it now stands. */
export function gameScoreMessage(status: GameScoreStatus, best: number) {
  switch (status) {
    case 'best':
      return 'New personal best saved.';
    case 'kept':
      return `Your best is still ${best} MPH.`;
    case 'no_run':
      return 'That run wasn’t counted. Your next one will be.';
    case 'refused':
      return 'That speed couldn’t be confirmed, so it wasn’t saved.';
    case 'removed':
      return 'Your runs are no longer shown on the board.';
  }
}
