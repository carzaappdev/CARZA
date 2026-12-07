import type { Metadata, Route } from 'next';
import Link from 'next/link';
import { getDealershipTeam } from '@carza/db';
import { UserAvatar } from '@/components/feed/user-avatar';
import { PageHeader } from '@/components/layout/page-header';
import { requireDealerMember } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';

export const metadata: Metadata = { title: 'Team' };

/** Who can manage this dealership. Inviting people and changing roles isn't built yet. */
export default async function TeamPage({ params }: { params: Promise<{ dealershipId: string }> }) {
  const { dealershipId } = await params;
  const { dealership } = await requireDealerMember(dealershipId);
  const team = await getDealershipTeam(await createClient(), dealership.id);
  return (
    <>
      <PageHeader title="Team" description="People who can manage this dealership." />
      <ul className="divide-y rounded-2xl border">
        {team.map((m) => (
          <li key={m.id}>
            <Link
              href={`/u/${m.username}` as Route}
              className="hover:bg-accent focus-visible:ring-ring/50 flex items-center gap-3 px-4 py-3 outline-none focus-visible:ring-[3px] focus-visible:ring-inset"
            >
              <UserAvatar name={m.display_name} path={m.avatar_path} className="size-10" />
              <span className="min-w-0 flex-1">
                <span className="block truncate font-semibold">{m.display_name}</span>
                <span className="text-muted-foreground block truncate text-sm">@{m.username}</span>
              </span>
              <span className="bg-muted shrink-0 rounded-full px-2.5 py-1 text-xs font-semibold capitalize">
                {m.role}
              </span>
            </Link>
          </li>
        ))}
      </ul>
      <p className="text-muted-foreground text-sm">
        Inviting staff and changing roles isn’t available yet.
      </p>
    </>
  );
}
