import type { TypedClient } from '../index';

/** Who is suspended now, newest first, or only `userId`. Nobody but Carza's admins gets a row (RLS). */
export async function getSuspensions(client: TypedClient, userId?: string) {
  const current = client
    .from('suspensions')
    .select(
      `reason, created_at, member:profiles!suspensions_user_id_fkey ( username ),
        by:profiles!suspensions_suspended_by_fkey ( username )`,
    )
    .is('lifted_at', null)
    .order('created_at', { ascending: false });
  const { data, error } = await (userId ? current.eq('user_id', userId) : current);
  if (error) throw error;
  return data;
}
export type Suspension = Awaited<ReturnType<typeof getSuspensions>>[number];
