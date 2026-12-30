import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { simulateEnergy, productionMW, physicalBalanceMW, renewableMW, temperatureDemandDelta,
  weatherTemperatureAt, STEP_POWER_ASSUMPTION_MW } from './energyModel.js';

const base = {
  date_heure:'2026-09-10T12:00:00Z', source:'RTE/ODRÉ', nature:'Données temps réel',
  nucleaire:35000, eolien:5000, eolien_terrestre:4200,eolien_offshore:800,
  solaire:3000, hydraulique:4000,hydraulique_step_turbinage:0, gaz:2000,
  gaz_ccg:1600,gaz_cogen:300,gaz_tac:100,gaz_autres:0,
  fioul:0,fioul_tac:0,fioul_cogen:0,fioul_autres:0,charbon:0,bioenergies:1000,
  bioenergies_biomasse:500,bioenergies_biogaz:300,bioenergies_dechets:200,
  consommation:50000, ech_physiques:0, pompage:0,stockage_batterie:0,destockage_batterie:0,
  ech_comm_angleterre:-1100,ech_comm_espagne:0,ech_comm_italie:0,ech_comm_suisse:0,ech_comm_allemagne_belgique:0,
  taux_co2:30,
};
const capacities = [{annee:'2025',parc_thermique_fossile:17260,parc_gaz:'12800',parc_fioul:'3000',parc_charbon:'1460',parc_eolien:25789,parc_solaire:30437}];
const context = {capacities,temperature:15};
const fossils = r => r.gaz+r.fioul+r.charbon;
const allReversed = Object.fromEntries(['angleterre','espagne','italie','suisse','allemagne_belgique'].map(s=>[s,'reversed']));

