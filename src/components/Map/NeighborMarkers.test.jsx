import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import NeighborMarkers from './NeighborMarkers';

vi.mock('react-map-gl/maplibre', () => ({ Marker: ({ children }) => children, Popup: ({ children }) => children }));
afterEach(cleanup);
const first = { date_heure: '2026-12-30T12:00:00Z', ech_comm_angleterre: 1000, ech_comm_espagne: 0 };

describe('3D neighbor data and controls', () => {
  it('updates popup flow and timestamp at the same time, distinguishes zero from absent', () => {
    const { rerender } = render(<NeighborMarkers nationalData={[first]} />);
    expect(screen.getByTestId('neighbor-marker-espagne')).toHaveTextContent('0 MW');
    expect(screen.getByTestId('neighbor-marker-suisse')).toHaveTextContent('Indisponible');
    const marker = screen.getByRole('button', { name: /Royaume-Uni.*Import.*1\s?000 MW/ });
    fireEvent.click(marker);
    expect(within(screen.getByTestId('neighbor-popup')).getByText(/Import 1\s?000 MW/)).toBeVisible();
    const next = { ...first, date_heure: '2026-12-30T12:15:00Z', ech_comm_angleterre: -2000 };
    rerender(<NeighborMarkers nationalData={[next]} />);
    const popup = within(screen.getByTestId('neighbor-popup'));
    expect(popup.getByText(/Export 2\s?000 MW/)).toBeVisible();
    expect(popup.getByText(/13:15/)).toBeVisible();
    expect(popup.queryByText(/Import 1\s?000 MW/)).toBeNull();
    fireEvent.keyDown(screen.getByRole('button', { name: /Royaume-Uni.*Export.*2\s?000 MW/ }), { key: 'Escape' });
    expect(screen.queryByTestId('neighbor-popup')).toBeNull();
  });
  it('never displays commercial values for a forecast', () => {
    render(<NeighborMarkers nationalData={[{ ...first, isForecast: true }]} />);
    expect(screen.queryByRole('button')).toBeNull();
  });
});
