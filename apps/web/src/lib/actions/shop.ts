'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { getMyBusinesses, type Enums, type TypedClient } from '@carza/db';
import {
  LIMITS,
  PARTS_DRAFT_KEY,
  SERVICE_DRAFT_KEY,
  SHOP_KINDS,
  addPartPhotosSchema,
  addPortfolioPhotosSchema,
  addPortfolioVideoSchema,
  applicationFromDraft,
  fail,
  hasOpenApplicationFor,
  isAddedShop,
  isSameSite,
  messageServiceShopSchema,
  ok,
  partOfferSchema,
  partPhotoSchema,
  partsAdditionSchema,
  partsApplicationSchema,
  partsApplicationUpdateSchema,
  partsShopSchema,
  pauseShopSchema,
  portfolioItemSchema,
  removePartOfferSchema,
  reorderPartPhotosSchema,
  reorderPortfolioSchema,
  reviewShopApplicationSchema,
  serviceAdditionSchema,
  serviceApplicationSchema,
  serviceApplicationUpdateSchema,
  serviceListingSchema,
  siteLabel,
  type ActionResult,
  type ShopKind,
} from '@carza/shared';
import { firstIssue, refreshDealer } from '@/lib/action-helpers';
import { getPartsMembership, getServiceMembership, getUser, isAdmin } from '@/lib/auth';
import { dropFromBackup } from '@/lib/backup';
import { savedDraft } from '@/lib/dealer-application';
import { clearImageCopies } from '@/lib/image-copies';
import {
  partsAdditionArgs,
  partsApplicationArgs,
  serviceAdditionArgs,
  serviceApplicationArgs,
} from '@/lib/shop-application';
import { createClient } from '@/lib/supabase/server';

// ---------------------------------------------------------------------------
// Applying
// ---------------------------------------------------------------------------

type DbError = { code: string; message: string };

/** What sending an application came to. `zip`: a ZIP code we don't know. `error`: the database's no. */
type Sent = { id: string } | { invalid: string } | { zip: true } | { error: DbError };

type Send = (supabase: TypedClient, input: unknown) => Promise<Sent>;

/** One kind of shop's application: where its draft is kept, its pages, and how it is checked and sent. */
type Applying = {
  draftKey: string;
  area: string;
  /** As a new business: apply, and correct that application. */
  submit: Send;
  update: Send;
  /** For a shop added to a business that exists: the same two. They ask nothing about the business. */
  add: Send;
  updateAdded: Send;
};

/** What a database function answered, or null for a ZIP code we don't know (the args builders say so). */
type Answer = Promise<{ data?: unknown; error: DbError | null } | null>;

/** Ties a kind's schemas to its database functions, so the actions below are written once. */
function applying<A, C, D>(kind: {
  draftKey: string;
  area: string;
  application: z.ZodType<A>;
  correction: z.ZodType<C>;
  addition: z.ZodType<D>;
  submit: (supabase: TypedClient, data: A) => Answer;
  update: (supabase: TypedClient, data: C) => Answer;
  add: (supabase: TypedClient, data: D) => Answer;
  updateAdded: (supabase: TypedClient, data: D) => Answer;
}): Applying {
  const checked =
    <T>(schema: z.ZodType<T>, send: (supabase: TypedClient, data: T) => Answer): Send =>
    async (supabase, input) => {
      const parsed = schema.safeParse(input);
      if (!parsed.success) return { invalid: firstIssue(parsed.error) };
      const sent = await send(supabase, parsed.data);
      if (!sent) return { zip: true };
      return sent.error ? { error: sent.error } : { id: String(sent.data ?? '') };
    };
  return {
    draftKey: kind.draftKey,
    area: kind.area,
    submit: checked(kind.application, kind.submit),
    update: checked(kind.correction, kind.update),
    add: checked(kind.addition, kind.add),
    updateAdded: checked(kind.addition, kind.updateAdded),
  };
}

const APPLYING: Record<ShopKind, Applying> = {
  service: applying({
    draftKey: SERVICE_DRAFT_KEY,
    area: '/service-shop',
    application: serviceApplicationSchema,
    correction: serviceApplicationUpdateSchema,
    submit: async (supabase, d) => {
      const args = await serviceApplicationArgs(supabase, d);
      return args && (await supabase.rpc('submit_service_application', args));
    },
    update: async (supabase, d) => {
      const args = await serviceApplicationArgs(supabase, d);
      return (
        args &&
        (await supabase.rpc('update_service_application', {
          p_dealership_id: d.dealershipId,
          ...args,
          p_note: d.note,
        }))
      );
    },
    addition: serviceAdditionSchema,
    add: async (supabase, d) => {
      const args = await serviceAdditionArgs(supabase, d);
      return args && (await supabase.rpc('add_service_shop', args));
    },
    updateAdded: async (supabase, d) => {
      const args = await serviceAdditionArgs(supabase, d);
      return args && (await supabase.rpc('update_added_service_shop', { ...args, p_note: d.note }));
    },
  }),
  parts: applying({
    draftKey: PARTS_DRAFT_KEY,
    area: '/parts-shop',
    application: partsApplicationSchema,
    correction: partsApplicationUpdateSchema,
    submit: async (supabase, d) => {
      const args = await partsApplicationArgs(supabase, d);
      return args && (await supabase.rpc('submit_parts_application', args));
    },
    update: async (supabase, d) => {
      const args = await partsApplicationArgs(supabase, d);
      return (
        args &&
        (await supabase.rpc('update_parts_application', {
          p_dealership_id: d.dealershipId,
          ...args,
          p_note: d.note,
        }))
      );
    },
    addition: partsAdditionSchema,
    add: async (supabase, d) => {
      const args = await partsAdditionArgs(supabase, d);
      return args && (await supabase.rpc('add_parts_shop', args));
    },
    updateAdded: async (supabase, d) => {
      const args = await partsAdditionArgs(supabase, d);
      return args && (await supabase.rpc('update_added_parts_shop', { ...args, p_note: d.note }));
    },
  }),
};

