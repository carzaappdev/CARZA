'use server';

import { revalidatePath } from 'next/cache';
import type { z } from 'zod';
import { getMyBusinesses, type Enums, type TypedClient } from '@carza/db';
import {
  PARTS_DRAFT_KEY,
  SERVICE_DRAFT_KEY,
  SHOP_KINDS,
  applicationFromDraft,
  fail,
  hasOpenApplicationFor,
  isSameSite,
  messageServiceShopSchema,
  ok,
  partOfferSchema,
  partsApplicationSchema,
  partsApplicationUpdateSchema,
  partsShopSchema,
  pauseShopSchema,
  removePartOfferSchema,
  reviewShopApplicationSchema,
  serviceApplicationSchema,
  serviceApplicationUpdateSchema,
  serviceListingSchema,
  siteLabel,
  type ActionResult,
  type ShopKind,
} from '@carza/shared';
import { firstIssue, refreshDealer } from '@/lib/action-helpers';
import { getPartsMembership, getServiceMembership, getUser, isAdmin } from '@/lib/auth';
import { savedDraft } from '@/lib/dealer-application';
import { partsApplicationArgs, serviceApplicationArgs } from '@/lib/shop-application';
import { createClient } from '@/lib/supabase/server';

// ---------------------------------------------------------------------------
// Applying
// ---------------------------------------------------------------------------

type DbError = { code: string; message: string };

/** What sending an application came to. `zip`: a ZIP code we don't know. `error`: the database's no. */
type Sent = { id: string } | { invalid: string } | { zip: true } | { error: DbError };

/** One kind of shop's application: where its draft is kept, its pages, and how it is checked and sent. */
type Applying = {
  draftKey: string;
  area: string;
  submit: (supabase: TypedClient, input: unknown) => Promise<Sent>;
  update: (supabase: TypedClient, input: unknown) => Promise<Sent>;
};

/**
 * Ties a kind's schemas to its database functions, so the actions below are written once. `submit`
 * and `update` answer null for a ZIP code we don't know (the args builders say so).
 */
function applying<A, C>(kind: {
  draftKey: string;
  area: string;
  application: z.ZodType<A>;
  correction: z.ZodType<C>;
  submit: (
    supabase: TypedClient,
    data: A,
  ) => Promise<{ data: unknown; error: DbError | null } | null>;
  update: (supabase: TypedClient, data: C) => Promise<{ error: DbError | null } | null>;
}): Applying {
  const checked =
    <T>(
      schema: z.ZodType<T>,
      send: (
        supabase: TypedClient,
        data: T,
      ) => Promise<{ data?: unknown; error: DbError | null } | null>,
    ) =>
    async (supabase: TypedClient, input: unknown): Promise<Sent> => {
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
  }),
};

/** The kind of shop a client named, if it is one. Never trusted further than that. */
const shopKind = (kind: unknown): ShopKind | null =>
  SHOP_KINDS.find((known) => known === kind) ?? null;

const NOT_VALID = 'That request wasn’t valid.';

/**
 * Friendly copy for what the application functions refuse. Their P0001 and 22023 messages are written
 * for people (an application already in review, a ZIP code we don't know, a missing website).
 */
