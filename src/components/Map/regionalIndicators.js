import { REGION_CENTERS, REGION_NAMES } from '../../data/regionCenters';
import { completeSum, formatMeasurement, installedCapacityMW, numericMeasurement } from '../../utils/regionalMeasurements';

// Both map engines use the registry's installed capacity, not RTE real-time production.
export function summarizeRegionalCapacity(installations = []) {
  const groups = {};
  for (const plant of installations ?? []) {
    const regionCode = String(plant.coderegion);
    if (!REGION_CENTERS[regionCode]) continue;
    if (!groups[regionCode]) groups[regionCode] = { regionCode, regionName: plant.region || REGION_NAMES[regionCode], breakdown: [] };
    groups[regionCode].breakdown.push({ filiere: plant.filiere, capacity: installedCapacityMW(plant), count: numericMeasurement(plant.nb_installations) });
  }
  return Object.values(groups).map(summary => ({ ...summary, totalCapacity: completeSum(summary.breakdown.map(item => item.capacity)) }));
}

export const capacityLabel = capacityMW => capacityMW == null ? 'Indisponible' : formatMeasurement(capacityMW / 1000, 'GW', 2);
export const CAPACITY_SOURCE = 'ODRÉ · Registre national des installations de production et de stockage';
export const CAPACITY_TIME = 'Date de référence non fournie';

export function weatherLabel(weather) {
  return Number.isFinite(weather?.temperature) ? `${Math.round(weather.temperature)}°C` : null;
}

export function weatherDetail(weather) {
  const label = weatherLabel(weather);
  if (label === null) return null;
  return { label, point: weather.point || null, source: weather.source || 'Open-Meteo (modèle local)', timestamp: Number.isFinite(Date.parse(weather.timestamp)) ? weather.timestamp : null };
}

export function liveRegionalWeather(selection, nationalData, current) {
  return selection?.kind === 'live' && nationalData?.[0] && !nationalData[0].isForecast && !nationalData[0].isSimulation && nationalData[0].simulationStatus !== 'unavailable' ? current : null;
}
