import { REMOVAL_HOURS } from '../schemas/removal';

/**
 * What an address on Carza is of: a page, someone's profile, or the file of a picture or a video. For the
 * address of a picture as a page shows it, `source` is the one it was resized from, word for word.
 */
export type TakedownTarget =
  | { kind: 'post' | 'reel' | 'event'; id: string }
  | { kind: 'profile'; username: string }
  | { kind: 'file'; bucket: string; path: string; source?: string };

const PAGES = { p: 'post', reels: 'reel', events: 'event' } as const;
const PAGE = /^\/(p|reels|events)\/([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})\/?$/;
const PROFILE = /^\/u\/(\w{3,30})\/?$/;
/** In every public bucket, and in no other: a private file is never what someone was shown. */
const FILE =
  /^\/storage\/v1\/object\/public\/(avatars|dealership-logos|listing-photos|part-photos|post-photos|reels|shop-photos|shop-videos)\/([\w./-]+)$/;

const withoutWww = (host: string) => host.replace(/^www\./, '');

function targetAt(address: string, hosts: string[]): TakedownTarget | null {
  let url: URL;
  try {
    // "/p/…", as findImage answers it, and "carza.example/p/…", as people type it, too.
    url = new URL(
      address.startsWith('/')
        ? `https://${hosts[0]}${address}`
        : address.replace(/^(?!https?:\/\/)/i, 'https://'),
    );
  } catch {
    return null;
  }
  if (!hosts.some((host) => withoutWww(host) === withoutWww(url.host))) return null;
  // The address of a picture as a page shows it has its file's address in it.
  if (/^\/_(next|vercel)\/image$/.test(url.pathname)) {
    const source = url.searchParams.get('url') ?? '';
    const target = targetAt(source, hosts);
    return target?.kind === 'file' ? { ...target, source } : target;
  }
  const [, bucket, path] = FILE.exec(url.pathname) ?? [];
  if (bucket && path) return { kind: 'file', bucket, path };
  const [, page, id] = PAGE.exec(url.pathname) ?? [];
  if (page && id) return { kind: PAGES[page as keyof typeof PAGES], id };
  const [, username] = PROFILE.exec(url.pathname) ?? [];
  return username ? { kind: 'profile', username: username.toLowerCase() } : null;
}

/**
 * What the first address on Carza in `text` is of, or null when there is none. `hosts` are where Carza
 * and its files are: the same path on any other site means nothing here.
 */
export function takedownTarget(text: string, hosts: string[]): TakedownTarget | null {
  for (const word of text.split(/[\s"'<>()“”]+/)) {
    const target = targetAt(word.replace(/[.,;:!?]+$/, ''), hosts);
    if (target) return target;
  }
  return null;
}

/** How long Carza still has for a request sent at `createdAt`. */
export function removalTimeLeft(createdAt: string, now = Date.now()) {
  const hours = (Date.parse(createdAt) - now) / 3_600_000 + REMOVAL_HOURS;
  if (hours <= 0) return 'Overdue';
  return hours < 1 ? 'Less than an hour left' : `${Math.floor(hours)} h left`;
}
