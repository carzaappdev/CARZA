'use client';

import type { MapMouseEvent } from 'mapbox-gl';
import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { Loader2Icon, PlusIcon, RotateCcwIcon, SearchIcon, XIcon } from 'lucide-react';
import {
  CRUISE_MAX_STOPS,
  cruiseStopLabel,
  directionsUrl,
  formatCruiseRoute,
  placeSearchUrl,
  placesFromSearch,
  routeFromDirections,
  ZIP_CODE,
  type CruiseRoute,
  type FoundPlace,
  type LatLng,
} from '@carza/shared';
import { Button } from '@/components/ui/button';
import { createClient } from '@/lib/supabase/browser';
import { cn } from '@/lib/utils';
import { MAPBOX_TOKEN, drawRouteLine, routeBounds, stopPin, useCruiseMap } from './cruise-map';

const PADDING = { top: 40, bottom: 40, left: 40, right: 40 };
// 16px type, so a phone doesn't zoom the page in while the host types.
const searchClass =
  'bg-background focus-visible:ring-ring/50 h-11 w-full rounded-lg border pr-11 pl-3 text-base outline-none focus-visible:ring-[3px] [&::-webkit-search-cancel-button]:hidden';

/** "the start", "stop 1", "the finish": a place on the route, inside a sentence. */
const placeName = (index: number, count: number) => {
  const label = cruiseStopLabel(index, count);
  return label.startsWith('Stop') ? label.toLowerCase() : `the ${label.toLowerCase()}`;
};

/**
 * The host sets the cruise's places in order: the start, any stops on the way, the finish. Each is
 * searched for by name or address, which takes the map there, and pinned with a tap on the exact spot
 * (what Mapbox finds can't be kept: the owner's choice, 2026-12-20); a tap on the map alone pins the next
 * place. Mapbox draws the driving route through the pins; that route (pins, line, distance and time) is
 * the value.
 */
