import type { Metadata, Route } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { ChevronRightIcon } from 'lucide-react';
import { getMyDealerships } from '@carza/db';
import { dealerDestination } from '@carza/shared';
import { AccessKicker } from '@/components/dealer/access';
import { FinishApplication } from '@/components/dealer/finish-application';
import { requireUser } from '@/lib/auth';
import { dealerDraft } from '@/lib/dealer-application';
import { createClient } from '@/lib/supabase/server';

export const metadata: Metadata = { title: 'Dealer Tools' };

/**
 * The dealer front door, for someone who is signed in. Where they go is worked out here, on the server,
 * from their memberships and each dealership's standing with Carza (see dealerDestination). Nothing
 * they typed or chose decides it, and there is no role to pick: a member of exactly one approved
 * dealership goes to its dashboard, and everyone else is told where they stand.
 */
export default async function DealerEntryPage({
  searchParams,
}: {
  searchParams: Promise<{ welcome?: string | string[] }>;
}) {
  const user = await requireUser('/dealer', '/dealer/login');
  const memberships = await getMyDealerships(await createClient(), user.id);
  const destination = dealerDestination(memberships, dealerDraft(user) !== null);
  // Straight after logging in, the dashboard is reached through the welcome.
  const justLoggedIn = (await searchParams).welcome === '1';
  const open = (dealershipId: string) =>
    (justLoggedIn ? `/dealer/welcome?d=${dealershipId}` : `/dealer/${dealershipId}`) as Route;

  switch (destination.kind) {
    case 'dashboard':
      redirect(open(destination.dealershipId));
    case 'finish':
      return <FinishApplication />;
    case 'application':
    case 'unavailable':
      redirect('/dealer/application');
    case 'join':
      redirect('/dealer/join');
  }

  // Several approved dealerships (a dealer group): choose which one to open. Their role in each is
  // shown, not chosen.
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-3">
        <AccessKicker>Carza / Dealer tools</AccessKicker>
        <h1 className="font-display text-3xl leading-tight font-extrabold tracking-tight">
          Choose a dealership
        </h1>
        <p className="text-muted-foreground text-[15px]">
          You belong to more than one approved dealership.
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
