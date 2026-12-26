import 'server-only';
import { cache } from 'react';
import { cookies } from 'next/headers';
import type { Route } from 'next';
import { notFound, redirect } from 'next/navigation';
import { z } from 'zod';
import { getMyBusinesses } from '@carza/db';
import {
  approvedKinds,
  businessToolsLabel,
  homeDoor,
  meetsDealerRole,
  safeNextPath,
  type BusinessKind,
  type DealerRole,
  type VerificationStatus,
} from '@carza/shared';
import { BUSINESS_DOORS, type OPEN_DOORS } from '@/lib/business-doors';
import {
  BROWSER_OPEN_COOKIE,
  PENDING_COOKIE,
  UNTIL_CLOSE_COOKIE,
  untilClose,
} from '@/lib/keep-signed-in';
import { ZIP_COOKIE } from '@/lib/search';
import { sessionCookies } from '@/lib/supabase/cookie-options';
import { createClient } from '@/lib/supabase/server';

// Two layers:
// * Lookups (getUser, getBusinessMembership, getDealerMembership, isAdmin) return data or null and
//   never navigate. Server Actions use these (the action() wrapper maps null → UNAUTHENTICATED /
//   FORBIDDEN).
// * require* helpers are for pages/layouts: they redirect to sign-in or render a 404.
// RLS enforces the same rules on the data either way.

/** The signed-in user, verified with the Auth server (getUser, not getSession). Cached per request. */
export const getUser = cache(async () => {
  const supabase = await createClient();
  const { data, error } = await supabase.auth.getUser();
  return error ? null : data.user;
});

// Any UUID Postgres can hold (z.uuid() would also insist on RFC version bits, which ids need not have).
const uuid = z.guid();

/**
 * The current user's place in one business: their role, and where each kind of the business (dealer,
 * service shop, parts shop) stands with Carza. Null for anyone who isn't a member. Read once per
 * request, as the signed-in user: RLS shows a business's own row and its shop to its members.
 */
const membershipIn = cache(async (dealershipId: string) => {
  const user = await getUser();
  if (!user || !uuid.safeParse(dealershipId).success) return null;

  const supabase = await createClient();
  const { data } = await supabase
    .from('dealership_members')
    .select(
      `role, dealerships ( id, name, slug, verification_status, timezone,
        shop:service_shops ( status ), parts:parts_shops ( status ) )`,
    )
    .eq('dealership_id', dealershipId)
    .eq('user_id', user.id)
    .maybeSingle();
  if (!data?.dealerships) return null;
  const { shop, parts, verification_status, ...dealership } = data.dealerships;
  const kinds: Record<BusinessKind, VerificationStatus | null> = {
    dealer: verification_status,
    service: shop?.status ?? null,
    parts: parts?.status ?? null,
  };
  return { user, role: data.role, dealership, kinds };
});

/**
 * The current user's membership in a business, if they have at least `minRole` AND Carza has approved
 * at least one kind of it. Null otherwise: a business with nothing approved has no tools, whoever
 * asks. This opens what belongs to the business whatever its kinds (its workspace, team and settings;
 * the database's private.can_act_for_business). What belongs to one kind asks for that kind:
 * getDealerMembership, getServiceMembership, getPartsMembership.
 */
export async function getBusinessMembership(dealershipId: string, minRole: DealerRole = 'staff') {
  const membership = await membershipIn(dealershipId);
  if (!membership || !meetsDealerRole(membership.role, minRole)) return null;
  const approved = approvedKinds(membership.kinds);
  // `tools` is what this business's own tools are called: "Dealer Tools", "Service Tools".
  return approved.length ? { ...membership, approved, tools: businessToolsLabel(approved) } : null;
}

/**
 * The same, if Carza has approved the business as a DEALER. Null otherwise: a pending, declined or
 * suspended dealership has no Dealer Tools, and neither has a business that only runs a shop. The
 * database applies the same rule to every row (private.can_act_for_dealership).
 */
export async function getDealerMembership(dealershipId: string, minRole: DealerRole = 'staff') {
  const membership = await getBusinessMembership(dealershipId, minRole);
  return membership?.kinds.dealer === 'verified' ? membership : null;
}

/**
 * The same, if Carza has approved the business's SERVICE SHOP: its listing and its inbox. The
 * database applies the same rule (private.can_act_for_service_shop).
 */
export async function getServiceMembership(dealershipId: string, minRole: DealerRole = 'staff') {
  const membership = await getBusinessMembership(dealershipId, minRole);
  return membership?.kinds.service === 'verified' ? membership : null;
}

/**
 * The same, if Carza has approved the business's PARTS SHOP: its shop page and its prices. The
 * database applies the same rule (private.can_act_for_parts_shop).
 */
export async function getPartsMembership(dealershipId: string, minRole: DealerRole = 'staff') {
  const membership = await getBusinessMembership(dealershipId, minRole);
  return membership?.kinds.parts === 'verified' ? membership : null;
}

