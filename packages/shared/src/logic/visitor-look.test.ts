import { describe, expect, it } from 'vitest';
import { VISITOR_LOOK_MS, addLook, lookDay, lookIsOver, readLook } from './visitor-look';

const morning = new Date(2026, 11, 17, 9, 0, 0);
const nextDay = new Date(2026, 11, 18, 0, 0, 1);

describe('a visitor’s look around Community', () => {
  it('counts up to 5 minutes a day, then is over', () => {
    expect(lookDay(morning)).toBe('2026-12-17');
    let raw: string | null = null;
    for (let s = 0; s < 299; s++) raw = JSON.stringify(addLook(raw, 1000, morning));
    expect(lookIsOver(readLook(raw, morning))).toBe(false);
    raw = JSON.stringify(addLook(raw, 1000, morning));
    expect(readLook(raw, morning)).toEqual({ day: '2026-12-17', ms: VISITOR_LOOK_MS });
    expect(lookIsOver(readLook(raw, morning))).toBe(true);
  });

  it('starts over the next day, and when what the device kept is unreadable', () => {
    const over = JSON.stringify({ day: '2026-12-17', ms: VISITOR_LOOK_MS });
    expect(readLook(over, nextDay)).toEqual({ day: '2026-12-18', ms: 0 });
    for (const raw of [null, 'not json', '{"day":"2026-12-17","ms":-5}', '[]'])
      expect(readLook(raw, morning)).toEqual({ day: '2026-12-17', ms: 0 });
  });
});
