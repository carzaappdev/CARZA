import 'server-only';
import type { User } from '@supabase/supabase-js';
import { getPostalCode, type TypedClient } from '@carza/db';
import { SERVICE_DRAFT_KEY, type ServiceApplication } from '@carza/shared';

/**
 * A service shop's application as the database functions take it. Null when the ZIP code isn't one we
 * know. The business's own address, phone and email stay private; the listing takes the same phone,
 * the same ZIP code (so it is placed where the business is) and the street address only if the shop
 * said to show it.
 */
export async function serviceApplicationArgs(supabase: TypedClient, d: ServiceApplication) {
  const place = await getPostalCode(supabase, d.postalCode);
  if (!place?.city || !place.region) return null;
  return {
    p_name: d.publicName ?? '',
    p_legal_name: d.legalName,
    p_registration_state: d.registrationState,
    p_registration_number: d.registrationNumber,
    p_representative_name: d.representativeName,
    p_representative_title: d.representativeTitle,
    p_address_line1: d.addressLine1,
    p_address_line2: d.addressLine2,
    p_postal_code: d.postalCode,
    p_timezone: d.timezone,
    p_phone: d.phone,
    p_email: d.email,
    p_website: d.website,
    p_categories: d.categories,
    p_description: d.description,
    p_shop_phone: d.phone,
    p_shop_address_line1: d.showAddress ? d.addressLine1 : undefined,
    p_shop_address_line2: d.showAddress ? d.addressLine2 : undefined,
  };
}

/**
 * The application a new account saved for itself on Create Service Account, or null. It lives in the
 * account's own metadata, which the account can edit, so it is only ever a draft: it is validated in
 * full before anything is submitted, and the database checks the rest.
 */
export function serviceDraft(user: User): Record<string, string> | null {
  const draft: unknown = user.user_metadata?.[SERVICE_DRAFT_KEY];
  if (!draft || typeof draft !== 'object' || Array.isArray(draft)) return null;
  const entries = Object.entries(draft).filter(
    (entry): entry is [string, string] => typeof entry[1] === 'string',
  );
  return entries.length ? Object.fromEntries(entries) : null;
}
