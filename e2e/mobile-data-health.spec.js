import { test, expect } from '@playwright/test';
import { REGION_CODES } from '../src/utils/energyModel.js';

test.use({ viewport: { width: 390, height: 844 } });

for (const count of [0, REGION_CODES.length]) {
  test(`la santé de l'observation exacte est visible sur mobile (${count}/12 régions)`, async ({ page }) => {
    const at = new Date(Math.floor(Date.now() / 900000) * 900000).toISOString();
    const national = { date_heure: at, consommation: 49793, nature: 'Données temps réel' };
    const regional = Object.fromEntries(REGION_CODES.slice(0, count).map(code => [code, { date_heure: at, consommation: 350, code_insee_region: code }]));
    const missing = Object.fromEntries(REGION_CODES.slice(count).map(code => [code, 'no_observation_at_instant']));
    let releaseSnapshot;
    const snapshotGate = new Promise(resolve => { releaseSnapshot = resolve; });
    await page.addInitScript(() => localStorage.setItem('FranceJumeau.mapView.v1', '2d'));
    await page.route('**/api/**', async route => {
      const url = new URL(route.request().url());
      if (url.pathname === '/api/energy/national') return route.fulfill({ json: { results: [national] } });
      if (url.pathname === '/api/energy/snapshot') {
        await snapshotGate;
        return route.fulfill({ json: { at, observedAt: at, data: { national, nationalHistory: [], regional }, missing,
          status: { national: 'available', regional: count ? 'complete' : 'missing' } } });
      }
      return route.fulfill({ json: { results: [] } });
    });
    try {
      await page.goto('/');
      const status = page.getByTestId('mobile-observation-status');
      await expect(status).toContainText('Chargement des données');
      await expect(page.getByText('Indicateurs en attente des données.')).toBeVisible();
      await expect(page.getByRole('status').filter({ hasText: 'Aucune observation nationale disponible' })).toHaveCount(0);
      releaseSnapshot();
      const coverage = `${count}/12 régions RTE au même instant`;
      const nav = page.getByRole('navigation', { name: 'Vues et panneaux' });
      for (const view of ["Vue d'ensemble", 'Carte', 'Indicateurs']) {
        if (view !== "Vue d'ensemble") await nav.getByRole('button', { name: view, exact: true }).click();
        await expect(status).toContainText(coverage);
        await expect(status.locator(`time[datetime="${at}"]`)).toBeVisible();
        await expect(page.getByRole('status').filter({ hasText: coverage })).toHaveCount(1);
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 2)).toBe(true);
      }
      await nav.getByRole('button', { name: 'Analyse', exact: true }).click();
      await expect(status).toHaveCount(0);
      await expect(page.getByRole('status').filter({ hasText: coverage })).toHaveCount(1);
      await page.setViewportSize({ width: 1440, height: 900 });
      await expect(status).toHaveCount(0);
      await expect(page.getByRole('status').filter({ hasText: coverage })).toHaveCount(1);
    } finally { releaseSnapshot(); }
  });
}

test('la sélection historique ne conserve ni la couverture ni l’heure précédente', async ({ page }) => {
  const at = '2026-12-31T17:30:00.000Z';
  const before = '2026-12-31T16:30:00.000Z';
  const record = time => ({ date_heure: time, consommation: 49793, nature: 'Données temps réel' });
  let releasePrevious;
  const previousGate = new Promise(resolve => { releasePrevious = resolve; });
  await page.addInitScript(() => localStorage.setItem('FranceJumeau.mapView.v1', '2d'));
  await page.route('**/api/**', async route => {
    const url = new URL(route.request().url());
    if (url.pathname === '/api/energy/national') return route.fulfill({ json: { results: [record(at), record(before)] } });
    if (url.pathname === '/api/energy/snapshot') {
      const requested = url.searchParams.get('at');
      expect([at, before]).toContain(requested);
      if (requested === before) await previousGate;
      const codes = requested === before ? REGION_CODES : [];
      const regional = Object.fromEntries(codes.map(code => [code, { ...record(requested), code_insee_region: code }]));
      const missing = Object.fromEntries(REGION_CODES.filter(code => !codes.includes(code)).map(code => [code, 'no_observation_at_instant']));
      return route.fulfill({ json: { at: requested, observedAt: requested, data: { national: record(requested), nationalHistory: [], regional }, missing } });
    }
    return route.fulfill({ json: { results: [] } });
  });
  try {
    await page.goto('/');
    const status = page.getByTestId('mobile-observation-status');
    await expect(status).toContainText('0/12 régions RTE');
    await expect(status.locator('time')).toContainText('18:30');
    const nav = page.getByRole('navigation', { name: 'Vues et panneaux' });
    await nav.getByRole('button', { name: 'Chronologie', exact: true }).click();
    await page.getByRole('slider', { name: 'Chronologie des mesures et prévisions' }).fill('0');
    await nav.getByRole('button', { name: /^Vue d.ensemble$/ }).click();
    await expect(status).toContainText('Chargement des données');
    await expect(status).not.toContainText('0/12 régions RTE');
    await expect(status.locator('time')).toHaveAttribute('datetime', before);
    await expect(status.locator('time')).toContainText('17:30');
    releasePrevious();
    await expect(status).toContainText('12/12 régions RTE');
    await expect(status.locator('time')).toHaveAttribute('datetime', before);
  } finally { releasePrevious(); }
});