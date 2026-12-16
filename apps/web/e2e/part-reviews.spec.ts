import { expect, test, type Browser, type Locator, type Page } from '@playwright/test';
import { fillGarage, memberSignIn } from './helpers';

// Part reviews (the owner, 2026-12-16: "Reviews for parts at the bottom"; stars and comments, from
// any member). They are at the bottom of a part's screen in the full-experience build; the launch
// build hides Parts, so this spec skips itself there.

const ADMIN = 'admin@carza.test';
const seenNotice = () => localStorage.setItem('carza:cookie-notice', 'ok');

test.beforeEach(async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'phone', 'A phone layout; one project is enough.');
  await page.addInitScript(seenNotice);
  const parts = await page.request.get('/parts');
  test.skip(parts.status() === 404, 'Parts is switched off in the launch build.');
});

/** Another member, signed in, in a browser of their own. */
async function memberPage(browser: Browser, email: string) {
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.addInitScript(seenNotice);
  await memberSignIn(page, email);
  return { context, page };
}

const reviewsOf = (page: Page) => page.getByRole('region', { name: 'Reviews' });

/** Opens a part and takes the member's own review off it if an earlier run left one. */
async function openWithoutMine(page: Page, slug: string) {
  page.on('dialog', (dialog) => void dialog.accept());
  await page.goto(`/parts/p/${slug}`);
  const reviews = reviewsOf(page);
  await expect(reviews.getByRole('heading', { name: 'Reviews' })).toBeVisible();
  const write = reviews.getByRole('button', { name: 'Write a review' });
  const remove = reviews.getByRole('button', { name: 'Delete' });
  await expect(write.or(remove)).toBeVisible();
  if (await remove.isVisible()) {
    await remove.click();
    await expect(write).toBeVisible();
  }
  return reviews;
}

/**
 * Picks the stars in the open form, by tapping the star itself as a member does (the radio behind it
 * is there for keyboards and screen readers, and is too small to tap). A tap before the page's
 * script has loaded does nothing, so it is repeated until the star is the chosen one.
 */
async function rate(form: Locator, stars: number) {
  const name = stars === 1 ? '1 star' : `${stars} stars`;
  await expect(async () => {
    await form
      .locator('label')
      .filter({ hasText: new RegExp(`^${name}$`) })
      .click({ timeout: 2_000 });
    await expect(form.getByRole('radio', { name })).toBeChecked({ timeout: 1_000 });
  }).toPass({ timeout: 15_000 });
}

