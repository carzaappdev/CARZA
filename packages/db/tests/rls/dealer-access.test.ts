import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  addDocument,
  addMember,
  admin,
  anon,
  application,
  cleanup,
  createCarzaAdmin,
  createDealership,
  createListing,
  createUser,
  deleteAfterwards,
  review,
  uploadInPieces,
  uploadViaReservation,
  type TestUser,
} from './helpers';

// Dealer access: an application opens nothing until a Carza admin approves it, only Carza can decide,
// and the private details and documents stay between the owner and Carza.

let carza: TestUser;
let outsider: TestUser;

beforeAll(async () => {
  [carza, outsider] = await Promise.all([createCarzaAdmin('carza'), createUser('outsider')]);
});
afterAll(cleanup);

const statusOf = async (id: string) =>
  (await admin.from('dealerships').select('verification_status').eq('id', id).single()).data
    ?.verification_status;

describe('applying', () => {
  it('opens nothing: a pending applicant has no Dealer Tools and is not public', async () => {
    const applicant = await createUser('applicant');
    const id = await createDealership(applicant, { verified: false });
    expect(await statusOf(id)).toBe('pending');

    // Not public.
    expect((await anon().from('dealerships').select('id').eq('id', id)).data).toEqual([]);
    // No inventory, not even a draft.
    await expect(
      createListing(applicant, { dealershipId: id, status: 'draft' }),
    ).rejects.toMatchObject({ code: '42501' });
    // No staff.
    const invite = await applicant.client.rpc('create_dealership_invitation', {
      p_dealership_id: id,
      p_email: 'friend@rls.test',
      p_role: 'admin',
    });
    expect(invite.error?.code).toBe('42501');
    // No direct edits to the dealership, and certainly not to its status.
    const edit = await applicant.client
      .from('dealerships')
      .update({ description: 'Open for business' })
      .eq('id', id)
      // The columns named: the row is no longer readable whole through the API.
      .select('id');
    expect(edit.data).toEqual([]);
    const selfApprove = await applicant.client
      .from('dealerships')
      .update({ verification_status: 'verified' })
      .eq('id', id);
    expect(selfApprove.error?.code).toBe('42501');
    // No logo upload either.
    const logo = await applicant.client.rpc('reserve_upload', {
      p_bucket: 'dealership-logos',
      p_target_id: id,
      p_content_type: 'image/png',
    });
    expect(logo.error?.code).toBe('42501');
  });

  it('stores the lot size, license and representative, readable by the owner and Carza only', async () => {
    const applicant = await createUser('lotsize');
    const staff = await createUser('lotstaff');
    const { data: id, error } = await applicant.client.rpc(
      'submit_dealer_application',
      application({ p_lot_size: 'online', p_website: null, p_license_number: ' ab-1234 ' }),
    );
    expect(error).toBeNull();
    deleteAfterwards(id!);
    await addMember(id!, staff, 'admin');

    const mine = await applicant.client
      .from('dealer_applications')
      .select('lot_size, license_state, license_number, representative_title')
      .eq('dealership_id', id!)
      .single();
    expect(mine.data).toEqual({
      lot_size: 'online',
      license_state: 'TX',
      license_number: 'AB-1234',
      representative_title: 'General Manager',
    });
    // A blank website is fine.
    expect(
      (await admin.from('dealerships').select('website').eq('id', id!).single()).data?.website,
    ).toBeNull();

    for (const other of [staff, outsider]) {
      const { data } = await other.client
        .from('dealer_applications')
        .select('dealership_id')
        .eq('dealership_id', id!);
      expect(data).toEqual([]);
    }
    const asCarza = await carza.client
      .from('dealer_applications')
      .select('dealership_id')
      .eq('dealership_id', id!);
    expect(asCarza.data).toHaveLength(1);
  });

  it('rejects a lot size that is not one of the ranges, and a malformed website', async () => {
    const applicant = await createUser('badinput');
    const badLot = await applicant.client.rpc(
      'submit_dealer_application',
      application({ p_lot_size: '5 acres' }),
    );
    expect(badLot.error?.code).toBe('22P02');
    const badSite = await applicant.client.rpc(
      'submit_dealer_application',
      application({ p_website: 'javascript:alert(1)' }),
    );
    expect(badSite.error?.code).toBe('23514');
  });

  it('cannot be written around the function', async () => {
    const applicant = await createUser('direct');
    const id = await createDealership(applicant, { verified: false });
    const insert = await applicant.client.from('dealer_applications').insert({
      dealership_id: id,
      legal_name: 'X LLC',
      license_state: 'TX',
      license_number: 'X123',
      lot_size: '1-10',
      representative_name: 'X Y',
      representative_title: 'Owner',
    });
    expect(insert.error?.code).toBe('42501');
    const update = await applicant.client
      .from('dealer_applications')
      .update({ review_message: null })
      .eq('dealership_id', id);
    expect(update.error?.code).toBe('42501');
    // The function it replaced is closed too.
    const old = await applicant.client.rpc('apply_for_dealership', {
      p_name: 'Old Way Motors',
      p_address_line1: '1 Main',
      p_city: 'X',
      p_region: 'TX',
      p_postal_code: '78701',
      p_lat: 30,
      p_lng: -97,
      p_timezone: 'America/Chicago',
    });
    expect(old.error?.code).toBe('42501');
  });

  it('takes one live application per dealer license', async () => {
    const first = await createUser('license1');
    const second = await createUser('license2');
    const license = { p_license_state: 'UT', p_license_number: application().p_license_number };
    const a = await first.client.rpc('submit_dealer_application', application(license));
    expect(a.error).toBeNull();
    deleteAfterwards(a.data!);
    const b = await second.client.rpc('submit_dealer_application', application(license));
    expect(b.error?.message).toMatch(/already applied/);

    // Once the first is declined, the license is free again.
    await addDocument(first, a.data!);
    await review(carza, a.data!, 'decline', { p_message: 'License has lapsed.' });
    const c = await second.client.rpc('submit_dealer_application', application(license));
    expect(c.error).toBeNull();
    deleteAfterwards(c.data!);
  });
});