/** The kind of shop a client named, if it is one. Never trusted further than that. */
const shopKind = (kind: unknown): ShopKind | null =>
  SHOP_KINDS.find((known) => known === kind) ?? null;

const NOT_VALID = 'That request wasn’t valid.';

/** The business a request names. Only ever an id to look up: who may act for it is checked after. */
const businessNamed = z.object({ dealershipId: z.guid() });

const NOT_YOURS = {
  send: 'Confirm your email address first, then send your application.',
  change: 'This application can’t be changed right now.',
  add: 'Only the owner of a business can add a shop to it.',
};

/**
 * What to tell someone whose application didn't go through. The database's P0001 and 22023 messages
 * are written for people (an application already in review, a business Carza hasn't approved yet, a
 * ZIP code we don't know, a missing website).
 */
function refusal(
  sent: Exclude<Sent, { id: string }>,
  userId: string,
  action: keyof typeof NOT_YOURS,
) {
  if ('invalid' in sent) return fail('VALIDATION', sent.invalid);
  if ('zip' in sent) return fail('VALIDATION', 'We don’t recognise that ZIP code.');
  const { code, message } = sent.error;
  if (code === 'P0001') return fail('CONFLICT', message);
  if (code === '22023') return fail('VALIDATION', message);
  if (code === '23514')
    return fail('VALIDATION', 'Some details aren’t valid. Check the form and try again.');
  if (code === 'CZ429')
    return fail('RATE_LIMITED', 'Too many applications today. Try again tomorrow.');
  if (code === '42501') return fail('FORBIDDEN', NOT_YOURS[action]);
  console.error('shop application failed', { code, userId });
  return fail('INTERNAL', 'Couldn’t send your application. Try again.');
}

/**
 * Applies for a service shop or a parts shop. The database makes the applicant the owner of a new
 * business and leaves its shop pending: private, and with no tools, until a Carza admin approves it.
 * Nobody can approve their own.
 */
export async function submitShopApplication(
  kind: unknown,
  input: unknown,
): Promise<ActionResult<{ id: string }>> {
  const known = shopKind(kind);
  if (!known) return fail('VALIDATION', NOT_VALID);
  const user = await getUser();
  if (!user) return fail('UNAUTHENTICATED', 'Log in first.');

  const { draftKey, submit } = APPLYING[known];
  const supabase = await createClient();
  const sent = await submit(supabase, input);
  if (!('id' in sent)) return refusal(sent, user.id, 'send');
  // A draft saved at sign-up has done its job.
  if (savedDraft(user, draftKey)) await supabase.auth.updateUser({ data: { [draftKey]: null } });
  return ok({ id: sent.id });
}

/**
 * Applies for a shop under a business the person already owns: a dealership adds its service
 * department or its parts counter, a service shop adds parts. Same login, same team. The new shop
 * waits for Carza like any other: nothing of it is public, and its tools stay closed, until an admin
 * approves it. The database checks that the person owns the business, that Carza has approved the
 * business for something already, and that it has no shop of this kind.
 */
export async function addShopToBusiness(
  kind: unknown,
  input: unknown,
): Promise<ActionResult<null>> {
  const known = shopKind(kind);
  const named = businessNamed.safeParse(input);
  if (!known || !named.success) return fail('VALIDATION', NOT_VALID);
  const user = await getUser();
  if (!user) return fail('UNAUTHENTICATED', 'Log in first.');

  const { area, add } = APPLYING[known];
  const sent = await add(await createClient(), input);
  if (!('id' in sent)) return refusal(sent, user.id, 'add');
  revalidatePath(`${area}/application`);
  // The business's settings say where the application stands.
  refreshDealer(named.data.dealershipId);
  return ok(null);
}

export type FinishProblem = 'invalid' | 'zip' | 'conflict' | 'limit' | 'failed';

/**
 * Sends the application a new account saved for itself on Create Service Account or Create Parts
 * Account, now that the person is signed in (so, where confirmation is on, has proved the business
 * email is theirs), and clears the draft. It takes no application: it only ever submits the signed-in
 * person's own draft, checked in full here and again by the database, which also refuses a second
 * open application. So calling it twice, or being made to call it, can't do anything the person
 * didn't already ask for.
 */
export async function finishShopApplication(
  kind: unknown,
): Promise<ActionResult<{ problem: FinishProblem | null }>> {
  const known = shopKind(kind);
  if (!known) return fail('VALIDATION', NOT_VALID);
  const user = await getUser();
  if (!user) return fail('UNAUTHENTICATED', 'Log in first.');
  const { draftKey, submit } = APPLYING[known];
  const draft = savedDraft(user, draftKey);
  if (!draft) return ok({ problem: null });

  const supabase = await createClient();
  if (!hasOpenApplicationFor(await getMyBusinesses(supabase, user.id), known)) {
    // Anything wrong leaves the draft in place, so the form opens filled in to fix and send again.
    const sent = await submit(supabase, applicationFromDraft(draft));
    if ('invalid' in sent) return ok({ problem: 'invalid' });
    if ('zip' in sent) return ok({ problem: 'zip' });
    if ('error' in sent) {
      if (sent.error.code === 'P0001') return ok({ problem: 'conflict' });
      if (sent.error.code === 'CZ429') return ok({ problem: 'limit' });
      console.error('finishShopApplication failed', { code: sent.error.code, userId: user.id });
      return ok({ problem: 'failed' });
    }
  }
  await supabase.auth.updateUser({ data: { [draftKey]: null } });
  return ok({ problem: null });
}

