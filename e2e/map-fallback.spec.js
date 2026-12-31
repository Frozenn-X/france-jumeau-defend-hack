import { expect, test } from '@playwright/test';
import { REGION_CODES } from '../src/utils/energyModel.js';

async function fixtureRoutes(page) {
  const at = new Date(Math.floor(Date.now() / 900000) * 900000).toISOString();
  const national = { date_heure: at, consommation: 49793, nature: 'Données temps réel', perimetre: 'France' };
  const regional = { '11': {
    date_heure: at, code_insee_region: '11', libelle_region: 'Île-de-France', production: 600, consommation: 350,
  } };
  const missing = Object.fromEntries(REGION_CODES.filter(code => !regional[code])
    .map(code => [code, 'no_observation_at_instant']));
  await page.route('**/*', async route => {
    const url = new URL(route.request().url());
    if (url.hostname !== '127.0.0.1') {
      if (url.pathname.endsWith('style.json')) {
        return route.fulfill({ json: { version: 8, sources: {}, layers: [] } });
      }
      return route.abort();
    }
    if (url.pathname.startsWith('/api/')) {
      if (url.pathname === '/api/geojson/france-regions') return route.fulfill({ status: 503 });
      if (url.pathname === '/api/energy/national') return route.fulfill({ json: { results: [national] } });
      if (url.pathname === '/api/energy/snapshot') {
        expect(url.searchParams.get('at')).toBe(at);
        return route.fulfill({ json: {
          at, observedAt: at, data: { national, nationalHistory: [], regional }, missing,
          status: { national: 'available', regional: 'partial' },
          sources: { national: 'RTE/ODRÉ éCO2mix national', regional: 'RTE/ODRÉ éCO2mix régional' },
        } });
      }
      return route.fulfill({ json: { results: [] } });
    }
    return route.continue();
  });
}

test('la carte 2D est utilisable sans WebGL ni API GeoJSON', async ({ page }) => {
  await page.addInitScript(() => {
    const original = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function(type, ...args) {
      return type === 'webgl2' || type === 'webgl' ? null : original.apply(this, [type, ...args]);
    };
  });
  await fixtureRoutes(page);
  await page.goto('/');
  const fallback = page.getByRole('region', { name: 'Carte régionale simplifiée' });
  await expect(fallback).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Carte de l’électricité en France', level: 1 })).toBeVisible();
  const region = fallback.getByRole('button', { name: /Île-de-France : 600 MW/ });
  await expect(region).toBeVisible();
  await region.focus();
  await region.press('Enter');
  await expect(region).toHaveAttribute('aria-pressed', 'true');
  await expect(fallback.getByRole('combobox', { name: 'Région' })).toHaveValue('11');
  await page.getByRole('button', { name: 'Consommation', exact: true }).click();
  await expect(fallback.getByRole('button', { name: /Île-de-France : 350 MW/ })).toBeVisible();
  await fallback.getByRole('combobox', { name: 'Région' }).selectOption('94');
  await expect(fallback.getByText(/hors périmètre des données RTE/)).toBeVisible();
});

test('la carte avancée reste active avec WebGL2 et un fond de carte valide', async ({ page }) => {
  await fixtureRoutes(page);
  await page.goto('/');
  const supported = await page.evaluate(() => {
    try {
      const context = document.createElement('canvas').getContext('webgl2');
      if (!context) return false;
      context.getExtension('WEBGL_lose_context')?.loseContext();
      return true;
    } catch { return false; }
  });
  test.skip(!supported, 'Le navigateur de test ne fournit pas WebGL2.');
  await expect(page.getByTestId('map-advanced')).toHaveAttribute('data-map-ready', 'true', { timeout: 15000 });
  await expect(page.locator('.maplibregl-canvas')).toBeVisible();
  await expect(page.getByTestId('map-fallback')).toHaveCount(0);
});

test('une panne du téléchargement de MapLibre préserve la carte 2D et le tableau de bord', async ({ page }) => {
  await fixtureRoutes(page);
  await page.route(/\/assets\/EnergyMapLayer-.*\.js$/, route => route.abort());
  await page.goto('/');
  const fallback = page.getByRole('region', { name: 'Carte régionale simplifiée' });
  await expect(fallback).toContainText('Le téléchargement de la carte avancée a échoué.');
  await expect(fallback.getByRole('button', { name: /Île-de-France : 600 MW/ })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Carte de l’électricité en France', level: 1 })).toBeVisible();
});
