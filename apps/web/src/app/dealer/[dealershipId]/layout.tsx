import type { ReactNode } from 'react';
import { cookies } from 'next/headers';
import { meetsDealerRole } from '@carza/shared';
import { EnterDealerTools } from '@/components/dealer/enter-dealer-tools';
import { DealerSidebar } from '@/components/layout/dealer-sidebar';
import { MobileTabBar } from '@/components/layout/mobile-tab-bar';
import { requireDealerMember } from '@/lib/auth';
import { DEALER_DOOR_COOKIE } from '@/lib/route-guard';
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

  // Marketplace, Community and News keep the dealer login's tabs once this browser is marked as working
  // here. Only a Server Action can set the mark, so the page asks for it as it opens.
  const marked = (await cookies()).get(DEALER_DOOR_COOKIE)?.value === dealership.id;

  return (
    // A column on phones too, so a screen can fill the height (a message thread keeps its composer at the
    // bottom). Padded like the rest of the app, so nothing hides under the tabs.
    <div className="flex min-h-dvh flex-col pb-[calc(5rem+env(safe-area-inset-bottom))] md:flex-row md:pb-0">
      {marked ? null : <EnterDealerTools dealershipId={dealership.id} />}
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
      {/* The dealer login's tabs on phones: Dealer Tools, Marketplace, Community, News. */}
      <MobileTabBar creator={false} username={null} dealershipId={dealership.id} />
    </div>
  );
}
