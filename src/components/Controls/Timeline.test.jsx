import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import App from '../../App';
import { REGION_CODES } from '../../utils/energyModel.js';

vi.mock('../Map/DeferredMap', () => ({
  default: ({ regionalData, nationalData }) => <output data-testid="map">
    {nationalData[0]?.date_heure} / {regionalData['11']?.date_heure}
  </output>,
}));
vi.mock('../../hooks/useWeatherData', () => ({ useWeatherData: () => ({ current: null, history: weatherHistory }) }));
vi.mock('../../hooks/useEcowatt', () => ({ useEcowatt: () => ({ data: null }) }));

const noon = '2026-09-30T12:00:00.000Z';
const next = '2026-09-30T12:15:00.000Z';
const future = '2026-09-30T12:30:00.000Z';
const measure = (date_heure, consommation) => ({
  date_heure, consommation, nucleaire: 30000, eolien: 4000, solaire: 500, hydraulique: 5000,
  gaz: 500, fioul: 0, charbon: 0, bioenergies: 0, ech_physiques: 0, pompage: 0,
  stockage_batterie: 0, destockage_batterie: 0,
});
let client;
let history;
let archive;
let forecasts;
let absent;
let weatherHistory;
let completeAt;
let completeSnapshotGate;
let forcePartial;

function openDashboard() {
  render(<QueryClientProvider client={client}><App /></QueryClientProvider>);
}

const slider = () => screen.getByRole('slider', { name: /Chronologie/ });
const select = value => fireEvent.change(slider(), { target: { value } });
const refresh = name => act(() => client.refetchQueries({ queryKey: ['energy', name] }));
const map = () => screen.getByTestId('map');

beforeEach(() => {
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  vi.spyOn(Date, 'now').mockReturnValue(Date.parse(next));
  history = [measure(noon, 42000), measure('2026-09-30T11:45:00Z', 41000)];
  archive = null;
  forecasts = [{ date_heure: future, consommation: 45000, source: 'RTE/ODRÉ', forecastScope: 'consumption' }];
  absent = false;
  weatherHistory = null;
  completeAt = null;
  completeSnapshotGate = null;
  forcePartial = false;
  vi.stubGlobal('fetch', vi.fn(async url => {
    const { pathname, searchParams } = new URL(url, 'http://localhost');
    const at = searchParams.get('at');
    const json = body => ({ ok: true, json: async () => body });
    if (pathname.endsWith('/national')) return json({ results: history, metadata: { latestCompleteAt: completeAt } });
    if (pathname.endsWith('/forecasts')) return json({ results: forecasts });
    if (pathname.endsWith('/snapshot')) {
      if (absent) return { status: 404, ok: false };
      const records = archive ?? history;
      const national = records.find(row => new Date(row.date_heure).toISOString() === at) ?? measure(at, 42000);
      const nationalHistory = records.filter(row => {
        const age = Date.parse(at) - Date.parse(row.date_heure);
        return age > 0 && age <= 86400000;
      });
      const complete = at === completeAt && !forcePartial;
      if (complete && completeSnapshotGate) await completeSnapshotGate;
      return json({ at, observedAt: at, data: { national, nationalHistory, regional: complete ? Object.fromEntries(REGION_CODES.map(code => [code, { date_heure: at }])) : { 11: { date_heure: at } } },
        missing: complete ? {} : { 93: 'no_observation_at_instant' } });
    }
    if (pathname.endsWith('/carbon')) return json({ metadata: { status: 'fresh' }, results: [
      { date_heure_utc: noon, intensite_emissions_conso: 12, part_enr_conso: 28 },
    ] });
    return json({ results: [] });
  }));
});

