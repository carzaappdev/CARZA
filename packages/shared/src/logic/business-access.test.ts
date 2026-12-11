import { describe, expect, it } from 'vitest';
import {
  approvedKinds,
  businessDestination,
  businessToolsLabel,
  hasOpenApplicationFor,
  homeDoor,
  possessive,
  shopDashboardTitle,
  type BusinessMembership,
} from './business-access';

const business = (
  id: string,
  kinds: Partial<BusinessMembership['kinds']>,
  role: BusinessMembership['role'] = 'owner',
): BusinessMembership => ({
  dealershipId: id,
  name: `Business ${id}`,
  role,
  kinds: { dealer: null, service: null, parts: null, ...kinds },
});

describe('businessDestination', () => {
  it('opens the workspace only through a door whose kind Carza has approved', () => {
    const shop = [business('a', { service: 'verified' })];
    expect(businessDestination(shop, 'service', false)).toEqual({
      kind: 'dashboard',
      dealershipId: 'a',
    });
    // The same person at the other doors has no dealership and no parts business: they may apply.
    expect(businessDestination(shop, 'dealer', false)).toEqual({ kind: 'join' });
    expect(businessDestination(shop, 'parts', false)).toEqual({ kind: 'join' });
  });

  it('judges each kind on its own standing', () => {
    const both = [business('a', { dealer: 'verified', service: 'pending' })];
    expect(businessDestination(both, 'dealer', false).kind).toBe('dashboard');
    // Approved to sell cars says nothing about the service department still in review.
    expect(businessDestination(both, 'service', false)).toEqual({ kind: 'application' });
  });

  it('never opens tools for a kind that is waiting, sent back, declined or suspended', () => {
    for (const status of ['pending', 'needs_info', 'rejected', 'suspended'] as const) {
      expect(businessDestination([business('a', { parts: status })], 'parts', false).kind).toBe(
        'application',
      );
      // Staff are told nothing of the application: only that there is nothing to open.
      expect(
        businessDestination([business('a', { parts: status }, 'staff')], 'parts', false).kind,
      ).toBe('unavailable');
    }
  });

  it('lets a member of several approved businesses choose, among that kind’s only', () => {
    const many = [
      business('a', { service: 'verified' }),
      business('b', { service: 'verified' }, 'staff'),
      business('c', { dealer: 'verified' }),
    ];
    const at = businessDestination(many, 'service', false);
    expect(at.kind).toBe('choose');
    expect(at.kind === 'choose' && at.dealerships.map((d) => d.dealershipId)).toEqual(['a', 'b']);
  });

  it('sends a saved draft to be finished, and everyone else to apply', () => {
    expect(businessDestination([], 'service', true)).toEqual({ kind: 'finish' });
    expect(businessDestination([], 'service', false)).toEqual({ kind: 'join' });
  });
});

describe('approvedKinds and businessToolsLabel', () => {
  it('list only what Carza approved, in the order the tools are shown', () => {
    expect(approvedKinds({ dealer: 'suspended', service: 'verified', parts: 'verified' })).toEqual([
      'service',
      'parts',
    ]);
    expect(approvedKinds({ dealer: null, service: 'pending', parts: null })).toEqual([]);
  });

  it('name a business’s tab for what it is', () => {
    expect(businessToolsLabel(['dealer'])).toBe('Dealer Tools');
    expect(businessToolsLabel(['dealer', 'service', 'parts'])).toBe('Dealer Tools');
    expect(businessToolsLabel(['service'])).toBe('Service Tools');
    expect(businessToolsLabel(['parts'])).toBe('Parts Tools');
    expect(businessToolsLabel(['service', 'parts'])).toBe('Business Tools');
  });
});

describe('homeDoor', () => {
  it('is the door of the first kind any business of theirs has applied for', () => {
    expect(homeDoor([business('a', { service: 'suspended' })])).toBe('service');
    expect(
      homeDoor([business('a', { parts: 'pending' }), business('b', { service: 'verified' })]),
    ).toBe('service');
    expect(homeDoor([business('a', { dealer: 'rejected', service: 'verified' })])).toBe('dealer');
  });

  it('is the Dealer door for someone with no business at all', () => {
    expect(homeDoor([])).toBe('dealer');
    expect(homeDoor([business('a', {})])).toBe('dealer');
  });
});

describe('hasOpenApplicationFor', () => {
  it('is true only for an owner whose application of that kind is waiting or sent back', () => {
    expect(hasOpenApplicationFor([business('a', { service: 'pending' })], 'service')).toBe(true);
    expect(hasOpenApplicationFor([business('a', { service: 'needs_info' })], 'service')).toBe(true);
    for (const status of ['verified', 'rejected', 'suspended'] as const)
      expect(hasOpenApplicationFor([business('a', { service: status })], 'service')).toBe(false);
    // Another kind's application, or one they don't own, is not theirs to wait for.
    expect(hasOpenApplicationFor([business('a', { dealer: 'pending' })], 'service')).toBe(false);
    expect(hasOpenApplicationFor([business('a', { service: 'pending' }, 'staff')], 'service')).toBe(
      false,
    );
  });
});

describe('shopDashboardTitle', () => {
  it('names the dashboard after the company', () => {
    expect(shopDashboardTitle('Tint Citi')).toBe('Tint Citi’s Dashboard');
    expect(shopDashboardTitle(' Apex Detailing ')).toBe('Apex Detailing’s Dashboard');
  });

  it('gives a name that ends in s the apostrophe alone', () => {
    expect(possessive('Apex Motors')).toBe('Apex Motors’');
    expect(possessive('JONES')).toBe('JONES’');
    expect(shopDashboardTitle('Hank’s Wheels')).toBe('Hank’s Wheels’ Dashboard');
  });
});
