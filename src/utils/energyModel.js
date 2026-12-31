/**
 * FranceJumeau's deterministic, instantaneous national what-if model.
 * All power values are MW. No transport network, dispatch availability, storage
 * energy (MWh), market-price or safety forecast is inferred. Raw RTE records
 * are never modified. The model conserves changes relative to the measured
 * balance residual rather than arbitrarily "repairing" that residual.
 */
export const PRODUCTION_FIELDS = ['nucleaire', 'eolien', 'solaire', 'hydraulique', 'gaz', 'fioul', 'charbon', 'bioenergies'];
export const REGION_CODES = ['11','24','27','28','32','44','52','53','75','76','84','93'];
const EXCHANGES = {
  angleterre: 'ech_comm_angleterre',
  espagne: 'ech_comm_espagne',
  italie: 'ech_comm_italie',
  suisse: 'ech_comm_suisse',
  allemagne_belgique: 'ech_comm_allemagne_belgique',
};
const FOSSILS = ['gaz', 'fioul', 'charbon'];
const SUBFIELDS = {
  eolien: ['eolien_terrestre', 'eolien_offshore'],
  gaz: ['gaz_ccg', 'gaz_cogen', 'gaz_tac', 'gaz_autres'],
  fioul: ['fioul_tac', 'fioul_cogen', 'fioul_autres'],
};
// Historical RTE real-time coefficients, tCO2eq/MWh × 1000 = gCO2eq/kWh.
// https://www.rte-france.com/getPDF?uuid=c69793d8-e431-41ed-95ea-3964a2c7f13e
// These are illustrative factors for *changes*, not a claim to reproduce RTE's current exact model.
const DIRECT_EMISSIONS = { gaz: 429, fioul: 777, charbon: 986 };
// RTE Bilan électrique 2024 (Flexibilités): 4.3 GW pumping, 5 GW generation.
// https://analysesetdonnees.rte-france.com/bilan-electrique-2024/flexibilites
export const STEP_POWER_ASSUMPTION_MW = 4300;
const HEATING_MW_PER_C = 2400; // RTE Bilan prévisionnel 2023–2035, winter gradient
const COOLING_MW_PER_C = 800; // within RTE's 2025 0.7–1.0 GW/°C range above 25°C

const finite = n => typeof n === 'number' && Number.isFinite(n);
const nonNegative = n => finite(n) && n >= 0;
const sum = (record, fields) => fields.every(k => nonNegative(record?.[k]))
  ? fields.reduce((acc, k) => acc + record[k], 0) : null;

export const productionMW = record => sum(record, PRODUCTION_FIELDS);

export function renewableMW(record) {
  const values = ['eolien','solaire','hydraulique','hydraulique_step_turbinage',
    'bioenergies','bioenergies_biomasse','bioenergies_biogaz','bioenergies_dechets'];
  if (!values.every(k => nonNegative(record?.[k]))) return null;
  const r = record;
  if (r.hydraulique_step_turbinage > r.hydraulique + 2 ||
      Math.abs(r.bioenergies - (r.bioenergies_biomasse + r.bioenergies_biogaz + r.bioenergies_dechets)) > 2) return null;
  // STEP is recycled energy rather than primary renewable production; convention: 50% of waste is renewable.
  return r.eolien + r.solaire + Math.max(0, r.hydraulique - r.hydraulique_step_turbinage) +
    Math.min(r.bioenergies, r.bioenergies_biomasse + r.bioenergies_biogaz + 0.5 * r.bioenergies_dechets);
}

export function physicalBalanceMW(record) {
  const generation = productionMW(record);
  const fields = ['ech_physiques', 'pompage', 'stockage_batterie', 'destockage_batterie', 'consommation'];
  if (generation === null || !fields.every(k => finite(record?.[k])) ||
    record.consommation < 0 || record.pompage > 0 || record.stockage_batterie > 0 || record.destockage_batterie < 0) return null;
  const step = record.step_pumping === undefined ? 0 : record.step_pumping;
  if (!nonNegative(step)) return null;
  // Positive imports, negative exports and charging; additional scenario STEP is a demand.
  return generation + record.ech_physiques + record.pompage + record.stockage_batterie +
    record.destockage_batterie - record.consommation - step;
}

