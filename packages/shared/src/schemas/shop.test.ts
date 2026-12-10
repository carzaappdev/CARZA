import { describe, expect, it } from 'vitest';
import {
  messageServiceShopSchema,
  reviewShopApplicationSchema,
  serviceAccountSchema,
  serviceApplicationDraft,
  serviceApplicationFromDraft,
  serviceApplicationSchema,
  serviceListingSchema,
} from './shop';

const id = '6f1c2d3e-4a5b-4c6d-8e7f-9a0b1c2d3e4f';

const application = {
  legalName: 'Apex Detailing LLC',
  publicName: 'Apex Detailing',
  registrationState: 'TX',
  registrationNumber: '',
  addressLine1: '1200 Congress Ave',
  addressLine2: '',
  postalCode: '78701',
  representativeName: 'Riley Chen',
  representativeTitle: 'Owner',
  email: 'riley@apexdetailing.example',
  timezone: 'America/Chicago',
  authorized: 'on',
  agreeReview: 'on',
  categories: ['tint-wraps', 'detailing'],
  description: '',
  phone: '(512) 555-0188',
  website: '',
};

describe('serviceApplicationSchema', () => {
  it('takes a mobile shop: its address stays off the listing, no website, no registration number', () => {
    const parsed = serviceApplicationSchema.parse(application);
    expect(parsed.showAddress).toBe(false);
    expect(parsed.website).toBeUndefined();
    expect(parsed.registrationNumber).toBeUndefined();
    // The services come back each once, in the order the directory lists them.
    expect(parsed.categories).toEqual(['detailing', 'tint-wraps']);
  });

  it('shows the street address only when the shop ticks the box', () => {
    expect(serviceApplicationSchema.parse({ ...application, showAddress: 'on' }).showAddress).toBe(
      true,
    );
    expect(serviceApplicationSchema.parse({ ...application, showAddress: '' }).showAddress).toBe(
      false,
    );
    expect(serviceApplicationSchema.safeParse({ ...application, showAddress: 'yes' }).success).toBe(
      false,
    );
  });

  it('needs to know where the business is, whatever the listing shows', () => {
    expect(serviceApplicationSchema.safeParse({ ...application, addressLine1: '' }).success).toBe(
      false,
    );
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

  it('checks the ZIP code, the phone number, the website and the registration number', () => {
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
    // The database keeps a number only from three characters up.
    expect(
      serviceApplicationSchema.safeParse({ ...application, registrationNumber: 'a1' }).success,
    ).toBe(false);
    expect(
      serviceApplicationSchema.parse({ ...application, registrationNumber: ' tx-0042 ' })
        .registrationNumber,
    ).toBe('TX-0042');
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
    const draft = serviceApplicationDraft({
      ...application,
      showAddress: 'on',
      password: 'x',
      confirmPassword: 'x',
    });
    expect(draft.password).toBeUndefined();
    expect(draft.categories).toBe('tint-wraps,detailing');
    expect(draft.showAddress).toBe('on');
    // Whatever was saved is checked again in full before anything is sent.
    const parsed = serviceApplicationSchema.parse(serviceApplicationFromDraft(draft));
    expect(parsed.categories).toEqual(['detailing', 'tint-wraps']);
    expect(parsed.showAddress).toBe(true);
  });

  it('drops anything that is not one of the application’s own answers', () => {
    const draft = serviceApplicationDraft({ ...application, role: 'admin', categories: [1, 'x'] });
    expect(draft).not.toHaveProperty('role');
    expect(serviceApplicationSchema.safeParse(serviceApplicationFromDraft(draft)).success).toBe(
      false,
    );
  });
});

describe('serviceListingSchema', () => {
  const listing = {
    dealershipId: id,
    categories: ['mechanics'],
    description: 'Brakes, suspension and alignments.',
    addressLine1: '4100 Lakeside Blvd',
    addressLine2: '',
    postalCode: '78731',
    phone: '512-555-0141',
    hours: null,
  };

  it('lets an approved shop change its listing, not its name', () => {
    const parsed = serviceListingSchema.parse({ ...listing, name: 'Someone Else’s Shop' });
    expect(parsed).not.toHaveProperty('name');
    expect(parsed.addressLine1).toBe('4100 Lakeside Blvd');
    expect(parsed.hours).toBeNull();
  });

  it('takes a listing with no street address, and opening hours for every day', () => {
    const day = { open: '09:00', close: '17:00' };
    const parsed = serviceListingSchema.parse({
      ...listing,
      addressLine1: '',
      hours: { mon: day, tue: day, wed: day, thu: day, fri: day, sat: null, sun: null },
    });
    expect(parsed.addressLine1).toBeUndefined();
    expect(parsed.hours?.sat).toBeNull();
    expect(
      serviceListingSchema.safeParse({
        ...listing,
        hours: { mon: { open: '17:00', close: '09:00' } },
      }).success,
    ).toBe(false);
  });
});

describe('reviewShopApplicationSchema', () => {
  const decision = {
    dealershipId: id,
    kind: 'service',
    action: 'approve',
    seenVersion: '0123456789abcdef0123456789abcdef',
    message: '',
    internalNote: '',
  };

  it('takes an approval without a message', () => {
    expect(reviewShopApplicationSchema.safeParse(decision).success).toBe(true);
  });

  it('needs a reason to send back, decline or suspend', () => {
    for (const action of ['request_info', 'decline', 'suspend']) {
      expect(reviewShopApplicationSchema.safeParse({ ...decision, action }).success, action).toBe(
        false,
      );
      expect(
        reviewShopApplicationSchema.safeParse({ ...decision, action, message: 'Missing hours.' })
          .success,
        action,
      ).toBe(true);
    }
  });

  it('refuses an unknown kind of shop, an unknown decision, and a stale-looking fingerprint', () => {
    expect(reviewShopApplicationSchema.safeParse({ ...decision, kind: 'dealer' }).success).toBe(
      false,
    );
    expect(reviewShopApplicationSchema.safeParse({ ...decision, action: 'delete' }).success).toBe(
      false,
    );
    expect(reviewShopApplicationSchema.safeParse({ ...decision, seenVersion: '' }).success).toBe(
      false,
    );
  });
});

describe('messageServiceShopSchema', () => {
  it('needs something to say, to a shop named by id', () => {
    expect(messageServiceShopSchema.safeParse({ dealershipId: id, body: '   ' }).success).toBe(
      false,
    );
    expect(messageServiceShopSchema.safeParse({ dealershipId: 'apex', body: 'Hi' }).success).toBe(
      false,
    );
    expect(messageServiceShopSchema.parse({ dealershipId: id, body: ' Hi ' }).body).toBe('Hi');
  });
});
