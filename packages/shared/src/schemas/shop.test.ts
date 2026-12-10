import { describe, expect, it } from 'vitest';
import {
  serviceAccountSchema,
  serviceApplicationDraft,
  serviceApplicationSchema,
  serviceCategoriesFromField,
  serviceListingSchema,
} from './shop';

const application = {
  legalName: 'Apex Detailing LLC',
  publicName: 'Apex Detailing',
  registrationState: 'TX',
  registrationNumber: '',
  representativeName: 'Riley Chen',
  representativeTitle: 'Owner',
  email: 'riley@apexdetailing.example',
  timezone: 'America/Chicago',
  authorized: 'on',
  agreeReview: 'on',
  categories: ['tint-wraps', 'detailing'],
  description: '',
  addressLine1: '',
  addressLine2: '',
  postalCode: '78701',
  phone: '(512) 555-0188',
  website: '',
};

describe('serviceApplicationSchema', () => {
  it('takes a mobile shop: no street address, no website, no registration number', () => {
    const parsed = serviceApplicationSchema.parse(application);
    expect(parsed.addressLine1).toBeUndefined();
    expect(parsed.website).toBeUndefined();
    expect(parsed.registrationNumber).toBeUndefined();
    // The services come back each once, in the order the directory lists them.
    expect(parsed.categories).toEqual(['detailing', 'tint-wraps']);
  });

  it('needs at least one service, and only ones the directory has', () => {
    expect(serviceApplicationSchema.safeParse({ ...application, categories: [] }).success).toBe(
      false,
    );
    expect(
      serviceApplicationSchema.safeParse({ ...application, categories: ['car-wash'] }).success,
    ).toBe(false);
    const twice = serviceApplicationSchema.parse({
      ...application,
      categories: ['towing', 'towing', 'mechanics'],
    });
    expect(twice.categories).toEqual(['mechanics', 'towing']);
  });

  it('refuses an application nobody vouched for', () => {
    for (const box of ['authorized', 'agreeReview'])
      expect(
        serviceApplicationSchema.safeParse({ ...application, [box]: undefined }).success,
        box,
      ).toBe(false);
  });

  it('checks the ZIP code, the phone number and the website', () => {
    expect(serviceApplicationSchema.safeParse({ ...application, postalCode: '7870' }).success).toBe(
      false,
    );
    expect(serviceApplicationSchema.safeParse({ ...application, phone: 'call me' }).success).toBe(
      false,
    );
    expect(
      serviceApplicationSchema.safeParse({ ...application, website: 'javascript:alert(1)' })
        .success,
    ).toBe(false);
    expect(
      serviceApplicationSchema.parse({ ...application, website: 'https://apexdetailing.example' })
        .website,
    ).toBe('https://apexdetailing.example');
  });
});

describe('serviceAccountSchema', () => {
  it('needs the two passwords to match', () => {
    const account = { ...application, password: 'correct-horse-9', confirmPassword: 'other' };
    expect(serviceAccountSchema.safeParse(account).success).toBe(false);
    expect(
      serviceAccountSchema.safeParse({ ...account, confirmPassword: 'correct-horse-9' }).success,
    ).toBe(true);
  });
});

describe('serviceApplicationDraft', () => {
  it('keeps the form as text, without the passwords, and gives the services back', () => {
    const draft = serviceApplicationDraft({ ...application, password: 'x', confirmPassword: 'x' });
    expect(draft.password).toBeUndefined();
    expect(draft.categories).toBe('tint-wraps,detailing');
    expect(serviceCategoriesFromField(draft.categories)).toEqual(['tint-wraps', 'detailing']);
    // Whatever was saved is checked again in full before anything is sent.
    expect(
      serviceApplicationSchema.safeParse({
        ...draft,
        categories: serviceCategoriesFromField(draft.categories),
      }).success,
    ).toBe(true);
  });
});

describe('serviceListingSchema', () => {
  it('lets an approved shop change its listing, not its name', () => {
    const parsed = serviceListingSchema.parse({
      dealershipId: '6f1c2d3e-4a5b-4c6d-8e7f-9a0b1c2d3e4f',
      categories: ['mechanics'],
      description: 'Brakes, suspension and alignments.',
      addressLine1: '4100 Lakeside Blvd',
      addressLine2: '',
      postalCode: '78731',
      phone: '512-555-0141',
      name: 'Someone Else’s Shop',
    });
    expect(parsed).not.toHaveProperty('name');
    expect(parsed.addressLine1).toBe('4100 Lakeside Blvd');
  });
});
