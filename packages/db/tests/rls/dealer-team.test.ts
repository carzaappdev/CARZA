import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  addMember,
  admin,
  anon,
  cleanup,
  createDealership,
  createListing,
  createUser,
  type TestUser,
} from './helpers';

// The team and the dealership's own details: invitations are for one address, one dealership, one use
// and seven days; roles limit what each person can do; someone removed loses access at once; and
// Dealer B can see or change none of it at Dealer A.

let ownerA: TestUser;
let adminA: TestUser;
let staffA: TestUser;
let ownerB: TestUser;
let outsider: TestUser;
let dealerA: string;
let dealerB: string;

beforeAll(async () => {
  [ownerA, adminA, staffA, ownerB, outsider] = await Promise.all([
    createUser('teamowner'),
    createUser('teamadmin'),
    createUser('teamstaff'),
    createUser('teamownerb'),
    createUser('teamoutsider'),
  ]);
  dealerA = await createDealership(ownerA);
  dealerB = await createDealership(ownerB);
  await addMember(dealerA, adminA, 'admin');
  await addMember(dealerA, staffA, 'staff');
});
afterAll(cleanup);

const invite = async (as: TestUser, email: string, role: 'staff' | 'admin' = 'staff') => {
  const { data, error } = await as.client.rpc('create_dealership_invitation', {
    p_dealership_id: dealerA,
    p_email: email,
    p_role: role,
  });
  if (error || !data) throw error ?? new Error('create_dealership_invitation failed');
  return data;
};

const accept = (as: TestUser, token: string) =>
  as.client.rpc('accept_dealership_invitation', { p_token: token });

const preview = async (token: string, as = anon()) =>
  (await as.rpc('preview_dealership_invitation', { p_token: token })).data ?? [];

const roleOf = async (user: TestUser, dealership = dealerA) =>
  (
    await admin
      .from('dealership_members')
      .select('role')
      .eq('dealership_id', dealership)
      .eq('user_id', user.id)
      .maybeSingle()
  ).data?.role ?? null;

const log = async (as: TestUser, action: string) =>
  (
    await as.client
      .from('dealership_audit_log')
      .select('summary, detail, actor_id')
      .eq('dealership_id', dealerA)
      .eq('action', action)
      .order('id')
  ).data ?? [];

describe('inviting', () => {
  it('gives the inviter a link token once and keeps only what the team screen needs', async () => {
    const token = await invite(adminA, '  New.Hire@RLS.test ');
    expect(token).toMatch(/^[0-9a-f]{64}$/);

    const { data } = await adminA.client
      .from('dealership_invitations')
      .select('email, role, invited_by, expires_at, accepted_at')
      .eq('dealership_id', dealerA)
      .eq('email', 'new.hire@rls.test')
      .single();
    expect(data).toMatchObject({ role: 'staff', invited_by: adminA.id, accepted_at: null });
    const days = (new Date(data?.expires_at ?? 0).getTime() - Date.now()) / 86_400_000;
    expect(days).toBeGreaterThan(6.9);
    expect(days).toBeLessThanOrEqual(7);

    // Neither the token nor its hash can be read back, by anyone.
    for (const user of [adminA, ownerA]) {
      const hash = await user.client.from('dealership_invitations').select('token_hash');
      expect(hash.error?.code).toBe('42501');
    }
  });

  it('is for the owner and admins of an approved dealership only', async () => {
    for (const user of [staffA, ownerB, outsider]) {
      const { error } = await user.client.rpc('create_dealership_invitation', {
        p_dealership_id: dealerA,
        p_email: 'someone@rls.test',
      });
      expect(error?.code).toBe('42501');
    }
    const pendingOwner = await createUser('teampending');
    const pending = await createDealership(pendingOwner, { verified: false });
    const { error } = await pendingOwner.client.rpc('create_dealership_invitation', {
      p_dealership_id: pending,
      p_email: 'someone@rls.test',
    });
    expect(error?.code).toBe('42501');
  });

  it('cannot make an owner, or invite someone already on the team', async () => {
    const asOwner = await ownerA.client.rpc('create_dealership_invitation', {
      p_dealership_id: dealerA,
      p_email: 'boss@rls.test',
      p_role: 'owner',
    });
    expect(asOwner.error?.code).toBe('22023');
    const again = await ownerA.client.rpc('create_dealership_invitation', {
      p_dealership_id: dealerA,
      p_email: staffA.email.toUpperCase(),
    });
    expect(again.error?.message).toMatch(/already on your team/);
  });

  it('is visible to the dealership’s owner and admins, and to nobody else', async () => {
    await invite(adminA, 'visible@rls.test');
    const seen = async (as: TestUser) =>
      (
        await as.client
          .from('dealership_invitations')
          .select('id')
          .eq('dealership_id', dealerA)
          .eq('email', 'visible@rls.test')
      ).data?.length ?? 0;
    expect(await seen(adminA)).toBe(1);
    expect(await seen(ownerA)).toBe(1);
    expect(await seen(staffA)).toBe(0);
    expect(await seen(ownerB)).toBe(0);
    expect(await seen(outsider)).toBe(0);
  });

  it('is on the record for admins; staff and other dealerships cannot read that part of the log', async () => {
    await invite(ownerA, 'logged@rls.test', 'admin');
    const sent = (await log(ownerA, 'invitation.sent')).at(-1);
    expect(sent).toEqual({
      summary: 'Invitation sent',
      detail: 'logged@rls.test · Admin',
      actor_id: ownerA.id,
    });
    expect((await log(adminA, 'invitation.sent')).length).toBeGreaterThan(0);
    expect(await log(staffA, 'invitation.sent')).toEqual([]);
    expect(await log(ownerB, 'invitation.sent')).toEqual([]);
  });
});

