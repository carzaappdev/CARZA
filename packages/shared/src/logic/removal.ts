import { REMOVAL_HOURS } from '../schemas/removal';

/** What an address on Carza is of: a page, someone's profile, or the file of a picture or a video. */
export type TakedownTarget =
  | { kind: 'post' | 'reel' | 'event'; id: string }
  | { kind: 'profile'; username: string }
  | { kind: 'file'; bucket: string; path: string };

const PAGES = { p: 'post', reels: 'reel', events: 'event' } as const;
const PAGE = /\/(p|reels|events)\/([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})(?![\w-])/;
const PROFILE = /\/u\/(\w{3,30})(?!\w)/;
const FILE = /\/storage\/v1\/object\/public\/([a-z-]+)\/([\w./-]+)/;

/** What an address on Carza is of, the first one in `address`. Null when there is none. */
export function takedownTarget(address: string): TakedownTarget | null {
  let plain = address;
  try {
    // The address of a picture on a page has its file's address inside it, percent-encoded.
    plain = decodeURIComponent(address);
  } catch {
    // A stray "%": looked at as it is.
  }
  const [, bucket, path] = FILE.exec(plain) ?? [];
  if (bucket && path) return { kind: 'file', bucket, path };
  const [, page, id] = PAGE.exec(plain) ?? [];
  if (page && id) return { kind: PAGES[page as keyof typeof PAGES], id };
  const [, username] = PROFILE.exec(plain) ?? [];
  return username ? { kind: 'profile', username: username.toLowerCase() } : null;
}

/** How long Carza still has for a request sent at `createdAt`. */
export function removalTimeLeft(createdAt: string, now = Date.now()) {
  const hours = (Date.parse(createdAt) - now) / 3_600_000 + REMOVAL_HOURS;
  if (hours <= 0) return 'Overdue';
  return hours < 1 ? 'Less than an hour left' : `${Math.floor(hours)} h left`;
}
