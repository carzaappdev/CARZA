'use server';

import {
  fail,
  mutedPushTypes,
  ok,
  pushPreferencesSchema,
  pushSubscriptionSchema,
  type ActionResult,
} from '@carza/shared';
import { z } from 'zod';
import { getUser, signedInUntilClose } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';

const UNTIL_CLOSE_ALERTS =
  'Alerts stay off when you sign in without “Keep me signed in”, so they stop with your session.';

/** Turns push on for this browser or iPhone: saves it for the signed-in user. */
export async function savePushSubscription(input: unknown): Promise<ActionResult<null>> {
  const parsed = pushSubscriptionSchema.safeParse(input);
  if (!parsed.success) {
    return fail('VALIDATION', 'Couldn’t turn on alerts on this device. Try again.');
  }
  const user = await getUser();
  if (!user) return fail('UNAUTHENTICATED', 'Sign in to turn on alerts.');
  if (await signedInUntilClose()) return fail('FORBIDDEN', UNTIL_CLOSE_ALERTS);

  const device = parsed.data;
  const supabase = await createClient();
  const { error } = await supabase.rpc('save_push_subscription', {
    p_endpoint: device.endpoint,
    ...('keys' in device && { p_p256dh: device.keys.p256dh, p_auth: device.keys.auth }),
  });
  if (error) {
    console.error('savePushSubscription failed', { code: error.code, userId: user.id });
    return fail('INTERNAL', 'Couldn’t turn on alerts. Try again.');
  }
  return ok(null);
}

const endpointSchema = z.url().max(1000);

/** Whether this device is one of those that get the viewer's alerts. Null when Carza couldn't look. */
export async function hasPushSubscription(endpoint: unknown): Promise<boolean | null> {
  const parsed = endpointSchema.safeParse(endpoint);
  const user = await getUser();
  if (!parsed.success || !user) return null;

  const supabase = await createClient();
  const { data, error } = await supabase
    .from('push_subscriptions')
    .select('id')
    .eq('user_id', user.id)
    .eq('endpoint', parsed.data)
    .maybeSingle();
  return error ? null : data !== null;
}

/** Turns push off for this browser. RLS limits the delete to the viewer's own devices. */
export async function removePushSubscription(endpoint: unknown): Promise<ActionResult<null>> {
  const parsed = endpointSchema.safeParse(endpoint);
  if (!parsed.success) return fail('VALIDATION', 'That request wasn’t valid.');
  const user = await getUser();
  if (!user) return fail('UNAUTHENTICATED', 'Sign in first.');

  const supabase = await createClient();
  const { error } = await supabase
    .from('push_subscriptions')
    .delete()
    .eq('user_id', user.id)
    .eq('endpoint', parsed.data);
  if (error) {
    console.error('removePushSubscription failed', { code: error.code, userId: user.id });
    return fail('INTERNAL', 'Couldn’t turn off alerts. Try again.');
  }
  return ok(null);
}

/** Turns push off for all of the viewer's devices but this browser, or for all of them (null). */
export async function removePushSubscriptionsExcept(
  endpoint: unknown,
): Promise<ActionResult<null>> {
  const parsed = endpointSchema.nullable().safeParse(endpoint);
  if (!parsed.success) return fail('VALIDATION', 'That request wasn’t valid.');
  const user = await getUser();
  if (!user) return fail('UNAUTHENTICATED', 'Sign in first.');

  const supabase = await createClient();
  const { error } = await supabase
    .from('push_subscriptions')
    .delete()
    .eq('user_id', user.id)
    .neq('endpoint', parsed.data ?? '');
  if (error) {
    console.error('removePushSubscriptionsExcept failed', { code: error.code, userId: user.id });
    return fail('INTERNAL', 'Couldn’t turn off alerts. Try again.');
  }
  return ok(null);
}

/** Saves which kinds of alerts the user muted (they still show in the app). */
export async function savePushPreferences(input: unknown): Promise<ActionResult<null>> {
  const parsed = pushPreferencesSchema.safeParse(input);
  if (!parsed.success) return fail('VALIDATION', 'That request wasn’t valid.');
  const user = await getUser();
  if (!user) return fail('UNAUTHENTICATED', 'Sign in first.');

  const supabase = await createClient();
  const { error } = await supabase
    .from('profile_private')
    .update({ push_muted: mutedPushTypes(parsed.data.muted) })
    .eq('user_id', user.id);
  if (error) {
    console.error('savePushPreferences failed', { code: error.code, userId: user.id });
    return fail('INTERNAL', 'Couldn’t save your alert settings. Try again.');
  }
  return ok(null);
}

const emailPreferenceSchema = z.object({ off: z.boolean() });

/** Turns activity emails (messages, test drives) off or back on for the signed-in user. */
export async function saveEmailPreference(input: unknown): Promise<ActionResult<null>> {
  const parsed = emailPreferenceSchema.safeParse(input);
  if (!parsed.success) return fail('VALIDATION', 'That request wasn’t valid.');
  const user = await getUser();
  if (!user) return fail('UNAUTHENTICATED', 'Sign in first.');

  const supabase = await createClient();
  // RLS limits the update to the viewer's own row.
  const { error } = await supabase
    .from('profile_private')
    .update({ email_off: parsed.data.off })
    .eq('user_id', user.id);
  if (error) {
    console.error('saveEmailPreference failed', { code: error.code, userId: user.id });
    return fail('INTERNAL', 'Couldn’t save your email setting. Try again.');
  }
  return ok(null);
}
