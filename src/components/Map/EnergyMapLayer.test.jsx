import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { AppProvider, useAppContext } from '../../context/AppContext';
import EnergyMapLayer from './EnergyMapLayer';
import { LOCAL_REGIONS } from './mapData';
const { sourceData } = vi.hoisted(() => ({ sourceData: vi.fn() }));

vi.mock('maplibre-gl', () => ({ setWorkerUrl: vi.fn() }));
vi.mock('react-map-gl/maplibre', () => ({
  default: ({ children, onError, onLoad, onClick }) => <div data-testid="map-webgl">
    <button onClick={onLoad}>Load</button>
    <button onClick={() => onError({ target: null, error: new Error('Map initialization failed') })}>Map error</button>
    <button onClick={() => onClick({ features: [{ properties: { code: '11' } }] })}>Select region</button>
    {children}
  </div>,
  Source: ({ children, data }) => { sourceData(data); return children; },
  Layer: () => null,
  NavigationControl: () => null,
  Popup: () => null,
}));
vi.mock('../../hooks/useWeatherData', () => ({ useWeatherData: () => ({ current: null }) }));
vi.mock('./FlowLines', () => ({ default: () => null }));
vi.mock('./PlantMarkers', () => ({ default: () => null }));
vi.mock('./CityMarkers', () => ({ default: () => null }));
vi.mock('./GridOverlay', () => ({ default: () => null }));
vi.mock('./NeighborMarkers', () => ({ default: () => null }));
vi.mock('./WeatherOverlay', () => ({ default: () => null }));
vi.mock('./RegionTooltip', () => ({ default: () => null }));

function Harness() {
  const { selectedRegion, setMapLayer } = useAppContext();
  return <>
    <button onClick={() => setMapLayer('consumption')}>Consumption</button>
    <button onClick={() => setMapLayer('ecowatt')}>Ecowatt layer</button>
    <output>{selectedRegion || 'none'}</output>
    <EnergyMapLayer regionalData={{ '11': { production: 600, consommation: 0 } }} />
  </>;
}

function renderMap(webgl) {
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(webgl ? { getExtension: () => null } : null);
  render(<AppProvider><Harness /></AppProvider>);
}

beforeEach(() => {
  sourceData.mockClear();
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false }));
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('carte avancée et repli 2D', () => {
  it('uses the exact bundled geometry without a second HTTP request in 3D', () => {
    renderMap(true);
    expect(fetch.mock.calls.filter(([url]) => url === '/api/geojson/france-regions')).toHaveLength(0);
    const data = sourceData.mock.calls.at(-1)[0];
    expect(data.features.map(({geometry,properties}) => ({geometry,code:properties.code}))).toEqual(
      LOCAL_REGIONS.features.map(({geometry,properties}) => ({geometry,code:String(properties.code)}))
    );
  });

  it('garde la carte WebGL et la sélection habituelle quand elle se charge', () => {
    renderMap(true);
    const map = screen.getByTestId('map-webgl');
    fireEvent.click(within(map).getByText('Load'));
    fireEvent.click(within(map).getByText('Select region'));
    expect(screen.getByText('11')).toBeInTheDocument();
    expect(screen.queryByTestId('map-fallback')).not.toBeInTheDocument();
  });

  it('rend le SVG sans WebGL et sans géométrie distante, change de couche et sélectionne au clavier', () => {
    renderMap(false);
    const fallback = screen.getByTestId('map-fallback');
    const region = within(fallback).getByRole('button', { name: /Île-de-France : 600 MW/ });
    fireEvent.keyDown(region, { key: 'Enter' });
    expect(region).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByText('11')).toBeInTheDocument();
    expect(within(fallback).getByRole('combobox', { name: 'Région' })).toHaveValue('11');
    fireEvent.click(screen.getByText('Consumption'));
    expect(within(fallback).getByRole('button', { name: /Île-de-France : 0 MW/ })).toBeVisible();
    fireEvent.click(screen.getByText('Ecowatt layer'));
    expect(within(fallback).getByRole('button', { name: /Île-de-France : Donnée indisponible/ })).toBeVisible();
    fireEvent.change(within(fallback).getByRole('combobox', { name: 'Région' }), { target: { value: '94' } });
    expect(screen.getByText('94')).toBeInTheDocument();
    expect(within(fallback).getByText(/hors périmètre des données RTE/)).toBeVisible();
    fireEvent.change(within(fallback).getByRole('combobox', { name: 'Région' }), { target: { value: '' } });
    expect(screen.getByText('none')).toBeInTheDocument();
  });

  it('passe au repli lorsque le constructeur de la carte échoue', () => {
    renderMap(true);
    fireEvent.click(screen.getByText('Map error'));
    expect(screen.getByTestId('map-fallback')).toHaveTextContent('La carte avancée n’a pas pu être chargée.');
  });

  it('passe au repli quand le contexte est perdu après chargement', () => {
    renderMap(true);
    const map = screen.getByTestId('map-webgl');
    fireEvent.click(within(map).getByText('Load'));
    fireEvent(map, new Event('webglcontextlost', { bubbles: false }));
    expect(screen.getByTestId('map-fallback')).toHaveTextContent('contexte graphique perdu');
  });
});
