import NodeCache from 'node-cache';
import { getNationalRecords, getRegionalRecords, getLatestRegionalRecords, getDataMetadata } from '../db/localDb.js';
import { fetchJson } from './http.js';
import { ODRE_BASE, RTE_REGIONS, syncDatabase } from './ingestion.js';
export { syncDatabase } from './ingestion.js';

const cache = new NodeCache();
const lastKnown = new Map();
const inFlight = new Map();

async function fetchWithCache(key, url, ttlSeconds = 300) {
  const cached = cache.get(key);
  if (cached) return cached;
  if (inFlight.has(key)) return inFlight.get(key);
  const request = (typeof url === 'function' ? url() : fetchJson(url)).then(data => {
    if (!Array.isArray(data?.results)) throw new Error('Invalid ODRÉ data');
    const result = { ...data, metadata: { fetchedAt: new Date().toISOString(), status: 'available' } };
    cache.set(key, result, ttlSeconds);
    lastKnown.set(key, result);
    return result;
  }).catch(error => {
    const fallback = lastKnown.get(key);
    if (!fallback) throw error;
    return { ...fallback, metadata: { ...fallback.metadata, status: 'stale', error: error.message } };
  }).finally(() => inFlight.delete(key));
  inFlight.set(key, request);
  return request;
}

const freshness = (date, maxAgeMinutes, now = Date.now()) => {
  const ageMinutes = (now - Date.parse(date)) / 60000;
  return { observedAt: date || null, ageMinutes: Number.isFinite(ageMinutes) ? Math.round(ageMinutes) : null,
    status: !Number.isFinite(ageMinutes) ? 'unavailable' : ageMinutes < -5 || ageMinutes > maxAgeMinutes ? 'stale' : 'fresh' };
};

export async function getDataStatus() {
  const national = (await getNationalRecords(1))[0];
  const regional = await getLatestRegionalRecords();
  const regions = Object.fromEntries(RTE_REGIONS.map(code => [code, freshness(regional[code]?.date_heure, 120)]));
  return {
    national: { ...freshness(national?.date_heure, 90), source: 'RTE/ODRÉ eco2mix-national-tr', sync: await getDataMetadata('sync:national') },
    regional: { source: 'RTE/ODRÉ eco2mix-regional-tr', expectedRegions: RTE_REGIONS.length,
      freshRegions: Object.values(regions).filter(region => region.status === 'fresh').length, regions, excluded: ['94 (Corse, système EDF SEI distinct)'], sync: await getDataMetadata('sync:regional') },
  };
}

// ─── Exposed Services ─────────────────────────────────────────

// 1. National real-time (eco2mix-national-tr) - Read from local database
export async function getNationalRealTime(limit = 100) {
  let records = await getNationalRecords(limit);
  if (records.length === 0 && process.env.INGEST_ENABLED !== '0') {
    console.log('[DB] Local national data is empty. Running instant sync...');
    await syncDatabase();
    records = await getNationalRecords(limit);
  }
  return { results: records, metadata: freshness(records[0]?.date_heure, 90) };
}

// RTE official consumption forecasts; production forecasts are not available in this data set.
export async function getNationalForecasts(limit = 96) {
  const n = Math.min(100, Math.max(1, Number(limit) || 96));
  const where = "date_heure >= date'" + new Date().toISOString() + "' and consommation is null and (prevision_j is not null or prevision_j1 is not null)";
  const url = ODRE_BASE + '/eco2mix-national-tr/records?' + new URLSearchParams({ where, order_by: 'date_heure ASC', limit: String(n) });
  const data = await fetchWithCache('national-forecasts-' + n, url, 1800);
  return { ...data, results: data.results.map(r => ({
    ...r, consommation: r.prevision_j ?? r.prevision_j1 ?? null,
    isForecast: true, source: 'RTE/ODRÉ', forecastScope: 'consumption', forecastHorizon: r.prevision_j != null ? 'J' : 'J-1',
  })) };
}

export async function getRegionalRealTime(limit = 100) {
  return { results: await getRegionalRecords(limit) };
}

// 3. Carbon intensity + renewable share (part-enr-intensite-ges-conso-tr)
export async function getCarbonIntensity(limit = 50) {
  const url = `${ODRE_BASE}/part-enr-intensite-ges-conso-tr/records?order_by=date_heure_utc%20DESC&limit=${limit}`;
  return fetchWithCache(`carbon-intensity-${limit}`, url, 300);
}

