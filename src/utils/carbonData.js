export const CARBON_MAX_AGE_MINUTES = 360;
const ISO_UTC = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/;
export function parseCarbonTimestamp(value) {
  if (typeof value !== 'string' || !ISO_UTC.test(value)) return null;
  const [year, month, day] = value.slice(0, 10).split('-').map(Number);
  const check = new Date(Date.UTC(year, month - 1, day));
  if (check.getUTCFullYear() !== year || check.getUTCMonth() !== month - 1 || check.getUTCDate() !== day) return null;
  const ts = Date.parse(value);
  return Number.isFinite(ts) ? ts : null;
}
export function normalizeCarbonRow(row, now = Date.now()) {
  const ts = parseCarbonTimestamp(row?.date_heure_utc);
  if (ts === null || ts > now) return null;
  const intensity = row.intensite_emissions_conso;
  const renewable = row.part_enr_conso;
  const validIntensity = Number.isFinite(intensity) && intensity >= 0 ? intensity : null;
  const validRenewable = Number.isFinite(renewable) && renewable >= 0 && renewable <= 100 ? renewable : null;
  if (validIntensity === null && validRenewable === null) return null;
  return { ...row, date_heure_utc: new Date(ts).toISOString(), intensite_emissions_conso: validIntensity, part_enr_conso: validRenewable };
}
export function carbonAgeMinutes(record, now = Date.now()) {
  const ts = parseCarbonTimestamp(record?.date_heure_utc);
  return ts === null ? null : (now - ts) / 60000;
}
export function isCurrentCarbon(record, now = Date.now()) {
  const age = carbonAgeMinutes(record, now);
  return age !== null && age >= 0 && age <= CARBON_MAX_AGE_MINUTES;
}
export function boundedCarbonLimit(raw) {
  if (typeof raw !== 'number' && (typeof raw !== 'string' || !/^-?\d+$/.test(raw))) return 50;
  const n = Number(raw);
  return Number.isSafeInteger(n) ? Math.min(100, Math.max(1, n)) : 50;
}
