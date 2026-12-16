import { describe, expect, it } from 'vitest';
import {
  LISTING_REPORT_REASONS,
  SOCIAL_REPORT_REASONS,
  reportReasonsFor,
  reportSchema,
} from './safety';

const id = '6f1c0b1e-8a6f-4f7a-9a51-1d6c0f2a7b10';

describe('reportSchema', () => {
  it('accepts social targets and trims details', () => {
    const r = reportSchema.parse({
      targetType: 'post',
      targetId: id,
      reason: 'spam',
      details: '  x ',
    });
    expect(r.details).toBe('x');
  });
  it('accepts a service shop’s listing and a parts business’s shop page', () => {
    for (const targetType of ['service_shop', 'parts_shop']) {
      expect(
        reportSchema.safeParse({ targetType, targetId: id, reason: 'misleading' }).success,
        targetType,
      ).toBe(true);
    }
  });
  it('accepts a member’s review of a part, for the reasons any post has', () => {
    expect(
      reportSchema.safeParse({ targetType: 'part_review', targetId: id, reason: 'misleading' })
        .success,
    ).toBe(true);
    expect(reportReasonsFor('part_review')).toBe(SOCIAL_REPORT_REASONS);
  });
  it('accepts a car for sale and a dealership', () => {
    for (const targetType of ['listing', 'dealership']) {
      expect(
        reportSchema.safeParse({ targetType, targetId: id, reason: 'scam' }).success,
        targetType,
      ).toBe(true);
    }
  });
  it('offers “stolen” for a car and for nothing else', () => {
    expect(
      reportSchema.safeParse({ targetType: 'listing', targetId: id, reason: 'stolen' }).success,
    ).toBe(true);
    for (const targetType of [
      'post',
      'reel',
      'event',
      'user',
      'message',
      'dealership',
      'service_shop',
      'parts_shop',
      'part_review',
    ]) {
      expect(
        reportSchema.safeParse({ targetType, targetId: id, reason: 'stolen' }).success,
        targetType,
      ).toBe(false);
    }
    expect(reportReasonsFor('listing')).toBe(LISTING_REPORT_REASONS);
    expect(reportReasonsFor('dealership')).toBe(SOCIAL_REPORT_REASONS);
    expect(reportReasonsFor('post')).toBe(SOCIAL_REPORT_REASONS);
  });
  it('says the same thing by the same name in both lists of reasons', () => {
    // The review queue labels a reason without knowing what it was offered for.
    const social = new Map<string, string>(SOCIAL_REPORT_REASONS);
    for (const [value, label] of LISTING_REPORT_REASONS)
      if (social.has(value)) expect(label, value).toBe(social.get(value));
  });
  it('rejects things that cannot be reported and unknown reasons', () => {
    expect(
      reportSchema.safeParse({ targetType: 'offer', targetId: id, reason: 'spam' }).success,
    ).toBe(false);
    expect(
      reportSchema.safeParse({ targetType: 'listing', targetId: id, reason: 'boring' }).success,
    ).toBe(false);
    expect(
      reportSchema.safeParse({ targetType: 'listing', targetId: 'not-an-id', reason: 'spam' })
        .success,
    ).toBe(false);
  });
});
