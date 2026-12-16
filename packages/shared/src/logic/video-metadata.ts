/**
 * Takes the location out of an MP4 / MOV (ISO base media, QuickTime) before it is uploaded.
 *
 * Neutralised, inside `moov` only: every `udta` and `meta` box directly under `moov` or a `trak`
 * (where `©xyz` and `com.apple.quicktime.location.ISO6709` live, with any other user data), and every
 * `trak` whose handler is `meta`, `text`, `sbtl` or `subt` (the GPS tracks of action cameras and
 * dashcams). Each is renamed `free`, a box every reader skips, and its contents are zeroed, so the
 * coordinates are not left lying in the file for anyone who looks at its bytes.
 * Not neutralised: the samples of a removed track stay in `mdat`, no longer referenced by anything
 * (a phone's location is not kept there; an action camera's GPS stream is). Nothing outside `moov`
 * is read or changed. In a fragmented file (`mvex`) tracks are kept, since its fragments name them.
 * Any other container (WebM, ...) is left as it is, and so is the file where `Blob` cannot hand over
 * its bytes (React Native's cannot): the caller then uploads what it was given.
 * Box types and contents change, never a size, so every chunk offset in the file stays valid and the
 * output has the same byte length. The file is never read whole: box headers, then `moov` alone.
 */

const MAX_MOOV = 64 * 1024 * 1024;
const DROPPED_HANDLERS = new Set(['meta', 'text', 'sbtl', 'subt']);

type Box = { type: string; at: number; header: number; end: number };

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
  [0x66, 0x72, 0x65, 0x65].forEach((byte, i) => view.setUint8(box.at + 4 + i, byte)); // 'free'
  new Uint8Array(
    view.buffer,
    view.byteOffset + box.at + box.header,
    box.end - box.at - box.header,
  ).fill(0);
}

const isUserData = (box: Box) => box.type === 'udta' || box.type === 'meta';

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

/** Patches `moov` in place; false when something in it is unexpected. */
function patchMoov(view: DataView, moov: Box): boolean {
  const boxes = children(view, moov);
  if (!boxes || boxes.some((b) => b.type === 'cmov')) return false;
  // A fragmented file's fragments name each track: one that vanished would make some players refuse it.
  const keepTracks = boxes.some((b) => b.type === 'mvex');
  for (const box of boxes) {
    if (isUserData(box)) neutralise(view, box);
    if (box.type !== 'trak') continue;
    const trak = children(view, box);
    const handler = trak && handlerOf(view, trak);
    if (!trak || handler === null) return false;
    if (DROPPED_HANDLERS.has(handler) && !keepTracks) neutralise(view, box);
    else trak.filter(isUserData).forEach((b) => neutralise(view, b));
  }
  return true;
}

async function topLevelBox(file: Blob, at: number): Promise<Box | null> {
  const view = new DataView(await file.slice(at, at + 16).arrayBuffer());
  const box = readBox(view, 0, file.size - at);
  return box && { ...box, at, end: at + (box.end - box.at) };
}

/**
 * A copy of `file` whose metadata no longer says where it was shot, the same length, or `file`
 * itself when it is not an ISO base media file or anything about it is unexpected. Never throws.
 */
export async function stripVideoLocation(file: Blob): Promise<Blob> {
  try {
    const first = await topLevelBox(file, 0);
    if (!first || (first.type !== 'ftyp' && first.type !== 'styp')) return file;
    let moov: Box | null = null;
    for (let at = first.end; at < file.size && !moov;) {
      const box = await topLevelBox(file, at);
      if (!box) return file;
      if (box.type === 'moov') moov = box;
      at = box.end;
    }
    if (!moov || moov.end - moov.at > MAX_MOOV) return file;
    const bytes = await file.slice(moov.at, moov.end).arrayBuffer();
    const view = new DataView(bytes);
    if (!patchMoov(view, { ...moov, at: 0, end: bytes.byteLength })) return file;
    return new Blob([file.slice(0, moov.at), bytes, file.slice(moov.end)], { type: file.type });
  } catch {
    return file;
  }
}
