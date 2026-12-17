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

/** What the event page shows of a route: everything but its line. */
export const cruiseSummarySchema = cruiseRouteSchema.pick({
  stops: true,
  distanceM: true,
  durationS: true,
});
export type CruiseSummary = z.infer<typeof cruiseSummarySchema>;
