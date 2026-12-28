import { NextResponse, type NextRequest } from 'next/server';
import { clientEnv } from '@/env/client';
import { clearImageCopies, stillOpen } from '@/lib/image-copies';

// Temporary, for the test site only: runs what closes a removal request on made-up pictures.
export async function GET({ nextUrl: { searchParams } }: NextRequest) {
  const files = searchParams.getAll('file').map((file) => ({ file, since: searchParams.get('since') }));
  const given = searchParams.getAll('given');
  const start = Date.now();
  const cleared = searchParams.has('clear')
    ? await clearImageCopies(
        files.map(({ file }) => file),
        given,
      )
    : null;
  const between = Date.now();
  const open = await stillOpen(files);
  return NextResponse.json({
    site: clientEnv.NEXT_PUBLIC_SITE_URL,
    cleared,
    open,
    ms: { clear: between - start, look: Date.now() - between },
  });
}