export function CruiseRouteEditor({
  value,
  onChange,
  onBusy,
  postalCode,
}: {
  value: CruiseRoute | null;
  onChange: (route: CruiseRoute | null) => void;
  /** True while Mapbox is drawing the route for new pins: saving waits for it. */
  onBusy: (busy: boolean) => void;
  /** The event's ZIP code: the map goes there while there are no pins. */
  postalCode: string;
}) {
  const box = useRef<HTMLDivElement>(null);
  // One entry per place, in order; null until it has its pin. The words typed to find each are never kept.
  const [pins, setPins] = useState<(LatLng | null)[]>(value?.stops ?? [null, null]);
  const [texts, setTexts] = useState<string[]>(() => pins.map(() => ''));
  // A place picked from a search, waiting for the tap on its exact spot.
  const [aiming, setAiming] = useState<{ index: number; place: FoundPlace } | null>(null);
  const [found, setFound] = useState<{ index: number; places: FoundPlace[]; note: string } | null>(
    null,
  );
  const [searching, setSearching] = useState<number | null>(null);
  const [status, setStatus] = useState<'idle' | 'routing' | 'no-route' | 'offline'>('idle');
  const { ready, failed } = useCruiseMap(box, routeBounds(value?.stops ?? []), PADDING);
  const request = useRef(0);
  const searches = useRef(0);

  async function update(next: (LatLng | null)[]) {
    setPins(next);
    const id = ++request.current;
    const stops = next.every((p): p is LatLng => p !== null) ? next : null;
    if (!stops || stops.length < 2 || !MAPBOX_TOKEN) {
      onChange(null);
      onBusy(false);
      setStatus('idle');
      return;
    }
    setStatus('routing');
    onBusy(true);
    try {
      const response = await fetch(directionsUrl(stops, MAPBOX_TOKEN));
      const route = routeFromDirections(stops, await response.json());
      if (id !== request.current) return;
      onChange(route);
      setStatus(route ? 'idle' : 'no-route');
    } catch {
      if (id !== request.current) return;
      onChange(null);
      setStatus('offline');
    }
    onBusy(false);
  }

  const pin = (index: number, at: LatLng | null) =>
    void update(pins.map((p, i) => (i === index ? at : p)));

  /** Adds or removes a place: the list's numbering changes, so a search or a pick in progress goes. */
  function reshape(next: (LatLng | null)[], nextTexts: string[]) {
    searches.current++;
    setSearching(null);
    setAiming(null);
    setFound(null);
    setTexts(nextTexts);
    void update(next);
  }

  /** A stop on the way goes; the start or the finish only loses its pin. */
  function clear(index: number, middle: boolean) {
    if (middle) {
      reshape(
        pins.filter((_, i) => i !== index),
        texts.filter((_, i) => i !== index),
      );
      return;
    }
    setTexts((t) => t.map((x, i) => (i === index ? '' : x)));
    if (aiming?.index === index) setAiming(null);
    if (found?.index === index) setFound(null);
    pin(index, null);
  }

  async function search(index: number) {
    const words = texts[index]?.trim() ?? '';
    if (words.length < 2 || !MAPBOX_TOKEN) return;
    const id = ++searches.current;
    setSearching(index);
    setFound(null);
    const center = ready?.map.getCenter();
    let places: FoundPlace[] = [];
    let note = '';
    try {
      const near = center ? { lat: center.lat, lng: center.lng } : null;
      const response = await fetch(placeSearchUrl(words, MAPBOX_TOKEN, near));
      // Mapbox refusing (the key, or too many searches) isn't "nothing found".
      if (!response.ok) throw new Error(`Mapbox answered ${response.status}`);
      places = placesFromSearch(await response.json());
      if (!places.length) note = 'Nothing found. Try a street address, a city or a ZIP code.';
    } catch {
      note = 'Couldn’t search right now. Check your connection and try again.';
    }
    if (id !== searches.current) return;
    setSearching(null);
    setFound({ index, places, note });
  }

  function pick(index: number, place: FoundPlace) {
    setTexts((t) => t.map((x, i) => (i === index ? place.name : x)));
    setFound(null);
    setAiming({ index, place });
    // The map in sight and in focus for the tap, which puts the keyboard away.
    box.current?.scrollIntoView({ block: 'center', behavior: 'smooth' });
    ready?.map.getCanvas().focus({ preventScroll: true });
  }

  const tap = useEffectEvent((e: MapMouseEvent) => {
    // A tap on a pin (to drag it) or the second tap of a double tap (a zoom) isn't a place.
    const target = e.originalEvent.target;
    if (target instanceof Element && target.closest('.mapboxgl-marker')) return;
    if (e.originalEvent.detail > 1) return;
    const index = aiming?.index ?? pins.findIndex((p) => !p);
    if (index < 0) return;
    setAiming(null);
    pin(index, { lat: e.lngLat.lat, lng: e.lngLat.lng });
  });
  const drag = useEffectEvent((index: number, to: LatLng) => pin(index, to));

  useEffect(() => {
    if (!ready) return;
    const onClick = (e: MapMouseEvent) => tap(e);
    ready.map.on('click', onClick);
    return () => {
      ready.map.off('click', onClick);
    };
  }, [ready]);

  useEffect(() => {
    if (!ready) return;
    const markers = pins.flatMap((at, i) => {
      if (!at) return [];
      const marker = new ready.mapbox.Marker({ element: stopPin(i, pins.length), draggable: true })
        .setLngLat([at.lng, at.lat])
        .addTo(ready.map);
      marker.on('dragend', () => {
        const to = marker.getLngLat();
        drag(i, { lat: to.lat, lng: to.lng });
      });
      return [marker];
    });
    return () => markers.forEach((m) => m.remove());
  }, [ready, pins]);

  // The place picked from a search: the map goes there and rings it until the host taps the spot.
  useEffect(() => {
    if (!ready || !aiming) return;
    const { lat, lng } = aiming.place;
    ready.map.flyTo({ center: [lng, lat], zoom: 16 });
    const ring = document.createElement('div');
    ring.className = 'size-12 rounded-full border-4 border-blue-600/70 bg-blue-600/15';
    // The tap goes through the ring to the map.
    ring.style.pointerEvents = 'none';
    const marker = new ready.mapbox.Marker({ element: ring })
      .setLngLat([lng, lat])
      .addTo(ready.map);
    return () => {
      marker.remove();
    };
  }, [ready, aiming]);

  useEffect(() => {
    if (ready) drawRouteLine(ready.map, value?.line ?? null);
  }, [ready, value]);

  // With no pins yet, the map follows the event's ZIP code.
  const empty = pins.every((p) => !p);
  useEffect(() => {
    if (!ready || !empty || !ZIP_CODE.test(postalCode)) return;
    let gone = false;
    void createClient()
      .from('postal_codes')
      .select('lat, lng')
      .eq('code', postalCode)
      .maybeSingle()
      .then(({ data }) => {
        if (data && !gone) ready.map.flyTo({ center: [data.lng, data.lat], zoom: 11 });
      });
    return () => {
      gone = true;
    };
  }, [ready, empty, postalCode]);

  const count = pins.length;
  const next = pins.findIndex((p) => !p);
  const unavailable = failed && !ready;
  const hint = unavailable
    ? 'The map isn’t available right now, so the route can’t be set.'
    : aiming
      ? `Now tap the map on the exact spot for ${placeName(aiming.index, count)}.`
      : status === 'routing'
        ? 'Drawing the route…'
        : status === 'no-route'
          ? 'There’s no driving route between these pins. Move one and try again.'
          : status === 'offline'
            ? 'Couldn’t reach the map. Check your connection and try again.'
            : empty
              ? 'Search for where the cruise starts and finishes, or tap the map.'
              : next >= 0
                ? `Next, ${placeName(next, count)}: search for it, or tap the map.`
                : value
                  ? `${formatCruiseRoute(value)}. Drag a pin to move it.`
                  : '';

  return (
    <div className="flex flex-col gap-3">
      {unavailable ? null : (
        <>
          <ol className="flex flex-col gap-2" aria-label="Route">
            {pins.map((at, i) => {
              const label = cruiseStopLabel(i, count);
              const name = placeName(i, count);
              const middle = i > 0 && i < count - 1;
              return (
                <li key={i} className="flex flex-col gap-1">
                  <div className="flex items-center gap-2">
                    <span
                      aria-hidden
                      className={cn(
                        'grid size-7 shrink-0 place-items-center rounded-full text-xs font-bold',
                        at
                          ? 'bg-neutral-950 text-white dark:bg-white dark:text-neutral-950'
                          : 'text-muted-foreground border-2 border-dashed',
                      )}
                    >
                      {i === 0 ? 'S' : i === count - 1 ? 'F' : i}
                    </span>
                    <div className="relative min-w-0 flex-1">
                      <input
                        type="search"
                        enterKeyHint="search"
                        autoComplete="off"
                        maxLength={256}
                        value={texts[i] ?? ''}
                        onChange={(e) => {
                          const words = e.target.value;
                          setTexts((t) => t.map((x, j) => (j === i ? words : x)));
                        }}
                        onKeyDown={(e) => {
                          // Enter searches; it mustn't send the event's form.
                          if (e.key !== 'Enter') return;
                          e.preventDefault();
                          void search(i);
                        }}
                        placeholder={at ? 'Pinned · search to move' : `Search for ${name}`}
                        aria-label={`${label}: search for a place`}
                        className={searchClass}
                      />
                      <button
                        type="button"
                        aria-label={`Search for ${name}`}
                        onClick={() => void search(i)}
                        className="text-muted-foreground hover:text-foreground focus-visible:ring-ring/50 absolute inset-y-0 right-0 grid w-11 place-items-center rounded-r-lg outline-none focus-visible:ring-[3px]"
                      >
                        {searching === i ? (
                          <Loader2Icon className="size-4 animate-spin" aria-hidden />
                        ) : (
                          <SearchIcon className="size-4" aria-hidden />
                        )}
                      </button>
                    </div>
                    {middle || at ? (
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        aria-label={middle ? `Remove ${name}` : `Clear ${name}`}
                        onClick={() => clear(i, middle)}
                      >
                        <XIcon aria-hidden />
                      </Button>
                    ) : (
                      <span className="size-9 shrink-0" aria-hidden />
                    )}
                  </div>
                  <div aria-live="polite">
                    {found?.index === i ? (
                      found.places.length ? (
                        <ul
                          aria-label={`Places found for ${name}`}
                          className="ml-9 divide-y overflow-hidden rounded-xl border"
                        >
                          {found.places.map((place) => (
                            <li key={place.id}>
                              <button
                                type="button"
                                onClick={() => pick(i, place)}
                                className="hover:bg-accent focus-visible:bg-accent flex w-full flex-col items-start px-3 py-2 text-left outline-none"
                              >
                                <span className="font-medium">{place.name}</span>
                                {place.detail ? (
                                  <span className="text-muted-foreground text-sm">
                                    {place.detail}
                                  </span>
                                ) : null}
                              </button>
                            </li>
                          ))}
                        </ul>
                      ) : (
                        <p className="text-muted-foreground ml-9 text-sm">{found.note}</p>
                      )
                    ) : null}
                  </div>
                </li>
              );
            })}
          </ol>
          {count < CRUISE_MAX_STOPS ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="self-start"
              onClick={() =>
                reshape(
                  [...pins.slice(0, -1), null, ...pins.slice(-1)],
                  [...texts.slice(0, -1), '', ...texts.slice(-1)],
                )
              }
            >
              <PlusIcon aria-hidden />
              Add stop
            </Button>
          ) : null}
        </>
      )}
      <div className="bg-muted relative aspect-[4/3] overflow-hidden rounded-2xl border sm:aspect-[16/10]">
        {/* Mapbox makes the map's own box position: relative, so it fills a box of its own. */}
        <div className="absolute inset-0">
          <div ref={box} className="size-full" />
        </div>
        {unavailable ? (
          <p className="text-muted-foreground absolute inset-0 grid place-items-center p-6 text-center text-sm">
            The map isn’t available right now.
          </p>
        ) : !ready ? (
          <Loader2Icon
            className="text-muted-foreground absolute inset-0 m-auto size-6 animate-spin"
            aria-label="Loading the map"
          />
        ) : null}
      </div>
      <div className="flex items-start gap-2">
        <p className="text-muted-foreground flex-1 text-sm" aria-live="polite">
          {hint}
        </p>
        {status === 'offline' ? (
          <Button type="button" variant="outline" size="sm" onClick={() => void update(pins)}>
            <RotateCcwIcon aria-hidden />
            Retry
          </Button>
        ) : null}
      </div>
    </div>
  );
}
