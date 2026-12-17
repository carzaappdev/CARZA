import { z } from 'zod';

/**
 * A visitor without an account looks around Community for 5 minutes a day on their device, then is asked
 * to join or sign in to keep browsing (Mahdy, 2026-12-17). Kept on the device only: it's a nudge, not a
 * lock (whatever needs an account is refused by the server anyway).
 */
export const VISITOR_LOOK_MS = 5 * 60_000;

export type VisitorLook = { day: string; ms: number };

const lookSchema = z.object({ day: z.string(), ms: z.number().nonnegative() });

/** The device's own calendar day, "2026-12-17": the look starts over each day. */
export const lookDay = (now: Date) =>
  `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;

/** Today's look so far, from what the device kept: anything unreadable or from another day is a new one. */
export function readLook(raw: string | null, now: Date): VisitorLook {
  const today = lookDay(now);
  try {
    const kept = lookSchema.safeParse(JSON.parse(raw ?? 'null'));
    if (kept.success && kept.data.day === today) return kept.data;
  } catch {
    // Not JSON: start today's look afresh.
  }
  return { day: today, ms: 0 };
}

/** Today's look with `ms` more of it. */
export function addLook(raw: string | null, ms: number, now: Date): VisitorLook {
  const look = readLook(raw, now);
  return { day: look.day, ms: look.ms + ms };
}

export const lookIsOver = (look: VisitorLook) => look.ms >= VISITOR_LOOK_MS;
