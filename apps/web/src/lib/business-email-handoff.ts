/**
 * The work email typed in the first welcome screen's Business login, on its way to the login page
 * it opens. The app moves between the two without reloading, so it is held in memory until that page
 * takes it: never in storage, a cookie or a page address. After a reload there is nothing to take, and
 * the login page simply starts blank.
 */
let waiting: string | null = null;

export function handOffBusinessEmail(email: string) {
  waiting = email;
}

export function takeBusinessEmail() {
  const email = waiting;
  waiting = null;
  return email;
}
