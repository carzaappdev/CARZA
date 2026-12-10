import { describe, expect, it } from 'vitest';
import {
  dealerDestination,
  dealerDoorMark,
  dealerReviewActions,
  markedDealership,
  type DealerMembership,
} from './dealer-access';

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

describe('the dealer login’s mark', () => {
  const dealership = '6f1c2d3e-4a5b-4c6d-8e7f-9a0b1c2d3e4f';
  const login = '0b5c9a1e-1f2d-4c3b-9a8e-7d6c5b4a3f21';
  const mark = dealerDoorMark(dealership, login);

  it('names its dealership in the login it was set in', () => {
    expect(markedDealership(mark, login)).toBe(dealership);
  });

  it('means nothing in any other login, or signed out', () => {
    expect(markedDealership(mark, 'a1b2c3d4-0000-4000-8000-000000000000')).toBeNull();
    expect(markedDealership(mark, null)).toBeNull();
  });

  it('means nothing unless it is exactly a dealership id and a login id', () => {
    for (const bad of [
      undefined,
      '',
      dealership,
      `${dealership}.`,
      `.${login}`,
      `${dealership}.${login}.extra`,
      `not-an-id.${login}`,
      `../../admin.${login}`,
      'x'.repeat(100_000),
    ])
      expect(markedDealership(bad, login), String(bad).slice(0, 40)).toBeNull();
  });
});
