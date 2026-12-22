import type { Metadata, Route } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { cache } from 'react';
import { ClockIcon, LockIcon, MapPinIcon, RadarIcon, UsersIcon } from 'lucide-react';
import { z } from 'zod';
import { getEvent, getEventPosts, getGarage, getPrivateEventHost } from '@carza/db';
import {
  carTitle,
  cruiseStatus,
  eventHasEnded,
  formatCount,
  formatCruiseRoute,
  formatEventWhen,
  googleCalendarUrl,
  inviteTokenSchema,
} from '@carza/shared';
import { AddToCalendar } from '@/components/events/add-to-calendar';
import { EventCover } from '@/components/events/event-cover';
import { LeaveEventButton } from '@/components/events/guest-actions';
import { HostMenu } from '@/components/events/host-menu';
import { PrivateEventLocked } from '@/components/events/private-event-locked';
import { RsvpButton } from '@/components/events/rsvp-button';
import { RsvpCars } from '@/components/events/rsvp-cars';
import { CarThumb } from '@/components/garage/car-thumb';
import { Composer } from '@/components/feed/composer';
import { PostCard } from '@/components/feed/post-card';
import { UserAvatar } from '@/components/feed/user-avatar';
import { JoinOrSignIn } from '@/components/layout/join-or-sign-in';
import { ShareButton } from '@/components/listings/share-button';
import { SafetyMenu } from '@/components/safety/safety-menu';
import { Button } from '@/components/ui/button';
import { clientEnv } from '@/env/client';
import { getUser } from '@/lib/auth';
import { eventCalendarInfo, eventJsonLd } from '@/lib/event-calendar';
import { publicStorageUrl } from '@/lib/storage';
import { createClient } from '@/lib/supabase/server';
import { getViewer } from '@/lib/viewer';

type Props = {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ invite?: string | string[] }>;
};

const loadEvent = cache(async (id: string) => {
  if (!z.guid().safeParse(id).success) return null;
  const user = await getUser();
  return getEvent(await createClient(), id, user?.id ?? null);
});

/** The host of a private event the viewer isn't invited to (its locked page), or null. */
const loadLockedHost = cache(async (id: string) =>
  z.guid().safeParse(id).success ? getPrivateEventHost(await createClient(), id) : null,
);

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { id } = await params;
  const event = await loadEvent(id);
  if (!event) {
    return (await loadLockedHost(id))
      ? { title: 'Private event', robots: { index: false } }
      : { title: 'Event not found' };
  }
  return {
    title: event.title,
    description: `${formatEventWhen(event.starts_at, event.ends_at, event.timezone)} · ${event.venue_name}${event.city ? `, ${event.city}` : ''}`,
    ...(event.is_private ? { robots: { index: false } } : {}),
  };
}

