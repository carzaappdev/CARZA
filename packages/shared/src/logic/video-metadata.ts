/**
 * Takes out of an MP4 / MOV (ISO base media, QuickTime) the parts that can say where it was shot, before
 * it is uploaded. A phone writes the place into the file's tags; drones, action cameras, dashcams and some
 * cars record it as a track of its own, or in blocks no track mentions. So the file keeps what plays it,
 * and the rest is blanked:
 * - In `moov`, the index: the movie header and the picture, sound and timecode tracks stay. Tags, vendor
 *   boxes and every other track are renamed `free`, a box every reader skips, and their contents zeroed.
 * - Everywhere else: the bytes those tracks use stay. The rest of `mdat` and any other box is zeroed, and
 *   whatever follows the last box is cut off.
 * - Between the pictures (H.264 and H.265): the notes a camera can write next to each one are overwritten.
 * Nothing is re-encoded and nothing moves, so every offset in the file stays valid.
 *
 * Only `moov` is cleaned where a kept track doesn't say which bytes it uses, or where the file goes on in
 * fragments (it then keeps all its tracks: the fragments name them, and one that vanished would make some
 * players refuse the file).
 * Any other container (WebM, ...) is left as it is, and so is the file where `Blob` cannot hand over its
 * bytes (React Native's cannot): the caller then uploads what it was given.
 * The file is never held whole: box headers, then `moov`, then the pictures, a block at a time.
 */

const MAX_MOOV = 64 * 1024 * 1024;
const PLAYED_TRACKS = new Set(['vide', 'soun', 'tmcd']);
const KEPT_IN_MOOV = new Set(['mvhd', 'iods', 'trak', 'mvex']);
const KEPT_IN_TRAK = new Set(['tkhd', 'tapt', 'edts', 'tref', 'mdia']);
const FREE = new Uint8Array([0x66, 0x72, 0x65, 0x65]); // 'free'
/** Blanks are written in blocks of at most this size, so a big one takes no memory to speak of. */
const BLANK = 1024 * 1024;
/** The pictures are read in blocks of this size: every read costs time of its own, however small it is. */
const READ = 8 * 1024 * 1024;
/**
 * Notes that stay, by the 16 bytes that say whose they are: x264's, which some players read to work around
 * its old bugs, and those of Apple's encoder. Both only say how the picture was encoded.
 */
const KEPT_NOTES = new Set([
  'dc45e9bde6d948b7962cd820d923eeef',
  '47564adc5c4c433f94efc5113cd143a8',
]);
/** Notes that take the rest of their unit whatever size they give: the reader made for them ignores it. */
const UNSIZED_NOTES = /^(42)+(69|$)/;

type Box = { type: string; at: number; header: number; end: number };
/**
 * How pictures are cut into (NAL) units: how many bytes give the length of one, how many its header takes,
 * and whether its first byte says it holds messages (SEI), which go with a picture and are no part of it.
 */
type Units = { width: number; header: number; holdsMessages: (first: number) => boolean };
/** A sample of a track, or a whole chunk with `end` null where the tables don't give the lengths for certain. */
type Sample = { start: number; end: number | null; units?: Units };
type Used = Sample & { end: number };
/** Replaces `start` to `end` of the file with `bytes`, or with zeros. */
type Edit = { start: number; end: number; bytes?: Uint8Array<ArrayBuffer> };

function fourcc(view: DataView, at: number): string {
  return String.fromCharCode(...new Uint8Array(view.buffer, view.byteOffset + at, 4));
}

/** The box starting at `at`, or null when its header is cut short or its size lies. */
function readBox(view: DataView, at: number, end: number): Box | null {
  const readable = Math.min(end, view.byteLength);
  if (at + 8 > readable) return null;
  let size = view.getUint32(at);
  let header = 8;
  if (size === 1) {
    if (at + 16 > readable) return null;
    size = Number(view.getBigUint64(at + 8));
    header = 16;
  } else if (size === 0) {
    size = end - at;
  }
  if (size < header || at + size > end) return null;
  return { type: fourcc(view, at + 4), at, header, end: at + size };
}

/** The boxes from `at` to `end`, as far as they can be read. */
function boxesFrom(view: DataView, at: number, end: number): Box[] {
  const boxes: Box[] = [];
  for (let box = readBox(view, at, end); box; box = readBox(view, box.end, end)) boxes.push(box);
  return boxes;
}

