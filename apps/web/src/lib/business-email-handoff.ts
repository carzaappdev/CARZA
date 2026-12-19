/**
 * The work email typed in the first welcome screen's Business login, on its way to the login page
 * it opens. The app moves between the two without reloading, so it is held in memory until that page
 * takes it: never in storage, a cookie or a page address. It keeps for a minute, so an address that
 * never reached its page (Back pressed on the way) can't fill in a later business login on the same
 * screen. After a reload there is nothing to take, and the login page simply starts blank.
 */
const KEEPS_MS = 60_000;
let waiting: { email: string; at: number } | null = null;

export function handOffBusinessEmail(email: string) {
  waiting = { email, at: Date.now() };
}

export function takeBusinessEmail() {
  const handed = waiting;
  waiting = null;
  return handed && Date.now() - handed.at < KEEPS_MS ? handed.email : null;
}
