import type { Metadata, Route } from 'next';
import Link from 'next/link';
import { getDealerInventory, getOfferCounts } from '@carza/db';
import { INVENTORY_TABS, type InventoryTab } from '@carza/shared';
import { InventoryList } from '@/components/dealer/inventory-list';
import { DealerHeader, SectionTitle, backTo, dealerButton } from '@/components/dealer/ui';
import { requireDealerMember } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';

export const metadata: Metadata = { title: 'Inventory' };

/**
 * Manage Inventory: every car this dealership has added, on its tab (Active, Paused, Past / Sold, All),
 * with the views each has had and the sale for the ones that sold.
 */
export default async function InventoryPage({
  params,
  searchParams,
}: {
  params: Promise<{ dealershipId: string }>;
  searchParams: Promise<{ tab?: string | string[] }>;
}) {
  const { dealershipId } = await params;
  const { dealership, role } = await requireDealerMember(dealershipId);
  const { tab } = await searchParams;
  const supabase = await createClient();
  const [cars, offers] = await Promise.all([
    getDealerInventory(supabase, dealership.id),
    getOfferCounts(supabase, dealership.id),
  ]);
  const initialTab = INVENTORY_TABS.find((t) => t === tab) ?? ('active' satisfies InventoryTab);
  return (
    <>
      <DealerHeader
        title="Inventory"
        dealership={dealership}
        role={role}
        back={backTo.dashboard(dealership.id)}
      />
      <SectionTitle
        title="Manage Inventory"
        action={
          <Link
            href={`/dealer/${dealership.id}/inventory/new` as Route}
            className={dealerButton('dark')}
          >
            + Add Vehicle
          </Link>
        }
      />
      <InventoryList
        dealershipId={dealership.id}
        cars={cars}
        offers={Object.fromEntries(offers.live)}
        initialTab={initialTab}
      />
    </>
  );
}
