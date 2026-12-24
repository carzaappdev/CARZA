import { describe, expect, it } from 'vitest';
import { eventFormSchema, joinByLinkSchema, updateEventSchema } from './event';

const inHours = (h: number) => new Date(Date.now() + h * 3_600_000).toISOString();
const event = (startsAt: string) => ({
  title: 'Cars & Coffee',
  description: '',
  startsAt,
  endsAt: null,
  timezone: 'America/Chicago',
  venueName: 'Lot',
  address: '',
  postalCode: '78701',
  capacity: null,
  coverPath: null,
});
const eventId = '6f1c0b1e-8a6f-4f7a-9a51-1d6c0f2a7b10';

describe('event schemas', () => {
  it('new events start in the future', () => {
    expect(eventFormSchema.safeParse(event(inHours(2))).success).toBe(true);
    expect(eventFormSchema.safeParse(event(inHours(-1))).success).toBe(false);
  });

  it('a year typed wrong is caught, for a new event and for an edited one', () => {
    const far = event(inHours(100 * 365 * 24));
    const said = 'Pick a date within the next five years.';
    expect(eventFormSchema.safeParse(far).error?.issues[0]?.message).toBe(said);
    expect(updateEventSchema.safeParse({ eventId, event: far }).error?.issues[0]?.message).toBe(
      said,
    );
  });

  it('a meet that’s under way can still be edited', () => {
    expect(updateEventSchema.safeParse({ eventId, event: event(inHours(-1)) }).success).toBe(true);
  });

  it('ends after it starts, within a week', () => {
    const start = inHours(2);
    expect(eventFormSchema.safeParse({ ...event(start), endsAt: inHours(1) }).success).toBe(false);
    expect(eventFormSchema.safeParse({ ...event(start), endsAt: inHours(24 * 8) }).success).toBe(
      false,
    );
  });

  it('events are public unless the host makes them private', () => {
    expect(eventFormSchema.parse(event(inHours(2))).isPrivate).toBe(false);
    expect(eventFormSchema.parse({ ...event(inHours(2)), isPrivate: true }).isPrivate).toBe(true);
  });

  it('an invite link carries a 24-character URL-safe secret', () => {
    expect(joinByLinkSchema.safeParse({ eventId, token: 'aB3_-xYz9QwErTyUiOpAsDfG' }).success).toBe(
      true,
    );
    expect(joinByLinkSchema.safeParse({ eventId, token: 'short' }).success).toBe(false);
    expect(joinByLinkSchema.safeParse({ eventId, token: 'aB3_-xYz9QwErTyUiOpAsD/=' }).success).toBe(
      false,
    );
  });
});
