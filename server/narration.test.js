import { beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import { getLatestRegional, getNationalRealTime, getProductionCapacity } from './services/rteService.js';
import { getWeatherForAllCities } from './services/weatherService.js';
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
beforeEach(() => {
  vi.resetAllMocks();
  getNationalRealTime.mockResolvedValue({ results: [base] });
  getLatestRegional.mockResolvedValue({});
  getProductionCapacity.mockResolvedValue({ results: capacities });
  getWeatherForAllCities.mockRejectedValue(new Error('weather unavailable'));
});
describe('narration and simulation API contracts', () => {
  it('narrates measured energy even if weather is unavailable, keeps physical flow', async () => {
    const response = await request(app).get('/api/narration?mode=expert');
    expect(response.status).toBe(200);
    expect(response.body.correlations.exchanges).toMatchObject({ net: 1404, commercialNet: 2848 });
    expect(response.body.correlations.weather.temperature).toBeNull();
    expect(response.body.story).toContain('Import physique net');
  });
  it('uses the exact same pure simulation model as the interface', async () => {
    const options = { windDelta: -100 };
    const response = await request(app).post('/api/simulate').send(options);
    expect(response.status).toBe(200);
    const expected = simulateEnergy(base, options, { regional: {}, temperature: null, capacities });
    expect(response.body.record).toEqual(expected);
    expect(response.body.deltas.eolien).toBe(-4713);
  });
  it('rejects invalid offsets and flags unavailable temperature-dependent scenarios', async () => {
    const invalid = await request(app).post('/api/simulate').send({ windDelta: 1000 });
    expect(invalid.status).toBe(400);
    const temp = await request(app).post('/api/simulate').send({ tempDelta: 4 });
    expect(temp.status).toBe(200);
    expect(temp.body.record.simulationStatus).toBe('unavailable');
    expect(temp.body.simulated.consommation).toBeNull();
  });
});
