import { describe, expect, it } from 'vitest';
import { photosLeftOut } from './photo-picks';

const none = { unreadable: [], notSent: [], why: null, over: 0, max: 30 };

describe('photosLeftOut', () => {
  it('says nothing when every photo was added', () => {
    expect(photosLeftOut(none)).toBeNull();
  });

  it('names the files that aren’t photos', () => {
    expect(photosLeftOut({ ...none, unreadable: ['front.heic'] })).toBe(
      'Not a photo we can read: front.heic. Add it again as a JPEG or PNG.',
    );
    expect(photosLeftOut({ ...none, unreadable: ['a.heic', 'b.heic'] })).toBe(
      'Not photos we can read: a.heic and b.heic. Add them again as a JPEG or PNG.',
    );
  });

  it('says what stopped the upload, and which photos that left out', () => {
    expect(
      photosLeftOut({
        ...none,
        why: 'The upload didn’t finish.',
        notSent: ['1.jpg', '2.jpg', '3.jpg', '4.jpg', '5.jpg'],
      }),
    ).toBe('The upload didn’t finish. Not added: 1.jpg, 2.jpg, 3.jpg and 2 more.');
  });

  it('says how many were over the limit', () => {
    expect(photosLeftOut({ ...none, over: 4 })).toBe('4 more didn’t fit: 30 photos is the most.');
  });
});
