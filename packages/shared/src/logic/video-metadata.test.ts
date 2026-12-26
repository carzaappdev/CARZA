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

const u64 = (n: number) => concat(u32(Math.floor(n / 2 ** 32)), u32(n % 2 ** 32));

/** One chunk of a track (named by its handler), or bytes that no track mentions. */
type Piece = { track?: string; samples: Uint8Array[] };
const picture = (...samples: string[]): Piece => ({ track: 'vide', samples: samples.map(text) });
const sound = (...samples: string[]): Piece => ({ track: 'soun', samples: samples.map(text) });
const PLACE = '+40.7128-074.0060/';
const gps = (track?: string, count = 1): Piece => ({
  track,
  samples: Array.from({ length: count }, () => text(PLACE)),
});

type Shape = {
  moovFirst?: boolean;
  wide?: boolean;
  /** Tracks whose table gives one sample size, 1, for all: old QuickTime sound, whatever it really takes. */
  oneSize?: string[];
  /** The description of the picture track; without one, nothing says how its samples are coded. */
  coded?: Uint8Array;
  /** Changes a track's sample table once it is made. */
  tamper?: (track: string, stbl: Uint8Array) => Uint8Array;
};

/** A whole file: the pieces one after another in `mdat`, and in `moov` the tables that say where they are. */
function film(pieces: Piece[], { moovFirst, wide, oneSize = [], coded, tamper }: Shape = {}) {
  const tracks = [...new Set(pieces.flatMap((p) => p.track ?? []))];
  const moov = (dataAt: number) => {
    let at = dataAt;
    const placed = pieces.map((p) => {
      const start = at;
      at += concat(...p.samples).length;
      return { ...p, start };
    });
    const stbl = (track: string) => {
      const chunks = placed.filter((p) => p.track === track);
      const samples = chunks.flatMap((c) => c.samples);
      // A row only where the number of samples in a chunk changes, as in real files.
      const rows = chunks.flatMap((c, i) =>
        c.samples.length === chunks[i - 1]?.samples.length
          ? []
          : [u32(i + 1), u32(c.samples.length), u32(1)],
      );
      const sizes = oneSize.includes(track)
        ? [u32(1), u32(samples.length)]
        : [u32(0), u32(samples.length), ...samples.map((s) => u32(s.length))];
      return box(
        'stbl',
        track === 'vide' && coded ? coded : box('stsd', new Uint8Array(8)),
        box('stsc', u32(0), u32(rows.length / 3), ...rows),
        box('stsz', u32(0), ...sizes),
        wide
          ? box('co64', u32(0), u32(chunks.length), ...chunks.map((c) => u64(c.start)))
          : box('stco', u32(0), u32(chunks.length), ...chunks.map((c) => u32(c.start))),
      );
    };
    return box(
      'moov',
      box('mvhd'),
      ...tracks.map((track) => {
        const tables = tamper ? tamper(track, stbl(track)) : stbl(track);
        return box('trak', box('tkhd'), box('mdia', hdlr(track), box('minf', tables)));
      }),
    );
  };
  const mdat = box('mdat', ...pieces.flatMap((p) => p.samples));
  const before = moovFirst ? concat(ftyp, moov(0)).length : ftyp.length;
  return moovFirst ? concat(ftyp, moov(before + 8), mdat) : concat(ftyp, mdat, moov(before + 8));
}

/** The contents of the first `mdat`. */
function media(bytes: Uint8Array) {
  const view = new DataView(bytes.buffer, bytes.byteOffset);
  for (let at = 0; at < bytes.length; at += view.getUint32(at)) {
    if (String.fromCharCode(...bytes.subarray(at + 4, at + 8)) === 'mdat') {
      return bytes.subarray(at + 8, at + view.getUint32(at));
    }
  }
  throw new Error('no mdat');
}
/** What `mdat` should hold afterwards: these pieces as they were, and for a number that many places blanked. */
const kept = (...pieces: (Piece | number)[]) =>
  concat(
    ...pieces.flatMap((p) =>
      typeof p === 'number' ? new Uint8Array(p * PLACE.length) : p.samples,
    ),
  );
const asText = (bytes: Uint8Array) => bytes.reduce((s, b) => s + String.fromCharCode(b), '');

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

