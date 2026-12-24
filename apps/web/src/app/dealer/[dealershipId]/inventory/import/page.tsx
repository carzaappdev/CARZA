import type { Metadata } from 'next';
import { getDealerInventory } from '@carza/db';
import { ImportCars } from '@/components/dealer/import-cars';
import { DealerHeader, backTo } from '@/components/dealer/ui';
import { requireDealerMember } from '@/lib/auth';
import { getCatalog } from '@/lib/catalog';
import { createClient } from '@/lib/supabase/server';

export const metadata: Metadata = { title: 'Import Cars' };

/** Import Cars: a list from a spreadsheet or a dealer system, checked row by row, added as drafts. */
export default async function ImportCarsPage({
  params,
}: {
  params: Promise<{ dealershipId: string }>;
}) {
  const { dealershipId } = await params;
  const { dealership, role } = await requireDealerMember(dealershipId);
  const [{ makes, models }, inventory] = await Promise.all([
    getCatalog(),
    getDealerInventory(await createClient(), dealership.id),
  ]);
  return (
    <>
      <DealerHeader
        title="Import Cars"
        dealership={dealership}
        role={role}
        back={backTo.inventory(dealership.id)}
      />
      <ImportCars
        dealershipId={dealership.id}
        catalog={{ makes, models }}
        stockNumbers={inventory.flatMap((car) => car.stockNumber ?? [])}
      />
    </>
  );
}
