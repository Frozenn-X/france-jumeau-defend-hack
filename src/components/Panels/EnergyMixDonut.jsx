import { useEnergyData } from '../../hooks/useEnergyData';
import { productionMW } from '../../utils/energyModel.js';

const FILIERES = [
  ['nucleaire', 'Nucléaire', '#8b5cf6'], ['eolien', 'Éolien', '#0ea5e9'], ['solaire', 'Solaire', '#f59e0b'],
  ['hydraulique', 'Hydraulique', '#3b82f6'], ['gaz', 'Gaz', '#f97316'], ['bioenergies', 'Bioénergies', '#10b981'],
  ['fioul', 'Fioul', '#94a3b8'], ['charbon', 'Charbon', '#475569'],
];
const fmt = v => Number.isFinite(v) ? v.toLocaleString('fr-FR') : '—';
const time = record => record?.date_heure && Number.isFinite(Date.parse(record.date_heure)) ? new Date(record.date_heure).toLocaleString('fr-FR', { timeZone: 'Europe/Paris' }) : 'date inconnue';

export default function EnergyMixDonut({ data }) {
  const { national } = useEnergyData();
  const latest = data?.[0];
  const simulated = latest?.isSimulation === true || latest?.dataKind === 'SIMULATED';
  const total = productionMW(latest);
  const base = simulated ? national?.find(record => record.date_heure === latest.date_heure) : null;
  if (!latest || latest.isForecast || latest.dataKind === 'FORECAST' || latest.simulationStatus === 'unavailable') return <p role="status">Mix de production indisponible.</p>;

  const validTotal = Number.isFinite(total) && total > 0 && FILIERES.every(([key]) => Number.isFinite(latest[key]) && latest[key] >= 0);
  let offset = 0;
  const segments = validTotal ? FILIERES.filter(([key]) => latest[key] > 0).map(([key, , color]) => {
    const start = offset;
    offset += latest[key] / total * 100;
    return `${color} ${start}% ${offset}%`;
  }) : [];
  const gradient = segments.length ? `conic-gradient(${segments.length === 1 ? `${segments[0]}, ${segments[0].split(' ')[0]} 100%` : segments.join(', ')})` : '#334155';
  const maxVal = Math.max(1, ...FILIERES.flatMap(([key]) => [base?.[key], latest[key]]).filter(Number.isFinite));
  return (
    <section style={{ width: '100%', display: 'flex', flexDirection: 'column', gap: 6 }} aria-label="Mix électrique national">
      <h3 style={{ fontSize: 12, margin: 0, borderBottom: '1px solid var(--border-light)', paddingBottom: 4 }}>Mix de production {simulated ? 'simulé' : 'RTE'}</h3>
      <small style={{ color: 'var(--text-secondary)', fontSize: 9 }}>Continental · {simulated ? 'référence' : 'observation'} : {time(latest)}.</small>
      {!validTotal && <p role="status" style={{ fontSize: 11 }}>Total ou répartition indisponible : données incomplètes ou production nulle.</p>}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8 }}>
        {!simulated && validTotal && <div role="img" aria-label={`Mix de production totale : ${fmt(total)} MW`} style={{ minWidth: 105, width: 130, aspectRatio: 1, borderRadius: '50%', display: 'grid', placeItems: 'center', background: gradient }}><div style={{ width: '68%', height: '68%', borderRadius: '50%', background: '#111827', display: 'grid', placeContent: 'center', textAlign: 'center', color: '#f9fafb', fontWeight: 'bold', fontSize: 12 }}>{(total / 1000).toFixed(1)} GW<small style={{ fontSize: 9, color: '#9ca3af' }}>Prod. totale</small></div></div>}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 4, flex: 1, fontSize: 10 }}>
          {simulated && <small style={{ color: 'var(--text-secondary)' }}>Référence → simulation (MW)</small>}
          {FILIERES.map(([key, name, color]) => {
            const value = latest[key];
            const reference = base?.[key];
            return <div key={key}>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 4 }}><span style={{ display: 'flex', alignItems: 'center', gap: 4 }}><span aria-hidden="true" style={{ width: 8, height: 8, background: color, borderRadius: '50%' }} />{name}</span><b>{simulated ? `${fmt(reference)} → ` : ''}{fmt(value)}{!simulated && validTotal ? ` · ${(100 * value / total).toFixed(1)}%` : ''}</b></div>
              {simulated && Number.isFinite(value) && <div aria-hidden="true" style={{ height: 3, borderRadius: 2, marginTop: 2, width: `${Math.max(0, value / maxVal * 100)}%`, background: color }} />}
            </div>;
          })}
        </div>
      </div>
      <small style={{ fontSize: 9, color: 'var(--text-secondary)' }}>Hydraulique inclut le turbinage STEP. Bioénergies inclut la fraction non renouvelable des déchets. Les batteries et le pompage sont suivis séparément.</small>
      <details style={{ color: 'var(--text-secondary)', fontSize: 10 }}><summary>Détail des filières (MW)</summary>
        <dl style={{ display: 'grid', gridTemplateColumns: '1fr auto', gap: 2, margin: '4px 0' }}>
          {[
            ['hydraulique_lacs', 'Hydro · lacs'], ['hydraulique_fil_eau_eclusee', 'Hydro · fil de l’eau'], ['hydraulique_step_turbinage', 'Hydro · turbinage STEP'],
            ['eolien_terrestre', 'Éolien terrestre'], ['eolien_offshore', 'Éolien en mer'], ['bioenergies_biomasse', 'Bio · biomasse'],
            ['bioenergies_biogaz', 'Bio · biogaz'], ['bioenergies_dechets', 'Bio · déchets'],
          ].map(([key, name]) => <div key={key} style={{ display: 'contents' }}><dt>{name}</dt><dd style={{ margin: 0 }}>{simulated ? `${fmt(base?.[key])} → ` : ''}{fmt(latest[key])}</dd></div>)}
        </dl><small>Sous-filières publiées ou modélisées, non additionnées une deuxième fois au total.</small>
      </details>
    </section>
  );
}
