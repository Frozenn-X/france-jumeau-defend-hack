// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { corsicaMix, ecoGas, monthlyRenewables } from './observatoryService';
describe('public source contracts', () => {
  it('distinguishes Corsican total mix and never fabricates consumption', () => {
    const result = corsicaMix({ date: '2026-12-30T01:30:00+01:00', statut: 'Estimé', total: 130, filiere_thermique: 0, liaisons: -12 }, Date.parse('2026-12-30T00:45:00Z'));
    expect(result).toMatchObject({ scope: 'Corse (EDF SEI)', total: 130, thermal: 0, exchanges: -12, status: 'fresh', estimate: 'Estimé' });
    expect(result).not.toHaveProperty('consommation');
    expect(corsicaMix({ date: 'invalid' })).toBeNull();
  });
  it('does not make monthly data a current measurement', () => {
    expect(monthlyRenewables({ mois: '2026-11', fc_moyen_eolien: 18.4 }).windCapacity).toBe(18.4);
    expect(monthlyRenewables({ mois: '2026-11' }).solarCapacity).toBeNull();
  });
  it('does not turn unknown gas status green', () => {
    expect(ecoGas({ gas_day: '2027-01-03', color: 'unknown' }).color).toBeNull();
    expect(ecoGas({ gas_day: '2027-01-03', color: 'Green' }).color).toBe('Vert');
  });
});