describe('an invitation link', () => {
  it('shows who it is from before it is accepted, and nothing once it is used', async () => {
    const invitee = await createUser('teaminvitee');
    const token = await invite(adminA, invitee.email, 'admin');

    const [shown] = await preview(token);
    expect(shown).toMatchObject({ role: 'admin' });
    expect(shown?.dealership_name).toMatch(/\S/);
    // The dealership's time zone comes along, so the expiry is named as the inviter sees it.
    expect(shown?.timezone).toMatch(/^[A-Za-z_]+\/[A-Za-z_]+/);
    // Enough of the address to pick the right account, not the address itself.
    expect(shown?.email_hint).toBe(`${invitee.email.slice(0, 2)}***@rls.test`);
    // The same token with its last character changed (to whatever it wasn't).
    const wrong = token.slice(0, 63) + (token.endsWith('0') ? '1' : '0');
    expect(await preview(wrong)).toEqual([]);
    expect(await preview('')).toEqual([]);

    expect((await accept(invitee, token)).data).toBe(dealerA);
    expect(await roleOf(invitee)).toBe('admin');
    expect(await preview(token)).toEqual([]);
  });

  it('works once, for the invited address only', async () => {
    const invitee = await createUser('teamonce');
    const token = await invite(adminA, invitee.email);

    for (const user of [outsider, ownerB, staffA]) {
      const wrong = await accept(user, token);
      expect(wrong.error?.message).toMatch(/invalid or has expired/);
    }
    expect(
      (await anon().rpc('accept_dealership_invitation', { p_token: token })).error,
    ).not.toBeNull();
    expect(await roleOf(outsider)).toBeNull();

    expect((await accept(invitee, token)).error).toBeNull();
    expect(await roleOf(invitee)).toBe('staff');
    // Used: not again by the same person, and not by anyone else.
    expect((await accept(invitee, token)).error?.message).toMatch(/invalid or has expired/);
    expect((await accept(outsider, token)).error?.message).toMatch(/invalid or has expired/);

    expect((await log(ownerA, 'invitation.accepted')).at(-1)).toMatchObject({
      detail: `${invitee.email} · Staff`,
      actor_id: invitee.id,
    });
    expect((await log(ownerA, 'member.joined')).at(-1)).toMatchObject({
      summary: 'Test teamonce joined the team',
      detail: 'Staff',
    });
  });

  it('accepting two at the same moment makes one membership', async () => {
    const invitee = await createUser('teamdouble');
    const token = await invite(adminA, invitee.email);
    const results = await Promise.all([accept(invitee, token), accept(invitee, token)]);
    expect(results.filter((r) => !r.error)).toHaveLength(1);
    const { data } = await admin
      .from('dealership_members')
      .select('role')
      .eq('dealership_id', dealerA)
      .eq('user_id', invitee.id);
    expect(data).toEqual([{ role: 'staff' }]);
  });

  it('stops working after seven days', async () => {
    const invitee = await createUser('teamlate');
    const token = await invite(adminA, invitee.email);
    await admin
      .from('dealership_invitations')
      .update({ expires_at: new Date(Date.now() - 1000).toISOString() })
      .eq('email', invitee.email);
    expect(await preview(token)).toEqual([]);
    expect((await accept(invitee, token)).error?.message).toMatch(/invalid or has expired/);
    expect(await roleOf(invitee)).toBeNull();
  });

  it('stops working when it is revoked, which only that dealership’s admins can do', async () => {
    const invitee = await createUser('teamrevoked');
    const token = await invite(adminA, invitee.email);
    const revoke = (as: TestUser) =>
      as.client.from('dealership_invitations').delete().eq('email', invitee.email).select('id');

    for (const user of [staffA, ownerB, outsider, invitee])
      expect((await revoke(user)).data ?? []).toEqual([]);
    expect((await preview(token)).length).toBe(1);

    expect((await revoke(ownerA)).data).toHaveLength(1);
    expect(await preview(token)).toEqual([]);
    expect((await accept(invitee, token)).error?.message).toMatch(/invalid or has expired/);
    expect((await log(ownerA, 'invitation.revoked')).at(-1)).toMatchObject({
      summary: 'Invitation revoked',
      detail: `${invitee.email} · Staff`,
      actor_id: ownerA.id,
    });
  });

  it('is replaced by a newer invitation to the same address', async () => {
    const invitee = await createUser('teamresent');
    const first = await invite(adminA, invitee.email, 'staff');
    const second = await invite(ownerA, invitee.email, 'admin');
    expect((await accept(invitee, first)).error?.message).toMatch(/invalid or has expired/);
    expect((await accept(invitee, second)).error).toBeNull();
    expect(await roleOf(invitee)).toBe('admin');
  });

  it('cannot be accepted once the dealership is no longer approved', async () => {
    const owner = await createUser('teamsuspended');
    const dealer = await createDealership(owner);
    const invitee = await createUser('teamsuspendedhire');
    const { data: token } = await owner.client.rpc('create_dealership_invitation', {
      p_dealership_id: dealer,
      p_email: invitee.email,
    });
    await admin.from('dealerships').update({ verification_status: 'suspended' }).eq('id', dealer);
    expect(await preview(token ?? '')).toEqual([]);
    expect((await accept(invitee, token ?? '')).error?.message).toMatch(/invalid or has expired/);
    expect(await roleOf(invitee, dealer)).toBeNull();
  });

  it('is for one dealership: joining Dealer A opens nothing at Dealer B', async () => {
    const invitee = await createUser('teamscoped');
    await accept(invitee, await invite(adminA, invitee.email, 'admin'));
    const { listingId } = await createListing(ownerB, { dealershipId: dealerB, status: 'draft' });

    expect(await roleOf(invitee, dealerB)).toBeNull();
    expect((await invitee.client.from('listings').select('id').eq('id', listingId)).data).toEqual(
      [],
    );
    expect(
      (
        await invitee.client
          .from('dealership_members')
          .select('user_id')
          .eq('dealership_id', dealerB)
      ).data,
    ).toEqual([]);
    const { error } = await invitee.client.rpc('create_dealership_invitation', {
      p_dealership_id: dealerB,
      p_email: 'friend@rls.test',
    });
    expect(error?.code).toBe('42501');
  });
});

