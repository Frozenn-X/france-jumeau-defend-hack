import NodeCache from 'node-cache';
import { fetchJson } from './http.js';

const cache = new NodeCache();
const BASE_URL = 'https://api.open-meteo.com/v1/forecast';
// One representative point per continental administrative region, plus Corsica for the map.
// This is an equal-point indicator, not a population-/capacity-weighted national estimate.
const CITIES = [
  { name: 'Paris', lat: 48.85, lon: 2.35, region: '11' },
  { name: 'Orléans', lat: 47.90, lon: 1.91, region: '24' },
  { name: 'Dijon', lat: 47.32, lon: 5.04, region: '27' },
  { name: 'Rouen', lat: 49.44, lon: 1.10, region: '28' },
  { name: 'Lille', lat: 50.63, lon: 3.07, region: '32' },
  { name: 'Strasbourg', lat: 48.58, lon: 7.75, region: '44' },
  { name: 'Nantes', lat: 47.22, lon: -1.55, region: '52' },
  { name: 'Rennes', lat: 48.11, lon: -1.68, region: '53' },
  { name: 'Bordeaux', lat: 44.84, lon: -0.58, region: '75' },
  { name: 'Toulouse', lat: 43.60, lon: 1.44, region: '76' },
  { name: 'Lyon', lat: 45.75, lon: 4.85, region: '84' },
  { name: 'Marseille', lat: 43.30, lon: 5.37, region: '93' },
  { name: 'Ajaccio', lat: 41.92, lon: 8.74, region: '94' },
];
const MAINLAND = CITIES.filter(city => city.region !== '94');
const SUMMARY = 'Moyenne arithmétique non pondérée de 12 points, un par région continentale (modèle Open-Meteo)';
const HOURLY_FIELDS = ['temperature_2m', 'wind_speed_10m', 'wind_speed_100m', 'shortwave_radiation_instant', 'cloud_cover'];
const currentFields = ['temperature_2m', 'wind_speed_10m', 'wind_direction_10m', 'cloud_cover', 'weather_code'];
const value = x => Number.isFinite(x) ? x : null;

export function getCities() { return CITIES; }

function utcIso(seconds) {
  return Number.isFinite(seconds) ? new Date(seconds * 1000).toISOString() : null;
}

function normalizeResponse(raw, cities) {
  // Open-Meteo returns responses in the order of requested locations. A short list
  // cannot safely be assigned to regional points, so fail rather than shift cities.
  const list = Array.isArray(raw) ? raw : [raw];
  if (list.length !== cities.length || list.some(item => item?.error)) throw new Error('Réponse météo : couverture des points incohérente');
  return cities.map((city, i) => {
    const item = list[i] || {};
    return {
      ...city,
      current: item.current && { ...item.current, time: utcIso(item.current.time) },
      hourly: item.hourly && { ...item.hourly, time: (item.hourly.time || []).map(utcIso) },
      hourly_units: item.hourly_units || null,
    };
  });
}

export function completeMean(values, expected = MAINLAND.length) {
  if (values.length !== expected || !values.every(Number.isFinite)) return null;
  return Math.round(values.reduce((a, b) => a + b, 0) * 10 / expected) / 10;
}

function weatherUrl(cities, params) {
  return `${BASE_URL}?${new URLSearchParams({
    latitude: cities.map(c => c.lat).join(','), longitude: cities.map(c => c.lon).join(','),
    timezone: 'GMT', timeformat: 'unixtime', temperature_unit: 'celsius', wind_speed_unit: 'kmh', ...params,
  })}`;
}

