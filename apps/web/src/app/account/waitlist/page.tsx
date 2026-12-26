import type { Metadata } from 'next';
import { DownloadIcon, UsersIcon } from 'lucide-react';
import { EmptyState } from '@/components/feedback/empty-state';
import { PageHeader } from '@/components/layout/page-header';
import { Button } from '@/components/ui/button';
import { requireAdmin } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';

export const metadata: Metadata = { title: 'Waitlist' };

const SHOWN = 500;

/** Admin view of the founding member waitlist, newest first, with a CSV download of everyone. */
export default async function WaitlistPage() {
  await requireAdmin('/account/waitlist');
  const supabase = await createClient();
  // RLS lets only admins read these rows.
  const { data: signups, count } = await supabase
    .from('waitlist_signups')
    .select('id, email, first_name, source, created_at', { count: 'exact' })
    .order('created_at', { ascending: false })
    .limit(SHOWN);
  const total = count ?? signups?.length ?? 0;

  return (
    <>
      <PageHeader
        title="Waitlist"
        description={`${total.toLocaleString('en-US')} founding member signup${total === 1 ? '' : 's'}${total > SHOWN ? `, newest ${SHOWN} shown` : ''}.`}
        action={
          total ? (
            <Button asChild variant="outline">
              {/* A file download, not a page: a plain link so Next doesn't try to prefetch it. */}
              <a href="/account/waitlist/export" download>
                <DownloadIcon /> Download CSV
              </a>
            </Button>
          ) : null
        }
      />
      {signups?.length ? (
        <div className="overflow-x-auto rounded-2xl border">
          <table className="w-full text-left text-sm">
            <thead className="text-muted-foreground border-b text-xs tracking-wide uppercase">
              <tr>
                <th scope="col" className="px-4 py-3 font-semibold">
                  Email
                </th>
                <th scope="col" className="px-4 py-3 font-semibold">
                  First name
                </th>
                <th scope="col" className="px-4 py-3 font-semibold whitespace-nowrap">
                  Joined
                </th>
              </tr>
            </thead>
            <tbody>
              {signups.map((s) => (
                <tr key={s.id} className="border-b last:border-0">
                  <td className="px-4 py-3 break-all">{s.email}</td>
                  <td className="px-4 py-3">{s.first_name ?? ''}</td>
                  <td className="text-muted-foreground px-4 py-3 whitespace-nowrap">
                    {new Date(s.created_at).toLocaleDateString('en-US', {
                      month: 'short',
                      day: 'numeric',
                      year: 'numeric',
                    })}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <EmptyState
          Icon={UsersIcon}
          title="No signups yet"
          body="People who join from the Coming Soon screen show up here."
        />
      )}
    </>
  );
}
