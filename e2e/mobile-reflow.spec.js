import { test, expect } from '@playwright/test';

test.use({ viewport: { width: 390, height: 844 } });
test('téléphone : la carte, les indicateurs et le guide restent accessibles', async ({ page }) => {
  await page.addInitScript(() => {
    const original = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function(type, ...args) {
      return ['webgl', 'webgl2', 'experimental-webgl'].includes(type) ? null : original.call(this, type, ...args);
    };
  });
  await page.route('**/api/**', route => route.fulfill({ json: { results: [] } }));
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Carte de l’électricité en France' })).toBeVisible();
  await expect(page.getByTestId('map-fallback')).toBeVisible();
  const map = await page.getByTestId('map-fallback').boundingBox();
  expect(map.height).toBeGreaterThan(300);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 2)).toBe(true);
  await page.getByRole('link', { name: "Comprendre l'électricité en France" }).scrollIntoViewIfNeeded();
  await expect(page.getByRole('link', { name: "Comprendre l'électricité en France" })).toBeVisible();
});