export function summarizeCurrent(result) {
  const mainland = result.filter(city => city.region !== '94');
  const timestamps = mainland.map(city => city.current?.time);
  const aligned = mainland.length === MAINLAND.length && timestamps.every(time => time && time === timestamps[0]);
  const aggregate = field => aligned ? completeMean(mainland.map(c => c.current?.[field])) : null;
  const temperature = aggregate('temperature_2m');
  const windSpeed = aggregate('wind_speed_10m');
  const cloudCover = aggregate('cloud_cover');
  const aggregated = {
    temperature, windSpeed, cloudCover,
    timestamp: aligned ? timestamps[0] : null,
    complete: aligned && [temperature, windSpeed, cloudCover].every(Number.isFinite),
    points: mainland.length, expectedPoints: MAINLAND.length, scope: SUMMARY,
  };
  const byRegion = {};
  for (const city of result) {
    const current = city.current;
    if (!current?.time || ![current.temperature_2m, current.wind_speed_10m, current.cloud_cover].every(Number.isFinite)) continue;
    const observed = Date.parse(current.time);
    // Hourly instantaneous radiation is a model value; keep its actual timestamp.
    const index = city.hourly?.time?.findIndex(time => Date.parse(time) === Math.floor(observed / 3600000) * 3600000) ?? -1;
    byRegion[city.region] = {
      temperature: value(current.temperature_2m), windSpeed: value(current.wind_speed_10m),
      cloudCover: value(current.cloud_cover), solarRadiation: index >= 0 ? value(city.hourly?.shortwave_radiation_instant?.[index]) : null,
      solarRadiationTimestamp: index >= 0 ? city.hourly.time[index] : null,
      point: city.name, timestamp: current.time, source: 'Open-Meteo (modèle local)',
    };
  }
  return { cities: result, aggregated, byRegion, timestamp: new Date().toISOString() };
}

export async function getWeatherForAllCities() {
  const cached = cache.get('weather-all');
  if (cached) return cached;
  const url = weatherUrl(CITIES, { current: currentFields.join(','), hourly: HOURLY_FIELDS.join(','), forecast_days: '2' });
  const rawData = await fetchJson(url);
  const result = summarizeCurrent(normalizeResponse(rawData, CITIES));
  cache.set('weather-all', result, 900);
  return result;
}

export function summarizeHistory(cities) {
  const timeSet = new Set(cities.flatMap(city => (city.hourly?.time || []).filter(Boolean)));
  const time = [...timeSet].sort();
  const lookup = cities.map(city => new Map((city.hourly?.time || []).map((stamp, i) => [stamp, i])));
  const hourly = { time };
  for (const field of HOURLY_FIELDS) hourly[field] = time.map(stamp => completeMean(cities.map((city, i) => city.hourly?.[field]?.[lookup[i].get(stamp)])));
  return { hourly, source: 'Open-Meteo (modèle)', scope: SUMMARY, points: cities.length, expectedPoints: MAINLAND.length, timezone: 'UTC', timestamp: new Date().toISOString() };
}

export async function getWeatherHistory(at = Date.now(), { now = Date.now(), request = fetchJson } = {}) {
  const day = 86400000;
  const hour = 3600000;
  if (!Number.isFinite(at) || at > now) throw new RangeError('Instant météo invalide');
  const start = at - day;
  // The documented forecast endpoint covers at most 92 past UTC days.
  // Do not silently substitute recent weather for an older selected observation.
  if (start < Math.floor(now / day) * day - 92 * day) {
    return { status: 'unavailable', reason: 'weather_history_outside_provider_window', hourly: { time: [] }, timezone: 'UTC' };
  }
  const startDate = new Date(start).toISOString().slice(0, 10);
  const endDate = new Date(at).toISOString().slice(0, 10);
  const key = `weather-history:${startDate}:${endDate}`;
  let result = cache.get(key);
  if (!result) {
    const url = weatherUrl(MAINLAND, { hourly: HOURLY_FIELDS.join(','), start_date: startDate, end_date: endDate });
    const data = await request(url);
    result = summarizeHistory(normalizeResponse(data, MAINLAND));
    cache.set(key, result, 900);
  }
  const indices = result.hourly.time.flatMap((stamp, i) => {
    const time = Date.parse(stamp);
    return time >= start && time <= at ? [i] : [];
  });
  const hourly = Object.fromEntries(Object.entries(result.hourly).map(([field, series]) => [field, indices.map(i => series[i])]));
  const expectedHours = Math.max(0, Math.floor(at / hour) - Math.ceil(start / hour) + 1);
  const receivedHours = hourly.time.length;
  return { ...result, hourly, status: receivedHours === expectedHours ? 'available' : receivedHours ? 'partial' : 'unavailable',
    requested: { startAt: new Date(start).toISOString(), endAt: new Date(at).toISOString(), expectedHours, receivedHours } };
}
