import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { closeDb, getNationalRecords, insertNationalRecords, insertRegionalRecords } from './db/localDb.js';
import { REGION_CODES } from '../src/utils/energyModel.js';
import request from 'supertest';
import { getLatestRegional, getNationalRealTime, getProductionCapacity } from './services/rteService.js';
import { getWeatherForAllCities, getWeatherHistory } from './services/weatherService.js';
import { simulateEnergy } from '../src/utils/energyModel.js';
import { app } from './index.js';

vi.mock('./services/rteService.js', () => ({
  getNationalRealTime: vi.fn(), getRegionalRealTime: vi.fn(), getCarbonIntensity: vi.fn(), getEcowattSignal: vi.fn(),
  getInstallationsByRegion: vi.fn(), getMetropoles: vi.fn(), getSubstations: vi.fn(), getProductionCapacity: vi.fn(),
  getLatestNational: vi.fn(), getLatestRegional: vi.fn(), getNationalForecasts: vi.fn(), syncDatabase: vi.fn(), getDataStatus: vi.fn(),
}));
vi.mock('./services/weatherService.js', () => ({ getWeatherForAllCities: vi.fn(), getWeatherHistory: vi.fn() }));

const base = {
  date_heure: '2026-09-30T17:45:00Z', consommation: 49793, nucleaire: 31133,
  eolien: 4713, eolien_terrestre: 3757, eolien_offshore: 956, solaire: 291, hydraulique: 6120,
  gaz: 4089, fioul: 913, charbon: 0, bioenergies: 1136, hydraulique_step_turbinage: 1431,
  bioenergies_biomasse: 430, bioenergies_biogaz: 301, bioenergies_dechets: 405,
  ech_physiques: 1404, stockage_batterie: -6, destockage_batterie: 0, pompage: 0, taux_co2: 63,
  ech_comm_angleterre: 1257, ech_comm_espagne: -110, ech_comm_italie: -421, ech_comm_suisse: 1300, ech_comm_allemagne_belgique: 822,
};
const capacities = [{ annee: '2025', parc_eolien: 26000, parc_solaire: 31000, parc_gaz: 13000, parc_fioul: 1000, parc_charbon: 1000, parc_thermique_fossile: 15000 }];
beforeEach(async () => {
  vi.stubEnv('ENERGY_DB_PATH', ':memory:');
  vi.stubEnv('ENERGY_SKIP_LEGACY', '1');
  await insertNationalRecords([base]);
  vi.resetAllMocks();
  getNationalRealTime.mockResolvedValue({ results: [base] });
  getLatestRegional.mockResolvedValue({});
  getProductionCapacity.mockResolvedValue({ results: capacities });
  getWeatherForAllCities.mockRejectedValue(new Error('weather unavailable'));
});
afterAll(async () => {
  await closeDb();
  vi.unstubAllEnvs();
});
describe('narration and simulation API contracts', () => {
  it('passes the requested UTC weather anchor to the source and rejects an ambiguous date', async () => {
    getWeatherHistory.mockResolvedValue({ status: 'available', timezone: 'UTC', hourly: { time: [] } });
    const at = '2026-09-30T12:00:00+02:00';
    const response = await request(app).get('/api/weather/history').query({ at });
    expect(response.status).toBe(200);
    expect(getWeatherHistory).toHaveBeenCalledWith(Date.parse(at));
    expect((await request(app).get('/api/weather/history').query({ at: '2026-09-30T12:00:00' })).status).toBe(400);
    expect(getWeatherHistory).toHaveBeenCalledTimes(1);
  });
  it('narrates measured energy even if weather is unavailable, keeps physical flow', async () => {
    const response = await request(app).get('/api/narration?mode=expert');
    expect(response.status).toBe(200);
    expect(response.body.correlations.exchanges).toMatchObject({ net: 1404, commercialNet: 2848 });
    expect(response.body.correlations.weather.temperature).toBeNull();
    expect(response.body.story).toContain('Import physique net');
  });
  it('uses the exact same pure simulation model as the interface', async () => {
    const options = { windDelta: -100 };
    const response = await request(app).post('/api/simulate').send({ at: base.date_heure, ...options });
    expect(response.status).toBe(200);
    const expected = simulateEnergy(base, options, { regional: {}, temperature: null, capacities });
    expect(response.body.record).toEqual(expected);
    expect(response.body.deltas.eolien).toBe(-4713);
  });
  it('rejects invalid offsets and flags unavailable temperature-dependent scenarios', async () => {
    const invalid = await request(app).post('/api/simulate').send({ at: base.date_heure, windDelta: 1000 });
    expect(invalid.status).toBe(400);
    const temp = await request(app).post('/api/simulate').send({ at: base.date_heure, tempDelta: 4 });
    expect(temp.status).toBe(422);
    expect(temp.body.simulationStatus).toBe('unavailable');
    expect(temp.body.error).toContain('Température');
    expect(temp.body).not.toHaveProperty('deltas');
  });
});

