import { LOOK_AROUND_HREF } from '@/components/layout/nav';
import { Welcome } from './welcome';

export { LOOK_AROUND_HREF };

/** Welcome screen for logged-out visitors. Covers the app chrome: there is nothing to navigate yet. */
export function Landing() {
  return <Welcome guestHref={LOOK_AROUND_HREF} />;
}
