import { expect, test } from '@playwright/test';
import { memberSignIn } from './helpers';

// The seeded Sunset Cruise: Jordan Reyes (buyer1) hosts it, Priya Shah (buyer2) is going, and Marcus Lee
// (buyer3) isn't. It starts an hour after the seed, so the host can take it live straight away.
const HOST = 'buyer1@carza.test';
const RIDER = 'buyer2@carza.test';
const OUTSIDER = 'buyer3@carza.test';

test('the host takes a cruise live, a member going shares where they are, and only members going see it', async ({
  page,
  browser,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'phone', 'One project is enough: they share one cruise.');
  test.slow(); // three people, and the radar reads every few seconds

  const session = async (email: string, at?: { latitude: number; longitude: number }) => {
    const context = await browser.newContext({
      ...testInfo.project.use,
      ...(at ? { geolocation: at, permissions: ['geolocation'] } : {}),
    });
    const own = await context.newPage();
    await own.addInitScript(() => localStorage.setItem('carza:cookie-notice', 'ok'));
    await memberSignIn(own, email);
    return own;
  };

  // The host finds the cruise among the events and opens its radar.
  await page.addInitScript(() => localStorage.setItem('carza:cookie-notice', 'ok'));
  await memberSignIn(page, HOST);
  await page.goto('/events');
  await page
    .getByRole('link', { name: /Sunset Cruise/ })
    .first()
    .click();
  const section = page.getByRole('region', { name: /Cruise Radar/ });
  await expect(section).toContainText('10 mi · about 30 min · 1 stop on the way');
  await section.getByRole('link', { name: 'Open Cruise Radar' }).click();
  await expect(page).toHaveURL(/\/radar$/);
  await expect(page.getByRole('heading', { name: 'Sunset Cruise', level: 1 })).toBeVisible();
  const radar = page.url();

  // Nobody can share before the host starts it.
  await expect(page.getByRole('switch', { name: /Share my location/ })).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Hide details' })).toHaveAttribute(
    'aria-expanded',
    'true',
  );
  await page.getByRole('button', { name: 'Start cruise' }).click();
  await expect(page.getByText('Live now')).toBeVisible();
  // Live, the map has the screen: the card shrinks to a bar, and its handle brings the details back.
  const details = page.getByRole('button', { name: 'Show details' });
  await expect(details).toHaveAttribute('aria-expanded', 'false');
  await expect(page.getByRole('button', { name: 'End cruise' })).toBeHidden();
  await details.click();
  await expect(page.getByRole('button', { name: 'End cruise' })).toBeVisible();

  // A member going turns sharing on; the host sees them on the radar.
  const rider = await session(RIDER, { latitude: 30.2672, longitude: -97.7431 });
  await rider.goto(radar);
  const share = rider.getByRole('switch', { name: /Share my location/ });
  // Members going get the full-screen map too, with sharing in the bar.
  await expect(rider.getByRole('button', { name: 'Show details' })).toBeVisible();
  await share.click();
  await expect(share).toBeChecked();
  await expect(rider.getByText('1 sharing')).toBeVisible({ timeout: 20_000 });
  await rider.getByRole('button', { name: 'Show details' }).click();
  await expect(rider.getByRole('list', { name: 'Members sharing' })).toContainText('You', {
    timeout: 20_000,
  });
  await expect(page.getByRole('list', { name: 'Members sharing' })).toContainText('Priya Shah', {
    timeout: 20_000,
  });

  // Leaving the radar stops sharing; opening it again doesn't start it by itself.
  await rider.getByRole('link', { name: 'Close Cruise Radar' }).click();
  await expect(rider).toHaveURL(/\/events\/[0-9a-f-]{36}$/);
  await expect(page.getByRole('list', { name: 'Members sharing' })).toHaveCount(0, {
    timeout: 20_000,
  });
  await rider.goto(radar);
  await expect(share).not.toBeChecked();
  await share.click();
  await expect(page.getByRole('list', { name: 'Members sharing' })).toContainText('Priya Shah', {
    timeout: 20_000,
  });

  // Someone who isn't going is asked to go first, and sees nobody.
  const outsider = await session(OUTSIDER);
  await outsider.goto(radar);
  await expect(outsider.getByText('Cruise Radar is for members going.')).toBeVisible();
  await expect(outsider.getByText('Priya Shah')).toHaveCount(0);

  // The host ends it for everyone: sharing stops and the position is gone.
  await page.getByRole('button', { name: 'End cruise' }).click();
  await page.getByRole('button', { name: 'End cruise' }).click();
  await expect(page.getByText('The host ended the cruise')).toBeVisible();
  await expect(page.getByRole('list', { name: 'Members sharing' })).toHaveCount(0);
  await expect(share).toBeDisabled({ timeout: 30_000 });
  await expect(share).not.toBeChecked();
  await expect(rider.getByRole('list', { name: 'Members sharing' })).toHaveCount(0);

  // Started again, the map has the screen again, though the host ended it with the details open.
  await page.getByRole('button', { name: 'Start cruise' }).click();
  await expect(page.getByRole('button', { name: 'Show details' })).toHaveAttribute(
    'aria-expanded',
    'false',
  );
});