describe('Snapshot UTC et simulation', () => {
  const at = '2026-09-30T12:00:00Z';
  it('renvoie les 24 h précédentes à la milliseconde près, indépendamment du catalogue', async () => {
    const anchor = '2026-08-15T12:00:00Z';
    const record = offset => ({ date_heure: new Date(Date.parse(anchor) + offset).toISOString(), consommation: 42000 });
    const past = Array.from({ length: 96 }, (_, i) => record(-(i + 1) * 900000));
    const recent = Array.from({ length: 48 }, (_, i) => record((i + 1) * 900000));
    await insertNationalRecords([
      record(-86400001), ...past, record(-1), record(0), record(1), ...recent,
      { ...record(-2), isForecast: true },
    ]);
    expect(await getNationalRecords()).not.toContainEqual(past.at(-1));
    const response = await request(app).get('/api/energy/snapshot').query({ at: anchor });
    expect(response.status).toBe(200);
    expect(response.body.data.national).toEqual(record(0));
    expect(response.body.data.nationalHistory).toEqual([record(-1), ...past]);
  });

  it('lit 11 régions à midi, exclut la Corse et la douzième région de 11h45', async () => {
    await insertNationalRecords([{ ...base, date_heure: at }]);
    await insertRegionalRecords([...REGION_CODES.slice(0, 11), '94'].map(code_insee_region => ({
      code_insee_region, date_heure: at, consommation: 100, eolien: 50,
    })).concat({ code_insee_region: '93', date_heure: '2026-09-30T11:45:00Z', consommation: 200 }));
    const response = await request(app).get('/api/energy/snapshot').query({ at: '2026-09-30T14:00:00+02:00' });
    expect(response.status).toBe(200);
    expect(response.body.observedAt).toBe('2026-09-30T12:00:00.000Z');
    expect(response.body.data.national.date_heure).toBe(at);
    expect(Object.keys(response.body.data.regional)).toEqual(REGION_CODES.slice(0, 11));
    expect(response.body.missing).toEqual({ 93: 'no_observation_at_instant' });
    expect(response.body.status.regional).toBe('partial');
    const missing = await request(app).post('/api/simulate').send({ at, activeRegions: ['93'], windDelta: -50 });
    expect(missing.status).toBe(422);
    expect(missing.body.error).toContain('93');
    expect(missing.body).not.toHaveProperty('deltas');
    const valid = await request(app).post('/api/simulate').send({ at, activeRegions: ['11'], windDelta: -50 });
    expect(valid.body.deltas.eolien).toBe(-25);
    expect(valid.body.record.date_heure).toBe(at);
    expect(getNationalRealTime).not.toHaveBeenCalled();
    expect(getLatestRegional).not.toHaveBeenCalled();
  });

  it('distingue les deux 02h30 du changement d’heure', async () => {
    const dates = ['2026-10-25T02:30:00+02:00', '2026-10-25T02:30:00+01:00'];
    await insertNationalRecords(dates.map((date_heure, index) => ({ date_heure, consommation: index + 1 })));
    for (const [index, date] of dates.entries()) {
      const response = await request(app).get('/api/energy/snapshot').query({ at: date });
      expect(response.body.at).toBe(new Date(date).toISOString());
      expect(response.body.data.national.consommation).toBe(index + 1);
    }
  });

  it.each([undefined, null, 0, '2026-02-29T12:00:00Z', '2026-09-30T12:00:00', '2026-09-30T24:00:00Z',
    '2026-09-30T12:00:00+25:00', '2026-09-30T12:00:00.0001Z', [at, at]])('refuse la référence %j', async value => {
    expect((await request(app).get('/api/energy/snapshot').query({ at: value })).status).toBe(400);
    expect((await request(app).post('/api/simulate').send({ at: value })).status).toBe(400);
  });

  it('refuse la substitution par une mesure plus récente et les paramètres invalides', async () => {
    const absent = '2026-09-30T11:45:00Z';
    const response = await request(app).get('/api/energy/snapshot').query({ at: absent });
    expect(response.status).toBe(404);
    expect(response.body.data.national).toBeNull();
    expect(response.body.data.nationalHistory).toEqual([]);
    expect(response.body.observedAt).toBeNull();
    const unavailable = await request(app).post('/api/simulate').send({ at: absent });
    expect(unavailable.status).toBe(422);
    expect(unavailable.body).not.toHaveProperty('deltas');
    expect((await request(app).post('/api/simulate').send({ at: absent, activeRegions: ['94'] })).status).toBe(400);
  });
});

