import type { Metadata, Route } from 'next';
import Link from 'next/link';
import { getDealershipLeads, getDealershipListings, getDealershipTestDrives } from '@carza/db';
import { PageHeader } from '@/components/layout/page-header';
import { Badge } from '@/components/ui/badge';
import { requireDealerMember } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';

export const metadata: Metadata = { title: 'Dealer dashboard' };

// The layout already checked membership; pages re-check because layouts and pages render in parallel
// and a page must never rely on its layout for authorization.
export default async function DealerDashboardPage({
  params,
}: {
  params: Promise<{ dealershipId: string }>;
}) {
  const { dealershipId } = await params;
  const { dealership, role } = await requireDealerMember(dealershipId);
  const supabase = await createClient();
  const [listings, leads, drives] = await Promise.all([
    getDealershipListings(supabase, dealership.id, { activeOnly: false }),
    getDealershipLeads(supabase, dealership.id),
    getDealershipTestDrives(supabase, dealership.id),
  ]);
  const at = (path: string) => `/dealer/${dealership.id}${path}` as Route;
  const stats = [
    {
      label: 'Cars for sale',
      value: listings.filter((l) => l.status === 'active').length,
      href: at('/inventory'),
    },
    { label: 'Unread leads', value: leads.filter((l) => l.unread).length, href: at('/leads') },
    {
      label: 'Test drives to confirm',
      value: drives.filter((d) => d.status === 'requested').length,
      href: at('/test-drives'),
    },
  ];
  return (
    <>
      <PageHeader
        title={dealership.name}
        action={
          <div className="flex gap-2">
            <Badge variant="outline" className="capitalize">
              {role}
            </Badge>
            <Badge
              variant={dealership.verification_status === 'verified' ? 'default' : 'warning'}
              className="capitalize"
            >
              {dealership.verification_status}
            </Badge>
          </div>
        }
      />
      {dealership.verification_status === 'verified' ? null : (
        <p className="bg-muted rounded-xl px-4 py-3 text-sm">
          Your dealership is {dealership.verification_status}. It becomes visible to buyers once
          Carza verifies it.
        </p>
      )}
      <ul className="grid gap-3 sm:grid-cols-3">
        {stats.map((s) => (
          <li key={s.label}>
            <Link
              href={s.href}
              className="bg-card hover:border-foreground/25 focus-visible:ring-ring/50 flex flex-col gap-1 rounded-2xl border p-4 outline-none focus-visible:ring-[3px]"
            >
              <span className="font-display text-3xl font-bold tabular-nums">{s.value}</span>
              <span className="text-muted-foreground text-sm">{s.label}</span>
            </Link>
          </li>
        ))}
      </ul>
    </>
  );
}
