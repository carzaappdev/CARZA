import { expect, test } from '@playwright/test';

// The owner's rule (2026-12-12): wherever CARZA is shown as a logo or a header, it is the official
// logo file, black on light and white on dark, never the name set in type.
const OFFICIAL = { light: /carza-logo-black\.png/, dark: /carza-logo-white\.png/ } as const;

for (const scheme of ['light', 'dark'] as const) {
  test(`the name is the official logo, ${scheme} theme`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme });
    for (const path of ['/', '/?feed=for-you', '/sign-in', '/sign-up', '/no-such-page']) {
      await page.goto(path);
      const logos = page.locator('img[alt="Carza"]:visible');
      await expect(logos.first(), path).toBeVisible();
      for (const logo of await logos.all()) {
        const shown = await logo.evaluate((img: HTMLImageElement) => ({
          src: decodeURIComponent(img.currentSrc),
          drawn: img.complete && img.naturalWidth > 0,
          ratio: img.getBoundingClientRect().width / img.getBoundingClientRect().height,
        }));
        expect(shown.src, path).toMatch(OFFICIAL[scheme]);
        expect(shown.drawn, path).toBe(true);
        // 734 × 132, never stretched.
        expect(shown.ratio, path).toBeCloseTo(734 / 132, 0);
      }
      // The word stands alone: no drawing beside it (2026-12-26).
      await expect(
        page.getByRole('link', { name: 'Carza home' }).locator('img[alt=""]'),
        path,
      ).toHaveCount(0);
      // Nothing spells the name out as a logo any more.
      await expect(page.getByText('CARZA', { exact: true }), path).toHaveCount(0);
    }
  });
}
