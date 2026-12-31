import { boundedCarbonLimit, carbonAgeMinutes, isCurrentCarbon } from '../src/utils/carbonData.js';
import express from 'express';
import cors from 'cors';
import fs from 'fs/promises';
import path from 'path';
import { fileURLToPath } from 'url';
import { initDb, isDbReady, closeDb, getUserProgress, saveUserProgress, resetUserProgress } from './db/localDb.js';
import {
  getNationalRealTime,
  getCarbonIntensity,
  getEcowattSignal,
  getInstallationsByRegion,
  getMetropoles,
  getSubstations,
  getProductionCapacity,
  getLatestRegional,
  getNationalForecasts,
  syncDatabase,
  getDataStatus,
} from './services/rteService.js';
import { syncPredictiveHistory, waitForPredictiveHistory } from './services/predictiveHistory.js';
import { predictiveHandler } from './services/predictiveRoute.js';
import { getObservatory } from './services/observatoryService.js';
import { waitForSync } from './services/ingestion.js';
import { getWeatherForAllCities, getWeatherHistory } from './services/weatherService.js';
import { computeCorrelations } from './services/correlationService.js';
import { normalizeOptions, simulateEnergy, weatherTemperatureAt } from '../src/utils/energyModel.js';
import { getSnapshot, parseInstant } from './services/snapshot.js';
import { getReplay } from './services/replay.js';
import { generateNarration, generateStoryChain } from './services/narratorService.js';

export const app = express();
const PORT = process.env.PORT || 3001;
const HOST = process.env.HOST || '127.0.0.1';
const commit = process.env.RELEASE_SHA || 'development';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

app.use(cors());
app.use(express.json());

// Health check
app.get('/api/health', (req, res) => {
  res.json({ status: 'ok', commit, timestamp: new Date().toISOString() });
});

// Readiness is local; supplier freshness is a separate contract.
app.get('/api/ready', (req, res) => {
  const ready = isDbReady();
  res.status(ready ? 200 : 503).json({ status: ready ? 'ready' : 'initializing', commit });
});
app.get('/api/data/status', async (req, res) => {
  try {
    res.json(await getDataStatus());
  } catch (error) {
    console.error('Error GET /api/data/status:', error.message);
    res.status(503).json({ status: 'unavailable' });
  }
});

