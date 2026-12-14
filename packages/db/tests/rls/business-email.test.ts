import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  addMember,
  admin,
  anon,
  cleanup,
  createCarzaAdmin,
  createDealership,
  createUser,
  type TestUser,
} from './helpers';

// A business's email address is how Carza reaches it. It is for the business's own team and for
// Carza's admins, read through dealership_email(): nobody else is handed it. The row itself is
// public once Carza has approved the dealership, but not that column, nor who created the business
// or when Carza approved it: the API reads the columns it was granted and no others.

let owner: TestUser;
let staff: TestUser;
let outsider: TestUser;
let carza: TestUser;
let dealershipId: string;
let pendingId: string;
let email: string;

const emailFor = async (user: TestUser, id = dealershipId) => {
  const { data, error } = await user.client.rpc('dealership_email', { p_dealership_id: id });
  expect(error).toBeNull();
  // The generated types call a function's result non-null. This one is null for most people.
  return data as string | null;
};

beforeAll(async () => {
  [owner, staff, outsider, carza] = await Promise.all([
    createUser('emowner'),
    createUser('emstaff'),
    createUser('emoutsider'),
    createCarzaAdmin('emcarza'),
  ]);
  dealershipId = await createDealership(owner);
  // An application Carza hasn't decided on yet: its team and Carza still read its address.
  pendingId = await createDealership(outsider, { verified: false });
  await addMember(dealershipId, staff, 'staff');
  const { data } = await admin.from('dealerships').select('email').eq('id', dealershipId).single();
  email = data?.email ?? '';
});

afterAll(cleanup);

describe('a business’s email address', () => {
  it('is on file', () => {
    expect(email).toMatch(/@rls\.test$/);
  });

  it('is read by the business’s own team, whatever their role, and by Carza', async () => {
    expect(await emailFor(owner)).toBe(email);
    expect(await emailFor(staff)).toBe(email);
    expect(await emailFor(carza)).toBe(email);
  });

  it('is read by the team of a business Carza hasn’t approved yet, and by Carza', async () => {
    expect(await emailFor(outsider, pendingId)).toMatch(/@rls\.test$/);
    expect(await emailFor(carza, pendingId)).toMatch(/@rls\.test$/);
  });

  it('is nothing for a member who isn’t on the team, and for a business that isn’t there', async () => {
    expect(await emailFor(outsider)).toBeNull();
    expect(await emailFor(owner, pendingId)).toBeNull();
    expect(await emailFor(owner, '00000000-0000-4000-8000-000000000000')).toBeNull();
  });

  it('cannot be asked for without an account', async () => {
    const { data, error } = await anon().rpc('dealership_email', { p_dealership_id: dealershipId });
    expect(error?.code).toBe('42501');
    expect(data).toBeNull();
  });
});

describe('a business’s row through the API', () => {
  const PUBLIC = 'id, slug, name, phone, website, address_line1, city, region, opening_hours';

  it('shows an approved dealership’s public details to anyone', async () => {
    for (const client of [anon(), outsider.client, owner.client]) {
      const { data, error } = await client
        .from('dealerships')
        .select(PUBLIC)
        .eq('id', dealershipId)
        .single();
      expect(error).toBeNull();
      expect(data?.id).toBe(dealershipId);
    }
  });

  it('hands nobody the email, who created it or when it was approved: not a visitor, not a member, not its own team', async () => {
    for (const client of [anon(), outsider.client, owner.client, carza.client]) {
      for (const column of ['email', 'created_by', 'verified_at', '*', `${PUBLIC}, email`]) {
        const { data, error } = await client
          .from('dealerships')
          .select(column)
          .eq('id', dealershipId);
        expect(error?.code, column).toBe('42501');
        expect(data).toBeNull();
      }
    }
  });

  it('cannot be searched or sorted by them either', async () => {
    const rows = () => anon().from('dealerships').select('id');
    for (const { data, error } of [
      await rows().eq('email', email),
      await rows().eq('created_by', owner.id),
      await rows().order('verified_at'),
    ]) {
      expect(error?.code).toBe('42501');
      expect(data).toBeNull();
    }
  });

  it('hands them out through no side door: not as part of another row, and not when a change is read back', async () => {
    // A member's profile with the businesses they created: the join itself needs `created_by`.
    const viaProfile = await anon()
      .from('profiles')
      .select('id, dealerships!dealerships_created_by_fkey ( id )')
      .eq('id', owner.id);
    expect(viaProfile.error?.code).toBe('42501');
    expect(viaProfile.data).toBeNull();
    // A member's row on the team, with the business read alongside.
    const viaMembers = await owner.client
      .from('dealership_members')
      .select('user_id, business:dealerships ( email )')
      .eq('dealership_id', dealershipId);
    expect(viaMembers.error?.code).toBe('42501');
    expect(viaMembers.data).toBeNull();
    // The owner may change the description, but not ask for the email back with it.
    const readBack = await owner.client
      .from('dealerships')
      .update({ description: 'Open six days a week.' })
      .eq('id', dealershipId)
      .select('email');
    expect(readBack.error?.code).toBe('42501');
    expect(readBack.data).toBeNull();
  });

  it('lets the owner change the email and read back what the API may read', async () => {
    const changed = `team-${dealershipId.slice(0, 6)}@rls.test`;
    const { data, error } = await owner.client
      .from('dealerships')
      .update({ email: changed })
      .eq('id', dealershipId)
      .select('slug');
    expect(error).toBeNull();
    expect(data).toHaveLength(1);
    expect(await emailFor(owner)).toBe(changed);
    // Staff answer buyers; the business's details are the owner's and its admins' to change.
    const byStaff = await staff.client
      .from('dealerships')
      .update({ email: 'staff@rls.test' })
      .eq('id', dealershipId)
      .select('slug');
    expect(byStaff.data).toEqual([]);
    expect(await emailFor(owner)).toBe(changed);
  });
});
