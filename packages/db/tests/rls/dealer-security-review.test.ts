import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  addDocument,
  addMember,
  admin,
  application,
  cleanup,
  createCarzaAdmin,
  createDealership,
  createListing,
  createUser,
  review,
  reviewVersion,
  type TestUser,
  uploadViaReservation,
} from './helpers';

// Regression tests for what the independent security review of Dealer Tools found (December 2026).
// Each one is the attack the review described, and now fails.

let carza: TestUser;
let owner: TestUser;
let staff: TestUser;
let buyer: TestUser;
let dealer: string;

beforeAll(async () => {
  [carza, owner, staff, buyer] = await Promise.all([
    createCarzaAdmin('secarza'),
    createUser('secowner'),
    createUser('secstaff'),
    createUser('secbuyer'),
  ]);
  dealer = await createDealership(owner);
  await addMember(dealer, staff, 'staff');
});
afterAll(cleanup);

const statusOf = async (id: string) =>
  (await admin.from('dealerships').select('verification_status').eq('id', id).single()).data
    ?.verification_status;

describe('Carza decides only on what it saw', () => {
  it('an application edited after the reviewer loaded it is not approved', async () => {
    const applicant = await createUser('secflip');
    const id = await createDealership(applicant, { verified: false });
    await addDocument(applicant, id);
    const seen = await reviewVersion(carza, id);

    // The applicant swaps in different details while the reviewer is reading the honest ones.
    const flip = await applicant.client.rpc('update_dealer_application', {
      p_dealership_id: id,
      ...application({ p_name: 'Totally Different Motors', p_phone: '(900) 555-0199' }),
    });
    expect(flip.error).toBeNull();

    const stale = await review(carza, id, 'approve', { seen });
    expect(stale.error?.message).toMatch(/changed while you were reviewing/);
    expect(await statusOf(id)).toBe('pending');

    // Having looked again, the reviewer can decide.
    expect((await review(carza, id, 'approve')).data).toBe('verified');
  });

  it('adding or removing a document also counts as a change', async () => {
    const applicant = await createUser('secdocs');
    const id = await createDealership(applicant, { verified: false });
    const first = await addDocument(applicant, id);

    let seen = await reviewVersion(carza, id);
    await addDocument(applicant, id, 'registration');
    expect((await review(carza, id, 'approve', { seen })).error?.message).toMatch(/changed while/);

    seen = await reviewVersion(carza, id);
    await applicant.client.from('dealer_documents').delete().eq('id', first.id);
    expect((await review(carza, id, 'approve', { seen })).error?.message).toMatch(/changed while/);
    expect(await statusOf(id)).toBe('pending');
  });

  it('a website Carza marks as checked is the one it looked at', async () => {
    const seen = await reviewVersion(carza, dealer);
    await owner.client
      .from('dealerships')
      .update({ website: 'https://swapped.example' })
      .eq('id', dealer);
    const stale = await review(carza, dealer, 'review_website', { seen });
    expect(stale.error?.message).toMatch(/changed while you were reviewing/);
    const { data } = await admin
      .from('dealerships')
      .select('website_reviewed_at')
      .eq('id', dealer)
      .single();
    expect(data?.website_reviewed_at).toBeNull();
  });

  it('Carza can always suspend: a dealership that keeps editing its details cannot keep itself approved', async () => {
    const busy = await createUser('secbusy');
    const id = await createDealership(busy);
    const seen = await reviewVersion(carza, id);
    // The dealership changes its details after the reviewer's screen was drawn (it may, at any moment).
    const edit = await busy.client
      .from('dealerships')
      .update({ description: 'Edited while Carza was looking.' })
      .eq('id', id)
      .select('id');
    expect(edit.data).toHaveLength(1);
    expect(await reviewVersion(carza, id)).not.toBe(seen);
    // Taking it down vouches for nothing it says, so it does not need the latest view.
    const suspended = await review(carza, id, 'suspend', {
      seen,
      p_message: 'Cars listed that were never for sale.',
    });
    expect(suspended.error).toBeNull();
    expect(await statusOf(id)).toBe('suspended');
    // Putting it back does.
    const back = await review(carza, id, 'reinstate', { seen });
    expect(back.error?.message).toMatch(/changed while you were reviewing/);
  });

  it('a decision with no version, or a made-up one, is refused; only Carza can ask for the version', async () => {
    const applicant = await createUser('secnover');
    const id = await createDealership(applicant, { verified: false });
    await addDocument(applicant, id);
    for (const seen of ['', '0'.repeat(32)])
      expect((await review(carza, id, 'approve', { seen })).error?.message).toMatch(
        /changed while/,
      );
    for (const user of [applicant, buyer]) {
      const { error } = await user.client.rpc('dealer_review_version', { p_dealership_id: id });
      expect(error?.code).toBe('42501');
    }
  });
});

