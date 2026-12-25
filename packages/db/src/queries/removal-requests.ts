import type { TypedClient } from '../index';

/**
 * Requests to take down an intimate image: every open one, oldest first, and the last 50 that were
 * closed. Nobody but Carza's admins gets a row (RLS).
 */
export async function getRemovalRequests(client: TypedClient) {
  const requests = () =>
    client
      .from('removal_requests')
      .select(
        'id, location, details, minor, for_someone_else, name, email, created_at, taken_down, note',
      );
  const [open, closed] = await Promise.all([
    requests().is('closed_at', null).order('created_at'),
    requests().not('closed_at', 'is', null).order('closed_at', { ascending: false }).limit(50),
  ]);
  if (open.error) throw open.error;
  if (closed.error) throw closed.error;
  return { open: open.data, closed: closed.data };
}
export type RemovalRequests = Awaited<ReturnType<typeof getRemovalRequests>>;