/**
 * Corrects an application that is still open and sends it back to Carza. Its owner only. Which
 * correction it is comes from the database, never from the form: a shop that was added to a business
 * says nothing about the business itself, so nothing sent about the business is even read.
 */
export async function updateShopApplication(
  kind: unknown,
  input: unknown,
): Promise<ActionResult<null>> {
  const known = shopKind(kind);
  const named = businessNamed.safeParse(input);
  if (!known || !named.success) return fail('VALIDATION', NOT_VALID);
  const user = await getUser();
  if (!user) return fail('UNAUTHENTICATED', 'Log in first.');

  const supabase = await createClient();
  const business = (await getMyBusinesses(supabase, user.id)).find(
    (b) => b.dealershipId === named.data.dealershipId,
  );
  if (!business) return fail('FORBIDDEN', NOT_YOURS.change);
  const { area, update, updateAdded } = APPLYING[known];
  const send = isAddedShop(business.kinds, known) ? updateAdded : update;
  const sent = await send(supabase, input);
  if (!('id' in sent)) return refusal(sent, user.id, 'change');
  revalidatePath(`${area}/application`);
  return ok(null);
}

// ---------------------------------------------------------------------------
// Carza's review
// ---------------------------------------------------------------------------

/**
 * Carza's decision on a shop: approve, ask for more, decline, suspend, reinstate, reopen, or clear its
 * website to be shown. Admins only, never for a business they belong to; the database checks both
 * again, decides only on the version the reviewer saw, and records the decision.
 */
export async function reviewShopApplication(
  input: unknown,
): Promise<ActionResult<{ status: Enums<'verification_status'> }>> {
  const parsed = reviewShopApplicationSchema.safeParse(input);
  if (!parsed.success) return fail('VALIDATION', firstIssue(parsed.error));
  const user = await getUser();
  if (!user) return fail('UNAUTHENTICATED', 'Sign in first.');
  if (!(await isAdmin())) return fail('FORBIDDEN', 'Only Carza admins can review shops.');

  const supabase = await createClient();
  const { data, error } = await supabase.rpc('review_shop_application', {
    p_dealership_id: parsed.data.dealershipId,
    p_kind: parsed.data.kind,
    p_action: parsed.data.action,
    p_seen_version: parsed.data.seenVersion,
    p_message: parsed.data.message,
    p_internal_note: parsed.data.internalNote,
  });
  if (error || !data) {
    // P0001 (wrong state, changed since it was read) and 22023 (no reason given) are written for people.
    if (error?.code === 'P0001' || error?.code === '22023') return fail('CONFLICT', error.message);
    if (error?.code === '42501') return fail('FORBIDDEN', error.message);
    if (error?.code === 'P0002') return fail('NOT_FOUND', 'That shop no longer exists.');
    console.error('reviewShopApplication failed', { code: error?.code, userId: user.id });
    return fail('INTERNAL', 'Couldn’t save the decision. Try again.');
  }
  revalidatePath('/account/shop-applications');
  // The listing appears in (or leaves) Services with the decision, and a parts shop's page and prices
  // in Parts: both live under /parts.
  revalidatePath('/parts', 'layout');
  return ok({ status: data });
}

// ---------------------------------------------------------------------------
// An approved shop's own listing
// ---------------------------------------------------------------------------

const NOT_ALLOWED = 'Only the shop’s owner and admins can change its listing.';
/** The database allows a shop so many changes to its listing an hour, and a day. */
const TOO_MANY = 'Your listing has been changed a lot today. Try again in a while.';

/**
 * The owner or admin asking, at a business whose service shop Carza has approved. The id comes from
 * the client, so membership, role and approval are looked up here for the signed-in user, and RLS
 * applies the same rule again to the update itself.
 */
async function forShopAdmin(dealershipId: string) {
  const user = await getUser();
  if (!user) return { ok: false as const, failure: fail('UNAUTHENTICATED', 'Log in first.') };
  const membership = await getServiceMembership(dealershipId, 'admin');
  if (!membership) return { ok: false as const, failure: fail('FORBIDDEN', NOT_ALLOWED) };
  return { ok: true as const, user, supabase: await createClient() };
}

/**
 * Saves what an approved shop says on its listing: its services, description, phone, hours and where
 * it is. The ZIP code places it: the database takes the city, state and map position from our own
 * table, never from the form. The name is what Carza approved and is not the shop's to change; the
 * logo, cover image and website are the business's (its settings).
 */
export async function updateServiceListing(input: unknown): Promise<ActionResult<null>> {
  const parsed = serviceListingSchema.safeParse(input);
  if (!parsed.success) return fail('VALIDATION', firstIssue(parsed.error));
  const d = parsed.data;
  const ctx = await forShopAdmin(d.dealershipId);
  if (!ctx.ok) return ctx.failure;

  const { data, error } = await ctx.supabase
    .from('service_shops')
    .update({
      categories: d.categories,
      description: d.description ?? null,
      phone: d.phone,
      address_line1: d.addressLine1 ?? null,
      // A suite or unit means nothing without a street.
      address_line2: d.addressLine1 ? (d.addressLine2 ?? null) : null,
      postal_code: d.postalCode,
      opening_hours: d.hours,
    })
    .eq('dealership_id', d.dealershipId)
    .select('slug');
  if (error || !data.length) {
    if (error?.code === '22023')
      return fail('VALIDATION', 'We don’t recognize that ZIP code. Check it and try again.');
    if (error?.code === '23514') return fail('VALIDATION', 'Check the details and try again.');
    if (error?.code === 'CZ429') return fail('RATE_LIMITED', TOO_MANY);
    console.error('updateServiceListing failed', { code: error?.code, userId: ctx.user.id });
    return error
      ? fail('INTERNAL', 'Couldn’t save your changes. Try again.')
      : fail('FORBIDDEN', NOT_ALLOWED);
  }
  refreshShop(d.dealershipId);
  return ok(null);
}

