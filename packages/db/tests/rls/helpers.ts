import { randomUUID } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import { inject } from 'vitest';
import type { TypedClient } from '../../src';
import type { Database } from '../../src/database.types';

const url = inject('supabaseUrl');
const publishableKey = inject('publishableKey');
const secretKey = inject('secretKey');

const opts = { auth: { persistSession: false, autoRefreshToken: false } };

/** Bypasses RLS. Only for arranging fixtures and cleanup, never for the assertions themselves. */
export const admin: TypedClient = createClient<Database>(url, secretKey, opts);
export const anon = (): TypedClient => createClient<Database>(url, publishableKey, opts);

export type TestUser = { id: string; email: string; client: TypedClient };

const createdUsers: string[] = [];
const uploadedObjects: { bucket: string; path: string }[] = [];
const createdDealerships: string[] = [];

export async function createUser(label = 'user', email?: string): Promise<TestUser> {
  const address = email ?? `${label}-${randomUUID().slice(0, 8)}@rls.test`;
  const password = `pw-${randomUUID()}`;
  const { data, error } = await admin.auth.admin.createUser({
    email: address,
    password,
    email_confirm: true,
    user_metadata: { display_name: `Test ${label}` },
  });
  if (error || !data.user) throw error ?? new Error('createUser failed');
  createdUsers.push(data.user.id);

  const client = anon();
  const { error: signInError } = await client.auth.signInWithPassword({ email: address, password });
  if (signInError) throw signInError;
  return { id: data.user.id, email: address, client };
}

/** What a dealership application needs. Each call gets its own name and license number. */
export const application = (overrides: Record<string, unknown> = {}) => {
  const tag = randomUUID().slice(0, 6);
  return {
    p_legal_name: `Test Motors ${tag} LLC`,
    p_name: `Test Motors ${tag}`,
    p_license_state: 'TX',
    p_license_number: `P${tag.toUpperCase()}`,
    p_lot_size: '26-50' as const,
    p_representative_name: 'Test Owner',
    p_representative_title: 'General Manager',
    p_address_line1: '1 Main St',
    p_city: 'Testville',
    p_region: 'TX',
    p_postal_code: '78701',
    p_lat: 30.27,
    p_lng: -97.74,
    p_timezone: 'America/Chicago',
    p_phone: '(512) 555-0100',
    p_email: `sales-${tag}@rls.test`,
    ...overrides,
  };
};

/** Deletes this dealership when the test file finishes (for ones a test created itself). */
export const deleteAfterwards = (dealershipId: string) => {
  createdDealerships.push(dealershipId);
  return dealershipId;
};

/**
 * Creates a dealership owned by `owner` through the real application RPC. By default it is then approved
 * (as the database owner, standing in for a Carza admin); pass `verified: false` to leave it pending.
 */
export async function createDealership(owner: TestUser, { verified = true } = {}) {
  const { data: id, error } = await owner.client.rpc('submit_dealer_application', application());
  if (error || !id) throw error ?? new Error('submit_dealer_application failed');
  createdDealerships.push(id);
  if (verified) {
    const { error: vErr } = await admin
      .from('dealerships')
      .update({ verification_status: 'verified' })
      .eq('id', id);
    if (vErr) throw vErr;
    // What a real approval records: only a dealership that was once approved can be reinstated.
    await admin
      .from('dealer_applications')
      .update({ approved_at: new Date().toISOString() })
      .eq('dealership_id', id);
  }
  return id;
}

/**
 * Carza's decision on a dealership, made the way the review screen makes it: on the version of the
 * application the reviewer has just loaded. Pass `seen` to decide on an older view instead.
 */
export async function review(
  reviewer: TestUser,
  dealershipId: string,
  action: string,
  extra: { p_message?: string; p_internal_note?: string; seen?: string } = {},
) {
  const { seen, ...rest } = extra;
  const version = seen ?? (await reviewVersion(reviewer, dealershipId));
  return reviewer.client.rpc('review_dealer_application', {
    p_dealership_id: dealershipId,
    p_action: action,
    p_seen_version: version,
    ...rest,
  });
}

/** The fingerprint of an application as a Carza reviewer's screen would show it now ('' for anyone else). */
export async function reviewVersion(reviewer: TestUser, dealershipId: string) {
  const { data } = await reviewer.client.rpc('dealer_review_version', {
    p_dealership_id: dealershipId,
  });
  return data ?? '';
}

/** Records a verification document for `dealershipId` as its owner (the row; no file is stored). */
export async function addDocument(owner: TestUser, dealershipId: string, kind = 'license') {
  const { data, error } = await owner.client
    .from('dealer_documents')
    .insert({
      dealership_id: dealershipId,
      kind,
      storage_path: `${dealershipId}/${randomUUID()}.pdf`,
      file_name: 'dealer-license.pdf',
      content_type: 'application/pdf',
    })
    .select('id, storage_path')
    .single();
  if (error) throw error;
  return data;
}