export default async function EventPage({ params, searchParams }: Props) {
  const { id } = await params;
  const event = await loadEvent(id);
  if (!event) {
    const host = await loadLockedHost(id);
    if (!host) notFound();
    const invite = inviteTokenSchema.safeParse((await searchParams).invite);
    return (
      <PrivateEventLocked
        eventId={id}
        host={host}
        invite={invite.success ? invite.data : null}
        signedIn={(await getUser()) !== null}
      />
    );
  }

  const user = await getUser();
  const supabase = await createClient();
  const [viewer, posts, garage] = await Promise.all([
    getViewer(),
    getEventPosts(supabase, event.id, user?.id ?? null),
    // Your garage, to pick the cars you're bringing (only while you're going).
    user && event.viewerGoing ? getGarage(supabase, user.id) : Promise.resolve([]),
  ]);
  const calendar = eventCalendarInfo(event, clientEnv.NEXT_PUBLIC_SITE_URL);
  const isHost = user?.id === event.host?.id;
  // A private event's guest list is run by its host and the admins they pick.
  const managesGuests = event.is_private && (isHost || event.viewerIsAdmin);
  // Carza's admins read a private event they aren't on, to moderate it; they don't RSVP or post.
  const takesPart = !event.is_private || isHost || event.viewerIsGuest;
  const ended = eventHasEnded(event);
  const cancelled = event.cancelled_at !== null;
  const full = event.capacity !== null && event.going_count >= event.capacity;
  const where = [
    event.address,
    event.city && event.region
      ? `${event.city}, ${event.region} ${event.postal_code}`
      : event.postal_code,
  ]
    .filter(Boolean)
    .join(', ');
  const mapsHref = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${event.venue_name}, ${where}`)}`;

  return (
    <div className="mx-auto w-full max-w-[640px] flex-1 sm:border-x">
      {event.is_private ? null : (
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{
            __html: eventJsonLd(
              event,
              clientEnv.NEXT_PUBLIC_SITE_URL,
              event.cover_path ? publicStorageUrl('post-photos', event.cover_path) : null,
            ),
          }}
        />
      )}
      {event.cover_path ? (
        <EventCover path={event.cover_path} sizes="(min-width: 640px) 640px, 100vw" priority />
      ) : null}
      <div className="flex flex-col gap-5 px-4 pt-6 pb-10">
        {cancelled ? (
          <p className="bg-destructive/10 text-destructive rounded-xl px-4 py-3 text-sm font-semibold">
            This event was cancelled.
          </p>
        ) : ended ? (
          <p className="bg-muted rounded-xl px-4 py-3 text-sm font-semibold">
            This event has ended.
          </p>
        ) : null}

        <h1 className="font-display text-2xl leading-tight font-bold tracking-tight sm:text-3xl">
          {event.title}
        </h1>

        {event.is_private ? (
          <div className="-mt-3 flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
            <p className="text-muted-foreground flex items-center gap-1.5 text-sm font-semibold">
              <LockIcon className="size-4 shrink-0" aria-hidden />
              Private event · only invited people see it
            </p>
            {managesGuests || event.viewerIsGuest ? (
              <div className="ml-auto flex items-center gap-2">
                {managesGuests ? (
                  <Button asChild variant="outline" size="sm" className="h-10 rounded-full px-4">
                    <Link href={`/events/${event.id}/guests` as Route}>
                      <UsersIcon aria-hidden /> Guests
                    </Link>
                  </Button>
                ) : null}
                {event.viewerIsGuest ? <LeaveEventButton eventId={event.id} /> : null}
              </div>
            ) : null}
          </div>
        ) : null}

        <ul className="flex flex-col gap-3 text-[15px]">
          <li className="flex gap-3">
            <ClockIcon className="text-muted-foreground mt-0.5 size-5 shrink-0" aria-hidden />
            {formatEventWhen(event.starts_at, event.ends_at, event.timezone)}
          </li>
          <li className="flex gap-3">
            <MapPinIcon className="text-muted-foreground mt-0.5 size-5 shrink-0" aria-hidden />
            <a
              href={mapsHref}
              target="_blank"
              rel="noopener noreferrer"
              className="group focus-visible:ring-ring/50 -m-1 rounded-lg p-1 outline-none focus-visible:ring-[3px]"
            >
              <span className="font-semibold group-hover:underline">{event.venue_name}</span>
              <span className="text-muted-foreground block">{where}</span>
              <span className="text-primary mt-0.5 block text-sm font-semibold">Open in Maps</span>
            </a>
          </li>
          <li className="flex gap-3">
            <UsersIcon className="text-muted-foreground mt-0.5 size-5 shrink-0" aria-hidden />
            <span>
              {formatCount(event.going_count)} going
              {event.capacity ? (
                <span className="text-muted-foreground">
                  {' '}
                  ·{' '}
                  {full ? 'full' : `${formatCount(event.capacity - event.going_count)} spots left`}
                </span>
              ) : null}
              {event.friendsGoing.length ? (
                <span className="text-muted-foreground mt-1 flex items-center gap-2 text-sm">
                  <span className="flex -space-x-1">
                    {event.friendsGoing.slice(0, 3).map((f) => (
                      <UserAvatar
                        key={f.id}
                        name={f.display_name}
                        path={f.avatar_path}
                        badge={f.badge}
                        className="ring-background size-6 ring-2 [&_span]:text-[9px]"
                      />
                    ))}
                  </span>
                  {friendsLine(event.friendsGoing.map((f) => f.display_name.split(' ')[0] ?? ''))}
                </span>
              ) : null}
            </span>
          </li>
        </ul>

        {!cancelled && !ended && takesPart ? (
          <div className="flex gap-2">
            {isHost ? (
              <>
                <p className="bg-muted flex h-12 flex-1 items-center justify-center rounded-xl text-sm font-semibold sm:flex-none sm:px-6">
                  You’re hosting
                </p>
                <HostMenu eventId={event.id} />
              </>
            ) : (
              <RsvpButton
                eventId={event.id}
                going={event.viewerGoing}
                signedIn={user !== null}
                full={full}
              />
            )}
          </div>
        ) : null}

        {!cancelled && !ended && event.viewerGoing ? (
          <RsvpCars eventId={event.id} garage={garage} initial={event.viewerCarIds} />
        ) : null}

        {event.cruise && !cancelled && !ended ? (
          <section
            aria-labelledby="cruise-radar"
            className="bg-muted/60 flex flex-col gap-3 rounded-2xl p-4"
          >
            <div className="flex gap-3">
              <RadarIcon className="mt-0.5 size-5 shrink-0" aria-hidden />
              <div className="min-w-0">
                <h2 id="cruise-radar" className="font-semibold">
                  Cruise Radar
                  {cruiseStatus({
                    startsAt: event.starts_at,
                    endsAt: event.ends_at,
                    cancelledAt: event.cancelled_at,
                    cruiseStartedAt: event.cruise_started_at,
                    cruiseEndedAt: event.cruise_ended_at,
                  }) === 'live' ? (
                    <span className="text-emerald-600 dark:text-emerald-400"> · Live now</span>
                  ) : null}
                </h2>
                <p className="text-muted-foreground text-sm">{formatCruiseRoute(event.cruise)}</p>
              </div>
            </div>
            {event.viewerGoing || isHost ? (
              <Button asChild className="h-11 rounded-xl">
                <Link href={`/events/${event.id}/radar` as Route}>Open Cruise Radar</Link>
              </Button>
            ) : (
              <p className="text-muted-foreground text-sm">
                Members going see the route and ride along live. Tap Going to join them.
              </p>
            )}
          </section>
        ) : null}

        {!cancelled ? (
          <div className="flex gap-2">
            {!ended ? (
              <AddToCalendar
                icsHref={`/events/${event.id}/ics`}
                googleHref={googleCalendarUrl(calendar)}
              />
            ) : null}
            {/* A private event is shared with its private link, from the guest list. */}
            {event.is_private ? null : (
              <ShareButton
                title={event.title}
                className="h-11 flex-1 rounded-xl"
                askToJoin={user ? undefined : `/events/${event.id}`}
              />
            )}
          </div>
        ) : null}

        {event.host ? (
          <div className="-mx-2 flex items-center gap-1">
            <Link
              href={`/u/${event.host.username}` as Route}
              className="hover:bg-accent/60 focus-visible:ring-ring/50 flex min-w-0 flex-1 items-center gap-3 rounded-xl p-2 outline-none focus-visible:ring-[3px]"
            >
              <UserAvatar
                name={event.host.display_name}
                path={event.host.avatar_path}
                badge={event.host.badge}
                className="size-11"
              />
              <span className="min-w-0">
                <span className="text-muted-foreground block text-xs font-medium tracking-wide uppercase">
                  Hosted by
                </span>
                <span className="block truncate font-semibold">{event.host.display_name}</span>
              </span>
            </Link>
            <SafetyMenu
              targetType="event"
              targetId={event.id}
              owner={event.host}
              viewerId={user?.id ?? null}
            />
          </div>
        ) : null}

        {event.description ? (
          <section aria-labelledby="about-heading" className="flex flex-col gap-2">
            <h2 id="about-heading" className="font-display text-lg font-bold">
              About
            </h2>
            <p className="text-[15px] leading-[1.5] break-words whitespace-pre-wrap">
              {event.description}
            </p>
          </section>
        ) : null}

        {event.attendees.length > 0 ? (
          <section aria-labelledby="going-heading" className="flex flex-col gap-3">
            <h2 id="going-heading" className="font-display text-lg font-bold">
              Who’s going
            </h2>
            <ul className="flex flex-wrap gap-3">
              {event.attendees.map((a) => (
                <li key={a.id}>
                  <Link
                    href={`/u/${a.username}` as Route}
                    className="focus-visible:ring-ring/50 flex w-16 flex-col items-center gap-1 rounded-lg outline-none focus-visible:ring-[3px]"
                  >
                    <UserAvatar
                      name={a.display_name}
                      path={a.avatar_path}
                      badge={a.badge}
                      className="size-12"
                    />
                    <span className="text-muted-foreground w-full truncate text-center text-xs">
                      {a.display_name.split(' ')[0]}
                    </span>
                  </Link>
                </li>
              ))}
              {event.going_count > event.attendees.length ? (
                <li className="text-muted-foreground grid size-12 place-items-center rounded-full border text-xs font-semibold">
                  +{formatCount(event.going_count - event.attendees.length)}
                </li>
              ) : null}
            </ul>
          </section>
        ) : null}

        {event.cars.length > 0 ? (
          <section aria-labelledby="cars-heading" className="flex flex-col gap-3">
            <h2 id="cars-heading" className="font-display text-lg font-bold">
              Cars coming
            </h2>
            <ul className="-mx-4 flex snap-x gap-3 overflow-x-auto px-4 pb-1">
              {event.cars.map((car) => (
                <li key={car.id} className="w-40 shrink-0 snap-start">
                  <Link
                    href={`/garage/${car.id}` as Route}
                    className="focus-visible:ring-ring/50 flex flex-col gap-1.5 rounded-xl outline-none focus-visible:ring-[3px]"
                  >
                    <CarThumb path={car.photoPath} className="aspect-[4/3] w-full" />
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-semibold">
                        {car.nickname ?? carTitle(car)}
                      </span>
                      <span className="text-muted-foreground flex items-center gap-1 text-xs">
                        <UserAvatar
                          name={car.owner.display_name}
                          path={car.owner.avatar_path}
                          badge={car.owner.badge}
                          className="size-4"
                        />
                        <span className="truncate">@{car.owner.username}</span>
                      </span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        ) : null}
      </div>

      <section aria-labelledby="wall-heading" className="border-t">
        <h2 id="wall-heading" className="font-display px-4 pt-5 pb-1 text-lg font-bold">
          {ended ? 'Photos from the meet' : 'Discussion'}
        </h2>
        {viewer && !cancelled && takesPart ? (
          <Composer
            viewer={viewer}
            eventId={event.id}
            placeholder={
              ended ? 'Post your photos from the meet…' : 'Ask a question or hype it up…'
            }
          />
        ) : !viewer && !cancelled ? (
          <JoinOrSignIn
            what="join the discussion"
            next={`/events/${event.id}`}
            className="border-b px-4 py-4"
          />
        ) : null}
        {posts.length ? (
          posts.map((post) => (
            <PostCard key={post.id} post={post} viewerId={viewer?.id ?? null} showEvent={false} />
          ))
        ) : (
          <p className="text-muted-foreground px-4 pt-2 pb-8 text-[15px]">
            {ended
              ? 'Were you there? Share your shots.'
              : 'No posts yet. Questions about parking or the route go here.'}
          </p>
        )}
      </section>
    </div>
  );
}

/** "Priya is going", "Priya and Sam are going", "Priya, Sam and 3 others you follow are going". */
function friendsLine(names: string[]) {
  if (names.length === 1) return `${names[0]} is going`;
  if (names.length === 2) return `${names[0]} and ${names[1]} are going`;
  const others = names.length - 2;
  return `${names[0]}, ${names[1]} and ${others} ${others === 1 ? 'other' : 'others'} you follow are going`;
}