/** Whether the current user is an app admin. */
export async function isAdmin() {
  const user = await getUser();
  if (!user) return false;
  const supabase = await createClient();
  const { data } = await supabase.from('profiles').select('role').eq('id', user.id).maybeSingle();
  return data?.role === 'admin';
}

/**
 * True if this session was created from an email link (recovery or confirmation, both recorded by Supabase
 * as `otp`) in the last 10 minutes, i.e. the user just proved they control the email address.
 * Password changes require it, so a stolen or unattended session can't silently lock the owner out.
 */
export async function hasRecentRecoverySession() {
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  const amr = (data?.claims?.amr ?? []) as { method: string; timestamp: number }[];
  const tenMinutesAgo = Date.now() / 1000 - 600;
  return amr.some(
    (a) => (a.method === 'otp' || a.method === 'recovery') && a.timestamp >= tenMinutesAgo,
  );
}

/**
 * Pages/layouts: the user, or a redirect to sign-in that returns to `returnTo` afterwards. A business
 * screen names its own login (Dealer, Service or Parts), so the person signs in at the door they used.
 */
export async function requireUser(
  returnTo = '/',
  signIn:
    | '/sign-in'
    | `${(typeof BUSINESS_DOORS)[(typeof OPEN_DOORS)[number]]['area']}/login` = '/sign-in',
) {
  const user = await getUser();
  if (!user) redirect(`${signIn}?next=${encodeURIComponent(safeNextPath(returnTo))}`);
  return user;
}

/**
 * Business pages/layouts: members, with at least `minRole`, of a business Carza has approved for at
 * least one kind. Staff on an admins-only page get a 404. Everyone else goes back through a business
 * front door, which works out where they belong (their application's status, or nowhere) without
 * confirming any id: the door of the first kind any business of theirs has applied for.
 */
export async function requireBusinessMember(dealershipId: string, minRole: DealerRole = 'staff') {
  const user = await requireUser(`/dealer/${dealershipId}`, '/dealer/login');
  const membership = await getBusinessMembership(dealershipId, minRole);
  if (membership) return membership;
  if (minRole !== 'staff' && (await getBusinessMembership(dealershipId))) notFound();
  const door = homeDoor(await getMyBusinesses(await createClient(), user.id));
  redirect(BUSINESS_DOORS[door].area as Route);
}

/**
 * Dealer pages: the same, for a business Carza has approved as a dealer. A member of a business that
 * has other tools but no Dealer Tools is sent to its dashboard, which lists what it does have.
 */
export async function requireDealerMember(dealershipId: string, minRole: DealerRole = 'staff') {
  const membership = await requireBusinessMember(dealershipId, minRole);
  if (membership.kinds.dealer !== 'verified')
    redirect(`/dealer/${membership.dealership.id}` as Route);
  return membership;
}

/** Service pages: the same, for a business whose service shop Carza has approved. */
export async function requireServiceMember(dealershipId: string, minRole: DealerRole = 'staff') {
  const membership = await requireBusinessMember(dealershipId, minRole);
  if (membership.kinds.service !== 'verified')
    redirect(`/dealer/${membership.dealership.id}` as Route);
  return membership;
}

/** Parts pages: the same, for a business whose parts shop Carza has approved. */
export async function requirePartsMember(dealershipId: string, minRole: DealerRole = 'staff') {
  const membership = await requireBusinessMember(dealershipId, minRole);
  if (membership.kinds.parts !== 'verified')
    redirect(`/dealer/${membership.dealership.id}` as Route);
  return membership;
}

/** Admin-only pages. Non-admins get a 404. */
export async function requireAdmin(returnTo = '/') {
  const user = await requireUser(returnTo);
  if (!(await isAdmin())) notFound();
  return user;
}

/**
 * Signs this device out, or every device the account is on (`global`). Whoever uses this one next starts
 * afresh: it also forgets the "Keep me signed in" choice (see keep-signed-in.ts) and the ZIP code picked
 * on it (Mahdy, 2026-12-12). It is signed out whatever Supabase answers; false says that Supabase didn't
 * confirm it, so other devices may not be. Only where cookies can be set: a Server Action.
 */
export async function endSession(scope: 'local' | 'global') {
  const supabase = await createClient();
  const { error } = await supabase.auth.signOut({ scope });
  const jar = await cookies();
  const names = [UNTIL_CLOSE_COOKIE, PENDING_COOKIE, BROWSER_OPEN_COOKIE, ZIP_COOKIE];
  // Supabase keeps the cookies of a session it can't renew.
  for (const name of [...sessionCookies(jar), ...names]) jar.delete(name);
  return !error;
}

/**
 * True when this session was signed in with "Keep me signed in" unticked. Alerts stay off in such a
 * session: they would go on reaching the device after the session ends, and a shared device is what
 * the box is for (see keep-signed-in.ts).
 */
export async function signedInUntilClose() {
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  return untilClose(await cookies(), data?.claims?.session_id);
}