describe('Carza review', () => {
  it('only a Carza admin can decide, and never for their own dealership', async () => {
    const applicant = await createUser('selfapprove');
    const id = await createDealership(applicant, { verified: false });
    await addDocument(applicant, id);

    expect((await review(applicant, id, 'approve')).error?.code).toBe('42501');
    expect((await review(outsider, id, 'approve')).error?.code).toBe('42501');

    // A Carza admin who is part of the dealership can't wave it through either.
    const insider = await createCarzaAdmin('insider');
    await addMember(id, insider, 'admin');
    const own = await review(insider, id, 'approve');
    expect(own.error?.code).toBe('42501');
    expect(own.error?.message).toMatch(/belong to/);
    expect(await statusOf(id)).toBe('pending');
  });

  it('needs a verification document before it can approve', async () => {
    const applicant = await createUser('nodocs');
    const id = await createDealership(applicant, { verified: false });
    const early = await review(carza, id, 'approve');
    expect(early.error?.message).toMatch(/no verification documents/);
    expect(await statusOf(id)).toBe('pending');

    await addDocument(applicant, id);
    const ok = await review(carza, id, 'approve');
    expect(ok.data).toBe('verified');
  });

  it('must say why when asking for more, declining or suspending', async () => {
    const applicant = await createUser('nomessage');
    const id = await createDealership(applicant, { verified: false });
    for (const action of ['request_info', 'decline']) {
      expect((await review(carza, id, action)).error?.code).toBe('22023');
      expect((await review(carza, id, action, { p_message: '   ' })).error?.code).toBe('22023');
    }
    await admin.from('dealerships').update({ verification_status: 'verified' }).eq('id', id);
    expect((await review(carza, id, 'suspend')).error?.code).toBe('22023');
    expect(await statusOf(id)).toBe('verified');
  });

  it('refuses decisions that make no sense for the current state', async () => {
    const applicant = await createUser('transitions');
    const id = await createDealership(applicant, { verified: false });
    await addDocument(applicant, id);
    const why = { p_message: 'Because.' };

    // Pending: can't be suspended, reinstated or reopened.
    for (const action of ['suspend', 'reinstate', 'reopen', 'review_website', 'made_up'])
      expect((await review(carza, id, action, why)).error?.code, action).toBe('P0001');

    expect((await review(carza, id, 'approve')).data).toBe('verified');
    // Approved: can't be approved again (a second reviewer with a stale screen), declined or sent back.
    for (const action of ['approve', 'decline', 'request_info', 'reinstate', 'reopen'])
      expect((await review(carza, id, action, why)).error?.code, action).toBe('P0001');
  });

  it('walks the whole path: more information, resubmit, approve, suspend, reinstate', async () => {
    const applicant = await createUser('lifecycle');
    const { data: id } = await applicant.client.rpc(
      'submit_dealer_application',
      application({ p_website: 'https://lifecycle.example' }),
    );
    deleteAfterwards(id!);
    await addDocument(applicant, id!);
    const notes = async () =>
      (
        await applicant.client
          .from('notifications')
          .select('type')
          .in('type', [
            'dealership_needs_info',
            'dealership_verified',
            'dealership_rejected',
            'dealership_suspended',
          ])
          .order('created_at')
      ).data?.map((n) => n.type);
    const canList = async () =>
      createListing(applicant, { dealershipId: id!, status: 'draft' }).then(
        () => true,
        () => false,
      );

    // Carza asks for more. The applicant can read why, and still has no tools.
    const ask = await review(carza, id!, 'request_info', {
      p_message: 'The license photo is unreadable. Please upload a clearer copy.',
      p_internal_note: 'Looks like a phone screenshot. Check the state lookup.',
    });
    expect(ask.data).toBe('needs_info');
    const app = await applicant.client
      .from('dealer_applications')
      .select('review_message')
      .eq('dealership_id', id!)
      .single();
    expect(app.data?.review_message).toMatch(/clearer copy/);
    expect(await canList()).toBe(false);

    // The applicant corrects it and sends it back.
    const resubmit = await applicant.client.rpc('update_dealer_application', {
      p_dealership_id: id!,
      ...application(),
      p_website: 'https://lifecycle.example',
      p_note: 'Uploaded a scan of the license.',
    });
    expect(resubmit.error).toBeNull();
    expect(await statusOf(id!)).toBe('pending');

    // Approved: tools open, and the website counts as reviewed.
    expect((await review(carza, id!, 'approve')).data).toBe('verified');
    expect(await canList()).toBe(true);
    const site = await admin
      .from('dealerships')
      .select('website_reviewed_at')
      .eq('id', id!)
      .single();
    expect(site.data?.website_reviewed_at).not.toBeNull();
    // An approved application can no longer be edited by the applicant.
    const late = await applicant.client.rpc('update_dealer_application', {
      p_dealership_id: id!,
      ...application(),
    });
    expect(late.error?.code).toBe('42501');

    // Suspended: tools close at once. The dealer can't lift it.
    expect(
      (await review(carza, id!, 'suspend', { p_message: 'Complaints under review.' })).data,
    ).toBe('suspended');
    expect(await canList()).toBe(false);
    expect((await review(applicant, id!, 'reinstate')).error?.code).toBe('42501');
    const direct = await applicant.client
      .from('dealerships')
      .update({ verification_status: 'verified' })
      .eq('id', id!);
    expect(direct.error?.code).toBe('42501');
    expect(await statusOf(id!)).toBe('suspended');

    // Reinstated by Carza: tools are back.
    expect((await review(carza, id!, 'reinstate')).data).toBe('verified');
    expect(await canList()).toBe(true);

    expect(await notes()).toEqual([
      'dealership_needs_info',
      'dealership_verified',
      'dealership_suspended',
      'dealership_verified',
    ]);

    // The log has every step. Carza's private note is there for Carza and nobody else.
    // (The draft listings made above to test the tools have their own entries; left out here.)
    const asCarza = await carza.client
      .from('dealership_audit_log')
      .select('action, internal, actor_kind')
      .eq('dealership_id', id!)
      .neq('entity_type', 'listing')
      .order('id');
    expect(asCarza.data?.map((r) => r.action)).toEqual([
      // The applicant becomes the dealership's owner as the application is made.
      'member.joined',
      'application.submitted',
      'application.document_added',
      'application.info_requested',
      'application.note',
      'application.resubmitted',
      'application.approved',
      'dealership.suspended',
      'dealership.reinstated',
    ]);
    expect(asCarza.data?.find((r) => r.action === 'application.approved')?.actor_kind).toBe(
      'carza',
    );
    expect(asCarza.data?.find((r) => r.action === 'application.submitted')?.actor_kind).toBe(
      'member',
    );
    const asOwner = await applicant.client
      .from('dealership_audit_log')
      .select('action, internal')
      .eq('dealership_id', id!)
      .neq('entity_type', 'listing');
    // Everything Carza sees except its own private note.
    expect(asOwner.data?.length).toBe((asCarza.data?.length ?? 0) - 1);
    expect(asOwner.data?.some((r) => r.internal || r.action === 'application.note')).toBe(false);
  });

  it('a declined applicant cannot edit that application, but Carza can reopen it', async () => {
    const applicant = await createUser('declined');
    const id = await createDealership(applicant, { verified: false });
    expect((await review(carza, id, 'decline', { p_message: 'Not a licensed dealer.' })).data).toBe(
      'rejected',
    );
    const edit = await applicant.client.rpc('update_dealer_application', {
      p_dealership_id: id,
      ...application(),
    });
    expect(edit.error?.code).toBe('42501');
    expect((await review(applicant, id, 'reopen')).error?.code).toBe('42501');
    expect((await review(carza, id, 'reopen')).data).toBe('pending');
  });

  it("someone else can't edit an open application", async () => {
    const applicant = await createUser('victim');
    const staff = await createUser('victimstaff');
    const id = await createDealership(applicant, { verified: false });
    await addMember(id, staff, 'admin');
    for (const other of [outsider, staff]) {
      const { error } = await other.client.rpc('update_dealer_application', {
        p_dealership_id: id,
        ...application(),
      });
      expect(error?.code).toBe('42501');
    }
  });

  it('gives Carza the applicant’s account email, and nobody else', async () => {
    const applicant = await createUser('contact');
    const id = await createDealership(applicant, { verified: false });
    const asCarza = await carza.client.rpc('admin_dealership_owner', { p_dealership_id: id });
    expect(asCarza.data).toEqual([
      expect.objectContaining({
        user_id: applicant.id,
        email: applicant.email,
        email_confirmed: true,
      }),
    ]);
    for (const other of [applicant, outsider]) {
      const { error } = await other.client.rpc('admin_dealership_owner', { p_dealership_id: id });
      expect(error?.code).toBe('42501');
    }
  });
});

