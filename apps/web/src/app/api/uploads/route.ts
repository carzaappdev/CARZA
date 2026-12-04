import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import { LIMITS } from '@carza/shared';
import { getUser } from '@/lib/auth';
import { createAdminClient } from '@/lib/supabase/admin';
import { createClient } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

const schema = z
  .object({
    bucket: z.enum(['post-photos', 'avatars', 'reels']),
    contentType: z.enum([...LIMITS.imageMimeTypes, ...LIMITS.videoMimeTypes]),
  })
  // Videos only go to reels (the database enforces this too).
  .refine((v) => v.bucket === 'reels' || !v.contentType.startsWith('video/'));

const error = (message: string, status: number) =>
  NextResponse.json({ error: message }, { status });

/**
 * Reserves an upload slot in the user's own folder (permission + rate limit checked by the database, as
 * the user), then signs an upload URL for exactly that path. The browser uploads with the token.
 *
 * A Route Handler, not a Server Action: Next.js runs a page's Server Actions one at a time, so four
 * photos would wait on each other here. Requiring a JSON body means another site can't post to it
 * without a CORS preflight, which this route doesn't answer.
 */
export async function POST(request: NextRequest) {
  if (!request.headers.get('content-type')?.startsWith('application/json'))
    return error('Unsupported request.', 415);
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return error('That file type isn’t supported.', 400);
  const user = await getUser();
  if (!user) return error('Sign in to upload.', 401);

  const admin = createAdminClient();
  if (!admin) {
    console.error('reserveUpload: SUPABASE_SECRET_KEY is not configured');
    return error('Uploads aren’t switched on yet.', 503);
  }

  const supabase = await createClient();
  const { data: path, error: rpcError } = await supabase.rpc('reserve_upload', {
    p_bucket: parsed.data.bucket,
    p_target_id: user.id,
    p_content_type: parsed.data.contentType,
  });
  if (rpcError || !path) {
    if (rpcError?.code === 'CZ429')
      return error('You’ve uploaded a lot recently. Try again later.', 429);
    console.error('reserve_upload failed', { code: rpcError?.code, userId: user.id });
    return error('Couldn’t start the upload. Try again.', 500);
  }

  const signed = await admin.storage.from(parsed.data.bucket).createSignedUploadUrl(path);
  if (signed.error) {
    console.error('createSignedUploadUrl failed', { userId: user.id });
    return error('Couldn’t start the upload. Try again.', 500);
  }
  return NextResponse.json({ path, token: signed.data.token });
}
