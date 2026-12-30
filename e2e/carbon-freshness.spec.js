import { expect, test } from '@playwright/test';

test('consumption carbon displays real zero at H-4 and hides a freshly retrieved historical value', async ({ page }, testInfo) => {
  await page.addInitScript(() => {
    const original = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function(type, ...args) {
      return ['webgl', 'webgl2', 'experimental-webgl'].includes(type) ? null : original.call(this, type, ...args);
    };
  });
  const now = Date.now();
  let payload = {
    results: [{ date_heure_utc: new Date(now - 4 * 3600000).toISOString(), intensite_emissions_conso: 0, part_enr_conso: 35 }],
    metadata: { status: 'fresh', fetchedAt: new Date(now).toISOString() },
  };
  await page.route('**/api/energy/carbon?*', route => route.fulfill({ json: payload }));
  await page.goto('/');
  await expect(page.getByTestId('kpi-carbon-production')).toHaveText(/63\s*gCO₂e\/kWh/);
  await expect(page.getByText(/CO₂ consommation RTE/)).toContainText('0 gCO₂e/kWh');
  await expect(page.getByText(/ENR consommation RTE/)).toContainText('35%');
  await page.screenshot({ path: testInfo.outputPath('carbon-fresh-zero-dashboard.png'), fullPage: true });

  payload = {
    results: [{ date_heure_utc: '2022-05-15T22:00:00Z', intensite_emissions_conso: 44, part_enr_conso: 27 }],
    metadata: { status: 'available', fetchedAt: new Date(now).toISOString() },
  };
  await page.reload();
  await expect(page.getByTestId('kpi-carbon-production')).toHaveText(/63\s*gCO₂e\/kWh/);
  await expect(page.getByText(/CO₂ consommation RTE/)).not.toContainText('44 gCO₂e/kWh');
  await expect(page.getByText(/Donnée ancienne/).first()).toContainText('2022');
  await page.screenshot({ path: testInfo.outputPath('carbon-stale-dashboard.png'), fullPage: true });
});
