'use server';

import { revalidatePath } from 'next/cache';
import {
  closeRemovalSchema,
  fail,
  imageAddressSchema,
  listingIdSchema,
  ok,
  postPhotoPaths,
  resolveReportSchema,
  setCreatorSchema,
  setFeaturedSchema,
  setSuspendedSchema,
  setVerifiedSchema,
  takeDownSchema,
  type ActionResult,
  type TakedownTarget,
} from '@carza/shared';
import type { TypedClient } from '@carza/db';
import { firstIssue } from '@/lib/action-helpers';
import { getUser, isAdmin } from '@/lib/auth';
import type { PublicBucket } from '@/lib/storage';
import { createAdminClient } from '@/lib/supabase/admin';
import { createClient } from '@/lib/supabase/server';
import { addressOf, targetIn } from '@/lib/takedown';

/** A picture or a video in one of the public buckets. */
type PublicFile = { bucket: string; path: string };
const filesIn = (bucket: PublicBucket, paths: (string | null | undefined)[]): PublicFile[] =>
  paths.flatMap((path) => (path ? { bucket, path } : []));

/** The kinds of thing Carza takes down, as a report names them, and where each is kept. */
const TABLES = {
  post: 'posts',
  reel: 'reels',
  event: 'events',
  part_review: 'part_reviews',
} as const;
type Thing = { kind: keyof typeof TABLES; id: string };

/** The files of a post, a reel or an event (a part review is only words), or null when it is gone. */
async function filesOf(supabase: TypedClient, { kind, id }: Thing) {
  if (kind === 'part_review') return [];
  const { data, error } =
    kind === 'post'
      ? await supabase.from('posts').select('photos').eq('id', id).maybeSingle()
      : kind === 'reel'
        ? await supabase.from('reels').select('video_path, poster_path').eq('id', id).maybeSingle()
        : await supabase.from('events').select('cover_path').eq('id', id).maybeSingle();
  if (error) throw error;
  if (!data) return null;
  if ('photos' in data) return filesIn('post-photos', postPhotoPaths(data.photos));
  if ('cover_path' in data) return filesIn('post-photos', [data.cover_path]);
  return filesIn('reels', [data.video_path, data.poster_path]);
}

/**
 * Deletes it (RLS lets admins). A delete reaches only the rows its caller can read, so each of these
 * tables lets Carza's admins read every row, whoever has blocked whom ("Carza reads every ..."). With
 * that, a delete that finds nothing means it was already gone.
 */
async function remove(supabase: TypedClient, { kind, id }: Thing) {
  const { error } = await supabase.from(TABLES[kind]).delete().eq('id', id);
  if (error) throw error;
}

/**
 * Moves the files of something Carza takes down out of the public bucket into the private one, under
 * the id of the report or the request: out of anyone's reach, and kept in case they are evidence. With
 * the server's own key, because the files are in the member's folder and no session has a right over
 * them. Answers with the files that are still in public (all of them where the key isn't configured).
 */
async function hold(id: string, files: PublicFile[]) {
  const admin = createAdminClient();
  if (!admin) return files;
  const left = await Promise.all(
    files.map(async (file) => {
      const from = admin.storage.from(file.bucket);
      const { error } = await from.move(file.path, `${id}/${file.bucket}/${file.path}`, {
        destinationBucket: 'removed-content',
      });
      if (!error) return null;
      // One that isn't there anymore is out of reach too: an earlier try moved it. Not knowing counts as
      // still there.
      const { data: there } = await from.exists(file.path).catch(() => ({ data: true }));
      return there ? file : null;
    }),
  );
  return left.filter((file) => file !== null);
}

/**
 * Admins only. "remove" deletes the reported post, reel, event or part review and moves its photos
 * and video out of public reach (a thing taken down must not stay reachable by its address), then
 * resolves every open report on it; "dismiss" closes every open report on it. (Replies and comments that go with a
 * removed post, reel or event are other members' posts: their own photos are not moved.)
 */
