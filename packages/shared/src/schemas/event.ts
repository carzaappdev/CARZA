import { z } from 'zod';
import { cruiseRouteSchema } from './cruise';
import { ZIP_CODE } from './search';

const imagePath = z.string().regex(/^[0-9a-f-]{36}\/[0-9a-f-]{36}\.(jpg|png|webp)$/);
const optionalText = (max: number, message: string) =>
  z
    .string()
    .trim()
    .max(max, message)
    .transform((v) => (v === '' ? null : v))
    .nullable();

/** Host or edit an event. Times are instants (ISO with offset); `timezone` is where the event happens. */
const eventFields = z
  .object({
    title: z
      .string()
      .trim()
      .min(3, 'Give it a name (3+ characters).')
      .max(100, 'Up to 100 characters.'),
    description: z.string().trim().max(2000, 'Up to 2,000 characters.'),
    startsAt: z.iso.datetime({ offset: true, message: 'Pick a start date and time.' }),
    endsAt: z.iso.datetime({ offset: true }).nullable(),
    timezone: z.string().min(1).max(64),
    venueName: z
      .string()
      .trim()
      .min(1, 'Where is it? Add a place name.')
      .max(100, 'Up to 100 characters.'),
    address: optionalText(200, 'Up to 200 characters.'),
    postalCode: z.string().trim().regex(ZIP_CODE, 'Enter a 5-digit ZIP code.'),
    capacity: z.int().min(1, 'At least 1.').max(10000, 'Up to 10,000.').nullable(),
    coverPath: imagePath.nullable(),
    /** A cruise's route (null: not a cruise). Left out of an edit, the route stays as it is. */
    cruiseRoute: cruiseRouteSchema.nullable().optional(),
    /** Invite only: the host and the people invited are the only ones who see it. */
    isPrivate: z.boolean().default(false),
  })
  .refine((e) => !e.endsAt || new Date(e.endsAt) > new Date(e.startsAt), {
    message: 'The end must be after the start.',
    path: ['endsAt'],
  })
  .refine(
    (e) =>
      !e.endsAt || new Date(e.endsAt).getTime() - new Date(e.startsAt).getTime() <= 7 * 86_400_000,
    { message: 'Events can run up to 7 days.', path: ['endsAt'] },
  );

/** A new event must start in the future. */
export const eventFormSchema = eventFields.refine(
  (e) => new Date(e.startsAt).getTime() > Date.now(),
  { message: 'The start time has already passed.', path: ['startsAt'] },
);
export type EventFormInput = z.input<typeof eventFormSchema>;

export const eventIdSchema = z.object({ eventId: z.guid() });
export const setRsvpSchema = z.object({ eventId: z.guid(), going: z.boolean() });
/** The host takes a cruise live (true) or ends it (false). */
export const setCruiseLiveSchema = z.object({ eventId: z.guid(), live: z.boolean() });
/** Cars from your garage you're bringing to an event you're going to. */
export const EVENT_MAX_CARS = 3;
export const setRsvpCarsSchema = z.object({
  eventId: z.guid(),
  carIds: z.array(z.guid()).max(EVENT_MAX_CARS),
});
/** Edits may keep a start time that has passed (the meet is under way); the database refuses moving one into the past. */
export const updateEventSchema = z.object({ eventId: z.guid(), event: eventFields });

/** A private event's guest list: the host picks up to 3 admins from it, who invite and remove guests too. */
export const EVENT_MAX_ADMINS = 3;
export const EVENT_MAX_GUESTS = 500;
export const eventGuestSchema = z.object({ eventId: z.guid(), userId: z.guid() });
export const setGuestAdminSchema = eventGuestSchema.extend({ admin: z.boolean() });
export const setInviteLinkSchema = z.object({ eventId: z.guid(), on: z.boolean() });
/** The secret in a private event's link (`/events/<id>?invite=<token>`): 24 URL-safe characters. */
export const inviteTokenSchema = z.string().regex(/^[A-Za-z0-9_-]{24}$/);
export const joinByLinkSchema = z.object({ eventId: z.guid(), token: inviteTokenSchema });
