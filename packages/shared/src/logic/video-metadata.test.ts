import { describe, expect, it } from 'vitest';
import { stripVideoLocation } from './video-metadata';

const text = (s: string) => new Uint8Array([...s].map((c) => c.charCodeAt(0)));

function concat(...parts: Uint8Array[]) {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  parts.reduce((at, p) => (out.set(p, at), at + p.length), 0);
  return out;
}

function u32(n: number) {
  const out = new Uint8Array(4);
  new DataView(out.buffer).setUint32(0, n);
  return out;
}

/** size + type + payload. */
const box = (type: string, ...payload: Uint8Array[]) => {
  const body = concat(...payload);
  return concat(u32(8 + body.length), text(type), body);
};

/** size 1 + type + 64-bit largesize + payload. */
const box64 = (type: string, ...payload: Uint8Array[]) => {
  const body = concat(...payload);
  const large = new Uint8Array(8);
  new DataView(large.buffer).setBigUint64(0, BigInt(16 + body.length));
  return concat(u32(1), text(type), large, body);
};

const ftyp = box('ftyp', text('isom'), u32(0), text('isommp41'));
const mdat = (fill: number) => box('mdat', new Uint8Array(32).fill(fill));
const location = box('udta', box('©xyz', u32(0), text('+40.7128-074.0060/')));
const keys = box('meta', box('keys', text('com.apple.quicktime.location.ISO6709')));
const hdlr = (handler: string) => box('hdlr', u32(0), u32(0), text(handler), new Uint8Array(12));
const trak = (handler: string, ...extra: Uint8Array[]) =>
  box('trak', box('tkhd', new Uint8Array(8)), box('mdia', hdlr(handler)), ...extra);

async function strip(bytes: Uint8Array) {
  const out = await stripVideoLocation(new Blob([bytes], { type: 'video/mp4' }));
  return new Uint8Array(await out.arrayBuffer());
}

/** The types reachable by walking the containers that can hold location data. */
function reachable(bytes: Uint8Array, at = 0, end = bytes.length): string[] {
  const view = new DataView(bytes.buffer, bytes.byteOffset);
  const types: string[] = [];
  while (at < end) {
    const short = view.getUint32(at);
    const header = short === 1 ? 16 : 8;
    const size = short === 1 ? Number(view.getBigUint64(at + 8)) : short || end - at;
    const type = String.fromCharCode(...bytes.subarray(at + 4, at + 8));
    types.push(type);
    if (['moov', 'trak', 'mdia', 'udta', 'meta'].includes(type)) {
      types.push(...reachable(bytes, at + header, at + size));
    }
    at += size;
  }
  return types;
}

describe('stripVideoLocation', () => {
  it('renames location boxes under moov and under a trak, keeping the length', async () => {
    const file = concat(ftyp, box('moov', box('mvhd'), location, keys, trak('vide', location)));
    const out = await strip(file);
    expect(out.length).toBe(file.length);
    expect(reachable(out)).toEqual([
      ...['ftyp', 'moov', 'mvhd', 'free', 'free'],
      ...['trak', 'tkhd', 'mdia', 'hdlr', 'free'],
    ]);
  });

  it('leaves no ISO6709 string reachable', async () => {
    const out = await strip(concat(ftyp, box('moov', location)));
    expect(reachable(out)).not.toContain('©xyz');
    expect(reachable(out)).not.toContain('udta');
  });

  it('blanks what the renamed boxes held: the coordinates are not left in the bytes', async () => {
    const gps = trak('meta', box('udta', text('+40.7128-074.0060/')));
    const file = concat(ftyp, box('moov', location, keys, trak('vide', location), gps), mdat(7));
    const bytes = (b: Uint8Array) => String.fromCharCode(...b);
    expect(bytes(file)).toContain('+40.7128-074.0060/');
    const out = await strip(file);
    expect(out.length).toBe(file.length);
    expect(bytes(out)).not.toContain('40.7128');
    expect(bytes(out)).not.toContain('location.ISO6709');
    // The picture and sound are not in moov: untouched.
    expect(out.subarray(out.length - mdat(7).length)).toEqual(mdat(7));
  });

  it('keeps every track of a fragmented file, whose fragments name them, and still blanks the tags', async () => {
    const tracks = concat(trak('vide'), trak('meta'), trak('text'));
    const out = await strip(concat(ftyp, box('moov', box('mvex'), location, tracks)));
    const top = reachable(out).filter((t) => t === 'trak' || t === 'free');
    expect(top).toEqual(['free', 'trak', 'trak', 'trak']);
    expect(String.fromCharCode(...out)).not.toContain('40.7128');
  });

  it('drops a GPS metadata track but keeps video, audio and timecode tracks', async () => {
    const kept = concat(trak('vide'), trak('soun'), trak('tmcd'));
    const out = await strip(concat(ftyp, box('moov', kept, trak('meta'), trak('text'))));
    const top = reachable(out).filter((t) => t === 'trak' || t === 'free');
    expect(top).toEqual(['trak', 'trak', 'trak', 'free', 'free']);
    expect(out.subarray(ftyp.length + 8, ftyp.length + 8 + kept.length)).toEqual(kept);
  });

  it('keeps every byte outside moov, with moov in the middle, at the end or at the start', async () => {
    const moov = box('moov', location);
    for (const [before, after] of [
      [concat(ftyp, mdat(1)), mdat(2)],
      [concat(ftyp, mdat(1)), new Uint8Array()],
      [ftyp, mdat(2)],
    ] as const) {
      const out = await strip(concat(before, moov, after));
      expect(out.length).toBe(before.length + moov.length + after.length);
      expect(out.subarray(0, before.length)).toEqual(before);
      expect(out.subarray(before.length + moov.length)).toEqual(after);
      expect(reachable(out)).not.toContain('udta');
    }
  });

  it('reads 64-bit sizes and a last box of size 0', async () => {
    const open = concat(u32(0), text('mdat'), new Uint8Array(16));
    const out = await strip(
      concat(ftyp, box64('mdat', new Uint8Array(8)), box64('moov', location), open),
    );
    expect(reachable(out)).toEqual(['ftyp', 'mdat', 'moov', 'free', 'mdat']);
  });

  it('returns anything that is not ISO base media untouched', async () => {
    const webm = new Blob([new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 1, 2, 3, 4, 5, 6, 7, 8])]);
    expect(await stripVideoLocation(webm)).toBe(webm);
    const empty = new Blob([]);
    expect(await stripVideoLocation(empty)).toBe(empty);
  });

  it('returns a file with a truncated or lying size untouched', async () => {
    const lying = concat(ftyp, box('moov', location));
    new DataView(lying.buffer).setUint32(ftyp.length + 8, 999); // udta claims to run past moov
    const truncated = concat(ftyp, box('moov', location)).subarray(0, ftyp.length + 12);
    const tooSmall = concat(ftyp, u32(4), text('moov'));
    const compressed = concat(ftyp, box('moov', box('cmov'), location));
    for (const bytes of [lying, truncated, tooSmall, compressed]) {
      const file = new Blob([bytes]);
      expect(await stripVideoLocation(file)).toBe(file);
    }
  });

  it('returns a file whose moov is over 64 MB untouched', async () => {
    const huge = new Uint8Array(64 * 1024 * 1024 + 1);
    const file = new Blob([ftyp, box('moov', location, huge)]);
    expect(await stripVideoLocation(file)).toBe(file);
  });
});