export async function resolveReport(input: unknown): Promise<ActionResult<null>> {
  const parsed = resolveReportSchema.safeParse(input);
  if (!parsed.success) return fail('VALIDATION', 'That request wasn’t valid.');
  const user = await getUser();
  if (!user) return fail('UNAUTHENTICATED', 'Sign in first.');
  if (!(await isAdmin())) return fail('FORBIDDEN', 'Only admins can do that.');

  const supabase = await createClient();
  const { data: report, error: readError } = await supabase
    .from('reports')
    .select('id, target_type, target_id')
    .eq('id', parsed.data.reportId)
    .maybeSingle();
  if (readError || !report) return fail('NOT_FOUND', 'That report is gone.');

  // A decision covers every open report on the same thing, so duplicates don't linger in the queue.
  if (parsed.data.decision === 'remove' && report.target_type in TABLES) {
    const thing = { kind: report.target_type as Thing['kind'], id: report.target_id };
    try {
      const left = await hold(report.id, (await filesOf(supabase, thing)) ?? []);
      // The thing itself goes down either way. A file still in public is worth a line that says which
      // (a path is ids only), so someone can move it by hand.
      if (left.length)
        console.error('resolveReport: files left in public', { reportId: report.id, files: left });
      await remove(supabase, thing);
    } catch (error) {
      console.error('resolveReport failed', { reportId: report.id, error });
      return fail('INTERNAL', 'Couldn’t remove it. Try again.');
    }
  }
  const { error } = await supabase
    .from('reports')
    .update({
      status: parsed.data.decision === 'remove' ? 'resolved' : 'dismissed',
      resolved_by: user.id,
      resolved_at: new Date().toISOString(),
    })
    .eq('target_type', report.target_type)
    .eq('target_id', report.target_id)
    .in('status', ['open', 'reviewing']);
  if (error) return fail('INTERNAL', 'Couldn’t update the report.');
  revalidatePath('/account/reports');
  return ok(null);
}

/** The files of what an address is of, like `filesOf`: also of a profile, or one file by itself. */
async function filesAt(supabase: TypedClient, target: TakedownTarget) {
  if (target.kind === 'file') return [target];
  if (target.kind !== 'profile') return filesOf(supabase, target);
  const { data, error } = await supabase
    .from('profiles')
    .select('avatar_path, cover_path')
    .eq('username', target.username)
    .maybeSingle();
  if (error) throw error;
  const files = filesIn('avatars', [data?.avatar_path, data?.cover_path]);
  return files.length ? files : null;
}

/**
 * Admins only: what goes when the image a request is about (/image-removal) is taken down, as addresses
 * on Carza: what `address` is of, then every identical copy, each with the whole post, reel, event or
 * profile it is on. Nothing is taken down yet: the admin looks at each first, since a copy can be on
 * someone else's page, and not everything in a post is the image.
 */
export async function findImage(address: unknown): Promise<ActionResult<string[]>> {
  const parsed = imageAddressSchema.safeParse(address);
  if (!parsed.success) return fail('VALIDATION', 'That request wasn’t valid.');
  const user = await getUser();
  if (!user) return fail('UNAUTHENTICATED', 'Sign in first.');
  if (!(await isAdmin())) return fail('FORBIDDEN', 'Only admins can do that.');

  const target = targetIn(parsed.data);
  if (!target) return fail('VALIDATION', 'That isn’t the address of something on Carza.');
  try {
    const files = await filesAt(await createClient(), target);
    const found = await createAdminClient()?.rpc('places_of_files', {
      p_files: (files ?? []).map(({ bucket, path }) => `${bucket}/${path}`),
    });
    if (!found?.data) throw found?.error ?? new Error('No server key.');
    const itself = files && target.kind !== 'file' ? [addressOf(target)] : [];
    const places = [...new Set([...itself, ...found.data])];
    return places.length
      ? ok(places)
      : fail('NOT_FOUND', 'Nothing is there. It may be down already.');
  } catch (error) {
    console.error('findImage failed', { userId: user.id, kind: target.kind, error });
    return fail('INTERNAL', 'Couldn’t look it up. Try again.');
  }
}

/**
 * Admins only: takes down what `findImage` answered, as far as the admin kept it. Every file leaves
 * public reach before anything is deleted (a post takes the replies to it along, and then nobody would
 * know what theirs were), and what was asked about goes last: when something fails, looking up the same
 * address again still finds the rest. The request stays open: there may be more to take down.
 */
