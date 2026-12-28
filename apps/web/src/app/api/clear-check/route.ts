import { dangerouslyDeleteBySrcImage, dangerouslyDeleteByTag } from '@vercel/functions';
import { clientEnv } from '@/env/client';

// Temporary, on a test branch and the test site only: which ways of clearing resized copies work from
// inside a function there, and how the site's own picture address answers one.
const SITE = 'https://carza-staging-git-feat-collection-3d-models-carzaapp.vercel.app';

export const dynamic = 'force-dynamic';

async function ask(address: string, pragma: boolean) {
  const started = Date.now();
  const response = await fetch(`${SITE}/_next/image?${address}`, {
    cache: 'no-store',
    redirect: 'manual',
    headers: { accept: 'image/webp,*/*', ...(pragma && { pragma: 'no-cache' }) },
  });
  await response.arrayBuffer();
  return [
    response.status,
    response.headers.get('content-type'),
    response.headers.get('x-vercel-cache'),
    response.headers.get('age'),
    response.headers.get('x-vercel-id')?.slice(0, 12),
    Date.now() - started,
  ].join(' ');
}

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const what = searchParams.get('what');
  const names = searchParams.getAll('name');
  const started = Date.now();
  try {
    if (what === 'tag') await dangerouslyDeleteByTag(names);
    if (what === 'src') await dangerouslyDeleteBySrcImage(names);
    const answers =
      what === 'ask'
        ? await Promise.all(names.map((name) => ask(name, searchParams.has('pragma'))))
        : null;
    return Response.json({
      what,
      names,
      answers,
      site: clientEnv.NEXT_PUBLIC_SITE_URL,
      region: process.env.VERCEL_REGION,
      ms: Date.now() - started,
    });
  } catch (error) {
    return Response.json({ what, names, error: String(error) });
  }
}
