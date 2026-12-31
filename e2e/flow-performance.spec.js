import { expect, test } from '@playwright/test';

for (const width of [1440,390]) {
  test(`stationary commercial flow particles do not reset canvas (${width}px)`, async ({ page }) => {
    await page.setViewportSize({width,height:900});
    await page.addInitScript(() => {
      localStorage.setItem('FranceJumeau.mapView.v1','3d');
      localStorage.setItem('FranceJumeau.mobileView.v1','map');
      const counters=window.flowCanvasCounters={resize:0,draw:0};
      const isFlow=canvas=>canvas?.dataset?.testid==='commercial-flow-canvas';
      for(const axis of ['width','height']){
        const descriptor=Object.getOwnPropertyDescriptor(HTMLCanvasElement.prototype,axis);
        Object.defineProperty(HTMLCanvasElement.prototype,axis,{...descriptor,set(value){if(isFlow(this))counters.resize++;descriptor.set.call(this,value)}});
      }
      const original=CanvasRenderingContext2D.prototype.arc;
      CanvasRenderingContext2D.prototype.arc=function(...args){if(isFlow(this.canvas))counters.draw++;return original.apply(this,args)};
    });
    const at=new Date(Math.floor(Date.now()/900000)*900000).toISOString();
    const national={date_heure:at,consommation:49793,ech_comm_angleterre:1257,ech_comm_espagne:-110,ech_comm_italie:0,ech_comm_allemagne_belgique:822,ech_comm_suisse:-500,ech_physiques:1404};
    await page.route('**/*',async route=>{
      const url=new URL(route.request().url());
      if(url.hostname!=='127.0.0.1'){
        if(url.pathname.endsWith('style.json'))return route.fulfill({json:{version:8,sources:{},layers:[]}});
        return route.abort();
      }
      if(url.pathname.startsWith('/api/')){
        if(url.pathname==='/api/energy/national')return route.fulfill({json:{results:[national]}});
        if(url.pathname==='/api/energy/snapshot')return route.fulfill({json:{at,observedAt:at,data:{national,nationalHistory:[],regional:{}},missing:{11:'no_observation_at_instant'}}});
        return route.fulfill({json:{results:[]}});
      }
      return route.continue();
    });
    await page.goto('/');
    const webgl=await page.evaluate(()=>Boolean(document.createElement('canvas').getContext('webgl2')));
    test.skip(!webgl,'WebGL2 unavailable in browser');
    const map=page.getByTestId('map-advanced');
    await expect(map).toHaveAttribute('data-map-ready','true',{timeout:15000});
    const canvas=map.getByTestId('commercial-flow-canvas');
    await expect(canvas).toBeVisible();
    await expect.poll(()=>page.evaluate(()=>window.flowCanvasCounters.draw),{timeout:10000}).toBeGreaterThan(0);
    // Let initial sizing settle; subsequent frames must draw without bitmap resets.
    await page.waitForTimeout(300);
    const before=await page.evaluate(()=>({...window.flowCanvasCounters}));
    await expect.poll(()=>page.evaluate(()=>window.flowCanvasCounters.draw),{timeout:10000}).toBeGreaterThan(before.draw+120);
    const after=await page.evaluate(()=>({...window.flowCanvasCounters}));
    expect(after.resize).toBe(before.resize);
    if(width===390){
      await page.getByRole('navigation',{name:'Vues et panneaux'}).getByRole('button',{name:'Flux',exact:true}).click();
      await expect(canvas).toHaveAttribute('data-animation-active','false');
      const hidden=await page.evaluate(()=>({...window.flowCanvasCounters}));
      await page.waitForTimeout(300);
      expect(await page.evaluate(()=>({...window.flowCanvasCounters}))).toEqual(hidden);
    }
  });
}