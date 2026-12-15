import type { DealerRole, VerificationStatus } from '../constants/enums';
import { dealerDestination, type DealerDestination } from './dealer-access';

/**
 * What a business can be on Carza. One business can hold several kinds under the same login and team
 * (the owner, 2026-12-10), and Carza approves each kind separately.
 */
export const BUSINESS_KINDS = ['dealer', 'service', 'parts'] as const;
export type BusinessKind = (typeof BUSINESS_KINDS)[number];

/** One business a person belongs to, and where each kind stands with Carza. Null: never applied. */
export type BusinessMembership = {
  dealershipId: string;
  name: string;
  role: DealerRole;
  kinds: Record<BusinessKind, VerificationStatus | null>;
};

/**
 * Where a business login leads once someone has signed in, for the door they came through (Dealer,
 * Service or Parts Login). The rules are dealerDestination's, read off that one kind's standing: a
 * business that never applied for this kind does not count at this door, whatever else Carza has
 * approved it for. Worked out on the server from the database; nothing typed or picked decides it.
 */
export function businessDestination(
  memberships: readonly BusinessMembership[],
  door: BusinessKind,
  hasDraft: boolean,
): DealerDestination {
  return dealerDestination(
    memberships.flatMap((m) => {
      const status = m.kinds[door];
      return status ? [{ dealershipId: m.dealershipId, name: m.name, role: m.role, status }] : [];
    }),
    hasDraft,
  );
}

/**
 * Whether this person already has an application of this kind open (waiting, or sent back): one at a
 * time, as for a dealership (hasOpenApplication).
 */
export const hasOpenApplicationFor = (
  memberships: readonly BusinessMembership[],
  kind: BusinessKind,
) =>
  memberships.some(
    (m) => m.role === 'owner' && (m.kinds[kind] === 'pending' || m.kinds[kind] === 'needs_info'),
  );

/**
 * The door someone belongs at when none was named (they opened a workspace that isn't open to them):
 * the first kind any business of theirs has applied for, and the Dealer door for everyone else.
 */
export const homeDoor = (memberships: readonly BusinessMembership[]): BusinessKind =>
  BUSINESS_KINDS.find((kind) => memberships.some((m) => m.kinds[kind] !== null)) ?? 'dealer';

/** The kinds Carza has approved a business for, in the order the tools are listed. */
export const approvedKinds = (kinds: Record<BusinessKind, VerificationStatus | null>) =>
  BUSINESS_KINDS.filter((kind) => kinds[kind] === 'verified');

/**
 * Whether a shop was added to a business, rather than being all the business is: the business has
 * applied to sell cars, or runs the other kind of shop as well. Such a shop's application says nothing
 * about the business itself (its name, address and contacts are the business's own, in its settings),
 * so it is corrected with the shorter form. The database decides the same way (is_added_shop).
 */
export const isAddedShop = (kinds: BusinessMembership['kinds'], kind: BusinessKind) =>
  BUSINESS_KINDS.some((other) => other !== kind && kinds[other] !== null);

/**
 * Whether this person can ask to add a shop of this kind to this business: they own it, Carza has
 * approved it for something, and it has no shop of this kind. The database checks all of it again
 * (add_service_shop, add_parts_shop).
 */
export const canAddShop = (business: BusinessMembership, kind: Exclude<BusinessKind, 'dealer'>) =>
  business.role === 'owner' &&
  business.kinds[kind] === null &&
  approvedKinds(business.kinds).length > 0;

/**
 * Whether a shop of this kind could be added to this business later, though not yet: they own it, it
 * has no shop of this kind, and Carza is still deciding about the first thing it applied for. Worth
 * telling someone who is about to apply as a separate business instead.
 */
export const awaitsFirstApproval = (
  business: BusinessMembership,
  kind: Exclude<BusinessKind, 'dealer'>,
) =>
  business.role === 'owner' &&
  business.kinds[kind] === null &&
  approvedKinds(business.kinds).length === 0 &&
  BUSINESS_KINDS.some(
    (other) => business.kinds[other] === 'pending' || business.kinds[other] === 'needs_info',
  );

/**
 * A business's name as the owner of something: "Apex Detailing’s", "Apex Motors’" (a name that already
 * ends in s takes the apostrophe alone).
 */
export const possessive = (name: string) => `${name}${/s$/i.test(name) ? '’' : '’s'}`;

/**
 * What a shop's own dashboard is called: its company's name (the owner, 2026-12-11), "Apex Detailing’s
 * Dashboard". A dealership's stays the approved "Dealer Dashboard", whatever else it runs.
 */
export const shopDashboardTitle = (name: string) => `${possessive(name.trim())} Dashboard`;

const TOOLS: Record<BusinessKind, string> = {
  dealer: 'Dealer Tools',
  service: 'Service Tools',
  parts: 'Parts Tools',
};

/**
 * The one kind a business's own tools are named for: its dealership whatever it adds, or its only
 * shop. Null for a business with both a service shop and a parts shop and no dealership.
 */
export function leadingKind(approved: readonly BusinessKind[]): BusinessKind | null {
  if (approved.includes('dealer')) return 'dealer';
  return approved.length === 1 ? (approved[0] ?? null) : null;
}

/**
 * What a business's own tab is called. A dealership keeps "Dealer Tools" whatever it adds; a shop with
 * one kind is named for it; a shop with both Service and Parts gets the neutral name.
 */
export function businessToolsLabel(approved: readonly BusinessKind[]) {
  const kind = leadingKind(approved);
  return kind ? TOOLS[kind] : 'Business Tools';
}