describe('verification documents', () => {
  let owner: TestUser;
  let staff: TestUser;
  let rival: TestUser;
  let dealership: string;
  let rivalDealership: string;

  beforeAll(async () => {
    [owner, staff, rival] = await Promise.all([
      createUser('docowner'),
      createUser('docstaff'),
      createUser('docrival'),
    ]);
    dealership = await createDealership(owner, { verified: false });
    rivalDealership = await createDealership(rival, { verified: false });
    await addMember(dealership, staff, 'admin');
  });

  // The app sends anything over 6 MB a piece at a time (lib/upload.ts), whatever the bucket: a scanned
  // licence can be that big. The private bucket takes it through that door too, and keeps it private.
  it('a big document goes up a piece at a time, into the private bucket', async () => {
    const scan = new Blob([new Uint8Array(7 * 1024 * 1024)], { type: 'application/pdf' });
    const { data: path, error } = await owner.client.rpc('reserve_upload', {
      p_bucket: 'dealer-documents',
      p_target_id: dealership,
      p_content_type: scan.type,
    });
    expect(error).toBeNull();
    const signed = await admin.storage.from('dealer-documents').createSignedUploadUrl(path!);
    expect(await uploadInPieces('dealer-documents', path!, signed.data!.token, scan)).toEqual({
      created: 201,
      finished: 204,
    });
    const stored = await admin.storage.from('dealer-documents').info(path!);
    expect(stored.data?.size).toBe(scan.size);
    expect(stored.data?.contentType).toBe('application/pdf');
    expect(
      (await fetch(anon().storage.from('dealer-documents').getPublicUrl(path!).data.publicUrl)).ok,
    ).toBe(false);
    await admin.storage.from('dealer-documents').remove([path!]);
  });

  it('are private: a real file can be opened by the owner and Carza, and by nobody else', async () => {
    const pdf = new Blob(['%PDF-1.4 test'], { type: 'application/pdf' });
    const { path, error } = await uploadViaReservation(owner, 'dealer-documents', dealership, pdf);
    expect(error).toBeNull();
    expect(path).toMatch(new RegExp(`^${dealership}/[0-9a-f-]{36}\\.pdf$`));
    const doc = await owner.client.from('dealer_documents').insert({
      dealership_id: dealership,
      kind: 'license',
      storage_path: path!,
      file_name: 'TX dealer license.pdf',
      content_type: 'application/pdf',
    });
    expect(doc.error).toBeNull();

    // No public address.
    const pub = anon().storage.from('dealer-documents').getPublicUrl(path!);
    expect((await fetch(pub.data.publicUrl)).ok).toBe(false);

    for (const reader of [owner, carza]) {
      const signed = await reader.client.storage
        .from('dealer-documents')
        .createSignedUrl(path!, 60);
      expect(signed.error).toBeNull();
      const res = await fetch(signed.data!.signedUrl);
      expect(res.ok).toBe(true);
      expect(await res.text()).toBe('%PDF-1.4 test');
    }
    for (const stranger of [staff, rival, outsider]) {
      const signed = await stranger.client.storage
        .from('dealer-documents')
        .createSignedUrl(path!, 60);
      expect(signed.error).not.toBeNull();
      const rows = await stranger.client
        .from('dealer_documents')
        .select('id')
        .eq('dealership_id', dealership);
      expect(rows.data).toEqual([]);
    }
    expect(
      (await anon().storage.from('dealer-documents').createSignedUrl(path!, 60)).error,
    ).not.toBeNull();
  });

  it('can only be added by the owner, to their own dealership', async () => {
    for (const other of [staff, rival, outsider]) {
      await expect(addDocument(other, dealership)).rejects.toMatchObject({ code: '42501' });
      const slot = await other.client.rpc('reserve_upload', {
        p_bucket: 'dealer-documents',
        p_target_id: dealership,
        p_content_type: 'application/pdf',
      });
      expect(slot.error?.code).toBe('42501');
    }
    // An owner can't file a document under another dealership's folder either: not by naming it, not
    // by climbing out of their own (spelled plainly or encoded), and not under a name an upload would
    // not give.
    for (const path of [
      `${dealership}/${randomUUID()}.pdf`,
      `${rivalDealership}/../${dealership}/${randomUUID()}.pdf`,
      `${rivalDealership}/%2e%2e/${dealership}/${randomUUID()}.pdf`,
      `${rivalDealership}/%2e%2e/%2e%2e/avatars/${randomUUID()}.webp`,
      // Out of Storage altogether: the link to a document is made by the server as whoever opens it.
      `${rivalDealership}/%2E%2E/%2E%2E/%2E%2E/%2E%2E/%2E%2E/%2E%2E/auth/v1/logout`,
      `${rivalDealership}/license.pdf`,
      `${rivalDealership}/${randomUUID()}.svg`,
      `${rivalDealership}/${randomUUID()}.pdf\n`,
    ]) {
      const crossed = await rival.client.from('dealer_documents').insert({
        dealership_id: rivalDealership,
        kind: 'license',
        storage_path: path,
        file_name: 'x.pdf',
        content_type: 'application/pdf',
      });
      expect(crossed.error?.code, JSON.stringify(path)).toBe('23514');
    }
  });

  it('take PDFs here and nowhere else', async () => {
    const elsewhere = await owner.client.rpc('reserve_upload', {
      p_bucket: 'avatars',
      p_target_id: owner.id,
      p_content_type: 'application/pdf',
    });
    expect(elsewhere.error?.code).toBe('22023');
    const video = await owner.client.rpc('reserve_upload', {
      p_bucket: 'dealer-documents',
      p_target_id: dealership,
      p_content_type: 'video/mp4',
    });
    expect(video.error?.code).toBe('22023');
  });

  it('stop at twelve per application', async () => {
    const hoarder = await createUser('hoarder');
    const id = await createDealership(hoarder, { verified: false });
    for (let i = 0; i < 12; i++) await addDocument(hoarder, id, 'other');
    await expect(addDocument(hoarder, id, 'other')).rejects.toMatchObject({ code: 'CZ409' });
  });

  it('can be removed while the application is open, and not after Carza has decided', async () => {
    const applicant = await createUser('remover');
    const id = await createDealership(applicant, { verified: false });
    const first = await addDocument(applicant, id);
    const second = await addDocument(applicant, id);
    const removed = await applicant.client
      .from('dealer_documents')
      .delete()
      .eq('id', first.id)
      .select('id');
    expect(removed.data).toHaveLength(1);

    await review(carza, id, 'approve');
    const late = await applicant.client
      .from('dealer_documents')
      .delete()
      .eq('id', second.id)
      .select('id');
    expect(late.data).toEqual([]);
    // More can still be added later (a renewed license, say).
    await expect(addDocument(applicant, id)).resolves.toBeTruthy();
  });

  it('cannot be added to a declined application', async () => {
    const applicant = await createUser('declineddocs');
    const id = await createDealership(applicant, { verified: false });
    await review(carza, id, 'decline', { p_message: 'No.' });
    await expect(addDocument(applicant, id)).rejects.toMatchObject({ code: '42501' });
  });
});

