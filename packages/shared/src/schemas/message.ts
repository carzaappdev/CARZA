import { z } from 'zod';
import { SHARED_KINDS } from '../constants/enums';
import { LIMITS } from '../constants/limits';

export const startConversationSchema = z.object({ userId: z.guid() });

/** What someone writes in a message. */
export const messageBody = z
  .string()
  .trim()
  .min(1, 'Write a message first.')
  .max(LIMITS.messageMaxLength, 'Messages can be up to 4,000 characters.');

export const sendMessageSchema = z.object({ conversationId: z.guid(), body: messageBody });
export type SendMessageInput = z.infer<typeof sendMessageSchema>;

/** Sending a post, a reel or an event to people the sender follows, with a note if they like. */
export const shareInMessagesSchema = z.object({
  kind: z.enum(SHARED_KINDS),
  id: z.guid(),
  to: z
    .array(z.guid())
    .min(1, 'Pick someone to send it to.')
    .max(LIMITS.shareMaxPeople, `You can send to ${LIMITS.shareMaxPeople} people at a time.`),
  note: z.string().trim().max(LIMITS.messageMaxLength, 'Messages can be up to 4,000 characters.'),
});

export const conversationIdSchema = z.object({ conversationId: z.guid() });

/** A page of a thread: the messages before this time, or the newest when null. */
export const messagePageSchema = z.object({
  conversationId: z.guid(),
  before: z.iso.datetime({ offset: true }).nullable(),
});
