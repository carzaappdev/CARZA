import { z } from 'zod';
import {
  LIMITS,
  TRENDING,
  postPhotoSchema,
  type FeedCursor,
  type PostPhoto,
  type ProfileBadge,
} from '@carza/shared';
import type { TypedClient } from '../index';

const POST_FIELDS = `
  id, body, photos, like_count, reply_count, created_at, reply_to_id, reel_id,
  author:profiles!posts_author_id_fkey ( id, username, display_name, avatar_path, badge ),
  event:events ( id, title )
` as const;

const photosSchema = z.array(postPhotoSchema).catch([]);

export type PostAuthor = {
  id: string;
  username: string;
  display_name: string;
  avatar_path: string | null;
  badge: ProfileBadge | null;
};

export type PostView = {
  id: string;
  body: string;
  photos: PostPhoto[];
  likeCount: number;
  replyCount: number;
  createdAt: string;
  replyToId: string | null;
  /** Set when the post is a comment on a reel. */
  reelId: string | null;
  author: PostAuthor;
  /** The event this post was shared to, if any (null when hidden from the viewer). */
  event: { id: string; title: string } | null;
  liked: boolean;
};

type PostRow = {
  id: string;
  body: string;
  photos: unknown;
  like_count: number;
  reply_count: number;
  created_at: string;
  reply_to_id: string | null;
  reel_id: string | null;
  author: PostAuthor | null;
  event: { id: string; title: string } | null;
};

/** Adds the viewer's likes and normalizes rows. Rows without an author (shouldn't happen) are dropped. */
async function hydrate(client: TypedClient, rows: PostRow[], viewerId: string | null) {
  const ids = rows.map((r) => r.id);
  let liked = new Set<string>();
  if (viewerId && ids.length) {
    const { data, error } = await client
      .from('post_likes')
      .select('post_id')
      .eq('user_id', viewerId)
      .in('post_id', ids);
    if (error) throw error;
    liked = new Set(data.map((l) => l.post_id));
  }
  return rows.flatMap((r): PostView[] =>
    r.author
      ? [
          {
            id: r.id,
            body: r.body,
            photos: photosSchema.parse(r.photos),
            likeCount: r.like_count,
            replyCount: r.reply_count,
            createdAt: r.created_at,
            replyToId: r.reply_to_id,
            reelId: r.reel_id,
            author: r.author,
            event: r.event,
            liked: liked.has(r.id),
          },
        ]
      : [],
  );
}

export type FeedPage = { posts: PostView[]; next: FeedCursor | null };

/**
 * One page of a feed. "for-you" is every top-level post, ranked by engagement, freshness, distance and
 * who you follow (see for_you_feed); "following" is people the viewer follows plus their own posts, newest first.
 */
export async function getFeed(
  client: TypedClient,
  cursor: FeedCursor,
  viewerId: string | null,
): Promise<FeedPage> {
  const size = LIMITS.feedPageSize;
  if (cursor.feed === 'following') {
    if (!viewerId) return { posts: [], next: null };
    const { data, error } = await client
      .rpc('following_feed', {
        p_before: cursor.before ?? undefined,
        p_before_id: cursor.beforeId ?? undefined,
        p_limit: size,
      })
      .select(POST_FIELDS);
    if (error) throw error;
    const posts = await hydrate(client, data, viewerId);
    const last = posts.at(-1);
    return {
      posts,
      next:
        data.length === size && last
          ? { feed: 'following', before: last.createdAt, beforeId: last.id }
          : null,
    };
  }

  const offset = cursor.offset ?? 0;
  const { data, error } = await client
    .rpc('for_you_feed', { p_offset: offset, p_limit: size })
    .select(POST_FIELDS);
  if (error) throw error;
  const end = offset + size;
  return {
    posts: await hydrate(client, data, viewerId),
    next:
      data.length === size && end < 1000
        ? { feed: 'for-you', before: null, beforeId: null, offset: end }
        : null,
  };
}

/**
 * Posts that may trend in Community (`getTrending`): a row's worth of the most liked top-level posts,
 * with photos or words only, each liked at least once by someone other than its author (`likes`
 * leaves the author's own like out). `made` says which: written since `since` ('gte') or before it
 * ('lt'). What a viewer may not see, RLS leaves out as everywhere.
 */
