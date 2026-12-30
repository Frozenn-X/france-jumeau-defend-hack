import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawn } from 'node:child_process';

const root = mkdtempSync(join(tmpdir(), 'francejumeau-ci-'));
const date = new Date(Date.now() - 15 * 60_000).toISOString();
const national = {
  perimetre: 'France', nature: 'Données temps réel', date_heure: date,
  date: date.slice(0, 10), heure: date.slice(11, 16), consommation: 49793,
  prevision_j1: 50350, prevision_j: 49100, fioul: 913, charbon: 0, gaz: 4089,
  nucleaire: 31133, eolien: 4713, solaire: 291, hydraulique: 6120,
  pompage: -80, bioenergies: 1136, ech_physiques: 1404, taux_co2: 63,
};
const regions = [
  { code_insee_region: '76', libelle_region: 'Occitanie', consommation: 4290, thermique: 0, nucleaire: 1203, eolien: 414, solaire: 69, hydraulique: 994, pompage: '-10', bioenergies: 88, ech_physiques: 1523 },
  { code_insee_region: '75', libelle_region: 'Nouvelle-Aquitaine', consommation: 3900, thermique: 210, nucleaire: 2900, eolien: 150, solaire: 300, hydraulique: 130, pompage: '0', bioenergies: null, ech_physiques: -120 },
].map(r => ({
  ...r, nature: 'Données temps réel', date_heure: date, date: date.slice(0, 10), heure: date.slice(11, 16)
}));
writeFileSync(join(root, 'national.json'), JSON.stringify([national]));
writeFileSync(join(root, 'regional.json'), JSON.stringify(regions));
const child = spawn(process.execPath, ['server/index.js'], {
  stdio: 'inherit',
  env: {
    ...process.env,
    NODE_ENV: 'production',
    HOST: '127.0.0.1',
    PORT: '4301',
    ENERGY_DB_PATH: join(root, 'energy.sqlite'),
    ENERGY_LEGACY_DIR: root,
    ENERGY_SKIP_LEGACY: '0',
    INGEST_ENABLED: '0',
    UPSTREAM_ENABLED: '0',
    RELEASE_SHA: '0123456789012345678901234567890123456789',
  },
});
let stopping = false;
function stop(signal) {
  if (stopping) return;
  stopping = true;
  child.kill(signal);
}
process.on('SIGINT', () => stop('SIGINT'));
process.on('SIGTERM', () => stop('SIGTERM'));
child.on('exit', (code) => {
  rmSync(root, { force: true, recursive: true });
  process.exitCode = code ?? (stopping ? 0 : 1);
});
child.on('error', (err) => {
  console.error(err);
  rmSync(root, { force: true, recursive: true });
  process.exitCode = 1;
});