afterEach(() => {
  cleanup();
  client.clear();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('Chronologie du tableau de bord', () => {
  it('keeps fresh live by default and explicitly selects the exact last fully observed instant, stopping playback', async () => {
    completeAt = '2026-09-30T11:45:00.000Z';
    openDashboard();
    const action = await screen.findByRole('button', { name: /Dernière observation complète/ });
    expect(map()).toHaveTextContent(noon + ' / ' + noon);
    expect(screen.getByTestId('kpi-consumption')).toHaveTextContent(/42\s000/);
    fireEvent.click(screen.getByRole('button', { name: 'Lire la chronologie' }));
    fireEvent.click(action);
    await waitFor(() => expect(map()).toHaveTextContent('2026-09-30T11:45:00Z / ' + completeAt));
    expect(screen.getByText(/12\/12 régions RTE au même instant/)).toBeVisible();
    expect(screen.getByRole('button', { name: 'Lire la chronologie' })).toBeVisible();
    expect(screen.queryByRole('button', { name: /Dernière observation complète/ })).toBeNull();
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 1600)); });
    expect(map()).toHaveTextContent('2026-09-30T11:45:00Z / ' + completeAt);
    fireEvent.click(screen.getByRole('button', { name: 'Lire la chronologie' }));
    fireEvent.click(screen.getByRole('button', { name: 'Revenir au direct' }));
    await waitFor(() => expect(map()).toHaveTextContent(noon + ' / ' + noon));
    expect(screen.getByRole('button', { name: /Dernière observation complète/ })).toBeVisible();
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 1600)); });
    expect(map()).toHaveTextContent(noon + ' / ' + noon);
    expect(screen.getByRole('button', { name: 'Lire la chronologie' })).toBeVisible();
  }, 10000);
  it('refreshes the same exact live instant once when catalogue completion overtakes a cached partial snapshot', async () => {
    openDashboard();
    await screen.findByText(/1\/12 régions RTE au même instant/);
    expect(screen.getByText(/Aucun instant complet disponible/)).toBeVisible();
    let release;
    completeSnapshotGate = new Promise(resolve => { release = resolve; });
    try {
      completeAt = noon;
      await refresh('national');
      await screen.findByText(/Couverture en cours d.actualisation/);
      expect(screen.queryByText(/Aucun instant complet disponible/)).toBeNull();
      expect(screen.getByText(/1\/12 régions RTE au même instant/)).toBeVisible();
      expect(screen.queryByRole('button', { name: /Dernière observation complète/ })).toBeNull();
      expect(map()).toHaveTextContent(noon + ' / ' + noon);
      release();
      await screen.findByText(/12\/12 régions RTE au même instant/);
      expect(screen.queryByText(/Couverture en cours d.actualisation/)).toBeNull();
      expect(map()).toHaveTextContent(noon + ' / ' + noon);
      const requests = fetch.mock.calls.filter(([url]) => url.includes('/snapshot?at='));
      expect(requests).toHaveLength(2);
    } finally { release(); }
  });
  it('does not start a refresh loop when the exact snapshot stays partial', async () => {
    openDashboard();
    await screen.findByText(/1\/12 régions RTE au même instant/);
    forcePartial = true;
    completeAt = noon;
    await refresh('national');
    await screen.findByText(/Couverture complète signalée pour cet instant/);
    const requests = () => fetch.mock.calls.filter(([url]) => url.includes('/snapshot?at='));
    await waitFor(() => expect(requests()).toHaveLength(2));
    await refresh('national');
    expect(requests()).toHaveLength(2);
    expect(screen.getByText(/1\/12 régions RTE au même instant/)).toBeVisible();
    expect(screen.queryByText(/Aucun instant complet disponible/)).toBeNull();
    expect(screen.queryByRole('button', { name: /Dernière observation complète/ })).toBeNull();
  });
  it('does not offer an incomplete or unbounded historical instant', async () => {
    completeAt = '2026-09-28T11:45:00.000Z';
    openDashboard();
    await screen.findByText(/Aucun instant complet disponible/);
    expect(screen.queryByRole('button', { name: /Dernière observation complète/ })).toBeNull();
    expect(map()).toHaveTextContent(noon + ' / ' + noon);
  });
  it('conserve les observations anciennes de SQLite en signalant leur âge', async () => {
    vi.spyOn(Date, 'now').mockReturnValue(Date.parse('2026-09-30T14:00:00Z'));
    const fetchCatalog = fetch;
    vi.stubGlobal('fetch', async url => {
      const response = await fetchCatalog(url);
      if (!url.endsWith('/national')) return response;
      return { ok: true, json: async () => ({ ...(await response.json()), metadata: { status: 'stale' } }) };
    });
    openDashboard();
    await screen.findByText(/Observation ancienne/);
    expect(map()).toHaveTextContent(noon + ' / ' + noon);
    expect(screen.getByTestId('kpi-consumption')).toHaveTextContent(/42\s000/);
    select(0);
    await waitFor(() => expect(screen.getByTestId('kpi-consumption')).toHaveTextContent(/41\s000/));
  });
  it('synchronise le récit et les corrélations sur la mesure choisie, même après un nouveau direct', async () => {
    const times = ['2026-09-30T10:00:00Z', '2026-09-30T11:00:00Z', noon, '2026-09-30T13:00:00Z'];
    weatherHistory = { timezone: 'UTC', hourly: { time: times, temperature_2m: [1, 2, 3, 999] } };
    history = times.map((date_heure, index) => ({ date_heure, consommation: [80, 100, 120, 999][index] })).reverse();
    openDashboard();
    await waitFor(() => expect(slider()).toHaveAttribute('max', '4'));
    select(2);
    await screen.findByText(/variation mesurée \+20 % sur 60 min/);
    fireEvent.click(screen.getByRole('button', { name: 'Expert' }));
    fireEvent.click(screen.getByRole('button', { name: 'Météo' }));
    await screen.findByText(/R² 1\.00 \(n=3\)/);
    history.unshift({ date_heure: '2026-09-30T14:00:00Z', consommation: 9999 });
    await refresh('national');
    expect(screen.getByText(/variation mesurée \+20 % sur 60 min/)).toBeVisible();
    expect(screen.getByText(/R² 1\.00 \(n=3\)/)).toBeVisible();
    absent = true;
    await refresh('snapshot');
    await screen.findByText(/Séries météo et électriques synchronisées indisponibles/);
    expect(screen.queryByText(/variation mesurée/)).toBeNull();
  });

  it('conserve 25 points horaires sur 24 h à H−12 après rotation du catalogue et relecture', async () => {
    archive = Array.from({ length: 145 }, (_, i) =>
      measure(new Date(Date.parse(noon) + (48 - i) * 900000).toISOString(), 42000 - i));
    history = archive.slice(0, 100);
    const times = archive.slice(48).filter((_, i) => i % 4 === 0).map(row => row.date_heure);
    weatherHistory = { timezone: 'UTC', hourly: { time: times, temperature_2m: times.map((_, i) => i) } };
    openDashboard();
    await waitFor(() => expect(slider()).toHaveAttribute('max', '100'));
    select(51);
    await waitFor(() => expect(map()).toHaveTextContent(noon + ' / ' + noon));
    fireEvent.click(screen.getByRole('button', { name: 'Expert' }));
    fireEvent.click(screen.getByRole('button', { name: 'Météo' }));
    await screen.findByText(/R² 1\.00 \(n=25\)/);
    history = [measure('2026-10-01T00:15:00Z', 44000), ...history.slice(0, 48)];
    await refresh('national');
    await refresh('snapshot');
    // Query refetch settles before React's batched notification necessarily renders.
    await waitFor(() => {
      expect(slider()).toHaveValue('0');
      expect(map()).toHaveTextContent(noon + ' / ' + noon);
    });
    expect(screen.getByText(/R² 1\.00 \(n=25\)/)).toBeVisible();
  });

  it('ignore le catalogue si le snapshot ne fournit aucun historique', async () => {
    weatherHistory = { timezone: 'UTC', hourly: { time: [noon, '2026-09-30T11:00:00Z'], temperature_2m: [1, 2] } };
    history.push(measure('2026-09-30T11:00:00Z', 40000));
    const fetchExact = fetch;
    vi.stubGlobal('fetch', async url => {
      const response = await fetchExact(url);
      if (!url.includes('/snapshot?')) return response;
      const snapshot = await response.json();
      delete snapshot.data.nationalHistory;
      return { ok: true, json: async () => snapshot };
    });
    openDashboard();
    await waitFor(() => expect(map()).toHaveTextContent(noon + ' / ' + noon));
    fireEvent.click(screen.getByRole('button', { name: 'Expert' }));
    fireEvent.click(screen.getByRole('button', { name: 'Météo' }));
    await screen.findByText(/R² indisponible \(n=1\)/);
    expect(screen.queryByText(/variation mesurée/)).toBeNull();
  });

  it('reste en direct après lecture, entrée en simulation et retour au mode pédagogique', async () => {
    openDashboard();
    const play = await screen.findByRole('button', { name: 'Lire la chronologie' });
    await waitFor(() => expect(play).toBeEnabled());
    fireEvent.click(play);
    expect(screen.getByRole('button', { name: 'Mettre en pause' })).toBeEnabled();
    fireEvent.click(screen.getByRole('button', { name: 'Simulation' }));
    expect(slider()).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Pédagogique' }));
    await act(() => new Promise(resolve => setTimeout(resolve, 1650)));
    expect(screen.getByRole('button', { name: /Live/ })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Lire la chronologie' })).toBeEnabled();
    expect(map()).toHaveTextContent(noon + ' / ' + noon);
  });

  it('arrête la lecture sur une mesure absente et ne redémarre pas lors de son retour', async () => {
    forecasts = [];
    const older = '2026-09-30T11:45:00.000Z';
    let unavailable = true;
    const fetchExact = fetch;
    vi.stubGlobal('fetch', async url => {
      const { pathname, searchParams } = new URL(url, 'http://localhost');
      if (pathname.endsWith('/snapshot') && searchParams.get('at') === older && unavailable) {
        return { status: 404, ok: false };
      }
      return fetchExact(url);
    });
    openDashboard();
    await waitFor(() => expect(map()).toHaveTextContent(noon + ' / ' + noon));
    fireEvent.click(screen.getByRole('button', { name: 'Lire la chronologie' }));
    await screen.findByText(/Observation nationale absente/, {}, { timeout: 3000 });
    await waitFor(() => expect(screen.getByRole('button', { name: 'Lire la chronologie' })).toBeDisabled());
    unavailable = false;
    await refresh('snapshot');
    await waitFor(() => expect(screen.getByTestId('kpi-consumption')).toHaveTextContent(/41\s000/));
    await act(() => new Promise(resolve => setTimeout(resolve, 1650)));
    expect(screen.getByTestId('kpi-consumption')).toHaveTextContent(/41\s000/);
    expect(screen.getByRole('button', { name: 'Lire la chronologie' })).toBeEnabled();
  }, 10000);

  it('garde le widget officiel indépendant du snapshot en direct et le masque hors direct', async () => {
    absent = true;
    openDashboard();
    await screen.findByText(/Observation nationale absente/);
    const widget = () => screen.queryByRole('button', { name: /Charger le widget officiel EcoWatt \(RTE \/ ADEME\)/ });
    expect(widget()).toBeVisible();
    select(0);
    expect(widget()).toBeNull();
    select(2);
    expect(widget()).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Live/ }));
    expect(widget()).toBeVisible();
  });

  it('garde midi à la sortie de la fenêtre et efface les mesures si le snapshot disparaît', async () => {
    history.unshift(measure('2026-09-30T12:05:00Z', 43000));
    openDashboard();
    await waitFor(() => expect(screen.getByTestId('kpi-carbon-consumption')).toHaveTextContent('12 gCO₂e/kWh'));
    select(1);
    await waitFor(() => expect(map()).toHaveTextContent(noon + ' / ' + noon));
    expect(screen.getByTestId('kpi-consumption')).toHaveTextContent(/42\s000/);
    expect(screen.getByTestId('kpi-carbon-consumption')).not.toHaveTextContent('12 gCO₂e/kWh');
    expect(screen.getByText(/Mesure absente pour 93/)).toBeVisible();
    history = [measure(next, 44000)];
    await refresh('national');
    await waitFor(() => expect(slider()).toHaveValue('0'));
    expect(map()).toHaveTextContent(noon + ' / ' + noon);
    absent = true;
    await refresh('snapshot');
    await screen.findByText(/Observation nationale absente/);
    expect(map()).toHaveTextContent('/');
    expect(screen.queryByTestId('kpi-consumption')).toBeNull();
    expect(screen.getByText(/14:00.*indisponible/)).toBeVisible();
  });

  it('fige la référence du scénario pendant que le direct avance', async () => {
    openDashboard();
    await waitFor(() => expect(map()).toHaveTextContent(noon + ' / ' + noon));
    fireEvent.click(screen.getByRole('button', { name: 'Simulation' }));
    expect(slider()).toBeDisabled();
    history.unshift(measure(next, 44000));
    await refresh('national');
    await waitFor(() => expect(client.getQueryData(['energy', 'national']).rows[0].date_heure).toBe(next));
    expect(map()).toHaveTextContent(noon + ' / ' + noon);
    expect(screen.getByTestId('kpi-consumption')).toHaveTextContent(/42\s000/);
    fireEvent.click(screen.getByRole('button', { name: 'Pédagogique' }));
    await waitFor(() => expect(map()).toHaveTextContent(next + ' / ' + next));
    expect(screen.getByTestId('kpi-consumption')).toHaveTextContent(/44\s000/);
  });

  it('conserve la prévision expirée sans basculer sur la mesure du même instant', async () => {
    openDashboard();
    await waitFor(() => expect(slider()).toHaveAttribute('max', '2'));
    select(2);
    expect(screen.getByText(/Prévision RTE de consommation/)).toBeVisible();
    expect(screen.getByRole('button', { name: 'Simulation' })).toBeDisabled();
    expect(map()).toHaveTextContent('/');
    history.unshift(measure(future, 46000));
    forecasts = [];
    await refresh('national');
    await refresh('forecasts');
    await screen.findByText(/Prévision expirée/);
    expect(screen.getByText(/14:30.*indisponible/)).toBeVisible();
    expect(map()).toHaveTextContent('/');
    expect(screen.queryByTestId('kpi-consumption')).toBeNull();
  });

  it('écarte une réponse régionale décalée même si le national correspond', async () => {
    const fetchExact = fetch;
    vi.stubGlobal('fetch', async url => {
      const response = await fetchExact(url);
      if (!url.includes('/snapshot?')) return response;
      const snapshot = await response.json();
      snapshot.data.regional['11'].date_heure = '2026-09-30T11:45:00Z';
      return { ok: true, json: async () => snapshot };
    });
    openDashboard();
    await screen.findByText('Source indisponible');
    expect(map()).toHaveTextContent('/');
    expect(screen.queryByTestId('kpi-consumption')).toBeNull();
    expect(screen.getByRole('button', { name: 'Simulation' })).toBeDisabled();
  });

  it('affiche deux décalages distincts pour les deux 02h30 de Paris', async () => {
    history = [measure('2026-10-25T02:30:00+01:00', 43000), measure('2026-10-25T02:30:00+02:00', 42000)];
    openDashboard();
    await waitFor(() => expect(screen.getByTestId('kpi-consumption')).toHaveTextContent(/43\s000/));
    expect(screen.getByText(/02:30 UTC\+1/)).toBeVisible();
    select(0);
    await waitFor(() => expect(screen.getByTestId('kpi-consumption')).toHaveTextContent(/42\s000/));
    expect(screen.getByText(/02:30 UTC\+2/)).toBeVisible();
  });
});

