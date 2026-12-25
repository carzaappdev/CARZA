import { takedownTarget, type TakedownTarget } from '@carza/shared';
import { pathOf } from '@/components/feed/post-kind';
import { clientEnv } from '@/env/client';

const HOSTS = [clientEnv.NEXT_PUBLIC_SITE_URL, clientEnv.NEXT_PUBLIC_SUPABASE_URL].map(
  (url) => new URL(url).host,
);

/** What the first address on Carza in someone's words is of. */
export const targetIn = (text: string) => takedownTarget(text, HOSTS);

/** Where it opens, made here and never from the person's own words. */
export const addressOf = (target: TakedownTarget): string =>
  target.kind === 'file'
    ? `${clientEnv.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/public/${target.bucket}/${target.path}`
    : target.kind === 'profile'
      ? `/u/${target.username}`
      : pathOf(target.kind, target.id);
