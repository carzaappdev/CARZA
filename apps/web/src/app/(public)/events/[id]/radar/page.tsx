import type { Metadata, Route } from 'next';
import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { RadarIcon } from 'lucide-react';
import { z } from 'zod';
import { getCruiseRoute, getEvent } from '@carza/db';
import { CruiseRadar } from '@/components/cruise/cruise-radar';
import { Button } from '@/components/ui/button';
import { getUser } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';

type Props = { params: Promise<{ id: string }> };

export const metadata: Metadata = { title: 'Cruise Radar' };

/** Cruise Radar, for the host and members going. Who sees whose location is the database's call. */
export default async function CruiseRadarPage({ params }: Props) {
  const { id } = await params;
  if (!z.guid().safeParse(id).success) notFound();
  const user = await getUser();
  if (!user) redirect(`/sign-in?next=${encodeURIComponent(`/events/${id}/radar`)}` as Route);

  const supabase = await createClient();
  const [event, route] = await Promise.all([
    getEvent(supabase, id, user.id),
    getCruiseRoute(supabase, id),
  ]);
  if (!event || !route) notFound();
  const isHost = event.host?.id === user.id;

  if (!event.viewerGoing && !isHost) {
    return (
      <div className="mx-auto flex w-full max-w-md flex-1 flex-col items-center gap-4 px-6 py-16 text-center">
        <RadarIcon className="text-muted-foreground size-10" aria-hidden />
        <h1 className="font-display text-2xl font-bold tracking-tight">Cruise Radar</h1>
        <p className="text-muted-foreground">
          Cruise Radar is for members going. Tap Going on the event to see the route and ride along
          live.
        </p>
        <Button asChild className="h-11 rounded-xl px-6">
          <Link href={`/events/${id}` as Route}>See the event</Link>
        </Button>
      </div>
    );
  }

  const { data: mine } = await supabase
    .from('cruise_positions')
    .select('event_id')
    .eq('event_id', id)
    .eq('user_id', user.id)
    .maybeSingle();

  return (
    <CruiseRadar
      event={{
        id: event.id,
        title: event.title,
        place: event.city && event.region ? `${event.city}, ${event.region}` : event.city,
        startsAt: event.starts_at,
        endsAt: event.ends_at,
        timezone: event.timezone,
        cancelledAt: event.cancelled_at,
        cruiseStartedAt: event.cruise_started_at,
        cruiseEndedAt: event.cruise_ended_at,
        route,
      }}
      viewerId={user.id}
      isHost={isHost}
      leftover={mine !== null}
    />
  );
}
