import { test, expect } from '@playwright/test';

test.use({ viewport: { width: 390, height: 844 } });
test('téléphone : la carte, les indicateurs et le guide restent accessibles', async ({ page }) => {
  await page.addInitScript(() => {
    const original = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function(type, ...args) {
      return ['webgl', 'webgl2', 'experimental-webgl'].includes(type) ? null : original.call(this, type, ...args);
    };
  });
  await page.route('**/api/**', route => route.fulfill({ json: { results: [] } }));
  await page.goto('/');
  await expect(page.getByRole('navigation', { name: 'Vues et panneaux' })).toBeVisible();
  await expect(page.getByTestId('map-fallback')).toBeVisible();
  const map = await page.getByTestId('map-fallback').boundingBox();
  expect(map.height).toBeGreaterThan(300);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 2)).toBe(true);
  await page.getByRole('link', { name: "Comprendre l'électricité en France" }).scrollIntoViewIfNeeded();
  await expect(page.getByRole('link', { name: "Comprendre l'électricité en France" })).toBeVisible();
});

test('mobile: choix de vue persisté, réduction et fermeture sans perdre les contrôles', async ({ page }) => {
  await page.addInitScript(() => { const original = HTMLCanvasElement.prototype.getContext; HTMLCanvasElement.prototype.getContext = function(type, ...args) {return ['webgl','webgl2','experimental-webgl'].includes(type)?null:original.call(this,type,...args)}; });
  await page.goto('/');
  const nav = page.getByRole('navigation', {name:'Vues et panneaux'});
  await expect(nav.getByRole('button',{name:'Vue d’ensemble',exact:true})).toHaveAttribute('aria-pressed','true');
  await expect(page.getByTestId('map-fallback')).toBeVisible();
  await expect(page.getByRole('button',{name:'Time Machine',exact:true})).toBeHidden();
  await nav.getByRole('button',{name:'Chronologie',exact:true}).click();
  await expect(page.getByRole('button',{name:'Time Machine',exact:true})).toBeVisible();
  await page.getByRole('button',{name:'Réduire le panneau'}).click();
  await expect(nav.getByRole('button',{name:'Chronologie',exact:true})).toBeFocused();
  await expect(page.getByRole('button',{name:'Time Machine',exact:true})).toBeHidden();
  await nav.getByRole('button',{name:'Chronologie',exact:true}).click();
  await expect(page.getByRole('button',{name:'Time Machine',exact:true})).toBeVisible();
  await page.reload();
  await expect(nav.getByRole('button',{name:'Chronologie',exact:true})).toHaveAttribute('aria-pressed','true');
  await expect(page.getByRole('button',{name:'Time Machine',exact:true})).toBeVisible();
  await page.getByRole('button',{name:'Fermer le panneau'}).click();
  await expect(nav.getByRole('button',{name:'Vue d’ensemble',exact:true})).toBeFocused();
  await expect(nav.getByRole('button',{name:'Vue d’ensemble',exact:true})).toHaveAttribute('aria-pressed','true');
  await expect(page.getByTestId('map-fallback')).toBeVisible();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth <= innerWidth+2)).toBe(true);
  await nav.getByRole('button',{name:'Analyse',exact:true}).click();
  await expect(page.getByRole('heading',{name:/Carte de l.électricité en France/})).toBeVisible();
});
