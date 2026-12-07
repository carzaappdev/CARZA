'use server';

import { getPostalCode } from '@carza/db';
import { dealerApplicationSchema, fail, ok, type ActionResult } from '@carza/shared';
import { getUser } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';

/**
 * Applies for a dealership. The database function makes the applicant its owner and leaves it pending:
 * it is not public, and cannot be verified by its own members, until an admin reviews it.
 */
export async function applyForDealership(input: unknown): Promise<ActionResult<{ id: string }>> {
  const parsed = dealerApplicationSchema.safeParse(input);
  if (!parsed.success) {
    return fail('VALIDATION', parsed.error.issues[0]?.message ?? 'Check the form and try again.');
  }
  const user = await getUser();
  if (!user) return fail('UNAUTHENTICATED', 'Sign in first.');

  const supabase = await createClient();
  const place = await getPostalCode(supabase, parsed.data.postalCode);
  if (!place?.city || !place.region) {
    return fail('VALIDATION', 'We don’t recognise that ZIP code.');
  }
  const d = parsed.data;
  const { data, error } = await supabase.rpc('apply_for_dealership', {
    p_name: d.name,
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
    p_description: d.description,
  });
  if (error) {
    if (error.code === 'P0001') return fail('CONFLICT', error.message);
    if (error.code === 'CZ429')
      return fail('RATE_LIMITED', 'Too many applications. Try again later.');
    console.error('applyForDealership failed', { code: error.code, userId: user.id });
    return fail('INTERNAL', 'Couldn’t send your application. Try again.');
  }
  return ok({ id: String(data) });
}
