import { describe, expect, it } from 'vitest';
import {
  addPartPhotosSchema,
  addPortfolioPhotosSchema,
  addPortfolioVideoSchema,
  applicationFromDraft,
  messageServiceShopSchema,
  partOfferSchema,
  partPhotoSchema,
  partsAccountSchema,
  partsAdditionSchema,
  partsApplicationDraft,
  partsApplicationSchema,
  partsShopSchema,
  portfolioVideoProblem,
  removePartOfferSchema,
  reorderPartPhotosSchema,
  reorderPortfolioSchema,
  reviewShopApplicationSchema,
  serviceAccountSchema,
  serviceAdditionSchema,
  serviceApplicationDraft,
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
    const parsed = serviceApplicationSchema.parse(applicationFromDraft(draft));
    expect(parsed.categories).toEqual(['detailing', 'tint-wraps']);
    expect(parsed.showAddress).toBe(true);
  });

  it('drops anything that is not one of the application’s own answers', () => {
    const draft = serviceApplicationDraft({ ...application, role: 'admin', categories: [1, 'x'] });
    expect(draft).not.toHaveProperty('role');
    expect(serviceApplicationSchema.safeParse(applicationFromDraft(draft)).success).toBe(false);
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

const partsApplication = {
  legalName: 'Torque House Performance LLC',
  publicName: 'Torque House Performance',
  registrationState: 'TX',
  registrationNumber: '',
  addressLine1: '2400 S Lamar Blvd',
  addressLine2: '',
  postalCode: '78704',
  representativeName: 'Morgan Diaz',
  representativeTitle: 'Owner',
  email: 'morgan@torquehouse.example',
  timezone: 'America/Chicago',
  authorized: 'on',
  agreeReview: 'on',
  categories: ['brakes', 'tuning'],
  description: '',
  phone: '(512) 555-0120',
  website: 'https://torquehouse.example',
};

describe('partsApplicationSchema', () => {
  it('takes an online store: what it sells in the catalog’s order, and no phone on its page', () => {
    const parsed = partsApplicationSchema.parse(partsApplication);
    expect(parsed.categories).toEqual(['tuning', 'brakes']);
    expect(parsed.showPhone).toBe(false);
    expect(parsed.website).toBe('https://torquehouse.example');
    expect(partsApplicationSchema.parse({ ...partsApplication, showPhone: 'on' }).showPhone).toBe(
      true,
    );
  });

  it('needs a website: it is where members buy', () => {
    for (const website of [
      '',
      'torquehouse.example',
      'ftp://torquehouse.example',
      'https://torquehouse.example:8443',
      'https://user@torquehouse.example',
      'https://203.0.113.7',
    ]) {
      expect(
        partsApplicationSchema.safeParse({ ...partsApplication, website }).success,
        website,
      ).toBe(false);
    }
  });

  it('needs at least one kind of part, and only kinds the catalog has', () => {
    expect(partsApplicationSchema.safeParse({ ...partsApplication, categories: [] }).success).toBe(
      false,
    );
    expect(
      partsApplicationSchema.safeParse({ ...partsApplication, categories: ['detailing'] }).success,
    ).toBe(false);
  });

  it('creates the login with the application: the two passwords must match', () => {
    const account = { ...partsApplication, password: 'correct-horse-9', confirmPassword: 'nope' };
    expect(partsAccountSchema.safeParse(account).success).toBe(false);
    expect(
      partsAccountSchema.safeParse({ ...account, confirmPassword: 'correct-horse-9' }).success,
    ).toBe(true);
  });

  it('is kept as a draft without the passwords, and read back in full', () => {
    const draft = partsApplicationDraft({ ...partsApplication, password: 'x', role: 'admin' });
    expect(draft).not.toHaveProperty('password');
    expect(draft).not.toHaveProperty('role');
    expect(draft.categories).toBe('brakes,tuning');
    expect(partsApplicationSchema.parse(applicationFromDraft(draft)).categories).toEqual([
      'tuning',
      'brakes',
    ]);
  });
});

describe('partsShopSchema', () => {
  const page = {
    dealershipId: id,
    categories: ['suspension'],
    description: 'Coilovers and sway bars.',
    postalCode: '78704',
    phone: '',
  };

  it('lets an approved parts business change its page, not its name or website', () => {
    const parsed = partsShopSchema.parse({
      ...page,
      name: 'Other',
      website: 'https://evil.example',
    });
    expect(parsed).not.toHaveProperty('name');
    expect(parsed).not.toHaveProperty('website');
    // No phone given: the page shows none.
    expect(parsed.phone).toBeUndefined();
    expect(partsShopSchema.parse({ ...page, phone: '512-555-0120' }).phone).toBe('512-555-0120');
    expect(partsShopSchema.safeParse({ ...page, phone: 'call me' }).success).toBe(false);
  });
});

describe('partOfferSchema', () => {
  const offer = {
    dealershipId: id,
    partId: '12',
    price: '$1,299.99',
    url: ' https://torquehouse.example/products/cobb-accessport ',
  };

  it('keeps the price in cents and the link as typed, trimmed', () => {
    expect(partOfferSchema.parse(offer)).toEqual({
      dealershipId: id,
      partId: 12,
      price: 129_999,
      url: 'https://torquehouse.example/products/cobb-accessport',
    });
  });

  it('refuses a price that is not one, is free, or is over $100,000', () => {
    for (const price of ['', 'free', '0', '0.00', '-5', '12.345', '100000.01', '1e3']) {
      expect(partOfferSchema.safeParse({ ...offer, price }).success, price).toBe(false);
    }
    expect(partOfferSchema.parse({ ...offer, price: '0.01' }).price).toBe(1);
    expect(partOfferSchema.parse({ ...offer, price: '100,000' }).price).toBe(10_000_000);
  });

  it('refuses a link that is not a full https address', () => {
    for (const url of [
      '',
      'torquehouse.example/products/1',
      'http://torquehouse.example/products/1',
      'javascript:alert(1)',
      'https://torquehouse.example/a b',
      'https://user@torquehouse.example/x',
    ]) {
      expect(partOfferSchema.safeParse({ ...offer, url }).success, url).toBe(false);
    }
  });

  it('names a part of the catalog by its number', () => {
    for (const partId of ['0', '-1', '1.5', 'cobb', '40000']) {
      expect(partOfferSchema.safeParse({ ...offer, partId }).success, partId).toBe(false);
      expect(removePartOfferSchema.safeParse({ dealershipId: id, partId }).success, partId).toBe(
        false,
      );
    }
    expect(removePartOfferSchema.parse({ dealershipId: id, partId: 7 }).partId).toBe(7);
  });
});

describe('adding a shop to a business Carza already knows', () => {
  const who = {
    dealershipId: id,
    publicName: '',
    registrationNumber: '',
    representativeName: 'Dana Whitfield',
    representativeTitle: 'Service Manager',
    authorized: 'on',
    agreeReview: 'on',
    description: '',
  };
  const service = {
    ...who,
    categories: ['mechanics', 'towing'],
    addressLine1: '',
    addressLine2: '',
    postalCode: '78731',
    phone: '512-555-0141',
  };
  const parts = { ...who, categories: ['brakes'], postalCode: '78731', phone: '' };

  it('asks about the shop and who is applying, and nothing about the business itself', () => {
    const parsed = serviceAdditionSchema.parse({
      ...service,
      // The business is Carza's to know already: whatever is sent about it is not taken.
      legalName: 'Somebody Else LLC',
      email: 'elsewhere@example.com',
      website: 'https://elsewhere.example',
      hours: { mon: { open: '09:00', close: '17:00' } },
    });
    for (const key of ['legalName', 'email', 'website', 'hours', 'registrationState'])
      expect(parsed, key).not.toHaveProperty(key);
    // Left blank, the business's own name is used; no street address shows only the city and state.
    expect(parsed.publicName).toBeUndefined();
    expect(parsed.addressLine1).toBeUndefined();
    expect(parsed.note).toBeUndefined();
    expect(parsed.representativeTitle).toBe('Service Manager');
  });

  it('checks the listing as an approved shop’s is checked', () => {
    expect(serviceAdditionSchema.safeParse({ ...service, categories: [] }).success).toBe(false);
    expect(serviceAdditionSchema.safeParse({ ...service, phone: '' }).success).toBe(false);
    expect(serviceAdditionSchema.safeParse({ ...service, postalCode: '7873' }).success).toBe(false);
    expect(serviceAdditionSchema.safeParse({ ...service, publicName: 'L' }).success).toBe(false);
    // A parts shop shows a phone number only if it gives one.
    expect(partsAdditionSchema.parse(parts).phone).toBeUndefined();
    expect(partsAdditionSchema.safeParse({ ...parts, phone: 'call me' }).success).toBe(false);
    expect(partsAdditionSchema.safeParse({ ...parts, categories: ['mechanics'] }).success).toBe(
      false,
    );
  });

  it('needs the business named, a person to vouch for it, and both boxes ticked', () => {
    expect(serviceAdditionSchema.safeParse({ ...service, dealershipId: 'mine' }).success).toBe(
      false,
    );
    expect(partsAdditionSchema.safeParse({ ...parts, representativeName: '' }).success).toBe(false);
    expect(partsAdditionSchema.safeParse({ ...parts, authorized: '' }).success).toBe(false);
    expect(serviceAdditionSchema.safeParse({ ...service, agreeReview: undefined }).success).toBe(
      false,
    );
  });

  it('carries a note for Carza with a correction', () => {
    expect(partsAdditionSchema.parse({ ...parts, note: ' Fixed the name. ' }).note).toBe(
      'Fixed the name.',
    );
    expect(partsAdditionSchema.safeParse({ ...parts, note: 'x'.repeat(1001) }).success).toBe(false);
  });
});

describe('a shop’s portfolio', () => {
  const other = '0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d';
  const file = (folder: string, ext: string) =>
    `${folder}/11111111-2222-4333-8444-555555555555.${ext}`;
  const photo = { path: file(id, 'jpg'), width: 2560, height: 1707 };
  const video = {
    dealershipId: id,
    videoPath: file(id, 'mp4'),
    posterPath: file(id, 'webp'),
    width: 1080,
    height: 1920,
    durationSeconds: 42.5,
  };

  it('takes photos uploaded to the shop’s own folder, 24 at most', () => {
    expect(addPortfolioPhotosSchema.safeParse({ dealershipId: id, photos: [photo] }).success).toBe(
      true,
    );
    const full = { dealershipId: id, photos: Array.from({ length: 24 }, () => photo) };
    expect(addPortfolioPhotosSchema.safeParse(full).success).toBe(true);
    expect(
      addPortfolioPhotosSchema.safeParse({ ...full, photos: [...full.photos, photo] }).success,
    ).toBe(false);
    expect(addPortfolioPhotosSchema.safeParse({ dealershipId: id, photos: [] }).success).toBe(
      false,
    );
  });

  it('refuses a photo from another folder, a path that climbs out, and a file that is not a photo', () => {
    for (const path of [
      file(other, 'jpg'),
      `${id}/../${other}/11111111-2222-4333-8444-555555555555.jpg`,
      `${id}/%2e%2e/11111111-2222-4333-8444-555555555555.jpg`,
      file(id, 'mp4'),
      file(id, 'svg'),
      `${id}/photo.jpg`,
    ]) {
      const result = addPortfolioPhotosSchema.safeParse({
        dealershipId: id,
        photos: [{ ...photo, path }],
      });
      expect(result.success, path).toBe(false);
    }
  });

  it('takes a video with its still picture, both in the shop’s own folder', () => {
    expect(addPortfolioVideoSchema.safeParse(video).success).toBe(true);
    expect(
      addPortfolioVideoSchema.safeParse({ ...video, videoPath: file(id, 'mov') }).success,
    ).toBe(true);
    for (const wrong of [
      { videoPath: file(other, 'mp4') },
      { posterPath: file(other, 'jpg') },
      // A video is not a still picture, and a picture is not a video.
      { posterPath: file(id, 'mp4') },
      { videoPath: file(id, 'jpg') },
      { width: 0 },
      { durationSeconds: 0 },
    ]) {
      expect(
        addPortfolioVideoSchema.safeParse({ ...video, ...wrong }).success,
        JSON.stringify(wrong),
      ).toBe(false);
    }
  });

  it('holds a video to a reel’s three minutes, and says so in its own words', () => {
    expect(addPortfolioVideoSchema.safeParse({ ...video, durationSeconds: 180.4 }).success).toBe(
      true,
    );
    const long = addPortfolioVideoSchema.safeParse({ ...video, durationSeconds: 181.5 });
    expect(long.success ? '' : long.error.issues[0]?.message).toBe(
      'Videos can be up to 3 minutes.',
    );

    const mb = 1024 * 1024;
    expect(portfolioVideoProblem({ type: 'video/mp4', size: 40 * mb }, 60)).toBeNull();
    expect(portfolioVideoProblem({ type: 'video/mp4', size: mb }, 200)).toBe(
      'Videos can be up to 3 minutes. Trim it and try again.',
    );
    expect(portfolioVideoProblem({ type: 'video/x-msvideo', size: mb }, 10)).toMatch(/MP4/);
    expect(portfolioVideoProblem({ type: 'video/mp4', size: 1024 * mb + 1 }, 10)).toMatch(/1 GB/);
  });

  it('takes a new order of up to 24 items', () => {
    expect(
      reorderPortfolioSchema.safeParse({ dealershipId: id, itemIds: [id, other] }).success,
    ).toBe(true);
    expect(reorderPortfolioSchema.safeParse({ dealershipId: id, itemIds: [] }).success).toBe(false);
    expect(
      reorderPortfolioSchema.safeParse({ dealershipId: id, itemIds: ['not-an-id'] }).success,
    ).toBe(false);
  });
});

describe('photos on a priced part', () => {
  const path = (n: number) => `${id}/0000000${n}-aaaa-4bbb-8ccc-dddddddddddd.jpg`;
  const photos = (count: number) => Array.from({ length: count }, (_, i) => ({ path: path(i) }));

  it('takes 1 to 4 uploads from the business’s own folder', () => {
    const ok = addPartPhotosSchema.safeParse({ dealershipId: id, partId: '3', photos: photos(4) });
    expect(ok.success).toBe(true);
    // The part's id arrives as text from a form, and a photo's size is not kept.
    expect(ok.data).toEqual({ dealershipId: id, partId: 3, photos: photos(4) });
    expect(
      addPartPhotosSchema.safeParse({
        dealershipId: id,
        partId: 3,
        photos: [{ path: path(1), width: 800, height: 600 }],
      }).data?.photos,
    ).toEqual([{ path: path(1) }]);
    expect(addPartPhotosSchema.safeParse({ dealershipId: id, partId: 3, photos: [] }).success).toBe(
      false,
    );
    expect(
      addPartPhotosSchema.safeParse({ dealershipId: id, partId: 3, photos: photos(5) }).success,
    ).toBe(false);
  });

  it('refuses a file from somewhere else, or one that is not a picture', () => {
    const other = '11111111-2222-4333-8444-555555555555';
    for (const bad of [
      `${other}/00000001-aaaa-4bbb-8ccc-dddddddddddd.jpg`,
      `${id}/00000001-aaaa-4bbb-8ccc-dddddddddddd.mp4`,
      `${id}/../${other}/00000001-aaaa-4bbb-8ccc-dddddddddddd.jpg`,
      `https://example.com/${id}/00000001-aaaa-4bbb-8ccc-dddddddddddd.jpg`,
    ])
      expect(
        addPartPhotosSchema.safeParse({ dealershipId: id, partId: 3, photos: [{ path: bad }] })
          .success,
        bad,
      ).toBe(false);
  });

  it('names photos by their number, as text or not, and an order by all of them', () => {
    expect(partPhotoSchema.safeParse({ photoId: '12' }).data).toEqual({ photoId: 12 });
    for (const bad of ['', '0', '-1', '1.5', 'abc', `${id}`])
      expect(partPhotoSchema.safeParse({ photoId: bad }).success, bad).toBe(false);
    expect(
      reorderPartPhotosSchema.safeParse({ dealershipId: id, partId: 3, photoIds: ['3', '1', '2'] })
        .data?.photoIds,
    ).toEqual([3, 1, 2]);
    expect(
      reorderPartPhotosSchema.safeParse({ dealershipId: id, partId: 3, photoIds: [] }).success,
    ).toBe(false);
    expect(
      reorderPartPhotosSchema.safeParse({ dealershipId: id, partId: 3, photoIds: [1, 2, 3, 4, 5] })
        .success,
    ).toBe(false);
  });
});
