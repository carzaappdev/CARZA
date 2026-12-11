import { describe, expect, it } from 'vitest';
import {
  GAME_NAME_STATUSES,
  GAME_SCORE_MAX,
  GAME_SCORE_STATUSES,
  gameActionSchema,
  gameNameAllowed,
  gameNameMessage,
  gameNameSchema,
  gameScoreMessage,
} from './game';

describe('gameActionSchema', () => {
  it('accepts the four things the game can ask', () => {
    expect(gameActionSchema.parse({ do: 'start' })).toEqual({ do: 'start' });
    expect(gameActionSchema.parse({ do: 'score', score: 103 })).toEqual({
      do: 'score',
      score: 103,
    });
    expect(gameActionSchema.parse({ do: 'name', name: 'night_driver' })).toEqual({
      do: 'name',
      name: 'night_driver',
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

  it.each(['ab', 'has space', '', "a'; drop table", 'é_name', 42])(
    'rejects the name %j, to choose or to remove',
    (name) => {
      expect(gameActionSchema.safeParse({ do: 'name', name }).success).toBe(false);
      expect(gameActionSchema.safeParse({ do: 'remove', username: name }).success).toBe(false);
    },
  );

  it('takes up to 20 characters for a name to choose, and up to 30 for a member’s @username to remove', () => {
    const name = (length: number) => ({ do: 'name', name: 'x'.repeat(length) });
    const remove = (length: number) => ({ do: 'remove', username: 'x'.repeat(length) });
    expect(gameActionSchema.safeParse(name(20)).success).toBe(true);
    expect(gameActionSchema.safeParse(name(21)).success).toBe(false);
    expect(gameActionSchema.safeParse(remove(30)).success).toBe(true);
    expect(gameActionSchema.safeParse(remove(31)).success).toBe(false);
  });

  it.each([{}, { do: 'reset' }, { score: 10 }, null, 'start'])(
    'rejects anything else: %j',
    (input) => {
      expect(gameActionSchema.safeParse(input).success).toBe(false);
    },
  );

  it('never lets the caller say whose run or name it is', () => {
    expect(gameActionSchema.parse({ do: 'score', score: 10, pass: 'someone-else' })).toEqual({
      do: 'score',
      score: 10,
    });
    expect(gameActionSchema.parse({ do: 'name', name: 'me_1', pass: 'x' })).toEqual({
      do: 'name',
      name: 'me_1',
    });
  });
});

describe('gameNameSchema', () => {
  it('trims a name and takes capitals as lowercase', () => {
    expect(gameNameSchema.parse('  Night_Driver7 ')).toBe('night_driver7');
  });

  it('says what a name must be', () => {
    const r = gameNameSchema.safeParse('no');
    expect(r.success ? '' : r.error.issues[0]?.message).toBe(
      'Use 3 to 20 letters, numbers or underscores.',
    );
  });
});

describe('gameNameAllowed', () => {
  it('lets ordinary names through, car talk included', () => {
    for (const name of [
      'night_driver',
      'josh17',
      'gt3_rs',
      'r34_skyline',
      'crash_test_55',
      'cockpit_view',
      'shitbox_racer',
      'suicide_doors',
      'essex_v6',
    ]) {
      expect(gameNameAllowed(name), name).toBe(true);
    }
  });

  it('refuses a name that reads as Carza or its staff, however it is dressed up', () => {
    for (const name of [
      'carza_admin',
      'the_real_carza',
      'c4rza',
      'car_za_team',
      'c_a_r_z_a',
      'adm1n_team',
      '0fficial_scores',
      'moderator_01',
    ]) {
      expect(gameNameAllowed(name), name).toBe(false);
    }
  });

  it('refuses the crudest words, with digits or underscores in them too', () => {
    for (const name of ['fuck_this', 'f_u_c_k', 'p0rn_star', 'h1tler', 'kkk_rider', 'n4zi_88']) {
      expect(gameNameAllowed(name), name).toBe(false);
    }
  });
});

describe('what the player is told', () => {
  it('has something to say for every outcome of a run and of a name', () => {
    for (const status of GAME_SCORE_STATUSES) expect(gameScoreMessage(status, 0)).not.toBe('');
    for (const status of GAME_NAME_STATUSES) expect(gameNameMessage(status)).not.toBe('');
  });

  it('names the best that still stands, in MPH', () => {
    expect(gameScoreMessage('kept', 212)).toBe('Your best is still 212 MPH.');
  });

  it('has a ceiling no run reaches: 2,000 MPH', () => {
    expect(GAME_SCORE_MAX).toBe(2000);
  });
});
