import { expect, test } from '@playwright/test';
import { editorialPaths } from '../scripts/editorial-pages.mjs';

test('la carte affiche le nom du site et mène au guide', async ({ page }) => {
  const pageErrors = [];
  const apiRequests = [];
  page.on('pageerror', (error) => pageErrors.push(error.message));
  page.on('request', (request) => {
    const url = new URL(request.url());
    if (url.pathname.startsWith('/api/')) apiRequests.push(url);
  });
  await page.route('**/api/**', async (route) => {
    const path = new URL(route.request().url()).pathname;
    const data = path.includes('/geojson/')
      ? { type: 'FeatureCollection', features: [] }
      : { results: [] };
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(data) });
  });
  await page.addInitScript(() => {
    const getContext = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function(type, ...args) {
      return type === 'webgl2' || type === 'webgl' ? null : getContext.apply(this, [type, ...args]);
    };
  });
  await page.goto('/');
  await expect(page).toHaveTitle("Carte de l’électricité en France en temps réel | FranceJumeau");
  await expect(page.getByRole('heading', { name: 'Carte de l’électricité en France', level: 1 })).toBeVisible();
  await expect(page.getByText('Les scénarios simulés ne sont pas des mesures du réseau', { exact: false })).toBeVisible();
  await expect.poll(() => apiRequests.some((url) => url.pathname === '/api/energy/national')).toBeTruthy();

  const map = page.getByTestId('map-fallback');
  await expect(map).toBeVisible();
  await expect(map.locator('svg path[role=button]')).toHaveCount(13);
  expect(apiRequests.filter((url) => url.pathname === '/api/geojson/france-regions')).toEqual([]);
  expect(apiRequests.every((url) => url.origin === 'http://127.0.0.1:4173')).toBeTruthy();

  const guide = page.getByRole('link', { name: "Comprendre l'électricité en France" });
  await expect(guide).toHaveAttribute('href', '/comprendre-electricite-en-france.html');
  await expect(page.getByRole('link', { name: 'Simulateurs expliqués' })).toHaveAttribute('href', '/comprendre-electricite-en-france.html#simulateurs');
  await guide.click();
  await expect(page).toHaveURL(/\/comprendre-electricite-en-france\.html$/);
  await expect(page.getByRole('heading', { name: "Comprendre le parcours de l'électricité en France", level: 1 })).toBeVisible();
  expect(pageErrors).toEqual([]);
});

test.describe('guide accessible sans JavaScript', () => {
  test.use({ javaScriptEnabled: false });

  test('sert un article HTML et un retour vers la carte', async ({ page }) => {
    const response = await page.goto('/comprendre-electricite-en-france.html');
    expect(response?.status()).toBe(200);
    await expect(page).toHaveTitle("Comprendre le parcours de l'électricité en France | FranceJumeau");
    await expect(page.getByRole('heading', { name: "Comprendre le parcours de l'électricité en France", level: 1 })).toBeVisible();
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', 'https://francejumeau.trauchessec.fr/comprendre-electricite-en-france.html');
    await expect(page.getByRole('link', { name: 'Explorer la carte FranceJumeau' })).toHaveAttribute('href', '/');
  });
});

test.describe('accueil accessible sans JavaScript', () => {
  test.use({ javaScriptEnabled: false });

  test('explique la carte et la limite des simulations', async ({ page }) => {
    const response = await page.goto('/');
    expect(response?.status()).toBe(200);
    await expect(page.getByRole('heading', { name: "Carte de l’électricité en France", level: 1 })).toBeVisible();
    await expect(page.getByText('Les scénarios simulés ne sont pas des mesures du réseau', { exact: false })).toBeVisible();
    await expect(page.getByRole('link', { name: "Comprendre le parcours de l'électricité en France" })).toHaveAttribute('href', '/comprendre-electricite-en-france.html');
    for (const path of editorialPaths.filter(p => p.startsWith('/simulateur-'))) await expect(page.locator('a[href="' + path + '"]')).toBeVisible();
  });
});