/**
 * Takes the listing off Services for now, or puts it back. Nothing is lost while it is paused: the
 * listing, the team and the conversations the shop already has all stay.
 */
export async function pauseServiceListing(
  input: unknown,
): Promise<ActionResult<{ paused: boolean }>> {
  const parsed = pauseShopSchema.safeParse(input);
  if (!parsed.success) return fail('VALIDATION', 'That request wasn’t valid.');
  const { dealershipId, paused } = parsed.data;
  const ctx = await forShopAdmin(dealershipId);
  if (!ctx.ok) return ctx.failure;

  const { data, error } = await ctx.supabase
    .from('service_shops')
    .update({ paused })
    .eq('dealership_id', dealershipId)
    .select('paused');
  if (error || !data.length) {
    if (error?.code === 'CZ429') return fail('RATE_LIMITED', TOO_MANY);
    console.error('pauseServiceListing failed', { code: error?.code, userId: ctx.user.id });
    return error
      ? fail('INTERNAL', 'Couldn’t update your listing. Try again.')
      : fail('FORBIDDEN', NOT_ALLOWED);
  }
  refreshShop(dealershipId);
  return ok({ paused });
}

/** The shop's own screens and the public ones that show its listing. */
function refreshShop(dealershipId: string) {
  refreshDealer(dealershipId);
  revalidatePath('/parts/services', 'layout');
}

// ---------------------------------------------------------------------------
// An approved service shop's portfolio: photos and videos of its work
// ---------------------------------------------------------------------------

const PORTFOLIO_TOO_MANY =
  'Your portfolio has been changed a lot in a short time. Try again in a while.';
const PORTFOLIO_FULL = `A portfolio holds up to ${LIMITS.shopPortfolioMax} photos and videos. Remove one to add another.`;

/**
 * What to tell someone whose change to a portfolio the database refused, or null when it wasn't one
 * of the refusals it has words for. The functions run as the caller, so the database has already
 * applied the same rule as `forShopAdmin`, and the cap of 24.
 */
function portfolioRefusal(error: { code: string }) {
  if (error.code === 'CZ409') return fail('CONFLICT', PORTFOLIO_FULL);
  if (error.code === 'P0002' || error.code === '42501') return fail('FORBIDDEN', NOT_ALLOWED);
  if (error.code === 'CZ429') return fail('RATE_LIMITED', PORTFOLIO_TOO_MANY);
  // A file that is not in the shop's own folder, or a video without its still picture.
  if (error.code === '23514' || error.code === '23505' || error.code === '22023')
    return fail('VALIDATION', 'That upload couldn’t be added. Try again.');
  return null;
}

/** Adds photos that were just uploaded to the shop's folder, after what is already in its portfolio. */
export async function addPortfolioPhotos(input: unknown): Promise<ActionResult<null>> {
  const parsed = addPortfolioPhotosSchema.safeParse(input);
  if (!parsed.success) return fail('VALIDATION', firstIssue(parsed.error));
  const { dealershipId, photos } = parsed.data;
  const ctx = await forShopAdmin(dealershipId);
  if (!ctx.ok) return ctx.failure;

  const { error } = await ctx.supabase.rpc('add_shop_portfolio_photos', {
    p_dealership_id: dealershipId,
    p_paths: photos.map((p) => p.path),
    p_widths: photos.map((p) => p.width),
    p_heights: photos.map((p) => p.height),
  });
  if (error) {
    const refusal = portfolioRefusal(error);
    if (refusal) return refusal;
    console.error('addPortfolioPhotos failed', { code: error.code, userId: ctx.user.id });
    return fail('INTERNAL', 'Couldn’t save those photos. Try again.');
  }
  refreshShop(dealershipId);
  return ok(null);
}

/** Adds a video that was just uploaded, with its still picture, after what is already there. */
export async function addPortfolioVideo(input: unknown): Promise<ActionResult<null>> {
  const parsed = addPortfolioVideoSchema.safeParse(input);
  if (!parsed.success) return fail('VALIDATION', firstIssue(parsed.error));
  const d = parsed.data;
  const ctx = await forShopAdmin(d.dealershipId);
  if (!ctx.ok) return ctx.failure;

  const { error } = await ctx.supabase.rpc('add_shop_portfolio_video', {
    p_dealership_id: d.dealershipId,
    p_video_path: d.videoPath,
    p_poster_path: d.posterPath,
    p_width: d.width,
    p_height: d.height,
    p_duration_seconds: d.durationSeconds,
  });
  if (error) {
    const refusal = portfolioRefusal(error);
    if (refusal) return refusal;
    console.error('addPortfolioVideo failed', { code: error.code, userId: ctx.user.id });
    return fail('INTERNAL', 'Couldn’t save that video. Try again.');
  }
  refreshShop(d.dealershipId);
  return ok(null);
}

/** Puts the portfolio in a new order: the first comes first on the shop's listing. */
export async function reorderPortfolio(input: unknown): Promise<ActionResult<null>> {
  const parsed = reorderPortfolioSchema.safeParse(input);
  if (!parsed.success) return fail('VALIDATION', 'That request wasn’t valid.');
  const { dealershipId, itemIds } = parsed.data;
  const ctx = await forShopAdmin(dealershipId);
  if (!ctx.ok) return ctx.failure;

  const { error } = await ctx.supabase.rpc('reorder_shop_portfolio', {
    p_dealership_id: dealershipId,
    p_item_ids: itemIds,
  });
  if (error) {
    // The list no longer matches what is there: someone else on the team changed it meanwhile.
    if (error.code === '22023')
      return fail('CONFLICT', 'Your portfolio changed. Reload the page and try again.');
    const refusal = portfolioRefusal(error);
    if (refusal) return refusal;
    console.error('reorderPortfolio failed', { code: error.code, userId: ctx.user.id });
    return fail('INTERNAL', 'Couldn’t save the order. Try again.');
  }
  refreshShop(dealershipId);
  return ok(null);
}

