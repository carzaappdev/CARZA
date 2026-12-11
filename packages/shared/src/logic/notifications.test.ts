import { describe, expect, it } from 'vitest';
import {
  describeNotification,
  describePush,
  mutedPushCategories,
  mutedPushTypes,
  notificationDataSchema,
  pushPreferencesSchema,
  pushSubscriptionSchema,
  visibleNotificationTypes,
} from './notifications';

const id = '6f1c0b1e-8a6f-4f7a-9a51-1d6c0f2a7b10';
const actor = { username: 'jordan' };

describe('describeNotification', () => {
  it('groups likes', () => {
    expect(describeNotification('post_like', { post_id: id, count: 1 }, actor)?.text).toBe(
      'liked your post',
    );
    expect(
      describeNotification('post_like', { post_id: id, count: 3, snippet: 'WRX' }, actor),
    ).toEqual({
      text: 'and 2 others liked your post: “WRX”',
      href: `/p/${id}`,
    });
  });
  it('links replies to the conversation and reminders to the event', () => {
    expect(describeNotification('post_reply', { post_id: id, parent_id: id }, actor)?.href).toBe(
      `/p/${id}`,
    );
    expect(
      describeNotification('event_reminder', { event_id: id, snippet: 'Cars & Coffee' }, null)
        ?.text,
    ).toBe('Cars & Coffee starts soon. See you there!');
    expect(
      describeNotification('event_updated', { event_id: id, snippet: 'Night cruise' }, actor),
    ).toEqual({ text: 'changed the time or place of Night cruise', href: `/events/${id}` });
  });
  it('hides marketplace types and malformed data', () => {
    expect(describeNotification('new_message', {}, actor)).toBeNull();
    expect(
      describeNotification('post_like', notificationDataSchema.parse({ post_id: 'nope' }), actor),
    ).toBeNull();
  });
});

describe('push', () => {
  it('reads like the in-app row, with the name first', () => {
    expect(
      describePush(
        'post_like',
        { post_id: id, count: 2 },
        { username: 'jordan', display_name: 'Jordan' },
      ),
    ).toEqual({
      title: 'Carza',
      body: 'Jordan and 1 other liked your post',
      url: `/p/${id}`,
      tag: `post_like:${id}`,
    });
    expect(describePush('event_reminder', { event_id: id, snippet: 'Cruise' }, null)?.body).toBe(
      'Cruise starts soon. See you there!',
    );
    expect(describePush('new_message', {}, null)).toBeNull();
  });

  it('maps settings switches to muted types and back', () => {
    const types = mutedPushTypes(['likes', 'events']);
    expect(types).toEqual([
      'post_like',
      'reel_like',
      'event_rsvp',
      'event_reminder',
      'event_cancelled',
    ]);
    expect(mutedPushCategories(types)).toEqual(['likes', 'events']);
    expect(pushPreferencesSchema.safeParse({ muted: ['nope'] }).success).toBe(false);
  });

  it('only accepts https subscriptions with well-formed keys', () => {
    const keys = { p256dh: 'B'.repeat(87), auth: 'a'.repeat(22) };
    expect(
      pushSubscriptionSchema.safeParse({ endpoint: 'https://fcm.googleapis.com/x', keys }).success,
    ).toBe(true);
    expect(pushSubscriptionSchema.safeParse({ endpoint: 'http://evil.test/x', keys }).success).toBe(
      false,
    );
    expect(
      pushSubscriptionSchema.safeParse({
        endpoint: 'https://x.test',
        keys: { ...keys, auth: 'x' },
      }).success,
    ).toBe(false);
  });
});

