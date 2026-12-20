import type { Metadata, Route } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ChevronLeftIcon } from 'lucide-react';
import { z } from 'zod';
import { getEvent, getEventGuests } from '@carza/db';
import { EVENT_MAX_GUESTS, eventHasEnded, formatCount } from '@carza/shared';
import { GuestList } from '@/components/events/guest-list';
import { clientEnv } from '@/env/client';
import { requireUser } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';

export const metadata: Metadata = { title: 'Guests', robots: { index: false } };

/** A private event's guest list, for its host and the event's admins. */
export default async function GuestsPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await requireUser(`/events/${id}/guests`);
  if (!z.guid().safeParse(id).success) notFound();
  const supabase = await createClient();
  const event = await getEvent(supabase, id, user.id);
  const isHost = event?.host?.id === user.id;
  if (!event?.is_private || !event.host || !(isHost || event.viewerIsAdmin)) notFound();
  const { guests, linkToken } = await getEventGuests(supabase, id);

  return (
    <div className="mx-auto flex w-full max-w-[640px] flex-1 flex-col gap-6 px-4 py-6 sm:border-x md:py-10">
      <div className="flex flex-col gap-1">
        <Link
          href={`/events/${id}` as Route}
          className="text-muted-foreground hover:text-foreground focus-visible:ring-ring/50 mb-2 flex max-w-full items-center gap-1 self-start rounded-md text-sm outline-none focus-visible:ring-[3px]"
        >
          <ChevronLeftIcon aria-hidden className="size-4 shrink-0" />
          <span className="truncate">{event.title}</span>
        </Link>
        <h1 className="font-display text-3xl font-bold tracking-tight">Guests</h1>
        <p className="text-muted-foreground">
          {formatCount(guests.length)} of {formatCount(EVENT_MAX_GUESTS)} invited. Only the people
          on this list see the event.
        </p>
      </div>
      <GuestList
        eventId={id}
        eventTitle={event.title}
        host={event.host}
        viewerIsHost={isHost}
        guests={guests}
        linkToken={linkToken}
        siteUrl={clientEnv.NEXT_PUBLIC_SITE_URL}
        open={event.cancelled_at === null && !eventHasEnded(event)}
      />
    </div>
  );
}
