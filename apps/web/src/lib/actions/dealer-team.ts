'use server';

import { revalidatePath } from 'next/cache';
import {
  dealershipDetailsSchema,
  dealershipImageSchema,
  fail,
  invitationEmail,
  invitationTokenSchema,
  inviteMemberSchema,
  memberRoleSchema,
  ok,
  removeMemberSchema,
  revokeInvitationSchema,
  type ActionResult,
} from '@carza/shared';
import { getPostalCode } from '@carza/db';
import { clientEnv } from '@/env/client';
import { getDealerMembership, getUser } from '@/lib/auth';
import { sendLoggedEmail } from '@/lib/email';
import { createAdminClient } from '@/lib/supabase/admin';
import { createClient } from '@/lib/supabase/server';

const firstIssue = (error: { issues: { message: string }[] }) =>
  error.issues[0]?.message ?? 'Check the form and try again.';

const NOT_ALLOWED = 'Only the dealership’s owner and admins can do that.';

/**
 * The owner or admin asking, at one of their approved dealerships. The dealership id comes from the
 * client, so membership and role are looked up here for the signed-in user, and the database applies
 * the same rule again (RLS and the functions) to whatever the action then does.
 */
async function forAdmin(dealershipId: string) {
  const user = await getUser();
  if (!user) return { ok: false as const, failure: fail('UNAUTHENTICATED', 'Log in first.') };
  const membership = await getDealerMembership(dealershipId, 'admin');
  if (!membership) return { ok: false as const, failure: fail('FORBIDDEN', NOT_ALLOWED) };
  return { ok: true as const, user, supabase: await createClient(), membership };
}

const refresh = (dealershipId: string) => revalidatePath(`/dealer/${dealershipId}`, 'layout');

/** The link an invited person opens. The token in it exists nowhere else: only its hash is stored. */
const invitationLink = (token: string) =>
  new URL(`/dealer/invite/${token}`, clientEnv.NEXT_PUBLIC_SITE_URL).toString();

// ---------------------------------------------------------------------------
// Team
// ---------------------------------------------------------------------------

/**
 * Invites someone to the team by email, as staff or admin. Returns the link once, for the inviter to
 * pass on, and emails it to the invited address when the mail provider is set up (`emailed`). The
 * link works for seven days, once, and only for an account with that email address.
 */
export async function inviteMember(
  input: unknown,
): Promise<ActionResult<{ link: string; emailed: boolean }>> {
  const parsed = inviteMemberSchema.safeParse(input);
  if (!parsed.success) return fail('VALIDATION', firstIssue(parsed.error));
  const ctx = await forAdmin(parsed.data.dealershipId);
  if (!ctx.ok) return ctx.failure;

  const { data: token, error } = await ctx.supabase.rpc('create_dealership_invitation', {
    p_dealership_id: parsed.data.dealershipId,
    p_email: parsed.data.email,
    p_role: parsed.data.role,
  });
  if (error || !token) {
    if (error?.code === 'P0001') return fail('CONFLICT', error.message);
    if (error?.code === '42501') return fail('FORBIDDEN', NOT_ALLOWED);
    if (error?.code === 'CZ429')
      return fail('RATE_LIMITED', 'You’ve sent a lot of invitations today. Try again tomorrow.');
    console.error('inviteMember failed', { code: error?.code, userId: ctx.user.id });
    return fail('INTERNAL', 'Couldn’t create the invitation. Try again.');
  }
  refresh(parsed.data.dealershipId);
  const link = invitationLink(token);

  // Best effort: the inviter has the link either way. The log records who was emailed, never the link.
  const admin = createAdminClient();
  const { data: inviter } = await ctx.supabase
    .from('profiles')
    .select('display_name')
    .eq('id', ctx.user.id)
    .maybeSingle();
  const outcome = admin
    ? await sendLoggedEmail(admin, {
        kind: 'dealer_invitation',
        to: parsed.data.email,
        dealershipId: parsed.data.dealershipId,
        content: invitationEmail({
          dealershipName: ctx.membership.dealership.name,
          inviterName: inviter?.display_name ?? null,
          role: parsed.data.role,
          link,
        }),
      })
    : 'skipped';
  return ok({ link, emailed: outcome === 'sent' });
}