describe('modèle énergétique partagé', () => {
  it('ne modifie aucune mesure et garde les valeurs identiques si tous les écarts sont nuls', () => {
    const original = Object.freeze({...base});
    const result = simulateEnergy(original,{},context);
    expect(result).toMatchObject({eolien:5000,solaire:3000,consommation:50000,gaz:2000,ech_physiques:0,taux_co2:30,
      simulationStatus:'ok',isSimulation:true,dataKind:'SIMULATED',grid_stress:0,surplus:0,curtailment:0,step_pumping:0});
    expect(original.nature).toBe('Données temps réel');
    expect(result.nature).toBe('Simulation pédagogique');
    expect(physicalBalanceMW(result)).toBe(0);
    expect(result.spot_price).toBeUndefined();
  });

  it('utilise exclusivement les échanges physiques et inclut le stockage signé', () => {
    const record = {...base,ech_physiques:1500,pompage:-1200,stockage_batterie:-500,destockage_batterie:200};
    expect(physicalBalanceMW(record)).toBe(0);
    expect(simulateEnergy(record,{},context).ech_physiques).toBe(1500);
    const scenario = simulateEnergy(record,{importOverrides:{angleterre:'reversed'}},context);
    expect(scenario.ech_physiques).toBe(3700);
    expect(scenario.commercial_exchange_delta).toBe(2200);
    expect(scenario.ech_comm_angleterre).toBe(1100);
  });

  it('répartit un déficit éolien vers le gaz dans les limites du parc et calcule le carbone direct', () => {
    const r = simulateEnergy(base,{windDelta:-100},context);
    expect(r.eolien).toBe(0); expect(r.gaz).toBe(7000);
    expect(r.gaz_ccg+r.gaz_cogen+r.gaz_tac+r.gaz_autres).toBe(r.gaz);
    expect(r.eolien_offshore+r.eolien_terrestre).toBe(r.eolien);
    expect(productionMW(r)).toBe(50000);
    // (30*50000 + 5000*429) / 50000 = 72.9
    expect(r.taux_co2).toBe(73);
    expect(physicalBalanceMW(r)).toBe(0);
  });

  it('ne crédite pas de hausse du parc non daté ou futur', () => {
    const r = simulateEnergy(base,{windDelta:-100},{capacities:[{...capacities[0],annee:'2027'}]});
    expect(r.gaz).toBe(2000); expect(r.grid_stress).toBe(5000);
    expect(r.capacity_year).toBeNull();
    expect(r.simulationWarnings.length).toBeGreaterThan(0);
    expect(physicalBalanceMW(r)).toBe(-5000);
  });

  it('ne confond pas déficit, curtailment et surplus; tient compte du pompage actif', () => {
    const r = {...base,nucleaire:60000,eolien:10,eolien_terrestre:8,eolien_offshore:2,
      solaire:0,gaz:0,gaz_ccg:0,gaz_cogen:0,gaz_tac:0,fioul:0,charbon:0,
      hydraulique:0,bioenergies:0,bioenergies_biomasse:0,bioenergies_biogaz:0,bioenergies_dechets:0,
      consommation:45010,ech_physiques:-12000,ech_comm_angleterre:-12000,pompage:-3000};
    expect(physicalBalanceMW(r)).toBe(0);
    const x = simulateEnergy(r,{importOverrides:{angleterre:'reversed'}},context);
    expect(x.step_pumping).toBe(STEP_POWER_ASSUMPTION_MW-3000);
    expect(x.curtailment).toBe(10);
    expect(x.eolien+x.solaire).toBe(0);
    expect(x.surplus).toBe(22690);
    expect(x.grid_stress).toBe(0);
    expect(physicalBalanceMW(x)).toBe(22690);
  });

  it('change la thermosensibilité continûment (seul le degré au-delà du seuil compte)', () => {
    expect(temperatureDemandDelta(15,10)).toBe(0);
    expect(temperatureDemandDelta(15,11)).toBe(800);
    expect(temperatureDemandDelta(14,2)).toBe(-2400);
    expect(temperatureDemandDelta(5,-1)).toBe(2400);
    expect(temperatureDemandDelta(27,-2)).toBe(-1600);
    expect(simulateEnergy(base,{tempDelta:11},context).consommation).toBe(50800);
    expect(simulateEnergy(base,{tempDelta:11},{}).simulationStatus).toBe('unavailable');
    const meteo = { aggregated:{ temperature:0,timestamp:'2026-09-10T12:45:00Z' } };
    expect(weatherTemperatureAt(meteo,base.date_heure)).toBe(0);
    expect(weatherTemperatureAt(meteo,'2026-09-10T11:59:59Z')).toBeNull();
  });

  it('rejette une prévision consommation seule, les entrées invalides et le régional désynchronisé', () => {
    expect(simulateEnergy({...base,isForecast:true},{},context).simulationStatus).toBe('unavailable');
    expect(() => simulateEnergy(base,{windDelta:'10'})).toThrow();
    expect(() => simulateEnergy(base,{tempDelta:Infinity})).toThrow();
    expect(() => simulateEnergy(base,{activeRegions:['94']})).toThrow();
    expect(() => simulateEnergy(base,{importOverrides:{espagne:'x'}})).toThrow();
    expect(simulateEnergy(base,{windDelta:20,activeRegions:['24']},context).simulationStatus).toBe('unavailable');
    const regional = {'24':{ eolien:1000,date_heure:base.date_heure }};
    const s = simulateEnergy(base,{windDelta:20,activeRegions:['24']},{...context,regional});
    expect(s.simulationStatus).toBe('ok'); expect(s.eolien).toBe(5200);
    expect(simulateEnergy(base,{windDelta:20,activeRegions:['24']},{...context,regional:{'24':{...regional['24'],eolien:100000}}}).simulationStatus).toBe('unavailable');
  });

  it('ne transforme pas un champ manquant en zéro ni une intensité inconnue en 30g', () => {
    expect(productionMW(undefined)).toBeNull();
    expect(physicalBalanceMW(undefined)).toBeNull();
    expect(renewableMW(undefined)).toBeNull();
    expect(productionMW({...base,nucleaire:null})).toBeNull();
    expect(physicalBalanceMW({...base,pompage:null})).toBeNull();
    expect(simulateEnergy({...base,pompage:null},{},context).simulationStatus).toBe('unavailable');
    expect(simulateEnergy({...base,taux_co2:null},{windDelta:-50},context).taux_co2).toBeNull();
    expect(simulateEnergy({...base,taux_co2:0},{},context).taux_co2).toBe(0);
    expect(simulateEnergy({...base,taux_co2:1},{},context).taux_co2).toBe(1);
    expect(simulateEnergy({...base,taux_co2:251},{},context).taux_co2).toBe(251);
  });

  it('exclut STEP et half déchets de la production renouvelable primaire estimée', () => {
    expect(renewableMW({...base,hydraulique_step_turbinage:1000})).toBe(11900);
    expect(renewableMW({...base,bioenergies_biogaz:null})).toBeNull();
    expect(renewableMW({...base,hydraulique_step_turbinage:99999})).toBeNull();
  });

  it('conserve le bilan indépendant sur l’intégralité des 8 831 snapshots et 5 conditions extrêmes', () => {
    const historical = JSON.parse(readFileSync('server/data/national.json', 'utf8'));
    const scenarios = [
      {windDelta:-100,solarDelta:-100}, {windDelta:100,solarDelta:100,tempDelta:15,importOverrides:allReversed},
      {windDelta:100,solarDelta:100,importOverrides:allReversed}, {windDelta:-100,solarDelta:-100,tempDelta:-15,importOverrides:allReversed},
      {importOverrides:allReversed},
    ];
    let count=0;
    for (const row of historical) for (const scenario of scenarios) {
      const r = simulateEnergy(row,scenario,{capacities,temperature:15});
      if (r.simulationStatus !== 'ok') throw new Error('Données historiques non calculables: '+row.date_heure);
      // Independent implementation: no call to the model's balance helper.
      const power = x => x.nucleaire+x.eolien+x.solaire+x.hydraulique+x.gaz+x.fioul+x.charbon+x.bioenergies;
      const balance = x => power(x)+x.ech_physiques+x.pompage+x.stockage_batterie+x.destockage_batterie-x.consommation-(x.step_pumping||0);
      if (Math.abs(balance(r)-balance(row)-r.surplus+r.grid_stress) > 1e-7) throw new Error('Bilan incohérent '+row.date_heure);
      if (r.step_pumping > Math.max(0,STEP_POWER_ASSUMPTION_MW+row.pompage)) throw new Error('Pompage hors limite');
      if (r.eolien<0 || r.solaire<0 || r.curtailment<0 || r.surplus<0 || r.grid_stress<0 ||
        r.eolien>Math.max(row.eolien,25789)||r.solaire>Math.max(row.solaire,30437)||
        fossils(r)>Math.max(fossils(row),17260) || r.gaz>Math.max(row.gaz,12800)||r.fioul>Math.max(row.fioul,3000)||r.charbon>Math.max(row.charbon,1460)) throw new Error('Limite dépassée');
      if (r.eolien!==row.eolien && r.eolien_terrestre!==null && r.eolien_offshore!==null && r.eolien_terrestre+r.eolien_offshore!==r.eolien) throw new Error('Sous-filière éolienne incohérente');
      if (r.eolien===row.eolien && Math.abs(row.eolien_terrestre+row.eolien_offshore-row.eolien)>2 &&
        !r.simulationWarnings.some(w=>w.includes('Sous-filières eolien'))) throw new Error('Incohérence source non signalée');
      count++;
    }
    expect(count).toBe(historical.length*5);
    expect(count).toBeGreaterThanOrEqual(44155);
  },30000);
});
