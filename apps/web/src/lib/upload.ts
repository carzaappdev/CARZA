import { clientEnv } from '@/env/client';
import type { PreparedImage } from '@/lib/images';

/** The signed-in user's own folders. */
type OwnBucket = 'post-photos' | 'avatars' | 'reels';
/** Folders that belong to a listing, a dealership or a shop: the server checks the user may write there. */
type TargetBucket =
  | 'listing-photos'
  | 'dealership-logos'
  | 'dealer-documents'
  | 'shop-photos'
  | 'shop-videos'
  | 'part-photos';
type Destination = OwnBucket | { bucket: TargetBucket; targetId: string };
type Result = { path: string } | { error: string };
type Slot = { path: string; token: string };
type Options = { onProgress?: (fraction: number) => void; signal?: AbortSignal };

const FAILED = 'The upload didn’t finish. Check your connection and try again.';
const CANCELLED = 'Upload cancelled.';
// Storage refuses the file for its size: the project's global file size limit is below the app's own.
const TOO_BIG = 'That file is bigger than uploads allow right now.';

/**
 * Storage takes a big file in pieces of exactly this size (the last is whatever is left). Anything up to
 * one piece goes up in a single request, as photos and posters always have.
 */
const PIECE = 6 * 1024 * 1024;
/**
 * How long to wait before each new try at a piece that didn't get through: about two minutes in all,
 * enough for a phone to change network or come out of a tunnel. After the last, give up.
 */
const RETRY_AFTER_MS = [1_000, 3_000, 5_000, 10_000, 20_000, 30_000, 60_000];

/** Gets a signed upload slot (see app/api/uploads). */
async function reserve(to: Destination, contentType: string) {
  const res = await fetch('/api/uploads', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(
      typeof to === 'string' ? { bucket: to, contentType } : { ...to, contentType },
    ),
  }).catch(() => null);
  const body = (await res?.json().catch(() => null)) as Slot | { error: string } | null;
  if (!res?.ok || !body || 'error' in body)
    return { error: body && 'error' in body ? body.error : FAILED };
  return body;
}

/**
 * One request to Storage. XHR rather than fetch because only XHR reports upload progress. Never
 * rejects: a request that didn't get through (or was cancelled) answers with status 0.
 */
function send(
  method: string,
  url: string,
  headers: Record<string, string>,
  body: Blob | FormData | null,
  { onSent, signal }: { onSent?: (bytes: number) => void; signal?: AbortSignal } = {},
) {
  return new Promise<{ status: number; header: (name: string) => string | null }>((resolve) => {
    if (signal?.aborted) return resolve({ status: 0, header: () => null });
    const xhr = new XMLHttpRequest();
    xhr.open(method, url);
    for (const [name, value] of Object.entries(headers)) xhr.setRequestHeader(name, value);
    xhr.upload.onprogress = (e) => onSent?.(e.loaded);
    const cancel = () => xhr.abort();
    xhr.onloadend = () => {
      signal?.removeEventListener('abort', cancel);
      resolve({ status: xhr.status, header: (name) => xhr.getResponseHeader(name) });
    };
    signal?.addEventListener('abort', cancel, { once: true });
    xhr.send(body);
  });
}

/** A pause that ends early if the upload is cancelled. */
const wait = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve) => {
    const done = () => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', done);
      resolve();
    };
    const timer = setTimeout(done, ms);
    signal?.addEventListener('abort', done, { once: true });
  });

/** How far Storage says an upload has got, or null when it didn't say. */
function offsetOf(answer: { header: (name: string) => string | null }) {
  const value = answer.header('upload-offset');
  return value !== null && /^\d+$/.test(value) ? Number(value) : null;
}

/**
 * Answers worth another try: the request never arrived (0), Storage failed or was busy (5xx, 408, 423,
 * 429), or it is somewhere else in the file (409). Anything else is a no, and would be again.
 */
const worthAnotherTry = (status: number) =>
  status === 0 || status >= 500 || [408, 409, 423, 429].includes(status);

/**
 * A big file, sent a piece at a time (Storage's resumable uploads, the TUS protocol, with the slot's
 * signed token). A reel can be 1 GB: in one request, a connection that drops near the end would mean
 * starting over. Here it costs one piece: the upload asks Storage how far it got and carries on.
 */