describe('a sold car’s facts are final', () => {
  it('staff can correct a car that is for sale, and not one that has sold', async () => {
    const { listingId, vehicleId } = await createListing(owner, { dealershipId: dealer });
    const edit = (mileage: number) =>
      staff.client.from('vehicles').update({ mileage }).eq('id', vehicleId).select('mileage');
    expect((await edit(41_000)).data).toEqual([{ mileage: 41_000 }]);

    const sale = await staff.client.rpc('record_listing_sale', {
      p_listing_id: listingId,
      p_source: 'carza',
      p_amount_cents: 1_400_000,
    });
    expect(sale.error).toBeNull();

    // The API call the review described: rewrite the odometer (or the VIN) after the sale.
    expect((await edit(9_000)).data ?? []).toEqual([]);
    const vin = await owner.client
      .from('vehicles')
      .update({ vin: '1HGCM82633A004352' })
      .eq('id', vehicleId)
      .select('id');
    expect(vin.data ?? []).toEqual([]);
    const { data } = await admin
      .from('vehicles')
      .select('mileage, vin')
      .eq('id', vehicleId)
      .single();
    expect(data).toEqual({ mileage: 41_000, vin: null });
  });
});

describe('where a dealership is comes from its ZIP code', () => {
  const place = async (id: string) =>
    (await admin.from('dealerships').select('city, region, postal_code').eq('id', id).single())
      .data;

  it('nobody at the dealership can set the city, state or map position', async () => {
    for (const patch of [
      { city: 'Beverly Hills' },
      { region: 'CA' },
      { location: 'SRID=4326;POINT(-118.40 34.07)' },
    ]) {
      const { error } = await owner.client.from('dealerships').update(patch).eq('id', dealer);
      expect(error?.code).toBe('42501');
    }
    expect(await place(dealer)).toEqual({ city: 'Austin', region: 'TX', postal_code: '78701' });
  });

  it('an application that claims another city or position is placed by its ZIP code all the same', async () => {
    const applicant = await createUser('secgeo');
    const { data: id, error } = await applicant.client.rpc(
      'submit_dealer_application',
      application({ p_city: 'Beverly Hills', p_region: 'CA', p_lat: 34.07, p_lng: -118.4 }),
    );
    expect(error).toBeNull();
    expect(await place(id!)).toEqual({ city: 'Austin', region: 'TX', postal_code: '78701' });
    await admin.from('dealerships').delete().eq('id', id!);
  });

  it('moving to another ZIP code moves the dealership, and an unknown one is refused', async () => {
    const moved = await owner.client
      .from('dealerships')
      .update({ postal_code: '78731' })
      .eq('id', dealer)
      .select('city, region, postal_code');
    expect(moved.data).toEqual([{ city: 'Austin', region: 'TX', postal_code: '78731' }]);
    const far = await owner.client
      .from('dealerships')
      .update({ postal_code: '10001' })
      .eq('id', dealer)
      .select('city, region');
    expect(far.data).toEqual([{ city: 'New York', region: 'NY' }]);
    // The move is on the record for Carza to see.
    const { data: log } = await owner.client
      .from('dealership_audit_log')
      .select('detail')
      .eq('dealership_id', dealer)
      .eq('action', 'dealership.updated')
      .order('id', { ascending: false })
      .limit(1);
    expect(log?.[0]?.detail).toMatch(/city.*postal code.*region/);

    const nowhere = await owner.client
      .from('dealerships')
      .update({ postal_code: '00000' })
      .eq('id', dealer);
    expect(nowhere.error?.code).toBe('22023');
    await owner.client.from('dealerships').update({ postal_code: '78701' }).eq('id', dealer);
  });

  // Settings sends the ZIP code alone and the database fills in the place. The cars were left behind:
  // the trigger that moves them only fired when the place itself was in the update (found in the
  // code review of the full app, December 2026).
  it('a dealership that moves takes its cars with it, and the ones already sold stay put', async () => {
    const mover = await createUser('secmove');
    const lot = await createDealership(mover);
    const { listingId } = await createListing(mover, { dealershipId: lot });
    const { listingId: pausedId } = await createListing(mover, { dealershipId: lot });
    const paused = await mover.client
      .from('listings')
      .update({ status: 'paused' })
      .eq('id', pausedId)
      .select('status');
    expect(paused.data).toEqual([{ status: 'paused' }]);
    const { listingId: soldId } = await createListing(mover, { dealershipId: lot });
    const sold = await mover.client.rpc('record_listing_sale', {
      p_listing_id: soldId,
      p_source: 'elsewhere',
      p_amount_cents: 1_400_000,
      p_sold_at: new Date().toISOString(),
    });
    expect(sold.error).toBeNull();
    const placeOf = async (id: string) =>
      (await admin.from('listings').select('city, region, location').eq('id', id).single()).data;
    expect(await placeOf(listingId)).toMatchObject({ city: 'Austin', region: 'TX' });

    const moved = await mover.client
      .from('dealerships')
      .update({ postal_code: '10001' })
      .eq('id', lot)
      .select('location');
    expect(moved.error).toBeNull();
    const newPlace = { city: 'New York', region: 'NY', location: moved.data?.[0]?.location };
    expect(await placeOf(listingId)).toEqual(newPlace);
    // A paused car is off the Marketplace, not gone: it moves too.
    expect(await placeOf(pausedId)).toEqual(newPlace);
    expect(await placeOf(soldId)).toMatchObject({ city: 'Austin', region: 'TX' });
  });
});

