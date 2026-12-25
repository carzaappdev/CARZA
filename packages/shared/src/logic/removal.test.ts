import { describe, expect, it } from 'vitest';
import { closeRemovalSchema, removalReference, removalRequestSchema } from '../schemas/removal';
import { describeNotificationEmail } from './emails';
import { describePush, mutedPushCategories, visibleNotificationTypes } from './notifications';
import { removalTimeLeft, takedownTarget } from './removal';

const ID = '0f81c2d4-1b2a-4c3d-8e4f-5a6b7c8d9e0f';
const FILE = `/storage/v1/object/public/avatars/${ID}/face.webp`;

describe('takedownTarget', () => {
  it('finds a post, a reel or an event, also inside someone’s own words', () => {
    expect(takedownTarget(`https://www.example.com/p/${ID}?utm=1`)).toEqual({
      kind: 'post',
      id: ID,
    });
    expect(takedownTarget(`/reels/${ID}`)).toEqual({ kind: 'reel', id: ID });
    expect(takedownTarget(`It’s here: /events/${ID}. 100% me.`)).toEqual({ kind: 'event', id: ID });
  });

  it('finds a profile', () => {
    const profile = { kind: 'profile', username: 'jordan_reyes' };
    expect(takedownTarget('https://www.example.com/u/Jordan_Reyes')).toEqual(profile);
    expect(takedownTarget('/u/jordan_reyes?tab=posts')).toEqual(profile);
  });

  it('finds a picture by its file, as a page shows it too', () => {
    const file = { kind: 'file', bucket: 'avatars', path: `${ID}/face.webp` };
    expect(takedownTarget(`https://files.example.com${FILE}`)).toEqual(file);
    const shown = encodeURIComponent(`https://files.example.com${FILE}`);
    expect(takedownTarget(`https://www.example.com/_next/image?url=${shown}&w=96&q=75`)).toEqual(
      file,
    );
  });

  it('answers nothing for anything else', () => {
    for (const address of ['', 'On my ex’s profile', '/p/123', `/p/${ID}0`, '/u/ab', '/listings/1'])
      expect(takedownTarget(address)).toBeNull();
  });
});

it('says how long is left of the 48 hours', () => {
  const now = Date.parse('2027-01-03T12:00:00Z');
  expect(removalTimeLeft('2027-01-03T11:59:00Z', now)).toBe('47 h left');
  expect(removalTimeLeft('2027-01-01T12:30:00Z', now)).toBe('Less than an hour left');
  expect(removalTimeLeft('2027-01-01T12:00:00Z', now)).toBe('Overdue');
});

describe('a request', () => {
  const request = {
    who: 'me',
    location: ` https://www.example.com/p/${ID} `,
    details: '',
    name: 'Sam Rivera',
    email: 'Sam@Example.com ',
    noConsent: 'on',
  };

  it('needs who is shown, where it is, a name, an email address and the statement', () => {
    expect(removalRequestSchema.parse(request)).toMatchObject({
      location: `https://www.example.com/p/${ID}`,
      email: 'sam@example.com',
    });
    for (const missing of ['who', 'location', 'name', 'email', 'noConsent'])
      expect(removalRequestSchema.safeParse({ ...request, [missing]: undefined }).success).toBe(
        false,
      );
  });

  it('is known by the start of its id', () => {
    expect(removalReference(ID)).toBe('0F81C2D4');
  });

  it('is closed with a reason where nothing was taken down', () => {
    const close = { requestId: ID, takenDown: true, note: '' };
    expect(closeRemovalSchema.safeParse(close).success).toBe(true);
    expect(closeRemovalSchema.safeParse({ ...close, takenDown: false }).success).toBe(false);
    const why = { ...close, takenDown: false, note: 'A car, nobody in it.' };
    expect(closeRemovalSchema.safeParse(why).success).toBe(true);
  });

  it('is told to Carza’s admins in every build, whatever they muted, with nothing about who asked', () => {
    const text =
      'Someone asked CARZA to take down an intimate image. It has to be down within 48 hours.';
    expect(describePush('removal_requested', {}, null)).toMatchObject({
      body: text,
      url: '/account/reports',
    });
    for (const fullExperience of [true, false])
      expect(visibleNotificationTypes(fullExperience)).toContain('removal_requested');
    expect(mutedPushCategories(['removal_requested'])).toEqual([]);
    expect(describeNotificationEmail('removal_requested', {})).toMatchObject({
      subject: 'Someone asked CARZA to take down an image',
      lines: [text],
      action: { label: 'Open Reports', href: '/account/reports' },
      footer: expect.stringContaining('there may be more in Reports') as string,
      dedupeKey: 'removal_requested',
    });
  });
});
