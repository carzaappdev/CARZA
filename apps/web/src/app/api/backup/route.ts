import { runBackup } from '@/lib/backup';

export const dynamic = 'force-dynamic';
export const maxDuration = 300;

/** Vercel calls this every night (vercel.json). It needs no secret: see `runBackup`. */
export async function GET() {
  await runBackup();
  return new Response(null, { status: 204 });
}
