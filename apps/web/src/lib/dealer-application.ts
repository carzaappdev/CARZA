import 'server-only';
import type { User } from '@supabase/supabase-js';
import { getPostalCode, type TypedClient } from '@carza/db';
import { DEALER_DRAFT_KEY, type DealerApplication } from '@carza/shared';

/** The application as the database functions take it. Null when the ZIP code isn't one we know. */
export async function applicationArgs(supabase: TypedClient, d: DealerApplication) {
  const place = await getPostalCode(supabase, d.postalCode);
  if (!place?.city || !place.region) return null;
  return {
    p_legal_name: d.legalName,
    p_name: d.publicName,
    p_license_state: d.licenseState,
    p_license_number: d.licenseNumber,
    p_lot_size: d.lotSize,
    p_representative_name: d.representativeName,
    p_representative_title: d.representativeTitle,
    p_address_line1: d.addressLine1,
    p_address_line2: d.addressLine2,
    p_city: place.city,
    p_region: place.region,
    p_postal_code: d.postalCode,
    p_lat: place.lat,
    p_lng: place.lng,
    p_timezone: d.timezone,
    p_phone: d.phone,
    p_email: d.email,
    p_website: d.website,
  };
}

/**
 * The application a new account saved for itself on Create Dealer Account, or null. It lives in the
 * account's own metadata, which the account can edit, so it is only ever a draft: it is validated in
 * full before anything is submitted, and the database checks the rest.
 */
export function dealerDraft(user: User): Record<string, string> | null {
  const draft: unknown = user.user_metadata?.[DEALER_DRAFT_KEY];
  if (!draft || typeof draft !== 'object' || Array.isArray(draft)) return null;
  const entries = Object.entries(draft).filter(
    (entry): entry is [string, string] => typeof entry[1] === 'string',
  );
  return entries.length ? Object.fromEntries(entries) : null;
}
