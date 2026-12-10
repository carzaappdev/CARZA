import type { Metadata, Route } from 'next';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { CalendarDaysIcon, PlusIcon } from 'lucide-react';
import {
  getEventDistances,
  getHostedEvents,
  getMyUpcomingEvents,
  getRsvpdEventIds,
  getUpcomingEvents,
  type EventSummary,
} from '@carza/db';
import { eventHasEnded, groupEventsByDay } from '@carza/shared';
import { EmptyState } from '@/components/feedback/empty-state';
import { EventCard } from '@/components/events/event-card';
import { ZipPicker } from '@/components/events/zip-picker';
import { TabLink, TabRow } from '@/components/layout/tab-row';
import { Button } from '@/components/ui/button';
import { nearWhere } from '@/lib/near';
import { createClient } from '@/lib/supabase/server';
import { getViewer } from '@/lib/viewer';

export const metadata: Metadata = {
  title: 'Events',
  description: 'Car meets, cruises and shows near you. Host one or RSVP in a tap.',
};

const RADII = [10, 25, 50, 100] as const;
const DEFAULT_RADIUS = 50;
const TABS = ['upcoming', 'going', 'hosting'] as const;
type Tab = (typeof TABS)[number];

type SearchParams = Record<'zip' | 'tab' | 'r' | 'lat' | 'lng', string | string[] | undefined>;

const one = (v: string | string[] | undefined) => (typeof v === 'string' ? v : undefined);

