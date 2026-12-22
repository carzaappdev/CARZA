/**
 * An email typed on the first welcome screen (Business login's work email, or Join Carza's), on its
 * way to the page it opens. The app moves between the two without reloading, so it is held in memory
 * until that page takes it: never in storage, a cookie or a page address. It keeps for a minute, so an
 * address that never reached its page (Back pressed on the way) can't fill in a later form on the same
 * screen, and it only fills in the page it was meant for. After a reload there is nothing to take, and
 * the page simply starts blank.
 */
const KEEPS_MS = 60_000;
let waiting: { email: string; page: string; at: number } | null = null;

/** Holds `email` for `page`, the path it is on its way to. */
export function handOffEmail(email: string, page: string) {
  waiting = { email, page, at: Date.now() };
}

/** The email handed to `page`, once. Anything waiting for another page is let go. */
export function takeEmail(page: string) {
  const handed = waiting;
  waiting = null;
  return handed?.page === page && Date.now() - handed.at < KEEPS_MS ? handed.email : null;
}
