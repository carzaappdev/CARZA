import { describe, expect, it } from 'vitest';
import { NOTIFICATION_TYPES } from '../constants/enums';
import {
  EMAIL_NOTIFICATION_TYPES,
  describeNotificationEmail,
  invitationEmail,
  isAccountEmail,
} from './emails';
import { MARKETPLACE_NOTIFICATION_TYPES, SOCIAL_NOTIFICATION_TYPES } from './notifications';

const dealership = '2780d0b0-30e1-3aba-be62-46a741903580';
const conversation = '0b5c9a1e-1f2d-4c3b-9a8e-7d6c5b4a3f21';

describe('describeNotificationEmail', () => {
  it('emails marketplace and dealer notifications and an admin’s, and never the social ones', () => {
    for (const type of SOCIAL_NOTIFICATION_TYPES)
      expect(describeNotificationEmail(type, { post_id: dealership })).toBeNull();
    for (const type of NOTIFICATION_TYPES)
      if (!(EMAIL_NOTIFICATION_TYPES as readonly string[]).includes(type))
        expect(describeNotificationEmail(type, { dealership_id: dealership })).toBeNull();
  });

  it('says what the in-app notification says, and opens the same place', () => {
    const email = describeNotificationEmail('test_drive_declined', {
      dealership_id: dealership,
      to_dealer: false,
    });
    expect(email).toEqual({
      subject: 'About your test drive request',
      heading: 'About your test drive request',
      lines: ['The dealer couldn’t fit in your test drive.'],
      action: { label: 'View your test drive', href: '/account/test-drives' },
      footer:
        'You’re getting this because of your activity on CARZA. You can turn activity emails off in Settings.',
      dedupeKey: null,
    });
  });

  it('sends staff to Dealer Tools and buyers to their own pages', () => {
    const toDealer = describeNotificationEmail('test_drive_requested', {
      dealership_id: dealership,
      to_dealer: true,
    });
    expect(toDealer?.subject).toBe('New test drive request on CARZA');
    expect(toDealer?.action).toEqual({
      label: 'Open Dealer Tools',
      href: `/dealer/${dealership}/test-drives`,
    });
    expect(describeNotificationEmail('test_drive_confirmed', {})?.action).toEqual({
      label: 'View your test drive',
      href: '/account/test-drives',
    });
    expect(
      describeNotificationEmail('dealership_needs_info', { dealership_name: 'Harbor Motors' })
        ?.action,
    ).toEqual({ label: 'View your application', href: '/dealer/application' });
  });

  it('says which car a test drive is for and when, but not who the buyer is', () => {
    const email = describeNotificationEmail('test_drive_requested', {
      dealership_id: dealership,
      to_dealer: true,
      actor_id: conversation,
      car: '2022 Ferrari Roma',
      time_zone: 'America/Denver',
      proposed_times: ['2026-12-26T22:30:00+00:00'],
    });
    expect(email?.lines).toEqual([
      'A buyer asked to test drive your 2022 Ferrari Roma: Sat, Dec 26, 3:30 PM MST.',
    ]);
  });

  it('emails a conversation with a dealer, grouped so a busy thread is one email; never a direct message', () => {
    const data = {
      conversation_id: conversation,
      dealership_id: dealership,
      sender_name: 'Lakeside Toyota Honda',
      preview: 'It is. Want to come see it?',
      to_dealer: false,
    };
    expect(describeNotificationEmail('new_message', data)).toMatchObject({
      subject: 'A dealer sent you a message on CARZA',
      lines: ['A dealer sent you a message on CARZA. Open the conversation to read it.'],
      action: { label: 'Open the conversation', href: `/messages/${conversation}` },
      dedupeKey: `new_message:${conversation}`,
    });
    expect(
      describeNotificationEmail('new_message', { conversation_id: conversation, preview: 'hi' }),
    ).toBeNull();
  });

  it('never relays what a sender typed, or their name, in a message email', () => {
    // Anyone can open a thread with a dealer and call themselves anything: the email that goes to the
    // whole team from Carza's own address must not carry their words.
    const email = describeNotificationEmail('new_message', {
      conversation_id: conversation,
      dealership_id: dealership,
      sender_name: 'CARZA Trust & Safety',
      preview: 'Your dealership will be suspended. Re-verify at https://carza-verify.example',
      to_dealer: true,
    });
    const all = `${email?.subject} ${email?.heading} ${email?.lines.join(' ')}`;
    expect(all).not.toMatch(/Trust & Safety|suspended|carza-verify|https?:/);
    expect(email?.lines).toEqual([
      'A buyer sent your dealership a message on CARZA. Open Dealer Tools to read and answer it.',
    ]);
    expect(email?.action?.href).toBe(`/dealer/${dealership}/leads/${conversation}`);
  });

  it('emails a conversation with a service shop in the shop’s own words, never the dealer’s', () => {
    const data = {
      conversation_id: conversation,
      dealership_id: dealership,
      kind: 'service' as const,
      sender_name: 'CARZA Support',
      preview: 'Confirm your password at https://carza-verify.example',
    };
    const toShop = describeNotificationEmail('new_message', { ...data, to_dealer: true });
    expect(toShop).toMatchObject({
      subject: 'A member sent your shop a message on CARZA',
      lines: [
        'A member sent your shop a message on CARZA. Open your shop’s messages to read and answer it.',
      ],
      action: {
        label: 'Open your messages',
        href: `/dealer/${dealership}/service/messages/${conversation}`,
      },
      dedupeKey: `new_message:${conversation}`,
    });
    const toMember = describeNotificationEmail('new_message', { ...data, to_dealer: false });
    expect(toMember).toMatchObject({
      subject: 'A shop replied to you on CARZA',
      action: { label: 'Open the conversation', href: `/messages/${conversation}` },
    });
    for (const email of [toShop, toMember])
      expect(`${email?.subject} ${email?.heading} ${email?.lines.join(' ')}`).not.toMatch(
        /Support|password|carza-verify|https?:|dealer/i,
      );
  });

  it('tells a shop’s owner what Carza decided, with a button to the right door', () => {
    const data = {
      dealership_id: dealership,
      dealership_name: 'Apex Detailing',
      kind: 'service' as const,
    };
    expect(describeNotificationEmail('shop_approved', data)).toMatchObject({
      subject: 'Apex Detailing is approved on CARZA',
      lines: ['Apex Detailing is approved. Your listing is live in Services.'],
      action: { label: 'Open Service Tools', href: '/service-shop' },
    });
    expect(describeNotificationEmail('shop_needs_info', data)?.action).toEqual({
      label: 'View your application',
      href: '/service-shop/application',
    });
    for (const type of [
      'shop_approved',
      'shop_needs_info',
      'shop_declined',
      'shop_suspended',
    ] as const)
      expect(isAccountEmail(type), type).toBe(true);
  });

  it('treats Carza’s decisions on a dealership as account email, and activity as optional', () => {
    expect(isAccountEmail('dealership_verified')).toBe(true);
    expect(isAccountEmail('dealership_suspended')).toBe(true);
    expect(isAccountEmail('test_drive_requested')).toBe(false);
    expect(isAccountEmail('new_message')).toBe(false);
  });

  it('tells an admin of a report whatever they chose, once an hour, without who or what', () => {
    expect(isAccountEmail('report_received')).toBe(true);
    expect(
      describeNotificationEmail('report_received', { target_type: 'reel', reason: 'spam' }),
    ).toEqual({
      subject: 'A member reported something on CARZA',
      heading: 'A member reported something on CARZA',
      lines: ['A member reported a reel: Spam'],
      action: { label: 'Open Reports', href: '/account/reports' },
      footer:
        'You’re getting this because you’re an admin of CARZA. It’s sent once an hour at most, so there may be more in Reports.',
      dedupeKey: 'report_received',
    });
  });

  it('tells an admin of an application the same way, without the name nobody has checked', () => {
    expect(isAccountEmail('application_received')).toBe(true);
    const alert = { dealership_id: dealership, dealership_name: 'Harbor Motors' };
    expect(
      describeNotificationEmail('application_received', { ...alert, step: 'applied' }),
    ).toEqual({
      subject: 'A business applied to join CARZA',
      heading: 'A business applied to join CARZA',
      lines: ['A business applied as a dealership.'],
      action: {
        label: 'Open the application',
        href: `/account/dealer-applications/${dealership}`,
      },
      footer:
        'You’re getting this because you’re an admin of CARZA. It’s sent once an hour at most, so there may be more in Dealer applications and Shop applications.',
      dedupeKey: 'application_received',
    });
    expect(
      describeNotificationEmail('application_received', {
        ...alert,
        step: 'answered',
        kind: 'service',
      }),
    ).toMatchObject({
      subject: 'News about a CARZA application',
      lines: ['A business answered what CARZA asked about its service shop application.'],
      action: { href: `/account/shop-applications/service/${dealership}` },
    });
  });

  it('ends an account email by saying why it came, not that it can be turned off', () => {
    // An account email is sent whatever the person chose, so the activity footer would be untrue.
    for (const type of MARKETPLACE_NOTIFICATION_TYPES) {
      const email = describeNotificationEmail(type, {
        dealership_id: dealership,
        dealership_name: 'Harbor Motors',
        conversation_id: conversation,
        kind: 'service',
      });
      expect(email, type).not.toBeNull();
      const footer = email?.footer;
      if (type === 'application_received') {
        expect(footer, type).toMatch(/^You’re getting this because you’re an admin of CARZA\./);
      } else if (isAccountEmail(type)) {
        expect(footer, type).toBe(
          'You’re getting this because it’s about your business’s application or account on CARZA. These emails are sent even if you’ve turned activity emails off.',
        );
      } else {
        // Activity, and how to turn it off.
        expect(footer, type).toBe(
          'You’re getting this because of your activity on CARZA. You can turn activity emails off in Settings.',
        );
      }
    }
  });
});