describe('the audit log', () => {
  let ownerA: TestUser;
  let staffA: TestUser;
  let ownerB: TestUser;
  let dealerA: string;
  let dealerB: string;

  beforeAll(async () => {
    [ownerA, staffA, ownerB] = await Promise.all([
      createUser('audita'),
      createUser('auditstaff'),
      createUser('auditb'),
    ]);
    dealerA = await createDealership(ownerA);
    dealerB = await createDealership(ownerB);
    await addMember(dealerA, staffA, 'staff');
  });

  it('is closed to other dealerships and to the public', async () => {
    for (const [reader, dealership] of [
      [ownerB, dealerA],
      [ownerA, dealerB],
      [outsider, dealerA],
    ] as const) {
      const { data } = await reader.client
        .from('dealership_audit_log')
        .select('id')
        .eq('dealership_id', dealership);
      expect(data).toEqual([]);
    }
    const { error } = await anon().from('dealership_audit_log').select('id').limit(1);
    expect(error?.code).toBe('42501');
  });

  it('shows staff what happened to cars, but not application or team records', async () => {
    const asOwner = await ownerA.client
      .from('dealership_audit_log')
      .select('entity_type')
      .eq('dealership_id', dealerA);
    expect(asOwner.data?.map((r) => r.entity_type)).toContain('application');
    const asStaff = await staffA.client
      .from('dealership_audit_log')
      .select('entity_type')
      .eq('dealership_id', dealerA);
    expect(asStaff.data?.some((r) => r.entity_type === 'application')).toBe(false);
  });

  it('cannot be written, edited or deleted by anyone through the API', async () => {
    const row = {
      dealership_id: dealerA,
      actor_kind: 'carza',
      action: 'application.approved',
      entity_type: 'application',
      summary: 'Approved by Carza',
    };
    for (const writer of [ownerA, carza]) {
      expect((await writer.client.from('dealership_audit_log').insert(row)).error?.code).toBe(
        '42501',
      );
      expect(
        (
          await writer.client
            .from('dealership_audit_log')
            .update({ summary: 'Nothing happened' })
            .eq('dealership_id', dealerA)
        ).error?.code,
      ).toBe('42501');
      expect(
        (await writer.client.from('dealership_audit_log').delete().eq('dealership_id', dealerA))
          .error?.code,
      ).toBe('42501');
    }
    // Not even the server's own key can rewrite a row.
    const asServer = await admin
      .from('dealership_audit_log')
      .update({ summary: 'Nothing happened' })
      .eq('dealership_id', dealerA);
    expect(asServer.error?.message).toMatch(/can't be changed/);
  });
});
