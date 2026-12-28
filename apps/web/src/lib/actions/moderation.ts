'use server';

import { revalidatePath } from 'next/cache';
import {
  closeRemovalSchema,
  fail,
  imageAddressSchema,
  listingIdSchema,
  ok,
  resolveReportSchema,
  setCreatorSchema,
  setFeaturedSchema,
  setSuspendedSchema,
  setVerifiedSchema,
  takeDownSchema,
  type ActionResult,
  type TakedownTarget,
} from '@carza/shared';
import { getRemovalRequests, type TypedClient } from '@carza/db';
import { firstIssue } from '@/lib/action-helpers';
import { getUser, isAdmin } from '@/lib/auth';
import { dropFromBackup, putFilesBack } from '@/lib/backup';
import { clearImageCopies, stillOpen } from '@/lib/image-copies';
import { deleteListingPhotos } from '@/lib/listing-photos';
import { filesUnder } from '@/lib/stored-files';
import { createAdminClient } from '@/lib/supabase/admin';
import { createClient } from '@/lib/supabase/server';
import { addressOf, saidMinor, targetIn, targetsIn } from '@/lib/takedown';

/** The kinds of thing Carza deletes, as a report names them, and where each is kept. */
const TABLES = {
  post: 'posts',
  reel: 'reels',
  event: 'events',
  part_review: 'part_reviews',
} as const;
/** What Carza takes down: one of those, the pictures of a profile, or one file by itself. */
type Thing = { kind: keyof typeof TABLES; id: string } | TakedownTarget;

/** Whether a file is one that Carza took down, and keeps. */
const isHeld = (file: string) => file.startsWith('removed-content/');

/**
 * Its files, as "<bucket>/<path>", with the photos of everything said under it: deleting it deletes that
 * too. Of one that is down already, the files that Carza keeps of it. Null when nothing is there.
 */
async function filesOf(supabase: TypedClient, thing: Thing): Promise<string[] | null> {
  if (thing.kind === 'file') {
    const file = `${thing.bucket}/${thing.path}`;
    if (thing.bucket !== 'listing-photos') return [file];
    // Where `removeListing` keeps it, once Carza has taken the car down.
    const held = `${thing.path.split('/')[0]}/${file}`;
    const kept = await createAdminClient()?.storage.from('removed-content').exists(held);
    return kept?.data ? [file, `removed-content/${held}`] : [file];
  }
  const { data, error } = await supabase.rpc('files_of', {
    p_kind: thing.kind,
    p_id: thing.kind === 'profile' ? thing.username : thing.id,
  });
  if (error) throw error;
  return data;
}

/**
 * Deletes it (RLS lets admins), or takes the picture and the banner off a profile, which only the
 * server's own key can. A file by itself is down once `hold` has moved it.
 *
 * A delete reaches only the rows its caller can read, so each of these tables lets Carza's admins read
 * every row, whoever has blocked whom ("Carza reads every ..."). With that, a delete that finds nothing
 * means it was already gone.
 */
async function remove(supabase: TypedClient, thing: Thing) {
  if (thing.kind === 'file') return;
  const result =
    thing.kind === 'profile'
      ? await createAdminClient()
          ?.from('profiles')
          .update({ avatar_path: null, cover_path: null })
          .eq('username', thing.username)
      : await supabase.from(TABLES[thing.kind]).delete().eq('id', thing.id);
  if (result?.error) throw result.error;
}

/**
 * Moves the files of something Carza takes down out of the public bucket into the private one, under
 * the id of the report, the request or the car: out of anyone's reach, and kept in case they are
 * evidence. With the server's own key, because the files are in the member's folder and no session has a
 * right over them. Their resized copies go too, and what the backup has of them. Answers with the files
 * that are still in public (all of them where the key isn't configured) and whether the copies are gone.
 */
async function hold(id: string, files: string[]) {
  const admin = createAdminClient();
  if (!admin) return { left: files, cleared: false };
  const left: string[] = [];
  const move = async (file: string) => {
    const [bucket = ''] = file.split('/');
    const path = file.slice(bucket.length + 1);
    const from = admin.storage.from(bucket);
    const { error } = await from.move(path, `${id}/${file}`, {
      destinationBucket: 'removed-content',
    });
    if (!error) return;
    // One that isn't there anymore is out of reach too: an earlier try moved it. Not knowing counts as
    // still there.
    const { data: there } = await from.exists(path).catch(() => ({ data: true }));
    if (there) left.push(file);
  };
  // A few at a time: a long thread can have hundreds.
  for (let i = 0; i < files.length; i += 20) await Promise.all(files.slice(i, i + 20).map(move));
  const [cleared] = await Promise.all([clearImageCopies(files), dropFromBackup(files)]);
  return { left, cleared };
}

