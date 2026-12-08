import { NextResponse } from 'next/server';
import { toCsv } from '@carza/shared';
import { getUser, isAdmin } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

const PAGE = 1000;

/** Admins only: every waitlist signup as CSV, oldest first. Runs as the admin, so RLS applies too. */
export async function GET() {
  const user = await getUser();
  if (!user || !(await isAdmin())) return new NextResponse('Not found', { status: 404 });

  const supabase = await createClient();
  const rows: string[][] = [['id', 'email', 'first_name', 'source', 'signed_up_at']];
  // The API returns at most 1,000 rows per request, so page through.
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await supabase
      .from('waitlist_signups')
      .select('id, email, first_name, source, created_at')
      .order('created_at')
      .order('id')
      .range(from, from + PAGE - 1);
    if (error) {
      console.error('waitlist export failed', { code: error.code, userId: user.id });
      return new NextResponse('Couldn’t build the export. Try again.', { status: 500 });
    }
    rows.push(...data.map((r) => [r.id, r.email, r.first_name ?? '', r.source, r.created_at]));
    if (data.length < PAGE) break;
  }

  const date = new Date().toISOString().slice(0, 10);
  return new NextResponse(toCsv(rows), {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="carza-waitlist-${date}.csv"`,
      'Cache-Control': 'private, no-store',
    },
  });
}
