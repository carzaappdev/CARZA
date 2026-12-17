import { z } from 'zod';
import {
  CRUISE_MAX_LINE_POINTS,
  cruisePositionSchema,
  cruiseRouteSchema,
  type CruisePosition,
  type CruiseRoute,
} from '../schemas/cruise';
import { DEFAULT_SEARCH_RADIUS_MILES } from '../schemas/search';
import { formatDistance } from './format';
import { distanceMiles, milesToMeters, type LatLng } from './geo';

const HOUR_MS = 3_600_000;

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
  if (e.cancelledAt) return 'cancelled';
  if (now >= ends) return 'over';
  if (e.cruiseStartedAt && !e.cruiseEndedAt) return 'live';
  if (e.cruiseEndedAt) return 'ended';
  // The host can take it live from 2 hours before the start.
  return now >= starts - 2 * HOUR_MS ? 'ready' : 'later';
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

/** "Start", "Stop 1", …, "Finish". */
export const cruiseStopLabel = (index: number, count: number) =>
  index === 0 ? 'Start' : index === count - 1 ? 'Finish' : `Stop ${index}`;

/** "16 mi · about 30 min · 1 stop on the way" */
export function formatCruiseRoute(route: CruiseRoute) {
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

/**
 * What to share from a phone's reading. Heading, speed and accuracy are left out (null) when the phone
 * doesn't know them or reports something impossible; null when the place itself isn't valid.
 */
export function positionFromCoords(c: {
  latitude: number;
  longitude: number;
  heading: number | null;
  speed: number | null;
  accuracy: number | null;
}): CruisePosition | null {
  const known = (key: 'heading' | 'speed' | 'accuracy', value: number | null) =>
    cruisePositionSchema.shape[key].safeParse(value).success ? value : null;
  const position = cruisePositionSchema.safeParse({
    lat: c.latitude,
    lng: c.longitude,
    heading: known('heading', c.heading),
    speed: known('speed', c.speed),
    accuracy: known('accuracy', c.accuracy),
  });
  return position.success ? position.data : null;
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
