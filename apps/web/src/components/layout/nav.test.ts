import { Gamepad2Icon } from 'lucide-react';
import { describe, expect, it } from 'vitest';
import {
  COMMUNITY_TABS,
  DEALER_SECTIONS,
  MARKETPLACE_TABS,
  dealerNav,
  dealerTabs,
  isActive,
  isReelPlayer,
  sectionTitle,
  TAB_BAR,
  tabBar,
  timedForVisitors,
} from './nav';

const activeLabels = (items: typeof TAB_BAR, pathname: string) =>
  items.filter((item) => isActive(item, pathname, items)).map((item) => item.label);

describe('isActive', () => {
  it('has the four launch tabs unless the full-experience flag is set', () => {
    expect(TAB_BAR.map((t) => t.label)).toEqual(['Feed', 'Reels', 'Events', 'Garage']);
  });

  it('marks Garage on your garage pages but not on a public car page', () => {
    expect(activeLabels(TAB_BAR, '/account/garage')).toEqual(['Garage']);
    expect(activeLabels(TAB_BAR, '/account/garage/new')).toEqual(['Garage']);
    expect(activeLabels(TAB_BAR, '/garage/abc')).toEqual([]);
  });

  it('marks Feed only on the exact root', () => {
    expect(activeLabels(TAB_BAR, '/')).toEqual(['Feed']);
    expect(activeLabels(TAB_BAR, '/events')).toEqual(['Events']);
    expect(activeLabels(TAB_BAR, '/p/123')).toEqual([]);
  });

  it('keeps the tab active on nested pages', () => {
    expect(activeLabels(TAB_BAR, '/events/abc')).toEqual(['Events']);
  });

  it('does not match on a shared prefix that is not a path segment', () => {
    expect(activeLabels(TAB_BAR, '/reelsy')).toEqual([]);
  });

  it('marks the dealer dashboard only on its root', () => {
    const nav = dealerNav('d1', true);
    expect(activeLabels(nav, '/dealer/d1')).toEqual(['Dashboard']);
    expect(activeLabels(nav, '/dealer/d1/inventory/new')).toEqual(['Inventory']);
  });

  it('lists a service shop’s own tools, and never the dealer’s, for a business that sells no cars', () => {
    const nav = dealerNav('d1', true, ['service']);
    expect(nav.map((i) => i.label)).toEqual([
      'Dashboard',
      'Service listing',
      'Messages',
      'Team',
      'Settings',
    ]);
    expect(activeLabels(nav, '/dealer/d1/service')).toEqual(['Service listing']);
    expect(activeLabels(nav, '/dealer/d1/service/messages/abc')).toEqual(['Messages']);
    // Staff answer messages; the listing's page refuses them, and Team and Settings aren't listed.
    expect(dealerNav('d1', false, ['service']).map((i) => i.label)).toEqual([
      'Dashboard',
      'Service listing',
      'Messages',
    ]);
  });

  it('lists both sets for a dealership that also runs a service shop, and tells its inboxes apart', () => {
    const labels = dealerNav('d1', false, ['dealer', 'service']).map((i) => i.label);
    expect(labels).toEqual([
      'Dashboard',
      'Inventory',
      'Activity',
      'Leads',
      'Test drives',
      'Performance',
      'Service listing',
      'Service messages',
    ]);
  });

  it('lists a parts shop’s page and prices, for its whole team', () => {
    const nav = dealerNav('d1', true, ['parts']);
    expect(nav.map((i) => i.label)).toEqual([
      'Dashboard',
      'Shop page',
      'Prices',
      'Team',
      'Settings',
    ]);
    expect(activeLabels(nav, '/dealer/d1/parts')).toEqual(['Shop page']);
    expect(activeLabels(nav, '/dealer/d1/parts/prices')).toEqual(['Prices']);
    // Staff set prices too; Team and Settings aren't listed for them.
    expect(dealerNav('d1', false, ['parts']).map((i) => i.label)).toEqual([
      'Dashboard',
      'Shop page',
      'Prices',
    ]);
    // A business with both kinds of shop has each set, the service one first.
    expect(dealerNav('d1', false, ['service', 'parts']).map((i) => i.label)).toEqual([
      'Dashboard',
      'Service listing',
      'Messages',
      'Shop page',
      'Prices',
    ]);
  });

  it('lists Team and Settings in Dealer Tools for the owner and admins only', () => {
    const labels = (manages: boolean) => dealerNav('d1', manages).map((i) => i.label);
    expect(labels(true)).toEqual(expect.arrayContaining(['Team', 'Settings']));
    expect(labels(false)).not.toEqual(expect.arrayContaining(['Team']));
    expect(labels(false)).not.toEqual(expect.arrayContaining(['Settings']));
    expect(labels(false)).toEqual(expect.arrayContaining(['Inventory', 'Leads', 'Activity']));
  });
});

