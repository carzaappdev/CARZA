'use server';

import {
  getMessages,
  getPeopleToSendTo,
  getUnreadMessageCount,
  type MessageView,
  type PostAuthor,
} from '@carza/db';
import {
  conversationIdSchema,
  fail,
  ok,
  messagePageSchema,
  sendMessageSchema,
  shareInMessagesSchema,
  startConversationSchema,
  type ActionResult,
} from '@carza/shared';
import { getUser } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';

/** Opens (or creates) the DM thread with someone. The database refuses blocked pairs. */
export async function startConversation(
  input: unknown,
): Promise<ActionResult<{ conversationId: string }>> {
  const parsed = startConversationSchema.safeParse(input);
  if (!parsed.success) return fail('VALIDATION', 'That request wasn’t valid.');
  const user = await getUser();
  if (!user) return fail('UNAUTHENTICATED', 'Sign in to send messages.');
  if (parsed.data.userId === user.id) return fail('VALIDATION', 'You can’t message yourself.');

  const supabase = await createClient();
  const { data, error } = await supabase.rpc('start_direct_conversation', {
    p_user_id: parsed.data.userId,
  });
  if (error || !data) {
    if (error?.code === 'CZ429')
      return fail('RATE_LIMITED', 'You’ve started a lot of conversations. Try again later.');
    if (error?.code === '42501') return fail('FORBIDDEN', 'You can’t message this account.');
    if (error?.code === 'P0002') return fail('NOT_FOUND', 'That account no longer exists.');
    console.error('startConversation failed', { code: error?.code, userId: user.id });
    return fail('INTERNAL', 'Couldn’t open the conversation. Try again.');
  }
  return ok({ conversationId: data });
}

export async function sendMessage(input: unknown): Promise<ActionResult<MessageView>> {
  const parsed = sendMessageSchema.safeParse(input);
  if (!parsed.success) {
    return fail('VALIDATION', parsed.error.issues[0]?.message ?? 'That message isn’t valid.');
  }
  const user = await getUser();
  if (!user) return fail('UNAUTHENTICATED', 'Sign in to send messages.');

  const supabase = await createClient();
  const { data, error } = await supabase
    .from('messages')
    .insert({ conversation_id: parsed.data.conversationId, body: parsed.data.body })
    .select('id, sender_id, body, created_at')
    .single();
  if (error) {
    if (error.code === 'CZ429')
      return fail('RATE_LIMITED', 'You’re sending messages too fast. Wait a moment.');
    if (error.code === '42501') return fail('FORBIDDEN', 'You can’t message this account.');
    // A dealership that is no longer on Carza takes no new messages.
    if (error.code === 'P0001')
      return fail('FORBIDDEN', 'This conversation isn’t open for new messages right now.');
    console.error('sendMessage failed', { code: error.code, userId: user.id });
    return fail('INTERNAL', 'Couldn’t send. Try again.');
  }
  return ok({
    id: data.id,
    senderId: data.sender_id,
    body: data.body,
    shared: null,
    createdAt: data.created_at,
  });
}

/** Who the viewer can send a post, a reel or an event to: the people they follow. */
export async function loadPeopleToSendTo(): Promise<ActionResult<PostAuthor[]>> {
  const user = await getUser();
  if (!user) return fail('UNAUTHENTICATED', 'Sign in to send this.');
  try {
    return ok(await getPeopleToSendTo(await createClient(), user.id));
  } catch {
    return fail('INTERNAL', 'Couldn’t load the people you follow.');
  }
}

/**
 * Sends a post, a reel or an event to people the viewer follows, in Messages: to all of them or to
 * nobody. The database checks each of them, and that the viewer can see what they send.
 */
export async function shareInMessages(input: unknown): Promise<ActionResult<null>> {
  const parsed = shareInMessagesSchema.safeParse(input);
  if (!parsed.success)
    return fail('VALIDATION', parsed.error.issues[0]?.message ?? 'That request wasn’t valid.');
  const user = await getUser();
  if (!user) return fail('UNAUTHENTICATED', 'Sign in to send this.');

  const supabase = await createClient();
  const { error } = await supabase.rpc('share_in_messages', {
    p_kind: parsed.data.kind,
    p_id: parsed.data.id,
    p_to: parsed.data.to,
    p_note: parsed.data.note,
  });
  if (error) {
    if (error.code === 'CZ429')
      return fail('RATE_LIMITED', 'You’ve sent a lot in a short time. Try again later.');
    if (error.code === '42501')
      return fail('FORBIDDEN', 'You can only send this to people you follow.');
    // Written for people: what was to be sent, or someone picked, is gone.
    if (error.code === 'P0002') return fail('NOT_FOUND', error.message);
    console.error('shareInMessages failed', { code: error.code, userId: user.id });
    return fail('INTERNAL', 'Couldn’t send. Try again.');
  }
  return ok(null);
}

/** Clears the thread's unread state for the viewer. */
export async function markConversationRead(input: unknown): Promise<ActionResult<null>> {
  const parsed = conversationIdSchema.safeParse(input);
  if (!parsed.success) return fail('VALIDATION', 'That request wasn’t valid.');
  const user = await getUser();
  if (!user) return fail('UNAUTHENTICATED', 'Sign in first.');
  const supabase = await createClient();
  const { error } = await supabase.rpc('mark_conversation_read', {
    p_conversation_id: parsed.data.conversationId,
  });
  if (error) {
    if (error.code === 'P0002') return fail('NOT_FOUND', 'That conversation isn’t available.');
    console.error('markConversationRead failed', { code: error.code, userId: user.id });
    return fail('INTERNAL', 'Couldn’t update.');
  }
  return ok(null);
}

/** A page of messages: before a given time, or the newest. RLS limits it to the viewer's threads. */
export async function loadMessages(
  input: unknown,
): Promise<ActionResult<{ messages: MessageView[]; hasOlder: boolean }>> {
  const parsed = messagePageSchema.safeParse(input);
  if (!parsed.success) return fail('VALIDATION', 'That request wasn’t valid.');
  const user = await getUser();
  if (!user) return fail('UNAUTHENTICATED', 'Sign in first.');
  try {
    return ok(
      await getMessages(await createClient(), parsed.data.conversationId, parsed.data.before),
    );
  } catch {
    return fail('INTERNAL', 'Couldn’t load messages.');
  }
}

/** For the inbox badge. 0 when signed out. */
export async function unreadMessageCount(): Promise<ActionResult<{ count: number }>> {
  const user = await getUser();
  if (!user) return ok({ count: 0 });
  try {
    return ok({ count: await getUnreadMessageCount(await createClient()) });
  } catch {
    return fail('INTERNAL', 'Couldn’t load messages.');
  }
}
