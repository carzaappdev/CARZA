'use client';

import type { Marker } from 'mapbox-gl';
import type { Route } from 'next';
import Link from 'next/link';
import {
  useEffect,
  useEffectEvent,
  useRef,
  useState,
  useSyncExternalStore,
  useTransition,
} from 'react';
import { ChevronRightIcon, LocateFixedIcon, NavigationIcon, XIcon } from 'lucide-react';
import { toast } from 'sonner';
import {
  cruiseDistanceLabel,
  cruiseStatus,
  distanceMiles,
  drivingDirectionsLink,
  formatCruiseRoute,
  formatDistance,
  formatEventWhen,
  formatRelativeTime,
  isStalePosition,
  milesToMeters,
  cruiseStopSchema,
  shouldSendPosition,
  type CruiseRoute,
  type LatLng,
  type ProfileBadge,
} from '@carza/shared';
import { UserAvatar, initials } from '@/components/feed/user-avatar';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import { setCruiseLive } from '@/lib/actions/events';
import { createClient } from '@/lib/supabase/browser';
import { cn } from '@/lib/utils';
import { drawRouteLine, routeBounds, stopPin, useCruiseMap } from './cruise-map';

export type RadarEvent = {
  id: string;
  title: string;
  place: string | null;
  startsAt: string;
  endsAt: string | null;
  timezone: string;
  cancelledAt: string | null;
  cruiseStartedAt: string | null;
  cruiseEndedAt: string | null;
  route: CruiseRoute;
};

type Rider = LatLng & {
  userId: string;
  updatedAt: string;
  name: string;
  avatarPath: string | null;
  badge: ProfileBadge | null;
};

// Room for the buttons on top and the card at the bottom when the map shows the whole route: the whole
// card, or the bar it shrinks to while the cruise is live and the map has the screen.
const PADDING = { top: 72, bottom: 320, left: 40, right: 72 };
const LIVE_PADDING = { ...PADDING, bottom: 270 };
const roundButton =
  'bg-background/95 text-foreground focus-visible:ring-ring/50 grid size-11 place-items-center rounded-full shadow-md ring-1 ring-black/5 outline-none focus-visible:ring-[3px]';
const noSubscription = () => () => {};

function riderPin(name: string) {
  const el = document.createElement('div');
  el.className =
    'grid size-9 place-items-center rounded-full border-2 border-white bg-blue-600 text-xs font-bold text-white shadow-md transition-opacity';
  el.textContent = initials(name);
  el.title = name;
  return el;
}

function mePin() {
  const el = document.createElement('div');
  el.className = 'relative grid size-6 place-items-center';
  el.title = 'You';
  el.innerHTML =
    '<span class="absolute inset-0 animate-ping rounded-full bg-emerald-500/50"></span><span class="relative size-4 rounded-full border-2 border-white bg-emerald-500 shadow-md"></span>';
  return el;
}

/**
 * Cruise Radar: the route on a map and, while the host has the cruise live, where each member going who
 * chose to share is. The phone shares only while this screen is open; positions are read every few
 * seconds, and the database decides who may see whom.
 */
