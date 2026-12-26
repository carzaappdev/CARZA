/**
 * Takes out of an MP4 / MOV (ISO base media, QuickTime) the parts that can say where it was shot, before
 * it is uploaded. A phone writes the place into the file's tags; drones, action cameras, dashcams and some
 * cars record it as a track of its own, or in blocks no track mentions. So the file keeps what plays it,
 * and the rest is blanked:
 * - In `moov`, the index: the movie header and the picture, sound and timecode tracks stay. Tags, vendor
 *   boxes and every other track are renamed `free`, a box every reader skips, and their contents zeroed.
 * - Everywhere else: the bytes those tracks use stay. The rest of `mdat` and any other box is zeroed, and
 *   whatever follows the last box is cut off.
 * Nothing is re-encoded and nothing moves, so every offset in the file stays valid.
 *
 * Only `moov` is cleaned where a kept track doesn't say which bytes it uses, or where the file goes on in
 * fragments (it then keeps all its tracks: the fragments name them, and one that vanished would make some
 * players refuse the file).
 * Any other container (WebM, ...) is left as it is, and so is the file where `Blob` cannot hand over its
 * bytes (React Native's cannot): the caller then uploads what it was given.
 * The file is never read whole: box headers, then `moov` alone.
 */

const MAX_MOOV = 64 * 1024 * 1024;
const PLAYED_TRACKS = new Set(['vide', 'soun', 'tmcd']);
const KEPT_IN_MOOV = new Set(['mvhd', 'iods', 'trak', 'mvex']);
const KEPT_IN_TRAK = new Set(['tkhd', 'tapt', 'edts', 'tref', 'mdia']);
const FREE = new Uint8Array([0x66, 0x72, 0x65, 0x65]); // 'free'
/** Blanks are written in blocks of at most this size, so a big one takes no memory to speak of. */
const BLANK = 1024 * 1024;

type Box = { type: string; at: number; header: number; end: number };
/** A run of a track's samples in the file. `end` is null where the tables don't give its length for certain. */
type Chunk = { start: number; end: number | null };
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

/** The boxes inside `parent`, or null when any of them is malformed. */
function children(view: DataView, parent: Box): Box[] | null {
  const boxes: Box[] = [];
  for (let at = parent.at + parent.header; at < parent.end;) {
    const box = readBox(view, at, parent.end);
    if (!box) return null;
    boxes.push(box);
    at = box.end;
  }
  return boxes;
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

/** Where a track's samples are in the file, or null when its tables don't say. */
function chunksOf(view: DataView, trak: Box[]): Chunk[] | null {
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
  // Rows of: first chunk (from 1), samples in each chunk from there on, description.
  const runs = rows(view, table('stsc'), 4, 3);
  let run = 0;
  let sample = 0;
  const chunks = starts.map((start, i) => {
    while ((runs?.[run + 3] ?? Infinity) <= i + 1) run += 3;
    const first = sample;
    sample += runs?.[run + 1] ?? 0;
    return {
      start,
      end: sizes?.slice(first, sample).reduce((at, size) => at + size, start) ?? null,
    };
  });
  // The two tables have to agree on how many samples there are; if not, neither is taken at its word.
  return sample === sizes?.length ? chunks : starts.map((start) => ({ start, end: null }));
}

/**
 * Patches `moov` in place, or answers null when something in it is unexpected. Says where the samples are
 * of the tracks it takes out, and of those it keeps: `played` is empty when one of them doesn't say.
 */
function patchMoov(view: DataView, moov: Box, fragmented: boolean) {
  const boxes = children(view, moov);
  if (!boxes || boxes.some((b) => b.type === 'cmov')) return null;
  const keepTracks = fragmented || boxes.some((b) => b.type === 'mvex');
  let played: Chunk[] = [];
  let removed: Chunk[] = [];
  let known = !keepTracks;
  for (const box of boxes) {
    if (!KEPT_IN_MOOV.has(box.type)) neutralise(view, box);
    if (box.type !== 'trak') continue;
    const trak = children(view, box);
    const handler = trak && handlerOf(view, trak);
    if (!trak || handler === null) return null;
    const chunks = chunksOf(view, trak);
    if (keepTracks || PLAYED_TRACKS.has(handler)) {
      known &&= chunks !== null;
      played = played.concat(chunks ?? []);
      trak.filter((b) => !KEPT_IN_TRAK.has(b.type)).forEach((b) => neutralise(view, b));
    } else {
      removed = removed.concat(chunks ?? []);
      neutralise(view, box);
    }
  }
  return { played: known ? played : [], removed };
}

/** What to blank outside `moov`: whatever no played chunk uses. */
function unused(boxes: Box[], moov: Box, played: Chunk[], removed: Chunk[], size: number): Edit[] {
  const end = boxes.at(-1)?.end ?? 0;
  // A chunk of unknown length is taken to go on until the next chunk or box. (Where two of them start at
  // the same place the last one counts, so what comes next is always further on.)
  const starts = [...played, ...removed].map((chunk) => chunk.start);
  const edges = [...starts, ...boxes.map((box) => box.at), end].sort((a, b) => a - b);
  const next = new Map(edges.map((edge, i) => [edge, edges[i + 1] ?? size]));
  const used = played
    .map((chunk) => ({ start: chunk.start, end: chunk.end ?? next.get(chunk.start) ?? size }))
    .sort((a, b) => a.start - b.start);

  const edits: Edit[] = [];
  for (const box of boxes) {
    if (box === moov || box === boxes[0]) continue; // the first is `ftyp`
    let at = box.at + box.header;
    if (box.type !== 'mdat' && at < box.end) {
      edits.push({ start: box.at + 4, end: box.at + 8, bytes: FREE });
    }
    for (const chunk of used) {
      if (chunk.start >= box.end) break;
      if (chunk.start > at) edits.push({ start: at, end: chunk.start });
      at = Math.max(at, chunk.end);
    }
    if (at < box.end) edits.push({ start: at, end: box.end });
  }
  if (used.every((chunk) => chunk.end <= end)) {
    edits.push({ start: end, end: size, bytes: new Uint8Array() });
  }
  return edits;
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

    const edits: Edit[] = tracks.played.length
      ? unused(boxes, moov, tracks.played, tracks.removed, file.size)
      : [];
    edits.push({ start: moov.at, end: moov.end, bytes });
    const zeros = new Blob([new Uint8Array(BLANK)]);
    const blank = (length: number) =>
      Array.from({ length: Math.ceil(length / BLANK) }, (_, i) =>
        zeros.slice(0, length - i * BLANK),
      );
    const parts: (Blob | Uint8Array<ArrayBuffer>)[] = [];
    let at = 0;
    for (const { start, end, bytes: instead } of edits.sort((a, b) => a.start - b.start)) {
      parts.push(file.slice(at, start), ...(instead ? [instead] : blank(end - start)));
      at = end;
    }
    return new Blob([...parts, file.slice(at)], { type: file.type });
  } catch {
    return file;
  }
}
