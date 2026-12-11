import { describe, expect, it } from 'vitest';
import {
  dealershipDetailsSchema,
  dealershipImageSchema,
  invitationTokenSchema,
  inviteMemberSchema,
  openingHoursSchema,
} from '../schemas/dealer-team';
import {
  assignableRoles,
  canManageMember,
  CLOSED_ALL_WEEK,
  DEALER_ROLE_DESCRIPTIONS,
  formatClock,
  invitationState,
  openingHoursRows,
  openStatus,
  parseOpeningHours,
  roleDescriptions,
} from './dealer-team';

const ID = '3f2b6c1e-8a4d-4f7b-9c2e-1d5a7b9e0f31';
const week = {
  ...CLOSED_ALL_WEEK,
  mon: { open: '09:00', close: '18:00' },
  sat: { open: '10:00', close: '16:30' },
};

describe('team roles', () => {
  it('admins give staff and admin; only an owner makes an owner; staff give nothing', () => {
    expect(assignableRoles('owner')).toEqual(['staff', 'admin', 'owner']);
    expect(assignableRoles('admin')).toEqual(['staff', 'admin']);
    expect(assignableRoles('staff')).toEqual([]);
  });

  it('nobody manages the owner but an owner, and nobody manages themselves', () => {
    expect(canManageMember('admin', 'staff', false)).toBe(true);
    expect(canManageMember('admin', 'admin', false)).toBe(true);
    expect(canManageMember('admin', 'owner', false)).toBe(false);
    expect(canManageMember('owner', 'owner', false)).toBe(true);
    expect(canManageMember('owner', 'staff', true)).toBe(false);
    expect(canManageMember('staff', 'staff', false)).toBe(false);
  });
});

describe('invitations', () => {
  const now = new Date('2026-12-08T12:00:00Z');

  it('are pending until used or seven days have passed', () => {
    const expiresAt = '2026-12-15T12:00:00Z';
    expect(invitationState({ acceptedAt: null, expiresAt }, now)).toBe('pending');
    expect(invitationState({ acceptedAt: null, expiresAt }, new Date(expiresAt))).toBe('expired');
    expect(invitationState({ acceptedAt: '2026-12-09T08:00:00Z', expiresAt }, now)).toBe(
      'accepted',
    );
  });

  it('go to a real address, lower-cased, as staff or admin only', () => {
    expect(
      inviteMemberSchema.parse({
        dealershipId: ID,
        email: ' Dana@Lakeside.Example ',
        role: 'staff',
      }).email,
    ).toBe('dana@lakeside.example');
    expect(
      inviteMemberSchema.safeParse({ dealershipId: ID, email: 'dana', role: 'staff' }).success,
    ).toBe(false);
    expect(
      inviteMemberSchema.safeParse({ dealershipId: ID, email: 'a@b.co', role: 'owner' }).success,
    ).toBe(false);
  });

  it('links carry a 64-character token and nothing else passes for one', () => {
    expect(invitationTokenSchema.safeParse('a'.repeat(64)).success).toBe(true);
    for (const bad of ['', 'a'.repeat(63), 'g'.repeat(64), `${'a'.repeat(64)}/../x`])
      expect(invitationTokenSchema.safeParse(bad).success).toBe(false);
  });
});

describe('opening hours', () => {
  it('need a closing time after the opening time', () => {
    expect(openingHoursSchema.safeParse(week).success).toBe(true);
    const backwards = { ...week, tue: { open: '18:00', close: '09:00' } };
    expect(openingHoursSchema.safeParse(backwards).error?.issues[0]).toMatchObject({
      path: ['tue', 'close'],
      message: 'The closing time must be after the opening time.',
    });
    expect(
      openingHoursSchema.safeParse({ ...week, wed: { open: '9am', close: '5pm' } }).success,
    ).toBe(false);
    expect(openingHoursSchema.safeParse({ mon: week.mon }).success).toBe(false);
  });

  it('read as a week, with closed days saying so', () => {
    expect(formatClock('00:05')).toBe('12:05 AM');
    expect(formatClock('12:00')).toBe('12:00 PM');
    const rows = openingHoursRows(week);
    expect(rows).toHaveLength(7);
    expect(rows[0]).toEqual({ day: 'mon', label: 'Monday', text: '9:00 AM – 6:00 PM' });
    expect(rows[1]?.text).toBe('Closed');
    expect(rows[5]?.text).toBe('10:00 AM – 4:30 PM');
  });

  it('come back from storage with missing days closed, and as nothing when there are none', () => {
    expect(parseOpeningHours({ mon: week.mon })).toEqual({ ...CLOSED_ALL_WEEK, mon: week.mon });
    expect(parseOpeningHours(null)).toBeNull();
    expect(parseOpeningHours({})).toBeNull();
    expect(parseOpeningHours(CLOSED_ALL_WEEK)).toBeNull();
    expect(parseOpeningHours({ mon: 'always' })).toBeNull();
    expect(parseOpeningHours([week])).toBeNull();
  });

  it('say whether the dealership is open by its own clock, not the visitor’s', () => {
    // Monday 17:30 in Chicago is already Monday 23:30 UTC.
    const mondayEvening = new Date('2026-12-07T23:30:00Z');
    expect(openStatus(week, 'America/Chicago', mondayEvening)).toEqual({
      open: true,
      today: 'mon',
      text: 'Open now · closes 6:00 PM',
    });
    // The same moment is Tuesday morning in Tokyo, when this dealership is closed.
    expect(openStatus(week, 'Asia/Tokyo', mondayEvening)).toMatchObject({
      open: false,
      today: 'tue',
      text: 'Closed today',
    });
    expect(openStatus(week, 'America/Chicago', new Date('2026-12-07T13:00:00Z')).text).toBe(
      'Closed now · opens 9:00 AM',
    );
    expect(openStatus(week, 'America/Chicago', new Date('2026-12-08T00:00:00Z')).text).toBe(
      'Closed now',
    );
  });
});

