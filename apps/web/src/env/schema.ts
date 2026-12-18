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
});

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
  // Preview builds only: the sample account that "Continue as sample member" on the welcome screen
  // signs people in as (see previewSampleMember). Only an @carza.test address, which no real person
  // can have. Never set it in production, where it is refused anyway.
  PREVIEW_SAMPLE_MEMBER: z
    .string()
    .regex(/^[a-z0-9._-]+@carza\.test$/, 'Use a sample account: an @carza.test address.')
    .optional(),
  // Set by Vercel: 'production', 'preview' or 'development'. Unset on our own machines and in CI.
  VERCEL_ENV: z.string().optional(),
});

/**
 * The sample account a preview build's welcome screen signs people in as, without a password
 * (Mahdy, 2026-12-18: previews open without a login). Null, and the button hidden, unless both
 * PREVIEW_SAMPLE_MEMBER and the secret key that signs it in are set; always null on Vercel's
 * production, whatever its settings say.
 */
export function previewSampleMember(
  env: Pick<
    z.infer<typeof serverSchema>,
    'PREVIEW_SAMPLE_MEMBER' | 'SUPABASE_SECRET_KEY' | 'VERCEL_ENV'
  >,
) {
  return env.PREVIEW_SAMPLE_MEMBER && env.SUPABASE_SECRET_KEY && env.VERCEL_ENV !== 'production'
    ? env.PREVIEW_SAMPLE_MEMBER
    : null;
}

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
