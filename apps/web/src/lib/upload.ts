import { clientEnv } from '@/env/client';
import type { PreparedImage } from '@/lib/images';

type Bucket = 'post-photos' | 'avatars' | 'reels';
type Result = { path: string } | { error: string };

const FAILED = 'The upload didn’t finish. Check your connection and try again.';

/** Gets a signed upload slot in the user's own folder (see app/api/uploads). */
async function reserve(bucket: Bucket, contentType: string) {
  const res = await fetch('/api/uploads', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ bucket, contentType }),
  }).catch(() => null);
  const body = (await res?.json().catch(() => null)) as
    { path: string; token: string } | { error: string } | null;
  if (!res?.ok || !body || 'error' in body)
    return { error: body && 'error' in body ? body.error : FAILED };
  return body;
}

/**
 * Uploads a file to the user's own folder in `bucket` (reserve → signed URL → direct to Storage).
 * Uses XHR rather than fetch because only XHR reports upload progress. Same request supabase-js's
 * `uploadToSignedUrl` sends. Returns the stored path, or a message to show.
 */
export async function uploadFile(
  bucket: Bucket,
  blob: Blob,
  contentType: string,
  { onProgress, signal }: { onProgress?: (fraction: number) => void; signal?: AbortSignal } = {},
): Promise<Result> {
  const slot = await reserve(bucket, contentType);
  if ('error' in slot) return slot;
  if (signal?.aborted) return { error: 'Upload cancelled.' };

  const key = clientEnv.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  const url = new URL(
    `${clientEnv.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/upload/sign/${bucket}/${slot.path}`,
  );
  url.searchParams.set('token', slot.token);
  const form = new FormData();
  form.append('cacheControl', '3600');
  // Storage takes the type from the file part; some pickers leave a video's type empty.
  form.append('', blob.type === contentType ? blob : new Blob([blob], { type: contentType }));

  return new Promise<Result>((resolve) => {
    const xhr = new XMLHttpRequest();
    xhr.open('PUT', url);
    xhr.setRequestHeader('apikey', key);
    xhr.setRequestHeader('authorization', `Bearer ${key}`);
    xhr.setRequestHeader('x-upsert', 'false');
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) onProgress?.(e.loaded / e.total);
    };
    xhr.onload = () =>
      resolve(xhr.status >= 200 && xhr.status < 300 ? { path: slot.path } : { error: FAILED });
    xhr.onerror = () => resolve({ error: FAILED });
    xhr.onabort = () => resolve({ error: 'Upload cancelled.' });
    signal?.addEventListener('abort', () => xhr.abort(), { once: true });
    xhr.send(form);
  });
}

/** A photo from `prepareImage`. */
export const uploadImage = (bucket: Bucket, image: PreparedImage) =>
  uploadFile(bucket, image.blob, image.contentType);
