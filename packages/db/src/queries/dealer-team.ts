import type { TypedClient } from '../index';
import { getBusinessEmail } from './dealers';

/**
 * Invitations that haven't been used, newest first (expired ones included, so they can be cleared or
 * sent again). RLS: the dealership's owner and admins only. The link itself is never stored.
 */
export async function getDealershipInvitations(client: TypedClient, dealershipId: string) {
  const { data, error } = await client
    .from('dealership_invitations')
    .select('id, email, role, expires_at, accepted_at, created_at')
    .eq('dealership_id', dealershipId)
    .is('accepted_at', null)
    .order('created_at', { ascending: false })
    .limit(100);
  if (error) throw error;
  return data.map((i) => ({
    id: i.id,
    email: i.email,
    role: i.role,
    expiresAt: i.expires_at,
    acceptedAt: i.accepted_at,
    createdAt: i.created_at,
  }));
}

/** What the settings screen edits. RLS: verified dealerships are public; others only to their members. */
export async function getDealershipSettings(client: TypedClient, dealershipId: string) {
  const [{ data, error }, email] = await Promise.all([
    client
      .from('dealerships')
      .select(
        `id, slug, name, description, phone, website, website_reviewed_at, address_line1,
        address_line2, city, region, postal_code, timezone, logo_path, cover_path, opening_hours`,
      )
      .eq('id', dealershipId)
      .maybeSingle(),
    getBusinessEmail(client, dealershipId),
  ]);
  if (error) throw error;
  return data && { ...data, email };
}