describe('roles', () => {
  const setRole = (as: TestUser, target: TestUser, role: 'staff' | 'admin' | 'owner') =>
    as.client
      .from('dealership_members')
      .update({ role })
      .eq('dealership_id', dealerA)
      .eq('user_id', target.id)
      .select('role');

  it('staff work with cars and buyers, and cannot touch the team or the dealership’s details', async () => {
    await expect(
      createListing(staffA, { dealershipId: dealerA, status: 'draft' }),
    ).resolves.toBeTruthy();

    expect((await setRole(staffA, staffA, 'admin')).data ?? []).toEqual([]);
    expect(await roleOf(staffA)).toBe('staff');
    const edit = await staffA.client
      .from('dealerships')
      .update({ phone: '(512) 555-0100' })
      .eq('id', dealerA)
      .select('id');
    expect(edit.data ?? []).toEqual([]);
    const remove = await staffA.client
      .from('dealership_members')
      .delete()
      .eq('dealership_id', dealerA)
      .eq('user_id', adminA.id)
      .select('user_id');
    expect(remove.data ?? []).toEqual([]);
    expect(await log(staffA, 'member.joined')).toEqual([]);
  });

  it('admins manage staff and admins, never the owner; only an owner makes an owner', async () => {
    const hire = await createUser('teamhire');
    await addMember(dealerA, hire, 'staff');

    expect((await setRole(adminA, hire, 'admin')).data).toEqual([{ role: 'admin' }]);
    expect((await log(ownerA, 'member.role_changed')).at(-1)).toEqual({
      summary: 'Test teamhire is now Admin',
      detail: 'Was Staff',
      actor_id: adminA.id,
    });
    expect((await setRole(adminA, hire, 'owner')).error?.code).toBe('42501');
    expect((await setRole(adminA, ownerA, 'staff')).data ?? []).toEqual([]);
    expect(await roleOf(ownerA)).toBe('owner');

    expect((await setRole(ownerA, hire, 'owner')).data).toEqual([{ role: 'owner' }]);
    expect((await setRole(ownerA, hire, 'staff')).data).toEqual([{ role: 'staff' }]);
  });

  it('another dealership cannot change or remove anyone here', async () => {
    expect((await setRole(ownerB, staffA, 'admin')).data ?? []).toEqual([]);
    const remove = await ownerB.client
      .from('dealership_members')
      .delete()
      .eq('dealership_id', dealerA)
      .eq('user_id', staffA.id)
      .select('user_id');
    expect(remove.data ?? []).toEqual([]);
    expect(await roleOf(staffA)).toBe('staff');
  });
});

