import 'server-only';
import type { User } from '@supabase/supabase-js';
import { getPostalCode, type TypedClient } from '@carza/db';
import {
  PARTS_DRAFT_KEY,
  SERVICE_DRAFT_KEY,
  type PartsApplication,
  type ServiceApplication,
} from '@carza/shared';
import { savedDraft } from '@/lib/dealer-application';

/** What every shop application says about the business itself, as the database functions take it. */
const businessArgs = (d: ServiceApplication | PartsApplication) => ({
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
  p_description: d.description,
});

/** Whether we know this ZIP code well enough to place a shop by it. */
const knownZip = async (supabase: TypedClient, postalCode: string) => {
  const place = await getPostalCode(supabase, postalCode);
  return Boolean(place?.city && place.region);
};

/**
 * A service shop's application as the database functions take it. Null when the ZIP code isn't one we
 * know. The business's own address, phone and email stay private; the listing takes the same phone,
 * the same ZIP code (so it is placed where the business is) and the street address only if the shop
 * said to show it.
 */
export async function serviceApplicationArgs(supabase: TypedClient, d: ServiceApplication) {
  if (!(await knownZip(supabase, d.postalCode))) return null;
  return {
    ...businessArgs(d),
    p_website: d.website,
    p_categories: d.categories,
    p_shop_phone: d.phone,
    p_shop_address_line1: d.showAddress ? d.addressLine1 : undefined,
    p_shop_address_line2: d.showAddress ? d.addressLine2 : undefined,
  };
}

/**
 * A parts business's application as the database functions take it. Null when the ZIP code isn't one
 * we know. The shop page is based where the business is (the same ZIP code) and shows the phone
 * number only if the business said to.
 */
export async function partsApplicationArgs(supabase: TypedClient, d: PartsApplication) {
  if (!(await knownZip(supabase, d.postalCode))) return null;
  return {
    ...businessArgs(d),
    p_website: d.website,
    p_categories: d.categories,
    p_shop_phone: d.showPhone ? d.phone : undefined,
  };
}

const DRAFT_KEYS = { service: SERVICE_DRAFT_KEY, parts: PARTS_DRAFT_KEY } as const;

/** The application saved on Create Service Account or Create Parts Account (see savedDraft). */
export const shopDraft = (user: User, kind: keyof typeof DRAFT_KEYS) =>
  savedDraft(user, DRAFT_KEYS[kind]);