describe('a dealership that has lost its approval', () => {
  it('takes no new messages, and its team hears nothing', async () => {
    const lostOwner = await createUser('seclost');
    const lost = await createDealership(lostOwner);
    const { listingId } = await createListing(lostOwner, { dealershipId: lost });
    const { data: thread } = await buyer.client.rpc('start_conversation', {
      p_listing_id: listingId,
      p_body: 'Is this still available?',
    });
    await admin.from('dealerships').update({ verification_status: 'suspended' }).eq('id', lost);
    const before = await admin
      .from('notifications')
      .select('id', { count: 'exact', head: true })
      .eq('user_id', lostOwner.id);

    const post = await buyer.client
      .from('messages')
      .insert({ conversation_id: thread!, body: 'Hello? Anyone there?' });
    expect(post.error?.message).toMatch(/isn’t taking messages|isn't taking messages/);
    const after = await admin
      .from('notifications')
      .select('id', { count: 'exact', head: true })
      .eq('user_id', lostOwner.id);
    expect(after.count).toBe(before.count);
  });

  it('no longer shows its admins who was invited', async () => {
    const lostOwner = await createUser('secinv');
    const lost = await createDealership(lostOwner);
    await lostOwner.client.rpc('create_dealership_invitation', {
      p_dealership_id: lost,
      p_email: 'someone@rls.test',
    });
    const seen = () =>
      lostOwner.client.from('dealership_invitations').select('email').eq('dealership_id', lost);
    expect((await seen()).data).toHaveLength(1);
    await admin.from('dealerships').update({ verification_status: 'suspended' }).eq('id', lost);
    expect((await seen()).data).toEqual([]);
  });

  it('is only suspended by its last owner leaving if it had been approved, and only then can be reinstated', async () => {
    // An applicant applies and deletes their account before anyone has reviewed it.
    const ghost = await createUser('secghost');
    const { data: id } = await ghost.client.rpc('submit_dealer_application', application());
    const { error } = await admin.auth.admin.deleteUser(ghost.id);
    expect(error).toBeNull();
    expect(await statusOf(id!)).toBe('pending');

    // Even if such a dealership were marked suspended, it can't be "reinstated" into approval.
    await admin.from('dealerships').update({ verification_status: 'suspended' }).eq('id', id!);
    const reinstate = await review(carza, id!, 'reinstate');
    expect(reinstate.error?.message).toMatch(/never approved/);
    expect(await statusOf(id!)).toBe('suspended');
    await admin.from('dealerships').delete().eq('id', id!);

    // One that Carza did approve is suspended when its last owner goes, and can come back.
    const real = await createUser('secreal');
    const realId = await createDealership(real, { verified: false });
    await addDocument(real, realId);
    expect((await review(carza, realId, 'approve')).data).toBe('verified');
    await admin.auth.admin.deleteUser(real.id);
    expect(await statusOf(realId)).toBe('suspended');
    expect((await review(carza, realId, 'reinstate')).data).toBe('verified');
  });
});

describe('who reviewed a dealership stays with Carza', () => {
  it('the dealership sees that Carza acted, not which admin', async () => {
    const applicant = await createUser('secwho');
    const id = await createDealership(applicant, { verified: false });
    await addDocument(applicant, id);
    expect((await review(carza, id, 'approve')).data).toBe('verified');

    // The owner of the (now approved) dealership reads its record.
    const { data: rows } = await applicant.client
      .from('dealership_audit_log')
      .select('action, actor_kind, actor_id')
      .eq('dealership_id', id)
      .eq('action', 'application.approved');
    expect(rows).toEqual([{ action: 'application.approved', actor_kind: 'carza', actor_id: null }]);
    // The columns that do hold the reviewer are not served to anyone through the API.
    for (const user of [applicant, carza]) {
      const who = await user.client.from('dealership_audit_log').select('carza_actor_id').limit(1);
      expect(who.error?.code).toBe('42501');
      const by = await user.client.from('dealer_applications').select('reviewed_by').limit(1);
      expect(by.error?.code).toBe('42501');
    }
    // Carza's own record still has it.
    const { data: kept } = await admin
      .from('dealership_audit_log')
      .select('carza_actor_id')
      .eq('dealership_id', id)
      .eq('action', 'application.approved')
      .single();
    expect(kept?.carza_actor_id).toBe(carza.id);
  });
});

describe('what the lowest role cannot do', () => {
  it('staff pause cars; only the owner or an admin takes one down for good', async () => {
    const { listingId } = await createListing(owner, { dealershipId: dealer });
    const set = (as: TestUser, status: 'paused' | 'active' | 'removed') =>
      as.client.from('listings').update({ status }).eq('id', listingId).select('status');

    expect((await set(staff, 'removed')).error?.code).toBe('42501');
    // The one-call version from the review: every active car at once.
    const all = await staff.client
      .from('listings')
      .update({ status: 'removed' })
      .eq('seller_dealership_id', dealer)
      .eq('status', 'active');
    expect(all.error?.code).toBe('42501');

    expect((await set(staff, 'paused')).data).toEqual([{ status: 'paused' }]);
    expect((await set(staff, 'active')).data).toEqual([{ status: 'active' }]);
    expect((await set(owner, 'removed')).data).toEqual([{ status: 'removed' }]);
  });

  it('someone who made an offer and then joined the dealership cannot answer it themselves', async () => {
    const joiner = await createUser('secjoiner');
    const { listingId } = await createListing(owner, { dealershipId: dealer });
    const { data: offer } = await joiner.client.rpc('make_offer', {
      p_listing_id: listingId,
      p_amount_cents: 900_000,
    });
    await addMember(dealer, joiner, 'staff');

    const own = await joiner.client.rpc('respond_to_offer', {
      p_offer_id: offer!,
      p_action: 'accept',
    });
    expect(own.error?.message).toMatch(/your own offer/);
    // A colleague can.
    const other = await staff.client.rpc('respond_to_offer', {
      p_offer_id: offer!,
      p_action: 'decline',
    });
    expect(other.error).toBeNull();
  });
});

describe('verification documents', () => {
  it('the owner cannot delete a stored file (and so cannot swap one for another)', async () => {
    const applicant = await createUser('secfile');
    const id = await createDealership(applicant, { verified: false });
    const pdf = new Blob([new TextEncoder().encode('%PDF-1.4\n% test\n')], {
      type: 'application/pdf',
    });
    const upload = await uploadViaReservation(applicant, 'dealer-documents', id, pdf);
    expect(upload.error).toBeNull();
    const path = upload.path ?? '';

    const removed = await applicant.client.storage.from('dealer-documents').remove([path]);
    expect(removed.data ?? []).toEqual([]);
    const { data: still } = await admin.storage.from('dealer-documents').list(id);
    expect(still?.map((f) => `${id}/${f.name}`)).toContain(path);
    await admin.storage.from('dealer-documents').remove([path]);
  });

  it('a document cannot be taken off an application once Carza has decided', async () => {
    const applicant = await createUser('seckeep');
    const id = await createDealership(applicant, { verified: false });
    const doc = await addDocument(applicant, id);
    expect((await review(carza, id, 'approve')).data).toBe('verified');
    const gone = await applicant.client
      .from('dealer_documents')
      .delete()
      .eq('id', doc.id)
      .select('id');
    expect(gone.data ?? []).toEqual([]);
    const { data } = await admin.from('dealer_documents').select('id').eq('id', doc.id);
    expect(data).toHaveLength(1);
    expect(randomUUID()).toBeTruthy();
  });
});
