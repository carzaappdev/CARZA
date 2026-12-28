import { publicFileUrl } from '@/lib/storage';

// Temporary, on the test branch: a public picture under the app's own address, with a tag on it.
type Params = { params: Promise<{ bucket: string; folder: string; name: string }> };

export async function GET(_request: Request, { params }: Params) {
  const { bucket, folder, name } = await params;
  const file = `${bucket}/${folder}/${name}`;
  const picture = await fetch(publicFileUrl(file), { cache: 'no-store' });
  return new Response(picture.body, {
    status: picture.status,
    headers: {
      'content-type': picture.headers.get('content-type') ?? 'application/octet-stream',
      'cache-control': 'public, max-age=0, must-revalidate',
      'vercel-cache-tag': `route/${file}`,
    },
  });
}
