import { fetchJson } from './http.js';
import { ODRE_BASE } from './ingestion.js';

const EDF_BASE = 'https://opendata-corse.edf.fr/data-fair/api/v1/datasets/';
const cache = new Map();
const inFlight = new Map();
const finite = value => typeof value === 'number' && Number.isFinite(value) ? value : null;

function dateStatus(date, maxMinutes, now = Date.now()) {
  const age = (now - Date.parse(date)) / 60000;
  return !Number.isFinite(age) ? 'unavailable' : age < -5 || age > maxMinutes ? 'stale' : 'fresh';
}

export function corsicaMix(record, now = Date.now()) {
  if (!record || !record.date || !Number.isFinite(Date.parse(record.date))) return null;
  return {
    date: record.date, status: dateStatus(record.date, 90, now), estimate: record.statut || null,
    total: finite(record.total), thermal: finite(record.filiere_thermique),
    distributedRenewable: finite(record.filiere_enr_distrib), hydro: finite(record.hydraulique),
    exchanges: finite(record.liaisons), storageBalance: finite(record.solde_stockage),
    unit: 'MW', scope: 'Corse (EDF SEI)',
    source: 'https://opendata-corse.edf.fr/datasets/production-delectricite-par-filiere-en-temps-reel',
  };
}

export function monthlyRenewables(record) {
  if (!record || !/^\d{4}-\d{2}$/.test(record.mois || '')) return null;
  return {
    month: record.mois, windCapacity: finite(record.fc_moyen_eolien), solarCapacity: finite(record.fc_moyen_solaire),
    windCoverage: finite(record.tc_moyen_eolien), solarCoverage: finite(record.tc_moyen_solaire),
    unit: '%', scope: 'RTE métropole continentale', source: 'https://odre.opendatasoft.com/explore/dataset/fc-tc-nationaux-mensuels-eolien-solaire/',
  };
}

export function ecoGas(record) {
  if (!record || !/^\d{4}-\d{2}-\d{2}$/.test(record.gas_day || '')) return null;
  const color = { Green: 'Vert', Orange: 'Orange', Red: 'Rouge' }[record.color] || null;
  return { date: record.gas_day, color, scope: 'réseau gazier national', source: 'https://odre.opendatasoft.com/explore/dataset/signal-ecogaz/' };
}

async function source(key, url, ttl, mapper) {
  const saved = cache.get(key);
  if (saved && Date.now() - saved.fetchedMs < ttl) return saved.result;
  if (inFlight.has(key)) return inFlight.get(key);
  const request = fetchJson(url).then(data => {
    const value = mapper(data);
    if (!value) throw new Error('Empty or invalid data');
    const result = { status: 'available', fetchedAt: new Date().toISOString(), data: value };
    cache.set(key, { result, fetchedMs: Date.now() });
    return result;
  }).catch(() => saved ? { ...saved.result, status: 'stale' } : { status: 'unavailable', data: null })
    .finally(() => inFlight.delete(key));
  inFlight.set(key, request);
  return request;
}

export async function getObservatory() {
  const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  const gasQuery = new URLSearchParams({ where: "gas_day >= date'" + today + "'", order_by: 'gas_day ASC', limit: '5' });
  const [corsica, renewableMonth, ecogaz] = await Promise.all([
    source('corsica', EDF_BASE + 'production-delectricite-par-filiere-en-temps-reel/lines?size=1&sort=-date', 5 * 60000, data => corsicaMix(data.results?.[0])),
    source('renewables', ODRE_BASE + '/fc-tc-nationaux-mensuels-eolien-solaire/records?limit=1&order_by=mois%20desc', 24 * 3600000, data => monthlyRenewables(data.results?.[0])),
    source('ecogaz', ODRE_BASE + '/signal-ecogaz/records?' + gasQuery, 60 * 60000, data => {
      const rows = data.results?.map(ecoGas).filter(Boolean);
      return rows?.length ? rows : null;
    }),
  ]);
  if (corsica.data) corsica.data = { ...corsica.data, status: dateStatus(corsica.data.date, 90) };
  return { corsica, renewableMonth, ecogaz };
}
