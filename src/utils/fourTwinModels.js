
import { observationTime, parseObservationInstant } from './observationSeries.js';

export const DEFAULTS = Object.freeze({
  hydro: Object.freeze({volumeMm3:10, fillPercent:80, head:50, flow:80, inflow:10}),
  wind: Object.freeze({turbines:12,ratingMW:4,windSpeed:9,lossPercent:10}),
  nuclear: Object.freeze({availabilityPercent:85}),
  solar: Object.freeze({areaHa:12,efficiencyPercent:22,irradiance:700,sunriseHour:6,sunsetHour:18,cellTemperature:35,inverterRatioPercent:85}),
});

const bounded=(value,min,max)=>typeof value==='number'&&Number.isFinite(value)?Math.min(max,Math.max(min,value)):min;
const hoursMs=3600000;
const HYDRO_EFFICIENCY=.85;
const WATER=1000;
const GRAVITY=9.81;
const solarLoss=.96; // Illustrative fixed aggregate AC efficiency and other losses.

// Analytical mean of a daytime sine, with clipping applied BEFORE integration.
function solarIntervalMean(start, stepMinutes, sunrise, sunset, peak, cap=Infinity) {
  if(peak<=0||cap<=0)return 0;
  const duration=stepMinutes/60;
  const omega=Math.PI/(sunset-sunrise);
  let energy=0;
  const firstDay=Math.floor(start/(24*hoursMs));
  for(let day=firstDay;day<=Math.floor((start+stepMinutes*60000)/(24*hoursMs));day++){
    const dayStart=day*24*hoursMs;
    const begin=Math.max(sunrise,(start-dayStart)/hoursMs);
    const end=Math.min(sunset,(start-dayStart)/hoursMs+duration);
    if(end<=begin)continue;
    const a=omega*(begin-sunrise),b=omega*(end-sunrise);
    const alpha=cap>=peak?Math.PI/2:Math.asin(cap/peak);
    const spans=[[0,alpha,false],[alpha,Math.PI-alpha,true],[Math.PI-alpha,Math.PI,false]];
    for(const [left,right,clipped] of spans){
      const lo=Math.max(a,left),hi=Math.min(b,right);
      if(hi>lo)energy+=(clipped?cap*(hi-lo):peak*(Math.cos(lo)-Math.cos(hi)))/omega;
    }
  }
  return Math.max(0,Math.min(cap,energy/duration));
}
export function makeAssetPlan(type,params,count,stepMinutes,startAt) {
  if(!Object.hasOwn(DEFAULTS,type)||!Number.isInteger(count)||count<1||count>192||![15,30].includes(stepMinutes)) throw new RangeError('Horizon ou filière invalide');
  const p={...DEFAULTS[type],...params};
  let ratedMW,frames;
  if(type==='hydro'){
    const capacityM3=bounded(p.volumeMm3,0,100)*1000000;
    let volume=capacityM3*bounded(p.fillPercent,0,100)/100;
    const head=bounded(p.head,1,300), flow=bounded(p.flow,0,500), inflow=bounded(p.inflow,0,200);
    const seconds=stepMinutes*60;
    const mw=q=>WATER*GRAVITY*q*head*HYDRO_EFFICIENCY/1e6;
    ratedMW=mw(flow);
    frames=Array.from({length:count},()=>{
      const volumeBeforeM3=volume, inflowM3=inflow*seconds;
      const releaseM3=Math.min(flow*seconds,volumeBeforeM3+inflowM3);
      const spillM3=Math.max(0,volumeBeforeM3+inflowM3-releaseM3-capacityM3);
      volume=volumeBeforeM3+inflowM3-releaseM3-spillM3;
      return {outputMW:mw(releaseM3/seconds),volumeBeforeM3,volumeAfterM3:volume,inflowM3,releaseM3,spillM3,capacityM3};
    });
  } else if(type==='wind'){
    const turbines=Math.round(bounded(p.turbines,1,100)), ratingMW=bounded(p.ratingMW,1,12), speed=bounded(p.windSpeed,0,35);
    const fraction=speed<3||speed>=25?0:speed>=12?1:(speed**3-3**3)/(12**3-3**3);
    ratedMW=turbines*ratingMW;
    const outputMW=ratedMW*fraction*(1-bounded(p.lossPercent,0,35)/100);
    frames=Array.from({length:count},()=>({outputMW,windSpeed:speed,turbines,fraction}));
  } else if(type==='nuclear'){
    // Macro average of France-wide nominal installed capacity / productive sites. Not a real facility.
    ratedMW=3500;
    const availability=bounded(p.availabilityPercent,0,100)/100;
    frames=Array.from({length:count},()=>({outputMW:ratedMW*availability,availability}));
  } else {
    const area=bounded(p.areaHa,0,1000)*10000, efficiency=bounded(p.efficiencyPercent,10,26)/100;
    const peakIrradiance=bounded(p.irradiance,0,1200), cellTemperature=bounded(p.cellTemperature,-10,80);
    const sunrise=bounded(p.sunriseHour,0,23), sunset=bounded(p.sunsetHour,sunrise+.5,24);
    const start=Date.parse(startAt);
    if(!Number.isFinite(start))throw new RangeError('Ancre UTC requise pour le cycle solaire');
    const ratingDC=area*1000*efficiency/1e6;
    ratedMW=ratingDC*bounded(p.inverterRatioPercent,25,100)/100;
    frames=Array.from({length:count},(_,i)=>{
      const at=start+i*stepMinutes*60000;
      const dcPeak=area*peakIrradiance*efficiency*Math.max(0,1-.004*(cellTemperature-25))/1e6;
      const irradiance=solarIntervalMean(at,stepMinutes,sunrise,sunset,peakIrradiance);
      const dcMW=solarIntervalMean(at,stepMinutes,sunrise,sunset,dcPeak);
      const outputMW=solarIntervalMean(at,stepMinutes,sunrise,sunset,dcPeak*solarLoss,ratedMW);
      return {outputMW,dcMW,ratingDC,irradiance,area};
    });
  }
  return {asset:{id:type,ratedMW,availableMW:frames.map(f=>f.outputMW)},frames};
}

