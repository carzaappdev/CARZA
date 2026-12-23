import { expect, test } from '@playwright/test';
import { asVisitor, join, memberSignIn, onlyLocally, PASSWORD, toFeed } from './helpers';

// Suspending a member (Mahdy, 2026-12-23). A Carza admin does it from the member's profile, with a
// reason only admins see. The member is signed out and can't sign in, and nobody but Carza's admins sees
// their profile or what they made. Lifting it gives everything back.

test('a Carza admin suspends a member, and lifts it again', async ({
  page,
  browser,
  baseURL,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'phone', 'One project is enough.');
  onlyLocally();
  test.slow(); // an account of its own, and three sign-ins
  await page.addInitScript(() => localStorage.setItem('carza:cookie-notice', 'ok'));

  const { email, username } = await join(page);
  const signIn = async () => {
    await page.goto('/sign-in');
    await page.getByLabel('Email').fill(email);
    await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
    await page.getByRole('button', { name: 'Sign in' }).click();
  };
  const profile = `/u/${username}`;
  const reason = 'Sells cars that aren’t theirs.';

  await asVisitor(browser, baseURL, async (admin) => {
    const notice = admin.getByRole('region', { name: 'Suspended' });
    const suspend = admin.getByRole('button', { name: 'Suspend', exact: true });
    await memberSignIn(admin, 'admin@carza.test');
    await admin.goto(profile);
    await suspend.click();
    const dialog = admin.getByRole('dialog', { name: `Suspend @${username}?` });
    const confirm = dialog.getByRole('button', { name: 'Suspend', exact: true });
    await expect(confirm).toBeDisabled(); // not without a reason
    await dialog.getByLabel(/^Why\?/).fill(reason);
    await confirm.click();
    await expect(notice).toContainText(reason);
    await expect(suspend).toHaveCount(0);
    await expect(admin.getByRole('button', { name: 'Follow' })).toHaveCount(0);

    // The member's phone was signed in all along. It isn't now, and it is told why.
    await page.goto('/account/settings');
    await expect(page).toHaveURL(/\/sign-in/);
    await signIn();
    await expect(page.getByText(/^This account is suspended\./)).toBeVisible();
    // Signed out, that phone is anyone: they don't find the member.
    await page.goto(profile);
    await expect(page.getByRole('heading', { name: 'Page not found' })).toBeVisible();

    // The admin finds them again in Reports.
    await admin.goto('/account/reports');
    const entry = admin.getByRole('listitem').filter({ hasText: reason });
    await entry.getByRole('link', { name: `@${username}` }).click();
    await admin.getByRole('button', { name: 'Lift suspension' }).click();
    await expect(suspend).toBeVisible();
    await expect(notice).toHaveCount(0);
  });

  await page.goto(profile);
  await expect(page.getByRole('heading', { name: 'Sam Rivera' })).toBeVisible();
  await signIn();
  await toFeed(page);
});
