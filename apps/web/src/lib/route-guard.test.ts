import { describe, expect, it } from 'vitest';
import {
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
    expect(routeRedirect('/dealer', '', false)).toBe('/sign-in?next=%2Fdealer');
    expect(routeRedirect('/messages/abc', '', false)).toBe('/sign-in?next=%2Fmessages%2Fabc');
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
  it('switches off the marketplace, selling and dealer areas', () => {
    for (const path of [
      '/search',
      '/listings/abc',
      '/dealers/x',
      '/dealer',
      '/dealer/d1/inventory',
      '/account/listings/new',
      '/account/saved',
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
