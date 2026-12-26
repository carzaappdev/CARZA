import { randomUUID } from 'node:crypto';
import { expect, test, type Page, type Route } from '@playwright/test';
import { confirmationPath, PASSWORD } from './helpers';

// Joining with an email and a password. The person chooses their @username; an email that already
// has an account is told so, on the form; a new one is sent a link to confirm.

test.beforeEach(async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'phone', 'One project is enough.');
  // These tests make accounts and send their emails. Where the Supabase address is known, it has to
  // be the local stack's.
  // eslint-disable-next-line no-restricted-syntax -- a spec runs outside the app and has no env module
  const supabase = process.env.NEXT_PUBLIC_SUPABASE_URL;
  test.skip(
    !!supabase && !/^http:\/\/(127\.0\.0\.1|localhost)(:|\/|$)/.test(supabase),
    'Sign-up is only tested against the local stack.',
  );
  await page.addInitScript(() => localStorage.setItem('carza:cookie-notice', 'ok'));
  await page.goto('/sign-up');
});

const checkYourEmail = (page: Page) => page.getByRole('heading', { name: 'Check your email' });

/** A username nobody has: 3–30 letters, numbers and underscores. */
const unusedUsername = () => `sam_${randomUUID().slice(0, 13).replace('-', '_')}`;
/** An email nobody has joined with, whatever else is running at the same moment. */
const newEmail = () => `joiner-${randomUUID().slice(0, 13)}@carza.test`;

async function join(page: Page, email: string, username = unusedUsername()) {
  await page.getByLabel('Display name').fill('Sam Rivera');
  await page.getByLabel('Username').fill(username);
  await page.getByLabel('Email address').fill(email);
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
  await page.getByRole('checkbox').check();
  await page.getByRole('button', { name: 'Create account' }).click();
}

/** Answers the browser's sign-up request in Supabase's place. The request is to another origin. */
const answerSignUp = (page: Page, status: number, body: object) =>
  page.route(/\/auth\/v1\/signup(\?|$)/, (route: Route) =>
    route.fulfill({
      status,
      contentType: 'application/json',
      headers: { 'access-control-allow-origin': '*' },
      body: JSON.stringify(body),
    }),
  );

test('an email that already has an account is told so, with the ways back in', async ({ page }) => {
  // Arriving from somewhere that asked them to sign in: the way back there is kept.
  await page.goto('/sign-up?next=/events');
  await join(page, 'buyer1@carza.test');

  // Said on the email field itself, which takes the focus so it is on screen and read out.
  const email = page.getByLabel('Email address');
  await expect(email).toHaveAccessibleDescription(/already has a Carza account/);
  await expect(email).toBeFocused();
  await expect(email).toHaveValue('buyer1@carza.test');
  const form = page.locator('form');
  await expect(form.getByRole('link', { name: 'Sign in' })).toHaveAttribute(
    'href',
    '/sign-in?next=%2Fevents',
  );
  await expect(form.getByRole('link', { name: 'reset your password' })).toHaveAttribute(
    'href',
    '/reset-password',
  );

  // A different email goes through from the same form.
  await join(page, newEmail());
  await expect(checkYourEmail(page)).toBeVisible();
});

const usernameStep = (page: Page) => page.getByRole('heading', { name: 'Choose your username.' });
const firstSetupStep = (page: Page) => page.getByRole('heading', { name: 'Make Carza yours.' });

/** Opens the link in the confirmation email and goes on into first-run setup. */
async function confirmEmail(page: Page, email: string) {
  await page.goto(await confirmationPath(page, email));
  await page.getByRole('button', { name: 'Confirm and continue' }).click();
  await expect(page).toHaveURL(/\/welcome$/);
}

/** The one version of our Terms the signed-in member has on record, and when they agreed: just now. */
async function expectAgreed(page: Page) {
  const file = (await (await page.request.get('/account/export')).json()) as {
    agreements: { version: string; agreed_at: string }[];
  };
  expect(file.agreements).toEqual([
    { version: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/), agreed_at: expect.any(String) },
  ]);
  expect(Date.now() - Date.parse(file.agreements[0]?.agreed_at ?? '')).toBeLessThan(120_000);
}

test('the account gets the username its owner chose, and setup does not ask again', async ({
  page,
}) => {
  // Typed the way it is shown everywhere else: with the "@" and a capital.
  const username = unusedUsername();
  const email = newEmail();
  await join(page, email, `@${username.replace('sam', 'Sam')}`);
  await expect(checkYourEmail(page)).toBeVisible();

  await confirmEmail(page, email);
  await expect(firstSetupStep(page)).toBeVisible();
  await expect(usernameStep(page)).toHaveCount(0);

  await page.goto(`/u/${username}`);
  await expect(page.getByText(`@${username}`).first()).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Sam Rivera' })).toBeVisible();
  await expectAgreed(page);
});