describe('Time Machine', () => {
  it('moves keyboard focus into the replay and restores it on close; simulation remount cancels replay', async () => {
    openDashboard();
    await waitFor(() => expect(map()).toHaveTextContent(noon + ' / ' + noon));
    const opener = screen.getByRole('button', { name: 'Time Machine' });
    opener.focus();
    fireEvent.click(opener);
    const close = screen.getByRole('button', { name: 'Fermer le replay et revenir au direct' });
    expect(close).toHaveFocus();
    fireEvent.click(close);
    expect(screen.getByRole('button', { name: 'Time Machine' })).toHaveFocus();
    fireEvent.click(screen.getByRole('button', { name: 'Time Machine' }));
    fireEvent.click(screen.getByRole('button', { name: 'Simulation', exact: true }));
    expect(screen.queryByRole('region', { name: 'Time Machine historique' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Time Machine' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Expert', exact: true }));
    expect(screen.getByRole('button', { name: 'Time Machine' })).toBeEnabled();
    expect(screen.queryByRole('region', { name: 'Time Machine historique' })).toBeNull();
  });
  it('flags a revised exact previous-day measurement even when the current snapshot did not change', async () => {
    const first = '2026-09-28T11:00:00.000Z';
    const second = '2026-09-28T11:15:00.000Z';
    const third = '2026-09-28T11:30:00.000Z';
    const prior = '2026-09-27T11:00:00.000Z';
    const anchor = '2026-09-28T12:00:00.000Z';
    archive = [measure(noon, 42000), ...[first, second, third].map(at => ({ ...measure(at, 42000), nature: 'Données temps réel' })), measure(prior, 40000)];
    const oldFetch = fetch;
    vi.stubGlobal('fetch', vi.fn(async url => {
      if (!url.includes('/replay?')) return oldFetch(url);
      return { ok: true, json: async () => ({ at: anchor, from: '2026-09-27T12:00:00.000Z', hours: 24, source: { name: 'RTE/ODRÉ éCO2mix national' }, annotation: null, points: [
        { at: first, consumptionMW: 42000, nature: 'Données temps réel', previousDay: { at: prior, consumptionMW: 40000, nature: null } },
        ...[second, third].map(at => ({ at, consumptionMW: 42000, nature: 'Données temps réel', previousDay: null })),
      ] }) };
    }));
    openDashboard();
    await waitFor(() => expect(map()).toHaveTextContent(noon + ' / ' + noon));
    fireEvent.click(screen.getByRole('button', { name: 'Time Machine' }));
    fireEvent.change(screen.getByLabelText('Fin de fenêtre UTC'), { target: { value: '2026-09-28T12:00' } });
    fireEvent.click(screen.getByRole('button', { name: 'Charger le replay' }));
    await waitFor(() => expect(map()).toHaveTextContent(first + ' / ' + first));
    const panel = within(screen.getByRole('region', { name: 'Time Machine historique' }));
    expect(panel.getByText(/Écart : 2\s000 MW/u)).toBeVisible();
    archive = archive.map(row => row.date_heure === prior ? measure(prior, 41000) : row);
    await refresh('snapshot');
    expect(await panel.findByRole('alert')).toHaveTextContent(/J−1 révisée/);
    expect(panel.queryByText(/Écart : 2\s000 MW/u)).toBeNull();
    fireEvent.click(panel.getByRole('button', { name: 'Observation suivante' }));
    await waitFor(() => expect(map()).toHaveTextContent(second + ' / ' + second));
    expect(panel.getByRole('alert')).toHaveTextContent(/Rechargez la fenêtre/);
    expect(panel.queryByRole('img')).toBeNull();
    expect(panel.getByRole('button', { name: 'Lire le replay' })).toBeDisabled();
  });
  it('does not continue playback after the last point or replace an empty replay with live', async () => {
    const first = '2026-09-28T11:00:00.000Z';
    const second = '2026-09-28T11:15:00.000Z';
    const anchor = '2026-09-28T12:00:00.000Z';
    archive = [measure(noon, 42000), ...[first, second].map(at => ({ ...measure(at, 42000), nature: 'Données temps réel' }))];
    const oldFetch = fetch;
    let empty = false;
    vi.stubGlobal('fetch', vi.fn(async url => {
      if (!url.includes('/replay?')) return oldFetch(url);
      return { ok: true, json: async () => ({ at: anchor, from: '2026-09-27T12:00:00.000Z', hours: 24, source: { name: 'RTE/ODRÉ éCO2mix national' }, annotation: null, points: empty ? [] : [first, second].map(at => ({ at, consumptionMW: 42000, nature: 'Données temps réel', previousDay: null })) }) };
    }));
    openDashboard();
    await waitFor(() => expect(map()).toHaveTextContent(noon + ' / ' + noon));
    fireEvent.click(screen.getByRole('button', { name: 'Time Machine' }));
    fireEvent.change(screen.getByLabelText('Fin de fenêtre UTC'), { target: { value: '2026-09-28T12:00' } });
    fireEvent.click(screen.getByRole('button', { name: 'Charger le replay' }));
    await waitFor(() => expect(map()).toHaveTextContent(first + ' / ' + first));
    fireEvent.click(screen.getByRole('button', { name: 'Lire le replay' }));
    await waitFor(() => expect(map()).toHaveTextContent(second + ' / ' + second), { timeout: 2500 });
    expect(screen.getByRole('button', { name: 'Lire le replay' })).toBeDisabled();
    empty = true;
    fireEvent.click(screen.getByRole('button', { name: 'Charger le replay' }));
    await screen.findByText(/Aucune observation pour cette fenêtre/);
    expect(map()).toHaveTextContent(second + ' / ' + second);
  });
  it('pins historical replay to a chosen UTC window and navigates exact snapshots independently of the live catalog', async () => {
    const first = '2026-09-28T11:00:00.000Z';
    const second = '2026-09-28T11:15:00.000Z';
    const anchor = '2026-09-28T12:00:00.000Z';
    archive = [measure(noon, 42000), measure(next, 47000), measure('2026-09-27T11:00:00.000Z', 40000), ...[first, second].map(at => ({ ...measure(at, 42000), nature: 'Données temps réel' }))];
    const oldFetch = fetch;
    vi.stubGlobal('fetch', vi.fn(async url => {
      if (!url.includes('/replay?')) return oldFetch(url);
      const p = new URL(url, 'http://localhost').searchParams;
      expect(p.get('at')).toBe(anchor);
      expect(p.get('hours')).toBe('48');
      return { ok: true, json: async () => ({ at: anchor, from: '2026-09-26T12:00:00.000Z', hours: 48, source: { name: 'RTE/ODRÉ éCO2mix national', dataset: null, publishedAt: null }, points: [
        { at: first, consumptionMW: 42000, nature: 'Données temps réel', previousDay: { at: '2026-09-27T11:00:00.000Z', consumptionMW: 40000, nature: null } },
        { at: second, consumptionMW: 42000, nature: 'Données temps réel', previousDay: null },
      ], annotation: { from: first, at: second, deltaMW: 0, minutes: 15, nature: 'Données temps réel' } }) };
    }));
    openDashboard();
    await waitFor(() => expect(map()).toHaveTextContent(noon + ' / ' + noon));
    fireEvent.click(screen.getByRole('button', { name: 'Time Machine' }));
    fireEvent.change(screen.getByLabelText('Fin de fenêtre UTC'), { target: { value: '2026-09-28T12:00' } });
    fireEvent.change(screen.getByLabelText('Durée du replay'), { target: { value: '48' } });
    fireEvent.click(screen.getByRole('button', { name: 'Charger le replay' }));
    await waitFor(() => expect(map()).toHaveTextContent(first + ' / ' + first));
    expect(screen.getByText('Données temps réel')).toBeVisible();
    expect(within(screen.getByRole('region', { name: 'Time Machine historique' })).getByText(/40\s000 MW/u)).toBeVisible();
    history.unshift(measure(next, 47000));
    await refresh('national');
    expect(map()).toHaveTextContent(first + ' / ' + first);
    fireEvent.click(screen.getByRole('button', { name: 'Observation suivante' }));
    await waitFor(() => expect(map()).toHaveTextContent(second + ' / ' + second));
    expect(screen.getByText('Aucune mesure à J−1 exact.')).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Fermer le replay et revenir au direct' }));
    await waitFor(() => expect(map()).toHaveTextContent(next + ' / ' + next));
  });
});
