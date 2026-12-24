import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  addDocument,
  admin,
  application,
  cleanup,
  createCarzaAdmin,
  createDealership,
  createPartsShop,
  createServiceShop,
  createUser,
  deleteAfterwards,
  review,
  type TestUser,
} from './helpers';

// Carza's admins are told when a business applies, adds its documents or answers what Carza asked
// (Mahdy, 2026-12-23). Before that an application waited until somebody looked.

let boss: TestUser;
let colleague: TestUser;
let applicant: TestUser;

beforeAll(async () => {
  [boss, colleague, applicant] = await Promise.all([
    createCarzaAdmin('aaboss'),
    createCarzaAdmin('aacolleague'),
    createUser('aaapplicant'),
  ]);
});
afterAll(cleanup);

/** What `who` was told about one business, oldest first. (Other tests apply for others meanwhile.) */
const alerts = async (who: TestUser, dealershipId: string) =>
  (
    await who.client
      .from('notifications')
      .select('data')
      .eq('type', 'application_received')
      .eq('data->>dealership_id', dealershipId)
      .order('created_at')
  ).data?.map((n) => n.data);

const steps = async (who: TestUser, dealershipId: string) =>
  (await alerts(who, dealershipId))?.map((a) => (a as { step: string }).step);

const read = (who: TestUser) =>
  who.client
    .from('notifications')
    .update({ read_at: new Date().toISOString() })
    .is('read_at', null);

const apply = async (as: TestUser) => {
  const details = application();
  const { data: id, error } = await as.client.rpc('submit_dealer_application', details);
  if (error || !id) throw error ?? new Error('submit_dealer_application failed');
  return { id: deleteAfterwards(id), name: details.p_name };
};

describe('an application', () => {
  it('is news for every Carza admin except one who sent it, and for nobody else', async () => {
    const { id, name } = await apply(applicant);
    const news = [{ dealership_id: id, dealership_name: name, step: 'applied' }];
    expect(await alerts(boss, id)).toEqual(news);
    expect(await alerts(colleague, id)).toEqual(news);
    expect(await alerts(applicant, id)).toEqual([]);

    const own = await apply(boss);
    expect(await steps(boss, own.id)).toEqual([]);
    expect(await steps(colleague, own.id)).toEqual(['applied']);
  });

  it('is news again with its first document, for an admin who has already looked', async () => {
    const owner = await createUser('aadocuments');
    const { id } = await apply(owner);
    await read(boss);
    await addDocument(owner, id);
    await addDocument(owner, id, 'authority');
    expect(await steps(boss, id)).toEqual(['applied', 'documents']);
    // Still unread, so one alert says enough.
    expect(await steps(colleague, id)).toEqual(['applied']);
  });

  it('is news again when it answers what Carza asked, and not for a change of its own', async () => {
    const owner = await createUser('aaanswer');
    const { id } = await apply(owner);
    const change = () =>
      owner.client.rpc('update_dealer_application', { p_dealership_id: id, ...application() });
    expect((await change()).error).toBeNull();
    expect(await steps(boss, id)).toEqual(['applied']);

    await review(boss, id, 'request_info', { p_message: 'Please add your license.' });
    await read(boss);
    // Waiting for the applicant now: the document is theirs to finish with.
    await addDocument(owner, id);
    expect(await steps(boss, id)).toEqual(['applied']);
    expect((await change()).error).toBeNull();
    expect(await steps(boss, id)).toEqual(['applied', 'answered']);
  });

  it('of a shop says which kind, by the shop’s own name', async () => {
    const id = await createServiceShop(await createUser('aaservice'), { status: 'pending' });
    const { data: shop } = await admin
      .from('service_shops')
      .select('name')
      .eq('dealership_id', id)
      .single();
    expect(await alerts(boss, id)).toEqual([
      { dealership_id: id, dealership_name: shop?.name, kind: 'service', step: 'applied' },
    ]);

    const { id: store } = await createPartsShop(await createUser('aaparts'));
    expect(await alerts(boss, store)).toMatchObject([{ kind: 'parts', step: 'applied' }]);

    // A shop added to a business that is already on Carza is an application like any other.
    const dealer = await createUser('aadealer');
    const dealership = await createDealership(dealer);
    const { error } = await dealer.client.rpc('add_service_shop', {
      p_dealership_id: dealership,
      p_representative_name: 'Test Owner',
      p_representative_title: 'Owner',
      p_categories: ['auto-body'],
      p_name: 'The Service Department',
    });
    expect(error).toBeNull();
    expect((await alerts(colleague, dealership))?.at(-1)).toEqual({
      dealership_id: dealership,
      dealership_name: 'The Service Department',
      kind: 'service',
      step: 'applied',
    });
  });
});
