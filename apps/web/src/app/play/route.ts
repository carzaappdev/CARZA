import { NextResponse } from 'next/server';
import { COASTAL_DRIVE_PAGE } from '@/lib/coastal-drive-page';

/** Coastal Drive, open to every visitor (no account or signup needed). Linked from the waitlist page. */
export function GET() {
  return new NextResponse(COASTAL_DRIVE_PAGE, {
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'public, max-age=0, must-revalidate',
      'X-Robots-Tag': 'noindex',
    },
  });
}
