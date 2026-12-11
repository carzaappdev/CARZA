import type { Metadata, Route } from 'next';
import Link from 'next/link';
import { getDealerPerformance } from '@carza/db';
import {
  dealerPerformance,
  formatPrice,
  formatRate,
  interestSummary,
  viewsByVehicle,
} from '@carza/shared';
import {
  Blank,
  DealerHeader,
  Kpi,
  KpiGrid,
  MetricPanel,
  SectionTitle,
  StatusBadge,
  backTo,
} from '@/components/dealer/ui';
import { requireDealerMember } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';

export const metadata: Metadata = { title: 'Performance' };

const count = new Intl.NumberFormat('en-US');

/**
 * Performance: what buyers did with this dealership's cars, and what sold where. Every figure is
 * counted from real activity (see dealer_listing_stats): nothing is estimated, and a rate with
 * nothing behind it yet shows a dash.
 */
export default async function PerformancePage({
  params,
}: {
  params: Promise<{ dealershipId: string }>;
}) {
  const { dealershipId } = await params;
  const { dealership, role } = await requireDealerMember(dealershipId);
  const cars = await getDealerPerformance(await createClient(), dealership.id);
  const p = dealerPerformance(cars);
  const { rows, untouched } = viewsByVehicle(cars);
  const at = (path: string) => `/dealer/${dealership.id}${path}` as Route;
  const rates: [string, string, string][] = [
    [
      'Views to inquiries',
      formatRate(p.inquiryRate),
      `${count.format(p.leads)} ${p.leads === 1 ? 'inquiry' : 'inquiries'} from ${count.format(p.views)} ${p.views === 1 ? 'view' : 'views'}`,
    ],
    [
      'Views to offers',
      formatRate(p.offerRate),
      `${count.format(p.offers)} ${p.offers === 1 ? 'offer' : 'offers'} from ${count.format(p.views)} ${p.views === 1 ? 'view' : 'views'}`,
    ],
    [
      'Listings sold',
      formatRate(p.sellThrough),
      `${count.format(p.sold)} of ${count.format(p.listed)} listed ${p.listed === 1 ? 'car' : 'cars'}`,
    ],
  ];

  return (
    <>
      <DealerHeader
        title="Performance"
        dealership={dealership}
        role={role}
        back={backTo.dashboard(dealership.id)}
      />

      <section className="flex flex-col gap-3">
        <SectionTitle title="Listing Performance" />
        <KpiGrid>
          <Kpi
            label="Total views"
            value={count.format(p.views)}
            sub={`${count.format(p.views30d)} in the last 30 days`}
          />
          <Kpi
            label="Recorded sales"
            value={p.sold}
            sub="CARZA + external"
            href={at('/inventory?tab=sold')}
          />
          <Kpi label="CARZA sales" value={p.soldOnCarza} sub="Sold on platform" />
          <Kpi label="External sales" value={p.soldElsewhere} sub="Sold elsewhere" />
        </KpiGrid>
        <MetricPanel>
          <div className="flex items-baseline justify-between gap-3">
            <span>Recorded sales value</span>
            <b className="font-display text-lg tracking-tight tabular-nums">
              {formatPrice(p.salesValueCents)}
            </b>
          </div>
          <p className="text-muted-foreground mt-1 text-xs">
            The sale prices your team recorded. CARZA doesn’t take payments or verify them.
          </p>
        </MetricPanel>
      </section>

      <section className="flex flex-col gap-3">
        <SectionTitle title="Buyer Interest" />
        <KpiGrid>
          <Kpi
            label="Active listings"
            value={p.active}
            sub="Currently published"
            href={at('/inventory')}
          />
          <Kpi
            label="Inquiries"
            value={count.format(p.leads)}
            sub="Buyers who wrote in"
            href={at('/leads')}
          />
          <Kpi
            label="Test drives"
            value={count.format(p.testDrives)}
            sub="Requested"
            href={at('/test-drives')}
          />
          <Kpi
            label="Offers"
            value={count.format(p.offers)}
            sub="Received"
            href={at('/activity')}
          />
        </KpiGrid>
        <dl className="bg-card divide-y rounded-[14px] border px-3.5">
          {rates.map(([label, value, basis]) => (
            <div
              key={label}
              className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 py-3"
            >
              <div className="min-w-0">
                <dt className="text-[13px] font-bold">{label}</dt>
                <dd className="text-muted-foreground mt-0.5 text-xs">{basis}</dd>
              </div>
              <dd className="font-display text-lg font-bold tracking-tight tabular-nums">
                {value}
              </dd>
            </div>
          ))}
        </dl>
      </section>

      <section className="flex flex-col gap-3">
        <SectionTitle title="Views by Vehicle" />
        {rows.length ? (
          <ul className="bg-card flex flex-col gap-4 rounded-[14px] border p-4">
            {rows.map((car) => (
              <li key={car.id} className="flex flex-col gap-1.5">
                <div className="flex items-start justify-between gap-3 text-sm">
                  <Link
                    href={at(`/inventory/${car.id}`)}
                    className="min-w-0 font-semibold break-words underline-offset-2 hover:underline"
                  >
                    {car.title}
                  </Link>
                  <b className="tabular-nums">{count.format(car.views)}</b>
                </div>
                <div
                  className="bg-muted h-2 overflow-hidden rounded-full"
                  role="img"
                  aria-label={`${count.format(car.views)} ${car.views === 1 ? 'view' : 'views'}`}
                >
                  <div
                    className="bg-foreground h-full rounded-full"
                    style={{ width: `${Math.round(car.share * 100)}%` }}
                  />
                </div>
                <div className="text-muted-foreground flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
                  <StatusBadge status={car.status} />
                  {car.stockNumber ? <span>Stock {car.stockNumber}</span> : null}
                  {interestSummary(car) ? <span>{interestSummary(car)}</span> : null}
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <Blank>No views yet. They’ll appear here as buyers open your listings.</Blank>
        )}
        <p className="text-muted-foreground text-xs">
          {untouched > 0
            ? `${count.format(untouched)} other listed ${untouched === 1 ? 'car has' : 'cars have'} no views or inquiries yet. `
            : ''}
          Views count signed-in CARZA members, once a day each. Your own team’s visits aren’t
          counted.
        </p>
      </section>
    </>
  );
}
