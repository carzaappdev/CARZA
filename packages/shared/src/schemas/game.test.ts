import { describe, expect, it } from 'vitest';
import { GAME_SCORE_MAX, GAME_SCORE_STATUSES, gameActionSchema, gameScoreMessage } from './game';

describe('gameActionSchema', () => {
  it('accepts the three things the game can ask', () => {
    expect(gameActionSchema.parse({ do: 'start' })).toEqual({ do: 'start' });
    expect(gameActionSchema.parse({ do: 'score', score: 103 })).toEqual({
      do: 'score',
      score: 103,
    });
    expect(gameActionSchema.parse({ do: 'remove', username: 'night_driver' })).toEqual({
      do: 'remove',
      username: 'night_driver',
    });
  });

  it('takes whole speeds from zero to the ceiling', () => {
    const score = (value: unknown) =>
      gameActionSchema.safeParse({ do: 'score', score: value }).success;
    expect(score(0)).toBe(true);
    expect(score(GAME_SCORE_MAX)).toBe(true);
  });

  it.each([-1, GAME_SCORE_MAX + 1, 12.5, Number.NaN, Infinity, '1200', null, undefined])(
    'rejects the score %j',
    (value) => {
      expect(gameActionSchema.safeParse({ do: 'score', score: value }).success).toBe(false);
    },
  );

  it.each(['ab', 'Night_Driver', 'has space', 'x'.repeat(31), '', "a'; drop table", 42])(
    'rejects the username %j',
    (username) => {
      expect(gameActionSchema.safeParse({ do: 'remove', username }).success).toBe(false);
    },
  );

  it.each([{}, { do: 'reset' }, { score: 10 }, null, 'start'])(
    'rejects anything else: %j',
    (input) => {
      expect(gameActionSchema.safeParse(input).success).toBe(false);
    },
  );

  it('never lets the caller say whose score it is', () => {
    const parsed = gameActionSchema.parse({ do: 'score', score: 10, userId: 'someone-else' });
    expect(parsed).toEqual({ do: 'score', score: 10 });
  });
});

describe('gameScoreMessage', () => {
  it('has something to say for every outcome', () => {
    for (const status of GAME_SCORE_STATUSES) expect(gameScoreMessage(status, 0)).not.toBe('');
  });

  it('names the best that still stands, in MPH', () => {
    expect(gameScoreMessage('kept', 212)).toBe('Your best is still 212 MPH.');
  });

  it('has a ceiling no run reaches: 2,000 MPH', () => {
    expect(GAME_SCORE_MAX).toBe(2000);
  });
});
