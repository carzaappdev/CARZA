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
// Carza's admins, read through dealership_email(): nobody else is handed it.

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
