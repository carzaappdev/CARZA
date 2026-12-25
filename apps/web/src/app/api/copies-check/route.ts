import { createHash } from 'node:crypto';
import { dangerouslyDeleteBySrcImage } from '@vercel/functions';
import { clearImageCopies } from '@/lib/image-copies';

/** TEMPORARY, for the test site only, and never merged: clears the copies of one picture. */
export async function GET(request: Request) {
  const ask = new URL(request.url).searchParams;
  const key = createHash('sha256')
    .update(ask.get('key') ?? '')
    .digest('hex');
  if (
    // eslint-disable-next-line no-restricted-syntax -- temporary: never answers on the live app
    process.env.VERCEL_ENV === 'production' ||
    key !== '4c92025c8016dc1910d8ae78237fdd14ab03bae51f8831cca3dca7382083183e'
  )
    return new Response(null, { status: 404 });
  const file = ask.get('file') ?? '';
  const until = ask.get('until') ?? '';
  const started = Date.now();
  let result: unknown = 'nothing asked';
  try {
    if (/^[a-z-]+\/[0-9a-f-]{36}\/[0-9a-f-]{36}\.[a-z]+$/.test(file))
      result = await clearImageCopies([file]);
    if (/^\d{10}r?\.png$/.test(until)) {
      await dangerouslyDeleteBySrcImage(`/api/copies-check/${until}`);
      result = 'done';
    }
  } catch (error) {
    result = String(error);
  }
  const context = (globalThis as Record<symbol, unknown>)[Symbol.for('@vercel/request-context')] as
    { get?: () => { purge?: object } | undefined } | undefined;
  return Response.json({
    result,
    ms: Date.now() - started,
    purge: Object.keys(context?.get?.()?.purge ?? {}),
  });
}
