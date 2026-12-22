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
  placeSearchUrl,
  placesFromSearch,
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

  it('stays live 12 hours at most, and not once the event has been moved later', () => {
    const long = { startsAt: at(-13 * H), endsAt: at(24 * H) };
    expect(cruiseStatus(event({ ...long, cruiseStartedAt: at(-11 * H) }), now)).toBe('live');
    expect(cruiseStatus(event({ ...long, cruiseStartedAt: at(-12 * H) }), now)).toBe('ready');
    expect(cruiseStatus(event({ startsAt: at(24 * H), cruiseStartedAt: at(-H) }), now)).toBe(
      'later',
    );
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

describe('finding a place', () => {
  it('asks Mapbox for places in the US matching the words, nearest the map first', () => {
    expect(placeSearchUrl('  Costco West Valley ', 'pk.a b', stops[0] ?? null)).toBe(
      'https://api.mapbox.com/search/searchbox/v1/forward?q=Costco%20West%20Valley&country=us&language=en&limit=5&proximity=-97.7452%2C30.26161&access_token=pk.a%20b',
    );
    expect(placeSearchUrl('84101', 'pk.test', null)).toBe(
      'https://api.mapbox.com/search/searchbox/v1/forward?q=84101&country=us&language=en&limit=5&access_token=pk.test',
    );
  });

  it('lists the places found, leaving out any it can’t place on a map', () => {
    const feature = (properties: object, coordinates: unknown = [-111.9, 40.7]) => ({
      type: 'Feature',
      geometry: { type: 'Point', coordinates },
      properties,
    });
    expect(
      placesFromSearch({
        type: 'FeatureCollection',
        features: [
          feature({
            mapbox_id: 'a',
            name: 'Costco Wholesale',
            place_formatted: 'West Valley City, Utah',
          }),
          feature({ name: '123 Main St', full_address: '123 Main St, Salt Lake City, Utah' }),
          feature({ name: 'Nowhere' }, [500, 40.7]),
          feature({ place_formatted: 'No name' }),
          'not a feature',
        ],
      }),
    ).toEqual([
      {
        id: 'a',
        name: 'Costco Wholesale',
        detail: 'West Valley City, Utah',
        lat: 40.7,
        lng: -111.9,
      },
      {
        id: '1',
        name: '123 Main St',
        detail: '123 Main St, Salt Lake City, Utah',
        lat: 40.7,
        lng: -111.9,
      },
    ]);
    expect(placesFromSearch({ message: 'Not Authorized - Invalid Token' })).toEqual([]);
    expect(placesFromSearch(null)).toEqual([]);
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
    expect(formatCruiseRoute({ stops, distanceM: 16_500, durationS: 1800 })).toBe(
      '10 mi · about 30 min',
    );
    expect(
      formatCruiseRoute({
        stops: [...stops, stops[0], stops[1]].filter((s) => s !== undefined),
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
