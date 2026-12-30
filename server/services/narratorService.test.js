import { describe, expect, it } from 'vitest';
import { computeCorrelations } from './correlationService.js';
import { generateNarration, generateStoryChain } from './narratorService.js';

// Snapshot from the tracked RTE éCO2mix JSON (2026-09-30 17:45 UTC), not invented values.
const actual = {
  date_heure: '2026-09-30T17:45:00+00:00', consommation: 49793, nucleaire: 31133,
  eolien: 4713, solaire: 291, hydraulique: 6120, gaz: 4089, fioul: 913, charbon: 0,
  bioenergies: 1136, hydraulique_step_turbinage: 1431, bioenergies_biomasse: 430,
  bioenergies_biogaz: 301, bioenergies_dechets: 405, ech_physiques: 1404,
  ech_comm_angleterre: 1257, ech_comm_espagne: -110, ech_comm_italie: -421,
  ech_comm_suisse: 1300, ech_comm_allemagne_belgique: 822, taux_co2: 63,
};

describe('truthful narrator', () => {
  it('uses physical exchanges and labels estimated renewable production rather than consumption', () => {
    const c = computeCorrelations(actual);
    expect(c.production.total).toBe(48395);
    expect(c.production.renewable).toBe(10626.5);
    expect(c.exchanges).toMatchObject({ net: 1404, commercialNet: 2848, isExporting: false });
    const narration = generateNarration(c, 'expert').map(item => item.text).join(' ');
    expect(narration).toContain('Part renouvelable estimée dans la production');
    expect(narration).toContain("Ce n'est pas la couverture de consommation");
    expect(narration).toContain('Solde commercial');
    expect(generateStoryChain(c)).toContain('Import physique net');
    expect(narration).not.toContain('variation mesurée');
  });
  it('computes wind change against a real earlier timestamp and does not infer a future cause', () => {
    const earlier = { ...actual, date_heure: '2026-09-30T17:30:00Z', eolien: 5000 };
    const c = computeCorrelations({ results: [actual, earlier] });
    expect(c.changes).toMatchObject({ windPercent: -5.7, elapsedMinutes: 15 });
    expect(generateNarration(c).map(item => item.text).join(' ')).toContain('variation mesurée -5,7 % sur 15 min');
  });
  it('avoids zero and weather fiction for partial, unavailable and misaligned data', () => {
    const c = computeCorrelations({ results: [{ ...actual, eolien: null, ech_physiques: null }] }, { aggregated: { temperature: 2, timestamp: '2026-12-30T17:45:00Z', complete: true } });
    expect(c.production.total).toBeNull();
    expect(c.production.mix.eolien).toBeNull();
    expect(c.exchanges.net).toBeNull();
    expect(c.weather.temperature).toBeNull();
    expect(generateStoryChain(c)).not.toContain('Import physique');
    expect(generateNarration(c).map(item => item.text).join(' ')).not.toMatch(/irradiation|chauffage/);
  });
  it('labels simulated, forecast and unavailable snapshots rather than showing live', () => {
    const c = computeCorrelations({ ...actual, dataKind: 'SIMULATED', simulationStatus: 'ok', grid_stress: 100 });
    expect(generateStoryChain(c)).toContain('Simulation');
    expect(generateNarration(c)[0].text).toContain('déficit');
    const forecast = computeCorrelations({ ...actual, isForecast: true });
    expect(generateStoryChain(forecast)).toContain('Prévision de consommation RTE');
    expect(forecast.production.total).toBeNull();
    expect(forecast.carbon.intensity).toBeNull();
    const unavailable = computeCorrelations({ dataKind: 'SIMULATED', simulationStatus: 'unavailable' });
    expect(generateStoryChain(unavailable)).toContain('Simulation indisponible');
  });
});