/** A Carza admin (an ordinary account with the admin role). */
export async function createCarzaAdmin(label = 'carza') {
  const user = await createUser(label);
  const { error } = await admin.from('profiles').update({ role: 'admin' }).eq('id', user.id);
  if (error) throw error;
  return user;
}

export async function addMember(
  dealershipId: string,
  user: TestUser,
  role: 'staff' | 'admin' | 'owner',
) {
  const { error } = await admin
    .from('dealership_members')
    .insert({ dealership_id: dealershipId, user_id: user.id, role });
  if (error) throw error;
}

export async function catalogIds() {
  const { data, error } = await admin
    .from('vehicle_models')
    .select('id, make_id')
    .limit(1)
    .single();
  if (error) throw error;
  return { makeId: data.make_id, modelId: data.id };
}

const POINT = 'SRID=4326;POINT(-97.74 30.27)';

/** Creates a vehicle + listing as `seller` (a user, or a dealership member acting for `dealershipId`). */
export async function createListing(
  seller: TestUser,
  {
    dealershipId,
    status = 'active',
  }: { dealershipId?: string; status?: Database['public']['Enums']['listing_status'] } = {},
) {
  const { makeId, modelId } = await catalogIds();
  const owner = dealershipId ? { owner_dealership_id: dealershipId } : { owner_user_id: seller.id };
  const { data: vehicle, error: vErr } = await seller.client
    .from('vehicles')
    .insert({ ...owner, year: 2020, make_id: makeId, model_id: modelId, mileage: 42000 })
    .select('id')
    .single();
  if (vErr) throw vErr;

  const sellerCols = dealershipId
    ? { seller_dealership_id: dealershipId }
    : { seller_user_id: seller.id };
  const { data: listing, error: lErr } = await seller.client
    .from('listings')
    .insert({
      ...sellerCols,
      vehicle_id: vehicle.id,
      status,
      price_cents: 1_500_000,
      location: POINT,
      city: 'Testville',
      region: 'TX',
    })
    .select('id')
    .single();
  if (lErr) throw lErr;
  return { listingId: listing.id, vehicleId: vehicle.id };
}

export async function cleanup() {
  for (const { bucket, path } of uploadedObjects.splice(0))
    await admin.storage.from(bucket).remove([path]);
  // Dealerships first: the "keep one owner" guard blocks deleting a user who is a dealership's last owner.
  if (createdDealerships.length)
    await admin.from('dealerships').delete().in('id', createdDealerships.splice(0));
  for (const id of createdUsers.splice(0)) await admin.auth.admin.deleteUser(id);
}

/**
 * The real upload flow: reserve a path (permission + rate limit, as the user), have the SERVER sign an
 * upload URL for exactly that path (secret key), then upload from the client with the token.
 */
export async function uploadViaReservation(
  user: TestUser,
  bucket:
    | 'listing-photos'
    | 'avatars'
    | 'dealership-logos'
    | 'post-photos'
    | 'reels'
    | 'dealer-documents',
  targetId: string,
  file: Blob,
) {
  const { data: path, error } = await user.client.rpc('reserve_upload', {
    p_bucket: bucket,
    p_target_id: targetId,
    p_content_type: file.type,
  });
  if (error || !path) return { path: null, error: error ?? new Error('no path') };
  const signed = await admin.storage.from(bucket).createSignedUploadUrl(path);
  if (signed.error) return { path, error: signed.error };
  const upload = await user.client.storage
    .from(bucket)
    .uploadToSignedUrl(path, signed.data.token, file, { contentType: file.type });
  if (!upload.error) uploadedObjects.push({ bucket, path });
  return { path, error: upload.error };
}

/**
 * The other way into Storage with a signed slot: its resumable uploads (the TUS protocol), which the app
 * uses for a big reel. One piece is enough here. Answers with what Storage said to the announcement and
 * to the bytes (0 when it never got that far).
 */
export async function uploadInPieces(bucket: string, path: string, token: string, file: Blob) {
  const about = {
    bucketName: bucket,
    objectName: path,
    contentType: file.type,
    cacheControl: '3600',
  };
  const headers = {
    apikey: publishableKey,
    authorization: `Bearer ${publishableKey}`,
    'x-signature': token,
    'tus-resumable': '1.0.0',
  };
  const created = await fetch(`${url}/storage/v1/upload/resumable/sign`, {
    method: 'POST',
    headers: {
      ...headers,
      'x-upsert': 'false',
      'upload-length': String(file.size),
      'upload-metadata': Object.entries(about)
        .map(([name, value]) => `${name} ${btoa(value)}`)
        .join(','),
    },
  });
  const location = created.headers.get('location');
  if (created.status !== 201 || !location) return { created: created.status, finished: 0 };
  const finished = await fetch(new URL(location, url), {
    method: 'PATCH',
    headers: {
      ...headers,
      'upload-offset': '0',
      'content-type': 'application/offset+octet-stream',
    },
    body: file,
  });
  return { created: created.status, finished: finished.status };
}
