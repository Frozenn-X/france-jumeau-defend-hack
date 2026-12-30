import { NEIGHBORS } from '../../data/neighbors';
import { useAppContext } from '../../context/AppContext';
import { useEnergyData } from '../../hooks/useEnergyData';
import { PlugIcon } from '../Common/Icons';

const finite = v => Number.isFinite(v) ? v : null;
const labelFlow = v => v === null ? 'Indisponible' : v === 0 ? '0 MW · nul' : `${v < 0 ? '← Export' : '→ Import'} ${Math.abs(v).toLocaleString('fr-FR')} MW`;
const color = value => value === null || value === 0 ? 'var(--text-secondary)' : value < 0 ? 'var(--color-export)' : 'var(--color-import)';

export default function ExchangePanel({ nationalData }) {
  const { mode, simulation, setSimulation } = useAppContext();
  const { national } = useEnergyData();
  const latest = nationalData?.[0];
  if (!latest || latest.isForecast || latest.dataKind === 'FORECAST') return <p role="status">Échanges indisponibles pour cet instant. Les prévisions RTE de consommation ne prévoient pas les échanges.</p>;
  const simulated = latest.isSimulation === true || latest.dataKind === 'SIMULATED';
  const controls = mode === 'simulation';
  const base = simulated ? national?.find(record => record.date_heure === latest.date_heure) : latest;
  const exchanges = Object.entries(NEIGHBORS).map(([key, neighbor]) => ({
    key, name: neighbor.name, code: neighbor.code, value: finite(latest[neighbor.key]), base: finite(base?.[neighbor.key]),
    override: simulated ? simulation.importOverrides?.[key] || 'normal' : 'normal',
  }));
  const netCommercial = exchanges.every(item => item.value !== null) ? exchanges.reduce((sum, item) => sum + item.value, 0) : null;
  const netPhysical = finite(latest.ech_physiques);
  const handleOverride = (countryKey, status) => setSimulation(prev => ({ ...prev, importOverrides: { ...(prev.importOverrides || {}), [countryKey]: status } }));

  return (
    <section aria-label="Échanges aux frontières" style={{ display: 'flex', flexDirection: 'column', width: '100%', height: '100%', fontSize: 10, gap: 6 }}>
      <h3 style={{ fontSize: 13, margin: '0 0 4px', borderBottom: '1px solid var(--border-light)', paddingBottom: 4, display: 'flex', alignItems: 'center', gap: 6 }}><PlugIcon size={14} color="var(--text-accent)" />Échanges aux frontières</h3>
      <p style={{ margin: 0, color: 'var(--text-secondary)' }}>{simulated ? 'Scénario théorique, non mesuré.' : 'RTE · observation continentale'} {latest.date_heure && new Date(latest.date_heure).toLocaleString('fr-FR', { timeZone: 'Europe/Paris' })}. Les flux ci-dessous sont commerciaux, pas les flux physiques.</p>
      <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 8, overflowY: 'auto', paddingRight: 2 }}>
        {exchanges.map(ex => <div key={ex.key} style={{ display: 'flex', flexDirection: 'column', gap: 4, padding: 5, border: '1px solid var(--border-light)', borderRadius: 6 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 4 }}>
            <span><b style={{ color: 'var(--text-accent)' }}>{ex.code}</b> {ex.name}</span>
            <b style={{ color: color(ex.value) }}>{labelFlow(ex.value)}</b>
          </div>
          {simulated && <small style={{ color: 'var(--text-secondary)' }}>Commercial initial : {labelFlow(ex.base)}</small>}
          <div aria-hidden="true" style={{ height: 6, background: 'rgba(255,255,255,0.06)', borderRadius: 3, position: 'relative' }}>
            <div style={{ position: 'absolute', left: '50%', height: 6, width: 1, background: '#64748b' }} />
            {ex.value !== null && ex.value !== 0 && <div style={{ position: 'absolute', left: ex.value < 0 ? 'auto' : '50%', right: ex.value < 0 ? '50%' : 'auto', width: `${Math.min(50, Math.abs(ex.value) / 200)}%`, height: 6, background: color(ex.value), borderRadius: 3 }} />}
          </div>
          {controls && <div style={{ display: 'flex', gap: 3 }}>
            {[['normal', 'Normal'], ['blocked', 'Bloqué'], ['reversed', 'Inversé']].map(([value, name]) => <button key={value} disabled={ex.base === null} aria-label={`${ex.name} : ${name}`} aria-pressed={ex.override === value} onClick={() => handleOverride(ex.key, value)} style={{ flex: 1, fontSize: 9, padding: '3px 4px', borderRadius: 3, border: `1px solid ${ex.override === value ? 'var(--text-accent)' : 'var(--border-light)'}`, color: 'var(--text-secondary)', background: ex.override === value ? 'rgba(96,165,250,0.15)' : 'transparent' }}>{name}</button>)}
          </div>}
          {simulated && ex.override !== 'normal' && ex.base !== null && ex.value !== null && <small>Variation commerciale hypothétique : {(ex.value - ex.base).toLocaleString('fr-FR')} MW. Aucune hypothèse sur le mix carbone importé.</small>}
        </div>)}
      </div>
      <div style={{ padding: 8, border: '1px solid var(--border-light)', borderRadius: 6 }}>
        <p style={{ margin: '0 0 4px' }}>Solde commercial {simulated ? 'simulé' : 'mesuré'} : <b style={{ color: color(netCommercial) }}>{labelFlow(netCommercial)}</b></p>
        <p style={{ margin: '0 0 4px' }}>Solde physique {simulated ? 'modélisé' : 'RTE'} : <b style={{ color: color(netPhysical) }}>{labelFlow(netPhysical)}</b></p>
        <small style={{ color: 'var(--text-secondary)' }}>Les deux soldes sont de nature différente et ne sont pas interchangeables.</small>
      </div>
    </section>
  );
}