// Joining with Google makes the account before Carza can ask for a username, and brings the person back
// with a code. The same thing, with an email: the sign-up arrives with nothing of the form in it.
test('someone who joined without a username chooses one first thing in setup', async ({ page }) => {
  let supabase = '';
  await page.route(/\/auth\/v1\/signup(\?|$)/, async (route: Route) => {
    const body = route.request().postDataJSON() as { data: Record<string, unknown> };
    delete body.data.username;
    delete body.data.agreed_to;
    supabase = new URL(route.request().url()).origin;
    await route.continue({ postData: JSON.stringify(body) });
  });
  const email = newEmail();
  await join(page, email);
  await expect(checkYourEmail(page)).toBeVisible();
  const link = new URL(await confirmationPath(page, email), supabase);
  const back = await page.request.get(
    `${supabase}/auth/v1/verify?type=signup&token=${link.searchParams.get('token_hash')}`,
    { maxRedirects: 0 },
  );
  const code = new URL(back.headers().location ?? '').searchParams.get('code');
  await page.goto(`/auth/callback?code=${code}&next=/welcome`);
  await expect(page).toHaveURL(/\/welcome$/);
  await expectAgreed(page);

  // Setup starts with the username, showing the one that was made up for them.
  await expect(usernameStep(page)).toBeVisible();
  const field = page.getByLabel('Username');
  await expect(field).toHaveValue(/^samrivera_[0-9a-f]{6}$/);

  // One someone has is refused there and then.
  await field.fill('buyer1');
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(field).toHaveAccessibleDescription(/That username is taken\./);

  const username = unusedUsername();
  await field.fill(`@${username}`);
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(firstSetupStep(page)).toBeVisible();

  // It is theirs, and setup does not ask again.
  await page.reload();
  await expect(firstSetupStep(page)).toBeVisible();
  await expect(usernameStep(page)).toHaveCount(0);
  await page.goto(`/u/${username}`);
  await expect(page.getByText(`@${username}`).first()).toBeVisible();
});

test('a username someone already has is said on the field, and no account is made', async ({
  page,
}) => {
  let signUps = 0;
  page.on('request', (request) => {
    if (/\/auth\/v1\/signup(\?|$)/.test(request.url())) signUps += 1;
  });
  const email = newEmail();
  // A sample member's, then one Carza keeps for itself: both read the same way.
  for (const taken of ['buyer1', 'carza_support']) {
    await join(page, email, taken);
    const field = page.getByLabel('Username');
    await expect(field).toHaveAccessibleDescription(/That username is taken\./);
    await expect(field).toBeFocused();
  }
  // One that can't be a username at all never leaves the form.
  await join(page, email, 'no spaces');
  await expect(page.getByLabel('Username')).toHaveAccessibleDescription(
    /3–30 characters: letters, numbers and underscores\./,
  );
  expect(signUps).toBe(0);

  // A free one goes through from the same form.
  await join(page, email);
  await expect(checkYourEmail(page)).toBeVisible();
  expect(signUps).toBe(1);
});

// Supabase answers a sign-up for a taken email in one of two ways. The local stack gives an error
// (the test above). The hosted service gives 200 and a stand-in user with no sign-in methods, which is
// what the live site gets: give the form that answer.
test('the hosted service’s answer for a taken email is read the same way', async ({ page }) => {
  const now = new Date().toISOString();
  await answerSignUp(page, 200, {
    id: '6f1c2a54-3d0e-4b7a-9c7e-2f6f5f0d8a11',
    aud: 'authenticated',
    role: '',
    email: 'member@carza.test',
    phone: '',
    confirmation_sent_at: now,
    app_metadata: { provider: 'email', providers: ['email'] },
    user_metadata: { display_name: 'Sam Rivera' },
    identities: [],
    created_at: now,
    updated_at: now,
    is_anonymous: false,
  });
  await join(page, 'member@carza.test');

  const email = page.getByLabel('Email address');
  await expect(email).toHaveAccessibleDescription(/already has a Carza account/);
  await expect(email).toBeFocused();
});

test('a new email is sent a link, and asking again straight away is sent back to the inbox', async ({
  page,
}) => {
  const email = newEmail();
  await join(page, email);
  await expect(checkYourEmail(page)).toBeVisible();
  await expect(page.getByText(email)).toBeVisible();

  // Within a minute Supabase refuses to email the same address again. The link is on its way, and the
  // form knows it: it is the inbox again, not an error.
  await page.getByRole('button', { name: 'Wrong email? Start over' }).click();
  await join(page, email);
  await expect(checkYourEmail(page)).toBeVisible();
  await expect(page.getByText(email)).toBeVisible();
});

// The same refusal also means the project has sent all the emails it may this hour. Then nothing went
// out and no account was made, so the form must not say a link was sent.
test('a sign-up refused by the hourly email limit is not told a link was sent', async ({
  page,
}) => {
  await answerSignUp(page, 429, {
    code: 429,
    error_code: 'over_email_send_rate_limit',
    msg: 'email rate limit exceeded',
  });
  const email = newEmail();
  await join(page, email);

  // The form is still there, with what was typed, and says what happened.
  await expect(page.locator('form').getByRole('alert')).toHaveText(
    'Too many emails sent. Wait a few minutes and try again.',
  );
  await expect(page.getByLabel('Email address')).toHaveValue(email);
});
