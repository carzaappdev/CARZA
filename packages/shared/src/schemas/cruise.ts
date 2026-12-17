import { z } from 'zod';

/** Pins a host can put on a cruise: the start, the finish and the stops between them. */
export const CRUISE_MAX_STOPS = 12;
/** Points kept along the drawn route; a longer line from the map service is thinned to this. */
export const CRUISE_MAX_LINE_POINTS = 5000;

const lat = z.number().min(-90).max(90);
const lng = z.number().min(-180).max(180);

export const cruiseStopSchema = z.object({ lat, lng });

/** A cruise's route, as the database keeps it on the event (`events.cruise_route`). */
export const cruiseRouteSchema = z.object({
  stops: z
    .array(cruiseStopSchema)
    .min(2, 'Put a pin on the start and one on the finish.')
    .max(CRUISE_MAX_STOPS, `Up to ${CRUISE_MAX_STOPS} pins.`),
  /** The driving route through the stops, as [lng, lat] pairs. */
  line: z
    .array(z.tuple([lng, lat]))
    .min(2)
    .max(CRUISE_MAX_LINE_POINTS),
  distanceM: z.number().nonnegative(),
  durationS: z.number().nonnegative(),
});
export type CruiseRoute = z.infer<typeof cruiseRouteSchema>;

/** What a member's phone shares while they ride; the database keeps only the latest. */
export const cruisePositionSchema = z.object({
  lat,
  lng,
  heading: z.number().min(0).lt(360).nullable(),
  speed: z.number().min(0).max(150).nullable(),
  accuracy: z.number().min(0).max(10000).nullable(),
});
export type CruisePosition = z.infer<typeof cruisePositionSchema>;