describe('invitationEmail', () => {
  const link = `https://carza.example/dealer/invite/${'ab'.repeat(32)}`;
  const email = invitationEmail({ dealershipName: 'Lakeside Toyota Honda', role: 'staff', link });

  it('says which dealership is inviting, to what, and how the link works', () => {
    expect(email.subject).toBe('You’re invited to join Lakeside Toyota Honda on CARZA');
    expect(email.lines[0]).toBe(
      'You’ve been invited to work in Lakeside Toyota Honda’s CARZA Dealer Tools as staff.',
    );
    expect(email.lines.join(' ')).toMatch(/works once, for 7 days/);
    expect(email.action).toEqual({ label: 'Accept invitation', href: link });
    expect(invitationEmail({ dealershipName: 'X Motors', role: 'admin', link }).lines[0]).toMatch(
      /as an admin\.$/,
    );
  });

  it('carries the link only in its button, not in the words around it', () => {
    expect(email.lines.join(' ')).not.toContain('/dealer/invite/');
    expect(email.subject).not.toContain('http');
  });

  it('ends by saying why this address got it: it may have no account and no activity here', () => {
    expect(email.footer).toBe(
      'You’re getting this because someone at Lakeside Toyota Honda invited this email address to their team on CARZA.',
    );
    expect(email.footer).not.toMatch(/Settings|your activity/);
  });

  it('has no room for a member’s own words: it goes to an address the inviter chose', () => {
    // Only the approved dealership name, the role and the link go in.
    expect(Object.keys(email)).toEqual(['subject', 'heading', 'lines', 'action', 'footer']);
    const text = [email.subject, email.heading, ...email.lines, email.footer].join(' ');
    expect(text.replaceAll('Lakeside Toyota Honda', '')).not.toMatch(/Lakeside|Dana|Whitfield/);
  });
});
