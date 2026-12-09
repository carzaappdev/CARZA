import type { Metadata } from 'next';
import { getDealershipActivity, getDealershipOffers } from '@carza/db';
import { isLiveOffer } from '@carza/shared';
import { OfferCard } from '@/components/dealer/offer-card';
import { ActivityFeed, Blank, DealerHeader, SectionTitle, backTo } from '@/components/dealer/ui';
import { requireDealerMember } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';

export const metadata: Metadata = { title: 'Listing Activity' };

/**
 * Buyer offers on this dealership's cars, and what happened at the dealership, newest first, straight
 * from the audit log. RLS decides what each reader sees: staff get cars, leads, offers and sales;
 * admins and the owner also get team and settings changes.
 */
export default async function DealerActivityPage({
  params,
}: {
  params: Promise<{ dealershipId: string }>;
}) {
  const { dealershipId } = await params;
  const { dealership, role } = await requireDealerMember(dealershipId);
  const supabase = await createClient();
  const [offers, activity] = await Promise.all([
    getDealershipOffers(supabase, dealership.id),
    getDealershipActivity(supabase, dealership.id, { limit: 100 }),
  ]);
  const live = offers.filter((o) => isLiveOffer(o.status));
  const past = offers.filter((o) => !isLiveOffer(o.status));
  const open = live.filter((o) => o.status === 'open').length;
  return (
    <>
      <DealerHeader
        title="Listing Activity"
        dealership={dealership}
        role={role}
        back={backTo.dashboard(dealership.id)}
      />
      <section id="offers" className="flex scroll-mt-20 flex-col gap-3">
        <SectionTitle
          title="Buyer Offers"
          action={
            <span className="bg-foreground text-background rounded-full px-2 py-1 text-[10px] leading-none font-bold tabular-nums">
              {open} open
            </span>
          }
        />
        {live.length ? (
          <ul className="grid gap-2.5 lg:grid-cols-2">
            {live.map((offer) => (
              <OfferCard
                key={offer.id}
                offer={offer}
                dealershipId={dealership.id}
                timeZone={dealership.timezone}
              />
            ))}
          </ul>
        ) : (
          <Blank>No open offers right now.</Blank>
        )}
      </section>
      {past.length ? (
        <section className="flex flex-col gap-3">
          <SectionTitle title="Offer History" />
          <ul className="grid gap-2.5 lg:grid-cols-2">
            {past.map((offer) => (
              <OfferCard
                key={offer.id}
                offer={offer}
                dealershipId={dealership.id}
                timeZone={dealership.timezone}
              />
            ))}
          </ul>
        </section>
      ) : null}
      <section className="flex flex-col gap-3">
        <SectionTitle title="Activity History" />
        <ActivityFeed
          entries={activity}
          empty="Nothing has happened yet."
          timeZone={dealership.timezone}
        />
      </section>
    </>
  );
}