// The free ODRÉ dataset publishes national historical signals (J-1).
// It is not the current RTE forecast, which requires an authorized API account.
export async function getEcowattSignal() {
  const source = 'https://odre.opendatasoft.com/explore/dataset/nouveau_signal_ecowatt/';
  const unavailable = { results: [], status: 'unavailable', source, scope: 'national', historical: null };
  try {
    const data = await fetchWithCache('ecowatt-history', `${ODRE_BASE}/nouveau_signal_ecowatt/records?order_by=date%20DESC&limit=1`, 1800);
    const latest = data.results?.[0];
    const valid = latest && /^\d{4}-\d{2}-\d{2}$/.test(latest.date) && [0, 1, 2, 3].includes(latest.couleur_du_jour);
    return { ...unavailable, historical: valid ? { date: latest.date, level: latest.couleur_du_jour } : null };
  } catch (error) {
    console.warn('[EcoWatt] Historical source unavailable:', error.message);
    return unavailable;
  }
}

// 6b. Installations with aggregated counts per region/filiere
// The official aggregated registry's puismaxinstallee field is in kW, not MW.
// Grouped responses can report a page-local total_count, so use short-page termination.
export async function fetchInstallationRegistry(request = fetchJson) {
  const pageSize = 100;
  const results = [];
  const seen = new Set();
  for (let offset = 0; offset < 10000; offset += pageSize) {
    const query = new URLSearchParams({
      select: 'coderegion,region,filiere,sum(puismaxinstallee) as puissance_totale,sum(nbinstallations) as nb_installations',
      where: "regime='En service'",
      group_by: 'coderegion,region,filiere', order_by: 'coderegion ASC,region ASC,filiere ASC',
      limit: String(pageSize), offset: String(offset),
    });
    const data = await request(ODRE_BASE + '/registre-national-installation-production-stockage-electricite-agrege/records?' + query);
    if (!Array.isArray(data?.results)) throw new Error('Invalid installations registry response');
    for (const row of data.results) {
      if (!row?.coderegion || !row?.filiere) throw new Error('Invalid installations registry group');
      const key = JSON.stringify([row.coderegion, row.region, row.filiere]);
      if (seen.has(key)) throw new Error('Duplicate installations registry group during pagination');
      seen.add(key);
      const capacityMW = Number.isFinite(row.puissance_totale) && row.puissance_totale >= 0 ? row.puissance_totale / 1000 : null;
      results.push({ ...row, capacityMW, capacityUnit: 'MW' });
    }
    if (data.results.length < pageSize) {
      if (!results.length) throw new Error('Empty installations registry');
      return { results, total_count: results.length };
    }
  }
  throw new Error('Installations registry pagination limit exceeded');
}

export async function getInstallationsByRegion() {
  return fetchWithCache('installations-region', fetchInstallationRegistry, 86400);
}

// 7. Metropoles (eco2mix-metropoles-tr)
export async function getMetropoles(limit = 50) {
  const url = `${ODRE_BASE}/eco2mix-metropoles-tr/records?where=consommation%20is%20not%20null&order_by=date_heure%20DESC&limit=${limit}`;
  return fetchWithCache(`metropoles-${limit}`, url, 300);
}

// 8. RTE substations (postes-electriques-rte)
export async function getSubstations() {
  const url = `${ODRE_BASE}/postes-electriques-rte/records?where=etat%3D'EN%20EXPLOITATION'%20AND%20tension%20IN%20('400kV'%2C'225kV')&limit=100`;
  return fetchWithCache('substations', url, 86400);
}

// 9. Production capacity by filiere (parc-prod-par-filiere)
export async function getProductionCapacity(limit = 20) {
  const url = `${ODRE_BASE}/parc-prod-par-filiere/records?order_by=annee%20DESC&limit=${limit}`;
  return fetchWithCache(`capacity-${limit}`, url, 86400);
}

// Helper: get latest national data point
export async function getLatestNational() {
  const data = await getNationalRealTime(1);
  return data.results?.[0] || null;
}

// Helper: get regional data grouped by region (latest tick) - Read from local database
export async function getLatestRegional() {
  let byRegion = await getLatestRegionalRecords();
  if (Object.keys(byRegion).length === 0 && process.env.INGEST_ENABLED !== '0') {
    console.log('[DB] Local regional data is empty. Running instant sync...');
    await syncDatabase();
    byRegion = await getLatestRegionalRecords();
  }
  return byRegion;
}
