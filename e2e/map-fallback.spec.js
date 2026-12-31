import { expect, test } from '@playwright/test';
import { REGION_CODES } from '../src/utils/energyModel.js';

async function fixtureRoutes(page) {
  const at = new Date(Math.floor(Date.now() / 900000) * 900000).toISOString();
  const national = { date_heure: at, consommation: 49793, nature: 'Données temps réel', perimetre: 'France', ech_comm_angleterre: 1257, ech_comm_espagne: -110, ech_comm_italie: 0, ech_comm_allemagne_belgique: 822, ech_physiques: 1404 };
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
  const duplicateGeometryRequests = [];
  page.on('request', request => {
    if (new URL(request.url()).pathname === '/api/geojson/france-regions') duplicateGeometryRequests.push(request.url());
  });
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
  expect(duplicateGeometryRequests).toEqual([]);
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

test('choix explicite 2D, voisins et échanges commerciaux sans inventer le solde physique par pays', async ({ page }) => {
  await fixtureRoutes(page);
  await page.goto('/');
  await page.getByRole('button', { name: 'Carte 2D', exact: true }).click();
  const map = page.getByTestId('map-fallback');
  await expect(map).toBeVisible();
  for(const code of ['GBR','ESP','ITA','CHE','DEU','BEL','AND','MCO']) await expect(map.getByTestId(`country-${code}`)).toHaveAttribute('d', /M/);
  await expect(map.getByTestId('neighbor-angleterre')).toContainText(/GB.*1\s?257 MW/);
  await expect(map.getByTestId('neighbor-espagne')).toContainText(/ES.*110 MW/);
  await expect(map.getByTestId('neighbor-italie')).toContainText('0 MW');
  await expect(map.getByTestId('neighbor-suisse')).toContainText('Indisponible');
  await expect(map.getByTestId('neighbor-allemagne_belgique')).toContainText(/DE.*BE.*822 MW/);
  await expect(map.getByTestId('flow-angleterre')).toHaveAttribute('data-direction', 'import');
  await expect(map.getByTestId('flow-espagne')).toHaveAttribute('data-direction', 'export');
  await expect(map.getByTestId('flow-italie')).toHaveCount(0);
  await expect(map.getByTestId('flow-suisse')).toHaveCount(0);
  await expect(map.getByText(/Solde physique national.*1\s?404 MW/u)).toBeVisible();
  await expect(map.getByText(/Programmes commerciaux, pas les flux physiques/u)).toBeVisible();
  await page.reload();
  await expect(page.getByRole('button', { name: 'Carte 2D', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(map).toBeVisible();
  const webgl = await page.evaluate(() => Boolean(document.createElement('canvas').getContext('webgl2')));
  await page.getByRole('button', {name:'Carte 3D WebGL', exact:true}).click();
  if (webgl) {
    const advanced = page.getByTestId('map-advanced');
    await expect(advanced).toHaveAttribute('data-map-ready','true',{timeout:15000});
    await expect(advanced.getByTestId('neighbor-marker-italie')).toContainText('0 MW');
    await expect(advanced.getByTestId('neighbor-marker-suisse')).toContainText('Indisponible');
    const marker = advanced.getByRole('button',{name:/Royaume-Uni.*Import.*1\s?257 MW/});
    await marker.focus();
    await expect(advanced.getByTestId('neighbor-popup')).toContainText(/Import 1\s?257 MW/);
    await marker.press('Enter');
    await expect(marker).toHaveAttribute('aria-expanded','true');
    await marker.press('Escape');
    await expect(advanced.getByTestId('neighbor-popup')).toHaveCount(0);
  }
  else await expect(map).toContainText('WebGL 2 indisponible');
});

test('desktop: panneau masqué puis restauré sans perdre données et choix de carte', async ({page}) => {
  await page.setViewportSize({width:1440,height:900});
  await fixtureRoutes(page);
  await page.goto('/');
  await page.getByRole('button',{name:'Carte 2D',exact:true}).click();
  await page.getByText('Panneaux',{exact:true}).click();
  await page.getByRole('checkbox',{name:'Analyse',exact:true}).uncheck();
  await page.getByRole('checkbox',{name:'Flux / région',exact:true}).uncheck();
  await expect(page.locator('.left-panel-container')).toBeHidden();
  await expect(page.locator('.right-panel-container')).toBeHidden();
  await expect(page.getByTestId('map-fallback')).toBeVisible();
  await page.reload();
  await expect(page.locator('.left-panel-container')).toBeHidden();
  await expect(page.getByRole('button',{name:'Carte 2D',exact:true})).toHaveAttribute('aria-pressed','true');
  await page.getByText('Panneaux',{exact:true}).click();
  await page.getByRole('button',{name:'Tout restaurer'}).click();
  await expect(page.locator('.left-panel-container')).toBeVisible();
  await expect(page.locator('.right-panel-container')).toBeVisible();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth <= innerWidth+2)).toBe(true);
});

test('mobile WebGL starts only when its view is opened and pauses animation without remounting', async ({page}) => {
  await page.setViewportSize({width:390,height:844});
  await page.addInitScript(() => { localStorage.setItem('FranceJumeau.mobileView.v1','flows'); localStorage.setItem('FranceJumeau.mapView.v1','3d'); });
  await fixtureRoutes(page);
  await page.goto('/');
  const supported = await page.evaluate(() => Boolean(document.createElement('canvas').getContext('webgl2')));
  test.skip(!supported, 'Le navigateur de test ne fournit pas WebGL2.');
  const nav = page.getByRole('navigation',{name:'Vues et panneaux'});
  const map = page.getByTestId('map-advanced');
  await expect(map).toHaveCount(0);
  await nav.getByRole('button',{name:'Carte',exact:true}).click();
  await expect(map).toHaveAttribute('data-map-ready','true',{timeout:15000});
  const canvas = map.getByTestId('commercial-flow-canvas');
  await expect(canvas).toHaveAttribute('data-animation-active','true');
  const node = await map.elementHandle();
  await nav.getByRole('button',{name:'Flux',exact:true}).click();
  await expect(map).toBeHidden();
  await expect(canvas).toHaveAttribute('data-animation-active','false');
  expect(await node.evaluate(el=>el.isConnected)).toBe(true);
  await nav.getByRole('button',{name:'Carte',exact:true}).click();
  await expect(map).toBeVisible();
  await expect(canvas).toHaveAttribute('data-animation-active','true');
  expect(await node.evaluate(el=>el.isConnected)).toBe(true);
});

test('la 2D ajuste sa projection à la surface disponible et garde les voisins dans le cadre', async ({page}) => {
  await page.setViewportSize({width:1440,height:900});
  await fixtureRoutes(page);
  await page.goto('/');
  await page.getByRole('button',{name:'Carte 2D',exact:true}).click();
  const svg=page.locator('.map-fallback__svg');
  const dimensions=()=>svg.evaluate(el=>({view:el.getAttribute('viewBox').split(' ').map(Number),width:el.clientWidth,height:el.clientHeight}));
  await expect.poll(async()=>{const d=await dimensions();return Math.abs(d.view[2]-d.width)<=1 && Math.abs(d.view[3]-d.height)<=1;}).toBe(true);
  const desktop=await dimensions();
  await page.setViewportSize({width:390,height:844});
  await page.getByRole('navigation',{name:'Vues et panneaux'}).getByRole('button',{name:'Carte',exact:true}).click();
  await expect.poll(async()=>{const d=await dimensions();return Math.abs(d.view[2]-d.width)<=1 && Math.abs(d.view[3]-d.height)<=1 && d.width<desktop.width;}).toBe(true);
  const labels=await svg.evaluate(el=>{const r=el.getBoundingClientRect();return [...el.querySelectorAll('[data-testid^="neighbor-"]')].map(n=>{const b=n.getBoundingClientRect();return b.left>=r.left-1 && b.right<=r.right+1 && b.top>=r.top-1 && b.bottom<=r.bottom+1;});});
  expect(labels).toEqual([true,true,true,true,true]);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);
});

test('WebGL sépare les températures et capacités co-localisées, et permet de choisir les repères', async ({page})=>{
  await page.setViewportSize({width:1440,height:900});
  await fixtureRoutes(page);
  await page.route('**/api/weather/current',route=>route.fulfill({json:{byRegion:{'11':{temperature:8,windSpeed:10,cloudCover:60},'24':{temperature:7,windSpeed:22,cloudCover:30}}}}));
  await page.route('**/api/energy/installations',route=>route.fulfill({json:{results:[{region:'Île-de-France',coderegion:'11',filiere:'Solaire',capacityMW:3000,nb_installations:10},{region:'Centre-Val de Loire',coderegion:'24',filiere:'Eolien',capacityMW:5000,nb_installations:20}]}}));
  await page.goto('/');
  const supported=await page.evaluate(()=>Boolean(document.createElement('canvas').getContext('webgl2')));
  test.skip(!supported,'WebGL2 indisponible');
  await expect(page.getByTestId('map-advanced')).toHaveAttribute('data-map-ready','true',{timeout:15000});
  const capacity=page.locator('[data-map-label="capacity-11"]'), weather=page.locator('[data-map-label="weather-11"]');
  await expect(capacity).toHaveAttribute('data-placed','true');await expect(weather).toHaveAttribute('data-placed','true');
  const nonoverlap=async()=>{
    const a=await capacity.boundingBox(),b=await weather.boundingBox();
    return Boolean(a&&b&&(a.x+a.width<=b.x||b.x+b.width<=a.x||a.y+a.height<=b.y||b.y+b.height<=a.y));
  };
  await expect.poll(nonoverlap).toBe(true);
  await expect(capacity).toContainText('3 GW'); await expect(weather).toContainText('8°C');
  await page.getByRole('button',{name:'Météo',exact:true}).click();await expect(weather).toHaveCount(0);await expect(capacity).toBeVisible();
  await page.getByRole('button',{name:'Météo',exact:true}).click();await expect(weather).toBeVisible();
  await page.getByRole('button',{name:'Capacités',exact:true}).click();await expect(capacity).toHaveCount(0);await expect(weather).toBeVisible();
  await page.getByRole('button',{name:'Capacités',exact:true}).click();await expect.poll(nonoverlap).toBe(true);
  await page.mouse.move(720,440);await page.mouse.down();await page.mouse.move(752,470,{steps:6});await page.mouse.up();
  await expect.poll(nonoverlap).toBe(true);
});

test('la 2D et la 3D partagent les capacités et la météo régionale, sans inventer des mesures', async ({page})=>{
  await page.setViewportSize({width:1440,height:900});
  await fixtureRoutes(page);
  const timestamp='2026-12-31T12:15:00Z';
  await page.route('**/api/weather/current',route=>route.fulfill({json:{byRegion:{'11':{temperature:8,windSpeed:10,cloudCover:60,point:'Paris',timestamp,source:'Open-Meteo (modèle local)'},'24':{temperature:0,windSpeed:22,cloudCover:30,point:'Orléans',timestamp,source:'Open-Meteo (modèle local)'},'27':{temperature:null,point:'Dijon',timestamp,source:'Open-Meteo (modèle local)'}}}}));
  await page.route('**/api/energy/installations',route=>route.fulfill({json:{results:[{region:'Île-de-France',coderegion:'11',filiere:'Solaire',capacityMW:3000,nb_installations:10},{region:'Centre-Val de Loire',coderegion:'24',filiere:'Eolien',capacityMW:0,nb_installations:20},{region:'Bourgogne-Franche-Comté',coderegion:'27',filiere:'Eolien',capacityMW:null,nb_installations:20}]}}));
  await page.addInitScript(()=>localStorage.setItem('FranceJumeau.mapView.v1','2d'));
  await page.goto('/');
  const map=page.getByTestId('map-fallback');
  const c=map.getByTestId('2d-capacity-11'),w=map.getByTestId('2d-weather-11');
  await expect(c).toContainText('3 GW'); await expect(w).toContainText('8°C');
  await expect(map.getByTestId('2d-capacity-24')).toContainText('0 GW');
  await expect(map.getByTestId('2d-capacity-27')).toContainText('Indisponible');
  await expect(map.getByTestId('2d-weather-24')).toContainText('0°C');
  await expect(map.getByTestId('2d-weather-27')).toHaveCount(0);
  const intersections=()=>map.locator('svg').evaluate(svg=>{const r=svg.getBoundingClientRect();const labels=[...svg.querySelectorAll('[data-2d-label]')].map(e=>e.getBoundingClientRect());return labels.some((a,i)=>a.left<r.left-1||a.right>r.right+1||a.top<r.top-1||a.bottom>r.bottom+1||labels.slice(i+1).some(b=>a.left<b.right&&a.right>b.left&&a.top<b.bottom&&a.bottom>b.top));});
  await expect.poll(intersections).toBe(false);
  await w.focus(); await w.press('Enter');
  const detail=map.getByTestId('2d-region-detail');
  await expect(detail).toContainText('Paris'); await expect(detail).toContainText('Open-Meteo');
  await expect(detail.locator('time[datetime="'+timestamp+'"]').first()).toBeVisible();
  await expect(detail).toContainText('Capacité installée'); await expect(detail).toContainText('ODRÉ');
  await expect(detail).toContainText('Date de référence non fournie');
  await expect(detail).toContainText('600 MW');
  await detail.getByRole('button',{name:'Fermer le détail'}).click();await expect(detail).toHaveCount(0);
  await map.getByRole('button',{name:'Météo',exact:true}).click();await expect(w).toHaveCount(0);await expect(c).toBeVisible();
  await page.getByRole('button',{name:'Carte 3D WebGL',exact:true}).click();
  const supported=await page.evaluate(()=>Boolean(document.createElement('canvas').getContext('webgl2')));
  if (supported) {
    const advanced=page.getByTestId('map-advanced');await expect(advanced).toHaveAttribute('data-map-ready','true',{timeout:15000});
    await expect(advanced.locator('[data-map-label="capacity-11"]')).toContainText('3 GW');await expect(advanced.locator('[data-map-label="weather-11"]')).toHaveCount(0);
    await advanced.getByRole('button',{name:'Météo',exact:true}).click();
    const badge=advanced.locator('[data-map-label="weather-11"]');await expect(badge).toContainText('8°C');
    await badge.focus();await badge.press('Enter');
    const weatherPopup=advanced.getByTestId('3d-weather-detail');await expect(weatherPopup).toContainText('Paris');await expect(weatherPopup.locator('time[datetime="'+timestamp+'"]')).toBeVisible();
    await badge.press('Escape');await expect(weatherPopup).toHaveCount(0);
  }
  await page.getByRole('button',{name:'Carte 2D',exact:true}).click();
  await page.setViewportSize({width:390,height:844});
  await page.getByRole('navigation',{name:'Vues et panneaux'}).getByRole('button',{name:'Carte',exact:true}).click();
  await expect.poll(intersections).toBe(false);
  await expect(map.getByTestId('neighbor-angleterre')).toContainText(/1\s?257 MW/);
  await map.getByRole('combobox',{name:'Région'}).selectOption('24');
  await expect(detail).toContainText('0 GW');await expect(detail).toContainText('0°C');
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);
});
