import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import { describe, expect, it, afterEach } from 'vitest';
import { PredictiveTwinView } from './PredictiveTwin.jsx';

afterEach(cleanup);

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
  it('labels rejected candidate separately from the actually shown reference and hides its interval coverage from the displayed chart quality', () => {
    const data={...record,metrics:{...record.metrics,demand:{model:'daily-naive',display:{kind:'reference',model:'daily-naive',maeMw:3353},validation:{status:'rejected',model:'daily-naive'},evaluation:{model:'daily-naive',status:'available',maeMw:3465,persistenceMaeMw:4622,seasonalNaiveMaeMw:3353,intervalCoverage:90.6,origins:12,sampleCount:1152}}}};
    render(<PredictiveTwinView data={data}/>);
    expect(screen.getByText('Erreur de la référence affichée')).toBeInTheDocument();
    expect(screen.getByText(/Candidat rejeté/)).toBeInTheDocument();
    expect(screen.queryByText(/Couverture P10[–-]P90 mesurée/)).not.toBeInTheDocument();
    expect(screen.getByText(/Référence brute affichée/)).toBeInTheDocument();
  });
  it('preserves actual official points and reports coverage even without a local estimate', () => {
    const data={...record,points:[{...record.points[0],demand:{predictedMw:null}}]};
    render(<PredictiveTwinView data={data}/>);
    expect(screen.getByText(new RegExp('Projection locale : 0/1'))).toBeInTheDocument();
    expect(screen.getByText(new RegExp('Prévision RTE : 1/1'))).toBeInTheDocument();
    expect(screen.getByRole('img')).toBeInTheDocument();
    expect(screen.getByText(/Aucune projection disponible/)).toBeInTheDocument();
  });
  it('does not chart unavailable or stale data', () => {
    render(<PredictiveTwinView data={{ status: 'unavailable', reason: 'stale_observations' }} />);
    expect(screen.getByText(/dernière mesure est trop ancienne/)).toBeInTheDocument();
    expect(screen.queryByRole('img')).not.toBeInTheDocument();
  });
});
