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
  password reset, `/privacy`, `/terms`, `/guidelines`, `/image-removal`, `/support`, `/offline`, icons,
  manifest, service worker, robots and sitemap.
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

The official CARZA logo, as the owner supplied it: `apps/web/public/brand/carza-logo-white.png` for dark
backgrounds (this screen) and `carza-logo-black.png` for light ones, both 734 × 132 and transparent.
Every screen draws it through `apps/web/src/components/brand/wordmark.tsx`. Emails use
`carza-logo-email.png`, the same logo on a white background, so a mail app that darkens the page
cannot hide it. To change the logo, replace those three files (and the size in `wordmark.tsx` if the
proportions differ), and rebuild `apps/web/src/app/opengraph-image.png` and `twitter-image.png` from the
white one. Give the email file a new name when you do (and the same name in
`apps/web/src/lib/mail-core.ts` and its test): mail apps keep their copy of an image for a long time.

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
  `src/lib/coastal-drive-page.ts`. Then run `pnpm test`: `coastal-drive-game-page.test.ts` fails if the
  new kit has lost a piece CARZA's additions (below) rely on.
- Game code and artwork: `apps/web/public/coastal-drive-assets/` (vendored as-is from the kit). Never edit
  the kit's files; everything of ours is added from outside as the page is served.
- Needs `WAITLIST_GAME_SECRET` in Vercel Production: 64 hex characters from `openssl rand -hex 32`. Keep it
  stable; changing it signs everyone out of the game. Without it signups still work; returning visitors just see the form again.

### What CARZA adds to the kit (decided 2026-12-10)

`src/lib/coastal-drive-game-page.ts` adds a few lines of style, a **Top 10** fold-out and one script
(`public/play/board.js`) to the kit's page as `/play` serves it.

- **Speed only.** The game shows top speed and no points: the kit still counts points, and they are hidden
  (the counter while driving, the final score, the best score, "How points work", the "+25"/"+75" notes).
- **The picture keeps its shape.** The kit measures the screen only when it loads and when the window
  changes size, so on a phone the picture could end up stretched. The script tells the game to measure
  again whenever the canvas itself changes size.
- **Top 10.** In the game's menu, where "How points work" was: the ten best top speeds, in MPH, one board
  for all three routes. It opens by itself when a run ends.

### The Top 10

- **Who is on it:** people who joined the waitlist. A player is a play pass (the signed cookie above), not
  an email address: the board never learns who they are, and no link from a player's row to a signup is
  stored. Anyone can read the board; a visitor without a pass sees "Join the waitlist to get on the board." and
  their runs are not saved.
- **Names:** a player picks a name (3 to 20 letters, numbers or underscores, lowercase), once; the game
  asks after their first finished run. It can't be changed. It can't be one somebody else has, a member's
  `@username` or one of Carza's reserved names. Names that read as Carza or its staff (`carza`, `admin`,
  `official`, `moderator` anywhere in them) and a short list of the crudest words are refused too
  (`gameNameAllowed` in `packages/shared/src/schemas/game.ts`); that list only catches the obvious, and
  admins remove the rest. Until a player picks a name, their speed is saved and shown to nobody. The
  Privacy Policy says so under "What is public".
- **One browser, one player.** Joining again from the same browser (another email) keeps the player.
  Another browser, cleared cookies, or a pass that ran out after 30 days is a new player with a new name;
  the old row stays on the board under the old name.
- **Speeds are checked by the server.** The game tells `/api/game` when a run starts and its top speed
  when it ends. The database keeps the start time by its own clock, refuses any speed a run of that
  length could not have reached (the car's acceleration is fixed), counts each run once, and keeps only
  the player's best. It cannot tell someone who waited from someone who drove (waiting a minute allows
  356 MPH, ten minutes 1,173), which is why admins can remove players.
- **Limits:** 20 new players an hour from one network address.
- **Taking someone off:** signed in as an admin, open `/play` → Top 10 → **Remove** next to the name. They
  disappear for everyone, their later runs are not saved, and the name stays taken. Someone removed can
  come back as a new player by joining again in a fresh browser. In the SQL editor (production):
  - put someone back:
    `update public.waitlist_game_scores set removed_at = null, removed_by = null where name = '<name>';`
  - delete a player and free the name (for example when someone asks for their name to be erased):
    `delete from public.waitlist_game_scores where name = '<name>';`
