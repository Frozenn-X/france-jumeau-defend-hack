import { expect, test } from '@playwright/test';

const sha = '0123456789012345678901234567890123456789';

test('le serveur réel charge SQLite et expose les régions via le proxy', async ({ request }) => {
  const health = await request.get('/api/health');
  const ready = await request.get('/api/ready');
  expect(health.ok()).toBeTruthy();
  expect(await health.json()).toMatchObject({ status: 'ok', commit: sha });
  expect(ready.ok()).toBeTruthy();
  expect(await ready.json()).toMatchObject({ status: 'ready', commit: sha });
  const geo = await request.get('/api/geojson/france-regions');
  expect(geo.ok()).toBeTruthy();
  expect((await geo.json()).features.length).toBeGreaterThan(1);

  const national = await request.get('/api/energy/national?limit=1');
  expect(national.ok()).toBeTruthy();
  expect(JSON.stringify(await national.json())).toContain('49793');
  const regional = await request.get('/api/energy/regional');
  expect(regional.ok()).toBeTruthy();
  expect(JSON.stringify(await regional.json())).toContain('Occitanie');
  const status = await request.get('/api/data/status');
  expect(status.ok()).toBeTruthy();
});

test('la carte utilise les vraies données locales même sans WebGL', async ({ page }) => {
  await page.addInitScript(() => {
    const original = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function(type, ...args) {
      if (['webgl', 'webgl2', 'experimental-webgl'].includes(type)) return null;
      return original.call(this, type, ...args);
    };
  });
  const regional = page.waitForResponse(response => response.url().includes('/api/energy/regional') && response.ok());
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Carte de l’électricité en France', level: 1 })).toBeVisible();
  expect(JSON.stringify(await (await regional).json())).toContain('Occitanie');
  const fallback = page.getByTestId('map-fallback');
  await expect(fallback).toBeVisible();
  const region = fallback.getByRole('button', { name: /Occitanie/ });
  await expect(region).toBeVisible();
  await region.focus();
  await region.press('Enter');
  await expect(region).toHaveAttribute('aria-pressed', 'true');
});

test('la simulation ne contamine pas les mesures physiques en sortie de scénario', async ({ page }) => {
  await page.addInitScript(() => {
    const original = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function(type, ...args) {
      if (['webgl', 'webgl2', 'experimental-webgl'].includes(type)) return null;
      return original.call(this, type, ...args);
    };
  });
  await page.goto('/');
  const physical = page.getByTestId('kpi-exchanges-physical');
  const production = page.getByTestId('kpi-production');
  // 1 404 MW physiques, mais 2 848 MW de programmes commerciaux. Bien distinguer les deux.
  await expect(physical).toHaveText(/1\s?404\s*MW/);
  const originalProduction = await production.innerText();
  await page.getByRole('button', { name: /Scénarios inspirés/ }).click();
  await page.getByRole('button', { name: /Éclipse Solaire Majeure/ }).click();
  await expect(page.getByRole('button', { name: 'Simulation', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(production).not.toHaveText(originalProduction);
  await page.getByRole('button', { name: 'Expert', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Expert', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(production).toHaveText(originalProduction);
  await expect(physical).toHaveText(/1\s?404\s*MW/);
  await expect(page.getByRole('button', { name: /Scénarios inspirés/ })).toBeVisible();
});
