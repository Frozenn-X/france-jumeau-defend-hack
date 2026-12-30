import { scaleLinear } from 'd3';
import { numericMeasurement as numeric, regionalProduction } from '../../utils/regionalMeasurements';
import localGeoJson from '../../data/france-regions.geojson?raw';

export const LOCAL_REGIONS = JSON.parse(localGeoJson);
export const UNAVAILABLE_COLOR = '#64748b';
const productionMix = { thermique: 700, nucleaire: 6, eolien: 6, solaire: 6, hydraulique: 6, bioenergies: 30 };

export const MAP_LAYERS = {
  production: { property: 'production', title: 'Production régionale', unit: 'MW', stops: [[0, '#111827'], [1000, '#1e3a8a'], [4000, '#1d4ed8'], [8000, '#3b82f6'], [12000, '#06b6d4'], [16000, '#10b981']] },
  consumption: { property: 'consommation', title: 'Consommation régionale', unit: 'MW', stops: [[0, '#111827'], [2000, '#312e81'], [6000, '#d97706'], [10000, '#ea580c'], [15000, '#dc2626']] },
  co2: { property: 'co2', title: 'Intensité carbone de production (estimation ACV illustrative)', unit: 'gCO₂eq/kWh', stops: [[10, '#10b981'], [40, '#84cc16'], [70, '#fbbf24'], [100, '#f97316'], [150, '#ef4444']] },
  ecowatt: { property: 'ecowattValue', title: 'Signal Ecowatt', unit: '', categories: [[1, '#10b981', 'Normal'], [2, '#fbbf24', 'Tendu'], [3, '#ef4444', 'Alerte']] },
};

function peakCurrentEcowatt(rows, regionCode) {
  const region = Array.isArray(rows) && rows.find(row =>
    row?.isCurrent === true && String(row.code_region) === regionCode);
  if (!region) return null;
  const levels = [region.matin, region.apres_midi, region.soir];
  return levels.every(value => [1, 2, 3].includes(value)) ? Math.max(...levels) : null;
}

export function enrichRegions(geoJSON, regionalData = {}, ecowattData = []) {
  return {
    type: 'FeatureCollection',
    features: geoJSON.features.map(feature => {
      const code = String(feature.properties.code);
      const data = regionalData?.[code];
      const mix = Object.keys(productionMix).map(key => numeric(data?.[key]));
      const completeMix = mix.every(value => value !== null);
      const mixProduction = completeMix ? mix.reduce((sum, value) => sum + value, 0) : null;
      const co2 = mixProduction > 0
        ? Math.round(Object.values(productionMix).reduce((sum, factor, index) => sum + factor * mix[index], 0) / mixProduction)
        : null;
      return {
        ...feature,
        properties: {
          ...feature.properties,
          code,
          production: regionalProduction(data),
          consommation: numeric(data?.consommation),
          ecowattValue: peakCurrentEcowatt(ecowattData, code),
          co2,
        },
      };
    }),
  };
}

export function regionColor(layerId, properties) {
  const layer = MAP_LAYERS[layerId];
  const value = properties?.[layer?.property];
  if (!layer || !Number.isFinite(value)) return UNAVAILABLE_COLOR;
  if (layer.categories) return layer.categories.find(([level]) => level === value)?.[1] ?? UNAVAILABLE_COLOR;
  return scaleLinear(layer.stops.map(([stop]) => stop), layer.stops.map(([, color]) => color)).clamp(true)(value);
}

export function regionValue(layerId, properties) {
  const layer = MAP_LAYERS[layerId];
  const value = properties?.[layer?.property];
  if (!layer || !Number.isFinite(value)) return 'Donnée indisponible';
  if (layer.categories) return layer.categories.find(([level]) => level === value)?.[2] ?? 'Donnée indisponible';
  return `${Math.round(value).toLocaleString('fr-FR')} ${layer.unit}`;
}

export function mapLibreFillColor(layerId) {
  const layer = MAP_LAYERS[layerId];
  if (!layer) return UNAVAILABLE_COLOR;
  if (layer.categories) {
    return ['match', ['get', layer.property], ...layer.categories.flatMap(([value, color]) => [value, color]), UNAVAILABLE_COLOR];
  }
  return [
    'case',
    ['==', ['get', layer.property], null], UNAVAILABLE_COLOR,
    ['interpolate', ['linear'], ['to-number', ['get', layer.property]], ...layer.stops.flat()],
  ];
}

export function supportsWebGL2() {
  try {
    const canvas = document.createElement('canvas');
    const context = canvas.getContext('webgl2');
    if (!context) return false;
    context.getExtension('WEBGL_lose_context')?.loseContext();
    return true;
  } catch {
    return false;
  }
}
