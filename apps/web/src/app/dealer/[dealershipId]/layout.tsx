import type { ReactNode } from 'react';
import { meetsDealerRole } from '@carza/shared';
import { DealerSidebar } from '@/components/layout/dealer-sidebar';
import { requireDealerMember } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';

export default async function DealerLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ dealershipId: string }>;
}) {
  const { dealershipId } = await params;
  // Members of a dealership Carza has approved only; everyone else is sent back through the front door.
  // Every dealer action re-checks this, and RLS is the final guard.
  const { user, dealership, role } = await requireDealerMember(dealershipId);

  const supabase = await createClient();
  const { data: memberships } = await supabase
    .from('dealership_members')
    .select('dealerships ( id, name )')
    .eq('user_id', user.id);
  const options = (memberships ?? [])
    .flatMap((m) => (m.dealerships ? [m.dealerships] : []))
    .sort((a, b) => a.name.localeCompare(b.name));

  return (
    // A column on phones too, so a screen can fill the height (a message thread keeps its composer at the bottom).
    <div className="flex min-h-dvh flex-col md:flex-row">
      <DealerSidebar
        current={{ id: dealership.id, name: dealership.name }}
        options={options}
        manages={meetsDealerRole(role, 'admin')}
      />
      <main
        id="main"
        className="mx-auto flex w-full max-w-6xl min-w-0 flex-1 flex-col gap-6 px-4 pt-5 pb-10 sm:px-6 md:py-10"
      >
        {children}
      </main>
    </div>
  );
}
