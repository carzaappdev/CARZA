import { NextResponse, type NextRequest } from 'next/server';
import { fail, ok, waitlistSchema, type ActionResult, type WaitlistResult } from '@carza/shared';
import { serverEnv } from '@/env/server';
import { sendWaitlistConfirmation } from '@/lib/email';
import { newPlayPass, playPassId } from '@/lib/play-pass';
import { createAdminClient } from '@/lib/supabase/admin';
import { senderHash } from '@/lib/sender-hash';

export const dynamic = 'force-dynamic';

const reply = (body: ActionResult<WaitlistResult>, status: number) =>
  NextResponse.json(body, { status, headers: { 'Cache-Control': 'private, no-store' } });

/** Only this site's own pages may post here, so other sites can't sign people up behind their back. */
function sameOrigin(request: NextRequest) {
  const site = request.headers.get('sec-fetch-site');
  if (site) return site === 'same-origin';
  const origin = request.headers.get('origin');
  return !origin || new URL(origin).host === request.headers.get('host');
}

/**
 * Joins the founding member waitlist. Deliberately open without an account (that's the point of a
 * waitlist), so there is no user to verify: the input is validated here and in the database, and the
 * insert goes through join_waitlist with the secret key because its limit (10 new signups an hour per
 * sender) is keyed on the sender's network address, which only the server knows. Nobody but admins can
 * read the list (RLS). New signups get a confirmation email when Resend is configured.
 */
export async function POST(request: NextRequest) {
  if (!sameOrigin(request)) return reply(fail('FORBIDDEN', 'Not allowed.'), 403);

  let input: unknown;
  try {
    input = await request.json();
  } catch {
    return reply(fail('VALIDATION', 'Enter a valid email address.'), 400);
  }
  const parsed = waitlistSchema.safeParse(input);
  if (!parsed.success) {
    return reply(
      fail(
        'VALIDATION',
        'Enter a valid email address.',
        parsed.error.flatten().fieldErrors as Record<string, string[]>,
      ),
      400,
    );
  }

  const admin = createAdminClient();
  const key = serverEnv.SUPABASE_SECRET_KEY;
  if (!admin || !key) {
    console.error('waitlist: SUPABASE_SECRET_KEY is not configured');
    return reply(fail('INTERNAL', 'Something went wrong on our side. Please try again.'), 500);
  }

  const { data, error } = await admin.rpc('join_waitlist', {
    p_email: parsed.data.email,
    p_first_name: parsed.data.firstName ?? '',
    p_source: 'coming-soon',
    p_sender_hash: await senderHash(key),
  });
  if (error?.code === 'CZ429') {
    return reply(
      fail('RATE_LIMITED', 'Too many signups from this network. Please try again in an hour.'),
      429,
    );
  }
  // 23514: the database's own email check disagreed with ours. Still the visitor's input to fix.
  if (error?.code === '23514') {
    return reply(fail('VALIDATION', 'Enter a valid email address.'), 400);
  }
  if (error || (data !== 'joined' && data !== 'exists')) {
    console.error('waitlist: join failed', { code: error?.code });
    return reply(fail('INTERNAL', 'Something went wrong on our side. Please try again.'), 500);
  }
  // The email is on the list (just saved, or saved before): this browser may play Coastal Drive. The pass
  // only unlocks the game, so a repeat signup earns one too; nothing is revealed beyond "already on it".
  // A browser that already holds a valid pass keeps its id: that id is the player on the game's Top 10.
  const pass = newPlayPass(await playPassId());
  // The signup is saved; the email is best effort and never undoes it. Repeats get no second email.
  const emailed =
    data === 'joined'
      ? await sendWaitlistConfirmation(parsed.data.email, parsed.data.firstName)
      : false;
  const res = reply(
    ok({ status: data, emailed, play: Boolean(pass) }),
    data === 'joined' ? 201 : 200,
  );
  if (pass) res.cookies.set(pass.name, pass.value, pass.options);
  return res;
}
