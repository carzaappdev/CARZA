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

/** The kinds Carza has approved a business for, in the order the tools are listed. */
export const approvedKinds = (kinds: Record<BusinessKind, VerificationStatus | null>) =>
  BUSINESS_KINDS.filter((kind) => kinds[kind] === 'verified');

const TOOLS: Record<BusinessKind, string> = {
  dealer: 'Dealer Tools',
  service: 'Service Tools',
  parts: 'Parts Tools',
};

/**
 * What a business's own tab is called. A dealership keeps "Dealer Tools" whatever it adds; a shop with
 * one kind is named for it; a shop with both Service and Parts gets the neutral name.
 */
export function businessToolsLabel(approved: readonly BusinessKind[]) {
  if (approved.includes('dealer')) return TOOLS.dealer;
  return approved.length === 1 && approved[0] ? TOOLS[approved[0]] : 'Business Tools';
}
