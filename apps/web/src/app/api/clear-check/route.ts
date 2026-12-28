import { NextResponse, type NextRequest } from 'next/server';
import { clientEnv } from '@/env/client';
import { clearImageCopies, copiesLeft } from '@/lib/image-copies';

// Temporary, for the test site only: runs what closes a removal request on made-up pictures.
export async function GET({ nextUrl: { searchParams } }: NextRequest) {
  const files = searchParams.getAll('file');
  const given = searchParams.get('given') ?? undefined;
  const start = Date.now();
  const cleared = searchParams.has('clear') ? await clearImageCopies(files, given) : null;
  const between = Date.now();
  const left = await copiesLeft(files, given);
  return NextResponse.json({
    site: clientEnv.NEXT_PUBLIC_SITE_URL,
    cleared,
    left,
    ms: { clear: between - start, look: Date.now() - between },
  });
}
