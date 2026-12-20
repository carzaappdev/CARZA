import { z } from 'zod';
import {
  CRUISE_MAX_LINE_POINTS,
  cruiseRouteSchema,
  cruiseStopSchema,
  type CruiseRoute,
  type CruiseSummary,
} from '../schemas/cruise';
import { DEFAULT_SEARCH_RADIUS_MILES } from '../schemas/search';
import { formatDistance } from './format';
import { distanceMiles, milesToMeters, type LatLng } from './geo';

const HOUR_MS = 3_600_000;
/** A cruise stays live 12 hours at most from when the host starts it. */
export const CRUISE_LIVE_HOURS = 12;

/** Where a cruise stands. The database applies the same rules (`private.cruise_is_live`, `start_cruise`). */
export type CruiseStatus = 'cancelled' | 'over' | 'live' | 'ended' | 'ready' | 'later';

export function cruiseStatus(
  e: {
    startsAt: string;
    endsAt: string | null;
    cancelledAt: string | null;
    cruiseStartedAt: string | null;
    cruiseEndedAt: string | null;
  },
  now = Date.now(),
): CruiseStatus {
  const starts = Date.parse(e.startsAt);
  // An event is over at its end, or 6 hours after its start when it has none.
  const ends = e.endsAt ? Date.parse(e.endsAt) : starts + 6 * HOUR_MS;
  // The host can take it live from 2 hours before the start.
  const opens = starts - 2 * HOUR_MS;
  if (e.cancelledAt) return 'cancelled';
  if (now >= ends) return 'over';
  if (e.cruiseEndedAt) return 'ended';
  if (
    e.cruiseStartedAt &&
    now >= opens &&
    now < Date.parse(e.cruiseStartedAt) + CRUISE_LIVE_HOURS * HOUR_MS
  )
    return 'live';
  return now >= opens ? 'ready' : 'later';
}

/** Coordinates to about a metre: plenty for a route, and a smaller route to keep. */
const round = (n: number) => Math.round(n * 1e5) / 1e5;

/** Mapbox's driving directions through the pins, as a line on the map. */
export function directionsUrl(stops: LatLng[], token: string) {
  const path = stops.map((s) => `${round(s.lng)},${round(s.lat)}`).join(';');
  return `https://api.mapbox.com/directions/v5/mapbox/driving/${path}?geometries=geojson&overview=full&access_token=${encodeURIComponent(token)}`;
}

const directionsResponse = z.object({
  code: z.string(),
  routes: z
    .array(
      z.object({
        distance: z.number(),
        duration: z.number(),
        geometry: z.object({ coordinates: z.array(z.tuple([z.number(), z.number()])) }),
      }),
    )
    .optional(),
});

/** Every n-th point, and the last, so a long line fits what the event keeps. */
function thin(line: [number, number][]) {
  if (line.length <= CRUISE_MAX_LINE_POINTS) return line;
  const step = Math.ceil(line.length / (CRUISE_MAX_LINE_POINTS - 1));
  const kept = line.filter((_, i) => i % step === 0);
  const last = line[line.length - 1];
  if (last && kept[kept.length - 1] !== last) kept.push(last);
  return kept;
}

/** The route to keep from Mapbox's answer, or null when it found no way to drive between the pins. */
export function routeFromDirections(stops: LatLng[], body: unknown): CruiseRoute | null {
  const parsed = directionsResponse.safeParse(body);
  const best = parsed.success && parsed.data.code === 'Ok' ? parsed.data.routes?.[0] : undefined;
  if (!best) return null;
  const route = cruiseRouteSchema.safeParse({
    stops: stops.map((s) => ({ lat: round(s.lat), lng: round(s.lng) })),
    line: thin(best.geometry.coordinates.map(([x, y]) => [round(x), round(y)])),
    distanceM: Math.round(best.distance),
    durationS: Math.round(best.duration),
  });
  return route.success ? route.data : null;
}

/**
 * Mapbox's search for a place a host types (a business, an address, a city or a ZIP code), the ones near
 * `near` first. What it finds only takes the map there: Mapbox's terms don't let Carza keep it, so the
 * host taps the exact spot to put the pin (the owner's choice, 2026-12-20).
 */
