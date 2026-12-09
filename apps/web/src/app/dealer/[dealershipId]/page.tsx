import type { Metadata, Route } from 'next';
import Link from 'next/link';
import {
  BuildingIcon,
  CalendarClockIcon,
  CarFrontIcon,
  ChartNoAxesColumnIcon,
  ClipboardListIcon,
  MessageSquareIcon,
  UsersIcon,
} from 'lucide-react';
import {
  getDealerInventory,
  getDealershipActivity,
  getDealershipLeads,
  getDealershipTestDrives,
  getOfferCounts,
} from '@carza/db';
import { inventoryCounts, meetsDealerRole } from '@carza/shared';
import {
  ActivityFeed,
  DealerHeader,
  Kpi,
  KpiGrid,
  SectionTitle,
  ToolLink,
  dealerButton,
} from '@/components/dealer/ui';
import { requireDealerMember } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';

export const metadata: Metadata = { title: 'Dealer Dashboard' };

const count = new Intl.NumberFormat('en-US');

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
  const [inventory, leads, drives, offers, activity] = await Promise.all([
    getDealerInventory(supabase, dealership.id),
    getDealershipLeads(supabase, dealership.id),
    getDealershipTestDrives(supabase, dealership.id),
    getOfferCounts(supabase, dealership.id),
    getDealershipActivity(supabase, dealership.id, { limit: 3 }),
  ]);
  const at = (path: string) => `/dealer/${dealership.id}${path}` as Route;
  const counts = inventoryCounts(inventory);
  const views = inventory.reduce((sum, car) => sum + car.views, 0);
  const unreadLeads = leads.filter((l) => l.unread).length;
  const toConfirm = drives.filter((d) => d.status === 'requested').length;

  return (
    <>
      <DealerHeader title="Dealer Dashboard" dealership={dealership} role={role} />
      <p className="text-muted-foreground -mt-3 text-sm">Your approved dealership workspace</p>

      <KpiGrid>
        <Kpi
          label="Active listings"
          value={counts.active}
          sub="Currently published"
          href={at('/inventory')}
        />
        <Kpi
          label="Open offers"
          value={offers.open}
          sub="Awaiting response"
          href={at('/activity')}
        />
        <Kpi
          label="Total views"
          value={count.format(views)}
          sub="All your listings"
          href={at('/performance')}
        />
        <Kpi
          label="Past sales"
          value={counts.sold}
          sub="Recorded sold"
          href={at('/inventory?tab=sold')}
        />
      </KpiGrid>

      <section className="flex flex-col gap-3">
        <SectionTitle
          title="Dealer Tools"
          action={
            <Link href={at('/inventory/new')} className={dealerButton('dark')}>
              + Add Vehicle
            </Link>
          }
        />
        <ul className="grid gap-2.5 lg:grid-cols-2">
          <ToolLink
            href={at('/inventory')}
            Icon={CarFrontIcon}
            title="Manage Inventory"
            description="Add, edit, pause, relist, and mark vehicles sold."
          />
          <ToolLink
            href={at('/leads')}
            Icon={MessageSquareIcon}
            title="Leads & Messages"
            description="Answer buyers who asked about your cars."
            badge={unreadLeads}
          />
          <ToolLink
            href={at('/test-drives')}
            Icon={CalendarClockIcon}
            title="Test Drives"
            description="Confirm or decline test drive requests."
            badge={toConfirm}
          />
          <ToolLink
            href={at('/activity')}
            Icon={ClipboardListIcon}
            title="Listing Activity & Offers"
            description="Answer buyer offers and see what happened to your cars."
            badge={offers.open}
          />
          <ToolLink
            href={at('/performance')}
            Icon={ChartNoAxesColumnIcon}
            title="Performance"
            description="Views, inquiries, offers and sales, car by car."
          />
          {meetsDealerRole(role, 'admin') ? (
            <>
              <ToolLink
                href={at('/team')}
                Icon={UsersIcon}
                title="Team"
                description="Invite staff and set what they can do."
              />
              <ToolLink
                href={at('/settings')}
                Icon={BuildingIcon}
                title="Dealership Settings"
                description="Hours, contact details, address and photos."
              />
            </>
          ) : null}
        </ul>
      </section>

      <section className="flex flex-col gap-3">
        <SectionTitle
          title="Latest Activity"
          action={
            <Link href={at('/activity')} className={dealerButton('text')}>
              View All
            </Link>
          }
        />
        <ActivityFeed
          entries={activity}
          empty="Nothing has happened yet. Add your first vehicle."
          timeZone={dealership.timezone}
        />
      </section>
    </>
  );
}
