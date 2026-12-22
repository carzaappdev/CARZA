'use client';

import 'mapbox-gl/dist/mapbox-gl.css';
import type mapboxgl from 'mapbox-gl';
import type { GeoJSONSource, LngLatBoundsLike, Map as MapboxMap } from 'mapbox-gl';
import { useTheme } from 'next-themes';
import { useEffect, useRef, useState, type RefObject } from 'react';
import { cruiseStopLabel, type CruiseRoute, type LatLng } from '@carza/shared';
import { clientEnv } from '@/env/client';

/** Cruise Radar's maps need Carza's public Mapbox token; without it they say so and the rest still works. */
export const MAPBOX_TOKEN = clientEnv.NEXT_PUBLIC_MAPBOX_TOKEN;

type Mapbox = typeof mapboxgl;
export type CruiseMap = { map: MapboxMap; mapbox: Mapbox };

/** The whole route (or the US, before there is one), with room for what sits over the map. */
export function routeBounds(points: LatLng[]): LngLatBoundsLike {
  if (!points.length) return [-125, 24, -66, 50];
  const lngs = points.map((p) => p.lng);
  const lats = points.map((p) => p.lat);
  return [Math.min(...lngs), Math.min(...lats), Math.max(...lngs), Math.max(...lats)];
}

/**
 * A Mapbox map in `container`, loaded on first use (the library is large), in the app's light or dark
 * look. `failed` once it can't load: no token, no connection, or Mapbox refused the token.
 */
export function useCruiseMap(
  container: RefObject<HTMLDivElement | null>,
  bounds: LngLatBoundsLike,
  padding: { top: number; bottom: number; left: number; right: number },
  /** Where Mapbox's logo and credits go: they must stay in sight, clear of whatever covers the map. */
  credits: 'top-left' | 'bottom-left' = 'bottom-left',
) {
  const { resolvedTheme } = useTheme();
  const dark = resolvedTheme === 'dark';
  const [ready, setReady] = useState<CruiseMap | null>(null);
  const [failed, setFailed] = useState(!MAPBOX_TOKEN);
  // Where the map opens and in which look: the first render's, read once when it's created.
  const opening = useRef({ bounds, padding, dark, credits });

  useEffect(() => {
    const el = container.current;
    if (!MAPBOX_TOKEN || !el) return;
    let map: MapboxMap | undefined;
    let gone = false;
    let loaded = false;
    import('mapbox-gl').then(
      ({ default: mapbox }) => {
        if (gone) return;
        const { bounds, padding, dark, credits } = opening.current;
        try {
          map = new mapbox.Map({
            container: el,
            accessToken: MAPBOX_TOKEN,
            style: 'mapbox://styles/mapbox/standard',
            config: {
              basemap: { lightPreset: dark ? 'night' : 'day', showPointOfInterestLabels: false },
            },
            bounds,
            fitBoundsOptions: { padding, maxZoom: 14 },
            pitchWithRotate: false,
            logoPosition: credits,
            attributionControl: false,
            // Map loads are still counted (that's how Mapbox bills); nothing more is sent.
            performanceMetricsCollection: false,
          });
        } catch {
          // No WebGL 2 here (an old phone, or switched off): the map can't run.
          setFailed(true);
          return;
        }
        const created = map;
        created.addControl(new mapbox.AttributionControl({ compact: true }), credits);
        created.on('load', () => {
          loaded = true;
          if (gone) return;
          setFailed(false);
          setReady({ map: created, mapbox });
        });
        // Before it has loaded, an error may mean it won't (a refused token, say), so the fallback shows;
        // a load after all puts the map back. Later errors are a missing tile or two, which Mapbox retries.
        created.on('error', () => {
          if (!loaded && !gone) setFailed(true);
        });
      },
      () => {
        if (!gone) setFailed(true);
      },
    );
    return () => {
      gone = true;
      map?.remove();
    };
  }, [container]);

  useEffect(() => {
    ready?.map.setConfigProperty('basemap', 'lightPreset', dark ? 'night' : 'day');
  }, [ready, dark]);

  return { ready, failed };
}

/** Draws (or redraws) the route's line, under the map's labels. */
export function drawRouteLine(map: MapboxMap, line: CruiseRoute['line'] | null) {
  const data = {
    type: 'Feature' as const,
    properties: {},
    geometry: { type: 'LineString' as const, coordinates: line ?? [] },
  };
  const source = map.getSource<GeoJSONSource>('cruise-route');
  if (source) {
    source.setData(data);
    return;
  }
  map.addSource('cruise-route', { type: 'geojson', data });
  const layout = { 'line-join': 'round', 'line-cap': 'round' } as const;
  map.addLayer({
    id: 'cruise-route-casing',
    type: 'line',
    source: 'cruise-route',
    slot: 'middle',
    layout,
    paint: { 'line-color': '#ffffff', 'line-width': 9 },
  });
  map.addLayer({
    id: 'cruise-route',
    type: 'line',
    source: 'cruise-route',
    slot: 'middle',
    layout,
    paint: { 'line-color': '#2563eb', 'line-width': 5 },
  });
}

/** A pin for a stop: "S" for the start, "F" for the finish, numbers between. */
export function stopPin(index: number, count: number) {
  const el = document.createElement('div');
  const label = cruiseStopLabel(index, count);
  el.className =
    'grid size-7 place-items-center rounded-full border-2 border-white bg-neutral-950 text-xs font-bold text-white shadow-md';
  el.textContent = label === 'Start' ? 'S' : label === 'Finish' ? 'F' : String(index);
  el.title = label;
  el.setAttribute('aria-label', label);
  return el;
}
