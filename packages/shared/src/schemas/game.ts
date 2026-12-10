import { z } from 'zod';

/**
 * On the Coastal Drive board a score is the top speed of a run, in whole MPH, as the game shows it when
 * the run ends. This is the highest the board accepts (28 minutes of unbroken driving); the database has
 * the same ceiling.
 *
 * One game, two boards, and everything here serves both: the app's (signed-in members, by @username) and
 * the waitlist's (people who joined the waitlist, under a name they choose once).
 */
export const GAME_SCORE_MAX = 2_000;

const NAME = /^[a-z0-9_]{3,20}$/;

/** A name on the waitlist's board: 3 to 20 letters, numbers or underscores. Capitals are taken as lowercase. */
export const gameNameSchema = z
  .string()
  .trim()
  .toLowerCase()
  .regex(NAME, 'Use 3 to 20 letters, numbers or underscores.');

// Names the board never shows, wherever they sit in a name: ones that read as Carza or its staff, and the
// crudest words. A short list for the obvious cases, not a filter to rely on: admins take the rest off.
const NOT_SHOWN = (
  'carza admin official moderator ' +
  'fuck fck cunt porn pussy slut whore penis vagina dildo blowjob jizz pedophil ' +
  'nigg fag retard chink gook nazi hitler kkk'
).split(' ');
const LOOKALIKES: Record<string, string> = { '0': 'o', '1': 'i', '3': 'e', '4': 'a', '5': 's' };

/**
 * Whether the board will show `name` (already a valid name). Underscores are ignored and the usual
 * digits read as the letters they stand in for, so `c4rza_team` is caught like `carzateam`.
 */
export function gameNameAllowed(name: string) {
  const plain = name.replace(/_/g, '').replace(/[01345]/g, (digit) => LOOKALIKES[digit] ?? digit);
  return !NOT_SHOWN.some((word) => plain.includes(word));
}

/**
 * What the game asks of its board: mark the start of a run, hand in its top speed when it ends, choose
 * the name the player goes by (the waitlist's board only), or (Carza admins) take a player off the board.
 * A run, its speed and the name always belong to whoever is asking, so nothing here says whose they are.
 */
export const gameActionSchema = z.discriminatedUnion('do', [
  z.object({ do: z.literal('start') }),
  z.object({ do: z.literal('score'), score: z.int().min(0).max(GAME_SCORE_MAX) }),
  z.object({ do: z.literal('name'), name: gameNameSchema }),
  // Whoever an admin takes off: a member's @username runs longer than a waitlist name.
  z.object({ do: z.literal('remove'), username: z.string().regex(/^[a-z0-9_]{3,30}$/) }),
]);
export type GameAction = z.infer<typeof gameActionSchema>;

/** One line of the board: `place` runs from 1 to 10, and `score` is the player's top speed in MPH. */
export type GameBoardRow = { place: number; username: string; score: number; you: boolean };

export type GameBoard = {
  rows: GameBoardRow[];
  /** The viewer's own best top speed (MPH) when it is not among the ten; null otherwise. */
  yourBest: number | null;
  /** The viewer's runs are saved: a signed-in member in the app, a browser that joined the waitlist there. */
  player: boolean;
  /** The waitlist's board: the viewer has a speed saved and still has to choose a name before it shows. */
  needsName: boolean;
  /** For a viewer who is not a player yet: where to go, and the words on the link. */
  join: { label: string; href: string };
  /** Carza admins can take a player off the board. */
  canRemove: boolean;
  /** Said at the end of the viewer's line. Carza's own accounts get one: they play, but are never ranked. */
  notice?: string;
};

/**
 * What became of a run's speed: a new personal `best`; `kept` (the old best stands); `no_run` (no started
 * run to count it for); `refused` (faster than the run was long enough to reach); `removed` (an admin
 * took this player off the board).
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

/**
 * What became of a chosen name: `saved`; `invalid` (not 3 to 20 letters, numbers or underscores); `taken`
 * (someone has it, it is one of Carza's own, or the board won't show it); `named` (this player already
 * has one, and it can't be changed); `no_run` (no run yet); `removed` (an admin took this player off the
 * board).
 */
export const GAME_NAME_STATUSES = [
  'saved',
  'invalid',
  'taken',
  'named',
  'no_run',
  'removed',
] as const;
export type GameNameStatus = (typeof GAME_NAME_STATUSES)[number];

/** What the player is told after choosing a name. */
export function gameNameMessage(status: GameNameStatus) {
  switch (status) {
    case 'saved':
      return 'Name saved.';
    case 'invalid':
      return 'Use 3 to 20 letters, numbers or underscores.';
    case 'taken':
      return 'That name is taken. Try another.';
    case 'named':
      return 'You already have a name, and it can’t be changed.';
    case 'no_run':
      return 'Finish a run first.';
    case 'removed':
      return 'Your runs are no longer shown on the board.';
  }
}