function applicationError(error: DbError, userId: string, action: 'send' | 'change') {
  if (error.code === 'P0001') return fail('CONFLICT', error.message);
  if (error.code === '22023') return fail('VALIDATION', error.message);
  if (error.code === '23514')
    return fail('VALIDATION', 'Some details aren’t valid. Check the form and try again.');
  if (error.code === 'CZ429')
    return fail('RATE_LIMITED', 'Too many applications today. Try again tomorrow.');
  if (error.code === '42501')
    return fail(
      'FORBIDDEN',
      action === 'send'
        ? 'Confirm your email address first, then send your application.'
        : 'This application can’t be changed right now.',
    );
  console.error('shop application failed', { code: error.code, userId });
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
  if ('invalid' in sent) return fail('VALIDATION', sent.invalid);
  if ('zip' in sent) return fail('VALIDATION', 'We don’t recognise that ZIP code.');
  if ('error' in sent) return applicationError(sent.error, user.id, 'send');
  // A draft saved at sign-up has done its job.
  if (savedDraft(user, draftKey)) await supabase.auth.updateUser({ data: { [draftKey]: null } });
  return ok({ id: sent.id });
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

/** Corrects an application that is still open and sends it back to Carza. Its owner only. */
export async function updateShopApplication(
  kind: unknown,
  input: unknown,
): Promise<ActionResult<null>> {
  const known = shopKind(kind);
  if (!known) return fail('VALIDATION', NOT_VALID);
  const user = await getUser();
  if (!user) return fail('UNAUTHENTICATED', 'Log in first.');

  const { area, update } = APPLYING[known];
  const sent = await update(await createClient(), input);
  if ('invalid' in sent) return fail('VALIDATION', sent.invalid);
  if ('zip' in sent) return fail('VALIDATION', 'We don’t recognise that ZIP code.');
  if ('error' in sent) return applicationError(sent.error, user.id, 'change');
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
// An approved parts business's shop page and prices
// ---------------------------------------------------------------------------

const PAGE_NOT_ALLOWED = 'Only the shop’s owner and admins can change its page.';
const PRICES_NOT_ALLOWED = 'Only the team of an approved parts shop can set its prices.';
const PAGE_TOO_MANY = 'Your shop page has been changed a lot today. Try again in a while.';
const PRICES_TOO_MANY = 'A lot of prices have been changed in a short time. Try again in a while.';

/**
 * A member asking, at a business whose parts shop Carza has approved: the owner or an admin for the
 * page, anyone on the team for prices. The id comes from the client, so membership, role and approval
 * are looked up here for the signed-in user, and RLS applies the same rule again to the write itself.
 */
async function forPartsTeam(dealershipId: string, minRole: 'staff' | 'admin') {
  const user = await getUser();
  if (!user) return { ok: false as const, failure: fail('UNAUTHENTICATED', 'Log in first.') };
  const membership = await getPartsMembership(dealershipId, minRole);
  if (!membership)
    return {
      ok: false as const,
      failure: fail('FORBIDDEN', minRole === 'admin' ? PAGE_NOT_ALLOWED : PRICES_NOT_ALLOWED),
    };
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

  const { error } = await ctx.supabase
    .from('part_offers')
    .delete()
    .eq('dealership_id', dealershipId)
    .eq('part_id', partId);
  if (error) {
    if (error.code === 'CZ429') return fail('RATE_LIMITED', PRICES_TOO_MANY);
    console.error('removePartOffer failed', { code: error.code, userId: ctx.user.id });
    return fail('INTERNAL', 'Couldn’t remove that price. Try again.');
  }
  refreshPartsShop(dealershipId);
  return ok(null);
}

/**
 * Carza takes one price off a shop, without suspending the whole shop: a link that was pointed at
 * something it should not show, say. Admins only, and never for a business they belong to; the
 * database checks both again, and the shop's record says Carza removed it. Carza can only remove:
 * it never sets a shop's price or link.
 */
export async function removePartOfferAsCarza(input: unknown): Promise<ActionResult<null>> {
  const parsed = removePartOfferSchema.safeParse(input);
  if (!parsed.success) return fail('VALIDATION', NOT_VALID);
  const { dealershipId, partId } = parsed.data;
  const user = await getUser();
  if (!user) return fail('UNAUTHENTICATED', 'Sign in first.');
  if (!(await isAdmin())) return fail('FORBIDDEN', 'Only Carza admins can take a price down.');

  const supabase = await createClient();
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
    // Gone already, or a business this admin belongs to (another admin has to do it).
    return fail('NOT_FOUND', 'That price is no longer there, or it isn’t yours to remove.');
  }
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