test('le plan du site annonce toutes les pages publiées', async ({ request }) => {
  const robots = await request.get('/robots.txt');
  const sitemap = await request.get('/sitemap.xml');
  expect(robots.ok()).toBeTruthy();
  expect(sitemap.ok()).toBeTruthy();
  expect(await robots.text()).toContain('Sitemap: https://francejumeau.trauchessec.fr/sitemap.xml');
  const xml = await sitemap.text();
  expect(xml).toContain('<loc>https://francejumeau.trauchessec.fr/</loc>');
  expect(xml).toContain('<loc>https://francejumeau.trauchessec.fr/comprendre-electricite-en-france.html</loc>');
  for (const path of editorialPaths) expect(xml).toContain('<loc>https://francejumeau.trauchessec.fr' + path + '</loc>');
  expect([...xml.matchAll(/<loc>(.*?)<\/loc>/g)]).toHaveLength(editorialPaths.length + 2);
});

test('les chemins et ressources inexistants répondent 404', async ({ request }) => {
  for (const path of ['/page-inexistante-test-seo', '/assets/inexistant.js']) {
    const response = await request.get(path);
    expect(response.status()).toBe(404);
  }
});

test.describe('dossiers éditoriaux disponibles sans JavaScript', () => {
  test.use({ javaScriptEnabled: false, viewport: { width: 360, height: 780 } });

  for (const path of editorialPaths) {
    test('dossier accessible et maillé : ' + path, async ({ page }) => {
      await page.goto('/comprendre-electricite-en-france.html');
      const link = page.locator('a[href="' + path + '"]');
      await expect(link).toBeVisible();
      const response = await Promise.all([
        page.waitForNavigation(),
        link.click(),
      ]).then(([result]) => result);
      expect(response?.status()).toBe(200);
      await expect(page.locator('h1')).toHaveCount(1);
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
      await expect(page.locator('meta[name="description"]')).toHaveAttribute('content', /\S/);
      await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', 'https://francejumeau.trauchessec.fr' + path);
      await expect(page.locator('#sources a[href^="https://"]').first()).toBeVisible();
      await expect(page.getByRole('link', { name: 'Explorer la carte FranceJumeau' })).toHaveAttribute('href', '/');
      // Hidden horizontal overflow is not a substitute for responsive content.
      const widths = await page.evaluate(() => ({
        document: document.documentElement.scrollWidth,
        viewport: window.innerWidth,
      }));
      expect(widths.document).toBeLessThanOrEqual(widths.viewport);
    });
  }
});

test('Open Data Hub user path and external-only machine-readable catalogue', async ({page,request}) => {
  await page.goto('/');
  const link=page.getByRole('link',{name:'Données & API'});
  await expect(link).toHaveAttribute('href','/donnees-api-methodologie.html');
  await link.click();
  await expect(page.getByRole('heading',{name:'Open Data Hub : données, API et méthodologie',level:1})).toBeVisible();
  for(const name of ['Sources et accès aux fichiers originaux','API externes utilisées par FranceJumeau','Prévisions et protocole de backtest']) {
    await expect(page.getByRole('heading',{name})).toBeVisible();
  }
  await expect(page.getByRole('link',{name:'Télécharger le catalogue JSON'})).toHaveAttribute('href','/open-data-catalog.json');
  const response=await request.get('/open-data-catalog.json');
  expect(response.ok()).toBeTruthy();
  const catalog=await response.json();
  expect(catalog.schemaVersion).toBe(2);
  expect(catalog.datasets.find(d=>d.id==='eco2mix-national-tr').license).toBe('Licence Ouverte v2.0 (Etalab)');
  expect(catalog.datasets).toHaveLength(17);
  expect(catalog.externalApis.map(api=>api.id)).toEqual(['odre-explore','edf-data-fair','open-meteo']);
  expect(catalog).not.toHaveProperty('endpoints');
  expect(catalog.externalApis.every(api=>api.method==='GET' && ['odre.opendatasoft.com','opendata-corse.edf.fr','api.open-meteo.com'].includes(new URL(api.example).hostname))).toBeTruthy();
  await expect(page.locator('[data-provider-api]')).toHaveCount(3);
  await expect(page.locator('a[href^="/api/"]')).toHaveCount(0);
});
