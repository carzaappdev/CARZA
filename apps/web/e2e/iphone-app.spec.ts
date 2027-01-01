import { randomUUID } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';
import { devices, memberSignIn, signOutFromMenu } from './helpers';

// The iPhone app (apps/ios) shows these same pages in a window of its own, and does for them what a page
// can't. Here a stand-in answers what pages ask it for. The app itself is tested on GitHub's Mac
// (apps/ios/CarzaUITests).
test.use({
  userAgent:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CarzaApp/1',
});

/** An iPhone whose owner allows alerts when asked: what pages asked of it, and whether alerts come. */
async function inTheApp(page: Page) {
  const iphone = { asked: [] as string[], allowed: false, alerts: false };
  const token = randomUUID().replaceAll('-', '').repeat(2);
  await page.exposeFunction('askTheApp', (ask: { do: string }) => {
    iphone.asked.push(ask.do);
    if (ask.do === 'alerts-on') iphone.allowed = iphone.alerts = true;
    if (ask.do === 'alerts-off') iphone.alerts = false;
    return {
      permission: iphone.allowed ? 'granted' : 'default',
      ...(iphone.alerts && { token }),
    };
  });
  await page.addInitScript(() => {
    localStorage.setItem('carza:cookie-notice', 'ok');
    const postMessage = (ask: unknown) =>
      (window as unknown as { askTheApp: (ask: unknown) => Promise<unknown> }).askTheApp(ask);
    Object.assign(window, { webkit: { messageHandlers: { carza: { postMessage } } } });
  });
  return iphone;
}

test('alerts in the iPhone app belong to whoever is signed in on the phone', async ({ page }) => {
  const iphone = await inTheApp(page);
  const here = page.getByRole('switch', { name: 'Alerts on this device' });
  await memberSignIn(page, 'buyer1@carza.test');
  await page.goto('/account/settings');

  // Carza's server can't send to iPhones before Carza has an Apple developer account.
  if (!(await page.request.get('/.well-known/apple-app-site-association')).ok()) {
    await expect(page.getByText('Alerts aren’t in the iPhone app yet.')).toBeVisible();
    await expect(here).toBeDisabled();
    return;
  }

  // Nobody is asked anything before they turn them on.
  await expect(here).toBeEnabled();
  await expect(here).not.toBeChecked();
  expect(iphone.asked).not.toContain('alerts-on');
  const before = await devices(page);
  await here.click();
  await expect(here).toBeChecked();
  expect(await devices(page)).toBe(before + 1);
  await page.reload();
  await expect(here).toBeChecked();
  await signOutFromMenu(page);
  expect(iphone.alerts).toBe(false);

  // The next member on the phone starts without, also when the phone still has its address with Apple.
  iphone.alerts = true;
  await memberSignIn(page, 'buyer2@carza.test');
  await page.goto('/account/settings');
  await expect.poll(() => iphone.alerts).toBe(false);
  await expect(here).not.toBeChecked();

  // Notifications offers them.
  await page.goto('/notifications');
  await page.getByRole('button', { name: 'Turn on' }).click();
  await expect(page.getByText('Alerts are on.')).toBeVisible();
  await page.goto('/account/settings');
  await expect(here).toBeChecked();
  await here.click();
  await expect(here).not.toBeChecked();
  expect(iphone.alerts).toBe(false);

  // The phone went from the first member to the second, and then to nobody.
  await signOutFromMenu(page);
  await memberSignIn(page, 'buyer1@carza.test');
  expect(await devices(page)).toBe(before);
});

test('a like is felt in the iPhone app', async ({ page }) => {
  const iphone = await inTheApp(page);
  await memberSignIn(page, 'buyer1@carza.test');
  const like = page.getByRole('button', { name: /^Like, / }).first();
  const felt = () => iphone.asked.filter((ask) => ask === 'tap').length;
  // A page that has only just arrived doesn't answer a tap before its own code is running.
  await expect(async () => {
    await like.click();
    await expect(like).toHaveAttribute('aria-pressed', 'true', { timeout: 1_000 });
  }).toPass({ timeout: 15_000 });
  expect(felt()).toBe(1);

  // Taking it back isn't felt.
  const saved = page.waitForResponse((r) => !!r.request().postData()?.includes('"liked":false'));
  await like.click();
  await saved;
  expect(felt()).toBe(1);
});

test('Carza names the iPhone app as its own once it has an Apple developer account', async ({
  request,
}) => {
  const answer = await request.get('/.well-known/apple-app-site-association');
  test.skip(answer.status() === 404, 'This server has no Apple developer account.');
  expect(answer.headers()['content-type']).toContain('application/json');
  const file = (await answer.json()) as {
    applinks: { details: { appIDs: string[]; components: { '/': string; exclude?: boolean }[] }[] };
  };
  const [app] = file.applinks.details;
  expect(app?.appIDs).toEqual([expect.stringMatching(/^[A-Z0-9]{10}\.com\.carzaapp\.app$/)]);
  // A sign-in comes back to the browser it began in.
  expect(app?.components[0]).toEqual({ '/': '/auth/callback*', exclude: true });
});
