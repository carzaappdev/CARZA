import { createHash } from 'node:crypto';
import { invalidateBySrcImage } from '@vercel/functions';
import { clearImageCopies } from '@/lib/image-copies';
import { publicFileUrl } from '@/lib/storage';
import { createAdminClient } from '@/lib/supabase/admin';

/** Red and grey stripes. */
const PICTURE =
  'iVBORw0KGgoAAAANSUhEUgAAAUAAAADwCAIAAAD+Tyo8AAACM0lEQVR42u3dQQkAMAwEwUiohDzqX0Ol1cXBwcAoCOz3MrsXKDVOAAIGBAwIGAQMCBgQMCBgEDAgYEDAIGBAwICAAQGDgAEBAwIGBAwCBgQMCBgEDFQF/M4CpQQMAgYEDAgYBAwIGBAwIGAQMCBgQMAgYEDAgIABAYOAAQEDAgYEDAIGBAwIGAQMdAVsGht8ZgAEDAgYBAwIGBAwIGAQMCBgQMAgYEDAgIABAYOAAQEDAgYEDAIGBAwIGAQMCBjIBGwaG3xmAAQMCBgEDAgYEDAgYBAwIGBAwCBgQMCAgAEBg4ABAQMCBgQMAgYEDAgYBAwIGMgEbBobfGYABAwIGAQMCBgQMCBgEDAgYEDAIGBAwICAAQGDgAEBAwIGBAwCBgQMCBgEDAgYyARsGht8ZgAEDAgYBAwIGBAwIGAQMCBgQMAgYEDAgIABAYOAAQEDAgYEDAIGBAwIGAQMCBjIBGwaG3xmAAQMCBgEDAgYEDAgYBAwIGBAwCBgQMCAgAEBg4ABAQMCBgQMAgYEDAgYBAwIGMgEbBobfGYABAwIGAQMCBgQMCBgEDAgYEDAIGBAwICAAQGDgAEBAwIGBAwCBgQMCBgEDAgYyARsGht8ZgAEDAgYBAwIGBAwIGAQMCBgQMAgYEDAgIABAYOAAQEDAgYEDAIGBAwIGAQMCBjIBGwaG3xmAAQMCBgEDAgYEDAgYBAwIGBAwCBgQMCAgAEBg4ABAQMCBgQMAgYEDAgYBAwIGIj4xH1DqplI61EAAAAASUVORK5CYII=';

/** TEMPORARY, for the test site only, and never merged: one test picture, step by step. */
export async function GET(request: Request) {
  const ask = new URL(request.url).searchParams;
  const key = createHash('sha256')
    .update(ask.get('key') ?? '')
    .digest('hex');
  const n = ask.get('n') ?? '';
  if (
    // eslint-disable-next-line no-restricted-syntax -- temporary: never answers on the live app
    process.env.VERCEL_ENV === 'production' ||
    key !== '4c92025c8016dc1910d8ae78237fdd14ab03bae51f8831cca3dca7382083183e' ||
    !/^[a-z0-9]{1,12}$/.test(n)
  )
    return new Response(null, { status: 404 });
  const admin = createAdminClient();
  if (!admin) return Response.json({ error: 'no server key' });
  const path = `copies-check/${n}.png`;
  const file = `post-photos/${path}`;
  const photos = admin.storage.from('post-photos');
  const held = admin.storage.from('removed-content');
  const context = (globalThis as Record<symbol, unknown>)[Symbol.for('@vercel/request-context')] as
    { get?: () => { purge?: object } | undefined } | undefined;
  const steps: Record<string, () => Promise<unknown>> = {
    put: () =>
      photos.upload(path, Buffer.from(PICTURE, 'base64'), {
        contentType: 'image/png',
        cacheControl: '3600',
      }),
    drop: () => photos.remove([path]),
    hold: () => photos.move(path, `copies-check/${file}`, { destinationBucket: 'removed-content' }),
    soft: () => invalidateBySrcImage(publicFileUrl(file)),
    clear: () => clearImageCopies([file]),
    many: () =>
      clearImageCopies(Array.from({ length: 12 }, (_, i) => `post-photos/copies-check/x${i}.png`)),
    clean: async () => [await photos.remove([path]), await held.remove([`copies-check/${file}`])],
  };
  const started = Date.now();
  const result = await steps[ask.get('step') ?? '']?.().catch((error: unknown) => String(error));
  return Response.json({
    address: publicFileUrl(file),
    purge: Object.keys(context?.get?.()?.purge ?? {}),
    ms: Date.now() - started,
    result: result === undefined ? 'done' : result,
  });
}
