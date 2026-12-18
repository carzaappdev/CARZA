import type { Route } from 'next';
import { Welcome } from './welcome';

/** Opens the feed itself for a logged-out visitor (plain "/" shows the welcome screen). */
export const LOOK_AROUND_HREF = '/?feed=for-you' as Route;

/** Welcome screen for logged-out visitors. Covers the app chrome: there is nothing to navigate yet. */
export function Landing() {
  return <Welcome guestHref={LOOK_AROUND_HREF} />;
}