export function CruiseRadar({
  event,
  viewerId,
  isHost,
  leftover,
}: {
  event: RadarEvent;
  viewerId: string;
  isHost: boolean;
  /** A position of the viewer's own is still there from a radar closed without leaving it (a tab shut,
   * a phone switched off). Sharing never resumes by itself: it's deleted. */
  leftover: boolean;
}) {
  const [supabase] = useState(createClient);
  const box = useRef<HTMLDivElement>(null);
  const card = useRef<HTMLElement>(null);
  const [times, setTimes] = useState({
    cancelledAt: event.cancelledAt,
    cruiseStartedAt: event.cruiseStartedAt,
    cruiseEndedAt: event.cruiseEndedAt,
  });
  const status = cruiseStatus({ startsAt: event.startsAt, endsAt: event.endsAt, ...times });
  const live = status === 'live';
  // While the cruise is live the map has the screen and the card shrinks to a bar (the owner, 2026-12-20:
  // "when users select Start Cruise the map should go full screen"; everyone going, their answer the
  // same day). Opening or closing the details holds until the cruise starts or stops: each start is a
  // new one, as the host may end a cruise (with the details open) and start it again.
  const phase = `${live}:${times.cruiseStartedAt}`;
  const [details, setDetails] = useState<{ phase: string; open: boolean } | null>(null);
  const open = details?.phase === phase ? details.open : !live;
  const padding = open ? PADDING : LIVE_PADDING;
  const { ready, failed } = useCruiseMap(box, routeBounds(event.route.stops), padding, 'top-left');
  const [riders, setRiders] = useState<Rider[]>([]);
  const [me, setMe] = useState<LatLng | null>(null);
  const [sharing, setSharing] = useState(false);
  const [confirmEnd, setConfirmEnd] = useState(false);
  const [pending, startTransition] = useTransition();
  const markers = useRef(new Map<string, Marker>());
  // Only the latest poll counts: one answered late mustn't undo what a newer one, or the host, did.
  const polls = useRef(0);
  const apple = useSyncExternalStore(
    noSubscription,
    () => /iPhone|iPad|iPod|Macintosh/.test(navigator.userAgent),
    () => false,
  );

  const start = event.route.stops[0];

  async function load() {
    const poll = ++polls.current;
    const { data, error } = await supabase
      .from('events')
      .select(
        `cancelled_at, cruise_started_at, cruise_ended_at,
        positions:cruise_positions ( user_id, lat, lng, updated_at,
          rider:profiles!cruise_positions_user_id_fkey ( display_name, avatar_path, badge ) )`,
      )
      .eq('id', event.id)
      .maybeSingle();
    if (error || !data || poll !== polls.current) return;
    const next = {
      cancelledAt: data.cancelled_at,
      cruiseStartedAt: data.cruise_started_at,
      cruiseEndedAt: data.cruise_ended_at,
    };
    if (live && cruiseStatus({ ...event, ...next }) !== 'live' && sharing) {
      setSharing(false);
      if (!isHost) toast('The cruise has ended, so your location is no longer shared.');
    }
    setTimes(next);
    setRiders(
      data.positions.flatMap((p) =>
        p.rider
          ? [
              {
                userId: p.user_id,
                lat: p.lat,
                lng: p.lng,
                updatedAt: p.updated_at,
                name: p.rider.display_name,
                avatarPath: p.rider.avatar_path,
                badge: p.rider.badge,
              },
            ]
          : [],
      ),
    );
  }
  const refresh = useEffectEvent(load);

  // Every 5 seconds while live, every 20 before (to see the host start it); paused out of sight.
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let stopped = false;
    const schedule = (ms: number) => {
      clearTimeout(timer);
      timer = setTimeout(() => void tick(), ms);
    };
    async function tick() {
      if (document.hidden) return;
      await refresh();
      if (!stopped) schedule(live ? 5000 : 20_000);
    }
    const wake = () => {
      if (!document.hidden) schedule(0);
    };
    schedule(0);
    document.addEventListener('visibilitychange', wake);
    return () => {
      stopped = true;
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', wake);
    };
  }, [live]);

  const stopSharing = useEffectEvent((message: string | null) => {
    setSharing(false);
    if (message) toast.error(message);
  });
  const deleteMine = useEffectEvent(async () => {
    const { error } = await supabase
      .from('cruise_positions')
      .delete()
      .eq('event_id', event.id)
      .eq('user_id', viewerId);
    if (error) toast.error('Couldn’t remove your last position. It disappears within 10 minutes.');
    else void refresh();
  });

  // A position left from a radar that was closed without leaving it goes as this one opens.
  useEffect(() => {
    if (!leftover) return;
    void supabase
      .from('cruise_positions')
      .delete()
      .eq('event_id', event.id)
      .eq('user_id', viewerId)
      .then(() => refresh());
  }, [leftover, supabase, event.id, viewerId]);

  // Sharing: the phone's position, at most every 5 seconds, while the cruise is live and this is open.
  // Whatever stops it (the switch, leaving the radar, the cruise ending), the position is deleted.
  useEffect(() => {
    if (!sharing || !live) return;
    let open = true;
    let sending: PromiseLike<unknown> | null = null;
    let last: (LatLng & { at: number }) | null = null;
    const watch = navigator.geolocation.watchPosition(
      (reading) => {
        const position = cruiseStopSchema.safeParse({
          lat: reading.coords.latitude,
          lng: reading.coords.longitude,
        });
        if (!position.success) return;
        const here = position.data;
        setMe(here);
        const at = Date.now();
        if (!open || sending || !shouldSendPosition(last, here, at)) return;
        sending = supabase
          .rpc('share_cruise_position', { p_event_id: event.id, p_lat: here.lat, p_lng: here.lng })
          .then(({ error }) => {
            sending = null;
            if (!error) last = { ...here, at };
            // Too many in a row: wait a minute before the next.
            else if (error.code === 'CZ429') last = { ...here, at: at + 55_000 };
            // The cruise ended: the next poll says so.
            else if (error.code === '55000') stopSharing(null);
            else if (error.code === '42501') stopSharing('You can’t share on this cruise.');
          });
      },
      (failure) => {
        if (failure.code === failure.PERMISSION_DENIED)
          stopSharing('Location is off for Carza. Turn it on in your browser’s settings to share.');
      },
      { enableHighAccuracy: true, maximumAge: 5000, timeout: 30_000 },
    );
    // Keep the screen on while sharing: a phone's browser stops sharing when it locks.
    let lock: WakeLockSentinel | null = null;
    const keepAwake = () => {
      if (document.hidden || !navigator.wakeLock) return;
      navigator.wakeLock.request('screen').then(
        (l) => {
          // Sharing may have stopped while the lock was being granted.
          if (open) lock = l;
          else void l.release();
        },
        () => {},
      );
    };
    keepAwake();
    document.addEventListener('visibilitychange', keepAwake);
    return () => {
      open = false;
      navigator.geolocation.clearWatch(watch);
      document.removeEventListener('visibilitychange', keepAwake);
      void lock?.release();
      // Delete now, and again once a send that was on its way has landed (or the delete would be undone).
      void deleteMine();
      if (sending) void Promise.resolve(sending).then(() => deleteMine());
    };
  }, [sharing, live, event.id, supabase]);

  function share(on: boolean) {
    if (on && !('geolocation' in navigator)) {
      toast.error('This browser can’t share its location.');
      return;
    }
    setSharing(on);
  }

  function setLive(next: boolean) {
    startTransition(async () => {
      const result = await setCruiseLive({ eventId: event.id, live: next });
      if (!result.ok) {
        toast.error(result.error.message);
        return;
      }
      setConfirmEnd(false);
      // No toast: the screen says it ("Live now", the map taking the screen; or "The host ended the
      // cruise"), and one would sit over the bar's Share my location.
      await load();
    });
  }

  function locate() {
    const fly = (at: LatLng) => ready?.map.flyTo({ center: [at.lng, at.lat], zoom: 14 });
    if (me) {
      fly(me);
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (reading) => {
        const position = cruiseStopSchema.safeParse({
          lat: reading.coords.latitude,
          lng: reading.coords.longitude,
        });
        if (!position.success) return;
        setMe(position.data);
        fly(position.data);
      },
      () => toast.error('Couldn’t find where you are.'),
      { enableHighAccuracy: true, timeout: 15_000 },
    );
  }

  function showRoute() {
    const below = card.current?.offsetHeight;
    const room = below ? { ...padding, bottom: below + 24 } : padding;
    ready?.map.fitBounds(routeBounds(event.route.stops), { padding: room, maxZoom: 14 });
  }

  // The route and its pins.
  useEffect(() => {
    if (!ready) return;
    drawRouteLine(ready.map, event.route.line);
    const stops = event.route.stops;
    const pins = stops.map((s, i) =>
      new ready.mapbox.Marker({ element: stopPin(i, stops.length) })
        .setLngLat([s.lng, s.lat])
        .addTo(ready.map),
    );
    return () => pins.forEach((p) => p.remove());
  }, [ready, event.route]);

  // Everyone on the radar, and the viewer's own dot; a position 2 minutes old fades.
  useEffect(() => {
    if (!ready) return;
    const placed = markers.current;
    const shown = new Set<string>();
    const place = (key: string, at: LatLng, make: () => HTMLElement, faded: boolean) => {
      shown.add(key);
      const existing = placed.get(key);
      const marker = existing ?? new ready.mapbox.Marker({ element: make() });
      marker.setLngLat([at.lng, at.lat]);
      if (!existing) {
        marker.addTo(ready.map);
        placed.set(key, marker);
      }
      marker.getElement().style.opacity = faded ? '0.45' : '1';
    };
    for (const r of riders) {
      if (r.userId !== viewerId || !me)
        place(r.userId, r, () => riderPin(r.name), isStalePosition(r.updatedAt));
    }
    if (me) place('me', me, mePin, false);
    for (const [key, marker] of placed) {
      if (!shown.has(key)) {
        marker.remove();
        placed.delete(key);
      }
    }
  }, [ready, riders, me, viewerId]);

  const statusText = {
    live: 'Live now',
    ready: formatEventWhen(event.startsAt, event.endsAt, event.timezone),
    later: formatEventWhen(event.startsAt, event.endsAt, event.timezone),
    ended: 'The host ended the cruise',
    over: 'This cruise is over',
    cancelled: 'This event was cancelled',
  }[status];
  const sorted = [...riders].sort((a, b) =>
    a.userId === viewerId
      ? -1
      : b.userId === viewerId
        ? 1
        : me
          ? distanceMiles(me, a) - distanceMiles(me, b)
          : a.name.localeCompare(b.name),
  );
  const detail = (r: Rider) =>
    isStalePosition(r.updatedAt)
      ? `Last seen ${formatRelativeTime(r.updatedAt)} ago`
      : me && r.userId !== viewerId
        ? `${formatDistance(milesToMeters(distanceMiles(me, r)))} away`
        : 'Sharing';
  const eventHref = `/events/${event.id}` as Route;

  return (
    <div className="bg-muted fixed inset-0 z-50 overflow-hidden">
      {/* Mapbox makes the map's own box position: relative, so it fills a box of its own. */}
      <div className="absolute inset-0">
        <div ref={box} className="size-full" />
      </div>
      {failed && !ready ? (
        <p className="text-muted-foreground absolute inset-x-0 top-1/4 px-8 text-center text-sm">
          The map isn’t available right now. Everything else here still works.
        </p>
      ) : null}

      <div className="absolute top-[max(env(safe-area-inset-top),0.75rem)] right-3 flex flex-col gap-2">
        <Link href={eventHref} aria-label="Close Cruise Radar" className={roundButton}>
          <XIcon className="size-5" aria-hidden />
        </Link>
        <button type="button" aria-label="Show where I am" onClick={locate} className={roundButton}>
          <LocateFixedIcon className="size-5" aria-hidden />
        </button>
      </div>

      <section
        ref={card}
        aria-labelledby="radar-title"
        className={cn(
          'bg-background absolute inset-x-0 bottom-0 overflow-y-auto rounded-t-[28px] px-5 pt-0 pb-[max(env(safe-area-inset-bottom),1.25rem)] shadow-[0_-8px_30px_rgba(0,0,0,0.14)] sm:inset-x-auto sm:bottom-4 sm:left-4 sm:w-[400px] sm:rounded-[28px]',
          open && 'max-h-[62dvh]',
        )}
      >
        <button
          type="button"
          aria-label={open ? 'Hide details' : 'Show details'}
          aria-expanded={open}
          aria-controls="radar-details"
          onClick={() => setDetails({ phase, open: !open })}
          className="focus-visible:ring-ring/50 mx-auto -mb-1 grid h-11 w-24 place-items-center rounded-full outline-none focus-visible:ring-[3px]"
        >
          <span className="bg-muted-foreground/40 h-1.5 w-10 rounded-full" aria-hidden />
        </button>
        <div className="flex items-start gap-3">
          <div className="min-w-0 flex-1">
            {me && start ? (
              <p className="bg-muted inline-flex rounded-full px-2.5 py-1 text-xs font-semibold">
                {cruiseDistanceLabel(me, start)}
              </p>
            ) : null}
            <h1
              id="radar-title"
              className="font-display mt-2 text-2xl leading-tight font-extrabold tracking-tight break-words uppercase"
            >
              {event.title}
            </h1>
            <p className="mt-1 flex items-center gap-2 text-sm">
              <span
                className={cn(
                  'size-2.5 shrink-0 rounded-full',
                  live ? 'bg-emerald-500' : 'bg-muted-foreground/40',
                )}
                aria-hidden
              />
              <span>
                {statusText}
                {event.place ? ` · ${event.place}` : ''}
                {live && riders.length ? ` · ${riders.length} sharing` : ''}
              </span>
            </p>
            {open ? (
              <p className="text-muted-foreground mt-0.5 text-sm">
                {formatCruiseRoute(event.route)}
              </p>
            ) : null}
          </div>
          <button
            type="button"
            aria-label="Show the whole route"
            onClick={showRoute}
            className="focus-visible:ring-ring/50 grid size-12 shrink-0 place-items-center rounded-full bg-neutral-950 text-white outline-none focus-visible:ring-[3px] dark:bg-white dark:text-neutral-950"
          >
            <NavigationIcon className="size-5" aria-hidden />
          </button>
        </div>

        <div className="mt-3 flex items-center gap-3 rounded-2xl border px-4 py-3">
          <label htmlFor="share-location" className="min-w-0 flex-1">
            <span className="block font-semibold">Share my location</span>
            <span className="text-muted-foreground block text-sm">
              {!live
                ? 'You can share once the host starts the cruise.'
                : sharing
                  ? 'Everyone going sees where you are while this screen is open.'
                  : 'Everyone going to this cruise would see where you are while it’s live.'}
            </span>
          </label>
          <Switch
            id="share-location"
            checked={sharing && live}
            disabled={!live}
            onCheckedChange={share}
          />
        </div>

        <div id="radar-details" hidden={!open}>
          <ul className="mt-3 divide-y rounded-2xl border">
            {start ? (
              <li>
                <a
                  href={drivingDirectionsLink(start, apple)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="hover:bg-accent/60 flex items-center gap-3 px-4 py-3 font-semibold"
                >
                  <span className="flex-1">How to get there</span>
                  <ChevronRightIcon className="text-muted-foreground size-5" aria-hidden />
                </a>
              </li>
            ) : null}
            <li>
              <Link
                href={eventHref}
                className="hover:bg-accent/60 flex items-center gap-3 px-4 py-3 font-semibold"
              >
                <span className="flex-1">Details</span>
                <ChevronRightIcon className="text-muted-foreground size-5" aria-hidden />
              </Link>
            </li>
          </ul>

          {isHost && live ? (
            confirmEnd ? (
              <div className="bg-muted mt-4 flex flex-col gap-3 rounded-2xl p-4">
                <p className="text-sm font-semibold">
                  End the cruise for everyone? The locations shared on it are deleted.
                </p>
                <div className="flex gap-2">
                  <Button
                    variant="destructive"
                    className="flex-1"
                    disabled={pending}
                    onClick={() => setLive(false)}
                  >
                    End cruise
                  </Button>
                  <Button variant="outline" className="flex-1" onClick={() => setConfirmEnd(false)}>
                    Keep going
                  </Button>
                </div>
              </div>
            ) : (
              <Button
                variant="outline"
                className="mt-4 h-12 w-full rounded-xl"
                onClick={() => setConfirmEnd(true)}
              >
                End cruise
              </Button>
            )
          ) : isHost && (status === 'ready' || status === 'ended' || status === 'later') ? (
            <>
              <Button
                className="mt-4 h-12 w-full rounded-xl"
                disabled={pending || status === 'later'}
                onClick={() => setLive(true)}
              >
                Start cruise
              </Button>
              {status === 'later' ? (
                <p className="text-muted-foreground mt-2 text-sm">
                  You can start the cruise from 2 hours before it begins.
                </p>
              ) : null}
            </>
          ) : null}

          <h2 className="mt-5 text-sm font-semibold">
            On the radar{riders.length ? ` · ${riders.length}` : ''}
          </h2>
          {riders.length ? (
            <ul className="mt-2 flex flex-col gap-1" aria-label="Members sharing">
              {sorted.map((r) => (
                <li key={r.userId} className="flex items-center gap-3 py-1.5">
                  <UserAvatar
                    name={r.name}
                    path={r.avatarPath}
                    badge={r.badge}
                    className="size-9"
                  />
                  <span className="min-w-0 flex-1 truncate font-medium">
                    {r.userId === viewerId ? 'You' : r.name}
                  </span>
                  <span className="text-muted-foreground shrink-0 text-sm">{detail(r)}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-muted-foreground mt-1 text-sm">
              {live
                ? 'No one is sharing yet.'
                : 'Once the host starts the cruise, members going can share where they are.'}
            </p>
          )}
        </div>
      </section>
    </div>
  );
}
