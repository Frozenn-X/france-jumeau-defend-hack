import { chromium } from 'playwright';
// Run only against an isolated, local production build. The fixture blocks external network.
const label=process.argv[2]??'baseline';
const baseUrl=new URL(process.env.FLOW_BENCH_URL??'http://127.0.0.1:4583/');
if(baseUrl.protocol!=='http:'||baseUrl.hostname!=='127.0.0.1')throw new Error('Flow benchmark requires a loopback HTTP preview');
const browser=await chromium.launch({channel:process.env.FLOW_BENCH_CHANNEL??'msedge',headless:true,args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']});
const results=[];
try {
 for(const width of [1440,390]){
  const page=await browser.newPage({viewport:{width,height:900}});
  await page.addInitScript(()=>{
   localStorage.setItem('FranceJumeau.mapView.v1','3d');localStorage.setItem('FranceJumeau.mobileView.v1','map');
   const counters=window.flowProbe={width:0,height:0,clear:0,arc:0};
   const own=canvas=>canvas?.dataset?.testid==='commercial-flow-canvas';
   for(const axis of ['width','height']){
    const d=Object.getOwnPropertyDescriptor(HTMLCanvasElement.prototype,axis);
    Object.defineProperty(HTMLCanvasElement.prototype,axis,{...d,set(value){if(own(this))counters[axis]++;d.set.call(this,value)}});
   }
   for(const method of ['clearRect','arc']){const fn=CanvasRenderingContext2D.prototype[method];CanvasRenderingContext2D.prototype[method]=function(...args){if(own(this.canvas))counters[method==='arc'?'arc':'clear']++;return fn.apply(this,args)}}
  });
  const at=new Date(Math.floor(Date.now()/900000)*900000).toISOString();
  const national={date_heure:at,consommation:49793,ech_comm_angleterre:1257,ech_comm_espagne:-110,ech_comm_italie:0,ech_comm_allemagne_belgique:822,ech_comm_suisse:-500,ech_physiques:1404};
  await page.route('**/*',async route=>{const url=new URL(route.request().url());if(url.hostname!=='127.0.0.1'){if(url.pathname.endsWith('style.json'))return route.fulfill({json:{version:8,sources:{},layers:[]}});return route.abort()}; if(url.pathname.startsWith('/api/')){if(url.pathname==='/api/energy/national')return route.fulfill({json:{results:[national]}});if(url.pathname==='/api/energy/snapshot')return route.fulfill({json:{at,observedAt:at,data:{national,nationalHistory:[],regional:{}},missing:{11:'no_observation_at_instant'}}});return route.fulfill({json:{results:[]}})}return route.continue()});
  await page.goto(baseUrl.href);
  await page.getByTestId('map-advanced').getByTestId('commercial-flow-canvas').waitFor({state:'visible',timeout:15000});
  await page.waitForFunction(()=>document.querySelector('[data-testid="map-advanced"]')?.dataset.mapReady==='true'&&window.flowProbe.arc>0,undefined,{timeout:15000});
  await page.waitForTimeout(500);
  const sample=await page.evaluate(async()=>{
   const before={...window.flowProbe};const times=[];let last;let start=performance.now();await new Promise(resolve=>{const step=t=>{if(last!==undefined)times.push(t-last);last=t;if(t-start>=6000)resolve();else requestAnimationFrame(step)};requestAnimationFrame(step)});const duration=performance.now()-start;times.sort((a,b)=>a-b);return {durationMs:Math.round(duration),displayFrames:times.length,p95FrameMs:times[Math.floor(times.length*.95)],...Object.fromEntries(Object.keys(before).map(k=>[k,window.flowProbe[k]-before[k]]))};
  });
  let hidden=null;
  if(width===390){await page.getByRole('navigation',{name:'Vues et panneaux'}).getByRole('button',{name:'Flux',exact:true}).click();await page.waitForTimeout(200);hidden=await page.evaluate(async()=>{const before={...window.flowProbe};await new Promise(r=>setTimeout(r,1000));return Object.fromEntries(Object.keys(before).map(k=>[k,window.flowProbe[k]-before[k]]))});}
  results.push({viewportWidth:width,...sample,hidden});await page.close();
 }
}finally{await browser.close()}
console.log(JSON.stringify({label,results},null,2));