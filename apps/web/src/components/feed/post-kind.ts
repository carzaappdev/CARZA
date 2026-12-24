import type { Route } from 'next';
import type { SharedKind } from '@carza/shared';

/** What a card shows: a post, or a reel shown as one (`PostView.video`). Its buttons act on either. */
export type PostKind = 'post' | 'reel';

const SECTION: Record<SharedKind, string> = { post: 'p', reel: 'reels', event: 'events' };

/** Where it opens: a post or an event on its own page, a reel in the reel player. */
export const pathOf = (kind: SharedKind, id: string) => `/${SECTION[kind]}/${id}` as Route;
