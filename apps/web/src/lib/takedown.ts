import { takedownTargets, type TakedownTarget } from '@carza/shared';
import { pathOf } from '@/components/feed/post-kind';
import { clientEnv } from '@/env/client';
import { publicFileUrl } from '@/lib/storage';

const HOSTS = [clientEnv.NEXT_PUBLIC_SITE_URL, clientEnv.NEXT_PUBLIC_SUPABASE_URL].map(
  (url) => new URL(url).host,
);

/** What the addresses on Carza in someone's words are of. */
export const targetsIn = (text: string) => takedownTargets(text, HOSTS);

/** What the first of them is of. */
export const targetIn = (text: string) => targetsIn(text)[0] ?? null;

/** Where it opens, made here and never from the person's own words. */
export const addressOf = (target: TakedownTarget): string =>
  target.kind === 'file'
    ? publicFileUrl(`${target.bucket}/${target.path}`)
    : target.kind === 'profile'
      ? `/u/${target.username}`
      : pathOf(target.kind, target.id);

/** The address on Carza that someone's words name, or '' when they name none. */
export const addressIn = (text: string) => {
  const target = targetIn(text);
  return target ? addressOf(target) : '';
};

type Request = { location: string; minor: boolean };
/** Whether a request, or another one about the same thing, says that the person shown was under 18. */
export const saidMinor = (request: Request, all: Request[]) => {
  const about = addressIn(request.location);
  return (
    request.minor ||
    all.some(({ minor, location }) => minor && about !== '' && addressIn(location) === about)
  );
};
