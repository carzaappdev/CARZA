import type { Route } from 'next';

/** What a card shows: a post, or a reel shown as one (`PostView.video`). Its buttons act on either. */
export type PostKind = 'post' | 'reel';

/** Where it opens: a post on its own page, a reel in the reel player. */
export const pathOf = (kind: PostKind, id: string) =>
  `/${kind === 'reel' ? 'reels' : 'p'}/${id}` as Route;
