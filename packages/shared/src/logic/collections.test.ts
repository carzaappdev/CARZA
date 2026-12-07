import { describe, expect, it } from 'vitest';
import { countLabel, formatCollectionValue, photoAngles, twoDigits } from './collections';

describe('photoAngles', () => {
  it('lists only the angles that have a photo, in viewing order', () => {
    expect(photoAngles({ front: 'f', side: null, rear: 'r', top: null })).toEqual([
      'front',
      'rear',
    ]);
    expect(photoAngles({ front: 'f', side: 's', rear: 'r', top: 't' })).toEqual([
      'front',
      'side',
      'rear',
      'top',
    ]);
  });
});

describe('formatCollectionValue', () => {
  it('shows whole US dollars', () => {
    expect(formatCollectionValue(4_500_000)).toBe('$4,500,000');
    expect(formatCollectionValue(999_999_999_999)).toBe('$999,999,999,999');
  });
});

describe('twoDigits', () => {
  it('pads single digits only', () => {
    expect(twoDigits(1)).toBe('01');
    expect(twoDigits(12)).toBe('12');
    expect(twoDigits(0)).toBe('00');
    expect(twoDigits(120)).toBe('120');
  });
});

describe('countLabel', () => {
  it('uses the singular for exactly one', () => {
    expect(countLabel(1, 'vehicle')).toBe('1 vehicle');
    expect(countLabel(0, 'vehicle')).toBe('0 vehicles');
    expect(countLabel(3, 'curated collection')).toBe('3 curated collections');
  });
});
