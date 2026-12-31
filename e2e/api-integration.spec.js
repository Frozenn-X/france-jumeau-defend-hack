import { expect, test } from '@playwright/test';

const sha = '0123456789012345678901234567890123456789';

function expectSnapshot(body, at, national) {
  expect(body).toMatchObject({
    at, observedAt: at,
    status: { national: 'available', regional: 'partial' },
    data: {
      national: { consommation: 49793, ech_physiques: 1404 },
      regional: { '76': { code_insee_region: '76', libelle_region: 'Occitanie', consommation: 4290 } },
    },
    missing: { '11': 'no_observation_at_instant' },
  });
  expect(body.data.national).toEqual(national);
  expect(Array.isArray(body.data.nationalHistory)).toBe(true);
  let previous = Date.parse(at);
  for (const row of body.data.nationalHistory) {
    const instant = Date.parse(row.date_heure);
    expect(instant).toBeGreaterThanOrEqual(Date.parse(at) - 86400000);
    expect(instant).toBeLessThan(previous);
    previous = instant;
  }
  for (const row of [body.data.national, ...Object.values(body.data.regional)]) {
    expect(new Date(row.date_heure).toISOString()).toBe(at);
  }
}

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
  const [record] = (await national.json()).results;
  expect(record.consommation).toBe(49793);
  const at = new Date(record.date_heure).toISOString();
  const snapshot = await request.get('/api/energy/snapshot', { params: { at } });
  expect(snapshot.ok()).toBeTruthy();
  expectSnapshot(await snapshot.json(), at, record);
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
  const national = page.waitForResponse(response => new URL(response.url()).pathname === '/api/energy/national');
  const snapshot = page.waitForResponse(response => new URL(response.url()).pathname === '/api/energy/snapshot');
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Carte de l’électricité en France', level: 1 })).toBeVisible();
  const [record] = (await (await national).json()).results;
  const at = new Date(record.date_heure).toISOString();
  const response = await snapshot;
  expect(response.ok()).toBeTruthy();
  expect(new URL(response.url()).searchParams.get('at')).toBe(at);
  expectSnapshot(await response.json(), at, record);
  await expect(page.locator('time[datetime="' + at + '"]')).toBeVisible();
  await expect(page.getByTestId('kpi-consumption')).toHaveText(/49\s?793\s*MW/);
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
