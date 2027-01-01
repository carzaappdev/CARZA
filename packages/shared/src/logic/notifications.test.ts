import { describe, expect, it } from 'vitest';
import {
  describeNotification,
  describePush,
  IPHONE_ENDPOINT,
  MARKETPLACE_NOTIFICATION_TYPES,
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
    expect(
      describeNotification('event_invite', { event_id: id, snippet: 'Garage night' }, actor),
    ).toEqual({ text: 'invited you to Garage night', href: `/events/${id}` });
  });
  it('hides marketplace types and malformed data', () => {
    expect(describeNotification('new_message', {}, actor)).toBeNull();
    expect(
      describeNotification('post_like', notificationDataSchema.parse({ post_id: 'nope' }), actor),
    ).toBeNull();
  });
});

describe('a report alert, for Carza’s admins', () => {
  const data = notificationDataSchema.parse({ target_type: 'post', reason: 'offensive' });

  it('names the kind of thing and the reason, and opens the queue', () => {
    expect(describeNotification('report_received', data, null)).toEqual({
      text: 'A member reported a post: Harassment, hate or nudity',
      href: '/account/reports',
    });
    // A reason only a car for sale can have.
    expect(
      describeNotification('report_received', { target_type: 'listing', reason: 'stolen' }, null)
        ?.text,
    ).toBe('A member reported a car for sale: Stolen, or not theirs to sell');
    expect(describeNotification('report_received', { target_type: 'event' }, null)?.text).toBe(
      'A member reported an event',
    );
    expect(describeNotification('report_received', {}, null)).toBeNull();
  });

  it('takes the place of the last one on a phone, is in both builds, and can’t be muted', () => {
    const another = { target_type: 'user', reason: 'spam' } as const;
    expect(describePush('report_received', data, null)?.tag).toBe(
      describePush('report_received', another, null)?.tag,
    );
    for (const fullExperience of [true, false])
      expect(visibleNotificationTypes(fullExperience)).toContain('report_received');
    expect(mutedPushCategories(['report_received'])).toEqual([]);
  });
});

