import { describe, expect, it } from 'vitest';
import { dealerDestination, dealerReviewActions, type DealerMembership } from './dealer-access';

const member = (over: Partial<DealerMembership> = {}): DealerMembership => ({
  dealershipId: 'd1',
  name: 'Lakeside Motors',
  role: 'staff',
  status: 'verified',
  ...over,
});

describe('dealerDestination', () => {
  it('opens the dashboard for a member of one approved dealership, whatever their role', () => {
    for (const role of ['staff', 'admin', 'owner'] as const)
      expect(dealerDestination([member({ role })], false)).toEqual({
        kind: 'dashboard',
        dealershipId: 'd1',
      });
  });

  it('never opens Dealer Tools for a dealership that is not approved', () => {
    for (const status of ['pending', 'needs_info', 'rejected', 'suspended'] as const) {
      expect(dealerDestination([member({ role: 'owner', status })], false).kind, status).toBe(
        'application',
      );
      expect(dealerDestination([member({ role: 'staff', status })], false).kind, status).toBe(
        'unavailable',
      );
      expect(dealerDestination([member({ role: 'admin', status })], false).kind, status).toBe(
        'unavailable',
      );
    }
  });

  it('sends someone with no dealership to the application, and a saved draft to be finished', () => {
    expect(dealerDestination([], false)).toEqual({ kind: 'join' });
    expect(dealerDestination([], true)).toEqual({ kind: 'finish' });
  });

  it('does not submit a second application over one that already exists', () => {
    expect(dealerDestination([member({ role: 'owner', status: 'pending' })], true).kind).toBe(
      'application',
    );
  });

  it('lets a member of several approved dealerships choose, listing only the approved ones', () => {
    const result = dealerDestination(
      [
        member({ dealershipId: 'a' }),
        member({ dealershipId: 'b', role: 'owner' }),
        member({ dealershipId: 'c', role: 'owner', status: 'suspended' }),
      ],
      false,
    );
    expect(result.kind).toBe('choose');
    expect(result.kind === 'choose' && result.dealerships.map((d) => d.dealershipId)).toEqual([
      'a',
      'b',
    ]);
  });

  it('prefers an approved dealership over a second application still in review', () => {
    expect(
      dealerDestination(
        [
          member({ dealershipId: 'ok' }),
          member({ dealershipId: 'new', role: 'owner', status: 'pending' }),
        ],
        false,
      ),
    ).toEqual({ kind: 'dashboard', dealershipId: 'ok' });
  });
});

describe('dealerReviewActions', () => {
  const noSite = { address: null, reviewed: false };

  it('offers only the decisions that make sense for each state', () => {
    expect(dealerReviewActions('pending', noSite)).toEqual(['approve', 'request_info', 'decline']);
    expect(dealerReviewActions('needs_info', noSite)).toEqual(['approve', 'decline']);
    expect(dealerReviewActions('verified', noSite)).toEqual(['suspend']);
    expect(dealerReviewActions('suspended', noSite)).toEqual(['reinstate']);
    expect(dealerReviewActions('rejected', noSite)).toEqual(['reopen']);
  });

  it('offers a website review only when an approved dealership changed its website', () => {
    expect(
      dealerReviewActions('verified', { address: 'https://x.example', reviewed: false }),
    ).toEqual(['review_website', 'suspend']);
    expect(
      dealerReviewActions('verified', { address: 'https://x.example', reviewed: true }),
    ).toEqual(['suspend']);
  });
});
