import type { Route } from 'next';
import type { User } from '@supabase/supabase-js';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { ChevronRightIcon } from 'lucide-react';
import { getMyBusinesses } from '@carza/db';
import { businessDestination } from '@carza/shared';
import { AccessKicker } from '@/components/dealer/access';
import { FinishApplication } from '@/components/dealer/finish-application';
import { requireUser } from '@/lib/auth';
import { BUSINESS_DOORS } from '@/lib/business-doors';
import { dealerDraft } from '@/lib/dealer-application';
import { shopDraft } from '@/lib/shop-application';
import { createClient } from '@/lib/supabase/server';

/** The application a new account saved for itself at each door, waiting to be sent. */
const DRAFTS = {
  dealer: dealerDraft,
  service: (user: User) => shopDraft(user, 'service'),
  parts: (user: User) => shopDraft(user, 'parts'),
} as const;

/**
 * A business front door (Dealer, Service or Parts), for someone who is signed in. Where they go is worked out
 * here, on the server, from their memberships and where each business stands with Carza for this
 * door's kind (see businessDestination). Nothing they typed or chose decides it, and there is no role
 * to pick: a member of exactly one approved business goes to its dashboard, and everyone else is told
 * where they stand.
 */
export async function BusinessEntry({
  door,
  searchParams,
}: {
  door: keyof typeof DRAFTS;
  searchParams: Promise<{ welcome?: string | string[] }>;
}) {
  const { area, name, business } = BUSINESS_DOORS[door];
  const user = await requireUser(area, `${area}/login`);
  const businesses = await getMyBusinesses(await createClient(), user.id);
  const destination = businessDestination(businesses, door, DRAFTS[door](user) !== null);
  // Straight after logging in, the dashboard is reached through the welcome.
  const justLoggedIn = (await searchParams).welcome === '1';
  const open = (dealershipId: string) =>
    (justLoggedIn ? `/dealer/welcome?d=${dealershipId}` : `/dealer/${dealershipId}`) as Route;

  switch (destination.kind) {
    case 'dashboard':
      redirect(open(destination.dealershipId));
    case 'finish':
      return <FinishApplication door={door} />;
    case 'application':
    case 'unavailable':
      redirect(`${area}/application` as Route);
    case 'join':
      redirect(`${area}/join` as Route);
  }

  // Several approved businesses (a dealer group, a shop with branches): choose which one to open.
  // Their role in each is shown, not chosen.
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-3">
        <AccessKicker>{`Carza / ${name} tools`}</AccessKicker>
        <h1 className="font-display text-3xl leading-tight font-extrabold tracking-tight">
          Choose a {business}
        </h1>
        <p className="text-muted-foreground text-[15px]">
          You belong to more than one approved {business}.
        </p>
      </div>
      <ul className="divide-y rounded-2xl border">
        {destination.dealerships.map((d) => (
          <li key={d.dealershipId}>
            <Link
              href={open(d.dealershipId)}
              className="hover:bg-accent focus-visible:ring-ring/50 flex min-h-16 items-center gap-3 px-4 outline-none focus-visible:ring-[3px] focus-visible:ring-inset"
            >
              <span className="min-w-0 flex-1">
                <span className="block truncate font-semibold">{d.name}</span>
                <span className="text-muted-foreground block text-sm capitalize">{d.role}</span>
              </span>
              <ChevronRightIcon className="text-muted-foreground size-4" aria-hidden />
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
