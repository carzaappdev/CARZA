import { describe, expect, it } from 'vitest';
import {
  countLabel,
  formatCollectionValue,
  GLB_JSON_FROM,
  glbJsonLength,
  glbProblem,
  photoAngles,
  SPARE_MODEL_AFTER_MS,
  spareModelFiles,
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

  /** The first 20 bytes of a .glb: "glTF", a version, the file's length, then the first chunk's length and kind. */
  const head = (version = 2, jsonLength = 28, kind = 0x4e4f534a) => {
    const bytes = new Uint8Array(GLB_JSON_FROM);
    const view = new DataView(bytes.buffer);
    view.setUint32(0, 0x46546c67, true);
    view.setUint32(4, version, true);
    view.setUint32(8, GLB_JSON_FROM + jsonLength, true);
    view.setUint32(12, jsonLength, true);
    view.setUint32(16, kind, true);
    return bytes;
  };

  it('is told from other files by how it starts, which also says where its description ends', () => {
    expect(glbJsonLength(head())).toBe(28);
    // Read from the middle of a larger buffer, as a slice of a file is.
    const inside = new Uint8Array(64);
    inside.set(head(2, 1200), 8);
    expect(glbJsonLength(inside.subarray(8, 8 + GLB_JSON_FROM))).toBe(1200);
    // glTF version 1; a first chunk that isn't JSON; an empty one; too short; a page; a picture.
    expect(glbJsonLength(head(1))).toBeNull();
    expect(glbJsonLength(head(2, 28, 0x004e4942))).toBeNull();
    expect(glbJsonLength(head(2, 0))).toBeNull();
    expect(glbJsonLength(head().subarray(0, 12))).toBeNull();
    expect(glbJsonLength(new TextEncoder().encode('<!doctype html><html><body>'))).toBeNull();
    expect(glbJsonLength(new Uint8Array(GLB_JSON_FROM).fill(0xff))).toBeNull();
    expect(glbJsonLength(new Uint8Array())).toBeNull();
  });

  it('is taken when it is whole and plain', () => {
    expect(glbProblem({ asset: { version: '2.0' } })).toBeNull();
    expect(
      glbProblem({
        asset: { version: '2.0' },
        extensionsUsed: ['KHR_materials_clearcoat', 'KHR_materials_transmission'],
        // The file's own binary chunk has no address; a picture can sit inside as a data: address.
        buffers: [{ byteLength: 1024 }],
        images: [{ bufferView: 3, mimeType: 'image/png' }, { uri: 'data:image/png;base64,AAAA' }],
      }),
    ).toBeNull();
  });

  it('is refused when the viewer would need a decoder from another site', () => {
    for (const name of [
      'KHR_draco_mesh_compression',
      'KHR_texture_basisu',
      'EXT_meshopt_compression',
    ]) {
      expect(glbProblem({ extensionsUsed: [name] }), name).toContain('compressed');
      expect(glbProblem({ extensionsRequired: [name] }), name).toContain('compressed');
    }
  });

  it('is refused when it points to files outside itself', () => {
    for (const json of [
      { buffers: [{ uri: 'body.bin', byteLength: 8 }] },
      { images: [{ uri: 'https://elsewhere.example/paint.png' }] },
      {
        buffers: [{ byteLength: 8 }],
        images: [{ bufferView: 0 }, { uri: '//elsewhere.example/x' }],
      },
    ]) {
      expect(glbProblem(json)).toContain('outside itself');
    }
  });

  it('is refused when its description isn’t one', () => {
    for (const json of [null, undefined, 'glTF', 7]) {
      expect(glbProblem(json)).toBe('That isn’t a .glb model file.');
    }
    // Oddly shaped parts are not a reason on their own.
    expect(glbProblem({ extensionsUsed: 'none', buffers: [null, 3], images: {} })).toBeNull();
  });

  it('leaves behind only files nobody uses that have been there a while', () => {
    const now = Date.parse('2026-12-15T12:00:00Z');
    const ago = (ms: number) => new Date(now - ms).toISOString();
    const files = [
      { name: 'in-use.glb', created_at: ago(SPARE_MODEL_AFTER_MS * 10) },
      { name: 'left-behind.glb', created_at: ago(SPARE_MODEL_AFTER_MS + 1000) },
      // Just uploaded: an admin may be about to attach it.
      { name: 'just-uploaded.glb', created_at: ago(SPARE_MODEL_AFTER_MS - 1000) },
      { name: 'no-date.glb', created_at: null },
      { name: 'odd-date.glb', created_at: 'yesterday' },
    ];
    expect(spareModelFiles(owner, files, [`${owner}/in-use.glb`], now)).toEqual([
      `${owner}/left-behind.glb`,
    ]);
    // Someone else's model with the same file name doesn't keep this one.
    expect(spareModelFiles(owner, files.slice(0, 1), [`${model}/in-use.glb`], now)).toEqual([
      `${owner}/in-use.glb`,
    ]);
    expect(spareModelFiles(owner, [], [], now)).toEqual([]);
  });
});
