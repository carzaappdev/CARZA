import 'server-only';
import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import { cookies } from 'next/headers';
import { serverEnv } from '@/env/server';

// Coastal Drive play pass (ported from the Coastal-Drive-Waitlist-Kit adapter): a first-party cookie,
// good for 30 days in the browser that joined the waitlist, holding an expiry and a random id signed with
// WAITLIST_GAME_SECRET. No personal data. Without the secret no pass is issued and /play stays closed.

export const PLAY_COOKIE = '__Host-coastal_drive_play';
const LIFETIME_SECONDS = 30 * 24 * 60 * 60;

const sign = (secret: string, ticket: string) =>
  createHmac('sha256', Buffer.from(secret, 'hex'))
    .update(`coastal-drive/waitlist/${ticket}`)
    .digest('hex');

function secret() {
  const s = serverEnv.WAITLIST_GAME_SECRET;
  if (!s) console.error('Coastal Drive: WAITLIST_GAME_SECRET is not set, so no play passes.');
  return s;
}

/**
 * A fresh signed pass value, or null when the secret isn't configured. `id` is the id of the valid pass
 * the browser already holds, if it has one: the new pass keeps it, so joining again (another email)
 * doesn't cost a player their name on the Top 10. Whatever is given here gets signed, so it is only ever
 * playPassId()'s answer, never anything a request says.
 */
export function newPlayPass(id: string | null = null) {
  const s = secret();
  if (!s) return null;
  const expires = Math.floor(Date.now() / 1000) + LIFETIME_SECONDS;
  const ticket = ['v1', expires, id ?? randomUUID()].join('.');
  return {
    name: PLAY_COOKIE,
    value: `${ticket}.${sign(s, ticket)}`,
    options: {
      path: '/',
      maxAge: LIFETIME_SECONDS,
      httpOnly: true,
      secure: true,
      sameSite: 'lax' as const,
    },
  };
}

/** Whether `value` is an unexpired pass signed with our secret. */
export function isValidPlayPass(value: string | undefined, s = serverEnv.WAITLIST_GAME_SECRET) {
  if (!value || !s) return false;
  const fields = value.split('.');
  if (fields.length !== 4) return false;
  const [version, expires, nonce, mac] = fields as [string, string, string, string];
  if (
    version !== 'v1' ||
    !/^\d{1,12}$/.test(expires) ||
    !/^[0-9a-f-]{36}$/.test(nonce) ||
    !/^[0-9a-f]{64}$/.test(mac)
  )
    return false;
  if (Number(expires) <= Math.floor(Date.now() / 1000)) return false;
  const expected = Buffer.from(sign(s, `${version}.${expires}.${nonce}`), 'hex');
  return timingSafeEqual(expected, Buffer.from(mac, 'hex'));
}

/** Whether this request's browser holds a valid play pass. */
export async function hasPlayAccess() {
  return isValidPlayPass((await cookies()).get(PLAY_COOKIE)?.value);
}

/**
 * The random id inside this browser's play pass, or null without a valid one. The Top 10's players are
 * keyed on it: it says "the browser that joined the waitlist", not who that is.
 */
export async function playPassId() {
  const value = (await cookies()).get(PLAY_COOKIE)?.value;
  return (isValidPlayPass(value) && value?.split('.')[2]) || null;
}

/** COASTAL_DRIVE_MEMBERS_ONLY=true limits the game to play pass holders; otherwise anyone can play. */
export const playMembersOnly = () => serverEnv.COASTAL_DRIVE_MEMBERS_ONLY === 'true';

/** COASTAL_DRIVE_BOARD=off takes the Top 10 out of the game; otherwise it is on. */
export const playBoardOn = () => serverEnv.COASTAL_DRIVE_BOARD !== 'off';
