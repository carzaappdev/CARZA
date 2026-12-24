import type { SharedKind } from '@carza/shared';
import type { TypedClient } from '../index';
import { getEventsById, type EventSummary } from './events';
import { getPostsAndReels } from './feed';
import type { PostAuthor, PostView } from './posts';

export const MESSAGE_PAGE_SIZE = 50;

export type InboxItem = {
  conversationId: string;
  other: PostAuthor;
  /** Empty when something was sent without a note. */
  lastBody: string;
  lastShared: SharedKind | null;
  lastFromViewer: boolean;
  lastMessageAt: string;
  unread: boolean;
};

/**
 * A post, a reel or an event sent with a message, as the viewer may see it: null once it is gone, or
 * when it isn't theirs to see (its author and they have blocked each other, a private event's post).
 */
export type SharedView =
  { kind: 'post' | 'reel'; item: PostView | null } | { kind: 'event'; item: EventSummary | null };

export type MessageView = {
  id: string;
  senderId: string | null;
  /** Empty when something was sent without a note. */
  body: string;
  shared: SharedView | null;
  createdAt: string;
};

export type ConversationView = {
  id: string;
  other: PostAuthor;
  /** The viewer blocked the other person (only the blocker can see a block). */
  viewerBlocked: boolean;
  /** Newest page, oldest first. */
  messages: MessageView[];
  hasOlder: boolean;
};

/** The viewer's DM threads, newest first. Blocked people and empty threads are left out. */
export async function getInbox(client: TypedClient, viewerId: string): Promise<InboxItem[]> {
  const { data, error } = await client.rpc('direct_inbox', { p_limit: 50 });
  if (error) throw error;
  return data.map((r) => ({
    conversationId: r.conversation_id,
    other: {
      id: r.other_id,
      username: r.other_username,
      display_name: r.other_display_name,
      // The generated types call every column of a function's result non-null. These two, and what was
      // sent, can be null.
      avatar_path: r.other_avatar_path ?? null,
      badge: r.other_badge ?? null,
    },
    lastBody: r.last_body,
    lastShared: r.last_shared_kind ?? null,
    lastFromViewer: r.last_sender_id === viewerId,
    lastMessageAt: r.last_message_at,
    unread: r.unread,
  }));
}

/** How many of the viewer's conversations, with members, dealers and shops, are unread (0 when signed out). */
export async function getUnreadMessageCount(client: TypedClient): Promise<number> {
  const { data, error } = await client.rpc('unread_direct_count');
  if (error) throw error;
  return data ?? 0;
}

/** A page of messages, oldest first, ending just before `before` (or at the newest). */
export async function getMessages(
  client: TypedClient,
  conversationId: string,
  before: string | null = null,
): Promise<{ messages: MessageView[]; hasOlder: boolean }> {
  let query = client
    .from('messages')
    .select('id, sender_id, body, shared_kind, shared_id, created_at')
    .eq('conversation_id', conversationId)
    .order('created_at', { ascending: false })
    .limit(MESSAGE_PAGE_SIZE + 1);
  if (before) query = query.lt('created_at', before);
  const { data, error } = await query;
  if (error) throw error;
  const page = data.slice(0, MESSAGE_PAGE_SIZE).reverse();
  const shared = page.flatMap((m) =>
    m.shared_kind && m.shared_id ? [{ kind: m.shared_kind, id: m.shared_id }] : [],
  );
  const [posts, events] = await Promise.all([
    getPostsAndReels(client, shared, null),
    getEventsById(
      client,
      shared.flatMap((s) => (s.kind === 'event' ? [s.id] : [])),
    ),
  ]);
  const view = (kind: SharedKind, id: string): SharedView =>
    kind === 'event'
      ? { kind, item: events.find((e) => e.id === id) ?? null }
      : { kind, item: posts.get(id) ?? null };
  return {
    messages: page.map((m) => ({
      id: m.id,
      senderId: m.sender_id,
      body: m.body,
      shared: m.shared_kind && m.shared_id ? view(m.shared_kind, m.shared_id) : null,
      createdAt: m.created_at,
    })),
    hasOlder: data.length > MESSAGE_PAGE_SIZE,
  };
}

/**
 * Who the viewer can send something to: the people they follow (the first 1,000, the API's own cap).
 * The ones they have messages with come first, newest first, then the rest by name.
 */
export async function getPeopleToSendTo(client: TypedClient, viewerId: string) {
  const [follows, inbox] = await Promise.all([
    client
      .from('follows')
      .select(
        'person:profiles!follows_followee_id_fkey ( id, username, display_name, avatar_path, badge )',
      )
      .eq('follower_id', viewerId)
      .limit(1000),
    getInbox(client, viewerId),
  ]);
  if (follows.error) throw follows.error;
  const recent = new Map(inbox.map((thread, i) => [thread.other.id, i]));
  const rank = (person: PostAuthor) => recent.get(person.id) ?? inbox.length;
  return follows.data
    .flatMap((f): PostAuthor[] => (f.person ? [f.person] : []))
    .sort((a, b) => rank(a) - rank(b) || a.display_name.localeCompare(b.display_name));
}

/** A DM thread the viewer is in, with the other person and the newest messages. Null if not found. */
export async function getConversation(
  client: TypedClient,
  conversationId: string,
  viewerId: string,
): Promise<ConversationView | null> {
  const { data: conv, error } = await client
    .from('conversations')
    .select('id, dm_low, dm_high')
    .eq('id', conversationId)
    .not('dm_low', 'is', null)
    .maybeSingle();
  if (error) throw error;
  if (!conv?.dm_low || !conv.dm_high) return null;
  const otherId = conv.dm_low === viewerId ? conv.dm_high : conv.dm_low;

  const [profile, block, page] = await Promise.all([
    client
      .from('profiles')
      .select('id, username, display_name, avatar_path, badge')
      .eq('id', otherId)
      .maybeSingle(),
    client
      .from('blocks')
      .select('blocked_id')
      .eq('blocker_id', viewerId)
      .eq('blocked_id', otherId)
      .maybeSingle(),
    getMessages(client, conversationId),
  ]);
  if (profile.error) throw profile.error;
  if (block.error) throw block.error;
  if (!profile.data) return null;
  return { id: conv.id, other: profile.data, viewerBlocked: block.data !== null, ...page };
}
