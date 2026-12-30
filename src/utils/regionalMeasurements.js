// ODRÉ serializes some MW fields as numeric text. Blank/ND/null never means zero.
export function numericMeasurement(value) {
  if (typeof value === 'string') {
    const text = value.trim().replace(',', '.');
    if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(text)) return null;
    value = Number(text);
  }
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

export const REGIONAL_PRODUCTION_KEYS = ['thermique', 'nucleaire', 'eolien', 'solaire', 'hydraulique', 'bioenergies'];

export function completeSum(values) {
  return values.every(value => value !== null) ? values.reduce((sum, value) => sum + value, 0) : null;
}

export function regionalProduction(record) {
  if (!record) return null;
  return numericMeasurement(record.production) ?? completeSum(REGIONAL_PRODUCTION_KEYS.map(key => numericMeasurement(record[key])));
}

// Keep the upstream kW field available for older clients; never guess units by magnitude.
export function installedCapacityMW(row) {
  if (!row) return null;
  if (Object.hasOwn(row, 'capacityMW')) return numericMeasurement(row.capacityMW);
  const kW = numericMeasurement(row.puissance_totale ?? row.sum_puismaxinstallee);
  return kW !== null && kW >= 0 ? kW / 1000 : null;
}

export function formatMeasurement(value, unit = 'MW', digits = 2) {
  return value == null ? 'Indisponible' : `${value.toLocaleString('fr-FR', { maximumFractionDigits: digits })}${unit ? ' ' + unit : ''}`;
}