describe('marketplace and dealer notifications', () => {
  const dealership = '2780d0b0-30e1-3aba-be62-46a741903580';
  const conversation = '0b5c9a1e-1f2d-4c3b-9a8e-7d6c5b4a3f21';

  it('are listed in the full app only', () => {
    const launch = visibleNotificationTypes(false);
    const full = visibleNotificationTypes(true);
    for (const type of ['new_message', 'test_drive_confirmed', 'dealership_verified'] as const) {
      expect(launch).not.toContain(type);
      expect(full).toContain(type);
    }
    expect(full).toContain('post_like');
  });

  it('open a dealer conversation on the right side: the buyer’s thread, or the dealer’s lead', () => {
    const data = {
      conversation_id: conversation,
      dealership_id: dealership,
      sender_name: 'Lakeside Toyota Honda',
      preview: 'It is. Want to come see it?',
    };
    expect(describeNotification('new_message', { ...data, to_dealer: false }, null)).toEqual({
      text: 'Lakeside Toyota Honda: “It is. Want to come see it?”',
      href: `/messages/${conversation}`,
    });
    expect(describeNotification('new_message', { ...data, to_dealer: true }, null)?.href).toBe(
      `/dealer/${dealership}/leads/${conversation}`,
    );
  });

  it('leave direct messages to the inbox', () => {
    expect(describeNotification('new_message', { conversation_id: conversation }, null)).toBeNull();
  });

  it('open a conversation with a service shop on the right side: the member’s thread, or the shop’s inbox', () => {
    const data = {
      conversation_id: conversation,
      dealership_id: dealership,
      kind: 'service' as const,
      sender_name: 'Apex Detailing',
      preview: 'Thursday works.',
    };
    expect(describeNotification('new_message', { ...data, to_dealer: false }, null)).toEqual({
      text: 'Apex Detailing: “Thursday works.”',
      href: `/messages/${conversation}`,
    });
    expect(describeNotification('new_message', { ...data, to_dealer: true }, null)?.href).toBe(
      `/dealer/${dealership}/service/messages/${conversation}`,
    );
  });

  it('tell a shop’s owner what Carza decided, at the door they applied through', () => {
    const data = { dealership_id: dealership, dealership_name: 'Apex Detailing' };
    expect(describeNotification('shop_approved', { ...data, kind: 'service' }, null)).toEqual({
      text: 'Apex Detailing is approved. Your listing is live in Services.',
      href: '/service-shop',
    });
    for (const type of ['shop_needs_info', 'shop_declined', 'shop_suspended'] as const) {
      expect(describeNotification(type, { ...data, kind: 'service' }, null)?.href).toBe(
        '/service-shop/application',
      );
      expect(describeNotification(type, { ...data, kind: 'parts' }, null)?.href).toBe(
        '/parts-shop/application',
      );
      // Without the kind there is no door to send them to.
      expect(describeNotification(type, data, null)).toBeNull();
    }
    expect(visibleNotificationTypes(true)).toContain('shop_approved');
    expect(visibleNotificationTypes(false)).not.toContain('shop_approved');
  });

  it('send each side of a test drive to its own screen', () => {
    expect(
      describeNotification(
        'test_drive_requested',
        { dealership_id: dealership, to_dealer: true },
        null,
      )?.href,
    ).toBe(`/dealer/${dealership}/test-drives`);
    expect(describeNotification('test_drive_confirmed', {}, null)).toEqual({
      text: 'Your test drive is confirmed.',
      href: '/account/test-drives',
    });
    expect(describeNotification('test_drive_confirmed', { rescheduled: true }, null)?.text).toBe(
      'Your test drive was moved to a new time.',
    );
    expect(
      describeNotification(
        'test_drive_cancelled',
        { dealership_id: dealership, to_dealer: true },
        null,
      )?.href,
    ).toBe(`/dealer/${dealership}/test-drives`);
    expect(
      describeNotification(
        'test_drive_cancelled',
        { dealership_id: dealership, to_dealer: false },
        null,
      )?.href,
    ).toBe('/account/test-drives');
  });

  it('tell an applicant what Carza decided, and where to look', () => {
    const data = { dealership_id: dealership, dealership_name: 'Harbor Motors' };
    expect(describeNotification('dealership_verified', data, null)).toEqual({
      text: 'Harbor Motors is approved. Dealer Tools are open.',
      href: '/dealer',
    });
    for (const type of [
      'dealership_needs_info',
      'dealership_rejected',
      'dealership_suspended',
    ] as const)
      expect(describeNotification(type, data, null)?.href).toBe('/dealer/application');
  });

  it('tell the dealership about an offer and send staff to the offers screen', () => {
    const data = {
      dealership_id: dealership,
      vehicle: '2024 Ferrari 296 GTB',
      amount_cents: 21_050_000,
      to_dealer: true,
    };
    expect(describeNotification('offer_received', data, null)).toEqual({
      text: 'New offer of $210,500 on the 2024 Ferrari 296 GTB.',
      href: `/dealer/${dealership}/activity`,
    });
    expect(describeNotification('offer_accepted', data, null)?.text).toBe(
      'The buyer accepted your counteroffer of $210,500 on the 2024 Ferrari 296 GTB.',
    );
    expect(describeNotification('offer_withdrawn', data, null)?.text).toBe(
      'A buyer withdrew their offer on the 2024 Ferrari 296 GTB.',
    );
  });

  it('tell the buyer what the dealer answered, and never call an accepted offer a sale', () => {
    const data = {
      dealership_id: dealership,
      vehicle: '2024 Ferrari 296 GTB',
      amount_cents: 21_500_000,
      to_dealer: false,
    };
    expect(describeNotification('offer_countered', data, null)).toEqual({
      text: 'The dealer made a counteroffer of $215,000 on the 2024 Ferrari 296 GTB.',
      href: '/account/offers',
    });
    const accepted = describeNotification('offer_accepted', data, null);
    expect(accepted?.text).toBe('Your offer of $215,000 on the 2024 Ferrari 296 GTB was accepted.');
    expect(accepted?.text).not.toMatch(/sold|bought|yours/i);
    expect(describeNotification('offer_declined', data, null)?.text).toBe(
      'The dealer declined your offer on the 2024 Ferrari 296 GTB.',
    );
  });

  it('say why an offer was closed when the car went, rather than that the dealer said no', () => {
    const data = { vehicle: '2024 Ferrari 296 GTB', to_dealer: false };
    expect(describeNotification('offer_declined', { ...data, reason: 'sold' }, null)?.text).toBe(
      'The 2024 Ferrari 296 GTB has been sold. Your offer is closed.',
    );
    expect(describeNotification('offer_declined', { ...data, reason: 'removed' }, null)?.text).toBe(
      'The 2024 Ferrari 296 GTB is no longer for sale. Your offer is closed.',
    );
    // With nothing known about the car, it still reads as a sentence.
    expect(describeNotification('offer_declined', { reason: 'sold' }, null)?.text).toBe(
      'A car has been sold. Your offer is closed.',
    );
  });

  it('keep the fields they need through the data check', () => {
    expect(
      notificationDataSchema.parse({
        conversation_id: conversation,
        listing_id: null,
        dealership_id: dealership,
        sender_name: 'Jordan',
        preview: 'Hi',
        to_dealer: true,
        confirmed_time: '2026-12-12T21:30:00+00:00',
      }),
    ).toEqual({
      conversation_id: conversation,
      listing_id: null,
      dealership_id: dealership,
      sender_name: 'Jordan',
      preview: 'Hi',
      to_dealer: true,
    });
  });
});
