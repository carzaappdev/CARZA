import { describe, expect, it } from 'vitest';
import { closeRemovalSchema, removalReference, removalRequestSchema } from '../schemas/removal';
import { describeNotificationEmail } from './emails';
import { describePush, mutedPushCategories, visibleNotificationTypes } from './notifications';
import { removalTimeLeft, takedownTargets } from './removal';

const ID = '0f81c2d4-1b2a-4c3d-8e4f-5a6b7c8d9e0f';
const FILE = `/storage/v1/object/public/avatars/${ID}/face.webp`;
const all = (text: string) => takedownTargets(text, ['www.example.com', 'files.example.com']);
const at = (text: string) => all(text)[0] ?? null;

describe('takedownTargets', () => {
  it('finds a post, a reel or an event, also inside someone’s own words', () => {
    expect(at(`https://www.example.com/p/${ID}?utm=1`)).toEqual({ kind: 'post', id: ID });
    expect(at(`example.com/reels/${ID}/`)).toEqual({ kind: 'reel', id: ID });
    expect(at(`100% me. It’s here: (/events/${ID}).`)).toEqual({ kind: 'event', id: ID });
  });

  it('finds a profile', () => {
    const profile = { kind: 'profile', username: 'jordan_reyes' };
    expect(at('https://www.example.com/u/Jordan_Reyes')).toEqual(profile);
    expect(at('/u/jordan_reyes?tab=posts')).toEqual(profile);
  });

  it('finds a picture by its file, as a page shows it too', () => {
    const file = { kind: 'file', bucket: 'avatars', path: `${ID}/face.webp` };
    expect(at(`https://files.example.com${FILE}`)).toEqual(file);
    const source = `https://Files.Example.com${FILE}`;
    for (const resizer of ['_next', '_vercel'])
      expect(
        at(`https://www.example.com/${resizer}/image?url=${encodeURIComponent(source)}&w=96&q=75`),
      ).toEqual({ ...file, source });
  });

  it('finds every address in the order they come in, and never one hidden inside another', () => {
    expect(all(`/u/jordan_reyes, https://files.example.com${FILE} and /p/${ID}.`)).toMatchObject([
      { kind: 'profile' },
      { kind: 'file' },
      { kind: 'post' },
    ]);
    expect(at(`https://www.example.com/p/${ID}?x=https://files.example.com${FILE}`)).toEqual({
      kind: 'post',
      id: ID,
    });
  });

  it('answers nothing for anything else', () => {
    for (const address of [
      '',
      'On my ex’s profile',
      '/p/123',
      `/p/${ID}0`,
      '/u/ab',
      '/listings/1',
      // A dealership's name isn't a member's, however it starts.
      '/u/harbor-motors',
      // The same path on another site, or behind a host that only looks like Carza's.
      `https://forum.example.org/p/${ID}`,
      `https://www.example.com.example.org/p/${ID}`,
      `https://www.example.com@example.org/p/${ID}`,
      // A private file.
      FILE.replace('avatars', 'dealer-documents'),
      FILE.replace('avatars/', 'avatars/../removed-content/'),
    ])
      expect(at(address), address).toBeNull();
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
    const close = { requestId: ID, takenDown: true, minor: false, note: '' };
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