/** Pass weather only when the observation is aligned to the energy snapshot. */
export function weatherTemperatureAt(weatherData, date) {
  const weather = weatherData?.aggregated;
  const diff = Math.abs(Date.parse(weather?.timestamp) - Date.parse(date));
  return finite(weather?.temperature) && Number.isFinite(diff) && diff <= 45 * 60 * 1000 ? weather.temperature : null;
}

export function temperatureDemandDelta(temperature, offset) {
  if (!finite(temperature) || !finite(offset)) return null;
  const effect = t => HEATING_MW_PER_C * Math.max(0,15-t) + COOLING_MW_PER_C * Math.max(0,t-25);
  return effect(temperature+offset) - effect(temperature);
}

export const emptySimulation = () => ({ windDelta: 0, solarDelta: 0, tempDelta: 0, activeRegions: [], importOverrides: {} });

export function normalizeOptions(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new TypeError('Paramètres de simulation invalides.');
  const options = { ...emptySimulation(), ...input };
  for (const [field,min,max] of [['windDelta',-100,100],['solarDelta',-100,100],['tempDelta',-15,15]]) {
    if (!finite(options[field]) || options[field] < min || options[field] > max) throw new RangeError(field + ' hors limites.');
  }
  if (!Array.isArray(options.activeRegions) || options.activeRegions.some(code => !REGION_CODES.includes(code))) throw new RangeError('Région hors périmètre RTE.');
  options.activeRegions = [...new Set(options.activeRegions)];
  if (!options.importOverrides || typeof options.importOverrides !== 'object' || Array.isArray(options.importOverrides)) throw new TypeError('Échanges invalides.');
  for (const [key, state] of Object.entries(options.importOverrides)) {
    if (!Object.hasOwn(EXCHANGES,key) || !['normal','blocked','reversed'].includes(state)) throw new RangeError('Échange hors périmètre.');
  }
  return options;
}

const capacityNumber = value => {
  const n = typeof value === 'string' && /^\d+(?:[.,]\d+)?$/.test(value.trim()) ? Number(value.trim().replace(',','.')) : value;
  return nonNegative(n) ? n : null;
};

function capacityAt(rows, date) {
  const records = Array.isArray(rows) ? rows : rows?.results ?? (rows ? [rows] : []);
  const time = Date.parse(date);
  return records.map(row => {
    const year = String(row?.annee ?? '').match(/^\d{4}/)?.[0];
    const end = year ? Date.parse(year + '-12-31T23:59:59Z') : Date.parse(row?.date_heure);
    return { row, end };
  }).filter(x => Number.isFinite(x.end) && x.end <= time).sort((a,b) => b.end-a.end)[0]?.row ?? null;
}

function allocateSubfields(record, base, field) {
  const fields = SUBFIELDS[field];
  if (!fields || record[field] === base[field]) return;
  const total = sum(base, fields);
  if (record[field] === 0) {
    for (const k of fields) record[k] = 0;
  } else if (total !== null && total > 0 && Math.abs(total-base[field]) <= 2) {
    // Mutate only the copy; allocate the final remainder exactly to avoid accumulating rounding.
    let remaining = record[field];
    for (const k of fields.slice(0,-1)) {
      record[k] = Math.min(remaining, Math.round(record[field] * base[k]/total));
      remaining -= record[k];
    }
    record[fields.at(-1)] = remaining;
  } else {
    // A previously inactive technology cannot be identified from its aggregate.
    for (const k of fields) record[k] = null;
  }
}

function unavailable(base, message) {
  return { date_heure: base.date_heure, isSimulation: true, dataKind:'SIMULATED',
    simulationStatus:'unavailable', simulationWarnings: [message] };
}

