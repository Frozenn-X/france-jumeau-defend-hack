import { describe, expect, it } from 'vitest';
import { numericMeasurement, regionalProduction, installedCapacityMW, completeSum } from './regionalMeasurements';

describe('energy measurement contracts', () => {
  it('normalizes numeric strings, but never converts missing values into zero', () => {
    expect(numericMeasurement('0')).toBe(0);
    expect(numericMeasurement('-3,25')).toBe(-3.25);
    for (const value of [null, undefined, ' ', 'ND', NaN, Infinity, false]) expect(numericMeasurement(value)).toBeNull();
    expect(completeSum([0, null])).toBeNull();
  });
  it('computes the actual raw Normandie production and rejects partial totals', () => {
    const observation = { thermique: 32, nucleaire: 7179, eolien: 1719, solaire: 0, hydraulique: 13, bioenergies: 59 };
    expect(regionalProduction(observation)).toBe(9002);
    expect(regionalProduction({ ...observation, thermique: null })).toBeNull();
    expect(regionalProduction(Object.fromEntries(Object.keys(observation).map(key => [key, '0'])))).toBe(0);
  });
  it('preserves MW contract and handles historical kW responses by declared field, not magnitude', () => {
    expect(installedCapacityMW({ capacityMW: 12260, puissance_totale: 12260000 })).toBe(12260);
    expect(installedCapacityMW({ puissance_totale: 500 })).toBe(0.5);
    expect(installedCapacityMW({ puissance_totale: 0 })).toBe(0);
    expect(installedCapacityMW({ capacityMW: null, puissance_totale: 500 })).toBeNull();
  });
});
