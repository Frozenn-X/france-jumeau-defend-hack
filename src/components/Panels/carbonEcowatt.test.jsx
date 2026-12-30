import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, fireEvent } from '@testing-library/react';
import EcowattBadge from './EcowattBadge';
import CarbonGauge from './CarbonGauge';
import { normalizeCarbonResponse } from '../../hooks/useCarbonData';

const stub = vi.hoisted(() => ({ selectedRegion: null, historical: { date: '2022-08-30', level: 1 } }));
vi.mock('../../context/AppContext', () => ({ useAppContext: () => ({ selectedRegion: stub.selectedRegion }) }));
vi.mock('../../hooks/useEcowatt', () => ({ useEcowatt: () => ({ data: { historical: stub.historical }, isLoading: false }) }));
afterEach(() => { cleanup(); stub.selectedRegion = null; });
const now = Date.parse('2026-12-30T20:00:00Z');
const fresh = { date_heure_utc: '2026-12-30T16:00:00Z', intensite_emissions_conso: 0, part_enr_conso: 35 };

describe('Carbon contract and EcoWatt official widget', () => {
  it('accepts H-4 and numeric zero, rejects archived values and failed refresh', () => {
    const payload = { results: [fresh], metadata: { status: 'fresh' } };
    expect(normalizeCarbonResponse(payload, now)).toMatchObject({ sourceStatus: 'fresh', intensite_emissions_conso: 0 });
    expect(normalizeCarbonResponse(payload, now + 121 * 60000)).toMatchObject({ sourceStatus: 'stale', intensite_emissions_conso: null });
    expect(normalizeCarbonResponse(payload, now, true)).toMatchObject({ sourceStatus: 'stale', intensite_emissions_conso: null });
    const old = { ...fresh, date_heure_utc: '2022-05-15T22:00:00Z' };
    expect(normalizeCarbonResponse({ results: [old], metadata: { status: 'available', fetchedAt: new Date(now).toISOString() } }, now)).toMatchObject({ sourceStatus: 'stale', intensite_emissions_conso: null });
  });
  it('does not render a stale gauge number', () => {
    render(<CarbonGauge carbonData={{ ...fresh, sourceStatus: 'stale', intensite_emissions_conso: 77 }} />);
    expect(screen.queryByText('77')).not.toBeInTheDocument();
    expect(screen.getByText('Donnée ancienne indisponible en direct')).toBeVisible();
  });
  it('does not load third-party widget until the user chooses, and never shows history as current', () => {
    const { container } = render(<EcowattBadge />);
    expect(container.querySelector('iframe')).toBeNull();
    expect(screen.getByText(/Ce n’est pas une consigne actuelle/)).toBeVisible();
    expect(screen.getByRole('link', { name: /signal officiel actuel/i })).toHaveAttribute('href', 'https://www.monecowatt.fr/');
    fireEvent.click(screen.getByRole('button', { name: /charger le widget officiel/i }));
    const frame = container.querySelector('iframe');
    expect(frame).toHaveAttribute('src', 'https://www.monecowatt.fr/widget-home/');
    expect(frame).toHaveAttribute('title', 'Widget officiel EcoWatt (RTE / ADEME)');
    expect(frame).toHaveAttribute('referrerpolicy', 'no-referrer');
    expect(screen.getByRole('link', { name: /signal officiel actuel/i })).toBeVisible();
    expect(screen.getByText(/Signal actuel indisponible/)).toBeVisible();
  });
  it('never embeds national widget or national history for Corsica', () => {
    stub.selectedRegion = '94';
    const { container } = render(<EcowattBadge />);
    expect(container.querySelector('iframe')).toBeNull();
    expect(screen.queryByRole('button', { name: /charger le widget officiel/i })).not.toBeInTheDocument();
    expect(screen.queryByText(/Historique national/)).not.toBeInTheDocument();
    expect(screen.getByText('eCorsicaWatt')).toBeVisible();
  });
});
