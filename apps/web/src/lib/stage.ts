/**
 * Carza is being built in two layers. The LAUNCH app (Feed, Reels, Events, Garage) is what production
 * serves. The FULL experience (Community, Marketplace with Parts and Services, News, My Garage, Profile, plus
 * the dealer area) is still being built and shows only where NEXT_PUBLIC_CARZA_FULL_EXPERIENCE=1 is set: preview
 * deployments and local development. Production leaves it unset until each section is ready.
 */
// Read directly rather than through @/env/client: that module insists on the Supabase variables, and this
// flag is also needed by the proxy, the nav and their unit tests. The schema still validates its value.
// eslint-disable-next-line no-restricted-syntax
export const FULL_EXPERIENCE = process.env.NEXT_PUBLIC_CARZA_FULL_EXPERIENCE === '1';
