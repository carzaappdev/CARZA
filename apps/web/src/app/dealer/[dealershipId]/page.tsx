import type { Metadata, Route } from 'next';
import Link from 'next/link';
import {
  BuildingIcon,
  CalendarClockIcon,
  CarFrontIcon,
  ChartNoAxesColumnIcon,
  ClipboardListIcon,
  ExternalLinkIcon,
  MessageSquareIcon,
  MessagesSquareIcon,
  UsersIcon,
  WrenchIcon,
} from 'lucide-react';
import {
  getDealerInventory,
  getDealershipActivity,
  getDealershipLeads,
  getDealershipTestDrives,
  getOfferCounts,
  getServiceInquiries,
  getServiceShop,
  type TypedClient,
} from '@carza/db';
import {
  inventoryCounts,
  meetsDealerRole,
  parseOpeningHours,
  shopDashboardTitle,
} from '@carza/shared';
import { AccessNote } from '@/components/dealer/access';
import {
  ActivityFeed,
  DealerHeader,
  Kpi,
  KpiGrid,
  SectionTitle,
  ToolLink,
  dealerButton,
} from '@/components/dealer/ui';
import { getBusinessMembership, requireBusinessMember } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';

type Props = { params: Promise<{ dealershipId: string }> };

/** A dealership's dashboard keeps its name; a shop's is named for the company: "Tint Citi’s Dashboard". */
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const membership = await getBusinessMembership((await params).dealershipId);
  const shopOnly = membership !== null && membership.kinds.dealer !== 'verified';
  return {
    title: shopOnly ? shopDashboardTitle(membership.dealership.name) : 'Dealer Dashboard',
  };
}

const count = new Intl.NumberFormat('en-US');

type Business = { id: string; name: string; timezone: string };

/**
 * A business's dashboard: the tools Carza has approved it for. A dealership gets the approved Dealer
 * Dashboard; a service shop its listing and its messages, under its own company's name ("Tint Citi’s
 * Dashboard": the owner, 2026-12-11); a business with both gets both, as a dealership.
 *
 * The layout already checked membership; pages re-check because layouts and pages render in parallel
 * and a page must never rely on its layout for authorization. Each set of tools is only read, and only
 * shown, for a kind Carza has approved: the database gives nothing for the others anyway.
 */
export default async function BusinessDashboardPage({ params }: Props) {
  const { dealershipId } = await params;
  const { dealership, role, kinds, tools } = await requireBusinessMember(dealershipId);
  const supabase = await createClient();
  const dealer = kinds.dealer === 'verified';
  const service = kinds.service === 'verified';
  const manages = meetsDealerRole(role, 'admin');
  const at = (path: string) => `/dealer/${dealership.id}${path}` as Route;
  const activity = await getDealershipActivity(supabase, dealership.id, { limit: 3 });

  return (
    <>
      <DealerHeader
        title={dealer ? 'Dealer Dashboard' : shopDashboardTitle(dealership.name)}
        dealership={dealership}
        role={role}
        tools={tools}
        // The company's name is the title itself, so the line under it only gives the role.
        nameInTitle={!dealer}
      />
      <p className="text-muted-foreground -mt-3 text-sm">
        {dealer ? 'Your approved dealership workspace' : 'Your approved shop workspace'}
      </p>

      {dealer ? (
        <DealerTools supabase={supabase} dealership={dealership} manages={manages} />
      ) : null}
      {service ? (
        <ServiceTools
          supabase={supabase}
          dealership={dealership}
          // A dealership's dashboard already lists Team and Settings under Dealer Tools.
          manages={manages && !dealer}
        />
      ) : null}

      <section className="flex flex-col gap-3">
        <SectionTitle
          title="Latest Activity"
          action={
            dealer ? (
              <Link href={at('/activity')} className={dealerButton('text')}>
                View All
              </Link>
            ) : null
          }
        />
        <ActivityFeed
          entries={activity}
          empty={
            dealer
              ? 'Nothing has happened yet. Add your first vehicle.'
              : 'Nothing has happened yet.'
          }
          timeZone={dealership.timezone}
        />
      </section>
    </>
  );
}