describe('Time Machine UTC replay', () => {
  it('replays an exact bounded UTC window and compares only exact previous-day observations', async () => {
    const at = '2026-10-25T02:00:00Z';
    const rows = [
      { date_heure: '2026-10-23T02:00:00Z', consommation: 700 }, // inclusive boundary
      { date_heure: '2026-10-23T01:45:00Z', consommation: 9999 }, // outside window
      { date_heure: '2026-10-24T00:30:00Z', consommation: 90 },
      { date_heure: '2026-10-24T01:45:00Z', consommation: 88 }, // not the previous-day match for 01:30
      { date_heure: '2026-10-25T02:30:00+02:00', consommation: 100, nature: 'Données consolidées' },
      { date_heure: '2026-10-25T00:45:00Z', consommation: 120, nature: 'Données temps réel' },
      { date_heure: '2026-10-25T01:00:00Z', consommation: 150, nature: 'Données temps réel' },
      { date_heure: '2026-10-25T02:30:00+01:00', consommation: 500, nature: 'Données temps réel' },
      { date_heure: '2026-10-25T01:45:00Z', consommation: 999, isForecast: true },
      { date_heure: '2026-10-25T02:15:00Z', consommation: 9999 }, // beyond anchor
    ];
    await insertNationalRecords(rows);
    const res = await request(app).get('/api/energy/replay').query({ at, hours: 48 });
    expect(res.status).toBe(200);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.body).toMatchObject({ at: '2026-10-25T02:00:00.000Z', from: '2026-10-23T02:00:00.000Z', hours: 48, source: { dataset: null, publishedAt: null } });
    expect(res.body.points.map(p => p.at)).toEqual([
      '2026-10-23T02:00:00.000Z', '2026-10-24T00:30:00.000Z', '2026-10-24T01:45:00.000Z',
      '2026-10-25T00:30:00.000Z', '2026-10-25T00:45:00.000Z', '2026-10-25T01:00:00.000Z', '2026-10-25T01:30:00.000Z',
    ]);
    expect(res.body.points[3]).toMatchObject({ consumptionMW: 100, nature: 'Données consolidées', previousDay: { at: '2026-10-24T00:30:00.000Z', consumptionMW: 90 } });
    expect(res.body.points[6].previousDay).toBeNull();
    expect(res.body.annotation).toMatchObject({ from: '2026-10-25T00:45:00.000Z', at: '2026-10-25T01:00:00.000Z', deltaMW: 30, minutes: 15 });
  });
  it('rejects invalid windows and returns an honest empty replay rather than latest', async () => {
    const at = '2026-01-02T12:00:00Z';
    const empty = await request(app).get('/api/energy/replay').query({ at, hours: 24 });
    expect(empty.status).toBe(200);
    expect(empty.body.points).toEqual([]);
    expect(empty.body.annotation).toBeNull();
    for (const q of [{ at, hours: 10 }, { at, hours: 999999 }, { at: '2026-01-02T12:00:00', hours: 24 }, { hours: 48 }]) {
      expect((await request(app).get('/api/energy/replay').query(q)).status).toBe(400);
    }
  });
});
