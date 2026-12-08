import type { Metadata, Route } from 'next';
import { redirect } from 'next/navigation';
import { DealerWelcome } from '@/components/dealer/welcome';
import { requireDealerMember } from '@/lib/auth';

export const metadata: Metadata = { title: 'Welcome' };

/**
 * Dealer Login → verified dealer identity → Welcome [dealership] → Dealer Dashboard.
 * `d` is only a request: requireDealerMember checks, on the server, that this person is a member of
 * that dealership and that Carza has approved it. Anything else goes back through the front door.
 */
export default async function DealerWelcomePage({
  searchParams,
}: {
  searchParams: Promise<{ d?: string | string[] }>;
}) {
  const { d } = await searchParams;
  if (typeof d !== 'string') redirect('/dealer');
  const { dealership } = await requireDealerMember(d);
  return <DealerWelcome name={dealership.name} href={`/dealer/${dealership.id}` as Route} />;
}