export function placeSearchUrl(query: string, token: string, near: LatLng | null) {
  const params: [string, string][] = [
    ['q', query.trim().slice(0, 256)],
    ['country', 'us'],
    ['language', 'en'],
    ['limit', '5'],
    ...(near ? [['proximity', `${round(near.lng)},${round(near.lat)}`] as [string, string]] : []),
    ['access_token', token],
  ];
  const search = params.map(([key, value]) => `${key}=${encodeURIComponent(value)}`).join('&');
  return `https://api.mapbox.com/search/searchbox/v1/forward?${search}`;
}

export type FoundPlace = LatLng & { id: string; name: string; detail: string | null };

const foundFeature = z.object({
  geometry: z.object({ coordinates: z.array(z.number()).min(2) }),
  properties: z.object({
    mapbox_id: z.string().optional(),
    name: z.string().min(1),
    place_formatted: z.string().optional(),
    full_address: z.string().optional(),
  }),
});

/** The places in Mapbox's answer; one it describes oddly is left out, not the whole answer. */
export function placesFromSearch(body: unknown): FoundPlace[] {
  const parsed = z.object({ features: z.array(z.unknown()) }).safeParse(body);
  if (!parsed.success) return [];
  return parsed.data.features.flatMap((feature, i) => {
    const found = foundFeature.safeParse(feature);
    if (!found.success) return [];
    const [lng, lat] = found.data.geometry.coordinates;
    const at = cruiseStopSchema.safeParse({ lat, lng });
    if (!at.success) return [];
    const { mapbox_id, name, place_formatted, full_address } = found.data.properties;
    return [
      {
        id: mapbox_id ?? String(i),
        name,
        detail: place_formatted ?? full_address ?? null,
        ...at.data,
      },
    ];
  });
}

/** "Start", "Stop 1", …, "Finish". */
export const cruiseStopLabel = (index: number, count: number) =>
  index === 0 ? 'Start' : index === count - 1 ? 'Finish' : `Stop ${index}`;

/** "16 mi · about 30 min · 1 stop on the way" */
export function formatCruiseRoute(route: CruiseSummary) {
  const minutes = Math.max(1, Math.round(route.durationS / 60));
  const time =
    minutes < 60
      ? `about ${minutes} min`
      : `about ${Math.floor(minutes / 60)} hr${minutes % 60 ? ` ${minutes % 60} min` : ''}`;
  const stops = route.stops.length - 2;
  return [
    formatDistance(route.distanceM),
    time,
    stops > 0 ? `${stops} ${stops === 1 ? 'stop' : 'stops'} on the way` : null,
  ]
    .filter(Boolean)
    .join(' · ');
}

/** A phone sends at most every 5 seconds: when it has moved 15 m, or every 30 seconds standing still. */
export const CRUISE_SEND_MS = 5000;
export function shouldSendPosition(
  last: (LatLng & { at: number }) | null,
  next: LatLng,
  now = Date.now(),
) {
  if (!last) return true;
  const elapsed = now - last.at;
  if (elapsed < CRUISE_SEND_MS) return false;
  return elapsed >= 30_000 || milesToMeters(distanceMiles(last, next)) >= 15;
}

/** A position not updated for 2 minutes is shown as last seen, not as where someone is. */
export const isStalePosition = (updatedAt: string, now = Date.now()) =>
  now - Date.parse(updatedAt) > 2 * 60_000;

/** "Near · 3 mi" within Carza's local 50 miles, "Far · 1,204 mi" beyond. */
export function cruiseDistanceLabel(from: LatLng, to: LatLng) {
  const miles = distanceMiles(from, to);
  return `${miles <= DEFAULT_SEARCH_RADIUS_MILES ? 'Near' : 'Far'} · ${formatDistance(milesToMeters(miles))}`;
}

/** Turn-by-turn driving directions in the phone's own maps app: Apple Maps on Apple devices. */
export function drivingDirectionsLink(to: LatLng, apple: boolean) {
  const at = `${to.lat},${to.lng}`;
  return apple
    ? `https://maps.apple.com/?daddr=${at}&dirflg=d`
    : `https://www.google.com/maps/dir/?api=1&destination=${at}&travelmode=driving`;
}