/** The boxes inside `parent`, or null when any of them is malformed. */
function children(view: DataView, parent: Box): Box[] | null {
  const start = parent.at + parent.header;
  const boxes = boxesFrom(view, start, parent.end);
  return (boxes.at(-1)?.end ?? start) === parent.end ? boxes : null;
}

/** Renames the box `free` and blanks what it held. */
function neutralise(view: DataView, box: Box) {
  new Uint8Array(view.buffer, view.byteOffset + box.at + 4, 4).set(FREE);
  new Uint8Array(
    view.buffer,
    view.byteOffset + box.at + box.header,
    box.end - box.at - box.header,
  ).fill(0);
}

/** The four-character handler type of a track, '' when it has none, null when `mdia` is malformed. */
function handlerOf(view: DataView, trak: Box[]): string | null {
  const mdia = trak.find((b) => b.type === 'mdia');
  if (!mdia) return '';
  const inner = children(view, mdia);
  if (!inner) return null;
  const hdlr = inner.find((b) => b.type === 'hdlr');
  // version/flags (4), pre_defined (4), then the handler type.
  const at = hdlr ? hdlr.at + hdlr.header + 8 : 0;
  return hdlr && at + 4 <= hdlr.end ? fourcc(view, at) : '';
}

/**
 * The numbers in a table: a count `before` bytes into the box, then that many rows. Null when there is no
 * such table, or it says it has more than it holds.
 */
function rows(view: DataView, table: Box | undefined, before: number, perRow = 1, width = 4) {
  const at = table ? table.at + table.header + before : 0;
  if (!table || at + 4 > table.end) return null;
  const length = view.getUint32(at) * perRow;
  if (at + 4 + length * width > table.end) return null;
  return Array.from({ length }, (_, i) =>
    width === 8 ? Number(view.getBigUint64(at + 4 + i * 8)) : view.getUint32(at + 4 + i * 4),
  );
}

/** How the pictures that `entry` of `stsd` describes are cut into units, where they are H.264 or H.265. */
function unitsOf(view: DataView, entry: Box): Units | undefined {
  // Its boxes come after 86 bytes laid out alike for every picture. QuickTime ends them with four zeros.
  const boxes = boxesFrom(view, entry.at + 86, entry.end);
  const avc = boxes.find((b) => b.type === 'avcC');
  const settings = avc ?? boxes.find((b) => b.type === 'hvcC');
  const at = settings ? settings.at + settings.header + (avc ? 4 : 21) : 0;
  if (!settings || at >= settings.end) return undefined;
  const width = (view.getUint8(at) & 3) + 1;
  // H.265 has two types for messages: before the picture, and after it.
  return avc
    ? { width, header: 1, holdsMessages: (first) => (first & 31) === 6 }
    : { width, header: 2, holdsMessages: (first) => [39, 40].includes((first >> 1) & 63) };
}

/** Where a track's samples are in the file, or null when its tables don't say. */
function samplesOf(view: DataView, trak: Box[]): Sample[] | null {
  let boxes: Box[] | null = trak;
  for (const type of ['mdia', 'minf', 'stbl']) {
    const inner: Box | undefined = boxes?.find((b) => b.type === type);
    boxes = inner ? children(view, inner) : null;
  }
  const table = (type: string) => boxes?.find((b) => b.type === type);
  const starts = rows(view, table('stco'), 4) ?? rows(view, table('co64'), 4, 1, 8);
  if (!starts) return null;
  // One size for every sample comes without a list, and for sound it may not be the real one: QuickTime
  // writes 1 whatever a sample takes. The lengths are then unknown.
  const stsz = table('stsz');
  const oneSize = stsz && view.getUint32(stsz.at + stsz.header + 4) !== 0;
  const sizes = oneSize ? null : rows(view, stsz, 8);
  const stsd = table('stsd');
  const entries = stsd && boxesFrom(view, stsd.at + stsd.header + 8, stsd.end);
  const kinds = entries?.map((entry) => unitsOf(view, entry));
  // Rows of: first chunk (from 1), samples in each chunk from there on, description (from 1).
  const runs = rows(view, table('stsc'), 4, 3);
  let run = 0;
  let sample = 0;
  const chunks = starts.map((start, i) => {
    while ((runs?.[run + 3] ?? Infinity) <= i + 1) run += 3;
    const first = sample;
    sample += runs?.[run + 1] ?? 0;
    return { start, end: null, first, last: sample, units: kinds?.[(runs?.[run + 2] ?? 1) - 1] };
  });
  // The two tables have to agree on how many samples there are; if not, neither is taken at its word.
  if (sample !== sizes?.length) return chunks;
  return chunks.flatMap(({ start: at, first, last, units }) =>
    sizes.slice(first, last).map((size) => ({ start: at, end: (at += size), units })),
  );
}