describe('removing someone', () => {
  it('ends their access at once, and is on the record', async () => {
    const leaver = await createUser('teamleaver');
    await addMember(dealerA, leaver, 'admin');
    const { listingId } = await createListing(leaver, { dealershipId: dealerA, status: 'draft' });
    const pendingInvite = await invite(leaver, 'their-hire@rls.test');
    const sees = async () => ({
      draft: (await leaver.client.from('listings').select('id').eq('id', listingId)).data?.length,
      team: (
        await leaver.client
          .from('dealership_members')
          .select('user_id')
          .eq('dealership_id', dealerA)
      ).data?.length,
      log: (
        await leaver.client.from('dealership_audit_log').select('id').eq('dealership_id', dealerA)
      ).data?.length,
    });
    expect(await sees()).toMatchObject({ draft: 1 });
    expect((await sees()).team).toBeGreaterThan(1);

    const removed = await adminA.client
      .from('dealership_members')
      .delete()
      .eq('dealership_id', dealerA)
      .eq('user_id', leaver.id)
      .select('user_id');
    expect(removed.data).toHaveLength(1);

    expect(await sees()).toEqual({ draft: 0, team: 0, log: 0 });
    const edit = await leaver.client
      .from('listings')
      .update({ price_cents: 100 })
      .eq('id', listingId)
      .select('id');
    expect(edit.data ?? []).toEqual([]);
    const again = await leaver.client.rpc('create_dealership_invitation', {
      p_dealership_id: dealerA,
      p_email: 'friend@rls.test',
    });
    expect(again.error?.code).toBe('42501');
    // The invitations they sent go with them.
    expect(await preview(pendingInvite)).toEqual([]);

    expect((await log(ownerA, 'member.removed')).at(-1)).toEqual({
      summary: 'Test teamleaver was removed from the team',
      detail: 'Admin',
      actor_id: adminA.id,
    });
  });

  it('someone who leaves by themselves is recorded as having left', async () => {
    const leaver = await createUser('teamquitter');
    await addMember(dealerA, leaver, 'staff');
    const left = await leaver.client
      .from('dealership_members')
      .delete()
      .eq('dealership_id', dealerA)
      .eq('user_id', leaver.id)
      .select('user_id');
    expect(left.data).toHaveLength(1);
    expect((await log(ownerA, 'member.removed')).at(-1)).toMatchObject({
      summary: 'Test teamquitter left the team',
      actor_id: leaver.id,
    });
  });
});