describe('dealership details', () => {
  const details = {
    dealershipId: ID,
    phone: '(512) 555-0141',
    email: 'Sales@Lakeside.Example',
    website: '',
    addressLine1: '2100 Lakeshore Blvd',
    addressLine2: '',
    postalCode: '78701',
    description: '  ',
    hours: week,
  };

  it('take contact details, an address, a description and hours', () => {
    expect(dealershipDetailsSchema.parse(details)).toMatchObject({
      email: 'sales@lakeside.example',
      website: undefined,
      description: undefined,
      hours: week,
    });
    expect(dealershipDetailsSchema.parse({ ...details, hours: null }).hours).toBeNull();
  });

  it('refuse a website that is not a normal web address', () => {
    for (const website of ['javascript:alert(1)', 'lakeside.example', 'ftp://lakeside.example'])
      expect(dealershipDetailsSchema.safeParse({ ...details, website }).success).toBe(false);
    expect(
      dealershipDetailsSchema.parse({ ...details, website: 'https://lakeside.example' }).website,
    ).toBe('https://lakeside.example');
  });

  it('cannot carry a new name: that is what Carza approved', () => {
    expect(dealershipDetailsSchema.parse({ ...details, name: 'Other Motors' })).not.toHaveProperty(
      'name',
    );
  });

  it('images are named by the server’s own path, inside a dealership folder', () => {
    const path = `${ID}/${ID}.webp`;
    expect(dealershipImageSchema.parse({ dealershipId: ID, kind: 'cover', path }).path).toBe(path);
    expect(
      dealershipImageSchema.parse({ dealershipId: ID, kind: 'logo', path: null }).path,
    ).toBeNull();
    for (const bad of [`${ID}/../${ID}.webp`, 'cover.webp', `https://evil.example/${ID}.webp`])
      expect(
        dealershipImageSchema.safeParse({ dealershipId: ID, kind: 'cover', path: bad }).success,
      ).toBe(false);
  });
});

describe('roleDescriptions', () => {
  it('keeps the dealership’s own wording for a business that only sells cars', () => {
    expect(roleDescriptions(['dealer'])).toBe(DEALER_ROLE_DESCRIPTIONS);
  });

  it('says what a service shop’s staff and admins do, with and without a dealership', () => {
    expect(roleDescriptions(['service'])).toEqual({
      staff: 'Messages from members.',
      admin: 'Everything staff can do, plus the listing, the team and settings.',
      owner: 'Everything, including who owns the business.',
    });
    expect(roleDescriptions(['dealer', 'service'])).toEqual({
      staff: 'Inventory, leads, test drives, offers and sales, and messages to the service shop.',
      admin: 'Everything staff can do, plus the service listing, the team and dealership settings.',
      owner: DEALER_ROLE_DESCRIPTIONS.owner,
    });
  });

  it('says a parts shop’s staff set prices, and its page is for the owner and admins', () => {
    expect(roleDescriptions(['parts'])).toEqual({
      staff: 'Prices on parts.',
      admin: 'Everything staff can do, plus the shop page, the team and settings.',
      owner: 'Everything, including who owns the business.',
    });
    expect(roleDescriptions(['service', 'parts'])).toEqual({
      staff: 'Messages from members, and prices on parts.',
      admin: 'Everything staff can do, plus the listing, the shop page, the team and settings.',
      owner: 'Everything, including who owns the business.',
    });
    expect(roleDescriptions(['dealer', 'service', 'parts']).staff).toBe(
      'Inventory, leads, test drives, offers and sales, messages to the service shop, and prices on parts.',
    );
    expect(roleDescriptions(['dealer', 'parts']).admin).toBe(
      'Everything staff can do, plus the parts shop page, the team and dealership settings.',
    );
  });
});
