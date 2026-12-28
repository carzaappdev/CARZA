import type { Metadata, Route } from 'next';
import Link from 'next/link';
import { Suspense } from 'react';
import { ShieldCheckIcon } from 'lucide-react';
import { getRemovalRequests, getSuspensions } from '@carza/db';
import {
  LISTING_REPORT_REASONS,
  SHARED_KINDS,
  SHARED_THING,
  SOCIAL_REPORT_REASONS,
  formatPrice,
} from '@carza/shared';
import { pathOf } from '@/components/feed/post-kind';
import { EmptyState } from '@/components/feedback/empty-state';
import { PageHeader } from '@/components/layout/page-header';
import { Backup } from '@/components/safety/backup';
import { RemovalRequests } from '@/components/safety/removal-requests';
import { ReportActions } from '@/components/safety/report-actions';
import { requireAdmin } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';
import { addressesIn } from '@/lib/takedown';

export const metadata: Metadata = { title: 'Reports' };

const REASON_LABEL = new Map<string, string>([...SOCIAL_REPORT_REASONS, ...LISTING_REPORT_REASONS]);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/**
 * How a reported thing is shown in the queue: where "Open" goes, a few words of it as it was when
 * reported, and for a dealership's car the way to Carza's review of the dealership as well.
 */
type Described = { href: string | null; preview: string; review?: string };

function describe(type: string, id: string, snapshot: Record<string, unknown>): Described {
  const text = (key: string) =>
    typeof snapshot[key] === 'string' ? (snapshot[key] as string) : '';
  switch (type) {
    case 'post':
      return { href: `/p/${id}`, preview: text('body') || '(photo post)' };
    case 'reel':
      return { href: `/reels/${id}`, preview: text('caption') || '(reel)' };
    case 'event':
      return { href: `/events/${id}`, preview: text('title') };
    case 'user':
      return { href: `/u/${text('username')}`, preview: `@${text('username')} · ${text('bio')}` };
    case 'message': {
      // Admins can't open someone's DMs; the reported message is kept in the snapshot, with the words
      // of a post, a reel or an event sent in it. "Open" shows that as it is now.
      const sent = SHARED_KINDS.find((kind) => kind === snapshot.shared_kind);
      if (!sent) return { href: null, preview: text('body') };
      const shared = snapshot.shared as { words?: string } | null;
      return {
        href: pathOf(sent, text('shared_id')),
        preview: [text('body'), `(sent ${SHARED_THING[sent]})`, shared?.words]
          .filter(Boolean)
          .join('\n'),
      };
    }
    case 'listing': {
      // The car as it was when reported. A member's car is taken down from its own page; a
      // dealership's car, like the dealership, through Carza's review of the business.
      const vehicle =
        snapshot.vehicle && typeof snapshot.vehicle === 'object'
          ? (snapshot.vehicle as Record<string, unknown>)
          : {};
      const facts = [
        typeof vehicle.year === 'number' ? String(vehicle.year) : '',
        typeof snapshot.price_cents === 'number' ? formatPrice(snapshot.price_cents) : '',
        typeof vehicle.vin === 'string' ? `VIN ${vehicle.vin}` : '',
        text('status'),
      ].filter(Boolean);
      const dealershipId = text('seller_dealership_id');
      return {
        href: `/listings/${id}`,
        preview: `${facts.join(' · ')}\n${text('description')}`,
        ...(UUID.test(dealershipId)
          ? { review: `/account/dealer-applications/${dealershipId}` }
          : {}),
      };
    }
    case 'dealership':
      // Opens Carza's review of the dealership: suspending it there is how its page and its cars
      // are taken down.
      return {
        href: `/account/dealer-applications/${id}`,
        preview: [text('name'), text('phone'), text('website')].filter(Boolean).join(' · '),
      };
    case 'service_shop':
    case 'parts_shop':
      // Opens Carza's review of the shop: suspending it there is how a listing or a shop page is
      // taken down.
      return {
        href: `/account/shop-applications/${type === 'parts_shop' ? 'parts' : 'service'}/${id}`,
        preview: `${text('name')} · ${text('city')}, ${text('region')}\n${text('description')}`,
      };
    case 'part_review': {
      // The review as it read when it was reported, and the part's screen, which lists it while it
      // is still up. Remove takes it down from here.
      const slug = text('part_slug');
      const stars = typeof snapshot.rating === 'number' ? `${snapshot.rating} of 5 stars` : '';
      return {
        href: /^[a-z0-9-]{1,80}$/.test(slug) ? `/parts/p/${slug}#reviews` : null,
        preview: `${[stars, text('part')].filter(Boolean).join(' · ')}\n${text('body')}`,
      };
    }
    default:
      return { href: null, preview: type };
  }
}

/** The reported thing as it was, which its report keeps. */
const snapshotOf = ({ target_snapshot: kept }: { target_snapshot: unknown }) =>
  kept && typeof kept === 'object' && !Array.isArray(kept) ? (kept as Record<string, unknown>) : {};

/** Which member the reported thing is by. A business's things are by no one member. */
const authorOf = (report: { target_snapshot: unknown }) => {
  const { author_id, host_id, sender_id, seller_user_id } = snapshotOf(report);
  return (author_id ?? host_id ?? sender_id ?? seller_user_id) as string | null | undefined;
};