/** Takes one photo or video out of a portfolio, and deletes its files. */
export async function removePortfolioItem(input: unknown): Promise<ActionResult<null>> {
  const parsed = portfolioItemSchema.safeParse(input);
  if (!parsed.success) return fail('VALIDATION', 'That request wasn’t valid.');
  const GONE = 'That is no longer in your portfolio.';
  // Whose it is comes from the row (as the caller sees it), never from the client.
  const { data: item } = await (
    await createClient()
  )
    .from('service_shop_portfolio')
    .select('dealership_id')
    .eq('id', parsed.data.itemId)
    .maybeSingle();
  if (!item) return fail('NOT_FOUND', GONE);
  const ctx = await forShopAdmin(item.dealership_id);
  if (!ctx.ok) return ctx.failure;

  // Runs as the caller: RLS lets only the owner and admins of an approved shop delete the row, and
  // Storage applies the same rule to the files.
  const { data, error } = await ctx.supabase.rpc('remove_shop_portfolio_item', {
    p_item_id: parsed.data.itemId,
  });
  if (error) {
    const refusal = portfolioRefusal(error);
    if (refusal) return refusal;
    console.error('removePortfolioItem failed', { code: error.code, userId: ctx.user.id });
    return fail('INTERNAL', 'Couldn’t remove that. Try again.');
  }
  const removed = data[0];
  if (!removed) return fail('CONFLICT', GONE);
  // Best effort: a file left behind costs a little storage, nothing more. It is logged, to be found.
  const drop = async (bucket: 'shop-photos' | 'shop-videos', path: string) => {
    const { data: gone, error: failed } = await ctx.supabase.storage.from(bucket).remove([path]);
    if (failed || !gone.length) console.error('portfolio file left behind', { bucket, path });
  };
  await Promise.all([
    drop(removed.kind === 'video' ? 'shop-videos' : 'shop-photos', removed.storage_path),
    removed.poster_path ? drop('shop-photos', removed.poster_path) : null,
  ]);
  refreshShop(item.dealership_id);
  return ok(null);
}

// ---------------------------------------------------------------------------
// An approved parts business's shop page and prices
// ---------------------------------------------------------------------------

const PAGE_NOT_ALLOWED = 'Only the shop’s owner and admins can change its page.';
const PRICES_NOT_ALLOWED = 'Only the team of an approved parts shop can set its prices.';
const PHOTOS_NOT_ALLOWED = 'Only the team of an approved parts shop can change its photos.';
const PAGE_TOO_MANY = 'Your shop page has been changed a lot today. Try again in a while.';
const PRICES_TOO_MANY = 'A lot of prices have been changed in a short time. Try again in a while.';

/**
 * A member asking, at a business whose parts shop Carza has approved: the owner or an admin for the
 * page, anyone on the team for prices. The id comes from the client, so membership, role and approval
 * are looked up here for the signed-in user, and RLS applies the same rule again to the write itself.
 */
async function forPartsTeam(
  dealershipId: string,
  minRole: 'staff' | 'admin',
  refusal = minRole === 'admin' ? PAGE_NOT_ALLOWED : PRICES_NOT_ALLOWED,
) {
  const user = await getUser();
  if (!user) return { ok: false as const, failure: fail('UNAUTHENTICATED', 'Log in first.') };
  const membership = await getPartsMembership(dealershipId, minRole);
  if (!membership) return { ok: false as const, failure: fail('FORBIDDEN', refusal) };
  return { ok: true as const, user, supabase: await createClient() };
}

/**
 * Saves what an approved parts business says on its shop page: what it sells, its description, where
 * it is based and (if it wants one shown) a phone number. The database takes the city and state from
 * our own ZIP table. The name is what Carza approved; the logo, cover image and website are the
 * business's (its settings).
 */
export async function updatePartsShop(input: unknown): Promise<ActionResult<null>> {
  const parsed = partsShopSchema.safeParse(input);
  if (!parsed.success) return fail('VALIDATION', firstIssue(parsed.error));
  const d = parsed.data;
  const ctx = await forPartsTeam(d.dealershipId, 'admin');
  if (!ctx.ok) return ctx.failure;

  const { data, error } = await ctx.supabase
    .from('parts_shops')
    .update({
      categories: d.categories,
      description: d.description ?? null,
      phone: d.phone ?? null,
      postal_code: d.postalCode,
    })
    .eq('dealership_id', d.dealershipId)
    .select('slug');
  if (error || !data.length) {
    if (error?.code === '22023')
      return fail('VALIDATION', 'We don’t recognize that ZIP code. Check it and try again.');
    if (error?.code === '23514') return fail('VALIDATION', 'Check the details and try again.');
    if (error?.code === 'CZ429') return fail('RATE_LIMITED', PAGE_TOO_MANY);
    console.error('updatePartsShop failed', { code: error?.code, userId: ctx.user.id });
    return error
      ? fail('INTERNAL', 'Couldn’t save your changes. Try again.')
      : fail('FORBIDDEN', PAGE_NOT_ALLOWED);
  }
  refreshPartsShop(d.dealershipId);
  return ok(null);
}

/**
 * Takes the shop page and its prices off Carza for now, or puts them back. Nothing is lost while it
 * is paused: the page, the prices and the team all stay.
 */