async function uploadInPieces(
  bucket: string,
  slot: Slot,
  blob: Blob,
  contentType: string,
  auth: Record<string, string>,
  { onProgress, signal }: Options,
): Promise<Result> {
  const base = clientEnv.NEXT_PUBLIC_SUPABASE_URL;
  const tus = { ...auth, 'x-signature': slot.token, 'tus-resumable': '1.0.0' };
  const about = { bucketName: bucket, objectName: slot.path, contentType, cacheControl: '3600' };
  const created = await send(
    'POST',
    `${base}/storage/v1/upload/resumable/sign`,
    {
      ...tus,
      'x-upsert': 'false',
      'upload-length': String(blob.size),
      'upload-metadata': Object.entries(about)
        .map(([name, value]) => `${name} ${btoa(value)}`)
        .join(','),
    },
    null,
    { signal },
  );
  const location = created.header('location');
  if (created.status !== 201 || !location) {
    if (signal?.aborted) return { error: CANCELLED };
    return { error: created.status === 413 ? TOO_BIG : FAILED };
  }
  // Storage answers with its own address for the upload. Only the path is taken from it, so the token
  // and the file never go anywhere but the project's Storage.
  const url = new URL(new URL(location, base).pathname, base).href;
  /**
   * Stops here, and asks Storage to drop what it has, so half a reel is not left behind. Best effort:
   * `keepalive` lets the request outlive the page when the member is leaving, but it needs the network.
   */
  const giveUp = (error: string): Result => {
    void fetch(url, { method: 'DELETE', headers: tus, keepalive: true }).catch(() => undefined);
    return { error };
  };

  let offset = 0;
  let tries = 0;
  while (offset < blob.size) {
    const from = offset;
    const piece = await send(
      'PATCH',
      url,
      { ...tus, 'upload-offset': String(from), 'content-type': 'application/offset+octet-stream' },
      blob.slice(from, from + PIECE),
      { signal, onSent: (bytes) => onProgress?.(Math.min(1, (from + bytes) / blob.size)) },
    );
    const reached = offsetOf(piece);
    if (piece.status === 204 && reached !== null && reached > from) {
      offset = reached;
      tries = 0;
      continue;
    }
    if (signal?.aborted) return giveUp(CANCELLED);
    if (!worthAnotherTry(piece.status)) return giveUp(FAILED);
    const delay = RETRY_AFTER_MS[tries++];
    if (delay === undefined) return giveUp(FAILED);
    await wait(delay, signal);
    if (signal?.aborted) return giveUp(CANCELLED);
    // Part of the piece may have arrived before the connection went: carry on from where Storage is.
    const state = await send('HEAD', url, tus, null, { signal });
    const kept = offsetOf(state);
    if (state.status === 200 && kept !== null) offset = kept;
  }
  return { path: slot.path };
}

/**
 * Uploads a file to the user's own folder in a bucket, or to a listing's, dealership's or shop's folder
 * (reserve → signed slot → direct to Storage).
 * Small files go in one request, the same one supabase-js's `uploadToSignedUrl` sends; big ones go a
 * piece at a time. Returns the stored path, or a message to show.
 */
export async function uploadFile(
  to: Destination,
  blob: Blob,
  contentType: string,
  { onProgress, signal }: Options = {},
): Promise<Result> {
  const slot = await reserve(to, contentType);
  const bucket = typeof to === 'string' ? to : to.bucket;
  if ('error' in slot) return slot;
  if (signal?.aborted) return { error: CANCELLED };

  const key = clientEnv.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  const auth = { apikey: key, authorization: `Bearer ${key}` };
  if (blob.size > PIECE) {
    return uploadInPieces(bucket, slot, blob, contentType, auth, { onProgress, signal });
  }

  const url = new URL(
    `${clientEnv.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/upload/sign/${bucket}/${slot.path}`,
  );
  url.searchParams.set('token', slot.token);
  const form = new FormData();
  form.append('cacheControl', '3600');
  // Storage takes the type from the file part; some pickers leave a video's type empty.
  form.append('', blob.type === contentType ? blob : new Blob([blob], { type: contentType }));
  const sent = await send('PUT', url.href, { ...auth, 'x-upsert': 'false' }, form, {
    signal,
    onSent: (bytes) => onProgress?.(Math.min(1, bytes / blob.size)),
  });
  if (signal?.aborted) return { error: CANCELLED };
  return sent.status >= 200 && sent.status < 300 ? { path: slot.path } : { error: FAILED };
}

/** A photo from `prepareImage`. */
export const uploadImage = (to: Destination, image: PreparedImage) =>
  uploadFile(to, image.blob, image.contentType);
