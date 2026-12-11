import { expect, type Page } from '@playwright/test';

/** Every seed account's password (local seed only). */
export const PASSWORD = 'password1234';

/**
 * Waits for the feed. A member arriving for the first time is shown first-run setup, which has
 * different steps in each build: whatever is there is skipped, so a spec works on a freshly seeded
 * database as well as a used one.
 */
export async function toFeed(page: Page) {
  const composer = page.getByLabel('New post');
  const next = page.getByRole('button', { name: /^(Skip for now|Start exploring)$/ });
  await expect(composer.or(next).first()).toBeVisible();
  // Each pass skips one step if there is one, then looks for the feed. The short limits matter: the
  // last step's button is still on screen for a moment while the feed loads, and a click aimed at it
  // must give up rather than wait for a button that is never coming back.
  await expect(async () => {
    if (await composer.isVisible()) return;
    await next.click({ timeout: 2_000 }).catch(() => undefined);
    await expect(composer).toBeVisible({ timeout: 1_500 });
  }).toPass({ timeout: 40_000 });
}

/** Signs a member in through the members' sign-in and waits for the feed (see toFeed). */
export async function memberSignIn(page: Page, email: string) {
  await page.goto('/sign-in');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await toFeed(page);
}

/** Signs out from the account menu and waits for the signed-out header. */
export async function signOutFromMenu(page: Page) {
  await page.getByRole('button', { name: 'Account menu' }).click();
  await page.getByRole('menuitem', { name: 'Sign out' }).click();
  await expect(page.getByRole('link', { name: 'Join Carza' }).first()).toBeVisible();
}

/** The main tabs on screen (the bar on a phone, the header on a wide screen), by name, in order. */
export const expectTabs = (page: Page, names: string[]) =>
  expect
    .poll(() =>
      page
        .getByRole('navigation', { name: 'Main' })
        .getByRole('link')
        .evaluateAll((links) =>
          links.map((link) => link.getAttribute('aria-label') ?? link.textContent?.trim()),
        ),
    )
    .toEqual(names);

// The local stack's mail catcher (supabase/config.toml, [local_smtp]): auth emails land here, not in an inbox.
const MAIL = 'http://127.0.0.1:54324';

/** The confirmation link Supabase emailed to `address`, as a path on this site. */
export async function confirmationPath(page: Page, address: string) {
  let path: string | null = null;
  await expect
    .poll(
      async () => {
        const found = await page.request.get(
          `${MAIL}/api/v1/search?query=${encodeURIComponent(`to:"${address}"`)}`,
        );
        const id = ((await found.json()) as { messages: { ID: string }[] }).messages[0]?.ID;
        if (!id) return null;
        const message = (await (await page.request.get(`${MAIL}/api/v1/message/${id}`)).json()) as {
          HTML: string;
        };
        const link = /href="([^"]*\/auth\/confirm\?[^"]*)"/.exec(message.HTML)?.[1];
        if (link) {
          const url = new URL(link.replaceAll('&amp;', '&'));
          path = url.pathname + url.search;
        }
        return path;
      },
      { timeout: 30_000, message: `a confirmation email for ${address}` },
    )
    .not.toBeNull();
  return path as unknown as string;
}