// User Progress API Endpoints
app.get('/api/progress', async (req, res) => {
  try {
    const progress = await getUserProgress();
    res.json(progress);
  } catch (err) {
    console.error('Error GET /api/progress:', err.message);
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/progress', async (req, res) => {
  try {
    const updated = await saveUserProgress(req.body);
    res.json(updated);
  } catch (err) {
    console.error('Error POST /api/progress:', err.message);
    res.status(500).json({ error: err.message });
  }
});

app.delete('/api/progress', async (req, res) => {
  try {
    const updated = await resetUserProgress();
    res.json(updated);
  } catch (err) {
    console.error('Error DELETE /api/progress:', err.message);
    res.status(500).json({ error: err.message });
  }
});


// GeoJSON endpoints
app.get('/api/geojson/france-regions', async (req, res) => {
  try {
    const geojsonPath = path.join(__dirname, '../src/data/france-regions.geojson');
    const data = await fs.readFile(geojsonPath, 'utf8');
    res.json(JSON.parse(data));
  } catch (err) {
    console.error('Error /api/geojson/france-regions:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// ─── Energy endpoints ──────────────────────────────────────

// National real-time data (production, consumption, exchanges)
app.get('/api/energy/national', async (req, res) => {
  try {
    const limit = Math.max(1, Math.min(1000, parseInt(req.query.limit) || 100));
    const data = await getNationalRealTime(limit);
    res.json(data);
  } catch (err) {
    console.error('Error /api/energy/national:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// Regional real-time data
app.get('/api/energy/regional', async (req, res) => {
  try {
    const data = await getLatestRegional();
    res.json(data);
  } catch (err) {
    console.error('Error /api/energy/regional:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// National Forecasts
app.get('/api/energy/forecasts', async (req, res) => {
  try {
    const limit = Math.max(1, Math.min(100, parseInt(req.query.limit) || 96));
    const data = await getNationalForecasts(limit);
    res.json(data);
  } catch (err) {
    console.error('Error /api/energy/forecasts:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// Carbon intensity + renewable share
app.get('/api/energy/carbon', async (req, res) => {
  try {
    const limit = boundedCarbonLimit(req.query.limit);
    const data = await getCarbonIntensity(limit);
    res.json(data);
  } catch (err) {
    console.error('Error /api/energy/carbon:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// Ecowatt signal
app.get('/api/energy/ecowatt', async (req, res) => {
  try {
    const data = await getEcowattSignal();
    res.json(data);
  } catch (err) {
    console.error('Error /api/energy/ecowatt:', err.message);
    res.status(500).json({ error: err.message });
  }
});


// Installations registry (aggregated by region/filiere)
app.get('/api/energy/installations', async (req, res) => {
  try {
    const data = await getInstallationsByRegion();
    res.json(data);
  } catch (err) {
    console.error('Error /api/energy/installations:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// Metropoles data
app.get('/api/energy/metropoles', async (req, res) => {
  try {
    const data = await getMetropoles();
    res.json(data);
  } catch (err) {
    console.error('Error /api/energy/metropoles:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// RTE substations
app.get('/api/energy/substations', async (req, res) => {
  try {
    const data = await getSubstations();
    res.json(data);
  } catch (err) {
    console.error('Error /api/energy/substations:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// Production capacity
app.get('/api/energy/capacity', async (req, res) => {
  try {
    const data = await getProductionCapacity();
    res.json(data);
  } catch (err) {
    console.error('Error /api/energy/capacity:', err.message);
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/energy/predictive', predictiveHandler());

app.get('/api/energy/observatory', async (req, res) => {
  try { res.json(await getObservatory()); } catch (error) {
    console.error('Observatory:', error.message);
    res.status(503).json({ status: 'unavailable' });
  }
});

// ─── Weather endpoints ─────────────────────────────────────

app.get('/api/weather/current', async (req, res) => {
  try {
    const data = await getWeatherForAllCities();
    res.json(data);
  } catch (err) {
    console.error('Error /api/weather/current:', err.message);
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/weather/history', async (req, res) => {
  try {
    const instant = req.query.at === undefined ? undefined : parseInstant(req.query.at);
    if (instant === null) return res.status(400).json({ error: 'Instant ISO avec fuseau requis' });
    const data = await getWeatherHistory(instant);
    res.json(data);
  } catch (err) {
    if (err instanceof RangeError) return res.status(400).json({ error: 'Instant météo invalide' });
    console.error('Error /api/weather/history:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// ─── Correlation & narration endpoints ─────────────────────


app.get('/api/narration', async (req, res) => {
  try {
    const mode = req.query.mode || 'pedagogical';
    const [national, weather] = await Promise.all([
      getNationalRealTime(5),
      getWeatherForAllCities().catch(() => null),
    ]);
    const correlations = computeCorrelations(national, weather);
    const narrations = generateNarration(correlations, mode);
    const story = generateStoryChain(correlations, mode);

    res.json({ narrations, story, correlations });
  } catch (err) {
    console.error('Error /api/narration:', err.message);
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/energy/replay', async (req, res) => {
  res.set('Cache-Control', 'no-store');
  const at = parseInstant(req.query.at);
  const hours = req.query.hours;
  if (at === null || !['24', '48'].includes(hours)) return res.status(400).json({ error: 'Instant ISO avec fuseau et durée 24/48 h requis' });
  try {
    res.json(await getReplay(at, Number(hours)));
  } catch (error) {
    console.error('Error /api/energy/replay:', error.message);
    res.status(500).json({ error: 'Replay indisponible' });
  }
});
app.get('/api/energy/snapshot', async (req, res) => {
  res.set('Cache-Control', 'no-store');
  const instant = parseInstant(req.query.at);
  if (instant === null) return res.status(400).json({ error: 'Instant ISO avec fuseau requis' });
  const snapshot = await getSnapshot(instant);
  res.status(snapshot.data.national ? 200 : 404).json(snapshot);
});

// Simulation endpoint
app.post('/api/simulate', async (req, res) => {
  try {
    const { at: reference, ...input } = req.body ?? {};
    const instant = parseInstant(reference);
    if (instant === null) return res.status(400).json({ error: 'Référence at ISO avec fuseau requise' });
    if (Object.keys(input).some(key => !['windDelta', 'solarDelta', 'tempDelta', 'activeRegions', 'importOverrides'].includes(key))) {
      return res.status(400).json({ error: 'Invalid simulation parameters' });
    }
    const options = normalizeOptions(input);
    const { at, data: { national: base, regional } } = await getSnapshot(instant);
    if (!base) return res.status(422).json({ at, simulationStatus: 'unavailable', error: 'Aucune observation nationale à cet instant' });
    const [weather, capacity] = await Promise.all([
      getWeatherForAllCities().catch(() => null),
      getProductionCapacity().catch(() => null),
    ]);
    const simulated = simulateEnergy(base, options, { regional, temperature: weatherTemperatureAt(weather, base.date_heure), capacities: capacity?.results });
    if (simulated?.simulationStatus !== 'ok') {
      return res.status(422).json({ at, simulationStatus: 'unavailable', error: simulated?.simulationWarnings?.[0] ?? 'Simulation indisponible' });
    }
    const metrics = record => ({ eolien: record.eolien ?? null, solaire: record.solaire ?? null, consommation: record.consommation ?? null, imports: record.ech_physiques ?? null, co2: record.taux_co2 ?? null });
    const original = metrics(base);
    const result = metrics(simulated);
    const deltas = Object.fromEntries(Object.keys(original).map(key => [key, Number.isFinite(original[key]) && Number.isFinite(result[key]) ? result[key] - original[key] : null]));
    res.json({ at, original, simulated: result, deltas, record: simulated });
  } catch (err) {
    if (err instanceof RangeError || err instanceof TypeError) return res.status(400).json({ error: 'Invalid simulation parameters' });
    console.error('Error /api/simulate:', err.message);
    res.status(500).json({ error: 'Simulation service unavailable' });
  }
});

// ─── All-in-one dashboard endpoint ─────────────────────────

app.get('/api/dashboard', async (req, res) => {
  try {
    const mode = req.query.mode || 'pedagogical';

    const sources = await Promise.allSettled([
      getNationalRealTime(100),
      getNationalForecasts(96),
      getLatestRegional(),
      getWeatherForAllCities(),
      getCarbonIntensity(1),
      getEcowattSignal(),
    ]);
    const defaults = [{ results: [] }, { results: [] }, {}, null, { results: [], metadata: { status: 'unavailable' } }, { results: [], status: 'unavailable' }];
    const [national, forecasts, regional, weather, carbon, ecowatt] = sources.map((source, i) => source.status === 'fulfilled' ? source.value : defaults[i]);

    const correlations = computeCorrelations(national, weather);
    const narrations = generateNarration(correlations, mode);
    const story = generateStoryChain(correlations, mode);
    // Other sources may have kept the dashboard waiting past the six-hour limit.
    const now = Date.now();
    const current = carbon.metadata?.status === 'fresh' ? (carbon.results?.[0] || null) : null;
    const expired = current && !isCurrentCarbon(current, now);
    const carbonMetadata = expired ? {
      ...carbon.metadata, status: 'stale', isCurrent: false, reason: 'observation_too_old',
      ageMinutes: Math.round(carbonAgeMinutes(current, now)),
    } : carbon.metadata;

    res.json({
      national: national.results,
      forecasts: forecasts.results || [],
      regional,
      weather,
      carbon: expired ? null : current,
      carbonStatus: carbonMetadata?.status || 'unavailable',
      carbonMetadata: carbonMetadata || null,
      carbonHistorical: expired ? current : carbon.historical?.[0] || null,
      ecowatt: ecowatt.results || [],
      ecowattStatus: ecowatt.status,
      sourceErrors: sources.map((source, index) => source.status === "rejected" ? ["national", "forecasts", "regional", "weather", "carbon", "ecowatt"][index] : null).filter(Boolean),
      correlations,
      narrations,
      story,
      timestamp: new Date().toISOString(),
    });
  } catch (err) {
    console.error('Error /api/dashboard:', err.message);
    res.status(500).json({ error: err.message });
  }
});

if (process.env.NODE_ENV !== 'test') {
  try {
    await initDb();
    const server = app.listen(PORT, HOST, () => console.log(`FranceJumeau API on http://${HOST}:${PORT}`));
    let timer;
    let stopping = false;
    const run = async () => {
      await Promise.allSettled([syncDatabase(), syncPredictiveHistory()]);
      if (!stopping) timer = setTimeout(run, 15 * 60 * 1000);
    };
    if (process.env.INGEST_ENABLED !== '0') void run();

    async function shutdown() {
      if (stopping) return;
      stopping = true;
      clearTimeout(timer);
      server.close(async () => {
        await Promise.all([waitForSync(), waitForPredictiveHistory()]);
        await closeDb();
        process.exit(0);
      });
    }
    process.once('SIGINT', shutdown);
    process.once('SIGTERM', shutdown);
  } catch (error) {
    console.error('Failed to initialize database:', error.message);
    process.exitCode = 1;
  }
}