describe('stripVideoLocation: the data itself', () => {
  const a = picture('the first picture', 'the second');
  const b = sound('a sound');
  const c = picture('the third picture');

  it.each([
    ['moov at the end', {}],
    ['moov at the start', { moovFirst: true }],
    ['64-bit offsets', { wide: true }],
  ])('blanks what a removed track held and nothing else: %s', async (_, shape) => {
    const file = film([gps('meta'), a, gps('meta'), b, gps('meta', 2), c, c, gps('meta')], shape);
    const out = await strip(file);
    expect(out.length).toBe(file.length);
    expect(media(out)).toEqual(kept(1, a, 1, b, 2, c, c, 1));
  });

  it('keeps the picture, the sound and the timecode; any other kind of track goes with its data', async () => {
    const timecode = { track: 'tmcd', samples: [u32(90_000)] };
    for (const other of ['meta', 'text', 'sbtl', 'subt', 'camm', 'data', 'ctbx', 'nrtm']) {
      const out = await strip(film([a, gps(other), timecode, gps(other), b]));
      expect(reachable(out).filter((t) => t === 'trak')).toHaveLength(3);
      expect(media(out)).toEqual(kept(a, 1, timecode, 1, b));
    }
  });

  it('blanks what no track mentions: in mdat, in a box of its own and after the last box', async () => {
    const loose = concat(box('uuid', text(PLACE)), box('free', text(PLACE)), text(PLACE));
    for (const shape of [{}, { moovFirst: true }]) {
      const out = await strip(concat(film([a, gps(), b, gps()], shape), loose));
      expect(media(out)).toEqual(kept(a, 1, b, 1));
      expect(asText(out)).not.toContain('40.7128');
      expect(reachable(out).slice(-2)).toEqual(['free', 'free']);
    }
  });

  it('blanks vendor boxes in moov and in a track', async () => {
    const vendor = concat(box('gps ', text(PLACE)), box('uuid', text(PLACE)));
    const out = await strip(concat(ftyp, box('moov', vendor, trak('vide', vendor))));
    expect(asText(out)).not.toContain('40.7128');
    expect(reachable(out).filter((t) => t === 'free')).toHaveLength(4);
  });

  it('keeps all of a sound whose samples are given one size, which may not be the real one', async () => {
    const pcm = sound('left', 'right');
    const shape = { oneSize: ['soun'] };
    const out = await strip(film([pcm, a, pcm, gps('meta'), c], shape));
    expect(media(out)).toEqual(kept(pcm, a, pcm, 1, c));
    // The last chunk goes on to the end of its own box, not into the next one.
    const last = concat(film([a, gps('meta'), pcm], shape), box('meta', text(PLACE)));
    expect(media(await strip(last))).toEqual(kept(a, 1, pcm));
    expect(asText(await strip(last))).not.toContain('40.7128');
  });

  it('takes a played chunk to go on to the next one when the sizes don’t add up', async () => {
    const short = (track: string, stbl: Uint8Array) => {
      const stsz = asText(stbl).indexOf('stsz');
      if (track === 'vide') new DataView(stbl.buffer).setUint32(stsz + 12, 1); // one sample of three
      return stbl;
    };
    const out = await strip(film([a, b, c, gps('meta')], { tamper: short }));
    expect(media(out)).toEqual(kept(a, b, c, 1));
  });

  it('leaves the data as it is when it can’t tell where a played track’s is', async () => {
    const pieces = [a, gps('meta'), b];
    for (const [at, value] of [
      [0, 0x78787878], // no table of offsets
      [8, 999], // more offsets than the table holds
    ] as const) {
      const tamper = (track: string, stbl: Uint8Array) => {
        const stco = asText(stbl).indexOf('stco');
        if (track === 'soun') new DataView(stbl.buffer).setUint32(stco + at, value);
        return stbl;
      };
      const out = await strip(film(pieces, { tamper }));
      expect(media(out)).toEqual(kept(...pieces));
      expect(reachable(out).filter((t) => t === 'trak')).toHaveLength(2);
    }
  });

  it('never blanks what a removed track shares with a played one', async () => {
    const tamper = (track: string, stbl: Uint8Array) => {
      const stco = asText(stbl).indexOf('stco');
      if (track === 'meta') new DataView(stbl.buffer).setUint32(stco + 12, ftyp.length + 8);
      return stbl;
    };
    const out = await strip(film([a, gps('meta'), b], { tamper }));
    expect(media(out)).toEqual(kept(a, 1, b));
  });

  it('leaves the data as it is when fragments follow', async () => {
    const fragments = concat(box('moof', text(PLACE)), box('mdat', text(PLACE)));
    const file = concat(film([a, gps('meta')], { moovFirst: true }), fragments);
    const out = await strip(file);
    expect(media(out)).toEqual(kept(a, gps()));
    expect(out.subarray(out.length - fragments.length)).toEqual(fragments);
  });

  it('blanks megabytes, and thousands of pieces', async () => {
    const big = { samples: [new Uint8Array(2_500_000).fill(7)] };
    const out = media(await strip(film([a, big, b])));
    expect(out.every((byte, i) => byte === (kept(a)[i] ?? (i < out.length - 7 ? 0 : byte)))).toBe(
      true,
    );
    expect(out.subarray(out.length - 7)).toEqual(kept(b));
    const frames = Array.from({ length: 5_000 }, () => [c, gps('meta')]).flat();
    const long = asText(media(await strip(film(frames))));
    expect(long).toBe(asText(kept(...frames.map((p) => (p.track === 'meta' ? 1 : p)))));
  });
});

