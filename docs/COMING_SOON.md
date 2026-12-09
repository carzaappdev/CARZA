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

The waitlist page shows a **Play Coastal Drive** button (the owner's artwork,
`apps/web/public/brand/play-coastal-drive.webp`). It opens `/play`, a two-lane driving game from the
Coastal-Drive-Waitlist-Kit: three routes (Coastal Drive, Desert Drive, Night City, all at the same pace),
everyone drives the white Huracán, and best score, route and sound setting are kept on the device.

- **Who can play**: Vercel env `COASTAL_DRIVE_MEMBERS_ONLY` (Production), then redeploy.
  - unset or `false` (current): anyone. The button shows under the form and on the confirmation.
  - `true`: waitlist members only. The button shows only after the server confirms a signup (or for a
    returning member), and `/play` sends everyone else to the waitlist. A signed-in CARZA member counts
    as a member, so the game keeps working from inside the app.
- Play pass: `POST /api/waitlist` sets a signed, HttpOnly cookie (`__Host-coastal_drive_play`, 30 days,
  signed with `WAITLIST_GAME_SECRET`, `lib/play-pass.ts`) when the email is on the list. A browser holding
  it starts on "You’re on the list!" instead of the empty form, and can play in members-only mode.
- To update from a new kit: replace `apps/web/public/coastal-drive-assets/` with the kit's
  `public/coastal-drive-assets/`, and copy the HTML from `server/coastal-drive-page.mjs` into
  `src/lib/coastal-drive-page.ts`.
- Game code and artwork: `apps/web/public/coastal-drive-assets/` (vendored as-is from the kit).
- **Inside the full app** (full experience, added 2026-12-09): Coastal Drive is the sixth bottom tab, a
  controller icon on the right of Profile (the owner's choice, after rejecting the artwork button and a
  tile on Community). The tab opens `/play`, and the game gets an **Exit** link back to the feed. Exit
  sits beside Sound and gives way to Pause while driving. The kit's files are not edited for it:
  `src/lib/coastal-drive-in-app.ts` adds the link as the page is served, and the launch app serves the
  kit's page unchanged. After a kit update run `pnpm test`: it fails if the new page has no Pause button
  for Exit to sit beside (the game would still be served, only without Exit).
- Needs `WAITLIST_GAME_SECRET` in Vercel Production: 64 hex characters from `openssl rand -hex 32`. Keep it
  stable; changing it signs everyone out of the game. Without it signups still work; returning visitors just see the form again.