export default async function EventsPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const params = await searchParams;
  const viewer = await getViewer();
  const requested = TABS.find((t) => t === one(params.tab)) ?? 'upcoming';
  const tab: Tab = viewer ? requested : 'upcoming';
  const radius = RADII.find((r) => String(r) === one(params.r)) ?? DEFAULT_RADIUS;
  const supabase = await createClient();

  // The device's location, then a ZIP in the link, then the last one picked, then the viewer's home ZIP.
  const { zip, origin, near, query } = await nearWhere(supabase, params, viewer?.id ?? null);

  let events: EventSummary[];
  if (tab === 'going' && viewer) events = await getMyUpcomingEvents(supabase, viewer.id);
  else if (tab === 'hosting' && viewer) events = await getHostedEvents(supabase, viewer.id);
  else
    events = await getUpcomingEvents(supabase, origin ? { ...origin, radiusMiles: radius } : null);

  const [distances, going] = await Promise.all([
    origin ? getEventDistances(supabase, origin, events) : new Map<string, number>(),
    tab === 'upcoming' && viewer
      ? getRsvpdEventIds(
          supabase,
          viewer.id,
          events.map((e) => e.id),
        )
      : new Set<string>(),
  ]);

  const hostHref = (
    viewer ? '/events/new' : `/sign-in?next=${encodeURIComponent('/events/new')}`
  ) as Route;
  const tabHref = (key: Tab) => {
    if (key === 'upcoming') return '/events';
    const href = `/events?tab=${key}`;
    return viewer ? href : `/sign-in?next=${encodeURIComponent(href)}`;
  };
  // Keeps the chosen place when the radius changes.
  const radiusHref = (r: number) => {
    const q = query();
    if (r !== DEFAULT_RADIUS) q.set('r', String(r));
    const s = q.toString();
    return (s ? `/events?${s}` : '/events') as Route;
  };

  const card = (event: EventSummary) => (
    <li key={event.id}>
      <EventCard
        event={event}
        distanceMiles={tab === 'going' || tab === 'upcoming' ? distances.get(event.id) : undefined}
        going={tab === 'going' || going.has(event.id)}
      />
    </li>
  );

  const hostedUpcoming = tab === 'hosting' ? events.filter((e) => !eventHasEnded(e)).reverse() : [];
  const hostedPast = tab === 'hosting' ? events.filter((e) => eventHasEnded(e)) : [];

  return (
    <div className="mx-auto flex w-full max-w-[640px] flex-1 flex-col sm:border-x">
      <header className="flex flex-col gap-3 px-4 pt-6 pb-3">
        <div className="flex items-center justify-between gap-3">
          <h1 className="font-display text-3xl font-bold tracking-tight">Events</h1>
          <Button asChild className="rounded-full">
            <Link href={hostHref}>
              <PlusIcon /> Host
            </Link>
          </Button>
        </div>
        {tab === 'upcoming' ? (
          <div className="flex flex-wrap items-center gap-2">
            <ZipPicker label={near ? `Near ${near}` : 'Everywhere · set your ZIP'} zip={zip} />
            {origin ? (
              <TabRow aria-label="Distance" className="flex gap-1">
                {RADII.map((r) => (
                  <TabLink
                    key={r}
                    href={radiusHref(r)}
                    selected={r === radius}
                    current="true"
                    className="focus-visible:ring-ring/50 data-selected:bg-primary data-selected:text-primary-foreground data-selected:border-primary not-data-selected:text-muted-foreground not-data-selected:hover:text-foreground not-data-selected:hover:bg-accent inline-flex h-9 items-center rounded-full border px-3 text-sm font-medium outline-none focus-visible:ring-[3px]"
                  >
                    {r} mi
                  </TabLink>
                ))}
              </TabRow>
            ) : null}
          </div>
        ) : null}
      </header>

      <TabRow aria-label="Event lists" className="grid grid-cols-3 border-b">
        {(
          [
            ['upcoming', 'Upcoming'],
            ['going', 'Going'],
            ['hosting', 'Hosting'],
          ] as const
        ).map(([key, label]) => (
          <TabLink
            key={key}
            href={tabHref(key) as Route}
            selected={tab === key}
            className="focus-visible:ring-ring/50 data-selected:text-foreground not-data-selected:text-muted-foreground not-data-selected:hover:text-foreground relative flex h-12 items-center justify-center text-[15px] font-semibold outline-none focus-visible:ring-[3px] focus-visible:ring-inset"
          >
            {label}
            <span
              aria-hidden
              className="bg-primary absolute inset-x-3 bottom-0 hidden h-[3px] rounded-full in-data-selected:block"
            />
          </TabLink>
        ))}
      </TabRow>

      <div className="flex flex-col gap-6 p-4">
        {events.length === 0 ? (
          <EmptyState
            Icon={CalendarDaysIcon}
            title={
              tab === 'going'
                ? 'No plans yet'
                : tab === 'hosting'
                  ? 'You haven’t hosted anything yet'
                  : near
                    ? `Nothing within ${radius} miles of ${near}`
                    : 'No events yet'
            }
            body={
              tab === 'going'
                ? 'RSVP to an event and it shows up here.'
                : tab === 'upcoming' && near && radius < 100
                  ? 'Try a wider radius, or be the one who gets everyone together.'
                  : 'Be the one who gets everyone together. Host a meet, a cruise or a show.'
            }
            action={
              <Button asChild className="rounded-full">
                <Link href={tab === 'going' ? '/events' : hostHref}>
                  {tab === 'going' ? 'Find events' : 'Host an event'}
                </Link>
              </Button>
            }
          />
        ) : tab === 'hosting' ? (
          (
            [
              ['Coming up', hostedUpcoming],
              ['Past', hostedPast],
            ] as const
          ).map(([label, list]) =>
            list.length ? (
              <DaySection key={label} label={label}>
                {list.map(card)}
              </DaySection>
            ) : null,
          )
        ) : (
          groupEventsByDay(events).map((group, i) => (
            <DaySection key={`${i}-${group.label}`} label={group.label}>
              {group.events.map(card)}
            </DaySection>
          ))
        )}
      </div>
    </div>
  );
}

function DaySection({ label, children }: { label: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-3">
      <h2 className="text-muted-foreground text-sm font-semibold tracking-wide uppercase">
        {label}
      </h2>
      <ul className="flex flex-col gap-4">{children}</ul>
    </section>
  );
}