export async function pausePartsShop(input: unknown): Promise<ActionResult<{ paused: boolean }>> {
  const parsed = pauseShopSchema.safeParse(input);
  if (!parsed.success) return fail('VALIDATION', NOT_VALID);
  const { dealershipId, paused } = parsed.data;
  const ctx = await forPartsTeam(dealershipId, 'admin');
  if (!ctx.ok) return ctx.failure;

  const { data, error } = await ctx.supabase
    .from('parts_shops')
    .update({ paused })
    .eq('dealership_id', dealershipId)
    .select('paused');
  if (error || !data.length) {
    if (error?.code === 'CZ429') return fail('RATE_LIMITED', PAGE_TOO_MANY);
    console.error('pausePartsShop failed', { code: error?.code, userId: ctx.user.id });
    return error
      ? fail('INTERNAL', 'Couldn’t update your shop page. Try again.')
      : fail('FORBIDDEN', PAGE_NOT_ALLOWED);
  }
  refreshPartsShop(dealershipId);
  return ok({ paused });
}

/**
 * Sets the shop's own price and link on one part of Carza's catalog: a new price, or a change to the
 * one it has. Anyone on the team of an approved parts shop. The link must be a page on the business's
 * own website: checked here against the business's record to say so plainly, and again by the
 * database, which is what decides. Carza takes no payment and holds no stock: this is a price tag
 * with a link.
 */
export async function savePartOffer(input: unknown): Promise<ActionResult<null>> {
  const parsed = partOfferSchema.safeParse(input);
  if (!parsed.success) return fail('VALIDATION', firstIssue(parsed.error));
  const { dealershipId, partId, price, url } = parsed.data;
  const ctx = await forPartsTeam(dealershipId, 'staff');
  if (!ctx.ok) return ctx.failure;

  const { data: business } = await ctx.supabase
    .from('dealerships')
    .select('website')
    .eq('id', dealershipId)
    .maybeSingle();
  const site = siteLabel(business?.website);
  if (!site)
    return fail(
      'VALIDATION',
      'Add your website in Business Settings first: every price links to it.',
    );
  if (!isSameSite(url, business?.website))
    return fail('VALIDATION', `The link must go to a page on your own website (${site}).`);

  // A change first; a new price if there was none. (Not one upsert: the team may only ever write the
  // price and the link of a row, never which shop or part it belongs to.)
  const changed = await ctx.supabase
    .from('part_offers')
    .update({ price_cents: price, url })
    .eq('dealership_id', dealershipId)
    .eq('part_id', partId)
    .select('id');
  const result =
    changed.error || changed.data.length
      ? changed
      : await ctx.supabase
          .from('part_offers')
          .insert({ dealership_id: dealershipId, part_id: partId, price_cents: price, url })
          .select('id');
  if (result.error || !result.data.length) {
    const code = result.error?.code;
    // The database's own wording for a link that isn't on the business's website.
    if (code === '22023') return fail('VALIDATION', result.error?.message ?? NOT_VALID);
    if (code === '23514')
      return fail('VALIDATION', 'Check the price and the link, then try again.');
    if (code === '23503') return fail('NOT_FOUND', 'That part isn’t in the catalog any more.');
    // Two people pricing the same part at once: the other one's is saved.
    if (code === '23505')
      return fail('CONFLICT', 'Someone on your team just priced this part. Reload to see it.');
    if (code === 'CZ429') return fail('RATE_LIMITED', PRICES_TOO_MANY);
    console.error('savePartOffer failed', { code, userId: ctx.user.id });
    return result.error
      ? fail('INTERNAL', 'Couldn’t save that price. Try again.')
      : fail('FORBIDDEN', PRICES_NOT_ALLOWED);
  }
  refreshPartsShop(dealershipId);
  return ok(null);
}

/** Takes the shop's price off a part. Anyone on the team of an approved parts shop. */
export async function removePartOffer(input: unknown): Promise<ActionResult<null>> {
  const parsed = removePartOfferSchema.safeParse(input);
  if (!parsed.success) return fail('VALIDATION', NOT_VALID);
  const { dealershipId, partId } = parsed.data;
  const ctx = await forPartsTeam(dealershipId, 'staff');
  if (!ctx.ok) return ctx.failure;

  // The price's photos go with it (the database removes their rows); their files are ours to delete.
  const files = await partPhotoFiles(ctx.supabase, dealershipId, partId);
  const { data, error } = await ctx.supabase
    .from('part_offers')
    .delete()
    .eq('dealership_id', dealershipId)
    .eq('part_id', partId)
    .select('id');
  if (error) {
    if (error.code === 'CZ429') return fail('RATE_LIMITED', PRICES_TOO_MANY);
    console.error('removePartOffer failed', { code: error.code, userId: ctx.user.id });
    return fail('INTERNAL', 'Couldn’t remove that price. Try again.');
  }
  // Only when the price really went: a price that is still there keeps its photos.
  if (data.length) await dropPartPhotoFiles(ctx.supabase, files);
  refreshPartsShop(dealershipId);
  return ok(null);
}

/**
 * Carza takes one price off a shop, without suspending the whole shop: a link that was pointed at
 * something it should not show, say. Admins only, and never for a business they belong to; the
 * database checks both again, and the shop's record says Carza removed it. Carza can only remove:
 * it never sets a shop's price or link. The price's photos go with it, files and all, and leave the
 * backup.
 */