describe('tabBar', () => {
  const labels = (creator: boolean, full: boolean) =>
    tabBar(creator, null, full).map((t) => t.label);

  it('has the five decided tabs, in order: Community, Marketplace, My Garage, Profile, Coastal Drive', () => {
    // News moved inside Community on 2026-12-17.
    expect(labels(false, true)).toEqual([
      'Community',
      'Marketplace',
      'My Garage',
      'Profile',
      'Coastal Drive',
    ]);
  });

  it('marks My Garage and Profile as the members’ own; the rest are open to a visitor', () => {
    // What a visitor is shown: nobody signed in, so no username and no Creator status. Community is open
    // to them for a look each day (2026-12-17).
    const tabs = tabBar(false, null, true);
    expect(tabs.filter((t) => t.members).map((t) => t.label)).toEqual(['My Garage', 'Profile']);
    expect(tabs.filter((t) => !t.members).map((t) => t.label)).toEqual([
      'Community',
      'Marketplace',
      'Coastal Drive',
    ]);
  });

  it('puts Coastal Drive last, right of Profile: a controller that opens the game as a page of its own', () => {
    for (const creator of [true, false]) {
      const tabs = tabBar(creator, 'marcus', true);
      expect(tabs.at(-2)?.label).toBe('Profile');
      const game = tabs.at(-1);
      expect(game?.label).toBe('Coastal Drive');
      expect(game?.href).toBe('/play');
      expect(game?.Icon).toBe(Gamepad2Icon);
      // The game is a full-screen page outside the app's frame: a real page load, never an in-app one.
      expect(game?.standalone).toBe(true);
      expect(tabs.filter((t) => t.standalone)).toHaveLength(1);
    }
  });

  it('gives approved Creators Collections where everyone else has My Garage', () => {
    expect(labels(true, true)).toEqual([
      'Community',
      'Marketplace',
      'Collections',
      'Profile',
      'Coastal Drive',
    ]);
  });

  it('keeps five tabs, and the Collections tab is active on the Creator’s own collections', () => {
    const tabs = tabBar(true, 'jordan', true);
    expect(tabs).toHaveLength(5);
    expect(activeLabels(tabs, '/account/collections')).toEqual(['Collections']);
    // Creators keep their garage cars; that screen belongs to their profile now.
    expect(activeLabels(tabs, '/account/garage')).toEqual(['Profile']);
  });

  it('has no Parts or Services tab at the bottom: both are sections of Marketplace', () => {
    const tabs = tabBar(false, 'marcus', true);
    for (const label of ['Parts', 'Services', 'Parts & Services'])
      expect(tabs.map((t) => t.label)).not.toContain(label);
    for (const path of ['/search', '/listings/abc', '/parts', '/parts/services', '/parts/c/brakes'])
      expect(activeLabels(tabs, path), path).toEqual(['Marketplace']);
  });

  it('keeps News, events, reels, builds and posts under Community', () => {
    const tabs = tabBar(false, 'marcus', true);
    for (const path of [
      '/',
      '/news',
      '/reels',
      '/reels/abc',
      '/events',
      '/events/abc',
      '/builds',
      '/p/abc',
    ])
      expect(activeLabels(tabs, path), path).toEqual(['Community']);
    expect(tabs.map((t) => t.label)).not.toContain('News');
  });

  it('times a visitor’s browsing of Community, not a single event or post opened by its link', () => {
    for (const path of [
      '/',
      '/news',
      '/events',
      '/reels',
      '/reels/abc',
      '/builds',
      '/explore',
      '/t/e46',
    ])
      expect(timedForVisitors(path), path).toBe(true);
    for (const path of [
      '/events/abc',
      '/p/abc',
      '/search',
      '/parts',
      '/u/marcus',
      '/account/garage',
      '/play',
      '/tabs',
    ])
      expect(timedForVisitors(path), path).toBe(false);
  });

  it('marks Profile on your own profile and account pages, and My Garage on your garage', () => {
    const tabs = tabBar(false, 'marcus', true);
    expect(activeLabels(tabs, '/u/marcus')).toEqual(['Profile']);
    expect(activeLabels(tabs, '/u/marcus/followers')).toEqual(['Profile']);
    expect(activeLabels(tabs, '/account/settings')).toEqual(['Profile']);
    expect(activeLabels(tabs, '/account/garage')).toEqual(['My Garage']);
    expect(activeLabels(tabs, '/account/garage/new')).toEqual(['My Garage']);
    // Someone else's profile is not yours.
    expect(activeLabels(tabs, '/u/marcusx')).toEqual([]);
    expect(activeLabels(tabs, '/u/priya')).toEqual([]);
  });

  it('sends Profile straight to your own profile once it knows who you are', () => {
    const profile = (username: string | null) =>
      tabBar(false, username, true).find((t) => t.label === 'Profile')?.href;
    // /account only redirects there, so linking to it costs a second trip to the server.
    expect(profile('marcus')).toBe('/u/marcus');
    // Signed out, or no username yet: /account works out where you belong.
    expect(profile(null)).toBe('/account');
  });

  it('lights the right tab however long the username is', () => {
    const tabs = tabBar(false, 'a-very-long-username-indeed', true);
    expect(activeLabels(tabs, '/u/a-very-long-username-indeed')).toEqual(['Profile']);
    expect(activeLabels(tabs, '/account/settings')).toEqual(['Profile']);
    expect(activeLabels(tabs, '/account/garage')).toEqual(['My Garage']);
    expect(activeLabels(tabs, '/account/garage/new')).toEqual(['My Garage']);
  });

  it('has nothing dealer-only in the consumer tabs', () => {
    for (const creator of [true, false])
      for (const tab of tabBar(creator, 'marcus', true)) {
        expect(tab.href.startsWith('/dealer')).toBe(false);
        expect(tab.also?.some((p) => p === '/dealer' || p.startsWith('/dealer/')) ?? false).toBe(
          false,
        );
      }
  });

  it('leaves the launch app’s four tabs alone, Creator or not: no game tab there', () => {
    expect(labels(true, false)).toEqual(['Feed', 'Reels', 'Events', 'Garage']);
    expect(labels(false, false)).toEqual(['Feed', 'Reels', 'Events', 'Garage']);
    expect(tabBar(false, 'marcus', false).some((t) => t.standalone)).toBe(false);
  });
});

