import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import KPIBar from './KPIBar';
import ExchangePanel from './ExchangePanel';
import EnergyFlowSankey from './EnergyFlowSankey';
import EnergyMixDonut from './EnergyMixDonut';
import { productionMW, renewableMW, physicalBalanceMW } from '../../utils/energyModel.js';

// Observation éCO2mix RTE nationale, 30/09/2026 17:45 UTC, issue de l'historique du dépôt.
const raw = {
  date_heure: '2026-09-30T17:45:00Z', consommation: 49793, nucleaire: 31133,
  eolien: 4713, solaire: 291, hydraulique: 6120, hydraulique_step_turbinage: 1431,
  gaz: 4089, fioul: 913, charbon: 0, bioenergies: 1136,
  bioenergies_biomasse: 430, bioenergies_biogaz: 301, bioenergies_dechets: 405,
  ech_physiques: 1404, ech_comm_angleterre: 1257, ech_comm_espagne: -110,
  ech_comm_italie: -421, ech_comm_suisse: 1300, ech_comm_allemagne_belgique: 822,
  pompage: 0, stockage_batterie: -6, destockage_batterie: 0, taux_co2: 63,
};
const stubs = vi.hoisted(() => ({ national: [], mode: 'expert', simulation: { importOverrides: {} }, setSimulation: vi.fn() }));
vi.mock('../../hooks/useEnergyData', () => ({ useEnergyData: () => ({ national: stubs.national }) }));
vi.mock('../../context/AppContext', () => ({ useAppContext: () => stubs }));
afterEach(() => { cleanup(); stubs.national = []; stubs.mode = 'expert'; });


