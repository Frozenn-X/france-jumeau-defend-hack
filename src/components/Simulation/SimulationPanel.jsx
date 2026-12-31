import FourTwinsLauncher from '../FourTwins/FourTwins';
import { useAppContext } from '../../context/AppContext';
import { REGION_NAMES } from '../../data/regionCenters';
import { REGION_CODES, emptySimulation, productionMW, renewableMW } from '../../utils/energyModel';

const finite = value => typeof value === 'number' && Number.isFinite(value);
const format = (value, units = 'MW') => finite(value) ? Math.round(value).toLocaleString('fr-FR') + ' ' + units : '—';
const signed = (value, units = 'MW') => finite(value) ? (value > 0 ? '+' : '') + format(value,units) : '—';
const thermal = record => record && ['gaz','fioul','charbon'].every(k => finite(record[k])) ? record.gaz + record.fioul + record.charbon : null;
const card = { display: 'flex', flexDirection: 'column', gap: 8, padding: 8, fontSize: 11,
  background: 'rgba(255,255,255,.025)', border: '1px solid var(--border-light)', borderRadius: 8 };
const slider = { width: '100%', accentColor: 'var(--text-accent)' };
const tableRow = { display: 'grid', gridTemplateColumns: '1.2fr 1fr 1fr', gap: 4, alignItems: 'center' };
const button = { background: 'transparent', border: '1px solid var(--border-light)', color: 'var(--text-primary)',
  borderRadius: 6, padding: '4px 8px', cursor: 'pointer' };

function Metric({ label, before, after, unit = 'MW' }) {
  const change = finite(before) && finite(after) ? after-before : null;
  return <div style={tableRow}><span>{label}</span><b>{format(after,unit)}</b><span>{signed(change,unit)}</span></div>;
}

