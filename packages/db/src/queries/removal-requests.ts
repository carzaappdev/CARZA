import type { TypedClient } from '../index';

/**
 * Requests to take down an intimate image: the open ones first, oldest at the top, then the closed ones,
 * latest first. Nobody but Carza's admins gets a row (RLS).
 */
export async function getRemovalRequests(client: TypedClient) {
  const { data, error } = await client
    .from('removal_requests')
    .select(
      `id, location, details, minor, for_someone_else, name, email, created_at, closed_at, taken_down,
        note`,
    )
    .order('closed_at', { ascending: false, nullsFirst: true })
    .order('created_at')
    .limit(200);
  if (error) throw error;
  return data;
}
export type RemovalRequest = Awaited<ReturnType<typeof getRemovalRequests>>[number];