describe('dealership details', () => {
  const hours = {
    mon: { open: '09:00', close: '18:00' },
    sat: { open: '10:00', close: '16:00' },
    sun: null,
  };
  // `never`: some of these tests send shapes the types rightly refuse, to see the database refuse them.
  const save = (as: TestUser, values: Record<string, unknown>, id = dealerA) =>
    as.client
      .from('dealerships')
      .update(values as never)
      .eq('id', id)
      .select('id');

  it('opening hours and the cover image are set by the owner or an admin, and are public', async () => {
    const cover = `${dealerA}/${randomUUID()}.webp`;
    expect((await save(adminA, { opening_hours: hours, cover_path: cover })).data).toHaveLength(1);
    const { data } = await anon()
      .from('dealerships')
      .select('opening_hours, cover_path')
      .eq('id', dealerA)
      .single();
    expect(data).toEqual({ opening_hours: hours, cover_path: cover });
  });

  it('staff and other dealerships cannot change them', async () => {
    for (const user of [staffA, ownerB, outsider])
      expect((await save(user, { opening_hours: {} })).data ?? []).toEqual([]);
    const { data } = await admin
      .from('dealerships')
      .select('opening_hours')
      .eq('id', dealerA)
      .single();
    expect(data?.opening_hours).toEqual(hours);
  });

  it('hours have to make sense', async () => {
    for (const bad of [
      { mon: { open: '18:00', close: '09:00' } },
      { mon: { open: '9am', close: '6pm' } },
      { monday: { open: '09:00', close: '18:00' } },
      { mon: { open: '09:00' } },
      { mon: { open: '09:00', close: '18:00', lunch: '12:00' } },
      { mon: 'always' },
      ['09:00', '18:00'],
    ])
      expect((await save(ownerA, { opening_hours: bad })).error?.code).toBe('23514');
  });

  it('a logo or cover image is an upload in the dealership’s own folder, and nothing else', async () => {
    for (const column of ['logo_path', 'cover_path']) {
      const own = `${dealerA}/${randomUUID()}.png`;
      expect((await save(ownerA, { [column]: own })).data, column).toHaveLength(1);
      // Not another dealership's picture, no way out of the folder (spelled plainly or encoded), and
      // no name an upload would not give.
      for (const path of [
        `${dealerB}/${randomUUID()}.webp`,
        `${dealerA}/../${dealerB}/${randomUUID()}.webp`,
        `${dealerA}/%2e%2e/${dealerB}/${randomUUID()}.webp`,
        `${dealerA}/%2e%2e/%2e%2e/avatars/${randomUUID()}.webp`,
        `${dealerA}/cover.webp`,
        'cover.webp',
      ])
        expect((await save(ownerA, { [column]: path })).error?.code, `${column} ${path}`).toBe(
          '23514',
        );
      expect((await save(ownerA, { [column]: null })).data, column).toHaveLength(1);
    }
  });

  it('every change is on the record with the old and new values', async () => {
    await save(ownerA, { phone: '(512) 555-0199', opening_hours: { ...hours, sun: hours.sat } });
    const { data } = await ownerA.client
      .from('dealership_audit_log')
      .select('summary, detail, actor_id, data')
      .eq('dealership_id', dealerA)
      .eq('action', 'dealership.updated')
      .order('id', { ascending: false })
      .limit(1)
      .single();
    expect(data).toMatchObject({
      summary: 'Dealership details changed',
      detail: 'opening hours, phone',
      actor_id: ownerA.id,
    });
    expect(data?.data).toMatchObject({
      old: { opening_hours: hours },
      new: { phone: '(512) 555-0199' },
    });
    // Staff don't read changes to the dealership's own details.
    const asStaff = await staffA.client
      .from('dealership_audit_log')
      .select('id')
      .eq('dealership_id', dealerA)
      .eq('action', 'dealership.updated');
    expect(asStaff.data).toEqual([]);
  });
});
