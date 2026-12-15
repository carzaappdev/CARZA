import { NextResponse } from 'next/server';
import { z } from 'zod';
import { VEHICLE_MODEL } from '@carza/shared';
import { getUser } from '@/lib/auth';
import { FULL_EXPERIENCE } from '@/lib/stage';
import { createClient } from '@/lib/supabase/server';

/**
 * How long the link to a model's file works, and how long a browser may reuse the answer that carries
 * it. The link has to outlive the answer, or going back to the 3D view could follow one that has
 * stopped working. Both are minutes: a model that is taken back stops being handed out at once, and
 * stops opening soon after.
 */
const LINK_SECONDS = 10 * 60;
const REUSE_SECONDS = 5 * 60;

const notFound = () => new NextResponse('Not found', { status: 404 });

/**
 * A collection vehicle's 3D model file, for whoever is asking.
 *
 * The models are private files. This asks for the model as the person asking (signed in or not), so the
 * database decides: an approved model of a vehicle they can see, and for Carza's admins one that is
 * waiting or withdrawn too. Storage then signs a short link under the same rule, as the same person,
 * and this answers with that link. Anything else is a 404, which says nothing about what exists.
 *
 * Collections are part of the full app: where that is off, so is this.
 */
export async function GET(_request: Request, { params }: { params: Promise<{ modelId: string }> }) {
  const { modelId } = await params;
  if (!FULL_EXPERIENCE || !z.guid().safeParse(modelId).success) return notFound();

  // Verifies the session where there is one. Visitors may ask too: collections are public.
  await getUser();
  const supabase = await createClient();
  const { data: model, error } = await supabase
    .from('collection_vehicle_models')
    .select('storage_path')
    .eq('id', modelId)
    .maybeSingle();
  if (error) {
    console.error('vehicle model lookup failed', { code: error.code, modelId });
    return new NextResponse('Try again', { status: 500 });
  }
  if (!model) return notFound();

  const { data: link, error: linkError } = await supabase.storage
    .from(VEHICLE_MODEL.bucket)
    .createSignedUrl(model.storage_path, LINK_SECONDS);
  if (!link) {
    // The record is there and its file can't be signed for: worth knowing about.
    console.error('vehicle model file unavailable', { message: linkError?.message, modelId });
    return notFound();
  }

  return NextResponse.redirect(link.signedUrl, {
    status: 302,
    headers: { 'Cache-Control': `private, max-age=${REUSE_SECONDS}` },
  });
}
