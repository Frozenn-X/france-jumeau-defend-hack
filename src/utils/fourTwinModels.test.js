
import {describe,it,expect} from 'vitest';
import {makeAssetPlan,DEFAULTS,makeObservedBaseline,makeDemoBaseline} from './fourTwinModels.js';
describe('jumeaux de production pédagogiques',()=>{
  it('conserve le volume et ne produit pas avec un réservoir sec',()=>{
    const p=makeAssetPlan('hydro',{...DEFAULTS.hydro,volumeMm3:1,fillPercent:1,inflow:0,flow:100},2,30);
    expect(p.frames[0].volumeBeforeM3).toBe(10000);
    expect(p.frames[0].volumeAfterM3).toBe(0);
    expect(p.frames[1].outputMW).toBe(0);
    for(const f of p.frames) expect(f.volumeBeforeM3+f.inflowM3-f.releaseM3-f.spillM3).toBeCloseTo(f.volumeAfterM3,7);
    expect(p.frames[0].outputMW).toBeLessThanOrEqual(p.asset.ratedMW);
  });
  it('limite la puissance du vent et coupe en vent excessif',()=>{
    const nominal=makeAssetPlan('wind',{...DEFAULTS.wind,turbines:10,ratingMW:4,windSpeed:15,lossPercent:0},2,30);
    expect(nominal.asset.ratedMW).toBe(40);
    expect(nominal.frames[0].outputMW).toBe(40);
    for(const windSpeed of [0,2,26]) expect(makeAssetPlan('wind',{...DEFAULTS.wind,windSpeed},1,30).frames[0].outputMW).toBe(0);
  });
  it('le solaire respecte la surface de panneaux, l’onduleur, la nuit et la chaleur',()=>{
    const p=makeAssetPlan('solar',{...DEFAULTS.solar,areaHa:10,efficiencyPercent:20,irradiance:1000,cellTemperature:25,inverterRatioPercent:50},1,30,"2026-12-31T12:00:00Z");
    expect(p.asset.ratedMW).toBe(10); expect(p.frames[0].outputMW).toBeCloseTo(10,10);
    expect(makeAssetPlan('solar',{...DEFAULTS.solar,irradiance:0},1,30,"2026-12-31T12:00:00Z").frames[0].outputMW).toBe(0);
    const cold=makeAssetPlan('solar',{...DEFAULTS.solar,cellTemperature:25},1,30,"2026-12-31T12:00:00Z");
    const warm=makeAssetPlan('solar',{...DEFAULTS.solar,cellTemperature:60},1,30,"2026-12-31T12:00:00Z");
    expect(warm.frames[0].outputMW).toBeLessThan(cold.frames[0].outputMW);
    expect(makeAssetPlan("solar",DEFAULTS.solar,1,30,"2026-12-31T00:00:00Z").frames[0].outputMW).toBe(0);
  });
  it('integrates short daylight and clipped AC consistently across UTC cadences',()=>{
    const params={...DEFAULTS.solar,sunriseHour:12,sunsetHour:12.5,irradiance:1100,inverterRatioPercent:25};
    const energy=(plan,step)=>plan.frames.reduce((sum,f)=>sum+f.outputMW*step/60,0);
    for(const start of ['2026-12-31T12:00:00Z','2026-12-31T23:45:00Z']){
      const a=makeAssetPlan('solar',params,96,15,start), b=makeAssetPlan('solar',params,48,30,start);
      expect(energy(b,30)).toBeGreaterThan(0);
      expect(energy(a,15)).toBeCloseTo(energy(b,30),9);
      for(const f of b.frames)expect(f.outputMW).toBeLessThanOrEqual(b.asset.ratedMW);
    }
    const unclipped=makeAssetPlan('solar',{...params,irradiance:100,inverterRatioPercent:100},1,30,'2026-12-31T12:00:00Z');
    expect(unclipped.frames[0].irradiance).toBeCloseTo(200/Math.PI,10);
    expect(makeAssetPlan('solar',{...params,areaHa:0},1,30,'2026-12-31T12:00:00Z').frames[0].outputMW).toBe(0);
  });
  it('nucléaire : moyenne agrégée, disponibilité hypothétique, aucune consigne réelle',()=>{
    const p=makeAssetPlan('nuclear',{availabilityPercent:50},1,30);
    expect(p.asset.ratedMW).toBe(3500);expect(p.frames[0].outputMW).toBe(1750);
  });
  it('observations strictes, pas de prévision, pas de remplissage',()=>{
    const anchor='2026-10-25T02:00:00.000Z';
    const rows=[{date_heure:anchor,consommation:300},{date_heure:'2026-10-25T01:45:00.000Z',consommation:200},{date_heure:'2026-10-25T01:30:00.000Z',consommation:100,isForecast:true}];
    const b=makeObservedBaseline(rows,anchor,24,r=>({at:new Date(r.date_heure).toISOString(),demandMW:r.consommation}));
    expect(b.stepMinutes).toBe(15);expect(b.samples).toHaveLength(96);
    expect(b.samples.at(-1)).toMatchObject({at:"2026-10-25T01:45:00.000Z",demandMW:200});
    expect(b.samples.at(-2).demandMW).toBeNull();
    expect(b.samples.at(-3).demandMW).toBeNull();
    expect(b.kind).toBe('observed');
  });
  it('grille 30 min commune : la source consolidée ne crée pas de faux trous à 15 min',()=>{
    const rows=[{date_heure:'2026-12-31T12:00:00Z',consommation:300,nature:'Données temps réel'},{date_heure:'2026-12-31T11:30:00Z',consommation:200,nature:'Données consolidées'},{date_heure:'2026-12-31T11:00:00Z',consommation:100,nature:'Données définitives'},{date_heure:'2026-12-31T11:45:00Z',consommation:210,nature:'Données temps réel'}];
    const b=makeObservedBaseline(rows,'2026-12-31T12:15:00Z',24,r=>({demandMW:r.consommation}));
    expect(b.stepMinutes).toBe(30);expect(b.samples).toHaveLength(48);
    expect(b.samples.at(-1)).toMatchObject({at:'2026-12-31T11:30:00.000Z',demandMW:200});
    expect(b.samples.at(-2).demandMW).toBe(100);
  });
  it('uses the known native realtime cadence despite missing all quarter-hour records',()=>{
    const end=Date.parse('2026-12-31T12:00:00Z');
    const rows=Array.from({length:48},(_,i)=>({date_heure:new Date(end-(i+1)*1800000).toISOString(),consommation:100,nature:'Donnees temps reel'}));
    rows.push({date_heure:'2026-12-30T11:30:00Z',consommation:75,nature:'Donnees consolidees'});
    const b=makeObservedBaseline(rows,'2026-12-31T12:00:00Z',24,r=>({demandMW:r.consommation}));
    expect(b.stepMinutes).toBe(15);expect(b.samples).toHaveLength(96);
    expect(b.samples.filter(row=>row.demandMW===null)).toHaveLength(48);
    expect(b.samples.filter(row=>row.demandMW===100)).toHaveLength(48);
    expect(b.samples.at(-1).demandMW).toBeNull();
  });
  it('labels inferred half-hour cadence explicitly when source nature is unknown',()=>{
    const b=makeObservedBaseline([{date_heure:'2026-12-31T11:30:00Z',consommation:100}],'2026-12-31T12:00:00Z',24,r=>({demandMW:r.consommation}));
    expect(b.stepMinutes).toBe(30);
    expect(b.source).toContain('cadence source inconnue');
  });
  it('rejects regional and simulation rows before cadence or duplicate selection',()=>{
    const rows=[{date_heure:'2026-12-31T11:45:00Z',consommation:300,code_insee_region:'75',nature:'Donnees temps reel'},{date_heure:'2026-12-31T11:15:00Z',consommation:100,simulationStatus:'running'},{date_heure:'2026-12-31T11:30:00Z',consommation:50,step_pumping:0},{date_heure:'2026-12-31T11:30:00Z',consommation:400,perimetre:'France'}];
    const convert=r=>{if(r.simulationStatus!==undefined||r.step_pumping!==undefined)throw new Error('not observed');return {demandMW:r.consommation};};
    const b=makeObservedBaseline(rows,'2026-12-31T12:00:00Z',24,convert);
    expect(b.stepMinutes).toBe(30);
    expect(b.samples.at(-1).demandMW).toBe(400);
    expect(()=>makeObservedBaseline(rows,'2026-02-31T12:00:00Z',24,convert)).toThrow();
  });
  it('un convertisseur rejetant un enregistrement ne fait pas planter le scénario',()=>{
    const rows=[{date_heure:'2026-12-31T11:30:00Z',consommation:100}];
    const b=makeObservedBaseline(rows,'2026-12-31T12:00:00Z',24,()=>{throw new Error('invalide');});
    expect(b.samples.at(-1).demandMW).toBeNull();
  });
  it('demo est explicitement hypothétique, horizon UTC et aucun source réel',()=>{
    const b=makeDemoBaseline('2026-12-31T12:00:00.000Z',48,100);
    expect(b.kind).toBe('hypothetical');expect(b.samples).toHaveLength(96);
    expect(b.samples[0]).toMatchObject({demandMW:100,productionMW:100});
  });
});
