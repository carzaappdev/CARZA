import { describe, expect, it } from 'vitest';
import {
  countLabel,
  formatCollectionValue,
  isGlb,
  photoAngles,
  twoDigits,
  vehicleModelPath,
  vehicleModelUrl,
} from './collections';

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

describe('a vehicle’s 3D model', () => {
  const owner = '3c749d00-4fe8-44b4-aef1-5d48ed2a2075';
  const model = '6f1c0b1e-8a6f-4f7a-9a51-1d6c0f2a7b10';

  it('is kept in the vehicle owner’s folder under its own id, and handed out by the app', () => {
    expect(vehicleModelPath(owner, model)).toBe(`${owner}/${model}.glb`);
    expect(vehicleModelUrl(model)).toBe(`/api/vehicle-models/${model}`);
  });

  it('is told from other files by how it starts', () => {
    const glb = new Uint8Array([0x67, 0x6c, 0x54, 0x46, 2, 0, 0, 0]);
    expect(isGlb(glb)).toBe(true);
    // glTF version 1, a page, a picture, nothing at all.
    expect(isGlb(new Uint8Array([0x67, 0x6c, 0x54, 0x46, 1, 0, 0, 0]))).toBe(false);
    expect(isGlb(new TextEncoder().encode('<!doctype html>'))).toBe(false);
    expect(isGlb(new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0]))).toBe(false);
    expect(isGlb(new Uint8Array())).toBe(false);
  });
});