/** Cancels an invitation that hasn't been used: its link stops working. */
export async function revokeInvitation(input: unknown): Promise<ActionResult<null>> {
  const parsed = revokeInvitationSchema.safeParse(input);
  if (!parsed.success) return fail('VALIDATION', 'That request wasn’t valid.');
  const user = await getUser();
  if (!user) return fail('UNAUTHENTICATED', 'Log in first.');
  const supabase = await createClient();
  // RLS deletes it only for an owner or admin of the approved dealership it belongs to.
  const { data, error } = await supabase
    .from('dealership_invitations')
    .delete()
    .eq('id', parsed.data.invitationId)
    .is('accepted_at', null)
    .select('dealership_id');
  if (error) {
    console.error('revokeInvitation failed', { code: error.code, userId: user.id });
    return fail('INTERNAL', 'Couldn’t revoke the invitation. Try again.');
  }
  const revoked = data[0];
  if (!revoked) return fail('NOT_FOUND', 'That invitation is no longer open.');
  refresh(revoked.dealership_id);
  return ok(null);
}

/** Changes a team member's role. Admins manage staff and admins; only an owner changes an owner. */
export async function setMemberRole(input: unknown): Promise<ActionResult<null>> {
  const parsed = memberRoleSchema.safeParse(input);
  if (!parsed.success) return fail('VALIDATION', 'That request wasn’t valid.');
  const { dealershipId, userId, role } = parsed.data;
  const ctx = await forAdmin(dealershipId);
  if (!ctx.ok) return ctx.failure;
  if (userId === ctx.user.id) return fail('FORBIDDEN', 'Ask another admin to change your role.');

  const { data, error } = await ctx.supabase
    .from('dealership_members')
    .update({ role })
    .eq('dealership_id', dealershipId)
    .eq('user_id', userId)
    .select('user_id');
  if (error) {
    // "A dealership must have at least one owner."
    if (error.code === 'P0001') return fail('CONFLICT', error.message);
    if (error.code === '42501') return fail('FORBIDDEN', 'Only an owner can do that.');
    console.error('setMemberRole failed', { code: error.code, userId: ctx.user.id });
    return fail('INTERNAL', 'Couldn’t change the role. Try again.');
  }
  if (!data.length) return fail('FORBIDDEN', 'Only an owner can change an owner’s role.');
  refresh(dealershipId);
  return ok(null);
}

/** Removes someone from the team. Their access ends with it, and so do invitations they sent. */
export async function removeMember(input: unknown): Promise<ActionResult<null>> {
  const parsed = removeMemberSchema.safeParse(input);
  if (!parsed.success) return fail('VALIDATION', 'That request wasn’t valid.');
  const { dealershipId, userId } = parsed.data;
  const ctx = await forAdmin(dealershipId);
  if (!ctx.ok) return ctx.failure;
  if (userId === ctx.user.id) return fail('FORBIDDEN', 'You can’t remove yourself here.');

  const { data, error } = await ctx.supabase
    .from('dealership_members')
    .delete()
    .eq('dealership_id', dealershipId)
    .eq('user_id', userId)
    .select('user_id');
  if (error) {
    if (error.code === 'P0001') return fail('CONFLICT', error.message);
    console.error('removeMember failed', { code: error.code, userId: ctx.user.id });
    return fail('INTERNAL', 'Couldn’t remove them. Try again.');
  }
  if (!data.length) return fail('FORBIDDEN', 'Only an owner can remove an owner.');
  refresh(dealershipId);
  return ok(null);
}

/**
 * Accepts an invitation for the signed-in account. The database checks the token, that it is unused
 * and in date, that the dealership is approved, and that this account's confirmed email is the one
 * invited; it answers the same way whichever of those fails.
 */
