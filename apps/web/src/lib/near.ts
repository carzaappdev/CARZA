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

/** The viewer's own ZIP code: the last one picked on this device (the cookie), else their home's. */
async function ownZip(supabase: TypedClient, viewerId: string | null) {
  return (
    validZip((await cookies()).get(ZIP_COOKIE)?.value) ??
    (viewerId
      ? validZip(
          (
            await supabase
              .from('profile_private')
              .select('postal_code')
              .eq('user_id', viewerId)
              .maybeSingle()
          ).data?.postal_code ?? undefined,
        )
      : undefined)
  );
}

/**
 * The viewer's own place, for a screen that starts near them when its link names no place (the
 * Marketplace's cars). Null when Carza doesn't know one: the screen then lists everywhere.
 */
export async function ownPlace(supabase: TypedClient, viewerId: string | null) {
  const zip = await ownZip(supabase, viewerId);
  const place = zip ? await getPostalCode(supabase, zip) : null;
  if (!place) return null;
  return {
    origin: { lat: place.lat, lng: place.lng } satisfies LatLng,
    near: place.city ? `${place.city}, ${place.region}` : place.code,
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
    : (validZip(one(params.zip)) ?? (await ownZip(supabase, viewerId)));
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
