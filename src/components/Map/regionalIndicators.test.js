import { describe, expect, it } from 'vitest';
import { capacityLabel, summarizeRegionalCapacity, liveRegionalWeather, weatherDetail } from './regionalIndicators';

describe('shared regional map indicators',()=>{
  it('aggregates registry capacity using explicit kW/MW semantics and never converts missing to zero',()=>{
    const rows=[{coderegion:'11',filiere:'Solaire',capacityMW:1000},{coderegion:'11',filiere:'Eolien',puissance_totale:2000000},{coderegion:'24',filiere:'Solaire',capacityMW:0},{coderegion:'27',filiere:'Solaire',capacityMW:100},{coderegion:'27',filiere:'Eolien',capacityMW:null}];
    const data=summarizeRegionalCapacity(rows);
    expect(data.map(row=>[row.regionCode,row.totalCapacity,capacityLabel(row.totalCapacity)])).toEqual([['11',3000,'3 GW'],['24',0,'0 GW'],['27',null,'Indisponible']]);
  });
  it('preserves actual point, timestamp and source, and treats missing temperature as absent',()=>{
    expect(weatherDetail({temperature:0,point:'Paris',timestamp:'2026-12-31T12:15:00Z',source:'Open-Meteo (modèle local)'})).toEqual({label:'0°C',point:'Paris',timestamp:'2026-12-31T12:15:00Z',source:'Open-Meteo (modèle local)'});
    expect(weatherDetail({temperature:null})).toBeNull();
    expect(weatherDetail({temperature:9,timestamp:'unknown'})).toMatchObject({label:'9°C',timestamp:null});
  });
  it('never applies live weather to observations, forecasts, scenarios or unavailable records',()=>{
    const weather={byRegion:{}};
    for (const kind of ['observation','forecast','simulation']) expect(liveRegionalWeather({kind},[{}],weather)).toBeNull();
    for (const rec of [{isForecast:true},{isSimulation:true},{simulationStatus:'unavailable'}]) expect(liveRegionalWeather({kind:'live'},[rec],weather)).toBeNull();
    expect(liveRegionalWeather({kind:'live'},[],weather)).toBeNull();
    expect(liveRegionalWeather({kind:'live'},[{}],weather)).toBe(weather);
  });
});