/**
 * Admins only. "remove" deletes the reported post, reel, event or part review and moves its photos
 * and video out of public reach (a thing taken down must not stay reachable by its address), then
 * resolves every open report on it; "dismiss" closes every open report on it.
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
    const thing = { kind: report.target_type as keyof typeof TABLES, id: report.target_id };
    try {
      const { left } = await hold(report.id, (await filesOf(supabase, thing)) ?? []);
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

/**
 * Admins only: what goes when the image a request is about (/image-removal) is taken down, as addresses
 * on Carza: what `address` is of, the replies under it that have photos, then every identical copy, each
 * with the whole post, reel, event or profile it is on. Nothing is taken down yet: the admin looks at each
 * first, since a copy can be on someone else's page, and not everything in a post is the image.
 */
export async function findImage(
  address: unknown,
): Promise<ActionResult<{ address: string; note: string }[]>> {
  const parsed = imageAddressSchema.safeParse(address);
  if (!parsed.success) return fail('VALIDATION', 'That request wasn’t valid.');
  const user = await getUser();
  if (!user) return fail('UNAUTHENTICATED', 'Sign in first.');
  if (!(await isAdmin())) return fail('FORBIDDEN', 'Only admins can do that.');

  const target = targetIn(parsed.data);
  if (!target) return fail('VALIDATION', 'That isn’t the address of something on Carza.');
  try {
    const files = await filesOf(await createClient(), target);
    const found = await createAdminClient()?.rpc('places_of_files', { p_files: files ?? [] });
    if (!found?.data) throw found?.error ?? new Error('No server key.');
    /** Each address, with what there is to say about it. */
    const places = new Map<string, string>();
    const held = files?.some(isHeld);
    // A file by itself is looked up for the page it is on, unless it is down already.
    const whole = files && target.kind !== 'file';
    if (whole || held)
      places.set(
        addressOf(target),
        held ? `down already, ${whole ? 'from a report' : 'with its car'}` : '',
      );
    for (const { place, copy } of found.data)
      if (!places.has(place))
        places.set(place, copy ? 'identical copy' : whole ? 'reply with a photo' : '');
    return places.size
      ? ok([...places].map(([place, note]) => ({ address: place, note })))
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
  if (!parsed.success) return fail('VALIDATION', 'That request wasn’t valid.');
  const user = await getUser();
  if (!user) return fail('UNAUTHENTICATED', 'Sign in first.');
  if (!(await isAdmin())) return fail('FORBIDDEN', 'Only admins can do that.');

  const { requestId, addresses } = parsed.data;
  const targets = addresses.map(targetIn).reverse();
  if (!targets.every((target) => target !== null))
    return fail('VALIDATION', 'That request wasn’t valid.');
  const supabase = await createClient();
  const { data: open } = await supabase
    .from('removal_requests')
    .select('id')
    .eq('id', requestId)
    .is('closed_at', null)
    .maybeSingle();
  if (!open) return fail('NOT_FOUND', 'That request isn’t open anymore.');

  try {
    const files = await Promise.all(targets.map((target) => filesOf(supabase, target)));
    // Once each: a reply's photos come with the post it is under, too.
    const { left, cleared } = await hold(requestId, [
      ...new Set(files.flatMap((some) => some ?? [])),
    ]);
    if (left.length) throw new Error('Files left in public.');
    for (const target of targets) await remove(supabase, target);
    return cleared
      ? ok(null)
      : fail(
          'INTERNAL',
          'It’s down, but smaller copies of it can still be opened. Closing the request clears them.',
        );
  } catch (error) {
    console.error('takeDownImage stopped', { requestId, error });
    return fail('INTERNAL', 'Not everything is down. Try again.');
  }
}

/**
 * Admins only: closes a request about an intimate image, with whether it was taken down and a note, and
 * deletes the files that were held for it. Not while the image may still open (`CONFLICT`): once a request
 * is closed, nobody comes back for it. Where the person shown was under 18, by the word of this request,
 * of another one about the same thing or of the admin, the files stay: that has to be reported, and kept
 * for the authorities.
 */
export async function closeRemovalRequest(input: unknown): Promise<ActionResult<null>> {
  const parsed = closeRemovalSchema.safeParse(input);
  if (!parsed.success) return fail('VALIDATION', firstIssue(parsed.error));
  const user = await getUser();
  if (!user) return fail('UNAUTHENTICATED', 'Sign in first.');
  if (!(await isAdmin())) return fail('FORBIDDEN', 'Only admins can do that.');
  const { requestId, takenDown, note } = parsed.data;
  const supabase = await createClient();

  try {
    const admin = createAdminClient();
    if (!admin) throw new Error('No server key.');
    const { data: request, error: unread } = await supabase
      .from('removal_requests')
      .select('location, minor')
      .eq('id', requestId)
      .is('closed_at', null)
      .maybeSingle();
    if (unread) throw unread;
    if (!request) return fail('NOT_FOUND', 'Someone closed that request already.');

    const targets = targetsIn(request.location);
    const [held, files] = await Promise.all([
      filesUnder(admin, 'removed-content', requestId),
      Promise.all(targets.map((target) => filesOf(supabase, target))),
    ]);
    // They left the backup when they were taken down, unless it couldn't be reached.
    if (!(await dropFromBackup(held.map(({ file }) => file))))
      throw new Error('Still in the backup.');
    // What Carza holds has to be down, and so does a picture that is named by its own address. Of a page
    // that is named the admin can leave up what isn't the image. But "It's down" with nothing taken down
    // is about all of it.
    const everything = takenDown && !held.length;
    const named = targets
      .flatMap((target, i) => {
        const its = files[i] ?? [];
        return everything || target.kind === 'file' ? its : its.filter(isHeld);
      })
      // Once each: a picture that was taken down for this request is among what is held.
      .filter((file) => !held.some((one) => one.file.endsWith(`/${file}`)));
    const down = [...held, ...named.map((file) => ({ file }))];
    await clearImageCopies(
      down.map(({ file }) => file),
      targets.flatMap((target) => (target.kind === 'file' && target.source) || []),
    );
    // "Not taken down" leaves a picture up. No copy may be left of one that was gone before.
    const open = (await stillOpen(down)).filter(
      ({ file, copy }) => takenDown || copy || isHeld(file),
    );
    if (open.length) {
      console.error('closeRemovalRequest: may still open', { requestId, open });
      return fail('CONFLICT', 'It may still open, so the request stays open.');
    }

    // Asked only now, because looking takes a while: someone can have said meanwhile how old they were.
    const requests = await getRemovalRequests(supabase);
    const minor = parsed.data.minor || saidMinor(request, [...requests.open, ...requests.closed]);
    // The image itself goes last: what is held says what to look for.
    if (!minor) {
      const { data: names, error } = await admin.rpc('held_for_removal', { p_id: requestId });
      if (error) throw error;
      if (names.length > held.length) throw new Error('More was taken down meanwhile.');
      // Nothing is held when nothing was taken down, and Storage refuses an empty list.
      if (names.length) {
        const deleted = await admin.storage.from('removed-content').remove(names);
        if (deleted.error) throw deleted.error;
      }
    }
    const { error } = await supabase.rpc('close_removal_request', {
      p_id: requestId,
      p_taken_down: takenDown,
      p_note: note,
      p_minor: minor,
    });
    if (error) throw error;
  } catch (error) {
    console.error('closeRemovalRequest failed', { requestId, userId: user.id, error });
    return fail('INTERNAL', 'Couldn’t close it. Try again.');
  }
  revalidatePath('/account/reports');
  return ok(null);
}

/** Admins only: puts back the photos, videos and 3D models that storage has lost, from the backup. */
export async function restoreFiles(): Promise<ActionResult<{ back: number; left: number }>> {
  const user = await getUser();
  if (!user) return fail('UNAUTHENTICATED', 'Sign in first.');
  if (!(await isAdmin())) return fail('FORBIDDEN', 'Only admins can do that.');
  try {
    return ok(await putFilesBack());
  } catch (error) {
    console.error('restoreFiles failed', { userId: user.id, error });
    return fail('INTERNAL', 'Couldn’t put them back. Try again.');
  }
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
 * the listing as a record). For a car that shouldn't be here; the seller can't bring it back. Carza keeps
 * its photos out of public reach, and moves them first: once the car is gone there is no second try.
 */
export async function removeListing(input: unknown): Promise<ActionResult<null>> {
  const parsed = listingIdSchema.safeParse(input);
  if (!parsed.success) return fail('VALIDATION', 'That request wasn’t valid.');
  const user = await getUser();
  if (!user) return fail('UNAUTHENTICATED', 'Sign in first.');
  if (!(await isAdmin())) return fail('FORBIDDEN', 'Only admins can do that.');
  const { listingId } = parsed.data;
  const supabase = await createClient();
  const { data: photos } = await supabase
    .from('listing_photos')
    .select('storage_path')
    .eq('listing_id', listingId);
  const files = photos?.map((photo) => `listing-photos/${photo.storage_path}`);
  const held = files && (await hold(listingId, files));
  if (!held || held.left.length) {
    console.error('removeListing: photos not held', { listingId, left: held?.left });
    return fail('INTERNAL', 'Couldn’t remove it. Try again.');
  }
  const { error } = await supabase.rpc('admin_remove_listing', { p_listing_id: listingId });
  if (error) {
    if (error.code === 'P0002') return fail('NOT_FOUND', 'That listing isn’t there anymore.');
    console.error('removeListing failed', { code: error.code, userId: user.id });
    return fail('INTERNAL', 'Couldn’t remove it. Try again.');
  }
  await deleteListingPhotos(listingId);
  revalidatePath('/account/listings', 'layout');
  return ok(null);
}