/**
 * Patches `moov` in place, or answers null when something in it is unexpected. Says where the samples are
 * of the tracks it takes out, and of those it keeps: `played` is empty when one of them doesn't say.
 */
function patchMoov(view: DataView, moov: Box, fragmented: boolean) {
  const boxes = children(view, moov);
  if (!boxes || boxes.some((b) => b.type === 'cmov')) return null;
  const keepTracks = fragmented || boxes.some((b) => b.type === 'mvex');
  let played: Sample[] = [];
  let removed: Sample[] = [];
  let known = !keepTracks;
  for (const box of boxes) {
    if (!KEPT_IN_MOOV.has(box.type)) neutralise(view, box);
    if (box.type !== 'trak') continue;
    const trak = children(view, box);
    const handler = trak && handlerOf(view, trak);
    if (!trak || handler === null) return null;
    const samples = samplesOf(view, trak);
    if (keepTracks || PLAYED_TRACKS.has(handler)) {
      known &&= samples !== null;
      played = played.concat(samples ?? []);
      trak.filter((b) => !KEPT_IN_TRAK.has(b.type)).forEach((b) => neutralise(view, b));
    } else {
      removed = removed.concat(samples ?? []);
      neutralise(view, box);
    }
  }
  return { played: known ? played : [], removed };
}

/** The samples that play, in the order of the file, each with its end. */
function inOrder(boxes: Box[], played: Sample[], removed: Sample[], size: number): Used[] {
  // A chunk of unknown length is taken to go on until the next sample or box. (Where two of them start at
  // the same place the last one counts, so what comes next is always further on.)
  const starts = [...played, ...removed].map((sample) => sample.start);
  const edges = [...starts, ...boxes.map((box) => box.end)].sort((a, b) => a - b);
  const next = new Map(edges.map((edge, i) => [edge, edges[i + 1] ?? size]));
  return played
    .map((sample) => ({ ...sample, end: sample.end ?? next.get(sample.start) ?? size }))
    .sort((a, b) => a.start - b.start);
}

/** What to blank outside `moov`: whatever no played sample uses. */
function unused(boxes: Box[], moov: Box, used: Used[], size: number): Edit[] {
  const end = boxes.at(-1)?.end ?? 0;
  const edits: Edit[] = [];
  for (const box of boxes) {
    if (box === moov || box === boxes[0]) continue; // the first is `ftyp`
    let at = box.at + box.header;
    if (box.type !== 'mdat' && at < box.end) {
      edits.push({ start: box.at + 4, end: box.at + 8, bytes: FREE });
    }
    for (const sample of used) {
      if (sample.start >= box.end) break;
      if (sample.start > at) edits.push({ start: at, end: sample.start });
      at = Math.max(at, sample.end);
    }
    if (at < box.end) edits.push({ start: at, end: box.end });
  }
  if (used.every((sample) => sample.end <= end)) {
    edits.push({ start: end, end: size, bytes: new Uint8Array() });
  }
  return edits;
}

/**
 * A copy of `unit`, one of messages, with its notes overwritten, or null when it has none. A note is a
 * message of type 5: 16 bytes that say whose it is, then whatever they like, the place for one. Players skip
 * the ones they don't know. Its size stays as it is.
 */
function withoutNotes(unit: Uint8Array, header: number): Uint8Array<ArrayBuffer> | null {
  // In a unit a 3 is put between two zeros and any byte under 4, so that nothing in it looks like the start
  // of another. Messages give their size without those, and what makes a 3 one of them has to stay.
  const places: number[] = [];
  const added: number[] = [];
  let last: number | undefined; // how many of the places the messages take, without the mark that ends them
  let zeros = 0;
  for (let i = header; i < unit.length; i++) {
    // Some recorders give a whole picture one length: what draws it starts here, and isn't to be touched.
    if (zeros > 1 && unit[i] === 1) last ??= places.length - zeros - 1;
    (zeros > 1 && unit[i] === 3 ? added : places).push(i);
    zeros = unit[i] ? 0 : zeros + 1;
  }
  places.pop();
  last ??= places.length;

  let at = 0;
  /** A type or a size: a byte of 255 for as often as that goes into it, then what is left. */
  const number = () => {
    let total = 0;
    for (; unit[places[at] ?? -1] === 255; at++) total += 255;
    return total + (unit[places[at++] ?? -1] ?? 0);
  };
  let out: Uint8Array<ArrayBuffer> | null = null;
  while (at < last) {
    const type = number();
    const size = number();
    const start = at;
    at += size;
    if (type !== 5) continue;
    const id = places.slice(start, start + 16).map((i) => unit[i]?.toString(16).padStart(2, '0'));
    if (KEPT_NOTES.has(id.join(''))) continue;
    if (UNSIZED_NOTES.test(id.join(''))) at = Math.max(at, last);
    out ??= unit.slice();
    for (const i of places.slice(start, at)) out[i] = 0xff;
  }
  for (const i of added) out?.set(unit.subarray(i - 2, i + 2), i - 2); // with what makes it one
  return out;
}

