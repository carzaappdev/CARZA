'use server';

import { revalidatePath } from 'next/cache';
import { searchPeople } from '@carza/db';
import {
  eventFormSchema,
  eventGuestSchema,
  eventIdSchema,
  fail,
  joinByLinkSchema,
  ok,
  setCruiseLiveSchema,
  peopleQuerySchema,
  setGuestAdminSchema,
  setInviteLinkSchema,
  setRsvpCarsSchema,
  setRsvpSchema,
  updateEventSchema,
  type ActionResult,
  type ProfileBadge,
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
  // "A private event has 500 guests at most": more than that are going.
  if (error.code === 'CZ409' && error.message)
    return fail('CONFLICT', `${error.message}, and more people than that are going.`);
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
    is_private: e.isPrivate,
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
    // "This event is invite only", "You can’t RSVP to this event".
    if (error.code === '42501') return fail('FORBIDDEN', error.message);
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

// --- Private events: the guest list, its admins and the private link. The database decides who may
// do what (the host; the event's admins for inviting, removing guests and the link); these turn its
// refusals into words.

function guestError(error: DbError, userId: string, op: string) {
  if (error.code === 'CZ429')
    return fail('RATE_LIMITED', 'Slow down a little and try again later.');
  // Written for people: "This event has ended", "An event has 3 admins at most"…
  if ((error.code === 'CZ409' || error.code === '22023') && error.message)
    return fail('CONFLICT', error.message);
  if (error.code === '42501')
    return fail(
      'FORBIDDEN',
      error.message && !error.message.includes('row-level security')
        ? error.message
        : 'Only the host and the event’s admins can do that.',
    );
  if (error.code === '23503') return fail('NOT_FOUND', 'That event or member no longer exists.');
  console.error(`${op} failed`, { code: error.code, userId });
  return fail('INTERNAL', 'Something went wrong. Try again.');
}

function guestsChanged(eventId: string) {
  revalidatePath(`/events/${eventId}`);
  revalidatePath(`/events/${eventId}/guests`);
}

export type Invitee = {
  id: string;
  username: string;
  displayName: string;
  avatarPath: string | null;
  badge: ProfileBadge | null;
};

/** Members to invite, by @username or name. */
export async function findInvitees(input: unknown): Promise<ActionResult<Invitee[]>> {
  const parsed = peopleQuerySchema.safeParse(input);
  if (!parsed.success || parsed.data.length < 1) return ok([]);
  const user = await getUser();
  if (!user) return fail('UNAUTHENTICATED', 'Sign in first.');
  try {
    const people = await searchPeople(await createClient(), parsed.data, 12);
    return ok(
      people
        .filter((p) => p.id !== user.id)
        .map((p) => ({
          id: p.id,
          username: p.username,
          displayName: p.display_name,
          avatarPath: p.avatar_path,
          badge: p.badge,
        })),
    );
  } catch {
    return fail('INTERNAL', 'Couldn’t search right now. Try again.');
  }
}

/** Put a member on a private event's guest list. They're told in their notifications. */
export async function inviteToEvent(input: unknown): Promise<ActionResult<null>> {
  const parsed = eventGuestSchema.safeParse(input);
  if (!parsed.success) return fail('VALIDATION', 'That request wasn’t valid.');
  const user = await getUser();
  if (!user) return fail('UNAUTHENTICATED', 'Sign in first.');
  const { eventId, userId } = parsed.data;
  const supabase = await createClient();
  const { error } = await supabase
    .from('event_invites')
    .insert({ event_id: eventId, user_id: userId });
  // 23505: already on the list.
  if (error && error.code !== '23505') return guestError(error, user.id, 'inviteToEvent');
  guestsChanged(eventId);
  return ok(null);
}

async function dropGuest(eventId: string, userId: string, actorId: string, op: string) {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from('event_invites')
    .delete()
    .eq('event_id', eventId)
    .eq('user_id', userId)
    .select('user_id');
  if (error) return guestError(error, actorId, op);
  if (data.length === 0) return fail('FORBIDDEN', 'That guest can’t be removed.');
  guestsChanged(eventId);
  revalidatePath('/events');
  return ok(null);
}

/** Take someone off the guest list (the host anyone; an admin anyone but the other admins). */
export async function removeGuest(input: unknown): Promise<ActionResult<null>> {
  const parsed = eventGuestSchema.safeParse(input);
  if (!parsed.success) return fail('VALIDATION', 'That request wasn’t valid.');
  const user = await getUser();
  if (!user) return fail('UNAUTHENTICATED', 'Sign in first.');
  return dropGuest(parsed.data.eventId, parsed.data.userId, user.id, 'removeGuest');
}

/** Leave a private event you were invited to. You stop seeing it until you're invited again. */
export async function leaveEvent(input: unknown): Promise<ActionResult<null>> {
  const parsed = eventIdSchema.safeParse(input);
  if (!parsed.success) return fail('VALIDATION', 'That request wasn’t valid.');
  const user = await getUser();
  if (!user) return fail('UNAUTHENTICATED', 'Sign in first.');
  return dropGuest(parsed.data.eventId, user.id, user.id, 'leaveEvent');
}

/** The host makes a guest one of the event's admins (3 at most), or takes it back. */
export async function setGuestAdmin(input: unknown): Promise<ActionResult<null>> {
  const parsed = setGuestAdminSchema.safeParse(input);
  if (!parsed.success) return fail('VALIDATION', 'That request wasn’t valid.');
  const user = await getUser();
  if (!user) return fail('UNAUTHENTICATED', 'Sign in first.');
  const { eventId, userId, admin } = parsed.data;
  const supabase = await createClient();
  const { data, error } = await supabase
    .from('event_invites')
    .update({ is_admin: admin })
    .eq('event_id', eventId)
    .eq('user_id', userId)
    .select('user_id');
  if (error) return guestError(error, user.id, 'setGuestAdmin');
  if (data.length === 0) return fail('FORBIDDEN', 'Only the host picks the event’s admins.');
  guestsChanged(eventId);
  return ok(null);
}

/** Turn the private link on (a new secret each time) or off (the old link stops working). */
export async function setInviteLink(
  input: unknown,
): Promise<ActionResult<{ token: string | null }>> {
  const parsed = setInviteLinkSchema.safeParse(input);
  if (!parsed.success) return fail('VALIDATION', 'That request wasn’t valid.');
  const user = await getUser();
  if (!user) return fail('UNAUTHENTICATED', 'Sign in first.');
  const { eventId, on } = parsed.data;
  const supabase = await createClient();
  const { data, error } = await supabase.rpc('set_event_invite_link', {
    p_event_id: eventId,
    p_on: on,
  });
  if (error) return guestError(error, user.id, 'setInviteLink');
  guestsChanged(eventId);
  return ok({ token: data });
}

/** Join a private event with its link. */
export async function joinEventByLink(input: unknown): Promise<ActionResult<null>> {
  const parsed = joinByLinkSchema.safeParse(input);
  if (!parsed.success)
    return fail('VALIDATION', 'This invite link doesn’t work. Ask the host for a new one.');
  const user = await getUser();
  if (!user) return fail('UNAUTHENTICATED', 'Sign in to join.');
  const { eventId, token } = parsed.data;
  const supabase = await createClient();
  const { data: joined, error } = await supabase.rpc('join_event_by_link', {
    p_event_id: eventId,
    p_token: token,
  });
  if (error) return guestError(error, user.id, 'joinEventByLink');
  if (!joined)
    return fail('NOT_FOUND', 'This invite link doesn’t work anymore. Ask the host for a new one.');
  guestsChanged(eventId);
  revalidatePath('/events');
  return ok(null);
}
