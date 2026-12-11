import { describe, expect, it } from 'vitest';
import {
  canonicalPath,
  comingSoonEnabled,
  hiddenForLaunch,
  openDuringComingSoon,
  routeRedirect,
} from './route-guard';

describe('routeRedirect', () => {
  it('sends signed-out users on protected routes to sign-in with a safe next', () => {
    expect(routeRedirect('/account/listings', '?tab=drafts', false)).toBe(
      '/sign-in?next=%2Faccount%2Flistings%3Ftab%3Ddrafts',
    );
    expect(routeRedirect('/account', '', false)).toBe('/sign-in?next=%2Faccount');
    expect(routeRedirect('/messages/abc', '', false)).toBe('/sign-in?next=%2Fmessages%2Fabc');
  });

  it('sends signed-out visitors to the dealer area to Dealer Login, not the members’ sign-in', () => {
    expect(routeRedirect('/dealer', '', false)).toBe('/dealer/login?next=%2Fdealer');
    expect(routeRedirect('/dealer/d1/inventory', '?tab=sold', false)).toBe(
      '/dealer/login?next=%2Fdealer%2Fd1%2Finventory%3Ftab%3Dsold',
    );
    expect(routeRedirect('/dealer/application', '', false)).toBe(
      '/dealer/login?next=%2Fdealer%2Fapplication',
    );
  });

  it('gives the Service and Parts areas their own front doors, like the dealer one', () => {
    for (const area of ['/service-shop', '/parts-shop']) {
      // Signed out, anything inside goes to that area's own login, with the way back.
      expect(routeRedirect(area, '', false)).toBe(`${area}/login?next=${encodeURIComponent(area)}`);
      expect(routeRedirect(`${area}/application`, '', false)).toBe(
        `${area}/login?next=${encodeURIComponent(`${area}/application`)}`,
      );
      // The door itself is open: that is where a shop signs in or applies.
      expect(routeRedirect(`${area}/login`, '', false)).toBeNull();
      expect(routeRedirect(`${area}/join`, '?kind=x', false)).toBeNull();
      expect(routeRedirect(`${area}/login/`, '', false)).toBeNull();
      // Nothing beneath the door, and no look-alike, is open.
      expect(routeRedirect(`${area}/login/x`, '', false)).not.toBeNull();
      expect(routeRedirect(`${area}/joinx`, '', false)).not.toBeNull();
      // Signed in, the guard leaves it to the pages.
      expect(routeRedirect(area, '', true)).toBeNull();
    }
    // The public Parts store and Services directory are not business areas.
    expect(routeRedirect('/parts', '', false)).toBeNull();
    expect(routeRedirect('/parts/services', '', false)).toBeNull();
    expect(routeRedirect('/parts-shopping', '', false)).toBeNull();
  });

  it('leaves the dealer front door open: that is where dealers sign in or apply', () => {
    expect(routeRedirect('/dealer/login', '', false)).toBeNull();
    expect(routeRedirect('/dealer/login', '?next=/dealer', false)).toBeNull();
    expect(routeRedirect('/dealer/join', '', false)).toBeNull();
    // Not a way round the guard for anything else.
    expect(routeRedirect('/dealer/loginx', '', false)).toBe(
      '/dealer/login?next=%2Fdealer%2Floginx',
    );
    expect(routeRedirect('/dealer/login/', '', false)).toBeNull();
    expect(routeRedirect('/dealer/login/d1', '', false)).not.toBeNull();
    expect(routeRedirect('/dealer/login/../d1', '', false)).not.toBeNull();
  });

  it('opens an invitation link to someone who is not logged in yet, and nothing near it', () => {
    const token = 'a1'.repeat(32);
    expect(routeRedirect(`/dealer/invite/${token}`, '', false)).toBeNull();
    expect(routeRedirect(`/dealer/invite/${token}/`, '', false)).toBeNull();
    for (const path of [
      '/dealer/invite',
      '/dealer/invite/short',
      `/dealer/invite/${token}/d1`,
      `/dealer/invite/${token.toUpperCase()}`,
      `/dealer/invite/${token}0`,
    ])
      expect(routeRedirect(path, '', false)).toMatch(/^\/dealer\/login\?next=/);
  });

  it('does not treat lookalike paths as protected', () => {
    expect(routeRedirect('/accounting', '', false)).toBeNull();
    expect(routeRedirect('/dealers/some-dealer', '', false)).toBeNull();
  });

  it('lets signed-in users through', () => {
    expect(routeRedirect('/account', '', true)).toBeNull();
  });

  it('never redirects away from sign-in (that could loop with a revoked session)', () => {
    expect(routeRedirect('/sign-in', '?next=/dealer', true)).toBeNull();
    expect(routeRedirect('/sign-in', '', false)).toBeNull();
  });

  it('sends an auth code that landed on the home page to the callback', () => {
    expect(routeRedirect('/', '?code=abc', false)).toBe('/auth/callback?code=abc');
    expect(routeRedirect('/', '?feed=following', true)).toBeNull();
  });

  it('leaves public routes alone', () => {
    expect(routeRedirect('/', '', false)).toBeNull();
    expect(routeRedirect('/listings/123', '', true)).toBeNull();
  });
});

