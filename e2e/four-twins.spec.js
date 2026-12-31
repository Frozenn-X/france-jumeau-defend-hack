
import { test, expect } from '@playwright/test';

async function openTwins(page){
  await page.addInitScript(()=>{
    const original=HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext=function(type,...args){
      if(['webgl','webgl2','experimental-webgl'].includes(type))return null;
      return original.call(this,type,...args);
    };
  });
  await page.goto('/');
  if ((page.viewportSize()?.width ?? 1440) <= 768) await page.getByRole('navigation',{name:'Vues et panneaux'}).getByRole('button',{name:'Outils',exact:true}).click();
  const mode=page.getByRole('button',{name:'Simulation',exact:true});
  await expect(mode).toBeEnabled();
  await mode.click();
  if ((page.viewportSize()?.width ?? 1440) <= 768) await expect(page.getByRole('navigation',{name:'Vues et panneaux'}).getByRole('button',{name:'Simulation',exact:true})).toHaveAttribute('aria-pressed','true');
  const launch=page.getByRole('button',{name:/Jumeaux énergétiques/});
  await expect(launch).toBeVisible();
  await launch.click();
  return {dialog: page.getByRole('dialog',{name:'Jumeaux énergétiques'}),launch};
}
test('quatre jumeaux visuels et résultats, mode démo explicite, clavier et retour au tableau de bord',async({page},testInfo)=>{
  await page.emulateMedia({reducedMotion:'reduce'});
  const {dialog,launch}=await openTwins(page);
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('button',{name:'Historique observé'})).toHaveAttribute('aria-pressed','true');
  await dialog.getByRole('button',{name:'Démonstration hypothétique'}).click();
  await expect(dialog.getByText('48 sur 48 intervalles avec bilan complet')).toBeVisible();
  for(const name of ['Barrage hydraulique','Parc éolien','Centrale nucléaire','Champ solaire']){
    await dialog.getByRole('button',{name,exact:true}).click();
    await expect(dialog.locator('.ft-viewport svg')).toBeVisible();
    await expect(dialog.getByTestId('ft-asset-output')).not.toHaveText('Indisponible');
    await expect(dialog.getByRole('group',{name:'Étapes de conversion'})).toBeVisible();
    await dialog.screenshot({path:testInfo.outputPath(name.replaceAll(' ','-')+'.png')});
  }
  await dialog.getByRole("button",{name:"Parc éolien",exact:true}).click();
  await expect(dialog.locator('.ft-viewport .ft-flow').first()).toHaveCSS('animation-name','none');
  await page.emulateMedia({reducedMotion:"no-preference"});
  await expect(dialog.locator(".ft-viewport .ft-flow").first()).toHaveCSS("animation-name","ft-flow");
  await expect(dialog.locator(".ft-viewport .ft-rotor").first()).toHaveCSS("animation-name","ft-spin");
  await dialog.getByRole("button",{name:"Champ solaire",exact:true}).click();
  await dialog.getByRole("slider",{name:"Irradiation dans le plan"}).focus();
  await dialog.getByRole('slider',{name:'Irradiation dans le plan'}).press('Home');
  await expect(dialog.getByTestId('ft-asset-output')).toHaveText('0 MW');
  await expect(dialog.locator('.ft-viewport .ft-flow')).toHaveCount(0);
  await dialog.getByRole('button',{name:'48 h',exact:true}).click();
  await expect(dialog.getByRole('slider',{name:'Instant UTC'})).toHaveAttribute('max','95');
  await dialog.getByRole('slider',{name:'Instant UTC'}).press('End');
  await expect(dialog.getByRole('button',{name:'Instant suivant'})).toBeDisabled();
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(launch).toBeFocused();
});
test('mobile : scène principale, panneaux indépendants et pas de débordement horizontal',async({page},testInfo)=>{
  await page.setViewportSize({width:390,height:844});
  const {dialog}=await openTwins(page);
  await expect(dialog.locator('.ft-viewport')).toBeVisible();
  await expect(dialog.locator('#ft-inputs-panel')).toBeHidden();
  await expect(dialog.locator('#ft-metrics-panel')).toBeHidden();
  await expect(dialog.locator('#ft-timeline-panel')).toBeHidden();
  await dialog.getByRole('button',{name:/source et horizon/}).click();
  await dialog.getByRole('button',{name:'Démonstration hypothétique'}).click();
  await dialog.getByRole('button',{name:/source et horizon/}).click();
  for(const name of ['Barrage hydraulique','Parc éolien','Centrale nucléaire','Champ solaire']){
    await dialog.getByRole('button',{name,exact:true}).click();
    expect(await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBeTruthy();
    await dialog.screenshot({path:testInfo.outputPath('mobile-'+name.replaceAll(' ','-')+'.png')});
  }
  await dialog.getByRole('button',{name:/Conditions [+]/}).click();
  await expect(dialog.getByRole('slider',{name:'Irradiation dans le plan'})).toBeVisible();
  await expect(dialog.locator('#ft-metrics-panel')).toBeHidden();
  await dialog.getByRole('button',{name:/Résultats [+]/}).click();
  await expect(dialog.locator('#ft-metrics-panel')).toBeVisible();
  await expect(dialog.locator('#ft-inputs-panel')).toBeHidden();
});

test('Scenario Lab remains modal-visible when desktop right panel preference is hidden', async ({page}) => {
  await page.setViewportSize({width:390,height:844});
  await page.addInitScript(()=>localStorage.setItem('FranceJumeau.desktopRight.v1','no'));
  const {dialog} = await openTwins(page);
  await expect(dialog).toBeVisible();
  await page.setViewportSize({width:1440,height:900});
  await expect(page.locator('.right-panel-container')).toBeHidden();
  await expect(dialog).toBeVisible();
  expect(await dialog.evaluate(el=>el.matches(':modal'))).toBe(true);
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(page.locator('.desktop-panel-options summary')).toBeFocused();
});

test('direct Scenario Lab entry from initial mobile and desktop views preserves view and restores visible focus', async ({page}) => {
  await page.setViewportSize({width:360,height:800});
  await page.addInitScript(()=>{
    localStorage.setItem('FranceJumeau.mobileView.v1','kpis');
    localStorage.setItem('FranceJumeau.desktopRight.v1','no');
  });
  await page.goto('/');
  const dock=page.getByRole('navigation',{name:'Vues et panneaux'});
  const mobile=dock.getByRole('button',{name:'Scenario Lab : quatre jumeaux'});
  await expect(mobile).toBeVisible();
  await expect(dock.getByRole('button',{name:'Indicateurs',exact:true})).toHaveAttribute('aria-pressed','true');
  await mobile.click();
  const dialog=page.getByRole('dialog',{name:/Jumeaux/});
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('button',{name:'Barrage hydraulique'})).toBeVisible();
  await page.setViewportSize({width:1440,height:900});
  await expect(dialog).toBeVisible();
  await page.keyboard.press('Escape');
  const desktop=page.locator('.desktop-twins-entry').getByRole('button',{name:'Scenario Lab : quatre jumeaux'});
  await expect(desktop).toBeFocused();
  await desktop.click();
  await expect(dialog).toBeVisible();
  await page.setViewportSize({width:360,height:800});
  await page.keyboard.press('Escape');
  await expect(mobile).toBeFocused();
  await expect(dock.getByRole('button',{name:'Indicateurs',exact:true})).toHaveAttribute('aria-pressed','true');
});
test('direct opening before observation resolves can explicitly adopt the first available reference', async ({page}) => {
  await page.setViewportSize({width:360,height:800});
  let release;
  const blocked=new Promise(resolve=>{release=resolve;});
  await page.route('**/api/energy/national',async route=>{await blocked;await route.continue();});
  await page.goto('/');
  await page.getByRole('navigation',{name:'Vues et panneaux'}).getByRole('button',{name:'Scenario Lab : quatre jumeaux'}).click();
  const dialog=page.getByRole('dialog',{name:/Jumeaux/});
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button',{name:/source et horizon/}).click();
  const adopt=dialog.getByRole('button',{name:'Utiliser la première observation disponible'});
  await expect(adopt).toBeDisabled();
  release();
  await expect(adopt).toBeEnabled({timeout:15000});
  await adopt.click();
  await expect(dialog.getByRole('button',{name:/source et horizon/})).toBeVisible();
  await dialog.getByRole('button',{name:/source et horizon/}).click();
  await expect(dialog.getByRole('button',{name:/Charger l.historique étendu/})).toBeEnabled();
  await expect(dialog.getByText(/Ancre sélectionnée :/)).not.toContainText('indisponible');
  await expect(dialog.getByRole('button',{name:'Utiliser la première observation disponible'})).toHaveCount(0);
});
test('direct Scenario Lab waits for the exact snapshot rather than freezing a catalog-only timestamp', async ({page}) => {
  await page.setViewportSize({width:390,height:844});
  let release, requested;
  const blocked = new Promise(resolve => { release = resolve; });
  const snapshotRequested = new Promise(resolve => { requested = resolve; });
  await page.route('**/api/energy/snapshot?*', async route => {
    requested(new URL(route.request().url()).searchParams.get('at'));
    await blocked;
    await route.continue();
  });
  await page.goto('/');
  const at = await snapshotRequested;
  expect(at).toBeTruthy();
  await page.getByRole('navigation',{name:'Vues et panneaux'}).getByRole('button',{name:'Scenario Lab : quatre jumeaux'}).click();
  const dialog = page.getByRole('dialog',{name:/Jumeaux/});
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button',{name:/source et horizon/}).click();
  const adopt = dialog.getByRole('button',{name:'Utiliser la première observation disponible'});
  await expect(adopt).toBeDisabled();
  await expect(dialog.getByText(/Ancre sélectionnée :/)).toContainText('Ancre sélectionnée : —');
  release();
  await expect(adopt).toBeEnabled({timeout:15000});
  await adopt.click();
  await dialog.getByRole('button',{name:/source et horizon/}).click();
  await expect(dialog.getByText(/Ancre sélectionnée :/)).toContainText(at.replace('T',' ').slice(0,16)+' UTC');
  await expect(dialog.getByRole('button',{name:'Utiliser la première observation disponible'})).toHaveCount(0);
  await expect(dialog.getByRole('button',{name:/Charger l.historique étendu/})).toBeEnabled();
});
