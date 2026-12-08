import 'server-only';
import { createHmac } from 'node:crypto';
import { headers } from 'next/headers';

/** A keyed hash of the caller's network address: enough to limit one sender, useless for anything else. */
export async function senderHash(key: string) {
  const h = await headers();
  // Vercel sets these itself; a client can't forge them.
  const ip =
    h.get('x-vercel-forwarded-for') ?? h.get('x-real-ip') ?? h.get('x-forwarded-for') ?? 'unknown';
  return createHmac('sha256', key)
    .update(ip.split(',')[0]?.trim() || 'unknown')
    .digest('hex');
}
