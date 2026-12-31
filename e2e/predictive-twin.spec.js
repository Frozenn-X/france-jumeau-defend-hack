import { expect, test } from '@playwright/test';

test('le jumeau prédictif ouvre une vue autonome et distingue les données absentes', async ({ page, request }) => {
  const response = await request.get('/api/energy/predictive');
  expect(response.ok()).toBeTruthy();
  const body = await response.json();
  expect(['available','unavailable']).toContain(body.status);
  await page.goto('/');
  await page.getByRole('button', { name: 'Prévoir · 48 h' }).click();
  const dialog = page.getByRole('dialog', { name: 'Predictive Twin' });
  await expect(dialog).toBeVisible();
  if (body.status === 'unavailable') {
    await expect(dialog.getByText('Projection indisponible')).toBeVisible();
    await expect(dialog.getByRole('img')).toHaveCount(0);
  } else {
    await expect(dialog.getByText(/Projection non validée/)).toBeVisible();
    await dialog.getByRole('button', { name: 'Solaire' }).click();
    await expect(dialog.getByText(/Aucune projection disponible/)).toBeVisible();
    await dialog.getByRole('button', { name: '24 h' }).click();
    await expect(dialog.getByText('Valeurs à 30 min (48)')).toBeVisible();
  }
  await dialog.getByRole('button', { name: 'Fermer le jumeau prédictif' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Prévoir · 48 h' })).toBeVisible();
});

import { buildPredictiveTwin, DAY, STEP } from '../server/services/predictiveTwin.js';

test('le navigateur affiche la projection et ses intervalles sur un jeu de test synthétique', async ({ page }) => {
  const anchor = Date.parse('2026-12-31T12:00:00Z');
  const data = Array.from({ length: 84 * 48 + 1 }, (_, idx) => {
    const t = anchor - (84 * 48 - idx) * STEP;
    const phase = (t % DAY) / DAY;
    return { date_heure: new Date(t).toISOString(),
      consommation: 40000 + Math.round(10000 * Math.abs(Math.sin(phase * Math.PI))),
      eolien: 6000 + Math.round(1000 * Math.cos(phase * 2 * Math.PI)),
      solaire: Math.max(0, Math.round(8000 * Math.sin((phase - .25) * 2 * Math.PI))) };
  });
  const result = buildPredictiveTwin(data, { now: anchor + 60000,
    official: { metadata: { fetchedAt: new Date(anchor).toISOString(), status: 'available' },
      results: [{ date_heure: new Date(anchor + STEP).toISOString(), isForecast: true, consommation: 48000 }] } });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.route('**/api/energy/predictive', route => route.fulfill({ json: result }));
  await page.goto('/');
  const entry = page.getByRole('navigation',{name:'Vues et panneaux'}).getByRole('button',{name:/Prévoir.*48 h/});
  await expect(entry).toBeVisible();
  await entry.click();
  const dialog = page.getByRole('dialog', { name: 'Predictive Twin' });
  await expect(dialog.getByRole('img', { name: /Projection Consommation/ })).toBeVisible();
  await expect(dialog.getByText('RTE : consommation uniquement')).toBeVisible();
  await expect(dialog.getByText('P10–P90', { exact: true })).toBeVisible();
  await dialog.getByRole('button', { name: 'Éolien' }).click();
  await expect(dialog.getByRole('img', { name: /Projection Éolien/ })).toBeVisible();
  await expect(dialog.getByText('RTE : consommation uniquement')).toHaveCount(0);
  await dialog.getByRole('button', { name: '24 h' }).click();
  await dialog.getByText('Valeurs à 30 min (48)').click();
  await expect(dialog.getByRole('table').getByRole('row')).toHaveCount(49);
  expect(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth + 2)).toBe(true);
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
});

test('Predictive modal survives both viewport breakpoints and restores the visible launcher', async ({page}) => {
  await page.setViewportSize({width:1440,height:900});
  await page.goto('/');
  const desktop = page.locator('.desktop-predictive-entry').getByRole('button',{name:/Prévoir.*48 h/});
  const mobile = page.getByRole('navigation',{name:'Vues et panneaux'}).getByRole('button',{name:/Prévoir.*48 h/});
  const dialog = page.getByRole('dialog',{name:'Predictive Twin'});
  await desktop.click();
  await expect(dialog).toBeVisible();
  await page.setViewportSize({width:390,height:844});
  await expect(dialog).toBeVisible();
  expect(await dialog.evaluate(el=>el.matches(':modal'))).toBe(true);
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(mobile).toBeFocused();
  await mobile.click();
  await expect(dialog).toBeVisible();
  await page.setViewportSize({width:1440,height:900});
  await expect(dialog).toBeVisible();
  expect(await dialog.evaluate(el=>el.matches(':modal'))).toBe(true);
  await dialog.getByRole('button',{name:/Fermer le jumeau/}).click();
  await expect(dialog).toHaveCount(0);
  await expect(desktop).toBeFocused();
});
