import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, fireEvent, screen } from '@testing-library/react';
import { AppProvider, useAppContext } from '../../context/AppContext';
import DataDetailModal from './DataDetailModal';
import CapacityPanel from './CapacityPanel';

vi.mock('@tanstack/react-query', () => ({ useQuery: () => ({ data: [{ annee: '2025', parc_hydraulique: 25746.69432, parc_nucleaire: 62990 }], isLoading: false }) }));
afterEach(cleanup);

function DetailHarness({ detail }) {
  const { setDetailedItem } = useAppContext();
  return <><button onClick={() => setDetailedItem(detail)}>Open</button><DataDetailModal /></>;
}

describe('verified figures in the rendered panels', () => {
  it('shows derived actual production for a raw region record', () => {
    render(<AppProvider><DetailHarness detail={{ type: 'region', name: 'Normandie', data: { thermique: 32, nucleaire: 7179, eolien: 1719, solaire: 0, hydraulique: 13, bioenergies: 59, consommation: 2868 } }} /></AppProvider>);
    fireEvent.click(screen.getByText('Open'));
    expect(screen.getByText(/9\s?002 MW/u)).toBeVisible();
  });
  it('does not crash when opening an aggregated plant marker', () => {
    render(<AppProvider><DetailHarness detail={{ type: 'plant', name: 'Eolien', data: { isNuclear: false, filiere: 'Eolien', region: 'Normandie', capacityMW: 2173.651, count: 131 } }} /></AppProvider>);
    fireEvent.click(screen.getByText('Open'));
    expect(screen.getByText(/2.173,65 MW/u)).toBeVisible();
    expect(screen.getByText('131 sites')).toBeVisible();
  });
  it('uses year-labelled official total hydro capacity and hides forecast generation', () => {
    render(<CapacityPanel nationalData={[{ isForecast: true, consommation: 57000 }]} />);
    expect(screen.getByText(/Parc RTE\/ODRÉ : 2025/)).toBeVisible();
    expect(screen.getByText(/25.746,69 MW/u)).toBeVisible();
    expect(screen.getAllByText('Indisponible').length).toBeGreaterThan(0);
  });
});
