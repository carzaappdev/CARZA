import { describe, expect, it } from 'vitest';
import { DEALER_LOT_SIZES } from '../constants/enums';
import {
  dealerAccountSchema,
  dealerApplicationDraft,
  dealerApplicationSchema,
  dealerDocumentSchema,
  dealerWebsiteSchema,
  reviewDealerApplicationSchema,
} from './dealer';

const base = {
  legalName: 'Lakeside Motors LLC',
  publicName: '',
  licenseState: 'TX',
  licenseNumber: ' p-123456 ',
  addressLine1: '100 Lake St',
  postalCode: '78701',
  phone: '(512) 555-0100',
  lotSize: '26-50',
  website: '',
  representativeName: 'Dana Whitfield',
  representativeTitle: 'General Manager',
  email: ' Dana@Lakeside.example ',
  timezone: 'America/Chicago',
  validLicense: 'on',
  authorized: 'on',
  agreeReview: 'on',
};
const fails = (patch: Record<string, unknown>) =>
  !dealerApplicationSchema.safeParse({ ...base, ...patch }).success;

describe('dealerApplicationSchema', () => {
  it('accepts a complete application and tidies it', () => {
    const parsed = dealerApplicationSchema.parse(base);
    expect(parsed.licenseNumber).toBe('P-123456');
    expect(parsed.email).toBe('dana@lakeside.example');
    expect(parsed.publicName).toBeUndefined();
    expect(parsed.website).toBeUndefined();
    expect(parsed.addressLine2).toBeUndefined();
  });

  it('requires a lot size, and only takes the listed ranges', () => {
    const { lotSize: _lotSize, ...withoutLot } = base;
    expect(dealerApplicationSchema.safeParse(withoutLot).success).toBe(false);
    expect(fails({ lotSize: '' })).toBe(true);
    expect(fails({ lotSize: '5 acres' })).toBe(true);
    expect(fails({ lotSize: '1-1000' })).toBe(true);
    for (const lotSize of DEALER_LOT_SIZES) expect(fails({ lotSize }), lotSize).toBe(false);
  });

  it('lets an online-only dealership say it has no lot', () => {
    expect(dealerApplicationSchema.parse({ ...base, lotSize: 'online' }).lotSize).toBe('online');
  });

  it('requires every other starred field', () => {
    for (const field of [
      'legalName',
      'licenseState',
      'licenseNumber',
      'addressLine1',
      'postalCode',
      'phone',
      'representativeName',
      'representativeTitle',
      'email',
    ])
      expect(fails({ [field]: '' }), field).toBe(true);
  });

  it('requires all three acknowledgments', () => {
    for (const box of ['validLicense', 'authorized', 'agreeReview']) {
      expect(fails({ [box]: undefined }), box).toBe(true);
      expect(fails({ [box]: 'off' }), box).toBe(true);
    }
  });

  it('rejects a bad ZIP, phone, email, license state or license number', () => {
    for (const bad of [
      { postalCode: '7870' },
      { phone: 'call me' },
      { email: 'nope' },
      { licenseState: 'Texas' },
      { licenseState: 'ZZ' },
      { licenseNumber: '12' },
      { licenseNumber: '<script>' },
    ])
      expect(fails(bad), JSON.stringify(bad)).toBe(true);
  });

  it('falls back to a default time zone when the device sends something odd', () => {
    expect(dealerApplicationSchema.parse({ ...base, timezone: '<script>' }).timezone).toBe(
      'America/Chicago',
    );
  });
});

describe('dealerWebsiteSchema', () => {
  it('is optional: blank is valid', () => {
    for (const blank of ['', '   ', undefined])
      expect(dealerWebsiteSchema.parse(blank)).toBeUndefined();
  });

  it('accepts full http and https addresses', () => {
    for (const url of ['https://lakeside.example', 'http://lakeside.example/inventory?x=1'])
      expect(dealerWebsiteSchema.parse(url)).toBe(url);
  });

  it('rejects malformed addresses and anything that is not http(s)', () => {
    for (const bad of [
      'lakeside.example',
      'www.lakeside.example',
      'javascript:alert(1)',
      'ftp://lakeside.example',
      'data:text/html,hi',
      'https://',
      'https://not a host',
      'https://localhost',
      `https://${'a'.repeat(200)}.example`,
    ])
      expect(dealerWebsiteSchema.safeParse(bad).success, bad).toBe(false);
  });

  it('rejects an address that only looks like the business’s own site', () => {
    // A user name or a port before the host: the address goes somewhere other than it reads.
    for (const bad of [
      'https://lakeside.example@elsewhere.example',
      'https://lakeside.example:pw@elsewhere.example/inventory',
      'https://lakeside.example:8443',
      'https://203.0.113.7',
      'https://lakeside.example./inventory',
    ])
      expect(dealerWebsiteSchema.safeParse(bad).success, bad).toBe(false);
  });
});

