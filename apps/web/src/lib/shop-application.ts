import 'server-only';
import type { User } from '@supabase/supabase-js';
import { getPostalCode, type TypedClient } from '@carza/db';
import { SERVICE_DRAFT_KEY, type ServiceApplication } from '@carza/shared';
import { savedDraft } from '@/lib/dealer-application';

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

/** The application saved on Create Service Account (see savedDraft). */
export const serviceDraft = (user: User) => savedDraft(user, SERVICE_DRAFT_KEY);
