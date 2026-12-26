import { execFile } from 'node:child_process';
import { createHmac, randomUUID } from 'node:crypto';
import { promisify } from 'node:util';
import { createClient } from '@supabase/supabase-js';
import { inject } from 'vitest';
import type { TypedClient } from '../../src';
import type { Database } from '../../src/database.types';

const url = inject('supabaseUrl');
const publishableKey = inject('publishableKey');
const secretKey = inject('secretKey');

const opts = { auth: { persistSession: false, autoRefreshToken: false } };

type ShopStatus = Database['public']['Enums']['verification_status'];
type ServiceCategory = Database['public']['Enums']['service_category'];
type PartCategory = Database['public']['Enums']['part_category'];

/** Bypasses RLS. Only for arranging fixtures and cleanup, never for the assertions themselves. */
export const admin: TypedClient = createClient<Database>(url, secretKey, opts);
export const anon = (): TypedClient => createClient<Database>(url, publishableKey, opts);

/** Acts with an access token, whatever has become of the session it came from. */
export const withToken = (token: string): TypedClient =>
  createClient<Database>(url, publishableKey, {
    ...opts,
    global: { headers: { Authorization: `Bearer ${token}` } },
  });

export type Role = 'anon' | 'authenticated';

/**
 * Asks the local database itself what the API doesn't show. As a member or a visitor, and by an index
 * wherever one fits.
 */
export async function query<Row>(statement: string, role: Role = 'authenticated') {
  const args = ['db', 'query', '--local', '--agent=no', '--output', 'json', statement];
  const env = { ...process.env, PGOPTIONS: `-c role=${role} -c enable_seqscan=off` };
  const { stdout } = await promisify(execFile)('supabase', args, { env });
  return JSON.parse(stdout) as Row[];
}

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

/**
 * An account that never confirmed its email address, with a client that calls the API as it.
 *
 * Supabase signs nobody in before they confirm (the local stack's setting, and production's), so there
 * is no session to be had. The client carries a token signed here with the LOCAL stack's own secret
 * instead: the database sees a signed-in user whose email_confirmed_at is empty, which is the case its
 * own "confirm your email first" checks exist for. Confirm it later with
 * `admin.auth.admin.updateUserById(id, { email_confirm: true })`.
 */
