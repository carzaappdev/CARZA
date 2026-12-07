import type { Route } from 'next';
import {
  CalendarClockIcon,
  CalendarDaysIcon,
  CarFrontIcon,
  ClapperboardIcon,
  HomeIcon,
  LayoutDashboardIcon,
  MessageSquareIcon,
  NewspaperIcon,
  SettingsIcon,
  StoreIcon,
  UsersIcon,
  WrenchIcon,
  type LucideIcon,
} from 'lucide-react';
// Relative, not '@/': the unit tests load this file without the path alias.
import { FULL_EXPERIENCE } from '../../lib/stage';

export const SEARCH_HREF: Route = '/search';

export type NavItem = {
  href: Route;
  label: string;
  /** A shorter label for the phone tab bar. */
  short?: string;
  Icon: LucideIcon;
  exact?: boolean;
  /** Other sections that belong to this tab. */
  also?: string[];
};

/** The launch app's tabs: what production serves. */
const LAUNCH_TABS: NavItem[] = [
  { href: '/', label: 'Feed', Icon: HomeIcon, exact: true },
  { href: '/reels', label: 'Reels', Icon: ClapperboardIcon },
  { href: '/events', label: 'Events', Icon: CalendarDaysIcon },
  { href: '/account/garage', label: 'Garage', Icon: CarFrontIcon },
];

/** The full experience's tabs, shown only in preview and local builds (see lib/stage). */
const FULL_TABS: NavItem[] = [
  { href: '/search', label: 'Marketplace', short: 'Market', Icon: StoreIcon, also: ['/listings'] },
  { href: '/news', label: 'News', Icon: NewspaperIcon },
  {
    href: '/',
    label: 'Community',
    Icon: UsersIcon,
    exact: true,
    also: ['/reels', '/events', '/builds'],
  },
  { href: '/parts', label: 'Parts & Services', short: 'Parts', Icon: WrenchIcon },
  { href: '/account/garage', label: 'My Garage', short: 'Garage', Icon: CarFrontIcon },
];

/** The app's main tabs: bottom bar on phones, header links on larger screens. */
export const TAB_BAR: NavItem[] = FULL_EXPERIENCE ? FULL_TABS : LAUNCH_TABS;

const GARAGE_HREF: Route = '/account/garage';
const COLLECTIONS_TAB: NavItem = {
  href: '/account/collections',
  label: 'Collections',
  Icon: CarFrontIcon,
};

/**
 * The main tabs for this person. For an approved Creator, Collections takes My Garage's place
 * (full experience only: the launch app has no Collections).
 */
export function tabBar(creator: boolean, fullExperience = FULL_EXPERIENCE): NavItem[] {
  if (!fullExperience) return LAUNCH_TABS;
  return creator
    ? FULL_TABS.map((item) => (item.href === GARAGE_HREF ? COLLECTIONS_TAB : item))
    : FULL_TABS;
}

/** Inside Community (full experience only): the feed, short videos and events. */
export const COMMUNITY_TABS: NavItem[] = [
  { href: '/', label: 'Community', Icon: UsersIcon, exact: true },
  { href: '/reels', label: 'Watch', Icon: ClapperboardIcon },
  { href: '/events', label: 'Events', Icon: CalendarDaysIcon },
];

/** The account area's section nav. */
export const ACCOUNT_NAV: NavItem[] = [
  { href: '/account/settings', label: 'Settings', Icon: SettingsIcon },
];

/** The dealer dashboard sidebar, for one dealership. Hidden for launch (see route-guard). */
export function dealerNav(dealershipId: string): NavItem[] {
  // Typed routes can't check a runtime id against `[dealershipId]`, so these hrefs are asserted.
  const at = (path = '') => `/dealer/${dealershipId}${path}` as Route;
  return [
    { href: at(), label: 'Dashboard', Icon: LayoutDashboardIcon, exact: true },
    { href: at('/inventory'), label: 'Inventory', Icon: CarFrontIcon },
    { href: at('/leads'), label: 'Leads', Icon: MessageSquareIcon },
    { href: at('/test-drives'), label: 'Test drives', Icon: CalendarClockIcon },
    { href: at('/team'), label: 'Team', Icon: UsersIcon },
    { href: at('/settings'), label: 'Settings', Icon: SettingsIcon },
  ];
}

/** Whether `item` is the current section of `pathname`. */
export function isActive(item: NavItem, pathname: string, items: NavItem[]) {
  const under = (prefix: string) => pathname === prefix || pathname.startsWith(`${prefix}/`);
  const matches = (i: NavItem) =>
    (i.exact ? pathname === i.href : under(i.href)) || (i.also?.some(under) ?? false);
  if (!matches(item)) return false;
  // When two items match (/account and /account/settings), the longest href wins.
  return !items.some(
    (other) => other !== item && other.href.length > item.href.length && matches(other),
  );
}

/** The full-screen reel player (not the uploader), where the phone tab bar goes dark to match the video. */
export function isReelPlayer(pathname: string) {
  return pathname === '/reels' || (/^\/reels\/[^/]+$/.test(pathname) && pathname !== '/reels/new');
}
