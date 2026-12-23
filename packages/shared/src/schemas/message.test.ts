import { describe, expect, it } from 'vitest';
import { LIMITS } from '../constants/limits';
import { shareInMessagesSchema } from './message';

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const people = (count: number) => Array.from({ length: count }, (_, i) => id(i + 1));
const share = (overrides: Record<string, unknown> = {}) =>
  shareInMessagesSchema.safeParse({
    kind: 'post',
    id: id(0),
    to: people(1),
    note: '',
    ...overrides,
  });

describe('shareInMessagesSchema', () => {
  it('takes a post, a reel or an event, with or without a note', () => {
    for (const kind of ['post', 'reel', 'event']) expect(share({ kind }).success).toBe(true);
    expect(share({ note: '  look at this  ' }).data?.note).toBe('look at this');
    expect(share({ kind: 'listing' }).success).toBe(false);
  });

  it('goes to at least one person and at most 10', () => {
    expect(share({ to: [] }).success).toBe(false);
    expect(share({ to: people(LIMITS.shareMaxPeople) }).success).toBe(true);
    expect(share({ to: people(LIMITS.shareMaxPeople + 1) }).error?.issues[0]?.message).toBe(
      'You can send to 10 people at a time.',
    );
  });

  it('keeps the note to a message’s length', () => {
    expect(share({ note: 'a'.repeat(LIMITS.messageMaxLength + 1) }).success).toBe(false);
  });
});