export async function takeDownImage(input: unknown): Promise<ActionResult<null>> {
  const parsed = takeDownSchema.safeParse(input);
  const targets = parsed.data?.addresses.map(targetIn);
  if (!parsed.success || !targets?.every((target) => target !== null))
    return fail('VALIDATION', 'That request wasn’t valid.');
  const user = await getUser();
  if (!user) return fail('UNAUTHENTICATED', 'Sign in first.');
  if (!(await isAdmin())) return fail('FORBIDDEN', 'Only admins can do that.');

  const { requestId } = parsed.data;
  const supabase = await createClient();
  const { data: open } = await supabase
    .from('removal_requests')
    .select('id')
    .eq('id', requestId)
    .is('closed_at', null)
    .maybeSingle();
  if (!open) return fail('NOT_FOUND', 'That request isn’t open anymore.');

  targets.reverse();
  try {
    const files = await Promise.all(targets.map((target) => filesAt(supabase, target)));
    for (const some of files)
      if ((await hold(requestId, some ?? [])).length) throw new Error('Files left in public.');
    for (const target of targets) {
      if (target.kind === 'profile') await clearPictures(target.username);
      else if (target.kind !== 'file') await remove(supabase, target);
    }
    return ok(null);
  } catch (error) {
    console.error('takeDownImage stopped', { requestId, error });
    return fail('INTERNAL', 'Not everything is down. Try again.');
  }
}

/** Takes the picture and the banner off someone's profile: only the server's own key can. */
async function clearPictures(username: string) {
  const cleared = await createAdminClient()
    ?.from('profiles')
    .update({ avatar_path: null, cover_path: null })
    .eq('username', username);
  if (cleared?.error) throw cleared.error;
}

/**
 * Admins only: closes a request about an intimate image, with whether it was taken down and a note, and
 * deletes the files that were held for it. Where the person shown was under 18, by the request's word or
 * the admin's, they stay: that has to be reported, and kept for the authorities.
 */
export async function closeRemovalRequest(input: unknown): Promise<ActionResult<null>> {
  const parsed = closeRemovalSchema.safeParse(input);
  if (!parsed.success) return fail('VALIDATION', firstIssue(parsed.error));
  const user = await getUser();
  if (!user) return fail('UNAUTHENTICATED', 'Sign in first.');
  if (!(await isAdmin())) return fail('FORBIDDEN', 'Only admins can do that.');
  const { requestId, takenDown, minor, note } = parsed.data;
  // First the image itself: once a request is closed, nobody comes back for it.
  if (!minor) {
    const admin = createAdminClient();
    const held = await admin?.rpc('held_for_removal', { p_id: requestId });
    const deleted = held?.data?.length
      ? await admin?.storage.from('removed-content').remove(held.data)
      : null;
    if (!held?.data || deleted?.error) {
      console.error('closeRemovalRequest: files not deleted', { requestId });
      return fail('INTERNAL', 'Couldn’t close it. Try again.');
    }
  }
  const { error } = await (
    await createClient()
  ).rpc('close_removal_request', {
    p_id: requestId,
    p_taken_down: takenDown,
    p_note: note,
    p_minor: minor,
  });
  if (error) {
    if (error.code === 'P0002') return fail('NOT_FOUND', 'Someone closed that request already.');
    console.error('closeRemovalRequest failed', { code: error.code, userId: user.id });
    return fail('INTERNAL', 'Couldn’t close it. Try again.');
  }
  revalidatePath('/account/reports');
  return ok(null);
}

/** Admins only: feature someone in "who to follow" (the database checks the role too). */
export async function setFeatured(input: unknown): Promise<ActionResult<{ featured: boolean }>> {
  const parsed = setFeaturedSchema.safeParse(input);
  if (!parsed.success) return fail('VALIDATION', 'That request wasn’t valid.');
  const user = await getUser();
  if (!user) return fail('UNAUTHENTICATED', 'Sign in first.');
  if (!(await isAdmin())) return fail('FORBIDDEN', 'Only admins can do that.');
  const { userId, featured } = parsed.data;
  const { error } = await (
    await createClient()
  ).rpc('set_featured', {
    p_user_id: userId,
    p_featured: featured,
  });
  if (error) {
    console.error('setFeatured failed', { code: error.code, userId: user.id });
    return fail('INTERNAL', 'Couldn’t update. Try again.');
  }
  revalidatePath('/u/[username]', 'page');
  return ok({ featured });
}

/**
 * Admins only: approve someone as a Carza Creator, or take that back (the database checks the role too).
 * Creators show Collections where everyone else shows My Garage.
 */