export async function getTrendingPosts(client: TypedClient, made: 'gte' | 'lt', since: string) {
  const { data, error } = await client
    .from('posts')
    .select(`${POST_FIELDS}, others_like_count` as const)
    .is('reply_to_id', null)
    .is('reel_id', null)
    .gt('others_like_count', 0)
    .filter('created_at', made, since)
    .order('others_like_count', { ascending: false })
    .order('created_at', { ascending: false })
    .order('id')
    .limit(TRENDING.max);
  if (error) throw error;
  const likes = new Map(data.map((row) => [row.id, row.others_like_count]));
  return (await hydrate(client, data, null)).map((post) => ({
    kind: 'post' as const,
    post,
    likes: likes.get(post.id) ?? 0,
    createdAt: post.createdAt,
  }));
}

/** Posts with a #tag, newest first. */
export async function getTagPosts(client: TypedClient, tag: string, viewerId: string | null) {
  const { data, error } = await client
    .from('posts')
    .select(POST_FIELDS)
    .contains('tags', [tag])
    .order('created_at', { ascending: false })
    .limit(50);
  if (error) throw error;
  return hydrate(client, data, viewerId);
}

/** Top-level posts from Carza's official accounts, newest first. This is what the News tab shows. */
export async function getOfficialPosts(client: TypedClient, viewerId: string | null) {
  const { data: authors, error: authorsError } = await client
    .from('profiles')
    .select('id')
    .eq('official', true);
  if (authorsError) throw authorsError;
  if (!authors.length) return [];
  const { data, error } = await client
    .from('posts')
    .select(POST_FIELDS)
    .in(
      'author_id',
      authors.map((a) => a.id),
    )
    .is('reply_to_id', null)
    .is('reel_id', null)
    .order('created_at', { ascending: false })
    .limit(50);
  if (error) throw error;
  return hydrate(client, data, viewerId);
}

/** Top-level posts tagged with any of a car's #tags (see carTags), newest first. */
export async function getCarPosts(
  client: TypedClient,
  tags: string[],
  viewerId: string | null,
  limit = 6,
) {
  if (!tags.length) return [];
  const { data, error } = await client
    .from('posts')
    .select(POST_FIELDS)
    .is('reply_to_id', null)
    .is('reel_id', null)
    .overlaps('tags', tags)
    .order('created_at', { ascending: false })
    .limit(limit);
  if (error) throw error;
  return hydrate(client, data, viewerId);
}

/** The most used #tags lately. */
export async function getTrendingTags(client: TypedClient, limit = 12) {
  const { data, error } = await client.rpc('trending_tags', { p_days: 7, p_limit: limit });
  if (error) throw error;
  return data.map((t) => ({ tag: t.tag, postCount: Number(t.post_count) }));
}

/** People whose username or name contains the query. `query` must already be cleaned by peopleQuerySchema. */
export async function searchPeople(client: TypedClient, query: string, limit = 30) {
  const { data, error } = await client
    .from('profiles')
    .select('id, username, display_name, avatar_path, badge, bio, city, region')
    .or(`username.ilike.*${query.replace(/ /g, '')}*,display_name.ilike."*${query}*"`)
    .order('username')
    .limit(limit);
  if (error) throw error;
  return data;
}

/** Posts and replies whose text contains the query, newest first. `query` must be cleaned by peopleQuerySchema. */
export async function searchPosts(client: TypedClient, query: string, viewerId: string | null) {
  const { data, error } = await client
    .from('posts')
    .select(POST_FIELDS)
    .is('reel_id', null)
    .ilike('body', `%${query.replace(/_/g, '\\_')}%`)
    .order('created_at', { ascending: false })
    .limit(30);
  if (error) throw error;
  return hydrate(client, data, viewerId);
}

/** One post, or null. */
export async function getPost(client: TypedClient, id: string, viewerId: string | null) {
  const { data, error } = await client.from('posts').select(POST_FIELDS).eq('id', id).maybeSingle();
  if (error) throw error;
  return data ? ((await hydrate(client, [data], viewerId))[0] ?? null) : null;
}

