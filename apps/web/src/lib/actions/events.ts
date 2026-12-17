'use server';

import { revalidatePath } from 'next/cache';
import {
  eventFormSchema,
  eventIdSchema,
  fail,
  ok,
  setCruiseLiveSchema,
  setRsvpCarsSchema,
  setRsvpSchema,
  updateEventSchema,
  type ActionResult,
} from '@carza/shared';
import { getUser } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';

type DbError = { code?: string; message?: string };

/** Maps database refusals (triggers, constraints, rate limits) to messages people can act on. */
function eventError(error: DbError, userId: string, op: string) {
  if (error.code === 'CZ429')
    return fail('RATE_LIMITED', 'You’ve created a lot of events today. Try again tomorrow.');
  if (error.code === '22023' && error.message?.includes('ZIP')) {
    return fail('VALIDATION', 'We don’t recognize that ZIP code.', {
      postalCode: ['We don’t recognize that ZIP code.'],
    });
  }
  if (error.code === '22023')
    return fail('VALIDATION', 'Pick a start time in the future.', {
      startsAt: ['Pick a start time in the future.'],
    });
  if (error.code === '42501') return fail('FORBIDDEN', 'This event can’t be changed.');
  console.error(`${op} failed`, { code: error.code, userId });
  return fail('INTERNAL', 'Couldn’t save the event. Try again.');
}

/** Refusals from the cruise functions (set_cruise_route, start_cruise, end_cruise). */
function cruiseError(error: DbError, userId: string, op: string, before = '') {
  const say = (code: Parameters<typeof fail>[0], message: string) => fail(code, before + message);
  if (error.code === 'CZ429')
    return say('RATE_LIMITED', 'You’ve changed the cruise a lot this hour. Try again later.');
  if (error.code === '55000')
    return say(
      'CONFLICT',
      op === 'startCruise'
        ? 'A cruise can go live from 2 hours before it starts until the event is over.'
        : 'This event is over, so its route can’t change.',
    );
  if (error.code === '22023') return say('VALIDATION', 'Add the cruise’s route first.');
  if (error.code === '42501') return say('FORBIDDEN', 'Only the host can do that.');
  console.error(`${op} failed`, { code: error.code, userId });
  return say('INTERNAL', 'Couldn’t update the cruise. Try again.');
}

function toRow(e: ReturnType<typeof eventFormSchema.parse>) {
  return {
    title: e.title,
    description: e.description,
    starts_at: e.startsAt,
    ends_at: e.endsAt,
    timezone: e.timezone,
    venue_name: e.venueName,
    address: e.address,
    postal_code: e.postalCode,
    capacity: e.capacity,
    cover_path: e.coverPath,
  };
}

function invalid(error: { issues: { path: PropertyKey[]; message: string }[] }) {
  const fieldErrors: Record<string, string[]> = {};
  for (const issue of error.issues) {
    const key = String(issue.path.at(-1) ?? 'form');
    (fieldErrors[key] ??= []).push(issue.message);
  }
  return fail('VALIDATION', 'Check the highlighted fields.', fieldErrors);
}

async function coverIsTheirs(path: string | null, userId: string) {
  if (!path) return true;
  if (!path.startsWith(`${userId}/`)) return false;
  const supabase = await createClient();
  const { data } = await supabase.storage.from('post-photos').exists(path);
  return data;
}

export async function createEvent(input: unknown): Promise<ActionResult<{ id: string }>> {
  const parsed = eventFormSchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error);
  const user = await getUser();
  if (!user) return fail('UNAUTHENTICATED', 'Sign in to host an event.');
  if (!(await coverIsTheirs(parsed.data.coverPath, user.id))) {
    return fail('VALIDATION', 'The cover photo didn’t finish uploading. Try adding it again.');
  }

  const supabase = await createClient();
  const { data, error } = await supabase
    .from('events')
    // A cruise's route goes in with the event; the database checks its shape.
    .insert({ ...toRow(parsed.data), cruise_route: parsed.data.cruiseRoute ?? null })
    .select('id')
    .single();
  if (error) return eventError(error, user.id, 'createEvent');
  revalidatePath('/events');
  return ok({ id: data.id });
}

export async function updateEvent(input: unknown): Promise<ActionResult<{ id: string }>> {
  const parsed = updateEventSchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error);
  const user = await getUser();
  if (!user) return fail('UNAUTHENTICATED', 'Sign in first.');
  const { eventId, event } = parsed.data;
  if (!(await coverIsTheirs(event.coverPath, user.id))) {
    return fail('VALIDATION', 'The cover photo didn’t finish uploading. Try adding it again.');
  }

  const supabase = await createClient();
  const { data, error } = await supabase
    .from('events')
    .update(toRow(event))
    .eq('id', eventId)
    .select('id');
  if (error) return eventError(error, user.id, 'updateEvent');
  if (data.length === 0) return fail('NOT_FOUND', 'That event isn’t yours or no longer exists.');
  // Left out when the host didn't touch it; null turns the cruise off.
  if (event.cruiseRoute !== undefined) {
    const route = await supabase.rpc('set_cruise_route', {
      p_event_id: eventId,
      p_route: event.cruiseRoute,
    });
    // The rest is saved by now: say so, so the host doesn't think nothing was.
    if (route.error)
      return cruiseError(route.error, user.id, 'updateEvent', 'Your other changes are saved. ');
  }
  revalidatePath('/events');
  revalidatePath(`/events/${eventId}`);
  return ok({ id: eventId });
}

