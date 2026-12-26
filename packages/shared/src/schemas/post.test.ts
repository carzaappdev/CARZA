import { describe, expect, it } from 'vitest';
import { createPostSchema, updateProfileSchema } from './post';

const uid = '11111111-1111-4111-8111-111111111111';
const photo = {
  path: `${uid}/22222222-2222-4222-8222-222222222222.webp`,
  width: 1200,
  height: 900,
};

describe('createPostSchema', () => {
  it('accepts text, photos, or both', () => {
    expect(createPostSchema.safeParse({ body: 'hi', photos: [], replyToId: null }).success).toBe(
      true,
    );
    expect(createPostSchema.safeParse({ body: '', photos: [photo], replyToId: null }).success).toBe(
      true,
    );
  });

  it('rejects empty posts (whitespace counts as empty)', () => {
    expect(createPostSchema.safeParse({ body: '   ', photos: [], replyToId: null }).success).toBe(
      false,
    );
  });

  it('caps length and photo count', () => {
    expect(
      createPostSchema.safeParse({ body: 'x'.repeat(501), photos: [], replyToId: null }).success,
    ).toBe(false);
    expect(
      createPostSchema.safeParse({ body: '', photos: Array(5).fill(photo), replyToId: null })
        .success,
    ).toBe(false);
  });

  it('rejects photo paths outside the expected shape', () => {
    const bad = { ...photo, path: `../${uid}/x.webp` };
    expect(createPostSchema.safeParse({ body: '', photos: [bad], replyToId: null }).success).toBe(
      false,
    );
  });
});

describe('updateProfileSchema', () => {
  const profile = { displayName: 'Ana', username: 'ana_drives', bio: '', avatarPath: null };

  it('takes a banner from the member’s own folder, or none', () => {
    expect(updateProfileSchema.safeParse({ ...profile, coverPath: photo.path }).success).toBe(true);
    expect(updateProfileSchema.safeParse({ ...profile, coverPath: null }).success).toBe(true);
  });

  it('refuses a banner that is not a picture in a member’s folder', () => {
    for (const coverPath of [
      `${uid}/../${uid}/x.webp`,
      'https://example.com/banner.jpg',
      `${uid}/x.svg`,
    ])
      expect(updateProfileSchema.safeParse({ ...profile, coverPath }).success).toBe(false);
  });

  it('takes how the banner sits in its frame, within the frame and the zoom it allows', () => {
    const framed = (coverFrame: unknown) =>
      updateProfileSchema.safeParse({ ...profile, coverPath: photo.path, coverFrame });
    // Left out: the form of an older app, which keeps whatever framing is saved.
    expect(framed(undefined).success).toBe(true);
    for (const ok of [
      { x: 0.5, y: 0.5, zoom: 1 },
      { x: 0, y: 1, zoom: 4 },
      { x: 0.25, y: 0.8, zoom: 2.35 },
    ])
      expect(framed(ok).success, JSON.stringify(ok)).toBe(true);
    for (const bad of [
      { x: -0.1, y: 0.5, zoom: 1 },
      { x: 0.5, y: 1.1, zoom: 1 },
      { x: 0.5, y: 0.5, zoom: 0.5 },
      { x: 0.5, y: 0.5, zoom: 4.5 },
      { x: 0.5, y: 0.5 },
      { x: '0.5', y: 0.5, zoom: 1 },
    ])
      expect(framed(bad).success, JSON.stringify(bad)).toBe(false);
  });
});