describe('dealerTabs', () => {
  const tabs = dealerTabs('d1');

  it('are Dealer Tools, then Marketplace and Community (with News inside it)', () => {
    expect(tabs.map((t) => [t.label, t.href])).toEqual([
      ['Dealer Tools', '/dealer/d1'],
      ['Marketplace', '/search'],
      ['Community', '/'],
    ]);
  });

  it('name a shop’s own tools first, with the same two sections after', () => {
    const shop = dealerTabs('d1', 'Service Tools');
    expect(shop.map((t) => t.label)).toEqual(['Service Tools', 'Marketplace', 'Community']);
    expect(shop.slice(1)).toEqual(tabs.slice(1));
    expect(activeLabels(shop, '/dealer/d1/service/messages/abc')).toEqual(['Service Tools']);
    // A shop's own public page is part of Marketplace → Services, not of its tools.
    expect(activeLabels(shop, '/parts/services/shop/apex-detailing')).toEqual(['Marketplace']);
  });

  it('are the same sections members have, not copies of them', () => {
    const members = tabBar(false, null, true);
    for (const label of ['Marketplace', 'Community'])
      expect(tabs.find((t) => t.label === label)).toBe(members.find((t) => t.label === label));
    expect(DEALER_SECTIONS).toEqual(tabs.slice(1));
  });

  it('mark Dealer Tools on every dealer screen, and each section on its own screens', () => {
    for (const path of ['/dealer/d1', '/dealer/d1/inventory/new', '/dealer/d1/leads/abc'])
      expect(activeLabels(tabs, path), path).toEqual(['Dealer Tools']);
    for (const path of ['/search', '/listings/abc', '/dealers/lakeside', '/parts/services'])
      expect(activeLabels(tabs, path), path).toEqual(['Marketplace']);
    for (const path of ['/', '/news', '/reels', '/events/abc', '/builds'])
      expect(activeLabels(tabs, path), path).toEqual(['Community']);
    // Another dealership's screens, and a member's own pages, are none of the three.
    expect(activeLabels(tabs, '/dealer/d2')).toEqual([]);
    expect(activeLabels(tabs, '/account/garage')).toEqual([]);
  });

  it('leave the members’ tabs out: no My Garage, Profile or game', () => {
    expect(tabs).toHaveLength(3);
    for (const label of ['My Garage', 'Collections', 'Profile', 'Coastal Drive'])
      expect(tabs.map((t) => t.label)).not.toContain(label);
    expect(tabs.some((t) => t.standalone)).toBe(false);
  });
});

