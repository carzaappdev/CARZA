'use client';

import type { MapMouseEvent } from 'mapbox-gl';
import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { Loader2Icon, RotateCcwIcon, Undo2Icon } from 'lucide-react';
import {
  CRUISE_MAX_STOPS,
  directionsUrl,
  formatCruiseRoute,
  routeFromDirections,
  ZIP_CODE,
  type CruiseRoute,
  type LatLng,
} from '@carza/shared';
import { Button } from '@/components/ui/button';
import { createClient } from '@/lib/supabase/browser';
import { MAPBOX_TOKEN, drawRouteLine, routeBounds, stopPin, useCruiseMap } from './cruise-map';

const PADDING = { top: 40, bottom: 40, left: 40, right: 40 };

/**
 * The host puts the cruise's pins on a map, in order: the start, any stops on the way, the finish. Mapbox
 * draws the driving route through them; that route (pins, line, distance and time) is the value.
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
  const [stops, setStops] = useState<LatLng[]>(value?.stops ?? []);
  const [status, setStatus] = useState<'idle' | 'routing' | 'no-route' | 'offline'>('idle');
  const { ready, failed } = useCruiseMap(box, routeBounds(value?.stops ?? []), PADDING);
  const request = useRef(0);

  async function setPins(next: LatLng[]) {
    setStops(next);
    const id = ++request.current;
    if (next.length < 2 || !MAPBOX_TOKEN) {
      onChange(null);
      onBusy(false);
      setStatus('idle');
      return;
    }
    setStatus('routing');
    onBusy(true);
    try {
      const response = await fetch(directionsUrl(next, MAPBOX_TOKEN));
      const route = routeFromDirections(next, await response.json());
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

  const addPin = useEffectEvent((e: MapMouseEvent) => {
    // A tap on a pin (to drag it) or the second tap of a double tap (a zoom) isn't a new pin.
    const target = e.originalEvent.target;
    if (target instanceof Element && target.closest('.mapboxgl-marker')) return;
    if (e.originalEvent.detail > 1) return;
    if (stops.length < CRUISE_MAX_STOPS)
      void setPins([...stops, { lat: e.lngLat.lat, lng: e.lngLat.lng }]);
  });
  const movePin = useEffectEvent((index: number, to: LatLng) => {
    void setPins(stops.map((s, i) => (i === index ? to : s)));
  });

  useEffect(() => {
    if (!ready) return;
    const onClick = (e: MapMouseEvent) => addPin(e);
    ready.map.on('click', onClick);
    return () => {
      ready.map.off('click', onClick);
    };
  }, [ready]);

  useEffect(() => {
    if (!ready) return;
    const pins = stops.map((s, i) => {
      const pin = new ready.mapbox.Marker({ element: stopPin(i, stops.length), draggable: true })
        .setLngLat([s.lng, s.lat])
        .addTo(ready.map);
      pin.on('dragend', () => {
        const at = pin.getLngLat();
        movePin(i, { lat: at.lat, lng: at.lng });
      });
      return pin;
    });
    return () => pins.forEach((p) => p.remove());
  }, [ready, stops]);

  useEffect(() => {
    if (ready) drawRouteLine(ready.map, value?.line ?? null);
  }, [ready, value]);

  // With no pins yet, the map follows the event's ZIP code.
  const empty = stops.length === 0;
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

  const hint =
    failed && !ready
      ? 'The map isn’t available right now, so the route can’t be set.'
      : status === 'routing'
        ? 'Drawing the route…'
        : status === 'no-route'
          ? 'There’s no driving route between these pins. Move one and try again.'
          : status === 'offline'
            ? 'Couldn’t reach the map. Check your connection and try again.'
            : stops.length === 0
              ? 'Tap the map where the cruise starts.'
              : stops.length === 1
                ? `Now tap where it finishes. Add stops on the way in order, up to ${CRUISE_MAX_STOPS} pins.`
                : value
                  ? `${formatCruiseRoute(value)}. Drag a pin to move it.`
                  : '';

  return (
    <div className="flex flex-col gap-2">
      <div className="bg-muted relative aspect-[4/3] overflow-hidden rounded-2xl border sm:aspect-[16/10]">
        {/* Mapbox makes the map's own box position: relative, so it fills a box of its own. */}
        <div className="absolute inset-0">
          <div ref={box} className="size-full" />
        </div>
        {failed && !ready ? (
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
          <Button type="button" variant="outline" size="sm" onClick={() => void setPins(stops)}>
            <RotateCcwIcon aria-hidden />
            Retry
          </Button>
        ) : null}
        {stops.length ? (
          <>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => void setPins(stops.slice(0, -1))}
            >
              <Undo2Icon aria-hidden />
              Undo
            </Button>
            <Button type="button" variant="outline" size="sm" onClick={() => void setPins([])}>
              Clear
            </Button>
          </>
        ) : null}
      </div>
    </div>
  );
}
