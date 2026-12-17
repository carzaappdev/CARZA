import type { Route } from 'next';
import {
  CalendarClockIcon,
  CalendarDaysIcon,
  CarFrontIcon,
  ChartNoAxesColumnIcon,
  CircleUserRoundIcon,
  ClapperboardIcon,
  ClipboardListIcon,
  Gamepad2Icon,
  HomeIcon,
  LayoutDashboardIcon,
  MessageSquareIcon,
  MessagesSquareIcon,
  NewspaperIcon,
  PackageIcon,
  SettingsIcon,
  StoreIcon,
  TagsIcon,
  UsersIcon,
  WrenchIcon,
  type LucideIcon,
} from 'lucide-react';
import type { BusinessKind } from '@carza/shared';
// Relative, not '@/': the unit tests load this file without the path alias.
import { FULL_EXPERIENCE } from '../../lib/stage';

export const SEARCH_HREF: Route = '/search';

/** The feed itself for a visitor without an account (plain "/" shows them the welcome screen). */
export const LOOK_AROUND_HREF = '/?feed=for-you' as Route;

export type NavItem = {
  href: Route;
  label: string;
  Icon: LucideIcon;
  exact?: boolean;
  /** Other sections that belong to this tab. */
  also?: string[];
  /** A page of its own outside the app's frame (the game): a real page load, not an in-app one. */
  standalone?: boolean;
  /** The members' own: a visitor without an account is told so and asked to join (AccountPrompt). */
  members?: boolean;
};

/** The launch app's tabs: what production serves. */
const LAUNCH_TABS: NavItem[] = [
  { href: '/', label: 'Feed', Icon: HomeIcon, exact: true },
  { href: '/reels', label: 'Reels', Icon: ClapperboardIcon },
  { href: '/events', label: 'Events', Icon: CalendarDaysIcon },
  { href: '/account/garage', label: 'Garage', Icon: CarFrontIcon },
];

// The two sections members and dealers share: the members' first two tabs, and the dealer login's last
// two (dealerTabs). Community is open to visitors without an account too: they look around for 5
// minutes a day, and liking, commenting or sharing asks them to join (Mahdy, 2026-12-17).
const COMMUNITY: NavItem = {
  href: '/',
  label: 'Community',
  Icon: UsersIcon,
  exact: true,
  also: ['/news', '/reels', '/events', '/builds', '/p'],
};
const MARKETPLACE: NavItem = {
  href: '/search',
  label: 'Marketplace',
  Icon: StoreIcon,
  also: ['/listings', '/dealers', '/parts'],
};
/**
 * The full experience's tabs. The order was decided on 2026-12-08: Community, Marketplace, News, My
 * Garage, Profile. On 2026-12-09 the owner added a sixth on the right of Profile: Coastal Drive, the
 * driving game, with a controller for its icon. On 2026-12-17 News left the bar for Community's own
 * (Mahdy: "remove the news tab. It should be incorporated into Community"), so there are five. On phones
 * they are icons only. Parts and Services live inside Marketplace (MARKETPLACE_TABS), and News and
 * Events inside Community (COMMUNITY_TABS). Nothing dealer-only belongs here.
 */
const FULL_TABS: NavItem[] = [
  COMMUNITY,
  MARKETPLACE,
  { href: '/account/garage', label: 'My Garage', Icon: CarFrontIcon, members: true },
  // /account sends you to your own profile. Your garage and collections keep their own tab.
  { href: '/account', label: 'Profile', Icon: CircleUserRoundIcon, members: true },
  // The game is a full-screen page served by a route (/play); its Exit comes back to the feed.
  { href: '/play', label: 'Coastal Drive', Icon: Gamepad2Icon, standalone: true },
];

/** The app's main tabs: bottom bar on phones, header links on larger screens. */
export const TAB_BAR: NavItem[] = FULL_EXPERIENCE ? FULL_TABS : LAUNCH_TABS;

const GARAGE_HREF: Route = '/account/garage';
const PROFILE_HREF: Route = '/account';
const COLLECTIONS_TAB: NavItem = {
  href: '/account/collections',
  label: 'Collections',
  Icon: CarFrontIcon,
};

/**
 * The main tabs for this person (full experience only; the launch app's four never change).
 * For an approved Creator, Collections takes My Garage's place. Profile leads straight to the person's
 * own public profile once we know who they are: /account only redirects there, a second trip to the
 * server for the same screen.
 */
export function tabBar(
  creator: boolean,
  username: string | null = null,
  fullExperience = FULL_EXPERIENCE,
): NavItem[] {
  if (!fullExperience) return LAUNCH_TABS;
  return FULL_TABS.map((item) => {
    if (creator && item.href === GARAGE_HREF) return COLLECTIONS_TAB;
    if (username && item.href === PROFILE_HREF)
      return { ...item, href: `/u/${username}` as Route, also: [PROFILE_HREF] };
    return item;
  });
}

/**
 * The dealer login's tabs (the owner, 2026-12-10): Dealer Tools, and with it Marketplace and Community
 * (News is inside Community since 2026-12-17), the sections members have. Shown only to someone working
 * in Dealer Tools (see lib/dealer-door), in place of the members' tabs, which never change and never
 * hold anything dealer-only. Dealer Tools opens the dashboard, which lists every tool.
 *
 * A service shop's or a parts business's login has the same three, with its own tools first: `tools`
 * names them ("Service Tools"; see businessToolsLabel).
 */
export function dealerTabs(dealershipId: string, tools = 'Dealer Tools'): NavItem[] {
  return [
    { href: `/dealer/${dealershipId}` as Route, label: tools, Icon: LayoutDashboardIcon },
    MARKETPLACE,
    COMMUNITY,
  ];
}

