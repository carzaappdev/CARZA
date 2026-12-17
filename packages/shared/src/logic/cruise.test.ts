import { describe, expect, it } from 'vitest';
import { CRUISE_MAX_LINE_POINTS, cruiseRouteSchema } from '../schemas/cruise';
import {
  cruiseDistanceLabel,
  cruiseStatus,
  cruiseStopLabel,
  directionsUrl,
  drivingDirectionsLink,
  formatCruiseRoute,
  isStalePosition,
  positionFromCoords,
  routeFromDirections,
  shouldSendPosition,
} from './cruise';

const H = 3_600_000;
const now = Date.parse('2026-12-17T18:00:00Z');
const at = (ms: number) => new Date(now + ms).toISOString();
const event = (o: Partial<Parameters<typeof cruiseStatus>[0]> = {}) => ({
  startsAt: at(H),
  endsAt: at(4 * H),
  cancelledAt: null,
  cruiseStartedAt: null,
  cruiseEndedAt: null,
  ...o,
});

describe('cruiseStatus', () => {
  it('follows the host from 2 hours before the start until the event is over', () => {
    expect(cruiseStatus(event({ startsAt: at(3 * H) }), now)).toBe('later');
    expect(cruiseStatus(event(), now)).toBe('ready');
    expect(cruiseStatus(event({ cruiseStartedAt: at(-60_000) }), now)).toBe('live');
    expect(cruiseStatus(event({ cruiseStartedAt: at(-H), cruiseEndedAt: at(-1) }), now)).toBe(
      'ended',
    );
    expect(cruiseStatus(event({ cruiseStartedAt: at(-H), cancelledAt: at(-1) }), now)).toBe(
      'cancelled',
    );
    // Over at its end, or 6 hours after the start without one, live or not.
    expect(
      cruiseStatus(
        event({ startsAt: at(-5 * H), endsAt: at(-1), cruiseStartedAt: at(-5 * H) }),
        now,
      ),
    ).toBe('over');
    expect(cruiseStatus(event({ startsAt: at(-6 * H), endsAt: null }), now)).toBe('over');
    expect(cruiseStatus(event({ startsAt: at(-5 * H), endsAt: null }), now)).toBe('ready');
  });
});

const stops = [
  { lat: 30.261612345, lng: -97.745198765 },
  { lat: 30.3216, lng: -97.7731 },
];

describe('directions', () => {
  it('asks Mapbox for a driving route through the pins in order', () => {
    expect(directionsUrl(stops, 'pk.a b')).toBe(
      'https://api.mapbox.com/directions/v5/mapbox/driving/-97.7452,30.26161;-97.7731,30.3216?geometries=geojson&overview=full&access_token=pk.a%20b',
    );
  });

  it('keeps the first route, rounded, and thins a long line to what the event keeps', () => {
    const coordinates = Array.from({ length: 12_001 }, (_, i) => [-97.7 + i * 1e-5, 30.2]);
    const route = routeFromDirections(stops, {
      code: 'Ok',
      routes: [{ distance: 7512.4, duration: 899.6, geometry: { coordinates } }],
    });
    expect(route).not.toBeNull();
    expect(cruiseRouteSchema.parse(route)).toEqual(route);
    expect(route?.stops[0]).toEqual({ lat: 30.26161, lng: -97.7452 });
    expect(route?.distanceM).toBe(7512);
    expect(route?.durationS).toBe(900);
    expect(route?.line.length).toBeLessThanOrEqual(CRUISE_MAX_LINE_POINTS);
    expect(route?.line[0]).toEqual([-97.7, 30.2]);
    expect(route?.line.at(-1)).toEqual([-97.58, 30.2]);
  });

  it('gives nothing when Mapbox finds no way to drive there, or answers something else', () => {
    expect(routeFromDirections(stops, { code: 'NoRoute', routes: [] })).toBeNull();
    expect(routeFromDirections(stops, { message: 'Not Authorized - Invalid Token' })).toBeNull();
    expect(routeFromDirections(stops.slice(0, 1), { code: 'Ok', routes: [] })).toBeNull();
  });
});

describe('labels', () => {
  it('names the pins and sums up the route', () => {
    expect([0, 1, 2, 3].map((i) => cruiseStopLabel(i, 4))).toEqual([
      'Start',
      'Stop 1',
      'Stop 2',
      'Finish',
    ]);
    const line: [number, number][] = [
      [0, 0],
      [1, 1],
    ];
    expect(formatCruiseRoute({ stops, line, distanceM: 16_500, durationS: 1800 })).toBe(
      '10 mi · about 30 min',
    );
    expect(
      formatCruiseRoute({
        stops: [...stops, stops[0], stops[1]].filter((s) => s !== undefined),
        line,
        distanceM: 145_000,
        durationS: 9000,
      }),
    ).toBe('90 mi · about 2 hr 30 min · 2 stops on the way');
  });

  it('says how far the start is, near within 50 miles', () => {
    const austin = { lat: 30.2672, lng: -97.7431 };
    expect(cruiseDistanceLabel(austin, { lat: 30.3216, lng: -97.7731 })).toBe('Near · 4 mi');
    expect(cruiseDistanceLabel(austin, { lat: 40.7128, lng: -74.006 })).toBe('Far · 1,511 mi');
  });

  it('opens directions in Apple Maps on Apple devices and Google Maps elsewhere', () => {
    const to = { lat: 30.26, lng: -97.74 };
    expect(drivingDirectionsLink(to, true)).toBe(
      'https://maps.apple.com/?daddr=30.26,-97.74&dirflg=d',
    );
    expect(drivingDirectionsLink(to, false)).toBe(
      'https://www.google.com/maps/dir/?api=1&destination=30.26,-97.74&travelmode=driving',
    );
  });
});

describe('sharing a position', () => {
  const here = { lat: 30.2672, lng: -97.7431 };
  const metresNorth = (m: number) => ({ lat: here.lat + m / 111_320, lng: here.lng });

  it('sends every 5 seconds at most: when moved 15 m, or every 30 seconds standing still', () => {
    expect(shouldSendPosition(null, here, now)).toBe(true);
    const last = { ...here, at: now };
    expect(shouldSendPosition(last, metresNorth(500), now + 4999)).toBe(false);
    expect(shouldSendPosition(last, metresNorth(20), now + 5000)).toBe(true);
    expect(shouldSendPosition(last, metresNorth(5), now + 5000)).toBe(false);
    expect(shouldSendPosition(last, metresNorth(5), now + 30_000)).toBe(true);
  });

  it('shows a position as last seen after 2 minutes without news', () => {
    expect(isStalePosition(at(-119_000), now)).toBe(false);
    expect(isStalePosition(at(-121_000), now)).toBe(true);
  });
});

describe('positionFromCoords', () => {
  it('keeps what the phone knows and drops what it doesn’t or can’t be', () => {
    const c = { latitude: 30.26, longitude: -97.74, heading: 90, speed: 12.5, accuracy: 8 };
    expect(positionFromCoords(c)).toEqual({
      lat: 30.26,
      lng: -97.74,
      heading: 90,
      speed: 12.5,
      accuracy: 8,
    });
    // Standing still, a phone gives NaN for its heading.
    expect(positionFromCoords({ ...c, heading: Number.NaN, speed: 400, accuracy: null })).toEqual({
      lat: 30.26,
      lng: -97.74,
      heading: null,
      speed: null,
      accuracy: null,
    });
    expect(positionFromCoords({ ...c, latitude: 91 })).toBeNull();
  });
});
