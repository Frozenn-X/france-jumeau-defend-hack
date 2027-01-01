import { test, expect } from '@playwright/test';
import { REGION_CODES } from '../src/utils/energyModel.js';

for (const width of [390, 768, 1440]) {
  test(`consentement explicite au dernier instant complet (${width}px)`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    const at = '2026-10-25T01:30:00.000Z';
    const complete = '2026-10-25T00:30:00.000Z';
    await page.clock.setFixedTime(Date.parse(at) + 15 * 60000);
    const record = time => ({ date_heure: time, consommation: time === at ? 49793 : 46000 });
    const requested = [];
    await page.addInitScript(() => localStorage.setItem('FranceJumeau.mapView.v1', '2d'));
    await page.route('**/api/**', async route => {
      const url = new URL(route.request().url());
      if (url.pathname === '/api/energy/national') return route.fulfill({ json: { results: [record(at), record(complete)], metadata: { latestCompleteAt: complete } } });
      if (url.pathname === '/api/energy/snapshot') {
        const selected = url.searchParams.get('at');
        requested.push(selected);
        expect([at, complete]).toContain(selected);
        const codes = selected === complete ? REGION_CODES : [];
        const regional = Object.fromEntries(codes.map(code => [code, { ...record(selected), code_insee_region: code }]));
        const missing = Object.fromEntries(REGION_CODES.filter(code => !codes.includes(code)).map(code => [code, 'no_observation_at_instant']));
        return route.fulfill({ json: { at: selected, observedAt: selected, data: { national: record(selected), nationalHistory: [], regional }, missing } });
      }
      return route.fulfill({ json: { results: [] } });
    });
    await page.goto('/');
    const cta = page.getByRole('button', { name: /Dernière observation complète/ });
    await expect(cta).toBeVisible();
    await expect(cta.locator('time')).toHaveAttribute('datetime', complete);
    await expect(cta.locator('time')).toContainText('UTC+2');
    const mobileTime = page.getByTestId('mobile-observation-status').getByRole('status').locator('time');
    if (width < 900) await expect(mobileTime).toHaveAttribute('datetime', at);
    expect(requested).toEqual([at]);
    await expect(page.getByRole('status').filter({ hasText: '0/12 régions RTE' })).toHaveCount(1);
    await cta.click();
    await expect(page.getByRole('status').filter({ hasText: '12/12 régions RTE' })).toHaveCount(1);
    await expect(cta).toHaveCount(0);
    if (width < 900) await expect(mobileTime).toHaveAttribute('datetime', complete);
    expect(requested).toEqual([at, complete]);
    await expect(page.getByTestId('kpi-consumption')).toContainText(/46\s000/);
    await page.getByRole('button', { name: 'Revenir au direct' }).click();
    await expect(cta).toBeVisible();
    await expect(page.getByTestId('kpi-consumption')).toContainText(/49\s793/);
    if (width < 900) await expect(mobileTime).toHaveAttribute('datetime', at);
    await expect(page.getByRole('status').filter({ hasText: '0/12 régions RTE' })).toHaveCount(1);
    expect(requested).toEqual([at, complete, at]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 2)).toBe(true);
  });
}