export async function removePartOfferAsCarza(input: unknown): Promise<ActionResult<null>> {
  const parsed = removePartOfferSchema.safeParse(input);
  if (!parsed.success) return fail('VALIDATION', NOT_VALID);
  const { dealershipId, partId } = parsed.data;
  const user = await getUser();
  if (!user) return fail('UNAUTHENTICATED', 'Sign in first.');
  if (!(await isAdmin())) return fail('FORBIDDEN', 'Only Carza admins can take a price down.');

  const supabase = await createClient();
  const files = await partPhotoFiles(supabase, dealershipId, partId);
  const { data, error } = await supabase
    .from('part_offers')
    .delete()
    .eq('dealership_id', dealershipId)
    .eq('part_id', partId)
    .select('id');
  if (error || !data.length) {
    if (error) {
      console.error('removePartOfferAsCarza failed', { code: error.code, userId: user.id });
      return fail('INTERNAL', 'Couldn’t remove that price. Try again.');
    }
    // Gone already, or the price of a business this admin belongs to and may not act for (on the
    // team of an approved shop they remove it as its team does; otherwise another admin has to).
    return fail('NOT_FOUND', 'That price is no longer there, or it isn’t yours to remove.');
  }
  await dropPartPhotoFiles(supabase, files);
  await dropFromBackup(files.map((path) => `part-photos/${path}`));
  revalidatePath('/account/shop-applications');
  revalidatePath('/parts', 'layout');
  return ok(null);
}

// ---------------------------------------------------------------------------
// A parts business's own photos of the parts it has priced
// ---------------------------------------------------------------------------

const PHOTOS_TOO_MANY =
  'These photos have been changed a lot in a short time. Try again in a while.';
const PHOTOS_FULL = `A part holds up to ${LIMITS.partPhotosMax} photos. Remove one to add another.`;
const PHOTO_GONE = 'That photo is no longer there.';

/** The files of the photos one price has, as the caller can see them. */
async function partPhotoFiles(supabase: TypedClient, dealershipId: string, partId: number) {
  const { data, error } = await supabase
    .from('part_offer_photos')
    .select('storage_path')
    .eq('dealership_id', dealershipId)
    .eq('part_id', partId);
  // Not a reason to keep the price: its photos' files are left for the sweep, and that is logged.
  if (error) console.error('part photo files unreadable', { code: error.code, dealershipId });
  return (data ?? []).map((photo) => photo.storage_path);
}

/**
 * Deletes photo files whose rows are gone, as the caller (Storage lets the shop's team and Carza, and
 * only for a file no photo points to), and clears their resized copies. Best effort: a file left behind
 * costs a little storage and is logged, to be found. It is no longer on any screen, though its address
 * still answers until it is deleted.
 */
async function dropPartPhotoFiles(supabase: TypedClient, paths: string[]) {
  if (!paths.length) return;
  const { data: gone, error } = await supabase.storage.from('part-photos').remove(paths);
  if (error || gone.length !== paths.length)
    console.error('part photo files left behind', { paths });
  await clearImageCopies((gone ?? []).map(({ name }) => `part-photos/${name}`));
}

/**
 * What to tell someone whose change to a part's photos the database refused, or null when it wasn't
 * one of the refusals it has words for. The database applies the same rule as `forPartsTeam`, and
 * holds the cap of 4.
 */
function partPhotoRefusal(error: { code: string }) {
  if (error.code === 'CZ409') return fail('CONFLICT', PHOTOS_FULL);
  if (error.code === '42501') return fail('FORBIDDEN', PHOTOS_NOT_ALLOWED);
  if (error.code === 'P0002') return fail('NOT_FOUND', 'Set a price on this part first.');
  if (error.code === 'CZ429') return fail('RATE_LIMITED', PHOTOS_TOO_MANY);
  // A file that is not in the business's own folder, was never uploaded, or is a photo already.
  if (error.code === '23514' || error.code === '23505' || error.code === '22023')
    return fail('VALIDATION', 'That upload couldn’t be added. Try again.');
  return null;
}

/**
 * Adds photos that were just uploaded to the business's folder to a part it has priced, after the
 * ones that price already has. Anyone on the team of an approved parts shop, as for the price itself.
 */
export async function addPartPhotos(input: unknown): Promise<ActionResult<null>> {
  const parsed = addPartPhotosSchema.safeParse(input);
  if (!parsed.success) return fail('VALIDATION', firstIssue(parsed.error));
  const { dealershipId, partId, photos } = parsed.data;
  const ctx = await forPartsTeam(dealershipId, 'staff', PHOTOS_NOT_ALLOWED);
  if (!ctx.ok) return ctx.failure;

  const paths = photos.map((photo) => photo.path);
  const { error } = await ctx.supabase.rpc('add_part_offer_photos', {
    p_dealership_id: dealershipId,
    p_part_id: partId,
    p_paths: paths,
  });
  if (error) {
    // The part is full, the allowance is spent or the price has gone: the files were uploaded for
    // this and are nobody's now. (Not after any other refusal: a file that is a photo already stays,
    // and Storage would not delete one anyway.)
    if (['CZ409', 'CZ429', 'P0002'].includes(error.code))
      await dropPartPhotoFiles(ctx.supabase, paths);
    const refusal = partPhotoRefusal(error);
    if (refusal) return refusal;
    console.error('addPartPhotos failed', { code: error.code, userId: ctx.user.id });
    return fail('INTERNAL', 'Couldn’t save those photos. Try again.');
  }
  refreshPartsShop(dealershipId);
  return ok(null);
}

