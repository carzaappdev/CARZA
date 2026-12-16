import { describe, expect, it } from 'vitest';
import {
  countLabel,
  formatCollectionValue,
  GLB_JSON_FROM,
  glbIsWhole,
  glbJsonLength,
  glbProblem,
  photoAngles,
  SPARE_MODEL_AFTER_MS,
  spareModelFiles,
  twoDigits,
  vehicleModelPath,
  vehicleModelUrl,
  vehicleNameParts,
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

  it('has to be one whole file: its description, then at most one binary chunk to the very end', () => {
    /** The 8 bytes that start a chunk: its length and kind. */
    const chunk = (length: number, kind = 0x004e4942) => {
      const bytes = new Uint8Array(8);
      const view = new DataView(bytes.buffer);
      view.setUint32(0, length, true);
      view.setUint32(4, kind, true);
      return bytes;
    };
    // (head() says the file is 20 + 28 bytes long.)
    const whole = (size: number) => {
      const bytes = head();
      new DataView(bytes.buffer).setUint32(8, size, true);
      return bytes;
    };
    const none = new Uint8Array();
    // A description and nothing else; a description and its binary chunk.
    expect(glbIsWhole(head(), none, 48)).toBe(true);
    expect(glbIsWhole(whole(48 + 8 + 1000), chunk(1000), 48 + 8 + 1000)).toBe(true);
    // Cut short (the file is smaller than it says, or than its binary chunk says).
    expect(glbIsWhole(whole(48 + 8 + 1000), chunk(1000), 48 + 8 + 400)).toBe(false);
    expect(glbIsWhole(whole(48 + 8 + 400), chunk(1000), 48 + 8 + 400)).toBe(false);
    expect(glbIsWhole(head(), none, 40)).toBe(false);
    // Something after the binary chunk, or after a description that should have been the end.
    expect(glbIsWhole(whole(48 + 8 + 1000 + 64), chunk(1000), 48 + 8 + 1000 + 64)).toBe(false);
    expect(glbIsWhole(head(), none, 48 + 3)).toBe(false);
    expect(glbIsWhole(whole(48 + 3), chunk(3).subarray(0, 3), 48 + 3)).toBe(false);
    // A second description where the binary chunk should be: the viewer would use that one.
    expect(glbIsWhole(whole(48 + 8 + 1000), chunk(1000, 0x4e4f534a), 48 + 8 + 1000)).toBe(false);
    // Not a .glb at all.
    expect(glbIsWhole(new Uint8Array(GLB_JSON_FROM), none, 20)).toBe(false);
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
      'KHR_meshopt_compression',
    ]) {
      expect(glbProblem({ extensionsUsed: [name] }), name).toContain('compressed');
      expect(glbProblem({ extensionsRequired: [name] }), name).toContain('compressed');
    }
    // A packed picture is unpacked whether or not the file says at the top that it has any.
    expect(
      glbProblem({
        textures: [{ source: 0 }, { extensions: { KHR_texture_basisu: { source: 1 } } }],
      }),
    ).toContain('compressed');
    expect(
      glbProblem({ textures: [{ source: 0, extensions: { EXT_texture_webp: {} } }] }),
    ).toBeNull();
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

describe('vehicleNameParts', () => {
  it('sets the make apart from the model, and the model’s first word from what follows', () => {
    expect(vehicleNameParts('Lamborghini Huracán EVO')).toEqual({
      make: 'Lamborghini',
      model: 'Huracán',
      rest: 'EVO',
    });
    expect(vehicleNameParts('Porsche 911 GT3 RS')).toEqual({
      make: 'Porsche',
      model: '911',
      rest: 'GT3 RS',
    });
    expect(vehicleNameParts('  McLaren   P1 ')).toEqual({ make: 'McLaren', model: 'P1', rest: '' });
  });

  it('knows the makes that are written as two words, however they are typed', () => {
    expect(vehicleNameParts('Aston Martin DBS Superleggera')).toEqual({
      make: 'Aston Martin',
      model: 'DBS',
      rest: 'Superleggera',
    });
    expect(vehicleNameParts('LAND ROVER Defender 110')).toEqual({
      make: 'LAND ROVER',
      model: 'Defender',
      rest: '110',
    });
    // One word already, with its hyphen.
    expect(vehicleNameParts('Rolls-Royce Phantom')).toEqual({
      make: 'Rolls-Royce',
      model: 'Phantom',
      rest: '',
    });
  });

  it('finds no make in a name that is one word, or nothing but a make', () => {
    expect(vehicleNameParts('Batmobile')).toEqual({ make: '', model: 'Batmobile', rest: '' });
    expect(vehicleNameParts('Aston Martin')).toEqual({ make: '', model: 'Aston', rest: 'Martin' });
  });

  it('takes a name that starts with a number to start with a model or a year, not a make', () => {
    expect(vehicleNameParts('911 GT3 RS')).toEqual({ make: '', model: '911', rest: 'GT3 RS' });
    expect(vehicleNameParts('2021 Porsche 911')).toEqual({
      make: '',
      model: '2021',
      rest: 'Porsche 911',
    });
  });

  it('never changes a letter of the name', () => {
    const name = 'Mercedes-Benz SLR McLaren 722 Édition';
    const { make, model, rest } = vehicleNameParts(name);
    expect([make, model, rest].join(' ')).toBe(name);
  });
});