test('members review a part with stars and a comment; others read it, report it, and Carza takes it down', async ({
  page,
  browser,
}) => {
  test.slow(); // three members and an admin, each in turn
  const slug = 'mishimoto-intercooler';
  const first = `Fit was perfect, intake temps dropped a lot. ${Date.now()}`;
  const second = `Changed my mind: it is brilliant. ${Date.now()}`;

  // --- A visitor reads a part's reviews and is asked to sign in to write one.
  await page.goto(`/parts/p/${slug}`);
  const visitor = reviewsOf(page);
  await expect(visitor.getByRole('heading', { name: 'Reviews' })).toBeVisible();
  await expect(visitor.getByRole('link', { name: 'Sign in to write a review' })).toHaveAttribute(
    'href',
    `/sign-in?next=${encodeURIComponent(`/parts/p/${slug}`)}`,
  );
  await expect(visitor.getByRole('button', { name: 'Write a review' })).toHaveCount(0);
  // The section is the last thing on the screen.
  const sections = await page
    .getByRole('main')
    .evaluate((main) =>
      [...main.querySelectorAll('section, [role="tablist"]')].map(
        (el) => el.getAttribute('aria-label') ?? el.getAttribute('aria-labelledby'),
      ),
    );
  expect(sections.at(-1)).toBe('reviews-title');

  // --- A member writes one: stars are needed, a comment is not.
  const writer = await memberPage(browser, 'buyer2@carza.test');
  const mine = await openWithoutMine(writer.page, slug);
  await mine.getByRole('button', { name: 'Write a review' }).click();
  const form = mine.getByRole('form', { name: 'Write a review' });
  // Posting without stars says what is missing, next to the stars, and posts nothing.
  await expect(async () => {
    await form.getByRole('button', { name: 'Post review' }).click({ timeout: 2_000 });
    await expect(form.getByRole('alert')).toHaveText('Choose 1 to 5 stars.', { timeout: 2_000 });
  }).toPass({ timeout: 15_000 });
  await expect(form.getByRole('radiogroup', { name: 'Your rating' })).toHaveAttribute(
    'aria-invalid',
    'true',
  );
  await rate(form, 4);
  await expect(form.getByRole('alert')).toHaveCount(0);
  await form.getByLabel('Your review (optional)').fill(first);
  await form.getByRole('button', { name: 'Post review' }).click();
  await expect(writer.page.getByText('Review posted')).toBeVisible();
  const own = mine.locator('article').filter({ hasText: 'Your review' });
  await expect(own).toContainText(first);
  await expect(own.getByRole('img', { name: '4 out of 5 stars' })).toBeVisible();
  await expect(own).not.toContainText('Edited');
  // One review per member per part: there is no second "Write a review".
  await expect(mine.getByRole('button', { name: 'Write a review' })).toHaveCount(0);

  // --- They change it: the stars and the words move, and it says it was edited.
  await mine.getByRole('button', { name: 'Edit' }).click();
  const edit = mine.getByRole('form', { name: 'Edit your review' });
  await expect(edit.getByRole('radio', { name: '4 stars' })).toBeChecked();
  await expect(edit.getByLabel('Your review (optional)')).toHaveValue(first);
  await rate(edit, 5);
  await edit.getByLabel('Your review (optional)').fill(second);
  await edit.getByRole('button', { name: 'Save changes' }).click();
  await expect(writer.page.getByText('Review updated')).toBeVisible();
  await expect(own).toContainText(second);
  await expect(own).toContainText('Edited');
  await expect(own.getByRole('img', { name: '5 out of 5 stars' })).toBeVisible();
  await writer.context.close();

  // --- Everyone reads it, a visitor too, with the average at the top of the part's screen.
  await page.reload();
  const theirs = visitor.getByRole('listitem').filter({ hasText: second });
  await expect(theirs).toContainText('Priya Shah');
  await expect(theirs.getByRole('img', { name: '5 out of 5 stars' })).toBeVisible();
  await expect(theirs.getByRole('link', { name: 'Priya Shah' })).toHaveAttribute(
    'href',
    '/u/buyer2',
  );
  // A visitor has nothing to act on a review with.
  await expect(theirs.getByRole('button', { name: 'More' })).toHaveCount(0);
  const top = page
    .getByRole('main')
    .getByRole('link', { name: /^Rated \d\.\d out of 5, \d+ reviews?\. Go to the reviews$/ });
  await expect(top).toHaveAttribute('href', '#reviews');

  // --- Another member reads it, writes their own without a comment, and reports the first.
  const second_ = await memberPage(browser, 'buyer1@carza.test');
  const list = await openWithoutMine(second_.page, slug);
  await list.getByRole('button', { name: 'Write a review' }).click();
  const quick = list.getByRole('form', { name: 'Write a review' });
  await rate(quick, 2);
  await quick.getByRole('button', { name: 'Post review' }).click();
  await expect(second_.page.getByText('Review posted')).toBeVisible();
  // Their own comes first, then everyone else's.
  await expect(list.locator('article').first()).toContainText('Your review');
  await expect(list.locator('article').first().getByRole('img')).toHaveAccessibleName(
    '2 out of 5 stars',
  );
  const reported = list.getByRole('listitem').filter({ hasText: second });
  await reported.getByRole('button', { name: 'More' }).click();
  await second_.page.getByRole('menuitem', { name: 'Report review' }).click();
  await second_.page.getByRole('dialog').getByText('Spam', { exact: true }).click();
  await second_.page.getByRole('button', { name: 'Send report' }).click();
  await expect(second_.page.getByText('Thanks for letting us know')).toBeVisible();
  await second_.context.close();

  // --- Carza finds the report with the review as it read, and removes the review from it.
  const carza = await memberPage(browser, ADMIN);
  await carza.page.goto('/account/reports');
  carza.page.on('dialog', (dialog) => void dialog.accept());
  const card = carza.page.getByRole('listitem').filter({ hasText: second });
  await expect(card).toContainText(/part_review/i);
  await expect(card).toContainText('5 of 5 stars');
  await expect(card).toContainText('Mishimoto');
  await expect(card.getByRole('link', { name: 'Open' })).toHaveAttribute(
    'href',
    `/parts/p/${slug}#reviews`,
  );
  await card.getByRole('button', { name: 'Remove' }).click();
  await expect(carza.page.getByText('Removed', { exact: true })).toBeVisible();
  // Carza's own accounts don't review parts: the part's screen says so, and offers them no form.
  await carza.page.goto(`/parts/p/${slug}`);
  const staff = reviewsOf(carza.page);
  await expect(staff.getByText('Carza’s own accounts don’t review parts.')).toBeVisible();
  await expect(staff.getByRole('button', { name: 'Write a review' })).toHaveCount(0);
  await carza.context.close();

  // --- It is gone for everyone; the other member's is still there, and is what the part now adds
  // up to for anyone who reads no other.
  await page.reload();
  await expect(visitor.getByText(second)).toHaveCount(0);
  const kept = visitor.getByRole('listitem').filter({ hasText: 'Jordan Reyes' });
  await expect(kept.getByRole('img', { name: '2 out of 5 stars' })).toBeVisible();
});

