import { render, screen, fireEvent } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { PredictiveTwinView } from './PredictiveTwin.jsx';

const record = {
  status: 'available', anchorAt: '2026-12-31T12:00:00Z', generatedAt: '2026-12-31T12:05:00Z',
  metrics: {
    demand: { model: 'persistence', validation: { status: 'insufficient' }, evaluation: { status: 'insufficient' } },
    wind: { model: 'weekly-median', validation: { status: 'calibrated' }, evaluation: { status: 'available', maeMw: 50, persistenceMaeMw: 200, intervalCoverage: 75.4, origins: 10 } },
    solar: { model: null, validation: { status: 'insufficient' }, evaluation: { status: 'insufficient' } }
  },
  official: { status: 'available', fetchedAt: '2026-12-31T12:00:00Z' },
  points: [{
    at: '2026-12-31T12:30:00Z', period: 'future', officialDemandMw: 41000,
    demand: { predictedMw: 40000, p10Mw: null, p50Mw: null, p90Mw: null },
    wind: { predictedMw: 600, p10Mw: 500, p50Mw: 600, p90Mw: 700 },
    solar: { predictedMw: null, p10Mw: null, p50Mw: null, p90Mw: null }
  }]
};
describe('Predictive Twin experience', () => {
  it('distinguishes official demand from an unvalidated model and changes view by metric', () => {
    render(<PredictiveTwinView data={record} />);
    expect(screen.getByText('RTE : consommation uniquement')).toBeInTheDocument();
    expect(screen.getByText(/Projection non validée/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Éolien' }));
    expect(screen.getByText(/75,4/)).toBeInTheDocument();
    expect(screen.getByText('P10–P90')).toBeInTheDocument();
    expect(screen.queryByText('RTE : consommation uniquement')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Solaire' }));
    expect(screen.getByText(/Aucune projection disponible/)).toBeInTheDocument();
  });
  it('does not chart unavailable or stale data', () => {
    render(<PredictiveTwinView data={{ status: 'unavailable', reason: 'stale_observations' }} />);
    expect(screen.getByText(/dernière mesure est trop ancienne/)).toBeInTheDocument();
    expect(screen.queryByRole('img')).not.toBeInTheDocument();
  });
});