export async function createUnconfirmedUser(label = 'unconfirmed'): Promise<TestUser> {
  const jwtSecret = inject('jwtSecret');
  if (!jwtSecret)
    throw new Error('`supabase status` gave no JWT_SECRET to sign a test token with.');
  const address = `${label}-${randomUUID().slice(0, 8)}@rls.test`;
  const { data, error } = await admin.auth.admin.createUser({
    email: address,
    password: `pw-${randomUUID()}`,
    email_confirm: false,
    user_metadata: { display_name: `Test ${label}` },
  });
  if (error || !data.user) throw error ?? new Error('createUser failed');
  createdUsers.push(data.user.id);

  const part = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');
  const now = Math.floor(Date.now() / 1000);
  const unsigned = `${part({ alg: 'HS256', typ: 'JWT' })}.${part({
    sub: data.user.id,
    role: 'authenticated',
    aud: 'authenticated',
    iat: now,
    exp: now + 600,
  })}`;
  const token = `${unsigned}.${createHmac('sha256', jwtSecret).update(unsigned).digest('base64url')}`;
  return { id: data.user.id, email: address, client: withToken(token) };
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

/**
 * What a service shop application needs. Each call gets its own names. The listing is under Auto Body
 * in New York: no other test, here or in the browser, looks for shops under that service or there.
 */
export const serviceApplication = (overrides: Record<string, unknown> = {}) => {
  const tag = randomUUID().slice(0, 6);
  return {
    p_name: `Test Body Shop ${tag}`,
    p_legal_name: `Test Body Shop ${tag} LLC`,
    p_registration_state: 'NY',
    p_representative_name: 'Test Owner',
    p_representative_title: 'Owner',
    p_address_line1: '1 Main St',
    p_postal_code: '10001',
    p_timezone: 'America/New_York',
    p_phone: '(212) 555-0100',
    p_email: `shop-${tag}@rls.test`,
    p_categories: ['auto-body'] as ServiceCategory[],
    ...overrides,
  };
};

/**
 * Puts a shop's listing where a test needs it, as the database owner (standing in for Carza's decision,
 * or for the shop's own pause switch).
 */
export async function setServiceShop(dealershipId: string, status: ShopStatus, paused = false) {
  const { error } = await admin
    .from('service_shops')
    .update({ status, paused })
    .eq('dealership_id', dealershipId);
  if (error) throw error;
  if (status === 'verified') {
    // What a real approval records: only a shop that was once approved can be reinstated.
    await admin
      .from('shop_applications')
      .update({ approved_at: new Date().toISOString() })
      .eq('dealership_id', dealershipId)
      .is('approved_at', null);
  }
}

/**
 * Creates a business that runs a service shop and sells no cars, owned by `owner`, through the real
 * application RPC. By default its shop is then approved and listed; pass another `status`, or `paused`,
 * to leave it somewhere else. `application` overrides what was applied with (see serviceApplication).
 */
export async function createServiceShop(
  owner: TestUser,
  {
    status = 'verified',
    paused = false,
    application: overrides = {},
  }: { status?: ShopStatus; paused?: boolean; application?: Record<string, unknown> } = {},
) {
  const { data: id, error } = await owner.client.rpc(
    'submit_service_application',
    serviceApplication(overrides),
  );
  if (error || !id) throw error ?? new Error('submit_service_application failed');
  createdDealerships.push(id);
  if (status !== 'pending' || paused) await setServiceShop(id, status, paused);
  return id;
}

/**
 * Gives a business that already exists (a dealership, say) a service shop and the application behind
 * it, as the database owner: a business has no way to apply for a second kind through the API yet (the
 * seed does the same for Lakeside). Returns the name on the listing, which is not the business's name.
 */
export async function addServiceShop(
  dealershipId: string,
  { status = 'verified' }: { status?: ShopStatus } = {},
) {
  const name = `Test Service Bay ${randomUUID().slice(0, 6)}`;
  const { error } = await admin.from('service_shops').insert({
    dealership_id: dealershipId,
    name,
    categories: ['auto-body'],
    timezone: 'America/New_York',
    postal_code: '10001',
    status,
    // Whatever is sent, the database takes the slug from the business and the place from the ZIP code.
    slug: 'from-the-business',
    city: '-',
    region: '-',
    location: POINT,
  });
  if (error) throw error;
  const { error: aErr } = await admin.from('shop_applications').insert({
    dealership_id: dealershipId,
    kind: 'service',
    legal_name: `${name} LLC`,
    registration_state: 'NY',
    representative_name: 'Test Owner',
    representative_title: 'Service Director',
    approved_at: status === 'verified' ? new Date().toISOString() : null,
  });
  if (aErr) throw aErr;
  return name;
}

/**
 * Carza's decision on a shop, made the way the review screen makes it: on the version of the
 * application the reviewer has just loaded. Pass `seen` to decide on an older view instead, and
 * `p_kind: 'parts'` to decide about a parts shop (a service shop by default).
 */
export async function reviewShop(
  reviewer: TestUser,
  dealershipId: string,
  action: string,
  extra: { p_message?: string; p_internal_note?: string; seen?: string; p_kind?: string } = {},
) {
  const { seen, p_kind = 'service', ...rest } = extra;
  const version = seen ?? (await shopReviewVersion(reviewer, dealershipId, p_kind));
  return reviewer.client.rpc('review_shop_application', {
    p_dealership_id: dealershipId,
    p_kind,
    p_action: action,
    p_seen_version: version,
    ...rest,
  });
}

/** The fingerprint of a shop's application as a Carza reviewer's screen would show it now ('' for anyone else). */
export async function shopReviewVersion(
  reviewer: TestUser,
  dealershipId: string,
  kind = 'service',
) {
  const { data } = await reviewer.client.rpc('shop_review_version', {
    p_dealership_id: dealershipId,
    p_kind: kind,
  });
  return data ?? '';
}

/**
 * What a parts shop application needs. Each call gets its own names and its own website, on a reserved
 * domain. The shop sells brakes, from New York.
 */
export const partsApplication = (overrides: Record<string, unknown> = {}) => {
  const tag = randomUUID().slice(0, 6);
  return {
    p_name: `Test Parts ${tag}`,
    p_legal_name: `Test Parts ${tag} LLC`,
    p_registration_state: 'NY',
    p_representative_name: 'Test Owner',
    p_representative_title: 'Owner',
    p_address_line1: '1 Main St',
    p_postal_code: '10001',
    p_timezone: 'America/New_York',
    p_phone: '(212) 555-0100',
    p_email: `parts-${tag}@rls.test`,
    p_website: `https://parts-${tag}.example`,
    p_categories: ['brakes'] as PartCategory[],
    ...overrides,
  };
};

/**
 * Puts a parts shop where a test needs it, as the database owner (standing in for Carza's decision, or
 * for the shop's own pause switch). Approving also records what a real approval does: the application's
 * approval, and Carza's look at the business's website (which copies it onto the shop).
 */
export async function setPartsShop(dealershipId: string, status: ShopStatus, paused = false) {
  const { error } = await admin
    .from('parts_shops')
    .update({ status, paused })
    .eq('dealership_id', dealershipId);
  if (error) throw error;
  if (status === 'verified') {
    const { error: aErr } = await admin
      .from('shop_applications')
      .update({ approved_at: new Date().toISOString() })
      .eq('dealership_id', dealershipId)
      .eq('kind', 'parts')
      .is('approved_at', null);
    if (aErr) throw aErr;
    // What a real approval of a parts shop records: the business's website as reviewed, and that
    // same website as the one the shop's prices are matched to (only the parts review sets that).
    const { data: business, error: wErr } = await admin
      .from('dealerships')
      .update({ website_reviewed_at: new Date().toISOString() })
      .eq('id', dealershipId)
      .select('website')
      .single();
    if (wErr) throw wErr;
    const { error: cErr } = await admin
      .from('parts_shops')
      .update({ website: business.website })
      .eq('dealership_id', dealershipId);
    if (cErr) throw cErr;
  }
}

/**
 * Creates a business that runs a parts shop and sells no cars, owned by `owner`, through the real
 * application RPC. By default its shop is then approved and listed; pass another `status`, or `paused`,
 * to leave it somewhere else. `application` overrides what was applied with (see partsApplication).
 * Returns the business's id and the website it applied with.
 */
export async function createPartsShop(
  owner: TestUser,
  {
    status = 'verified',
    paused = false,
    application: overrides = {},
  }: { status?: ShopStatus; paused?: boolean; application?: Record<string, unknown> } = {},
) {
  const sent = partsApplication(overrides);
  const { data: id, error } = await owner.client.rpc('submit_parts_application', sent);
  if (error || !id) throw error ?? new Error('submit_parts_application failed');
  createdDealerships.push(id);
  if (status !== 'pending' || paused) await setPartsShop(id, status, paused);
  return { id, website: sent.p_website };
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

/** A make and model from the catalog: the named one, or any. */
export async function catalogIds(named?: { make: string; model: string }) {
  const query = admin
    .from('vehicle_models')
    .select('id, make_id, make:vehicle_makes!inner ( name )');
  const { data, error } = await (
    named ? query.eq('name', named.model).eq('make.name', named.make) : query
  )
    .order('id')
    .limit(1)
    .single();
  if (error) throw error;
  return { makeId: data.make_id, modelId: data.id };
}

const POINT = 'SRID=4326;POINT(-97.74 30.27)';

/** Carza's blue badge for `user`, given as the database owner (the admin screen's set_verified). */
export async function giveBadge(user: TestUser) {
  const { error } = await admin
    .from('profiles')
    .update({ verified_at: new Date().toISOString() })
    .eq('id', user.id)
    .is('verified_at', null);
  if (error) throw error;
}

/**
 * Creates a vehicle + listing as `seller` (a user, or a dealership member acting for `dealershipId`).
 * `car` names a catalog make and model (and a year and trim) when the test cares which car it is.
 *
 * A dealer's listing is inserted with `status` as it is. A member's own car is made the way the rules
 * for private sellers allow: the seller gets the blue badge, the listing starts as a draft, and for any
 * other status it gets one photo row and is moved there by the seller (draft → active → pending,
 * paused or sold; draft → removed). Each one counts towards the seller's five cars and their daily
 * allowance of new listings.
 */
export async function createListing(
  seller: TestUser,
  {
    dealershipId,
    status = 'active',
    car,
  }: {
    dealershipId?: string;
    status?: Database['public']['Enums']['listing_status'];
    car?: { make: string; model: string; year?: number; trim?: string };
  } = {},
) {
  const { makeId, modelId } = await catalogIds(car);
  const owner = dealershipId ? { owner_dealership_id: dealershipId } : { owner_user_id: seller.id };
  const { data: vehicle, error: vErr } = await seller.client
    .from('vehicles')
    .insert({
      ...owner,
      year: car?.year ?? 2020,
      make_id: makeId,
      model_id: modelId,
      trim_level: car?.trim,
      mileage: 42000,
    })
    .select('id')
    .single();
  if (vErr) throw vErr;

  if (!dealershipId) await giveBadge(seller);
  const sellerCols = dealershipId
    ? { seller_dealership_id: dealershipId }
    : { seller_user_id: seller.id };
  const { data: listing, error: lErr } = await seller.client
    .from('listings')
    .insert({
      ...sellerCols,
      vehicle_id: vehicle.id,
      status: dealershipId ? status : 'draft',
      price_cents: 1_500_000,
      location: POINT,
      // A member's car is in a real city; a dealer's gets its dealership's, whatever is sent.
      city: dealershipId ? 'Testville' : 'Austin',
      region: 'TX',
    })
    .select('id')
    .single();
  if (lErr) throw lErr;

  if (!dealershipId && status !== 'draft') {
    const steps: Database['public']['Enums']['listing_status'][] =
      status === 'removed' ? ['removed'] : status === 'active' ? ['active'] : ['active', status];
    if (steps[0] === 'active') {
      const { error } = await seller.client.from('listing_photos').insert({
        listing_id: listing.id,
        storage_path: `${listing.id}/${randomUUID()}.jpg`,
        position: 0,
      });
      if (error) throw error;
    }
    for (const step of steps) {
      const { error } = await seller.client
        .from('listings')
        .update({ status: step })
        .eq('id', listing.id);
      if (error) throw error;
    }
  }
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
    | 'dealer-documents'
    | 'shop-photos'
    | 'shop-videos'
    | 'part-photos',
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