describe('section rows inside a tab', () => {
  it('Community has Community, News and Events: News took Watch’s place (2026-12-17)', () => {
    expect(COMMUNITY_TABS.map((t) => [t.label, t.href])).toEqual([
      ['Community', '/'],
      ['News', '/news'],
      ['Events', '/events'],
    ]);
  });

  it('Marketplace has Cars, Parts and Services, each a section of its own', () => {
    expect(MARKETPLACE_TABS.map((t) => [t.label, t.href])).toEqual([
      ['Cars', '/search'],
      ['Parts', '/parts'],
      ['Services', '/parts/services'],
    ]);
  });
});

describe('sectionTitle', () => {
  const tabs = tabBar(false, 'marcus', true);

  it('names the tab you are in', () => {
    expect(sectionTitle('/search', tabs)).toEqual({ label: 'Marketplace', href: '/search' });
    // News is inside Community, whose screens show the CARZA logo rather than a name.
    expect(sectionTitle('/news', tabs)).toBeNull();
    expect(sectionTitle('/account/garage', tabs)).toEqual({
      label: 'My Garage',
      href: '/account/garage',
    });
  });

  it('names Profile on your account pages and links to the profile itself', () => {
    expect(sectionTitle('/account/settings', tabs)).toEqual({
      label: 'Profile',
      href: '/u/marcus',
    });
  });

  it('names Marketplace on the Parts and Services screens too: they are its sections', () => {
    for (const path of [
      '/parts',
      '/parts/all',
      '/parts/c/brakes',
      '/parts/services',
      '/parts/services/detailing',
    ])
      expect(sectionTitle(path, tabs), path).toEqual({ label: 'Marketplace', href: '/search' });
    expect(sectionTitle('/partsbin', tabs)).toBeNull();
  });

  it('is null on Community and outside every tab, where the wordmark shows', () => {
    expect(sectionTitle('/', tabs)).toBeNull();
    expect(sectionTitle('/reels', tabs)).toBeNull();
    expect(sectionTitle('/p/123', tabs)).toBeNull();
  });
});

describe('isReelPlayer', () => {
  it('is true on the reels feed and a single reel, not the uploader', () => {
    expect(isReelPlayer('/reels')).toBe(true);
    expect(isReelPlayer('/reels/0b5c9a1e-1f2d-4c3b-9a8e-7d6c5b4a3f21')).toBe(true);
    expect(isReelPlayer('/reels/new')).toBe(false);
    expect(isReelPlayer('/')).toBe(false);
    expect(isReelPlayer('/events')).toBe(false);
  });
});