describe('dealerAccountSchema', () => {
  const account = { ...base, password: 'correct horse 42', confirmPassword: 'correct horse 42' };

  it('needs a strong password, typed the same twice', () => {
    expect(dealerAccountSchema.safeParse(account).success).toBe(true);
    expect(
      dealerAccountSchema.safeParse({ ...account, confirmPassword: 'different 42x' }).success,
    ).toBe(false);
    expect(
      dealerAccountSchema.safeParse({ ...account, password: 'short1', confirmPassword: 'short1' })
        .success,
    ).toBe(false);
  });

  it('reports a mismatch together with the other problems, not after them', () => {
    const result = dealerAccountSchema.safeParse({
      ...account,
      lotSize: '',
      confirmPassword: 'something else 42',
    });
    const paths = result.success ? [] : result.error.issues.map((i) => i.path[0]);
    expect(paths).toContain('lotSize');
    expect(paths).toContain('confirmPassword');
  });
});

describe('dealerApplicationDraft', () => {
  it('keeps the application fields and never the passwords', () => {
    const draft = dealerApplicationDraft({
      ...base,
      password: 'correct horse 42',
      confirmPassword: 'correct horse 42',
      role: 'owner',
    });
    expect(draft.legalName).toBe('Lakeside Motors LLC');
    expect(draft.lotSize).toBe('26-50');
    expect(draft).not.toHaveProperty('password');
    expect(draft).not.toHaveProperty('confirmPassword');
    expect(draft).not.toHaveProperty('role');
    // Still has to pass the full check before it is submitted.
    expect(dealerApplicationSchema.safeParse(draft).success).toBe(true);
  });
});

describe('dealerDocumentSchema', () => {
  const doc = {
    dealershipId: '2780d0b0-30e1-3aba-be62-46a741903580',
    kind: 'license',
    path: '2780d0b0-30e1-3aba-be62-46a741903580/0b5c9a1e-1f2d-4c3b-9a8e-7d6c5b4a3f21.pdf',
    fileName: 'TX dealer license.pdf',
    contentType: 'application/pdf',
  };

  it('accepts a reserved path and a plain file name', () => {
    expect(dealerDocumentSchema.parse(doc).fileName).toBe('TX dealer license.pdf');
  });

  it('refuses paths that are not the shape the server hands out', () => {
    for (const path of [
      '../secrets.pdf',
      'x/y.pdf',
      `${doc.path}/../x`,
      doc.path.replace('.pdf', '.exe'),
    ])
      expect(dealerDocumentSchema.safeParse({ ...doc, path }).success, path).toBe(false);
  });

  it('strips path separators and control characters from the file name', () => {
    expect(dealerDocumentSchema.parse({ ...doc, fileName: '../../etc/passwd\n' }).fileName).toBe(
      '.. .. etc passwd',
    );
    expect(dealerDocumentSchema.parse({ ...doc, fileName: '   ' }).fileName).toBe('document');
  });

  it('only takes PDFs and images', () => {
    expect(dealerDocumentSchema.safeParse({ ...doc, contentType: 'text/html' }).success).toBe(
      false,
    );
  });
});

describe('reviewDealerApplicationSchema', () => {
  // Which dealership, and the fingerprint of what the reviewer's screen showed.
  const seen = {
    dealershipId: '2780d0b0-30e1-3aba-be62-46a741903580',
    seenVersion: 'a'.repeat(32),
  };

  it('needs a reason when asking for more, declining or suspending', () => {
    for (const action of ['request_info', 'decline', 'suspend']) {
      expect(reviewDealerApplicationSchema.safeParse({ ...seen, action }).success).toBe(false);
      expect(
        reviewDealerApplicationSchema.safeParse({ ...seen, action, message: '  ' }).success,
      ).toBe(false);
      expect(
        reviewDealerApplicationSchema.safeParse({ ...seen, action, message: 'Because.' }).success,
      ).toBe(true);
    }
  });

  it('needs none to approve, reinstate or reopen', () => {
    for (const action of ['approve', 'reinstate', 'reopen', 'review_website'])
      expect(reviewDealerApplicationSchema.safeParse({ ...seen, action }).success).toBe(true);
  });

  it('needs to know which version of the application was reviewed', () => {
    for (const seenVersion of [undefined, '', 'latest', 'A'.repeat(32), 'a'.repeat(31)])
      expect(
        reviewDealerApplicationSchema.safeParse({ ...seen, seenVersion, action: 'approve' })
          .success,
      ).toBe(false);
  });

  it('refuses a decision that does not exist', () => {
    expect(reviewDealerApplicationSchema.safeParse({ ...seen, action: 'verify' }).success).toBe(
      false,
    );
  });
});