describe('an application alert, for Carza’s admins', () => {
  const dealership_id = '8a2b7c10-0000-4000-8000-000000000001';
  const alert = (data: object) =>
    describeNotification(
      'application_received',
      notificationDataSchema.parse({ dealership_id, dealership_name: 'Harbor Motors', ...data }),
      null,
    );

  it('says who applied, as what, and opens that application', () => {
    expect(alert({ step: 'applied' })).toEqual({
      text: 'Harbor Motors applied as a dealership.',
      href: `/account/dealer-applications/${dealership_id}`,
    });
    expect(alert({ step: 'applied', kind: 'service' })).toEqual({
      text: 'Harbor Motors applied as a service shop.',
      href: `/account/shop-applications/service/${dealership_id}`,
    });
    expect(alert({ step: 'documents' })?.text).toBe(
      'Harbor Motors added documents to its dealership application.',
    );
    expect(alert({ step: 'answered', kind: 'parts' })).toEqual({
      text: 'Harbor Motors answered what CARZA asked about its parts shop application.',
      href: `/account/shop-applications/parts/${dealership_id}`,
    });
    expect(describeNotification('application_received', {}, null)).toBeNull();
  });

  it('is one alert for each business on a phone, and can’t be muted', () => {
    const tag = (data: object) =>
      describePush('application_received', { dealership_id, ...data }, null)?.tag;
    expect(tag({ step: 'applied' })).toBe(tag({ step: 'answered' }));
    expect(tag({ dealership_id: '8a2b7c10-0000-4000-8000-000000000002' })).not.toBe(tag({}));
    expect(mutedPushCategories(['application_received'])).toEqual([]);
    // The page it opens is part of the full app.
    expect(visibleNotificationTypes(true)).toContain('application_received');
    expect(visibleNotificationTypes(false)).not.toContain('application_received');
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
      'event_invite',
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

  it('takes an iPhone by its token at Apple, which comes without keys', () => {
    const accepts = (device: unknown) => pushSubscriptionSchema.safeParse(device).success;
    const token = '0a'.repeat(32);
    expect(accepts({ endpoint: IPHONE_ENDPOINT + token })).toBe(true);
    for (const wrong of [
      '',
      'zz'.repeat(32),
      `${token}/../..`,
      `${token}?x`,
      token.toUpperCase(),
    ]) {
      expect(accepts({ endpoint: IPHONE_ENDPOINT + wrong }), wrong).toBe(false);
    }
    expect(accepts({ endpoint: `https://api.push.apple.com.evil.test/3/device/${token}` })).toBe(
      false,
    );
    expect(accepts({ endpoint: 'https://fcm.googleapis.com/x' })).toBe(false);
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

  describe('about a test drive', () => {
    const drive = {
      dealership_id: dealership,
      dealership_name: 'Harbor Motors',
      car: '2022 Ferrari Roma',
      time_zone: 'America/Denver',
      confirmed_time: '2026-12-26T22:30:00+00:00',
    };
    const buyer = { username: 'jordan', display_name: 'Jordan Reyes' };
    const text = (type: Parameters<typeof describeNotification>[0], data: object) =>
      describeNotification(type, notificationDataSchema.parse({ ...drive, ...data }), null)?.text;

    it('tell the dealership who asked, for which car, and for when', () => {
      const asked = {
        to_dealer: true,
        confirmed_time: undefined,
        proposed_times: ['2026-12-26T22:30:00+00:00', '2026-12-27T17:00:00+00:00'],
      };
      // The name goes in front of the words, in the app's list as on the phone.
      const data = notificationDataSchema.parse({ ...drive, ...asked });
      expect(describePush('test_drive_requested', data, buyer)?.body).toBe(
        'Jordan Reyes asked to test drive your 2022 Ferrari Roma: Sat, Dec 26, 3:30 PM MST · Sun, Dec 27, 10:00 AM MST.',
      );
      expect(describePush('test_drive_cancelled', data, buyer)?.body).toBe(
        'Jordan Reyes cancelled their test drive of your 2022 Ferrari Roma.',
      );
      // Called off after a time was agreed, by someone whose account is gone since.
      expect(text('test_drive_cancelled', { to_dealer: true })).toBe(
        'A buyer cancelled their test drive of your 2022 Ferrari Roma on Sat, Dec 26, 3:30 PM MST.',
      );
    });

    it('tell the buyer which car, where, and when', () => {
      expect(text('test_drive_confirmed', {})).toBe(
        'Your test drive of the 2022 Ferrari Roma at Harbor Motors is confirmed for Sat, Dec 26, 3:30 PM MST.',
      );
      expect(text('test_drive_confirmed', { rescheduled: true })).toBe(
        'Your test drive of the 2022 Ferrari Roma at Harbor Motors was moved to Sat, Dec 26, 3:30 PM MST.',
      );
      expect(text('test_drive_declined', { confirmed_time: undefined })).toBe(
        'Harbor Motors couldn’t fit in your test drive of the 2022 Ferrari Roma.',
      );
      expect(text('test_drive_cancelled', { to_dealer: false })).toBe(
        'Your test drive of the 2022 Ferrari Roma at Harbor Motors on Sat, Dec 26, 3:30 PM MST was cancelled.',
      );
    });

    it('say what they can when something is missing or odd: nothing is lost with it', () => {
      expect(text('test_drive_confirmed', { confirmed_time: null, time_zone: 4 })).toBe(
        'Your test drive of the 2022 Ferrari Roma at Harbor Motors is confirmed.',
      );
      const old = notificationDataSchema.parse({
        test_drive_id: '6a9d1c2e-3f4b-4a5c-8d6e-7f8091a2b3c4',
        dealership_id: dealership,
        confirmed_time: null,
        to_dealer: true,
      });
      expect(describeNotification('test_drive_requested', old, null)?.text).toBe(
        'A buyer asked for a test drive.',
      );
      expect(describeNotification('test_drive_cancelled', old, null)?.text).toBe(
        'A buyer cancelled their test drive.',
      );
    });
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

  // Offers on cars are switched off (Mahdy, 2026-12-12). The database still knows the types.
  it('say nothing about offers, which are switched off', () => {
    for (const type of [
      'offer_received',
      'offer_accepted',
      'offer_countered',
      'offer_declined',
      'offer_withdrawn',
    ] as const) {
      expect(describeNotification(type, { dealership_id: dealership, to_dealer: true }, null)).toBe(
        null,
      );
      expect(MARKETPLACE_NOTIFICATION_TYPES as readonly string[]).not.toContain(type);
    }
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
        something_else: 'dropped',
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
