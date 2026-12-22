import 'server-only';
import { cookies } from 'next/headers';
import { getNearestPostalCode, getPostalCode, type TypedClient } from '@carza/db';
import type { LatLng } from '@carza/shared';
import { ZIP_COOKIE, validZip } from '@/lib/search';

export type NearParams = Partial<Record<'zip' | 'lat' | 'lng', string | string[] | undefined>>;

const one = (v: string | string[] | undefined) => (typeof v === 'string' ? v : undefined);

/** A device location from the URL, rounded to ~1 km so exact positions never land in links. */
function deviceLocation(params: NearParams): LatLng | null {
  const lat = Number(one(params.lat));
  const lng = Number(one(params.lng));
  if (!one(params.lat) || !one(params.lng) || !Number.isFinite(lat) || !Number.isFinite(lng))
    return null;
  if (Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
  return { lat: Math.round(lat * 100) / 100, lng: Math.round(lng * 100) / 100 };
}

/** The last ZIP code picked on this device. */
const pickedZip = async () => validZip((await cookies()).get(ZIP_COOKIE)?.value);

/**
 * Forgets it when someone signs out (Mahdy, 2026-12-12), and when they sign out everywhere or delete
 * their account (Claude's reading): whoever uses the phone next must not start from the last
 * person's place. Only where cookies can be set: a Server Action.
 */
export async function forgetPickedZip() {
  (await cookies()).delete(ZIP_COOKIE);
}

/** The home ZIP code a signed-in member has saved. */
export async function homeZip(supabase: TypedClient, viewerId: string | null) {
  if (!viewerId) return undefined;
  const { data } = await supabase
    .from('profile_private')
    .select('postal_code')
    .eq('user_id', viewerId)
    .maybeSingle();
  return validZip(data?.postal_code ?? undefined);
}

/**
 * The viewer's own place, for a screen that starts near them when its link names no place (the
 * Marketplace's cars). Null when Carza doesn't know one: the screen then lists everywhere.
 *
 * A member's home comes before the ZIP code last picked on the device: nobody picked anything on the
 * way to this screen, and on a shared phone the pick may be someone else's.
 */
export async function ownPlace(supabase: TypedClient, viewerId: string | null) {
  const home = await homeZip(supabase, viewerId);
  const zip = home ?? (await pickedZip());
  const place = zip ? await getPostalCode(supabase, zip) : null;
  if (!place) return null;
  return {
    origin: { lat: place.lat, lng: place.lng } satisfies LatLng,
    near: place.city ? `${place.city}, ${place.region}` : place.code,
    /** The member's saved home, not just the last place picked on the device. */
    saved: home !== undefined,
  };
}

/**
 * Where "near me" is for a screen that lists things by place (events, service shops): the device's
 * location from the link, then a ZIP code in the link, then the last one picked (the cookie), then the
 * viewer's home ZIP code. `origin` is null when none of them is known: the screen then lists
 * everywhere. `near` names the place ("Austin, TX"), and `query` carries it to the next link.
 */
export async function nearWhere(
  supabase: TypedClient,
  params: NearParams,
  viewerId: string | null,
) {
  const device = deviceLocation(params);
  const zip = device
    ? undefined
    : (validZip(one(params.zip)) ?? (await pickedZip()) ?? (await homeZip(supabase, viewerId)));
  const place = device
    ? await getNearestPostalCode(supabase, device)
    : zip
      ? await getPostalCode(supabase, zip)
      : null;
  const origin: LatLng | null = device ?? (place ? { lat: place.lat, lng: place.lng } : null);
  const near = place?.city ? `${place.city}, ${place.region}` : (place?.code ?? null);
  /** The chosen place as link parameters, so it survives a change of radius or page. */
  const query = () => {
    const q = new URLSearchParams();
    if (device) {
      q.set('lat', String(device.lat));
      q.set('lng', String(device.lng));
    } else if (zip) q.set('zip', zip);
    return q;
  };
  return { zip: zip ?? null, origin, near, query };
}