export function makeObservedBaseline(rows,anchor,horizonHours,convert) {
  const end=parseObservationInstant(anchor);
  if(!Number.isFinite(end)||end%900000!==0||![24,48].includes(horizonHours)) throw new RangeError('Ancre UTC ou horizon invalide');
  const byTime=new Map();
  const normalize=value=>String(value??'').normalize('NFD').replace(/\p{Diacritic}/gu,'').trim().toLowerCase();
  for(const row of rows){
    const instant=observationTime(row);
    if(!Number.isFinite(instant)||instant%900000!==0||instant>=end||instant<end-horizonHours*hoursMs-1800000||byTime.has(instant))continue;
    const scope=normalize(row.perimetre);
    if(normalize(row.code_insee_region)||scope&&!['france','national','france metropolitaine'].includes(scope))continue;
    if(row.simulationStatus!==undefined||row.step_pumping!==undefined)continue;
    // Convert before dedupe and cadence selection, so malformed observations cannot hide valid ones.
    try{byTime.set(instant,{sample:convert(row),nature:normalize(row.nature)});}catch{/* Unusable record stays a missing slot. */}
  }
  // Consolidated/definitive observations natively use half-hours. Mixed source windows
  // use the common 30 minute UTC grid, not fictitious quarter-hour omissions.
  const eligible=[...byTime.entries()].filter(([time])=>time>=end-horizonHours*hoursMs);
  const nature=row=>row.nature;
  const consolidated=eligible.some(([,row])=>/consolid|definitiv/i.test(nature(row)));
  const realtime=eligible.some(([,row])=>/temps\s*reel|real[ -]?time/i.test(nature(row)));
  const quarterHour=eligible.some(([time])=>time%1800000!==0);
  const stepMinutes=consolidated?30:(realtime||quarterHour?15:30);
  const stepMs=stepMinutes*60000, count=horizonHours*60/stepMinutes;
  const alignedEnd=Math.floor(end/stepMs)*stepMs;
  const cadence=consolidated?' ; grille commune 30 min (consolidation incluse)':realtime?' ; cadence temps reel 15 min':quarterHour?' ; grille 15 min inferee':' ; grille 30 min inferee (cadence source inconnue)';
  const source='RTE / ODRE - observations nationales SQLite'+cadence;
  return {kind:'observed',source,intervalRepresentation:'sampled',stepMinutes,horizonHours,
    samples:Array.from({length:count},(_,i)=>{
      const time=alignedEnd-(count-i)*stepMs, at=new Date(time).toISOString();
      if(byTime.has(time))return {...byTime.get(time).sample,at};
      return {at,demandMW:null,productionMW:null,netImportsMW:null,pumpingMW:null,batteryChargeMW:null,batteryDischargeMW:null};
    })};
}

export function makeDemoBaseline(anchor,horizonHours,demandMW=45000) {
  const at=Date.parse(anchor);
  if(!Number.isFinite(at)||![24,48].includes(horizonHours)) throw new RangeError('Horizon invalide');
  const demand=bounded(demandMW,0,100000);
  return {kind:'hypothetical',source:'Hypothèse pédagogique — demande et production constantes, pas de mesure',intervalRepresentation:'average',stepMinutes:30,horizonHours,
    samples:Array.from({length:horizonHours*2},(_,i)=>({at:new Date(at+i*1800000).toISOString(),demandMW:demand,productionMW:demand,netImportsMW:0,pumpingMW:0,batteryChargeMW:0,batteryDischargeMW:0}))};
}
