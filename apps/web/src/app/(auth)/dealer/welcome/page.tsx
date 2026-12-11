import type { Metadata, Route } from 'next';
import { redirect } from 'next/navigation';
import { leadingKind } from '@carza/shared';
import { DealerWelcome } from '@/components/dealer/welcome';
import { requireBusinessMember } from '@/lib/auth';
import { BUSINESS_DOORS } from '@/lib/business-doors';

export const metadata: Metadata = { title: 'Welcome' };

/**
 * A business login → verified identity → Welcome [business] → its dashboard.
 * `d` is only a request: requireBusinessMember checks, on the server, that this person is a member of
 * that business and that Carza has approved it for something. Anything else goes back through a front
 * door.
 */
export default async function BusinessWelcomePage({
  searchParams,
}: {
  searchParams: Promise<{ d?: string | string[] }>;
}) {
  const { d } = await searchParams;
  if (typeof d !== 'string') redirect('/dealer');
  const { dealership, approved } = await requireBusinessMember(d);
  const kind = leadingKind(approved);
  return (
    <DealerWelcome
      name={dealership.name}
      experience={`${kind ? BUSINESS_DOORS[kind].name : 'Business'} experience`}
      href={`/dealer/${dealership.id}` as Route}
    />
  );
}
