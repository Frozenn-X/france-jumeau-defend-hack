import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import ObservationStatus from './ObservationStatus';
const at = '2026-12-31T17:30:00.000Z';
const base = { mode: 'pedagogical', at, forecasting: false, prediction: null, baseRecord: { date_heure: at }, regional: {}, missing: { '11': 'missing' }, regionalTotal: 12, nationalStatus: 'fresh', isLoading: false, hasError: false };
afterEach(cleanup);
describe('exact observation status', () => {
  it('distinguishes a selected timestamp under loading or source error from an observation', () => {
    const { rerender } = render(<ObservationStatus {...base} baseRecord={null} isLoading compact />);
    expect(screen.getByRole('status')).toHaveTextContent('Instant sélectionné');
    expect(screen.getByRole('status')).toHaveTextContent('Chargement des données');
    expect(screen.getByRole('status')).not.toHaveTextContent('/12 régions');
    rerender(<ObservationStatus {...base} baseRecord={null} hasError compact />);
    expect(screen.getByRole('status')).toHaveTextContent('Source indisponible');
    expect(screen.getByRole('status')).not.toHaveTextContent('Observation RTE');
  });
  it('does not present a consumption forecast as regional measurements', () => {
    render(<ObservationStatus {...base} baseRecord={null} forecasting prediction={{ date_heure: at }} compact />);
    expect(screen.getByRole('status')).toHaveTextContent('Prévision RTE');
    expect(screen.getByRole('status')).toHaveTextContent('Prévision de consommation');
    expect(screen.getByRole('status')).not.toHaveTextContent('/12 régions');
  });
  it('identifies simulation reference and unsimulated regional map', () => {
    render(<ObservationStatus {...base} mode="simulation" compact />);
    expect(screen.getByRole('status')).toHaveTextContent('Référence RTE (simulation)');
    expect(screen.getByRole('status')).toHaveTextContent('0/12 régions RTE au même instant');
    expect(screen.getByRole('status')).toHaveTextContent('observations non simulées');
    expect(screen.getByRole('status').querySelector('time')).toHaveAttribute('datetime', at);
  });
  it('keeps the existing desktop detailed missing region codes', () => {
    render(<ObservationStatus {...base} />);
    expect(screen.getByRole('status')).toHaveTextContent('Mesure absente pour 11');
    expect(screen.queryByTestId('mobile-observation-status')).not.toBeInTheDocument();
  });
});
