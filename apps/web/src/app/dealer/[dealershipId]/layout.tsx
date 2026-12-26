import type { ReactNode } from 'react';
import { meetsDealerRole } from '@carza/shared';
import { EnterDealerTools } from '@/components/dealer/enter-dealer-tools';
import { AgreeToTerms } from '@/components/legal/agree-to-terms';
import { DealerSidebar } from '@/components/layout/dealer-sidebar';
import { PhoneDealershipSwitcher } from '@/components/layout/dealership-switcher';
import { MobileTabBar } from '@/components/layout/mobile-tab-bar';
import { requireBusinessMember } from '@/lib/auth';
import { markedDealershipId } from '@/lib/dealer-door';
import { createClient } from '@/lib/supabase/server';
import { getViewer } from '@/lib/viewer';

export default async function DealerLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ dealershipId: string }>;
}) {
  const { dealershipId } = await params;
  // Members of a business Carza has approved (as a dealer, a service shop, or both) only; everyone else
  // is sent back through a front door. Each screen asks for the kind it belongs to, every action
  // re-checks, and RLS is the final guard.
  const { user, dealership, role, approved, tools } = await requireBusinessMember(dealershipId);

  const supabase = await createClient();
  const [{ data: memberships }, viewer] = await Promise.all([
    supabase.from('dealership_members').select('dealerships ( id, name )').eq('user_id', user.id),
    getViewer(),
  ]);
  const options = (memberships ?? [])
    .flatMap((m) => (m.dealerships ? [m.dealerships] : []))
    .sort((a, b) => a.name.localeCompare(b.name));

  // Marketplace and Community keep this login's tabs once this browser is marked as working
  // here. Only a Server Action can set the mark, so the page asks for it as it opens.
  const marked = (await markedDealershipId()) === dealership.id;
  const current = { id: dealership.id, name: dealership.name };

  return (
    // A column on phones too, so a screen can fill the height (a message thread keeps its composer at the
    // bottom). Padded like the rest of the app, so nothing hides under the tabs.
    <div className="flex min-h-dvh flex-col pb-[calc(5rem+env(safe-area-inset-bottom))] md:flex-row md:pb-0">
      {marked ? null : <EnterDealerTools dealershipId={dealership.id} />}
      <DealerSidebar
        current={current}
        options={options}
        manages={meetsDealerRole(role, 'admin')}
        kinds={approved}
        tools={tools}
      />
      <main
        id="main"
        className="mx-auto flex w-full max-w-6xl min-w-0 flex-1 flex-col gap-6 px-4 pt-5 pb-10 sm:px-6 md:py-10"
      >
        <PhoneDealershipSwitcher current={current} options={options} />
        {children}
      </main>
      {/* This login's tabs on phones: its own tools, then Marketplace and Community. */}
      <MobileTabBar username={null} business={{ id: dealership.id, tools }} />
      {viewer?.agreed === false ? <AgreeToTerms userId={viewer.id} /> : null}
    </div>
  );
}
