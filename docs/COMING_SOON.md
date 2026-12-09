# Coming Soon mode and the founding member waitlist

While **`COMING_SOON_ENABLED=true`**, every visitor except admins sees the black CARZA Coming Soon screen with
the founding member waitlist, at every URL (home, direct links, refreshes, the installed PWA and the iPhone
app, which loads the same site). Nothing is deleted or changed: accounts, sessions, posts, reels, events,
garages, messages, listings and uploads all stay as they are.

## Turn it on or off

Vercel → project **carza** → Settings → Environment Variables → `COMING_SOON_ENABLED` (Production):

- `true`: Coming Soon on.
- `false` (or delete the variable): the normal app.

Then redeploy production (Deployments → latest → Redeploy) so the new value is picked up. No code changes
or rebuild of features needed. Locally: set it in `apps/web/.env.local`.

## How it works

- `apps/web/src/lib/supabase/proxy.ts` runs on every request. With the flag on, it rewrites (not redirects)
  each request to `/coming-soon`, so the screen is rendered on the server straight away (no flash of the
  app) and the URL people opened stays in the address bar. Sessions are refreshed and kept as usual.
- Admins (`profiles.role = 'admin'`, the same check as the Reports queue) see the full app. They sign in at
  `/sign-in` as normal; there is no bypass link or second login.
- Still reachable for everyone (`openDuringComingSoon` in `lib/route-guard.ts`): `/coming-soon`, `/api/*`
  (the waitlist endpoint; each API route checks its own caller), `/auth/*` callbacks, `/sign-in`,
  password reset, `/privacy`, `/terms`, `/guidelines`, `/support`, `/offline`, icons, manifest, service
  worker, robots and sitemap.
- `/coming-soon` itself answers 404 when the flag is off.

## The waitlist

- Table `public.waitlist_signups` in the production Supabase database (migration
  `supabase/migrations/20261208000000_waitlist.sql`): `id`, `email` (trimmed, lowercased, unique),
  `first_name` (optional), `source` (`coming-soon`), `created_at`, and `sender_hash` (a keyed hash of the
  sender's network address, used only for rate limiting, never the address itself).
- The form posts to `POST /api/waitlist`. Input is validated in the browser and on the server with the same
  Zod schema (`packages/shared/src/schemas/waitlist.ts`) and again by database checks. A repeat email
  returns "already on the list" without creating a row or changing the saved name.
- Limit: 10 new signups an hour per network address, enforced in the database. Same-origin requests only.
- Needs `SUPABASE_SECRET_KEY` on the server (already set in Vercel Production). Only `join_waitlist` uses
  it; the table can't be read or written through the public API.
- Each new signup gets a confirmation email ("You’re on the CARZA waitlist") through Resend, sent by
  `apps/web/src/lib/email.ts`. Repeats get none. It needs `RESEND_API_KEY` and `EMAIL_FROM` (e.g.
  `CARZA <hello@carzaapp.com>`) in Vercel Production; without them no email is sent and the signup still
  saves. The success screen says an email was sent only when Resend accepted it. Resend's free plan
  allows 100 emails a day (shared with sign-up emails if Supabase SMTP uses the same account).

## Review and export signups

- In the app: signed in as an admin, open the account menu → **Waitlist** (`/account/waitlist`). It shows
  the count and newest 500, and **Download CSV** exports everyone (`/account/waitlist/export`). Both check
  admin on the server, and RLS lets only admins read the table.
- Or in Supabase: Table Editor → `waitlist_signups` (Export → CSV), or SQL editor:
  `select email, first_name, source, created_at from public.waitlist_signups order by created_at;`

To make someone an admin (SQL editor, production):
`update public.profiles set role = 'admin' where username = '<their username>';`

## Logo

`apps/web/public/brand/carza-wordmark-white.svg`, a clean white-on-transparent tracing of the CARZA
wordmark. To change it, replace that file (and the width/height in
`apps/web/src/components/coming-soon/coming-soon-logo.tsx` if its proportions differ).

## Coastal Drive (waitlist game)

People who join the waitlist get a **Play Coastal Drive** button on the confirmation screen. It opens
`/play`, a two-lane driving game from the Coastal-Drive-Waitlist-Kit (three routes, three cars, scores kept
on the device). No account needed.

- Access: a signed, HttpOnly play pass cookie (`__Host-coastal_drive_play`, 30 days, this browser only)
  set by `POST /api/waitlist` when the server confirms the email is on the list (new or repeat signup).
  It holds only an expiry and a random id, signed with `WAITLIST_GAME_SECRET` (`lib/play-pass.ts`).
- `/play` (`app/play/route.ts`) serves the game to pass holders; anyone else is sent to `/` (the waitlist).
  A browser with a valid pass that opens the site starts on "You’re on the list!" with the play button.
- Game code and artwork: `apps/web/public/coastal-drive-assets/` (vendored as-is from the kit).
- Needs `WAITLIST_GAME_SECRET` in Vercel Production: 64 hex characters from `openssl rand -hex 32`. Keep it
  stable; changing it signs everyone out of the game. Without it signups still work, just with no game.
