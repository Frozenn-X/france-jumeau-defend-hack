import { test, expect } from '@playwright/test';

test.use({ viewport: { width: 390, height: 844 } });

test('EcoWatt widget waits for consent, can be hidden and preserves the official fallback', async ({ page }, testInfo) => {
  await page.addInitScript(() => {
    const original = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function(type, ...args) {
      return ['webgl', 'webgl2', 'experimental-webgl'].includes(type) ? null : original.call(this, type, ...args);
    };
  });
  let widgetRequests = 0;
  await page.route('https://www.monecowatt.fr/**', async route => {
    widgetRequests += 1;
    await route.fulfill({ contentType: 'text/html', body: '<html lang="fr"><title>Widget de test</title><p>Signal officiel, fixture de test</p></html>' });
  });
  await page.route('**/api/**', route => route.fulfill({ json: { results: [] } }));
  await page.goto('/');
  const button = page.getByRole('button', { name: /charger le widget officiel/i });
  await button.scrollIntoViewIfNeeded();
  await expect(button).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 2)).toBe(true);
  expect(widgetRequests).toBe(0);
  await expect(page.locator('iframe[src*="monecowatt.fr"]')).toHaveCount(0);
  const card = page.getByRole('region', { name: 'Signal EcoWatt RTE' });
  await card.screenshot({ path: testInfo.outputPath('ecowatt-before-opt-in.png') });
  await button.click();
  const iframe = page.locator('iframe[src="https://www.monecowatt.fr/widget-home/"]');
  await iframe.scrollIntoViewIfNeeded();
  await expect(iframe).toBeVisible();
  await expect(iframe).toHaveAttribute('referrerpolicy', 'no-referrer');
  await expect.poll(() => widgetRequests).toBeGreaterThan(0);
  await expect(page.getByRole('link', { name: /signal officiel actuel/i })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 2)).toBe(true);
  await card.screenshot({ path: testInfo.outputPath('ecowatt-after-opt-in-fixture.png') });
  await page.getByRole('button', { name: 'Masquer le widget' }).click();
  await expect(iframe).toHaveCount(0);
});