/** The host takes the cruise live, or ends it (which deletes every position shared on it). */
export async function setCruiseLive(input: unknown): Promise<ActionResult<null>> {
  const parsed = setCruiseLiveSchema.safeParse(input);
  if (!parsed.success) return fail('VALIDATION', 'That request wasn’t valid.');
  const user = await getUser();
  if (!user) return fail('UNAUTHENTICATED', 'Sign in first.');

  const { eventId, live } = parsed.data;
  const supabase = await createClient();
  const { error } = await supabase.rpc(live ? 'start_cruise' : 'end_cruise', {
    p_event_id: eventId,
  });
  if (error) return cruiseError(error, user.id, live ? 'startCruise' : 'endCruise');
  revalidatePath(`/events/${eventId}`);
  return ok(null);
}

export async function cancelEvent(input: unknown): Promise<ActionResult<null>> {
  const parsed = eventIdSchema.safeParse(input);
  if (!parsed.success) return fail('VALIDATION', 'That request wasn’t valid.');
  const user = await getUser();
  if (!user) return fail('UNAUTHENTICATED', 'Sign in first.');

  const supabase = await createClient();
  const { data, error } = await supabase
    .from('events')
    // The database replaces this with its own clock.
    .update({ cancelled_at: new Date().toISOString() })
    .eq('id', parsed.data.eventId)
    .select('id');
  if (error) return eventError(error, user.id, 'cancelEvent');
  if (data.length === 0) return fail('NOT_FOUND', 'That event isn’t yours or no longer exists.');
  revalidatePath('/events');
  revalidatePath(`/events/${parsed.data.eventId}`);
  return ok(null);
}

export async function setRsvp(input: unknown): Promise<ActionResult<{ going: boolean }>> {
  const parsed = setRsvpSchema.safeParse(input);
  if (!parsed.success) return fail('VALIDATION', 'That request wasn’t valid.');
  const user = await getUser();
  if (!user) return fail('UNAUTHENTICATED', 'Sign in to RSVP.');

  const { eventId, going } = parsed.data;
  const supabase = await createClient();
  const { error } = going
    ? await supabase
        .from('event_rsvps')
        .upsert({ event_id: eventId }, { onConflict: 'event_id,user_id', ignoreDuplicates: true })
    : await supabase.from('event_rsvps').delete().eq('event_id', eventId).eq('user_id', user.id);
  if (error) {
    if (error.code === 'CZ409') return fail('CONFLICT', 'Sorry, this event is full.');
    if (error.code === 'CZ429') return fail('RATE_LIMITED', 'Slow down a little and try again.');
    if (error.code === '22023')
      return fail(
        'CONFLICT',
        error.message.includes('cancelled') ? 'This event was cancelled.' : 'This event has ended.',
      );
    if (error.code === '23503') return fail('NOT_FOUND', 'That event no longer exists.');
    console.error('setRsvp failed', { code: error.code, userId: user.id });
    return fail('INTERNAL', 'Couldn’t update your RSVP. Try again.');
  }
  revalidatePath(`/events/${eventId}`);
  revalidatePath('/events');
  return ok({ going });
}

/** Replace the cars from your garage you're bringing to an event you're going to. */
export async function setRsvpCars(input: unknown): Promise<ActionResult<null>> {
  const parsed = setRsvpCarsSchema.safeParse(input);
  if (!parsed.success) return fail('VALIDATION', 'Pick up to 3 cars from your garage.');
  const user = await getUser();
  if (!user) return fail('UNAUTHENTICATED', 'Sign in to bring a car.');

  const { eventId, carIds } = parsed.data;
  const supabase = await createClient();
  const { error } = await supabase.rpc('set_event_rsvp_cars', {
    p_event_id: eventId,
    p_car_ids: carIds,
  });
  if (error) {
    if (error.code === 'CZ409') return fail('CONFLICT', 'You can bring up to 3 cars.');
    if (error.code === 'CZ429') return fail('RATE_LIMITED', 'Slow down a little and try again.');
    if (error.code === '22023')
      return fail(
        'CONFLICT',
        error.message.includes('cancelled') ? 'This event was cancelled.' : 'This event has ended.',
      );
    // Not going any more, or a car that isn't in your garage.
    if (error.code === '23503')
      return fail('CONFLICT', 'RSVP first, and pick cars from your own garage.');
    console.error('setRsvpCars failed', { code: error.code, userId: user.id });
    return fail('INTERNAL', 'Couldn’t save your cars. Try again.');
  }
  revalidatePath(`/events/${eventId}`);
  return ok(null);
}
