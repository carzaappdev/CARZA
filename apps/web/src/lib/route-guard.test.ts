import { describe, expect, it } from 'vitest';
import { hiddenForLaunch, routeRedirect } from './route-guard';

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
  it('hides News and Parts & Services in the launch app, and nothing in the full experience', () => {
    for (const path of [
      '/news',
      '/parts',
      '/search',
      '/dealer/abc',
      '/collections/abc',
      '/account/collections',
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