export async function setCreator(input: unknown): Promise<ActionResult<{ creator: boolean }>> {
  const parsed = setCreatorSchema.safeParse(input);
  if (!parsed.success) return fail('VALIDATION', 'That request wasn’t valid.');
  const user = await getUser();
  if (!user) return fail('UNAUTHENTICATED', 'Sign in first.');
  if (!(await isAdmin())) return fail('FORBIDDEN', 'Only admins can do that.');
  const { userId, creator } = parsed.data;
  const { error } = await (
    await createClient()
  ).rpc('set_creator', {
    p_user_id: userId,
    p_creator: creator,
  });
  if (error) {
    console.error('setCreator failed', { code: error.code, userId: user.id });
    return fail('INTERNAL', 'Couldn’t update. Try again.');
  }
  revalidatePath('/u/[username]', 'page');
  return ok({ creator });
}

/**
 * Admins only: give a member the verified badge (the blue check on their picture), or take it back.
 * The database checks the role too. Nobody can apply for one: this is the only way to get it.
 */
export async function setVerified(input: unknown): Promise<ActionResult<{ verified: boolean }>> {
  const parsed = setVerifiedSchema.safeParse(input);
  if (!parsed.success) return fail('VALIDATION', 'That request wasn’t valid.');
  const user = await getUser();
  if (!user) return fail('UNAUTHENTICATED', 'Sign in first.');
  if (!(await isAdmin())) return fail('FORBIDDEN', 'Only admins can do that.');
  const { userId, verified } = parsed.data;
  const { error } = await (
    await createClient()
  ).rpc('set_verified', {
    p_user_id: userId,
    p_verified: verified,
  });
  if (error) {
    console.error('setVerified failed', { code: error.code, userId: user.id });
    return fail('INTERNAL', 'Couldn’t update. Try again.');
  }
  // Their picture is on every screen, not only their profile.
  revalidatePath('/', 'layout');
  return ok({ verified });
}

/**
 * Admins only: suspend a member, or lift it. They are signed out everywhere and can't sign in, and only
 * Carza's admins still see them and what they made. The database does all of it, and checks the role
 * too.
 */
export async function setSuspended(input: unknown): Promise<ActionResult<null>> {
  const parsed = setSuspendedSchema.safeParse(input);
  if (!parsed.success) return fail('VALIDATION', 'That request wasn’t valid.');
  const user = await getUser();
  if (!user) return fail('UNAUTHENTICATED', 'Sign in first.');
  if (!(await isAdmin())) return fail('FORBIDDEN', 'Only admins can do that.');
  const { userId, reason } = parsed.data;
  const supabase = await createClient();
  const { error } = reason
    ? await supabase.rpc('suspend_member', { p_user_id: userId, p_reason: reason })
    : await supabase.rpc('lift_suspension', { p_user_id: userId });
  if (error) {
    // P0001: what the database says is for the admin to read (Carza's own accounts can't be suspended).
    if (error.code === 'P0001') return fail('FORBIDDEN', error.message);
    console.error('setSuspended failed', { code: error.code, userId: user.id });
    return fail('INTERNAL', 'Couldn’t update. Try again.');
  }
  // They, and what they made, are on every screen, not only their profile.
  revalidatePath('/', 'layout');
  return ok(null);
}

/**
 * Admins only: take a member's car off Carza for good (the database checks the role too, and keeps
 * the listing as a record). For a car that shouldn't be here; the seller can't bring it back.
 */
export async function removeListing(input: unknown): Promise<ActionResult<null>> {
  const parsed = listingIdSchema.safeParse(input);
  if (!parsed.success) return fail('VALIDATION', 'That request wasn’t valid.');
  const user = await getUser();
  if (!user) return fail('UNAUTHENTICATED', 'Sign in first.');
  if (!(await isAdmin())) return fail('FORBIDDEN', 'Only admins can do that.');
  const { error } = await (
    await createClient()
  ).rpc('admin_remove_listing', { p_listing_id: parsed.data.listingId });
  if (error) {
    if (error.code === 'P0002') return fail('NOT_FOUND', 'That listing isn’t there anymore.');
    console.error('removeListing failed', { code: error.code, userId: user.id });
    return fail('INTERNAL', 'Couldn’t remove it. Try again.');
  }
  revalidatePath('/account/listings', 'layout');
  return ok(null);
}
