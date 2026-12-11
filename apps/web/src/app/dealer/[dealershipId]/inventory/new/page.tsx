import type { Metadata } from 'next';
import { DealerHeader, backTo } from '@/components/dealer/ui';
import { VehicleForm } from '@/components/dealer/vehicle-form';
import { requireDealerMember } from '@/lib/auth';
import { getCatalog } from '@/lib/catalog';

export const metadata: Metadata = { title: 'Add Vehicle' };

/** Add Vehicle: the car's details first; its photos go on the next screen, once it exists. */
export default async function AddVehiclePage({
  params,
}: {
  params: Promise<{ dealershipId: string }>;
}) {
  const { dealershipId } = await params;
  const { dealership, role } = await requireDealerMember(dealershipId);
  const { makes, models } = await getCatalog();
  return (
    <>
      <DealerHeader
        title="Add Vehicle"
        dealership={dealership}
        role={role}
        back={backTo.inventory(dealership.id)}
      />
      <p className="text-muted-foreground -mt-3 max-w-2xl text-sm">
        Add it to your inventory and it goes on the CARZA Marketplace straight away, or save it as a
        draft while you get the photos together.
      </p>
      <VehicleForm mode="add" dealershipId={dealership.id} catalog={{ makes, models }} />
    </>
  );
}