describe('hiddenForLaunch', () => {
  it('hides News and Parts & Services in the launch app, and nothing in the full experience', () => {
    for (const path of [
      '/news',
      '/parts',
      '/search',
      '/dealer/abc',
      '/collections/abc',
      '/account/collections',
      '/dealer/login',
      '/dealer/join',
      '/service-shop/login',
      '/service-shop/join',
      '/parts-shop/login',
      '/parts-shop',
      '/account/dealer-applications',
      '/account/dealer-applications/abc',
      '/account/shop-applications',
      '/account/shop-applications/service/abc',
    ]) {
      expect(hiddenForLaunch(path, false), path).toBe(true);
      expect(hiddenForLaunch(path, true), path).toBe(false);
    }
  });

  it('switches off the marketplace, selling and dealer areas', () => {
    for (const path of [
      '/search',
      '/listings/abc',
      '/dealers/x',
      '/dealer',
      '/dealer/d1/inventory',
      '/account/listings/new',
      '/account/saved',
      '/account/test-drives',
      '/account/offers',
      '/account/dealer-applications',
      '/account/email-log',
    ]) {
      expect(hiddenForLaunch(path)).toBe(true);
    }
  });

  it('keeps the launch app reachable', () => {
    for (const path of [
      '/',
      '/reels',
      '/events',
      '/p/abc',
      '/u/someone',
      '/messages',
      '/messages/abc',
      '/account',
      '/account/settings',
      '/sign-in',
      '/searchable',
    ]) {
      expect(hiddenForLaunch(path)).toBe(false);
    }
  });
});

describe('canonicalPath', () => {
  it('spells out letters, digits and - . _ ~ that were percent-encoded for no reason', () => {
    expect(canonicalPath('/%73earch')).toBe('/search');
    expect(canonicalPath('/%61ccount/collections')).toBe('/account/collections');
    expect(canonicalPath('/%64%65%61%6C%65%72/abc')).toBe('/dealer/abc');
    expect(canonicalPath('/%6e%65%77%73')).toBe('/news');
    expect(canonicalPath('/u/%6Dahdy')).toBe('/u/mahdy');
    expect(canonicalPath('/a%2Db%2Ec%5Fd%7Ee/%30%39')).toBe('/a-b.c_d~e/09');
  });

  it('means a disguised address is judged like the plain one', () => {
    expect(hiddenForLaunch(canonicalPath('/%73earch'), false)).toBe(true);
    expect(hiddenForLaunch(canonicalPath('/%61ccount/%63ollections'), false)).toBe(true);
    expect(routeRedirect(canonicalPath('/%61ccount/garage'), '', false)).toBe(
      '/sign-in?next=%2Faccount%2Fgarage',
    );
  });

  it('leaves everything else exactly as it was', () => {
    for (const path of [
      '/',
      '/search',
      '/u/mahdy',
      // Encoded characters that are not plain letters stay encoded: decoding them would change
      // what the address means, or send the browser round in circles.
      '/t/caf%C3%A9',
      '/t/two%20words',
      '/listings/a%2Fb',
      '/x%3Fy%23z',
      '/100%25',
      // Not valid encodings at all.
      '/%',
      '/%zz',
      '/%7',
    ]) {
      expect(canonicalPath(path), path).toBe(path);
    }
  });
});

describe('Coming Soon', () => {
  it('is on only for the exact value "true"', () => {
    expect(comingSoonEnabled('true')).toBe(true);
    expect(comingSoonEnabled('false')).toBe(false);
    expect(comingSoonEnabled('1')).toBe(false);
    expect(comingSoonEnabled(undefined)).toBe(false);
  });

  it('covers the home page and every app page', () => {
    for (const path of [
      '/',
      '/reels',
      '/events/123',
      '/p/abc',
      '/u/someone',
      '/account',
      '/account/garage',
      '/messages',
      '/listings/1',
      '/sign-up',
      '/welcome',
      '/join/someone',
    ]) {
      expect(openDuringComingSoon(path)).toBe(false);
    }
  });

  it('keeps the screen, waitlist API, legal pages, sign-in and auth callbacks open', () => {
    for (const path of [
      '/coming-soon',
      '/api/waitlist',
      '/auth/callback',
      '/auth/confirm',
      '/sign-in',
      '/reset-password',
      '/privacy',
      '/terms',
      '/guidelines',
      '/play',
      '/coastal-drive-assets/game.js',
    ]) {
      expect(openDuringComingSoon(path)).toBe(true);
    }
    expect(openDuringComingSoon('/', '?code=abc')).toBe(true);
  });

  it('keeps the files browsers fetch on their own open', () => {
    for (const path of [
      '/sw.js',
      '/manifest.webmanifest',
      '/robots.txt',
      '/icon.png',
      '/apple-icon.png',
      '/opengraph-image-1a2b3c',
      '/brand/carza-mark-white.png',
      '/icons/icon-192.png',
    ]) {
      expect(openDuringComingSoon(path)).toBe(true);
    }
  });

  it('does not open lookalike paths', () => {
    expect(openDuringComingSoon('/coming-soon-not')).toBe(false);
    expect(openDuringComingSoon('/termsx')).toBe(false);
    expect(openDuringComingSoon('/apix')).toBe(false);
  });
});
