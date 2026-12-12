import { describe, expect, it } from 'vitest';
import { vehicleSearchText } from './vehicle-query';

describe('vehicleSearchText', () => {
  it('keeps the words, in lower case, without the punctuation', () => {
    expect(vehicleSearchText('Range Rover')).toBe('range rover');
    expect(vehicleSearchText('  2019  F-150, Lariat! ')).toBe('2019 f 150 lariat');
  });

  it('turns a nickname into the name the catalog uses', () => {
    expect(vehicleSearchText('Chevy Silverado')).toBe('chevrolet silverado');
    expect(vehicleSearchText('vw')).toBe('volkswagen');
    // Only as a whole word, and only words that are nicknames.
    expect(vehicleSearchText('chevys')).toBe('chevys');
    expect(vehicleSearchText('constructor')).toBe('constructor');
  });

  it('leaves accented letters for the database to read', () => {
    expect(vehicleSearchText('Huracán')).toBe('huracán');
  });

  it('is nothing when no letter or digit was typed', () => {
    expect(vehicleSearchText(undefined)).toBeUndefined();
    expect(vehicleSearchText('  -- %_ ')).toBeUndefined();
  });
});
