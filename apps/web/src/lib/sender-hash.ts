import 'server-only';
import { createHmac } from 'node:crypto';
import { headers } from 'next/headers';

/**
 * A keyed hash of the caller's network address: enough to limit one sender, useless for anything else.
 * `purpose` makes the hash particular to one use, so rows kept for different things can't be matched to
 * each other through it. The waitlist's own hashes have none.
 */
export async function senderHash(key: string, purpose = '') {
  const h = await headers();
  // On Vercel the platform sets these itself and a client can't forge them. Anywhere else they are
  // whatever the client sends, and without one every caller is the same "unknown" sender.
  const ip =
    h.get('x-vercel-forwarded-for') ?? h.get('x-real-ip') ?? h.get('x-forwarded-for') ?? 'unknown';
  return createHmac('sha256', key)
    .update(purpose + (ip.split(',')[0]?.trim() || 'unknown'))
    .digest('hex');
}
