import { expect, test, type Browser, type Page } from '@playwright/test';
import {
  businessLogIn,
  confirmationPath,
  join,
  memberSignIn,
  onlyLocally,
  signOutFromApplication,
  signOutFromMenu,
  toFeed,
} from './helpers';

// Alerts belong to whoever is signed in. They stop on a device when its member signs out there,
// whichever button that is, and on their other devices when those are signed out too: by "Sign out of
// all devices", or by a new password.

/** Where the stand-in below keeps the subscription a browser holds. */
const HELD = 'test:push-subscription';

/**
 * Gives the browser a push service and the permission to show alerts: a test browser has no push
 * service, and says "denied" whatever it was granted. Each device has an address of its own.
 */
async function withPush(page: Page, device: string) {
  await page.addInitScript(
    ({ endpoint, held }) => {
      localStorage.setItem('carza:cookie-notice', 'ok');
      const subscription = {
        endpoint,
        toJSON: () => ({ endpoint, keys: { p256dh: 'p'.repeat(87), auth: 'a'.repeat(22) } }),
        unsubscribe: () => Promise.resolve(localStorage.removeItem(held)),
      };
      const pushManager = {
        getSubscription: () => Promise.resolve(localStorage.getItem(held) ? subscription : null),
        subscribe: () => {
          localStorage.setItem(held, 'yes');
          return Promise.resolve(subscription);
        },
      };
      const registration = Promise.resolve({ pushManager });
      Object.defineProperties(navigator.serviceWorker, {
        getRegistration: { value: () => registration },
        ready: { value: registration },
      });
      Object.defineProperties(Notification, {
        permission: { value: 'granted' },
        requestPermission: { value: () => Promise.resolve('granted') },
      });
    },
    { endpoint: `https://push.carza.test/${device}`, held: HELD },
  );
}

const alertsHere = (page: Page) => page.getByRole('switch', { name: 'Alerts on this device' });

async function turnOnAlerts(page: Page) {
  await page.goto('/account/settings');
  await alertsHere(page).click();
  await expect(alertsHere(page)).toBeChecked();
}

/** Whether the browser still holds its subscription, which is what brings the alerts to it. */
const holds = (page: Page) => page.evaluate((key) => localStorage.getItem(key) !== null, HELD);

/** How many devices Carza sends the signed-in member's alerts to. */
async function devices(page: Page) {
  const file = (await (await page.request.get('/account/export')).json()) as { devices: unknown[] };
  return file.devices.length;
}

/** A new member with alerts on, on this phone and on a laptop of theirs. */
async function onTwoDevices(page: Page, browser: Browser) {
  await withPush(page, 'phone');
  const { email } = await join(page);
  await toFeed(page);
  await turnOnAlerts(page);
  const laptop = await (await browser.newContext()).newPage();
  await withPush(laptop, 'laptop');
  await memberSignIn(laptop, email);
  await turnOnAlerts(laptop);
  expect(await devices(page)).toBe(2);
  return { email, laptop };
}

test.beforeEach(({}, testInfo) => {
  test.skip(testInfo.project.name !== 'phone', 'One project is enough.');
  onlyLocally();
});

test('signing out stops the alerts on this device, from the menu and from Settings', async ({
  page,
}) => {
  await withPush(page, 'phone');
  const { email } = await join(page);
  await toFeed(page);

  await turnOnAlerts(page);
  await signOutFromMenu(page);
  await expect.poll(() => holds(page), { message: 'after the account menu' }).toBe(false);

  await memberSignIn(page, email);
  await turnOnAlerts(page);
  await page.getByRole('button', { name: 'Sign out', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Tap to START' })).toBeVisible();
  await expect.poll(() => holds(page), { message: 'after Settings' }).toBe(false);
});

test('so does signing out on the status page of a business’s application', async ({ page }) => {
  const front = await page.request.get('/dealer/login');
  test.skip(front.status() === 404, 'The business logins are switched off in the launch build.');
  await withPush(page, 'phone');
  await businessLogIn(page, '/dealer', 'volt-owner@carza.test');
  await expect(page.getByRole('button', { name: 'Sign out' })).toBeVisible();
  await page.evaluate((key) => localStorage.setItem(key, 'yes'), HELD);
  await signOutFromApplication(page);
  await expect.poll(() => holds(page)).toBe(false);
});

test('signing out of all devices stops the alerts on all of them', async ({ page, browser }) => {
  const { email, laptop } = await onTwoDevices(page, browser);

  await page.goto('/account/settings');
  await page.getByRole('button', { name: 'Sign out of all devices' }).click();
  await expect(page).toHaveURL(/\/sign-in/);
  await expect.poll(() => holds(page)).toBe(false);

  // Signed in again on the laptop, whose browser was never told: Settings says that its alerts are off,
  // and they can be turned on again.
  await laptop.context().clearCookies();
  await memberSignIn(laptop, email);
  expect(await devices(laptop)).toBe(0);
  expect(await holds(laptop)).toBe(true);
  await laptop.goto('/notifications');
  await expect(laptop.getByText('Get alerts on this device')).toBeVisible();
  await laptop.goto('/account/settings');
  await expect(alertsHere(laptop)).toBeEnabled();
  await expect(alertsHere(laptop)).not.toBeChecked();
  await turnOnAlerts(laptop);
  expect(await devices(laptop)).toBe(1);
  await laptop.context().close();
});

test('signing out of all devices says so when it couldn’t', async ({ page, browser }) => {
  const { email } = await join(page);
  await toFeed(page);
  await page.goto('/account/settings');
  const everywhere = { name: 'Sign out of all devices' };

  // The session ends from a laptop, and Settings is still open here.
  const laptop = await (await browser.newContext()).newPage();
  await memberSignIn(laptop, email);
  await laptop.goto('/account/settings');
  await laptop.getByRole('button', everywhere).click();
  await expect(laptop).toHaveURL(/\/sign-in$/);
  await laptop.context().close();

  await page.getByRole('button', everywhere).click();
  await expect(page.getByText('We couldn’t finish signing out your other devices')).toBeVisible();
});

test('a new password stops the alerts on the member’s other devices', async ({ page, browser }) => {
  const { email, laptop } = await onTwoDevices(page, browser);

  await page.goto('/reset-password');
  await page.getByLabel('Email').fill(email);
  await page.getByRole('button', { name: 'Send reset link' }).click();
  await expect.poll(() => confirmationPath(page, email)).toContain('type=recovery');
  await page.goto(await confirmationPath(page, email));
  await page.getByRole('button', { name: 'Continue to reset password' }).click();
  await page.getByLabel('New password', { exact: true }).fill('another-password-1234');
  await page.getByLabel('Confirm new password').fill('another-password-1234');
  await page.getByRole('button', { name: 'Update password' }).click();
  await expect(page).not.toHaveURL(/\/update-password/);

  // Only this phone, where the member is still signed in, gets them.
  expect(await devices(page)).toBe(1);
  await page.goto('/account/settings');
  await expect(alertsHere(page)).toBeChecked();
  await laptop.context().close();
});
