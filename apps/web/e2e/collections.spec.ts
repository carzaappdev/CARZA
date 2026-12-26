import { expect, test, type Page } from '@playwright/test';
import { isUnder, memberSignIn as signIn, postReel } from './helpers';

// Creators and Collections are part of the full-experience development build
// (NEXT_PUBLIC_CARZA_FULL_EXPERIENCE=1). The launch build hides the routes, so this spec skips itself there.
const ADMIN = 'admin@carza.test';
const CREATOR = 'buyer2@carza.test';
const NAME = 'Sunday Drivers';

// A tiny PNG: enough for the uploader, which re-encodes every photo in the browser.
const PHOTO = {
  name: 'front.png',
  mimeType: 'image/png',
  buffer: Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAgAAAAGCAIAAABxZ0isAAAAFElEQVR4nGPUiDrBgA0wYRWlkwQAwkIBVpBvm1UAAAAASUVORK5CYII=',
    'base64',
  ),
};

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('carza:cookie-notice', 'ok'));
  // Say yes to the "are you sure?" prompts (removing approval, deleting a collection).
  page.on('dialog', (dialog) => void dialog.accept());
});

async function signOut(page: Page) {
  await page.getByRole('button', { name: 'Account menu' }).click();
  await page.getByRole('menuitem', { name: 'Sign out' }).click();
  await expect(page.getByRole('button', { name: 'Tap to START' })).toBeVisible();
}

/** The admin's switch on a member's profile. Leaves it in the wanted state. */
async function setCreator(page: Page, profile: string, creator: boolean) {
  await page.goto(profile);
  const on = page.getByRole('button', { name: 'Creator', exact: true });
  const off = page.getByRole('button', { name: 'Approve as Creator' });
  await expect(on.or(off)).toBeVisible();
  if ((await on.isVisible()) === creator) return;
  await (creator ? off : on).click();
  await expect(creator ? on : off).toBeVisible();
}

test('an admin approves a Creator, whose collection then shows on their public profile', async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'phone', 'One project is enough.');
  const full = await page.request.get('/parts');
  test.skip(full.status() === 404, 'Collections are switched off in the launch build.');
  test.slow(); // three sign-ins and a photo upload

  // Before approval, the member has My Garage and no way to make a collection.
  await signIn(page, CREATOR);
  await page.getByRole('button', { name: 'Account menu' }).click();
  await page.getByRole('menuitem', { name: 'Your profile' }).click();
  await expect(page).toHaveURL(/\/u\/[a-z0-9_]+$/);
  const profile = new URL(page.url()).pathname;
  await signOut(page);

  await signIn(page, ADMIN);
  await setCreator(page, profile, false);
  await signOut(page);

  await signIn(page, CREATOR);
  await page.goto(profile);
  await expect(page.getByRole('navigation', { name: 'Profile sections' })).toContainText(
    'My Garage',
  );
  await page.getByRole('button', { name: 'Account menu' }).click();
  await expect(page.getByRole('menuitem', { name: 'My Garage' })).toBeVisible();
  await expect(page.getByRole('menuitem', { name: 'Collections' })).toHaveCount(0);
  await page.keyboard.press('Escape');
  await page.goto('/account/collections');
  await expect(page.getByText('Collections are for Carza Creators')).toBeVisible();
  await signOut(page);

  // A Carza admin approves them.
  await signIn(page, ADMIN);
  await setCreator(page, profile, true);
  await signOut(page);

  // Now their account menu has Collections (a tab until Events took its place, 2026-12-20), and
  // they can make one with any name.
  await signIn(page, CREATOR);
  await page.getByRole('button', { name: 'Account menu' }).click();
  await page.getByRole('menuitem', { name: 'Collections' }).click();
  await expect(page).toHaveURL(/\/account\/collections$/);
  const existing = page.getByRole('link', { name: new RegExp(NAME) });
  await expect(page.getByRole('heading', { name: 'Collections', level: 1 })).toBeVisible();
  if (!(await existing.count())) {
    await page.getByRole('button', { name: /New collection|Create your first collection/ }).click();
    await page.getByLabel('Collection name').fill(NAME);
    await page.getByLabel('Collection value in USD (optional)').fill('250000');
    await page.getByRole('button', { name: 'Create collection' }).click();
  }
  await existing.click();
  await expect(page).toHaveURL(/\/collections\/[0-9a-f-]{36}$/);
  const collection = new URL(page.url()).pathname;
  await expect(page.getByRole('heading', { name: NAME, level: 1 })).toBeVisible();
  // The value was entered but not shared, so nobody is shown it.
  await expect(page.getByText('$250,000')).toHaveCount(0);

  if (!(await page.getByRole('button', { name: 'Edit Test Roadster' }).count())) {
    await page.getByRole('button', { name: /Add a vehicle/ }).click();
    await page.getByLabel('Vehicle', { exact: true }).fill('Test Roadster');
    await page.getByLabel('Year').fill('1967');
    await page.getByLabel('Front 3/4 photo').setInputFiles(PHOTO);
    await expect(page.getByRole('button', { name: 'Add vehicle' })).toBeEnabled();
    await page.getByRole('button', { name: 'Add vehicle' }).click();
  }
  await expect(page.getByRole('region', { name: 'Featured vehicle' })).toContainText(
    '1967 Test Roadster',
  );
  await expect(page.getByText('3D MODEL PENDING')).toBeVisible();

  // Sharing the value is the Creator's choice.
  await page.getByRole('button', { name: 'Edit collection' }).click();
  await page.getByRole('switch', { name: 'Show collection value publicly' }).click();
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByText('$250,000')).toBeVisible();
  const caption = `Creator reel ${Date.now()}`;
  const reel = await postReel(page, caption);
  await page.goto(profile);
  await signOut(page);

  // Signed out: the collection is on the Creator's public profile, with their reels under it (Mahdy,
  // 2026-12-22), and opens.
  await page.goto(profile);
  await expect(page.getByText('CARZA CREATOR')).toBeVisible();
  const clip = page.getByRole('link', { name: `${caption}, ` });
  await expect(clip).toHaveAttribute('href', reel);
  const card = page.getByRole('link', { name: new RegExp(NAME) });
  expect(await isUnder(clip, card)).toBe(true);
  await page.getByRole('link', { name: new RegExp(NAME) }).click();
  await expect(page).toHaveURL(collection);
  await expect(page.getByText('$250,000')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Edit collection' })).toHaveCount(0);

  // Put things back: the Creator deletes the reel and the collection, and the admin removes the
  // approval.
  await signIn(page, CREATOR);
  await page.goto(reel);
  await page.getByRole('button', { name: 'More' }).first().click();
  await page.getByRole('menuitem', { name: 'Delete' }).click();
  await expect(page.getByText('Reel deleted')).toBeVisible();
  await page.goto(collection);
  await page.getByRole('button', { name: 'Edit collection' }).click();
  await page.getByRole('button', { name: 'Delete collection' }).click();
  await expect(page).toHaveURL(profile);
  await signOut(page);
  await signIn(page, ADMIN);
  await setCreator(page, profile, false);
  await page.goto(profile);
  await expect(page.getByText('CARZA CREATOR')).toHaveCount(0);
});
