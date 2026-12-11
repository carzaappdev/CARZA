import { expect, test, type Browser } from '@playwright/test';
import { PASSWORD, memberSignIn } from './helpers';

// Dealer email is part of the full app (NEXT_PUBLIC_CARZA_FULL_EXPERIENCE=1); the launch build hides
// it, so this spec skips itself there.
//
// No mail provider is connected in local development or CI, so this checks the mock adapter end to
// end: an invitation is recorded, not sent, the app says so honestly, and the record (without the
// invitation link) is Carza's alone to read.
const OWNER = 'lakeside-owner@carza.test';
const DEALERSHIP = 'Lakeside Toyota Honda';

async function newPerson(browser: Browser) {
  const context = await browser.newContext({ viewport: { width: 412, height: 915 } });
  const page = await context.newPage();
  await page.addInitScript(() => localStorage.setItem('carza:cookie-notice', 'ok'));
  return { context, page };
}

test('an invitation email is recorded by the mock adapter, and only Carza can see the record', async ({
  browser,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'phone', 'One project is enough.');
  const owner = await newPerson(browser);
  const front = await owner.page.request.get('/dealer/login');
  test.skip(front.status() === 404, 'Dealer Tools are switched off in the launch build.');
  test.slow();

  // --- The owner invites someone.
  const invited = `mail-check-${Date.now().toString(36)}@carza.test`;
  await owner.page.goto('/dealer/login');
  await owner.page.getByLabel('Business email').fill(OWNER);
  await owner.page.getByLabel('Password', { exact: true }).fill(PASSWORD);
  await owner.page.getByRole('button', { name: 'Log In' }).click();
  await expect(owner.page.getByRole('heading', { name: 'Dealer Dashboard' })).toBeVisible({
    timeout: 20_000,
  });
  const base = new URL(owner.page.url()).pathname;
  await owner.page.goto(`${base}/team`);
  await owner.page.getByLabel('Work email').fill(invited);
  await owner.page.getByRole('button', { name: 'Create Invitation' }).click();
  const ready = owner.page
    .getByRole('status')
    .filter({ hasText: `Invitation ready for ${invited}.` });
  await expect(ready).toBeVisible();
  const link = (await owner.page.locator('form code').textContent()) ?? '';
  const token = /[0-9a-f]{64}$/.exec(link)?.[0] ?? '';
  expect(token).not.toBe('');
  // With no provider connected nothing was emailed, and the screen doesn't claim otherwise.
  await expect(ready).toContainText('Send them this link.');
  await expect(ready).not.toContainText('emailed it');

  // --- Carza's admin sees the attempt on record: recorded, not sent, and without the link.
  const carza = await newPerson(browser);
  await memberSignIn(carza.page, 'admin@carza.test');
  await carza.page.goto('/account/email-log');
  await expect(carza.page.getByRole('heading', { name: 'Email log' })).toBeVisible();
  await expect(
    carza.page.getByText(
      'No mail provider is connected. Emails are recorded here and are not being sent.',
    ),
  ).toBeVisible();
  const entry = carza.page.getByRole('listitem').filter({ hasText: invited });
  await expect(entry).toHaveCount(1);
  await expect(entry).toContainText(`You’re invited to join ${DEALERSHIP} on CARZA`);
  await expect(entry).toContainText('Team invitation');
  await expect(entry).toContainText('Recorded, not sent');
  const html = await carza.page.content();
  expect(html).not.toContain(token);
  expect(html).not.toContain('/dealer/invite/');
  const overflow = await carza.page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
  await carza.context.close();

  // --- Nobody else can open the record: not the dealership's owner, not a member.
  await owner.page.goto('/account/email-log');
  await expect(owner.page.getByRole('heading', { name: /not found/i })).toBeVisible();

  // --- Tidy up: the invitation is revoked.
  await owner.page.goto(`${base}/team`);
  await owner.page
    .getByRole('listitem')
    .filter({ hasText: invited })
    .getByRole('button', { name: 'Revoke' })
    .click();
  await expect(owner.page.getByText('Invitation revoked. Its link no longer works.')).toBeVisible();
  await owner.context.close();
});

test('a member can switch activity emails off and on in Settings', async ({
  browser,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'phone', 'One project is enough.');
  const member = await newPerson(browser);
  const front = await member.page.request.get('/dealer/login');
  test.skip(front.status() === 404, 'Activity emails belong to the full app.');

  await memberSignIn(member.page, 'buyer2@carza.test');
  await member.page.goto('/account/settings#alerts');
  const toggle = member.page.getByRole('switch', {
    name: 'Email me about messages, test drives and offers',
  });
  await expect(toggle).toBeChecked();
  await expect(member.page.getByText(/Emails about your account.*are always sent/)).toBeVisible();

  await toggle.click();
  await expect(toggle).not.toBeChecked();
  await member.page.reload();
  await expect(toggle).not.toBeChecked();

  await toggle.click();
  await expect(toggle).toBeChecked();
  await member.page.reload();
  await expect(toggle).toBeChecked();
  await member.context.close();
});
