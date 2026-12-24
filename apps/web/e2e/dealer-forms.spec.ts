import { expect, test, type Page } from '@playwright/test';
import { businessLogIn } from './helpers';

// What a dealer has typed or picked isn't lost without a word: a car form and Dealership Settings ask
// before they are left with changes, and one file that isn't a photo doesn't stop the others.
const photo = (name: string) => ({
  name,
  mimeType: 'image/png',
  buffer: Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAgAAAAGCAIAAABxZ0isAAAAFElEQVR4nGPUiDrBgA0wYRWlkwQAwkIBVpBvm1UAAAAASUVORK5CYII=',
    'base64',
  ),
});
const notAPhoto = (name: string) => ({
  name,
  mimeType: 'image/png',
  buffer: Buffer.from('These are not the bytes of a photo.'),
});

/** Answers every question the page asks with `yes`, and keeps what was asked. */
function answers(page: Page) {
  const asked: string[] = [];
  const say = { yes: false, asked };
  page.on('dialog', (dialog) => {
    asked.push(dialog.type() === 'beforeunload' ? 'beforeunload' : dialog.message());
    void (say.yes ? dialog.accept() : dialog.dismiss());
  });
  return say;
}
const QUESTION = 'Leave without saving? What you changed on this page will be lost.';

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('carza:cookie-notice', 'ok'));
});

test('a dealer is asked before leaving a form with unsaved changes', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'phone', 'One project is enough.');
  const front = await page.request.get('/dealer/login');
  test.skip(front.status() === 404, 'Dealer Tools are switched off in the launch build.');

  const say = answers(page);
  await businessLogIn(page, '/dealer', 'lakeside-owner@carza.test');
  await expect(page.getByRole('heading', { name: 'Dealer Dashboard' })).toBeVisible();

  // --- Add Vehicle. Nothing typed: nothing is asked, and what's missing is said in words.
  await page.getByRole('link', { name: '+ Add Vehicle' }).click();
  await expect(page.getByRole('heading', { name: 'Add Vehicle' })).toBeVisible();
  await page.getByRole('button', { name: 'Add to Inventory' }).click();
  await expect(page.getByText('Choose a model.')).toBeVisible();
  await expect(page.getByText('Invalid input')).toHaveCount(0);

  // Something typed: Cancel asks. No keeps it all; yes leaves.
  await page.getByLabel('Stock number').click();
  await page.getByLabel('Stock number').fill('KEEP-ME');
  await page.getByRole('link', { name: 'Cancel' }).click();
  expect(say.asked).toEqual([QUESTION]);
  await expect(page.getByLabel('Stock number')).toHaveValue('KEEP-ME');
  await expect(page).toHaveURL(/\/inventory\/new$/);

  // The browser's Back asks too, and so do Exit and, in the browser's own words, closing the page.
  await page.evaluate(() => history.back());
  await expect.poll(() => say.asked.length).toBe(2);
  await page.getByRole('button', { name: 'Exit Dealer Tools' }).filter({ visible: true }).click();
  await expect.poll(() => say.asked.length).toBe(3);
  await page.close({ runBeforeUnload: true });
  await expect.poll(() => say.asked).toEqual([QUESTION, QUESTION, QUESTION, 'beforeunload']);
  await expect(page.getByLabel('Stock number')).toHaveValue('KEEP-ME');
  await expect(page).toHaveURL(/\/inventory\/new$/);

  say.yes = true;
  await page.getByRole('link', { name: 'Cancel' }).click();
  await expect(page).toHaveURL(/\/inventory$/);
  expect(say.asked).toHaveLength(5);

  // --- Dealership Settings: asked while there is something to save. What is typed while a save is on
  // its way isn't saved by it.
  const dealership = new URL(page.url()).pathname.split('/')[2];
  await page.goto(`/dealer/${dealership}/settings`);
  const about = page.getByLabel(/^About the dealership/);
  const back = page.getByRole('link', { name: 'Back to dashboard' });
  const dashboard = page.getByRole('heading', { name: 'Dealer Dashboard' });
  const save = page.getByRole('button', { name: 'Save Changes' });
  const saved = page.getByText('Saved. Your public page is up to date.');
  const before = await about.inputValue();
  await about.fill(`${before} Open late on Fridays.`);
  say.yes = false;
  await back.click();
  await expect.poll(() => say.asked.length).toBe(6);
  await expect(about).toHaveValue(`${before} Open late on Fridays.`);

  let send = () => {};
  const held = new Promise<void>((resolve) => (send = resolve));
  await page.route('**/settings', async (route) => {
    if (route.request().method() === 'POST') await held;
    await route.continue();
  });
  await save.click();
  await about.fill(`${before} Typed too late.`);
  send();
  await expect(saved).toBeVisible();
  say.yes = true;
  await back.click();
  await expect(dashboard).toBeVisible();
  expect(say.asked).toHaveLength(7);

  // As it was. Once everything is saved, nothing is asked.
  await page.goto(`/dealer/${dealership}/settings`);
  await expect(about).toHaveValue(`${before} Open late on Fridays.`);
  await about.fill(before);
  await save.click();
  await expect(saved).toBeVisible();
  await back.click();
  await expect(dashboard).toBeVisible();
  expect(say.asked).toHaveLength(7);
});

test('one file that is not a photo does not stop the others', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'phone', 'One project is enough.');
  const front = await page.request.get('/dealer/login');
  test.skip(front.status() === 404, 'Dealer Tools are switched off in the launch build.');

  answers(page).yes = true;
  await businessLogIn(page, '/dealer', 'lakeside-owner@carza.test');
  await page.getByRole('link', { name: '+ Add Vehicle' }).click();
  await page.getByLabel('Year').fill('2021');
  await page.getByLabel('Make').selectOption({ label: 'Ferrari' });
  await page.getByLabel('Model').selectOption({ label: 'Roma' });
  await page.getByLabel('Stock number').fill(`PIC${Date.now().toString(36).toUpperCase()}`);
  await page.getByLabel('Mileage').fill('100');
  await page.getByLabel('Asking price (USD)').fill('200,000');
  await page.getByRole('button', { name: 'Save as Draft' }).click();
  await expect(page).toHaveURL(/\?added=1$/);

  await page
    .getByLabel('Choose photos to add')
    .setInputFiles([photo('front.png'), notAPhoto('window sticker.png'), photo('side.png')]);
  await expect(page.locator('ul li img[alt*="photo"]')).toHaveCount(2);
  await expect(
    page.getByText('Not a photo we can read: window sticker.png. Add it again as a JPEG or PNG.'),
  ).toBeVisible();

  await page.getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(page.getByText('Draft deleted.')).toBeVisible();
});