/** Marketplace and Community as the dealer area's sidebar lists them, under the tools. */
export const DEALER_SECTIONS: NavItem[] = [MARKETPLACE, COMMUNITY];

/**
 * Inside Community (full experience only): the feed, News and events. News took Watch's place on
 * 2026-12-17 (Mahdy: "Remove the watch tab, this is basically swapping news and watch"); reels still
 * open from their own links and from profiles.
 */
export const COMMUNITY_TABS: NavItem[] = [
  { href: '/', label: 'Community', Icon: UsersIcon, exact: true },
  { href: '/news', label: 'News', Icon: NewspaperIcon },
  { href: '/events', label: 'Events', Icon: CalendarDaysIcon },
];

/**
 * Inside Marketplace (full experience only): cars for sale, parts, and services. Three sections of
 * their own since 2026-12-09; Parts and Services were one section with a switch inside before.
 */
export const MARKETPLACE_TABS: NavItem[] = [
  { href: '/search', label: 'Cars', Icon: CarFrontIcon },
  { href: '/parts', label: 'Parts', Icon: PackageIcon },
  { href: '/parts/services', label: 'Services', Icon: WrenchIcon },
];

/**
 * The name the header shows for where you are: the tab you are in, on every screen under it (Parts and
 * Services say Marketplace). Null on Community and outside every tab, where the header shows the
 * CARZA wordmark.
 */
export function sectionTitle(
  pathname: string,
  tabs: NavItem[],
): { label: string; href: Route } | null {
  const tab = tabs.find((item) => isActive(item, pathname, tabs));
  return tab && tab.href !== '/' ? { label: tab.label, href: tab.href } : null;
}

/** The account area's section nav. */
export const ACCOUNT_NAV: NavItem[] = [
  { href: '/account/settings', label: 'Settings', Icon: SettingsIcon },
];

/**
 * The business area's sections, for one business: the sidebar on wide screens. Hidden for launch (see
 * route-guard). `kinds` is what Carza has approved the business for: a dealership gets the dealer
 * tools, a service shop its listing and its messages, a parts shop its page and its prices, and a
 * business with several gets each set. Team and Settings are listed for the owner and admins only. The pages themselves and the database refuse
 * whatever a person may not open, whatever is listed here.
 */
export function dealerNav(
  dealershipId: string,
  manages: boolean,
  kinds: readonly BusinessKind[] = ['dealer'],
): NavItem[] {
  // Typed routes can't check a runtime id against `[dealershipId]`, so these hrefs are asserted.
  const at = (path = '') => `/dealer/${dealershipId}${path}` as Route;
  const dealer = kinds.includes('dealer');
  return [
    { href: at(), label: 'Dashboard', Icon: LayoutDashboardIcon, exact: true },
    ...(dealer
      ? [
          { href: at('/inventory'), label: 'Inventory', Icon: CarFrontIcon },
          { href: at('/activity'), label: 'Activity', Icon: ClipboardListIcon },
          { href: at('/leads'), label: 'Leads', Icon: MessageSquareIcon },
          { href: at('/test-drives'), label: 'Test drives', Icon: CalendarClockIcon },
          { href: at('/performance'), label: 'Performance', Icon: ChartNoAxesColumnIcon },
        ]
      : []),
    ...(kinds.includes('service')
      ? [
          { href: at('/service'), label: 'Service listing', Icon: WrenchIcon },
          {
            href: at('/service/messages'),
            // Next to a dealership's Leads, say whose messages these are.
            label: dealer ? 'Service messages' : 'Messages',
            Icon: MessagesSquareIcon,
          },
        ]
      : []),
    ...(kinds.includes('parts')
      ? [
          { href: at('/parts'), label: 'Shop page', Icon: PackageIcon },
          { href: at('/parts/prices'), label: 'Prices', Icon: TagsIcon },
        ]
      : []),
    ...(manages
      ? [
          { href: at('/team'), label: 'Team', Icon: UsersIcon },
          { href: at('/settings'), label: 'Settings', Icon: SettingsIcon },
        ]
      : []),
  ];
}

/**
 * The screens a visitor's daily look at Community counts and covers (2026-12-17): where they browse,
 * the feed, News, the events list, the reel player (which moves from reel to reel), builds, search
 * and tags. A single event or post opened from its own link stays open, so an invitation someone
 * shares still works.
 */
export function timedForVisitors(pathname: string) {
  const under = (prefix: string) => pathname === prefix || pathname.startsWith(`${prefix}/`);
  return (
    ['/', '/news', '/events'].includes(pathname) ||
    ['/reels', '/builds', '/explore', '/t'].some(under)
  );
}

/** Whether `item` is the current section of `pathname`. */
export function isActive(item: NavItem, pathname: string, items: NavItem[]) {
  const under = (prefix: string) => pathname === prefix || pathname.startsWith(`${prefix}/`);
  // How much of `pathname` an item accounts for: the longest of its addresses the page is under.
  const reach = (i: NavItem) =>
    Math.max(
      0,
      ...[...(i.exact && pathname !== i.href ? [] : [i.href]), ...(i.also ?? [])]
        .filter(under)
        .map((address) => address.length),
    );
  // When two items match (/account and /account/settings), the more specific address wins.
  const own = reach(item);
  return own > 0 && !items.some((other) => other !== item && reach(other) > own);
}

/** The full-screen reel player (not the uploader), where the phone tab bar goes dark to match the video. */
export function isReelPlayer(pathname: string) {
  return pathname === '/reels' || (/^\/reels\/[^/]+$/.test(pathname) && pathname !== '/reels/new');
}
