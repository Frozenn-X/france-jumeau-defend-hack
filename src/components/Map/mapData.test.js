import { describe, expect, it, vi } from 'vitest';
import { enrichRegions, LOCAL_REGIONS, UNAVAILABLE_COLOR, regionColor, regionValue, mapLibreFillColor, supportsWebGL2 } from './mapData';

const example = { thermique: 0, nucleaire: 400, eolien: 100, solaire: 100, hydraulique: 0, bioenergies: 0, consommation: 350 };
const featureByCode = (data, code) => data.features.find(feature => feature.properties.code === code).properties;

describe('cartographie régionale commune', () => {
  it('conserve les 13 contours même sans données régionales', () => {
    const data = enrichRegions(LOCAL_REGIONS);
    expect(data.features).toHaveLength(13);
    const corsica = featureByCode(data, '94');
    for (const layer of ['production', 'consumption', 'co2', 'ecowatt']) {
      expect(regionValue(layer, corsica)).toBe('Donnée indisponible');
      expect(regionColor(layer, corsica)).toBe(UNAVAILABLE_COLOR);
    }
  });

  it('sépare zéro mesuré, absence de données et estimation carbone', () => {
    const result = enrichRegions(LOCAL_REGIONS, { '11': example, '24': { ...example, consommation: 0 }, '27': { consommation: 50 } });
    expect(featureByCode(result, '11')).toMatchObject({ production: 600, consommation: 350, co2: 6 });
    expect(regionValue('consumption', featureByCode(result, '24'))).toBe('0 MW');
    expect(featureByCode(result, '27')).toMatchObject({ production: null, consommation: 50, co2: null });
    expect(regionColor('production', featureByCode(result, '27'))).toBe(UNAVAILABLE_COLOR);
    expect(mapLibreFillColor('production')).toEqual(expect.arrayContaining([UNAVAILABLE_COLOR]));
  });

  it('ne convertit pas un Ecowatt historique ou partiel en vert', () => {
    const historical = { code_region: '11', matin: 1, apres_midi: 1, soir: 1, isCurrent: false };
    const current = { ...historical, code_region: '24', isCurrent: true, apres_midi: 3 };
    const partial = { ...current, code_region: '27', matin: null };
    const result = enrichRegions(LOCAL_REGIONS, {}, [historical, current, partial]);
    expect(featureByCode(result, '11').ecowattValue).toBeNull();
    expect(featureByCode(result, '24').ecowattValue).toBe(3);
    expect(featureByCode(result, '27').ecowattValue).toBeNull();
    expect(regionValue('ecowatt', featureByCode(result, '24'))).toBe('Alerte');
  });

  it('détecte proprement WebGL2 absent ou refusé', () => {
    const spy = vi.spyOn(HTMLCanvasElement.prototype, 'getContext');
    spy.mockReturnValue(null);
    expect(supportsWebGL2()).toBe(false);
    spy.mockImplementation(() => { throw new Error('WebGL disabled'); });
    expect(supportsWebGL2()).toBe(false);
    const loseContext = vi.fn();
    spy.mockReturnValue({ getExtension: () => ({ loseContext }) });
    expect(supportsWebGL2()).toBe(true);
    expect(loseContext).toHaveBeenCalledOnce();
    spy.mockRestore();
  });
});
