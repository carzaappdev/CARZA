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