/** What to overwrite between the pictures. A sample that is cut short or doesn't add up is left as it is. */
async function notes(file: Blob, used: Used[]): Promise<Edit[]> {
  let block = new Uint8Array();
  let blockAt = 0;
  const read = async (from: number, to: number) => {
    if (from < blockAt || to > blockAt + block.length) {
      block = new Uint8Array(await file.slice(from, Math.max(to, from + READ)).arrayBuffer());
      blockAt = from;
    }
    return block.subarray(from - blockAt, to - blockAt);
  };

  const edits: Edit[][] = [];
  for (const { start, end, units } of used) {
    if (!units || end > file.size) continue;
    const found: Edit[] = [];
    let at = start;
    while (at + units.width <= end) {
      const from = at + units.width;
      const head = await read(at, from + 1);
      at = head.subarray(0, units.width).reduce((length, byte) => length * 256 + byte, 0) + from;
      if (at > end || !units.holdsMessages(head[units.width] ?? 0)) continue;
      const bytes = withoutNotes(await read(from, at), units.header);
      if (bytes) found.push({ start: from, end: at, bytes });
    }
    if (at <= end) edits.push(found);
  }
  return edits.flat();
}

/** The boxes the file is made of, as far as they can be read. */
async function topLevelBoxes(file: Blob): Promise<Box[]> {
  const boxes: Box[] = [];
  for (let at = 0; at < file.size;) {
    const view = new DataView(await file.slice(at, at + 16).arrayBuffer());
    const box = readBox(view, 0, file.size - at);
    if (!box) break;
    boxes.push({ ...box, at, end: at + box.end });
    at += box.end;
  }
  return boxes;
}

/**
 * A copy of `file` without the parts that can say where it was shot, or `file` itself when it is not an
 * ISO base media file or its index is not as expected. Never throws.
 */
export async function stripVideoLocation(file: Blob): Promise<Blob> {
  try {
    const boxes = await topLevelBoxes(file);
    const moov = boxes.find((b) => b.type === 'moov');
    if (!moov || moov.end - moov.at > MAX_MOOV) return file;
    if (boxes[0]?.type !== 'ftyp' && boxes[0]?.type !== 'styp') return file;
    const bytes = new Uint8Array(await file.slice(moov.at, moov.end).arrayBuffer());
    const fragmented = boxes.some((b) => b.type === 'moof');
    const tracks = patchMoov(
      new DataView(bytes.buffer),
      { ...moov, at: 0, end: bytes.length },
      fragmented,
    );
    if (!tracks) return file;

    let edits: Edit[] = [{ start: moov.at, end: moov.end, bytes }];
    if (tracks.played.length) {
      const used = inOrder(boxes, tracks.played, tracks.removed, file.size);
      // Where the pictures can't be read, the rest is cleaned all the same.
      const between = await notes(file, used).catch(() => []);
      edits = edits.concat(unused(boxes, moov, used, file.size), between);
    }
    const zeros = new Blob([new Uint8Array(BLANK)]);
    const blank = (length: number) =>
      Array.from({ length: Math.ceil(length / BLANK) }, (_, i) =>
        zeros.slice(0, length - i * BLANK),
      );
    const parts: (Blob | Uint8Array<ArrayBuffer>)[] = [];
    let at = 0;
    for (const { start, end, bytes: instead } of edits.sort((a, b) => a.start - b.start)) {
      if (start < at) continue; // two tracks can use the same picture
      parts.push(file.slice(at, start), ...(instead ? [instead] : blank(end - start)));
      at = end;
    }
    return new Blob([...parts, file.slice(at)], { type: file.type });
  } catch {
    return file;
  }
}