export function simulateEnergy(base, input = {}, context = {}) {
  const options = normalizeOptions(input);
  if (!base) return null;
  if (base.isForecast || base.forecastScope || base.isSimulation || base.dataKind === 'SIMULATED') return unavailable(base, 'Une mesure nationale de référence est nécessaire.');
  const originalProduction = productionMW(base);
  const originalBalance = physicalBalanceMW(base);
  if (originalProduction === null || originalBalance === null || !Number.isFinite(Date.parse(base.date_heure))) return unavailable(base, 'Mix, échanges physiques, stockage, demande ou date de référence incomplets.');
  const { windDelta, solarDelta, tempDelta, activeRegions, importOverrides } = options;
  const changedWeather = windDelta !== 0 || solarDelta !== 0 || tempDelta !== 0;
  if (tempDelta !== 0 && !finite(context.temperature)) return unavailable(base, 'Température de référence non disponible à cette date (±45 min).');

  const warnings = [];
  const result = { ...base, nature:'Simulation pédagogique', source:'FranceJumeau (simulation)', baselineSource:base.source ?? 'RTE/ODRÉ',
    isSimulation:true, dataKind:'SIMULATED', simulationStatus:'ok',
    grid_stress:0, step_pumping:0, curtailment:0, surplus:0, balance_residual:originalBalance,
    baseline_balance_residual:originalBalance, taux_co2:nonNegative(base.taux_co2) ? base.taux_co2 : null,
    base_temperature: finite(context.temperature) ? context.temperature : null };
  // No estimate is misrepresented as a measured price or a forecast.
  delete result.spot_price;
  delete result.prevision_j;
  delete result.prevision_j1;

  let windChange = base.eolien * windDelta/100;
  let solarChange = base.solaire * solarDelta/100;
  const temperatureChange = tempDelta !== 0 ? temperatureDemandDelta(context.temperature,tempDelta) : 0;
  let demandChange = temperatureChange;
  if (changedWeather && activeRegions.length) {
    windChange = 0; solarChange = 0; demandChange = 0;
    const selected = { eolien:0, solaire:0, consommation:0 };
    for (const code of activeRegions) {
      const row = context.regional?.[code];
      // Strict timestamp equality ensures the regional delta uses the same snapshot.
      if (!row || Date.parse(row.date_heure) !== Date.parse(base.date_heure) ||
          (windDelta !== 0 && !nonNegative(row.eolien)) ||
          (solarDelta !== 0 && !nonNegative(row.solaire)) ||
          (tempDelta !== 0 && (!nonNegative(row.consommation) || base.consommation <= 0))) {
        return unavailable(base, 'Données régionales synchronisées manquantes : ' + code + '.');
      }
      if (windDelta !== 0) { windChange += row.eolien * windDelta/100; selected.eolien += row.eolien; }
      if (solarDelta !== 0) { solarChange += row.solaire * solarDelta/100; selected.solaire += row.solaire; }
      if (tempDelta !== 0) { demandChange += temperatureChange * row.consommation/base.consommation; selected.consommation += row.consommation; }
    }
    if (Object.entries(selected).some(([field,total]) => total > base[field] + 2)) {
      return unavailable(base, 'Les observations régionales ciblées dépassent le total national de référence.');
    }
    if (tempDelta !== 0) warnings.push('Thermosensibilité régionale pondérée par la demande observée et température nationale; pas de modèle local.');
  }

  const capacities = capacityAt(context.capacities, base.date_heure);
  result.capacity_year = capacities?.annee ?? null;
  if (!capacities && changedWeather) warnings.push('Capacités datées indisponibles : aucune augmentation au-delà de la production observée.');
  const capFor = field => capacityNumber(capacities?.['parc_' + field]);
  // Older installed caps are not allowed to shrink a measured baseline.
  const projected = (field, change) => {
    const cap = capFor(field);
    if (change > 0 && cap === null) warnings.push('Capacité ' + field + ' indisponible : hausse non créditée.');
    return Math.max(0, Math.min(Math.max(base[field], cap ?? base[field]), Math.round(base[field]+change)));
  };
  result.eolien = projected('eolien',windChange);
  result.solaire = projected('solaire',solarChange);
  result.consommation = Math.max(0, Math.round(base.consommation + demandChange));

  let commercialDelta = 0;
  for (const [key,status] of Object.entries(importOverrides)) {
    if (status === 'normal') continue;
    const field = EXCHANGES[key], old = base[field];
    if (!finite(old)) return unavailable(base, 'Flux commercial de référence manquant : ' + key + '.');
    let value = status === 'blocked' ? 0 : -old;
    // Without available capacity in the reverse direction, this remains a hypothetical
    // perturbation bounded by the magnitude observed in the original direction.
    const limit = capacityNumber(context.interconnectionLimits?.[key]);
    if (limit !== null) value = Math.max(-limit, Math.min(limit,value));
    commercialDelta += value-old;
    result[field] = value;
  }
  result.ech_physiques = base.ech_physiques + commercialDelta;
  result.commercial_exchange_delta = commercialDelta;
  if (Object.values(importOverrides).some(s=>s!=='normal')) warnings.push('Échanges physiques estimés à partir de la perturbation commerciale; capacité disponible et réseau non simulés.');

  const need = (result.consommation - base.consommation) - (result.eolien-base.eolien) -
    (result.solaire-base.solaire) - commercialDelta;
  if (need > 0) {
    let remaining = need;
    const baseThermal = sum(base,FOSSILS);
    const aggregateCapacity = capFor('thermique_fossile');
    let aggregateRemaining = aggregateCapacity === null ? 0 : Math.max(0, aggregateCapacity-baseThermal);
    if (!aggregateRemaining) warnings.push('Aucune marge thermique agrégée datée créditée.');
    // Illustrative merit order: gas, oil, coal. Individual and aggregate constraints.
    for (const field of FOSSILS) {
      const cap = capFor(field);
      const increase = Math.min(remaining, aggregateRemaining, Math.max(0,(cap ?? base[field])-base[field]));
      result[field] += increase; remaining -= increase; aggregateRemaining -= increase;
    }
    result.grid_stress = remaining;
  } else if (need < 0) {
    let remaining = -need;
    for (const field of [...FOSSILS].reverse()) {
      const decrease = Math.min(remaining, result[field]);
      result[field] -= decrease; remaining -= decrease;
    }
    // A power-only hypothetical upper bound, not a guarantee of available energy.
    // Avoid adding pumping when STEP is already generating or the turbine status is unknown.
    const explicitStep = capacityNumber(context.stepPumpingCapacityMW);
    const defaultStep = Date.parse(base.date_heure) >= Date.parse('2025-01-01') ? STEP_POWER_ASSUMPTION_MW : 0;
    const pumpingRoom = base.hydraulique_step_turbinage === 0
      ? Math.max(0,(explicitStep ?? defaultStep) + base.pompage) : 0;
    result.step_pumping = Math.min(remaining,pumpingRoom);
    remaining -= result.step_pumping;
    if (result.step_pumping > 0) warnings.push('Pompage supplémentaire théorique en MW, sans connaître le niveau des réservoirs ni la durée.');
    result.curtailment = Math.min(remaining,result.eolien+result.solaire);
    const curtWind = result.eolien+result.solaire > 0
      ? Math.min(result.eolien, Math.max(result.curtailment-result.solaire, Math.round(result.curtailment*result.eolien/(result.eolien+result.solaire)))) : 0;
    result.eolien -= curtWind;
    result.solaire -= result.curtailment-curtWind;
    result.surplus = remaining-result.curtailment;
  }
  for (const field of Object.keys(SUBFIELDS)) {
    const sourceBreakdown = sum(base,SUBFIELDS[field]);
    if (sourceBreakdown !== null && Math.abs(sourceBreakdown-base[field]) > 2) {
      warnings.push('Sous-filières ' + field + ' incohérentes dans la mesure de référence.');
    }
    allocateSubfields(result,base,field);
  }
  const newProduction = productionMW(result);
  // Anchor the baseline to the measured RTE direct intensity, and only estimate incremental fossil emissions.
  // Power-weighted ratio is equivalent to an energy-weighted ratio over a common duration.
  if (nonNegative(base.taux_co2) && newProduction > 0) {
    const emissions = base.taux_co2*originalProduction + FOSSILS.reduce((s,k)=>s+DIRECT_EMISSIONS[k]*(result[k]-base[k]),0);
    result.taux_co2 = emissions >= 0 ? Math.round(emissions/newProduction) : null;
    if (result.taux_co2 === null) warnings.push('Estimation carbone non identifiable avec ces facteurs de variation.');
  } else result.taux_co2 = null;
  if (windDelta === 0 && solarDelta === 0 && tempDelta === 0 && !Object.values(importOverrides).some(s=>s!=='normal')) result.taux_co2 = nonNegative(base.taux_co2) ? base.taux_co2 : null;

  result.balance_residual = physicalBalanceMW(result);
  result.simulationWarnings = [...new Set(warnings)];
  return result;
}