export default function SimulationPanel({ baseline, result }) {
  const { simulation, setSimulation, mode, leaveSimulation } = useAppContext();
  if (mode !== 'simulation') return null;
  const activeRegions = simulation.activeRegions || [];
  const ok = result?.simulationStatus === 'ok';
  const handleToggleRegion = code => {
    setSimulation(prev => ({ ...prev, activeRegions: code === 'all' ? [] :
      prev.activeRegions.includes(code) ? prev.activeRegions.filter(k => k !== code) : [...prev.activeRegions, code] }));
  };
  const sliders = [
    { field: 'windDelta', label: 'Variation de production éolienne', unit: '%', min:-100, max:100 },
    { field: 'solarDelta', label: 'Variation de production solaire', unit: '%', min:-100, max:100 },
    { field: 'tempDelta', label: 'Écart de température', unit: '°C', min:-15, max:15 },
  ];
  return <div style={{ display:'flex', flexDirection:'column', gap:8, width:'100%', height:'100%', fontSize:12, overflowY:'auto' }}>
    <h3 style={{ margin:0 }}>Simulation climat & réseau</h3>
    <FourTwinsLauncher />
    <div role="status" style={{ ...card, borderColor:'#fbbf24', color:'#fbbf24' }}>
      Hypothèse nationale instantanée, non mesurée, non prévisionnelle.
      <span>Référence : {baseline?.date_heure ? new Date(baseline.date_heure).toLocaleString('fr-FR', { timeZone:'Europe/Paris', timeZoneName:'shortOffset' }) : 'indisponible'}</span>
      <span>Température alignée : {finite(result?.base_temperature) ? result.base_temperature.toLocaleString('fr-FR') + ' °C' : 'non disponible'}</span>
      <span>Parc de production daté : {result?.capacity_year ?? 'non disponible'}</span>
    </div>

    <div style={card}>
      <strong>Périmètre des variations de production et de demande</strong>
      <div style={{ display:'flex', flexWrap:'wrap', gap:4, maxHeight:90, overflowY:'auto' }}>
        <button style={button} aria-pressed={!activeRegions.length} onClick={() => handleToggleRegion('all')}>France continentale</button>
        {REGION_CODES.map(code => <button key={code} style={button} aria-pressed={activeRegions.includes(code)}
          onClick={() => handleToggleRegion(code)}>{REGION_NAMES[code]}</button>)}
      </div>
      Une région exige des observations synchronisées à l'instant de référence. Les variations nationales ne dépendent pas de la couverture régionale.
    </div>

    <div style={card}>
      {sliders.map(item => <label key={item.field}>
        <span style={{ display:'flex', justifyContent:'space-between' }}>{item.label}<strong>{simulation[item.field]} {item.unit}</strong></span>
        <input style={slider} type="range" min={item.min} max={item.max} value={simulation[item.field]}
          onChange={e => setSimulation(prev=>({...prev,[item.field]: Number(e.target.value)}))} />
      </label>)}
      <small>La production éolienne/solaire varie en puissance (pas en vitesse du vent ou irradiance); la température agit via un modèle thermosensible simplifié, continu, et nécessite une mesure météo alignée.</small>
    </div>

    {!ok && <div role="alert" style={card}>{result?.simulationWarnings?.join(' ') || 'Référence nationale indisponible. Aucun résultat de simulation affiché.'}</div>}
    {ok && <div style={card} aria-label="Résultats de la simulation">
      <div style={tableRow}><strong>Métrique</strong><strong>Simulé</strong><strong>Variation</strong></div>
      <Metric label="Production" before={productionMW(baseline)} after={productionMW(result)} />
      <Metric label="Renouvelable estimé" before={renewableMW(baseline)} after={renewableMW(result)} />
      <Metric label="Éolien" before={baseline.eolien} after={result.eolien} />
      <Metric label="Solaire" before={baseline.solaire} after={result.solaire} />
      <Metric label="Demande" before={baseline.consommation} after={result.consommation} />
      <Metric label="Thermique fossile" before={thermal(baseline)} after={thermal(result)} />
      <Metric label="Échanges nets physiques (est.)" before={baseline.ech_physiques} after={result.ech_physiques} />
      <Metric label="CO₂ production (est.)" before={baseline.taux_co2} after={result.taux_co2} unit="gCO₂eq/kWh" />
      <Metric label="Pompage STEP additionnel" before={0} after={result.step_pumping} />
      <Metric label="Écrêtage éolien + solaire" before={0} after={result.curtailment} />
      <Metric label="Déficit non compensé (modèle)" before={0} after={result.grid_stress} />
      <Metric label="Surplus non compensé (modèle)" before={0} after={result.surplus} />
      <Metric label="Résidu de bilan" before={result.baseline_balance_residual} after={result.balance_residual} />
      <small>
        Résidu = production + échanges physiques + stockage signé − demande − pompage additionnel.
        La variation du résidu correspond au surplus ou déficit non compensé; le résidu de référence est conservé.
      </small>
    </div>}

    {ok && (result.grid_stress > 0 || result.surplus > 0) && <div role="alert" style={card}>
      {result.grid_stress > 0 ? 'Déficit simulé non compensé : ' + format(result.grid_stress) : 'Surplus simulé non compensé : ' + format(result.surplus)}.
      Ce résultat pédagogique n'est ni une prévision de coupure, ni un signal EcoWatt.
    </div>}
    {ok && result.simulationWarnings.length > 0 && <ul style={{ ...card, margin:0, paddingLeft:24 }}>
      {result.simulationWarnings.map(warning => <li key={warning}>{warning}</li>)}
    </ul>}
    <div style={card}>
      <strong>Hypothèses et limites</strong>
      <small>Gradients thermiques illustratifs de 2 400 MW/°C (chauffage sous 15°C) et 800 MW/°C (climatisation au-dessus de 25°C). Ajustement thermique borné par parc daté, ordre gaz/fioul/charbon. Aucun calcul de disponibilité centrale, fréquence, capacité de transit réelle, prix de marché ni énergie de stockage sur un horizon.</small>
      <a href="https://www.rte-france.com/donnees-publications/eco2mix-donnees-temps-reel/emissions-co2-par-kwh-produit-france" target="_blank" rel="noopener noreferrer">Méthode carbone RTE</a>
      <a href="https://odre.opendatasoft.com/explore/dataset/parc-prod-par-filiere/information/" target="_blank" rel="noopener noreferrer">Parc annuel ODRÉ</a>
    </div>
    <button style={button} onClick={() => setSimulation(emptySimulation())}>Réinitialiser la simulation</button>
    <button style={button} onClick={() => leaveSimulation()}>Revenir aux données live</button>
  </div>;
}
