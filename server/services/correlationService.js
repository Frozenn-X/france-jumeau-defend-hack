import { productionMW, renewableMW } from '../../src/utils/energyModel.js';

const value = number => Number.isFinite(number) ? number : null;
const mixFields = {
  nucleaire: 'nucleaire', eolien: 'eolien', eolien_terrestre: 'eolien_terrestre',
  eolien_offshore: 'eolien_offshore', solaire: 'solaire', hydraulique: 'hydraulique',
  hydraulique_fil_eau: 'hydraulique_fil_eau_eclusee', hydraulique_lacs: 'hydraulique_lacs',
  hydraulique_step: 'hydraulique_step_turbinage', gaz: 'gaz', gaz_ccg: 'gaz_ccg',
  gaz_cogen: 'gaz_cogen', gaz_tac: 'gaz_tac', fioul: 'fioul', charbon: 'charbon',
  bioenergies: 'bioenergies', bioenergies_dechets: 'bioenergies_dechets',
  bioenergies_biomasse: 'bioenergies_biomasse', bioenergies_biogaz: 'bioenergies_biogaz',
};

const percent = (part, total) => Number.isFinite(part) && Number.isFinite(total) && total > 0
  ? Math.round((1000 * part) / total) / 10 : null;

/** Snapshot analysis, not a meteorological causal model. Missing != zero. */
export function computeCorrelations(nationalData, weatherData = null) {
  const records = Array.isArray(nationalData?.results) ? nationalData.results : [nationalData];
  const latest = records[0];
  if (!latest || typeof latest !== 'object') return null;
  const timestamp = latest.date_heure ?? null;
  const instant = Date.parse(timestamp);
  const kind = latest.isForecast || latest.dataKind === 'FORECAST' ? 'FORECAST'
    : latest.dataKind === 'SIMULATED' ? 'SIMULATED' : 'MEASURED';
  const measured = kind === 'MEASURED';
  const forecast = kind === 'FORECAST';
  const mix = Object.fromEntries(Object.entries(mixFields).map(([name, field]) => [name, forecast ? null : value(latest[field])]));
  const total = forecast ? null : productionMW(latest);
  const renewable = forecast ? null : renewableMW(latest);
  const windSolar = mix.eolien !== null && mix.solaire !== null ? mix.eolien + mix.solaire : null;
  const net = forecast ? null : value(latest.ech_physiques);
  const exchanges = Object.fromEntries(['angleterre', 'espagne', 'italie', 'suisse', 'allemagne_belgique'].map(country => [country, forecast ? null : value(latest[`ech_comm_${country}`])]));
  const commercialValues = Object.values(exchanges);
  const commercialNet = commercialValues.every(Number.isFinite) ? commercialValues.reduce((a, b) => a + b, 0) : null;
  const previous = measured && Number.isFinite(instant) ? records.slice(1).filter(record => {
    const elapsed = instant - Date.parse(record?.date_heure);
    return record && !record.isForecast && record.dataKind !== 'FORECAST' && record.dataKind !== 'SIMULATED' && elapsed > 0 && elapsed <= 3600000;
  }).sort((a, b) => Date.parse(b.date_heure) - Date.parse(a.date_heure))[0] : null;
  const elapsedMinutes = previous ? (instant - Date.parse(previous.date_heure)) / 60000 : null;
  const variation = field => previous && Number.isFinite(latest[field]) && Number.isFinite(previous[field]) && previous[field] > 0
    ? Math.round(((latest[field] - previous[field]) / previous[field]) * 1000) / 10 : null;
  const weather = weatherData?.aggregated;
  const weatherTimestamp = Date.parse(weather?.timestamp);
  // Model estimates at selected representative locations; never attach today's weather to historical records.
  const weatherAligned = measured && Number.isFinite(instant) && Number.isFinite(weatherTimestamp)
    && Math.abs(instant - weatherTimestamp) <= 45 * 60 * 1000 && weather?.complete === true;
  const charging = forecast ? null : value(latest.stockage_batterie);
  const discharging = forecast ? null : value(latest.destockage_batterie);
  return {
    timestamp,
    source: 'RTE / éCO2mix',
    scope: 'France métropolitaine continentale (hors Corse)',
    kind,
    production: { total, mix, renewable, renewablePercent: percent(renewable, total), weatherDependent: windSolar, weatherDependentPercent: percent(windSolar, total) },
    consumption: { current: value(latest.consommation), forecast_j1: value(latest.prevision_j1), forecast_j: value(latest.prevision_j) },
    exchanges: { ...exchanges, net, commercialNet, isExporting: net === null ? null : net < 0, netAbsolute: net === null ? null : Math.abs(net) },
    carbon: { intensity: forecast ? null : value(latest.taux_co2), scope: 'production', timestamp },
    battery: { charging, discharging, net: charging === null || discharging === null ? null : charging + discharging },
    weather: {
      temperature: weatherAligned ? value(weather.temperature) : null,
      windSpeed: weatherAligned ? value(weather.windSpeed) : null,
      cloudCover: weatherAligned ? value(weather.cloudCover) : null,
      timestamp: weatherAligned ? weather.timestamp : null,
      scope: weatherAligned ? weather.scope : null,
      source: weatherAligned ? 'Open-Meteo (modèle)' : null,
    },
    changes: { elapsedMinutes, windPercent: variation('eolien'), solarPercent: variation('solaire'), consumptionPercent: variation('consommation') },
    simulation: kind === 'SIMULATED' ? { status: latest.simulationStatus, warnings: latest.simulationWarnings || [], deficit: value(latest.grid_stress), surplus: value(latest.surplus) } : null,
  };
}
