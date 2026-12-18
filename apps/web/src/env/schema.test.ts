import { describe, expect, it } from 'vitest';
import { previewSampleMember, validateEnv } from './schema';

const valid = {
  NEXT_PUBLIC_SUPABASE_URL: 'http://127.0.0.1:54321',
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_xxxxxxxxxxxxxxxxxxxxxxxx',
  NEXT_PUBLIC_SITE_URL: 'http://localhost:3000',
};

describe('validateEnv', () => {
  it('accepts the minimum dev config', () => {
    expect(validateEnv(valid).NEXT_PUBLIC_SITE_URL).toBe('http://localhost:3000');
  });

  it('lists every missing variable', () => {
    expect(() => validateEnv({})).toThrowError(
      /NEXT_PUBLIC_SUPABASE_URL[\s\S]*NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY[\s\S]*NEXT_PUBLIC_SITE_URL/,
    );
  });

  it('treats empty strings as missing', () => {
    expect(() => validateEnv({ ...valid, NEXT_PUBLIC_SITE_URL: '' })).toThrowError(
      /NEXT_PUBLIC_SITE_URL/,
    );
  });

  it('builds for production without email settings (nothing sends email yet)', () => {
    expect(() => validateEnv({ ...valid, VERCEL_ENV: 'production' })).not.toThrow();
  });

  it('signs in as the preview sample member only off production, and only a sample account', () => {
    const preview = validateEnv({
      ...valid,
      PREVIEW_SAMPLE_MEMBER: 'demo-buyer2@carza.test',
      SUPABASE_SECRET_KEY: 'sb_secret_xxxxxxxxxxxxxxxxxxxx',
      VERCEL_ENV: 'preview',
    });
    expect(previewSampleMember(preview)).toBe('demo-buyer2@carza.test');
    expect(previewSampleMember({ ...preview, VERCEL_ENV: undefined })).toBe(
      'demo-buyer2@carza.test',
    );
    expect(previewSampleMember({ ...preview, VERCEL_ENV: 'production' })).toBeNull();
    expect(previewSampleMember({ ...preview, SUPABASE_SECRET_KEY: undefined })).toBeNull();
    expect(previewSampleMember({ ...preview, PREVIEW_SAMPLE_MEMBER: undefined })).toBeNull();
    for (const email of ['someone@gmail.com', 'demo@carza.test.evil.com', 'Demo@carza.test'])
      expect(() => validateEnv({ ...valid, PREVIEW_SAMPLE_MEMBER: email })).toThrowError(
        /PREVIEW_SAMPLE_MEMBER/,
      );
  });

  it('does not echo secret values in the error', () => {
    expect.assertions(1);
    try {
      validateEnv({ ...valid, RESEND_API_KEY: 'not-a-real-key-123' });
    } catch (e) {
      expect(String(e)).not.toContain('not-a-real-key-123');
    }
  });
});