export async function acceptInvitation(
  input: unknown,
): Promise<ActionResult<{ dealershipId: string }>> {
  const token = invitationTokenSchema.safeParse(input);
  const invalid = 'This invitation is invalid or has expired.';
  if (!token.success) return fail('NOT_FOUND', invalid);
  const user = await getUser();
  if (!user) return fail('UNAUTHENTICATED', 'Log in to accept the invitation.');

  const supabase = await createClient();
  const { data, error } = await supabase.rpc('accept_dealership_invitation', {
    p_token: token.data,
  });
  if (error || !data) {
    if (error && error.code !== 'P0001')
      console.error('acceptInvitation failed', { code: error.code, userId: user.id });
    return fail('NOT_FOUND', invalid);
  }
  refresh(data);
  return ok({ dealershipId: data });
}

// ---------------------------------------------------------------------------
// Dealership details
// ---------------------------------------------------------------------------

/**
 * Saves the dealership's contact details, address, description and opening hours. The ZIP code places
 * it (city, state and map position come from our own table, never from the form). A changed website
 * is hidden from buyers until Carza has looked at it (a database trigger sees to that).
 */
export async function updateDealershipDetails(input: unknown): Promise<ActionResult<null>> {
  const parsed = dealershipDetailsSchema.safeParse(input);
  if (!parsed.success) return fail('VALIDATION', firstIssue(parsed.error));
  const d = parsed.data;
  const ctx = await forAdmin(d.dealershipId);
  if (!ctx.ok) return ctx.failure;

  const place = await getPostalCode(ctx.supabase, d.postalCode);
  if (!place?.city || !place.region)
    return fail('VALIDATION', 'We don’t recognize that ZIP code. Check it and try again.');

  const { data, error } = await ctx.supabase
    .from('dealerships')
    .update({
      phone: d.phone,
      email: d.email,
      website: d.website ?? null,
      description: d.description ?? null,
      address_line1: d.addressLine1,
      address_line2: d.addressLine2 ?? null,
      city: place.city,
      region: place.region,
      postal_code: d.postalCode,
      location: `SRID=4326;POINT(${place.lng} ${place.lat})`,
      opening_hours: d.hours,
    })
    .eq('id', d.dealershipId)
    .select('slug');
  if (error || !data.length) {
    if (error?.code === '23514') return fail('VALIDATION', 'Check the details and try again.');
    console.error('updateDealershipDetails failed', { code: error?.code, userId: ctx.user.id });
    return error
      ? fail('INTERNAL', 'Couldn’t save your changes. Try again.')
      : fail('FORBIDDEN', NOT_ALLOWED);
  }
  refresh(d.dealershipId);
  revalidatePath(`/dealers/${data[0]?.slug}`);
  return ok(null);
}

/**
 * Sets or removes the dealership's logo or cover image. The file is already in the dealership's own
 * folder (the upload endpoint only lets its owner and admins write there); this records which file is
 * in use and deletes the one it replaces.
 */
export async function setDealershipImage(input: unknown): Promise<ActionResult<null>> {
  const parsed = dealershipImageSchema.safeParse(input);
  if (!parsed.success) return fail('VALIDATION', 'That image couldn’t be used.');
  const { dealershipId, kind, path } = parsed.data;
  const ctx = await forAdmin(dealershipId);
  if (!ctx.ok) return ctx.failure;
  if (path && !path.startsWith(`${dealershipId}/`))
    return fail('VALIDATION', 'That image couldn’t be used.');

  const column = kind === 'logo' ? 'logo_path' : 'cover_path';
  const { data: before } = await ctx.supabase
    .from('dealerships')
    .select('slug, logo_path, cover_path')
    .eq('id', dealershipId)
    .maybeSingle();
  const { data, error } = await ctx.supabase
    .from('dealerships')
    .update(kind === 'logo' ? { logo_path: path } : { cover_path: path })
    .eq('id', dealershipId)
    .select('id');
  if (error || !data.length) {
    console.error('setDealershipImage failed', { code: error?.code, userId: ctx.user.id });
    return error
      ? fail('INTERNAL', 'Couldn’t save the image. Try again.')
      : fail('FORBIDDEN', NOT_ALLOWED);
  }
  // Best effort: an orphaned file costs a little storage, nothing more.
  const old = before?.[column];
  if (old && old !== path) await ctx.supabase.storage.from('dealership-logos').remove([old]);
  refresh(dealershipId);
  if (before?.slug) revalidatePath(`/dealers/${before.slug}`);
  return ok(null);
}