export const maxDuration = 300; // putting lost files back can take a while

/**
 * Admin review queue: requests to take down an intimate image, open reports, who is suspended, and how the
 * backup is doing.
 */
export default async function ReportsPage() {
  await requireAdmin('/account/reports');
  const supabase = await createClient();
  const { data: reports } = await supabase
    .from('reports')
    .select('id, target_type, target_id, reason, details, target_snapshot, created_at')
    .in('status', ['open', 'reviewing'])
    .order('created_at', { ascending: true })
    .limit(300);

  // One card per reported thing (oldest report first), with every member's reason and words: Remove and
  // Dismiss answer them all.
  type Report = NonNullable<typeof reports>[number];
  const grouped = new Map<string, { report: Report; all: Report[] }>();
  for (const r of reports ?? []) {
    const key = `${r.target_type}:${r.target_id}`;
    const seen = grouped.get(key);
    if (seen) seen.all.push(r);
    else grouped.set(key, { report: r, all: [r] });
  }
  const queue = [...grouped.values()];
  const authorIds = new Set(queue.flatMap(({ report }) => authorOf(report) ?? []));
  const [{ data: authors }, suspended, removals] = await Promise.all([
    supabase
      .from('profiles')
      .select('id, username')
      .in('id', [...authorIds]),
    getSuspensions(supabase),
    getRemovalRequests(supabase),
  ]);
  const toTakeDown = removals.open.flatMap(({ location }) => addressesIn(location));

  return (
    <>
      <PageHeader
        title="Reports"
        description={`${queue.length} open, oldest first. Remove takes it down for everyone.`}
      />
      <RemovalRequests {...removals} />
      {queue.length ? (
        <ul className="flex flex-col gap-3">
          {queue.map(({ report: r, all }) => {
            const reasons = new Set(all.map(({ reason }) => REASON_LABEL.get(reason) ?? reason));
            const { href, preview, review } = describe(r.target_type, r.target_id, snapshotOf(r));
            const author = authors?.find(({ id }) => id === authorOf(r));
            // Taken down from there, its identical copies go too, and the image is deleted for good.
            const inRequest = href !== null && toTakeDown.includes(href);
            return (
              <li key={r.id} className="flex flex-col gap-2 rounded-2xl border p-4">
                <p className="text-muted-foreground text-xs font-semibold tracking-wide uppercase">
                  {r.target_type} · {[...reasons].join(', ')} ·{' '}
                  {new Date(r.created_at).toLocaleDateString('en-US')}
                  {all.length > 1 ? ` · ${all.length} reports` : ''}
                </p>
                <p className="line-clamp-4 text-[15px] break-words whitespace-pre-wrap">
                  {preview}
                </p>
                {/* Their profile is where Carza suspends a member. */}
                {author ? (
                  <p className="text-muted-foreground text-sm">
                    By <MemberLink username={author.username} />
                  </p>
                ) : null}
                {all.map(({ id, details }) =>
                  details ? (
                    <p key={id} className="text-muted-foreground text-sm">
                      “{details}”
                    </p>
                  ) : null,
                )}
                {inRequest ? (
                  <p className="text-sm font-semibold">
                    There is an image removal request about this. Take it down from there.
                  </p>
                ) : null}
                <div className="flex items-center gap-2">
                  {href ? (
                    <Link
                      href={href as Route}
                      className="text-sm font-semibold underline-offset-4 hover:underline"
                    >
                      Open
                    </Link>
                  ) : null}
                  {review ? (
                    <Link
                      href={review as Route}
                      className="text-sm font-semibold underline-offset-4 hover:underline"
                    >
                      Dealership review
                    </Link>
                  ) : null}
                  <ReportActions
                    reportId={r.id}
                    // Posts, reels, events and part reviews can be taken down here. An account or
                    // a message can't;
                    // a member's car is removed from its own page, and a dealership's car, like any
                    // business, goes through Carza's review of the business.
                    canRemove={
                      !inRequest &&
                      ![
                        'user',
                        'message',
                        'listing',
                        'dealership',
                        'service_shop',
                        'parts_shop',
                      ].includes(r.target_type)
                    }
                  />
                </div>
              </li>
            );
          })}
        </ul>
      ) : (
        <EmptyState Icon={ShieldCheckIcon} title="All clear" body="No open reports right now." />
      )}
      {suspended.length ? (
        <section className="mt-8">
          <h2 className="font-display mb-3 text-lg font-bold tracking-tight">Suspended members</h2>
          <ul className="flex flex-col gap-3">
            {suspended.map(({ member, created_at, reason }) => (
              <li key={member.username} className="rounded-2xl border p-4 text-sm">
                <MemberLink username={member.username} /> ·{' '}
                {new Date(created_at).toLocaleDateString('en-US')}
                <p className="text-muted-foreground mt-1 break-words whitespace-pre-wrap">
                  {reason}
                </p>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {/* The rest of the page doesn't wait for the company that keeps it. */}
      <Suspense fallback={null}>
        <Backup />
      </Suspense>
    </>
  );
}

const MemberLink = ({ username }: { username: string }) => (
  <Link
    href={`/u/${username}` as Route}
    className="text-foreground font-semibold underline-offset-4 hover:underline"
  >
    @{username}
  </Link>
);