test('a review is marked with the reviewer’s car when the part is on their build, and Carza’s own product takes none yet', async ({
  page,
}) => {
  test.slow(); // signs in, adds cars, then reviews a part

  await memberSignIn(page, 'buyer3@carza.test');
  await fillGarage(page);
  const slug = 'invidia-q300-catback';
  const reviews = await openWithoutMine(page, slug);
  const main = page.getByRole('main');

  // "I have this" puts the part on the Primary vehicle's build (unless it was there already).
  const have = main.getByRole('button', { name: 'I have this' });
  await expect(have.or(main.getByText('On your build'))).toBeVisible();
  const added = await have.isVisible();
  if (added) await have.click();
  await expect(main.getByText('On your build')).toBeVisible();

  await reviews.getByRole('button', { name: 'Write a review' }).click();
  const form = reviews.getByRole('form', { name: 'Write a review' });
  await rate(form, 5);
  await form.getByRole('button', { name: 'Post review' }).click();
  await expect(page.getByText('Review posted')).toBeVisible();
  const own = reviews.locator('article').filter({ hasText: 'Your review' });
  await expect(own).toContainText('On your 2019 Subaru WRX');

  // Nothing wider than the narrowest phones, with a review and the form open.
  await page.setViewportSize({ width: 320, height: 800 });
  await reviews.getByRole('button', { name: 'Edit' }).click();
  await expect(reviews.getByRole('form', { name: 'Edit your review' })).toBeVisible();
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
  await reviews.getByRole('button', { name: 'Cancel' }).click();

  // Leave the part as it was found, for the next run. (openWithoutMine answers the "Delete?".)
  await reviews.getByRole('button', { name: 'Delete' }).click();
  await expect(reviews.getByRole('button', { name: 'Write a review' })).toBeVisible();

  // --- What Carza sells itself can't be had yet, so it takes no reviews, and says why.
  await page.goto('/parts/p/carza-air-freshener');
  const closed = reviewsOf(page);
  await expect(closed.getByText('Reviews open once this is on sale.')).toBeVisible();
  await expect(closed.getByRole('button')).toHaveCount(0);
  await expect(closed.getByRole('link')).toHaveCount(0);

  // --- Leave the build as it was found too: the other Parts specs look at this member's parts.
  if (added) {
    await page.goto('/account/garage');
    await page.locator('main a[href^="/garage/"]', { hasText: 'WRX' }).first().click();
    await expect(page).toHaveURL(/\/garage\/[0-9a-f-]{36}$/);
    const onBuild = page.getByRole('button', { name: 'Remove Invidia Q300 cat-back exhaust' });
    await onBuild.click();
    await expect(onBuild).toHaveCount(0);
  }
});
