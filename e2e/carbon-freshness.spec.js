import { expect, test } from '@playwright/test';

async function mockNational(page, now) {
  const at = new Date(now - 15 * 60000).toISOString();
  const national = { date_heure: at, consommation: 49793, taux_co2: 63 };
  await page.route('**/api/**', route => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith('/national')) return route.fulfill({ json: { results: [national] } });
    if (path.endsWith('/snapshot')) return route.fulfill({ json: {
      at, observedAt: at, data: { national, nationalHistory: [], regional: {} }, missing: { 11: 'no_observation_at_instant' },
    } });
    return route.fulfill({ json: { results: [] } });
  });
  return at;
}

async function expectPanelsBelowKpis(page) {
  const bounds = await page.evaluate(async () => {
    // Read the first painted layout after the bar's ResizeObserver has run.
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const bar = document.querySelector('.dashboard-kpis').getBoundingClientRect();
    const panels = [...document.querySelectorAll('.left-panel-container, .right-panel-container')];
    const header = document.querySelector('.dashboard-header').getBoundingClientRect();
    return { gap: bar.top - header.bottom, bottom: bar.bottom, tops: panels.map(panel => panel.getBoundingClientRect().top) };
  });
  expect(bounds.gap).toBeGreaterThanOrEqual(0);
  expect(bounds.tops).toHaveLength(2);
  for (const top of bounds.tops) expect(top).toBeGreaterThanOrEqual(bounds.bottom);
}

test('les panneaux restent sous l’en-tête quand les indicateurs sont masqués', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await mockNational(page, Date.now());
  await page.goto('/');
  await page.getByText('Panneaux', { exact: true }).click();
  await page.getByRole('checkbox', { name: 'Indicateurs' }).uncheck();
  for (const reload of [false, true]) {
    if (reload) await page.reload();
    await expect(page.locator('.dashboard-kpis')).toBeHidden();
    const gap = await page.evaluate(async () => {
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      const header = document.querySelector('.dashboard-header').getBoundingClientRect();
      const panels = document.querySelectorAll('.left-panel-container, .right-panel-container');
      return [...panels].map(panel => panel.getBoundingClientRect().top - header.bottom);
    });
    expect(gap).toHaveLength(2);
    expect(Math.min(...gap)).toBeGreaterThanOrEqual(0);
  }
  await page.getByText('Panneaux', { exact: true }).click();
  await page.getByRole('checkbox', { name: 'Indicateurs' }).check();
  await expect(page.getByTestId('kpi-carbon-production')).toBeVisible();
  await expectPanelsBelowKpis(page);
});

for (const width of [1440, 768, 390]) {
  test(`deux intensités avec horodatages distincts (${width}px)`, async ({ page }, testInfo) => {
    const now = Date.parse('2026-12-31T00:15:00Z');
    await page.setViewportSize({ width, height: 900 });
    await page.clock.setFixedTime(now);
    const at = await mockNational(page, now);
    const consumptionAt = new Date(now - 4 * 3600000).toISOString();
    await page.route('**/api/energy/carbon?*', route => route.fulfill({ json: {
      results: [{ date_heure_utc: consumptionAt, intensite_emissions_conso: 0 }],
      metadata: { status: 'fresh' },
    } }));
    await page.goto('/');
    const production = page.getByTestId('kpi-carbon-production').locator('..');
    const consumption = page.getByTestId('kpi-carbon-consumption').locator('..');
    await expect(production).toBeVisible();
    await expect(consumption).toBeVisible();
    await expect(production).toContainText('63 gCO₂e/kWh');
    await expect(consumption).toContainText('0 gCO₂e/kWh');
    await expect(production.locator('time')).toHaveAttribute('datetime', at);
    await expect(consumption.locator('time')).toHaveAttribute('datetime', consumptionAt);
    await expect(consumption).toContainText('4 h 0 min');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 2)).toBe(true);
    if (width > 1250) await expectPanelsBelowKpis(page);
    await page.screenshot({ path: testInfo.outputPath('co2-' + width + '.png'), fullPage: true });
  });
}

for (const width of [1280, 1440]) {
  test(`returning to a suspended tab expires carbon before the next refresh (${width}px)`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    const now = Date.parse('2026-12-30T20:00:00Z');
    await page.clock.setFixedTime(now);
    await mockNational(page, now);
    const payload = {
      results: [{ date_heure_utc: '2026-12-30T14:00:00Z', intensite_emissions_conso: 42, part_enr_conso: 35 }],
      metadata: { status: 'fresh' },
    };
    await page.route('**/api/energy/carbon?*', route => route.fulfill({ json: payload }), { times: 1 });
    await page.goto('/');
    const carbon = page.getByTestId('kpi-carbon-consumption').locator('..');
    await expect(carbon).toContainText('42 gCO₂e/kWh');
    // Hold any focus-triggered refresh so only the visibility handler can expire the row.
    await page.route('**/api/energy/carbon?*', () => {});
    await page.clock.setFixedTime(now + 1);
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await expect(carbon).toContainText('En retard');
    await expectPanelsBelowKpis(page);
    await expect(carbon).toContainText('Donnée ancienne');
    await expect(carbon).not.toContainText('42 gCO₂e/kWh');
  });
}

test('consumption carbon displays real zero at H-4 and hides a freshly retrieved historical value', async ({ page }, testInfo) => {
  await page.addInitScript(() => {
    const original = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function(type, ...args) {
      return ['webgl', 'webgl2', 'experimental-webgl'].includes(type) ? null : original.call(this, type, ...args);
    };
  });
  const now = Date.now();
  await mockNational(page, now);
  let payload = {
    results: [{ date_heure_utc: new Date(now - 4 * 3600000).toISOString(), intensite_emissions_conso: 0, part_enr_conso: 35 }],
    metadata: { status: 'fresh', fetchedAt: new Date(now).toISOString() },
  };
  await page.route('**/api/energy/carbon?*', route => route.fulfill({ json: payload }));
  await page.goto('/');
  await expect(page.getByTestId('kpi-carbon-production')).toHaveText(/63\s*gCO₂e\/kWh/);
  await expect(page.getByTestId('kpi-carbon-consumption')).toContainText('0 gCO₂e/kWh');
  await expect(page.getByText(/ENR consommation RTE/)).toContainText('35%');
  await page.screenshot({ path: testInfo.outputPath('carbon-fresh-zero-dashboard.png'), fullPage: true });

  payload = {
    results: [{ date_heure_utc: '2022-05-15T22:00:00Z', intensite_emissions_conso: 44, part_enr_conso: 27 }],
    metadata: { status: 'available', fetchedAt: new Date(now).toISOString() },
  };
  await page.reload();
  await expect(page.getByTestId('kpi-carbon-production')).toHaveText(/63\s*gCO₂e\/kWh/);
  await expect(page.getByTestId('kpi-carbon-consumption')).not.toContainText('44 gCO₂e/kWh');
  const consumed = page.getByTestId('kpi-carbon-consumption').locator('..');
  await expect(consumed).toContainText('Donnée ancienne');
  await expect(consumed.locator('time')).toHaveAttribute('datetime', '2022-05-15T22:00:00.000Z');
  await page.screenshot({ path: testInfo.outputPath('carbon-stale-dashboard.png'), fullPage: true });
});
