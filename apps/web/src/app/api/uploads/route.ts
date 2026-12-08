import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import { LIMITS } from '@carza/shared';
import { getUser } from '@/lib/auth';
import { createAdminClient } from '@/lib/supabase/admin';
import { createClient } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

// The user's own folder: the target is always the signed-in user.
const OWN_BUCKETS = ['post-photos', 'avatars', 'reels'] as const;
// Someone else's folder (a listing, a dealership): the caller names it, and the database decides, as
// that user, whether they may write there. Nothing about the id is trusted here.
const TARGET_BUCKETS = ['listing-photos', 'dealership-logos', 'dealer-documents'] as const;
const DOCUMENT_TYPE = 'application/pdf';

const schema = z
  .object({
    bucket: z.enum([...OWN_BUCKETS, ...TARGET_BUCKETS]),
    contentType: z.enum([...LIMITS.imageMimeTypes, ...LIMITS.videoMimeTypes, DOCUMENT_TYPE]),
    targetId: z.guid().optional(),
  })
  // Videos only go to reels, PDFs only to dealer documents (the database enforces both too).
  .refine((v) => v.bucket === 'reels' || !v.contentType.startsWith('video/'))
  .refine((v) => v.bucket === 'dealer-documents' || v.contentType !== DOCUMENT_TYPE)
  .refine(
    (v) => (TARGET_BUCKETS as readonly string[]).includes(v.bucket) === (v.targetId !== undefined),
  );

const error = (message: string, status: number) =>
  NextResponse.json({ error: message }, { status });

/**
 * Reserves an upload slot (permission + rate limit checked by the database, as the user), then signs an
 * upload URL for exactly that path. The browser uploads with the token.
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
    p_target_id: parsed.data.targetId ?? user.id,
    p_content_type: parsed.data.contentType,
  });
  if (rpcError || !path) {
    if (rpcError?.code === 'CZ429')
      return error('You’ve uploaded a lot recently. Try again later.', 429);
    if (rpcError?.code === '42501') return error('You can’t upload here.', 403);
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
