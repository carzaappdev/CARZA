import { z } from 'zod';

/**
 * Single source of truth for environment variables.
 * - `clientSchema`: NEXT_PUBLIC_* only. Inlined into the browser bundle. Never put secrets here.
 * - `serverSchema`: server-only secrets. Read through `@/env/server` (guarded by `server-only`).
 * `next.config.ts` calls `validateEnv` so a missing/invalid variable fails `next dev` and `next build`.
 */
export const clientSchema = z.object({
  NEXT_PUBLIC_SUPABASE_URL: z.url(),
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: z.string().min(20),
  NEXT_PUBLIC_SITE_URL: z.url(),
  // '1' turns on the sections still being built (see lib/stage). Never set in production.
  NEXT_PUBLIC_CARZA_FULL_EXPERIENCE: z.enum(['0', '1']).optional(),
  // The site key of Carza's Cloudflare Turnstile widget (public by design; its secret key goes into
  // Supabase only). With it, the sign-in, join and reset forms carry the bot check (lib/bot-check.ts).
  NEXT_PUBLIC_TURNSTILE_SITE_KEY: z.string().min(10).optional(),
});

/** How Apple names a developer account, or a key of one. */
const appleId = z.string().regex(/^[A-Z0-9]{10}$/);

export const serverSchema = z.object({
  // Optional until a feature truly needs to bypass RLS. Never exposed to the browser.
  SUPABASE_SECRET_KEY: z.string().min(20).optional(),
  // The app's own email (auth emails come from Supabase SMTP): the waitlist confirmation, dealer team
  // invitations and Marketplace notifications. All best effort, so these stay optional: without them
  // nothing is sent and each email is only recorded (the mock adapter, see lib/mail-core).
  RESEND_API_KEY: z.string().startsWith('re_').optional(),
  EMAIL_FROM: z.string().min(3).optional(),
  // Signing secret of the Resend webhook that reports bounces and spam complaints
  // (/api/email/webhook). Without it that route refuses every call.
  RESEND_WEBHOOK_SECRET: z.string().startsWith('whsec_').optional(),
  // The iPhone app (apps/ios), from Carza's Apple developer account. The team's ID is public: with it the
  // site names the app as its own (/.well-known/apple-app-site-association). The other two are the APNs
  // key alerts are signed with, a .p8 file's ID and its whole text; without them the app offers no alerts.
  APPLE_TEAM_ID: appleId.optional(),
  APNS_KEY_ID: appleId.optional(),
  APNS_PRIVATE_KEY: z.string().includes('PRIVATE KEY').optional(),
  // Coming Soon mode: "true" shows everyone but admins the Coming Soon waitlist screen. Read on every
  // request by the proxy (lib/route-guard.ts); off when unset or "false". The waitlist needs
  // SUPABASE_SECRET_KEY.
  COMING_SOON_ENABLED: z.enum(['true', 'false']).optional(),
  // 'true': Coastal Drive (/play) only for people who joined the waitlist in this browser. Unset: open to all.
  COASTAL_DRIVE_MEMBERS_ONLY: z.enum(['true', 'false']).optional(),
  // 'off' takes the Top 10 out of Coastal Drive: /play serves the game without it and /api/game answers
  // 404. For when the board is being abused faster than players can be removed. Unset or 'on': on.
  COASTAL_DRIVE_BOARD: z.enum(['on', 'off']).optional(),
  // Signs the Coastal Drive play pass given to waitlist members (lib/play-pass.ts): 32 random bytes as 64
  // hex characters (`openssl rand -hex 32`). Keep it stable; changing it ends every pass. Unset = no game.
  WAITLIST_GAME_SECRET: z
    .string()
    .regex(/^[0-9a-fA-F]{64}$/, 'Use 64 hex characters (openssl rand -hex 32).')
    .optional(),
});

/** Validates everything at once and throws a readable error listing every problem. */
export function validateEnv(source: Record<string, string | undefined>) {
  const schema = clientSchema.extend(serverSchema.shape);
  // Treat empty strings (e.g. `KEY=` copied from .env.example) as missing.
  const cleaned = Object.fromEntries(
    Object.entries(source).map(([k, v]) => [k, v === '' ? undefined : v]),
  );
  const result = schema.safeParse(cleaned);
  if (!result.success) {
    const lines = result.error.issues.map((i) => `  - ${i.path.join('.')}: ${i.message}`);
    throw new Error(`Invalid environment variables (see .env.example):\n${lines.join('\n')}`);
  }
  return result.data;
}
