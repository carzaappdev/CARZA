import { enabledOAuthProviders } from '@/lib/auth-providers';
import { Welcome } from './welcome';

export { LOOK_AROUND_HREF } from '@/components/layout/nav';

/** Welcome screen for logged-out visitors. Covers the app chrome: there is nothing to navigate yet. */
export async function Landing() {
  return <Welcome providers={await enabledOAuthProviders()} />;
}