/** Puts a part's photos in a new order: the first is the one shown where there is room for one. */
export async function reorderPartPhotos(input: unknown): Promise<ActionResult<null>> {
  const parsed = reorderPartPhotosSchema.safeParse(input);
  if (!parsed.success) return fail('VALIDATION', NOT_VALID);
  const { dealershipId, partId, photoIds } = parsed.data;
  const ctx = await forPartsTeam(dealershipId, 'staff', PHOTOS_NOT_ALLOWED);
  if (!ctx.ok) return ctx.failure;

  const { error } = await ctx.supabase.rpc('reorder_part_offer_photos', {
    p_dealership_id: dealershipId,
    p_part_id: partId,
    p_photo_ids: photoIds,
  });
  if (error) {
    // The list no longer matches what is there: someone else on the team changed it meanwhile.
    if (error.code === '22023')
      return fail('CONFLICT', 'These photos changed. Reload the page and try again.');
    const refusal = partPhotoRefusal(error);
    if (refusal) return refusal;
    console.error('reorderPartPhotos failed', { code: error.code, userId: ctx.user.id });
    return fail('INTERNAL', 'Couldn’t save the order. Try again.');
  }
  refreshPartsShop(dealershipId);
  return ok(null);
}

/** Takes one photo off a part, and deletes its file. Anyone on the team of an approved parts shop. */
export async function removePartPhoto(input: unknown): Promise<ActionResult<null>> {
  const parsed = partPhotoSchema.safeParse(input);
  if (!parsed.success) return fail('VALIDATION', NOT_VALID);
  // Whose it is comes from the row (as the caller sees it), never from the client.
  const { data: photo } = await (
    await createClient()
  )
    .from('part_offer_photos')
    .select('dealership_id')
    .eq('id', parsed.data.photoId)
    .maybeSingle();
  if (!photo) return fail('NOT_FOUND', PHOTO_GONE);
  const ctx = await forPartsTeam(photo.dealership_id, 'staff', PHOTOS_NOT_ALLOWED);
  if (!ctx.ok) return ctx.failure;

  // Runs as the caller: RLS lets only the team of an approved parts shop delete the row, and Storage
  // applies the same rule to the file.
  const { data, error } = await ctx.supabase
    .from('part_offer_photos')
    .delete()
    .eq('id', parsed.data.photoId)
    .select('storage_path');
  if (error) {
    console.error('removePartPhoto failed', { code: error.code, userId: ctx.user.id });
    return fail('INTERNAL', 'Couldn’t remove that photo. Try again.');
  }
  if (!data.length) return fail('CONFLICT', PHOTO_GONE);
  await dropPartPhotoFiles(
    ctx.supabase,
    data.map((removed) => removed.storage_path),
  );
  refreshPartsShop(photo.dealership_id);
  return ok(null);
}

/**
 * Carza takes one photo off a shop's part, without taking the price or the shop down: a picture that
 * isn't the part, or isn't the shop's to show, say. Admins only. At a business the admin belongs to
 * they have what its team has and no more (the database decides), and the shop's record says who
 * removed it: Carza, or a member. The file and its resized copies are deleted, and what the backup has
 * of it.
 */
export async function removePartPhotoAsCarza(input: unknown): Promise<ActionResult<null>> {
  const parsed = partPhotoSchema.safeParse(input);
  if (!parsed.success) return fail('VALIDATION', NOT_VALID);
  const user = await getUser();
  if (!user) return fail('UNAUTHENTICATED', 'Sign in first.');
  if (!(await isAdmin())) return fail('FORBIDDEN', 'Only Carza admins can take a photo down.');

  const supabase = await createClient();
  const { data, error } = await supabase
    .from('part_offer_photos')
    .delete()
    .eq('id', parsed.data.photoId)
    .select('storage_path');
  if (error) {
    console.error('removePartPhotoAsCarza failed', { code: error.code, userId: user.id });
    return fail('INTERNAL', 'Couldn’t remove that photo. Try again.');
  }
  // Gone already, or the photo of a business this admin belongs to and may not act for (another
  // admin has to do it).
  if (!data.length)
    return fail('NOT_FOUND', 'That photo is no longer there, or it isn’t yours to remove.');
  const paths = data.map((removed) => removed.storage_path);
  await dropPartPhotoFiles(supabase, paths);
  await dropFromBackup(paths.map((path) => `part-photos/${path}`));
  revalidatePath('/account/shop-applications');
  revalidatePath('/parts', 'layout');
  return ok(null);
}

/** The shop's own screens and the public ones that show its page and its prices. */
function refreshPartsShop(dealershipId: string) {
  refreshDealer(dealershipId);
  revalidatePath('/parts', 'layout');
}

// ---------------------------------------------------------------------------
// Members
// ---------------------------------------------------------------------------

/**
 * A member's message to a service shop. Opens their thread with that shop (one per member per shop) or
 * adds to it. The database checks the shop is listed, that the member isn't on its own team, and the
 * rate limits.
 */
export async function messageServiceShop(
  input: unknown,
): Promise<ActionResult<{ conversationId: string }>> {
  const parsed = messageServiceShopSchema.safeParse(input);
  if (!parsed.success) return fail('VALIDATION', firstIssue(parsed.error));
  const user = await getUser();
  if (!user) return fail('UNAUTHENTICATED', 'Sign in to message the shop.');

  const supabase = await createClient();
  const { data, error } = await supabase.rpc('start_service_conversation', {
    p_dealership_id: parsed.data.dealershipId,
    p_body: parsed.data.body,
  });
  if (error || !data) {
    if (error?.code === 'P0002') return fail('NOT_FOUND', 'This shop isn’t available right now.');
    // Their own shop, or a shop that has stopped taking messages: both say so in plain words.
    if (error?.code === 'P0001') return fail('FORBIDDEN', error.message);
    if (error?.code === 'CZ429')
      return fail('RATE_LIMITED', 'You’ve sent a lot of messages. Try again later.');
    console.error('messageServiceShop failed', { code: error?.code, userId: user.id });
    return fail('INTERNAL', 'Couldn’t send your message. Try again.');
  }
  return ok({ conversationId: data });
}
