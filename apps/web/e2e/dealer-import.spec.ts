import { randomBytes } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';
import { businessLogIn } from './helpers';

// Import Cars: a dealership adds many cars at once from the list it keeps them in (a CSV file). Every row
// is checked before anything is added, one bad row doesn't stop the others, and the cars are drafts.

const csv = (...rows: string[]) => ({
  name: 'cars.csv',
  mimeType: 'text/csv',
  buffer: Buffer.from(['Stock #,Year,Make,Model,Trim,Odometer,Price,VIN', ...rows].join('\n')),
});
const choose = (page: Page, file: { name: string; mimeType: string; buffer: Buffer }) =>
  page.getByLabel('Choose a CSV file').setInputFiles(file);

test('a dealer adds the cars of a spreadsheet as drafts, and puts the bad row right', async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'phone', 'One project is enough.');
  const front = await page.request.get('/dealer/login');
  test.skip(front.status() === 404, 'Dealer Tools are switched off in the launch build.');
  await page.addInitScript(() => localStorage.setItem('carza:cookie-notice', 'ok'));

  await businessLogIn(page, '/dealer', 'lakeside-staff@carza.test');
  await expect(page.getByRole('heading', { name: 'Dealer Dashboard' })).toBeVisible();
  await page.getByRole('link', { name: /Manage Inventory/ }).click();
  await page.getByRole('link', { name: 'Import a list' }).click();
  await expect(page.getByRole('heading', { name: 'Import Cars' })).toBeVisible();

  // An Excel workbook isn't a CSV file, and the screen says what to do about it.
  await choose(page, { ...csv(), name: 'cars.xlsx', buffer: Buffer.from('PK\u0003\u0004…') });
  await expect(
    page.getByText(/That’s an Excel workbook\. Open it and save it as CSV/),
  ).toBeVisible();

  // Four rows: two good ones, one with a VIN that can't be right, and one that is on Carza already.
  const run = randomBytes(3).toString('hex').toUpperCase();
  const [good, other] = [
    `${run}-1,2022,Toyota,RAV4,XLE,"18,200",$31995.00,`,
    `${run}-2,2019,honda,Crv,Touring,44100,26500,`,
  ];
  const third = (vin: string) => `${run}-3,2021,Honda,Civic,Sport,30500,21900,${vin}`;
  const here = 'L00052,2019,Honda,Accord,Premium,40000,20000,';
  await choose(page, csv(good, third('12345'), other, here));
  const status = page.getByRole('status').filter({ hasText: 'cars.csv' });
  await expect(status).toContainText(
    '2 cars ready to add · 1 car to put right · 1 car already in your inventory',
  );
  const row = (title: string) => page.getByRole('listitem').filter({ hasText: title });
  await expect(row('2021 Honda Civic Sport')).toContainText('To put right');
  await expect(row('2021 Honda Civic Sport')).toContainText(
    `Row 3 · Stock ${run}-3VIN: A VIN is 17 letters and numbers.`,
  );
  await expect(row('2022 Toyota RAV4 XLE')).toContainText('Ready');
  await expect(row('2019 Honda CR-V Touring')).toContainText('Ready');

  // It fits the narrowest phones.
  const size = page.viewportSize();
  await page.setViewportSize({ width: 320, height: 640 });
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    ),
  ).toBeLessThanOrEqual(0);
  if (size) await page.setViewportSize(size);

  await page.getByRole('button', { name: 'Add 2 cars as drafts' }).click();
  await expect(status).toContainText('2 cars added · 1 car to put right');
  await expect(row('2022 Toyota RAV4 XLE')).toContainText('Added');

  // The same list with its VIN put right: only that car is new.
  await choose(page, csv(good, third('2HGFE2F59MH500123'), other, here));
  await expect(status).toContainText('1 car ready to add · 3 cars already in your inventory');
  // The connection drops after Carza has added it, before the answer is here. Pressed again, the screen
  // finds out that the car is there already.
  let dropped = false;
  await page.route('**/inventory/import', async (route) => {
    if (dropped || route.request().method() !== 'POST') return route.fallback();
    dropped = true;
    await route.fetch();
    await route.abort();
  });
  const addIt = page.getByRole('button', { name: 'Add 1 car as a draft' });
  await addIt.click();
  await expect(page.getByRole('alert').filter({ hasText: 'connection' })).toHaveText(
    'The connection dropped. Press the button again to add the rest.',
  );
  await addIt.click();
  await expect(status).toContainText('1 car added · 3 cars already in your inventory');
  await expect(row('2021 Honda Civic Sport')).toContainText('Added');

  // All three are among the drafts, with what the list said.
  await page.getByRole('link', { name: 'Open your drafts' }).click();
  await expect(page).toHaveURL(/\/inventory\?tab=draft$/);
  const drafts = page.getByRole('listitem').filter({ hasText: `Stock ${run}-` });
  await expect(drafts).toHaveCount(3);
  await expect(drafts.filter({ hasText: '2022 Toyota RAV4 XLE' })).toContainText('$31,995');
  await expect(drafts.filter({ hasText: '2019 Honda CR-V Touring' })).toContainText('44,100 miles');
});
