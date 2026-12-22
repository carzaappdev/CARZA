import { clientEnv } from '@/env/client';

/** Public URL of a file in the (public) dealership-logos bucket: logos and cover images. */
export const dealershipImageUrl = (path: string) =>
  `${clientEnv.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/public/dealership-logos/${path}`;