/** An event's discussion and photos, newest first. */
export async function getEventPosts(client: TypedClient, eventId: string, viewerId: string | null) {
  const { data, error } = await client
    .from('posts')
    .select(POST_FIELDS)
    .eq('event_id', eventId)
    .order('created_at', { ascending: false })
    .limit(100);
  if (error) throw error;
  return hydrate(client, data, viewerId);
}

/** Comments on a reel, oldest first. */
export async function getReelComments(
  client: TypedClient,
  reelId: string,
  viewerId: string | null,
) {
  const { data, error } = await client
    .from('posts')
    .select(POST_FIELDS)
    .eq('reel_id', reelId)
    .order('created_at', { ascending: true })
    .limit(200);
  if (error) throw error;
  return hydrate(client, data, viewerId);
}

/** Replies to a post, oldest first (reads as a conversation). */
export async function getReplies(client: TypedClient, postId: string, viewerId: string | null) {
  const { data, error } = await client
    .from('posts')
    .select(POST_FIELDS)
    .eq('reply_to_id', postId)
    .order('created_at', { ascending: true })
    .limit(200);
  if (error) throw error;
  return hydrate(client, data, viewerId);
}

/** A profile's posts (or replies), newest first. */
export async function getProfilePosts(
  client: TypedClient,
  authorId: string,
  kind: 'posts' | 'replies',
  viewerId: string | null,
) {
  const base = client.from('posts').select(POST_FIELDS).eq('author_id', authorId);
  const { data, error } = await // Reel comments count as replies on a profile.
  (
    kind === 'posts'
      ? base.is('reply_to_id', null).is('reel_id', null)
      : base.or('reply_to_id.not.is.null,reel_id.not.is.null')
  )
    .order('created_at', { ascending: false })
    .limit(50);
  if (error) throw error;
  return hydrate(client, data, viewerId);
}

/** A public profile with follow counts and whether the viewer follows them. */
export async function getProfile(client: TypedClient, username: string, viewerId: string | null) {
  const { data: profile, error } = await client
    .from('profiles')
    .select(
      'id, username, display_name, avatar_path, badge, cover_path, cover_x, cover_y, cover_zoom, bio, city, region, created_at, founding_number, featured_at, official, creator_at, verified_at',
    )
    .eq('username', username)
    .maybeSingle();
  if (error) throw error;
  if (!profile) return null;

  const count = (column: 'follower_id' | 'followee_id') =>
    client.from('follows').select('*', { count: 'exact', head: true }).eq(column, profile.id);
  const isOther = viewerId !== null && viewerId !== profile.id;
  const [followers, following, viewerFollows, followsViewer, viewerBlocked] = await Promise.all([
    count('followee_id'),
    count('follower_id'),
    isOther
      ? client
          .from('follows')
          .select('followee_id')
          .eq('follower_id', viewerId)
          .eq('followee_id', profile.id)
          .maybeSingle()
      : Promise.resolve({ data: null, error: null }),
    isOther
      ? client
          .from('follows')
          .select('follower_id')
          .eq('follower_id', profile.id)
          .eq('followee_id', viewerId)
          .maybeSingle()
      : Promise.resolve({ data: null, error: null }),
    isOther
      ? client
          .from('blocks')
          .select('blocked_id')
          .eq('blocker_id', viewerId)
          .eq('blocked_id', profile.id)
          .maybeSingle()
      : Promise.resolve({ data: null, error: null }),
  ]);
  if (followers.error) throw followers.error;
  if (following.error) throw following.error;
  if (viewerFollows.error) throw viewerFollows.error;
  if (followsViewer.error) throw followsViewer.error;
  if (viewerBlocked.error) throw viewerBlocked.error;
  return {
    ...profile,
    followerCount: followers.count ?? 0,
    followingCount: following.count ?? 0,
    viewerFollows: viewerFollows.data !== null,
    followsViewer: followsViewer.data !== null,
    viewerBlocked: viewerBlocked.data !== null,
  };
}

export type ProfileView = NonNullable<Awaited<ReturnType<typeof getProfile>>>;

/** How many of the first 1,000 "founding member" numbers are still free. */
export async function getFoundingSpotsLeft(client: TypedClient) {
  const { data, error } = await client
    .from('profiles')
    .select('founding_number')
    .not('founding_number', 'is', null)
    .order('founding_number', { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw error;
  return Math.max(0, 1000 - (data?.founding_number ?? 0));
}