describe('Panneaux énergétiques cohérents', () => {
  it('sépare production, solde physique et commercial dans les observations réelles', () => {
    expect(productionMW(raw)).toBe(48395);
    expect(physicalBalanceMW(raw)).toBe(0);
    expect(renewableMW(raw)).toBeCloseTo(10626.5);
    render(<><KPIBar nationalData={[raw]} /><ExchangePanel nationalData={[raw]} /></>);
    expect(screen.getByText('Import net physique')).toBeVisible();
    const panel = screen.getByRole('region', { name: 'Échanges aux frontières' });
    expect(within(panel).getByText(/Solde commercial mesuré/)).toHaveTextContent(/2\s848/);
    expect(within(panel).getByText(/Solde physique RTE/)).toHaveTextContent(/1\s404/);
  });

  it('affiche la part ENR de consommation et le carbone officiels séparément des estimations de production', () => {
    const official = { sourceStatus: 'fresh', date_heure_utc: '2026-09-30T14:00:00Z', intensite_emissions_conso: 12, part_enr_conso: 28 };
    render(<KPIBar nationalData={[raw]} carbonData={official} now={Date.parse(raw.date_heure)} />);
    expect(screen.getByText(/ENR consommation RTE/)).toHaveTextContent('28%');
    expect(screen.getByTestId('kpi-carbon-consumption')).toHaveTextContent('12 gCO₂e/kWh');
    expect(screen.getByText('63 gCO₂e/kWh')).toBeInTheDocument();
    expect(screen.getByText('ENR production')).toBeInTheDocument();
  });

  it('identifie séparément les deux mesures UTC, y compris les deux 02:30 du changement d’heure', () => {
    const now = Date.parse('2026-10-25T01:45:00Z');
    const production = { ...raw, date_heure: '2026-10-25T02:30:00+01:00', taux_co2: 0 };
    const carbon = { sourceStatus: 'fresh', date_heure_utc: '2026-10-25T02:30:00+02:00', intensite_emissions_conso: 42 };
    render(<KPIBar nationalData={[production]} carbonData={carbon} now={now} />);
    const produced = screen.getByTestId('kpi-carbon-production').parentElement;
    const consumed = screen.getByTestId('kpi-carbon-consumption').parentElement;
    expect(produced).toHaveTextContent('0 gCO₂e/kWh');
    expect(produced).toHaveTextContent('15 min');
    expect(produced.querySelector('time')).toHaveAttribute('datetime', '2026-10-25T01:30:00.000Z');
    expect(consumed).toHaveTextContent('42 gCO₂e/kWh');
    expect(consumed).toHaveTextContent('1 h 15 min');
    expect(consumed.querySelector('time')).toHaveAttribute('datetime', '2026-10-25T00:30:00.000Z');
    expect(produced).toHaveTextContent('hors échanges');
    expect(consumed).toHaveTextContent('échanges inclus');
  });

  it.each([
    ['H−4', 240 * 60000, 0, '0 gCO₂e/kWh'],
    ['6 h', 360 * 60000, 42, '42 gCO₂e/kWh'],
    ['6 h + 1 ms', 360 * 60000 + 1, 42, 'En retard'],
    ['futur', -1, 42, 'Indisponible'],
    ['absent', 240 * 60000, null, 'Indisponible'],
  ])('contrôle le CO₂ de consommation à %s sans substituer la production', (_, age, value, expected) => {
    const now = Date.parse('2026-12-31T00:15:00Z');
    const carbon = { sourceStatus: 'fresh', date_heure_utc: new Date(now - age).toISOString(), intensite_emissions_conso: value };
    render(<KPIBar nationalData={[{ ...raw, date_heure: new Date(now).toISOString() }]} carbonData={carbon} now={now} />);
    const consumed = screen.getByTestId('kpi-carbon-consumption').parentElement;
    expect(consumed).toHaveTextContent(expected);
    if (expected !== '42 gCO₂e/kWh') expect(consumed).not.toHaveTextContent('42 gCO₂e/kWh');
    expect(consumed).not.toHaveTextContent('63 gCO₂e/kWh');
    if (age <= 360 * 60000) expect(consumed).not.toHaveTextContent('En retard');
  });

  it('distingue le direct, le retard national et une observation choisie', () => {
    const now = Date.parse(raw.date_heure) + 90 * 60000;
    const { rerender } = render(<KPIBar nationalData={[raw]} now={now} />);
    const produced = screen.getByTestId('kpi-carbon-production').parentElement;
    expect(produced).not.toHaveTextContent('En retard');
    rerender(<KPIBar nationalData={[raw]} now={now + 1} />);
    expect(produced).toHaveTextContent('En retard');
    rerender(<KPIBar nationalData={[raw]} now={now} live={false} />);
    expect(produced).toHaveTextContent('Historique');
    expect(produced).not.toHaveTextContent('Direct');
    expect(produced).toHaveTextContent('63 gCO₂e/kWh');
  });

  it('masque la production future et distingue une mesure absente du zéro', () => {
    const now = Date.parse(raw.date_heure);
    const { rerender } = render(<KPIBar nationalData={[{ ...raw, date_heure: new Date(now + 1).toISOString() }]} now={now} />);
    expect(screen.getByTestId('kpi-carbon-production')).toHaveTextContent('Indisponible');
    rerender(<KPIBar nationalData={[{ ...raw, taux_co2: null }]} now={now} />);
    expect(screen.getByTestId('kpi-carbon-production')).toHaveTextContent('Indisponible');
  });

  it('n’affiche pas des données officielles de consommation à côté d’un résultat simulé, même si le mode expert est actif', () => {
    render(<KPIBar nationalData={[{ ...raw, isSimulation: true, simulationStatus: 'ok' }]} carbonData={{ date_heure_utc: raw.date_heure, part_enr_conso: 20, intensite_emissions_conso: 10 }} />);
    expect(screen.getByText('Production (sim.)')).toBeVisible();
    expect(screen.queryByText(/ENR consommation RTE/)).not.toBeInTheDocument();
    expect(screen.queryByText(/CO₂ consommation RTE/)).not.toBeInTheDocument();
  });

  it('ne convertit pas un échange inconnu en zéro et conserve les vrais zéros', () => {
    render(<ExchangePanel nationalData={[{ ...raw, ech_comm_angleterre: null, ech_comm_espagne: 0, ech_physiques: null }]} />);
    expect(screen.getByText(/Solde commercial mesuré/)).toHaveTextContent('Indisponible');
    expect(screen.getByText(/Solde physique RTE/)).toHaveTextContent('Indisponible');
    expect(screen.getByText('0 MW · nul')).toBeVisible();
  });

  it('écarte les panneaux de mix et d’échanges pour une prévision de consommation', () => {
    const data = [{ isForecast: true, consommation: 50000, date_heure: raw.date_heure }];
    render(<><KPIBar nationalData={data} /><ExchangePanel nationalData={data} /><EnergyMixDonut data={data} /></>);
    expect(screen.getByText(/Prévision RTE de consommation/)).toBeVisible();
    expect(screen.getByText(/Échanges indisponibles/)).toBeVisible();
    expect(screen.getByText(/Mix de production indisponible/)).toBeVisible();
  });

  it('montre le bilan avec pertes déjà incluses et stockage signé, pas une ventilation inventée', () => {
    stubs.national = [raw];
    render(<EnergyFlowSankey isOpen onClose={vi.fn()} />);
    expect(screen.getByText(/ne faut donc pas les ajouter une seconde fois/)).toBeVisible();
    expect(screen.getByText(/Production \+ solde physique/)).toHaveTextContent('0 MW');
    expect(screen.getByText(/n’est pas observée à ce pas de temps/)).toBeVisible();
    expect(screen.getByText('-6 MW')).toBeVisible();
  });

  it('refuse un mix normalisé lorsque la production est partielle', () => {
    render(<EnergyMixDonut data={[{ ...raw, hydraulique: null }]} />);
    expect(screen.getByText(/Total ou répartition indisponible/)).toBeVisible();
    expect(screen.queryByRole('img')).not.toBeInTheDocument();
  });
});