/** The approved Dealer Dashboard: the four numbers and the list of dealer tools. */
async function DealerTools({
  supabase,
  dealership,
  manages,
}: {
  supabase: TypedClient;
  dealership: Business;
  manages: boolean;
}) {
  const [inventory, leads, drives, offers] = await Promise.all([
    getDealerInventory(supabase, dealership.id),
    getDealershipLeads(supabase, dealership.id),
    getDealershipTestDrives(supabase, dealership.id),
    getOfferCounts(supabase, dealership.id),
  ]);
  const at = (path: string) => `/dealer/${dealership.id}${path}` as Route;
  const counts = inventoryCounts(inventory);
  const views = inventory.reduce((sum, car) => sum + car.views, 0);
  const unreadLeads = leads.filter((l) => l.unread).length;
  const toConfirm = drives.filter((d) => d.status === 'requested').length;

  return (
    <>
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
          {manages ? (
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
    </>
  );
}

/**
 * An approved service shop's tools: where its listing stands, who has written, and the way to each.
 * `manages` adds Team and Settings (for a shop's owner and admins, when no dealership lists them).
 */
async function ServiceTools({
  supabase,
  dealership,
  manages,
}: {
  supabase: TypedClient;
  dealership: Business;
  manages: boolean;
}) {
  const [shop, inquiries] = await Promise.all([
    getServiceShop(supabase, dealership.id),
    getServiceInquiries(supabase, dealership.id),
  ]);
  if (!shop) return null;
  const at = (path: string) => `/dealer/${dealership.id}${path}` as Route;
  const unread = inquiries.filter((i) => i.unread).length;
  const unanswered = inquiries.filter((i) => i.unanswered).length;

  return (
    <>
      <KpiGrid>
        <Kpi
          label="Listing"
          value={shop.paused ? 'Paused' : 'Live'}
          sub={shop.paused ? 'Hidden from Services' : 'Showing in Services'}
          href={at('/service')}
        />
        <Kpi
          label="Unread messages"
          value={unread}
          sub="Waiting to be read"
          href={at('/service/messages')}
        />
        <Kpi
          label="Not answered yet"
          value={unanswered}
          sub="Members waiting for a reply"
          href={at('/service/messages')}
        />
        <Kpi
          label="Conversations"
          value={count.format(inquiries.length)}
          sub="Members who wrote to you"
          href={at('/service/messages')}
        />
      </KpiGrid>

      {parseOpeningHours(shop.opening_hours) ? null : (
        <AccessNote>
          Your listing has no opening hours yet.{' '}
          <Link href={at('/service')} className="font-semibold underline underline-offset-4">
            Add them
          </Link>{' '}
          so members know when to call.
        </AccessNote>
      )}

      <section className="flex flex-col gap-3">
        <SectionTitle title="Service Tools" />
        <ul className="grid gap-2.5 lg:grid-cols-2">
          <ToolLink
            href={at('/service')}
            Icon={WrenchIcon}
            title="Service Listing"
            description="Your services, hours, phone and address, and pausing your listing."
          />
          <ToolLink
            href={at('/service/messages')}
            Icon={MessagesSquareIcon}
            title="Messages"
            description="Answer members who wrote to your shop."
            badge={unread}
          />
          {shop.paused ? null : (
            <ToolLink
              href={`/parts/services/shop/${shop.slug}` as Route}
              Icon={ExternalLinkIcon}
              title="View Your Listing"
              description="See your shop as members see it in Services."
            />
          )}
          {manages ? (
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
                title="Business Settings"
                description="Logo, cover image, website and business contact details."
              />
            </>
          ) : null}
        </ul>
      </section>
    </>
  );
}