- **Where it lives:** table `public.waitlist_game_scores` (migration
  `supabase/migrations/20261210040531_waitlist_game_board.sql`): a pass id, the name, the best speed, the
  start of the run in progress, the removed mark, and a keyed hash of the network address the player
  first played from (for the limit only; made under the board's own label, so it matches no hash in
  `waitlist_signups`). RLS on: admins can read names, speeds and who was removed; nobody can write it. Everything
  goes through five functions; the four the game uses can be called only by the server, with
  `SUPABASE_SECRET_KEY`, from `src/app/api/game/route.ts`, after it has checked the pass's signature.
- **Switching the board off:** Vercel → project **carza** → Settings → Environment Variables →
  `COASTAL_DRIVE_BOARD` = `off` (Production), then redeploy. The game stays as it is, without the Top 10,
  and `/api/game` answers 404. Nothing is deleted; remove the variable (or set `on`) and redeploy to bring
  the board back. To clear out a burst of bad names first (SQL editor, production):
  `update public.waitlist_game_scores set removed_at = now() where removed_at is null and created_at > '<time>';`
- **When the waitlist ends,** switch the board off: nothing else stops `/api/game` taking runs from
  browsers that still hold a play pass.
- **Needs** `SUPABASE_SECRET_KEY` and `WAITLIST_GAME_SECRET` in Vercel Production (both already there for
  the waitlist). Without them the game still plays; the board says it couldn't be loaded.
- **This board ends with the waitlist.** The full app has its own Top 10 for signed-in members, by
  `@username` (below), and a full-experience build serves that one instead. Waitlist players are not
  tied to accounts, so their names and speeds can't be carried over.

### In the full app

In a full-experience build the same game page, script and address serve the app instead of the waitlist.
Which one a build serves is fixed when it is built (`lib/stage`), never by a request.

- **A tab and an Exit** (added 2026-12-09). Coastal Drive is the last bottom tab, a controller icon on
  the right of Profile (the owner's choice, after rejecting the artwork button and a tile on Community).
  The tab opens `/play`, and the game gets an **Exit** link back to the feed. Exit sits beside Sound and
  gives way to Pause while driving. `gamePage(…, { exit: true })` adds it as the page is served; after a
  kit update `pnpm test` fails if the new page has no Pause button for Exit to sit beside.
- **The members' Top 10** (decided 2026-12-09; ranked by top speed since 2026-12-10). The same fold-out,
  listing the ten best members by `@username`. A run is saved only for a signed-in member, a visitor is
  asked to log in, and nobody picks a name. One board for all three routes.
  - `POST /api/game` is called as the member themselves. The database
    (`supabase/migrations/20261209221516_game_leaderboard.sql`, then
    `20261210012708_game_leaderboard_mph.sql`) applies the same speed rule as the waitlist's board,
    counts a run once and keeps the member's best. Starting runs is rate-limited (30 a minute, 1,000 an
    hour for each member).
  - Carza admins get the same **Remove** button. The member is off the board from then on and their
    later runs are not saved, for as long as the account lasts. Putting someone back is done by hand
    (clear `removed_at` and `removed_by` on their `game_scores` row).
  - Carza's own accounts (the official `@carza` account and admins) can play and see their own best
    under the list, but are never ranked, whatever they reach (the owner's rule, 2026-12-09).
  - It is one board, the same for everyone who looks. Blocks do not change it: a board that hid people
    from each other would let a member hide from the admins who police it, and would show different
    people different places (found in the security review).
  - Top speed depends only on how long a run lasts, so the board in effect ranks who stayed on the
    road longest, and equal speeds are common. The earlier of two equal speeds ranks first.
  - `COASTAL_DRIVE_BOARD=off` takes this board out of the page and the address too. Unlike the
    waitlist's, a member can still call this board's functions straight through the API, so in an abuse
    wave close those as well (SQL editor):
    `revoke execute on function public.start_game_run(), public.submit_game_score(integer) from authenticated;`
    and `grant execute on function … to authenticated;` to reopen.
  - Remove goes by the `@username` on screen, so a member who keeps renaming themselves can dodge it.
    Removal by id cannot be dodged (SQL editor):
    `update public.game_scores set removed_at = now(), run_started_at = null where user_id = '<id>';`
- **Going live:** once the migrations are on the production database their functions can be called
  straight through the API by any member, before the live site shows the members' board at all. So
  empty `game_scores` on the day the full app is switched on, after the full build is serving and not
  before: `delete from public.game_scores;` (delete the rows rather than zero them: a run started weeks
  earlier and never finished would otherwise allow any speed at once). From that day `/api/game` is the
  members' board, and the waitlist's table is no longer read or written. Never run
  `20261210012708_game_leaderboard_mph.sql` a second time by hand: it resets every member's best.
- **A new kit is code that runs where members are signed in.** In the full app `/play` is opened by
  signed-in members, so read a kit update's scripts before vendoring them.
