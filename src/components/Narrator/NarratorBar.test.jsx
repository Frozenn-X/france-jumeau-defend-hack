import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import NarratorBar from './NarratorBar.jsx';
vi.mock('../../context/AppContext', () => ({ useAppContext: () => ({ mode: 'expert' }) }));
vi.mock('../../hooks/useWeatherData', () => ({ useWeatherData: () => ({ current: null }) }));
describe('narrator UI displays the selected snapshot', () => {
  it('uses the selected historical date and physical exchange, then switches to explicitly named forecast', () => {
    const record = { date_heure: '2026-09-30T17:45:00Z', consommation: 42, ech_physiques: -3, taux_co2: 0 };
    const view = render(<NarratorBar nationalData={[record]} />);
    expect(screen.getByText(/RTE · 30\/09.*Consommation : 42 MW.*Export physique net : 3 MW.*CO₂ production : 0/)).toBeInTheDocument();
    view.rerender(<NarratorBar nationalData={[{ ...record, isForecast: true, consommation: 45 }]} />);
    expect(screen.getAllByText(/Prévision de consommation RTE : 45 MW/).length).toBeGreaterThan(0);
    expect(screen.queryByText(/Export physique net/)).not.toBeInTheDocument();
  });
});