describe('stripVideoLocation: notes between the pictures', () => {
  const bytes = (...values: number[]) => new Uint8Array(values);
  /** H.264 (`avcC`) or H.265 (`hvcC`), the lengths of units taking `width` bytes; closed as QuickTime does. */
  const coded = (config = 'avcC', width = 4, ...others: Uint8Array[]) => {
    const settings = new Uint8Array(23).fill(2); // read elsewhere, it would be three bytes
    settings[config === 'avcC' ? 4 : 21] = 0xfc | (width - 1);
    const entry = box('code', new Uint8Array(78), box('colr'), box(config, settings), u32(0));
    return box('stsd', u32(0), u32(1 + others.length), entry, ...others);
  };
  /** Its length, its bytes and the mark that ends it. */
  const unit = (...parts: Uint8Array[]) => {
    const body = concat(...parts, bytes(0x80));
    return concat(u32(body.length), body);
  };
  const message = (type: number, body: Uint8Array) => concat(bytes(type, body.length), body);

  /** Marks what has to go: `before` cleaning it is there, and `after` it every byte of it is 0xff. */
  type Said = (what: Uint8Array) => Uint8Array;
  const before: Said = (what) => what;
  const after: Said = (what) => what.map(() => 0xff);
  const note = (said: Said) => message(5, said(text(`whose note it is${PLACE}`)));
  /** Something that goes with a picture and isn't part of it: an H.264 unit of type 6. */
  const beside = (...messages: Uint8Array[]) => unit(bytes(6), ...messages);
  /** What draws the picture. It stays, even where it looks like a note. */
  const drawn = unit(bytes(0x65), note(before));
  const picture = (said: Said) => concat(beside(note(said)), drawn);

  /** Cleans these samples of a picture track, and expects what was said in them to be gone and no more. */
  async function cleans(samples: (said: Said) => Uint8Array[], shape?: Shape, ...others: Piece[]) {
    const pieces = [{ track: 'vide', samples: samples(before) }, ...others];
    const file = film(pieces, { coded: coded(), ...shape });
    const out = await strip(file);
    expect(out.length).toBe(file.length);
    expect(media(out)).toEqual(kept({ samples: samples(after) }, ...others));
  }

  it('overwrites a note and leaves its size, the picture and everything else', () =>
    cleans((said) => [picture(said), drawn, concat(picture(said), drawn)], { moovFirst: true }));

  it('knows them in H.265, before and after the picture', () => {
    const h265 = (first: number, said: Said) => unit(bytes(first, 1), note(said));
    return cleans((said) => [concat(h265(0x4e, said), h265(0x26, before), h265(0x50, said))], {
      coded: coded('hvcC'),
    });
  });

  it('reads lengths of two bytes', () =>
    cleans((said) => [concat(beside(note(said)).subarray(2), drawn.subarray(2))], {
      coded: coded('avcC', 2),
    }));

  it('keeps the 3 that is put after two zeros, and what makes it one', () =>
    cleans((said) => [
      beside(
        bytes(5, 27), // without those: 29 bytes are written
        said(concat(text('whose note it is'), bytes(9, 0, 9, 0, 3))),
        concat(bytes(0, 0, 3, 1), said(bytes(9)), bytes(0, 0, 3)),
        message(1, bytes(1, 2, 3)),
        note(said),
      ),
    ]));

  it('leaves what else is said beside a picture, and what encoders say about themselves', () => {
    const timing = message(1, bytes(1, 2, 3));
    const captions = message(4, text(PLACE));
    const encoders = [
      '\xdc\x45\xe9\xbd\xe6\xd9\x48\xb7\x96\x2c\xd8\x20\xd9\x23\xee\xef',
      '\x47\x56\x4a\xdc\x5c\x4c\x43\x3f\x94\xef\xc5\x11\x3c\xd1\x43\xa8',
    ].map((id) => message(5, text(`${id}options: crf=23`)));
    const long = (said: Said) => concat(bytes(5, 255, 45), said(new Uint8Array(300).fill(7)));
    return cleans((said) => [
      concat(beside(timing, note(said), long(said), captions), beside(...encoders)),
    ]);
  });

  it('overwrites a note that says it is longer than its unit', () =>
    cleans((said) => [beside(bytes(5, 200), said(text(PLACE)))]));

  it('overwrites the rest of its unit where a note is one whose size nobody reads', () => {
    const body = text(`BBBBBBBBBBBBBBBBi${PLACE}`);
    return cleans((said) => [0, 20, 35].map((size) => beside(bytes(5, size), said(body))));
  });

  it('leaves a picture alone that has one length together with what goes beside it', () => {
    // The start of a unit parts the two then. Read on as messages, what follows it holds a note.
    const rest = concat(bytes(0, 0, 0, 1, 0x65), new Uint8Array(0x65).fill(7), note(before));
    const whole = (...messages: Uint8Array[]) =>
      unit(bytes(6), ...messages, bytes(0x80), rest, bytes(7, 7, 7));
    const timing = message(1, bytes(1, 2, 3));
    const like = text(`whose note it is\0\0\x01${PLACE}`);
    return cleans((said) => [
      whole(timing),
      whole(note(said)),
      whole(timing, message(5, said(text('BBBBBBBBBBBBBBBi')))),
      beside(message(5, said(like))), // the start of a unit, but within the size of the note
    ]);
  });

  it('leaves a sample whose units don’t add up, and cleans the others', () => {
    const odd = concat(picture(before), u32(999), text('not a unit'));
    return cleans((said) => [picture(said), odd, picture(said)]);
  });

  it('cleans pictures that are given one size', () =>
    cleans((said) => [picture(said), picture(said)], { oneSize: ['vide'] }));

  it('reads the picture track only, and each chunk of it as it is coded', async () => {
    const others = [picture(before), picture(before)];
    await cleans((said) => [picture(said)], {}, { track: 'soun', samples: others });
    const loose = box('stsd', coded().subarray(8), u32(0));
    await cleans((said) => [picture(said)], { coded: loose });
    // Two kinds of picture in one track: the second chunk is of the second.
    const tamper = (_: string, stbl: Uint8Array) => {
      new DataView(stbl.buffer).setUint32(asText(stbl).indexOf('stsc') + 32, 2);
      return stbl;
    };
    const shape = { coded: coded('avcC', 4, box('jpeg', new Uint8Array(78))), tamper };
    await cleans((said) => [picture(said)], shape, { track: 'vide', samples: others });
  });

  it('cleans pictures that two tracks share once', () => {
    let shared: Uint8Array;
    const tamper = (track: string, stbl: Uint8Array) =>
      track === 'vide' ? (shared = stbl) : shared;
    return cleans((said) => [picture(said)], { tamper }, { track: 'soun', samples: [] });
  });

  it('cleans what is left of a file that is cut short', async () => {
    const samples = [picture(before), picture(before)];
    const file = film([{ track: 'vide', samples }], { moovFirst: true, coded: coded() });
    const left = concat(picture(after), picture(before)).subarray(0, -4);
    expect(media(await strip(file.subarray(0, -4)))).toEqual(left);
  });

  it('cleans the rest where the pictures can’t be read', async () => {
    const samples = [picture(before)];
    const pieces = [{ track: 'vide', samples }, gps()];
    // What describes them is cut short, and the last thing in the index.
    const cut = box('stsd', u32(0), u32(1), box('code', new Uint8Array(78), box('avcC')));
    const tamper = (_: string, stbl: Uint8Array) => box('stbl', stbl.subarray(8 + cut.length), cut);
    expect(media(await strip(film(pieces, { coded: cut, tamper })))).toEqual(kept({ samples }, 1));
    // The file is gone when it is their turn.
    const file = new Blob([film(pieces, { coded: coded() })]);
    const slice = file.slice.bind(file);
    file.slice = (from, to) => {
      const part = slice(from, to);
      if (from === ftyp.length + 8) part.arrayBuffer = () => Promise.reject(new Error('gone'));
      return part;
    };
    const out = await stripVideoLocation(file);
    expect(media(new Uint8Array(await out.arrayBuffer()))).toEqual(kept({ samples }, 1));
  });

  it('finds them wherever they are in a long film', async () => {
    const big = unit(bytes(0x65), new Uint8Array(3_333_333).fill(7));
    const samples = (said: Said) =>
      Array.from({ length: 6 }, () => concat(beside(note(said)), big, beside(note(said))));
    const file = film([{ track: 'vide', samples: samples(before) }], { coded: coded() });
    const out = media(await strip(file));
    const expected = concat(...samples(after));
    expect(out.every((byte, i) => byte === expected[i])).toBe(true);
  });
});
