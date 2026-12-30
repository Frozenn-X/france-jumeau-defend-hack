import { useQuery } from '@tanstack/react-query';

const display = (value, unit) => Number.isFinite(value) ? `${value.toLocaleString('fr-FR')} ${unit}` : '—';
const instant = date => date ? new Date(date).toLocaleString('fr-FR', { timeZone: 'Europe/Paris' }) : 'Inconnu';
const sourceStatus = source => source?.status === 'stale' ? 'Source perturbée · dernière valeur connue' : source?.data ? '' : 'Données indisponibles';

export default function ObservatoryPanel({ nationalData = [], corsicaOnly = false }) {
  const { data, isLoading } = useQuery({
    queryKey: ['energy', 'observatory'],
    queryFn: async ({ signal }) => {
      const response = await fetch('/api/energy/observatory', { signal });
      if (!response.ok) throw new Error('Observatoire indisponible');
      return response.json();
    },
    staleTime: 5 * 60000, retry: 1,
  });
  const corsica = data?.corsica?.data;
  const monthly = data?.renewableMonth?.data;
  const live = nationalData[0];
  const measured = live && !live.isForecast && live.dataKind !== 'FORECAST' && !live.isSimulation && live.dataKind !== 'SIMULATED';
  return (
    <section aria-label="Observatoire des données" style={{ fontSize: 12, lineHeight: 1.5, color: '#cbd5e1' }}>
      {isLoading && <p role="status">Chargement des sources…</p>}
      <h3 style={{ marginBottom: 4 }}>Corse · système EDF SEI</h3>
      <p>Territoire distinct du réseau RTE continental. Ces valeurs ne sont pas additionnées aux données nationales.</p>
      {corsica ? (
        <>
          <p>Mix total EDF : <b>{display(corsica.total, 'MW')}</b> · {corsica.estimate || 'statut non communiqué'}</p>
          <dl>
            <dt>Thermique</dt><dd>{display(corsica.thermal, 'MW')}</dd>
            <dt>Hydraulique</dt><dd>{display(corsica.hydro, 'MW')}</dd>
            <dt>ENR distribuées</dt><dd>{display(corsica.distributedRenewable, 'MW')}</dd>
            <dt>Liaisons</dt><dd>{display(corsica.exchanges, 'MW')}</dd>
            <dt>Solde stockage</dt><dd>{display(corsica.storageBalance, 'MW')}</dd>
          </dl>
          <p>Observation : {instant(corsica.date)} · {corsica.status === 'fresh' ? 'récente' : 'ancienne'}. La consommation n’est pas fournie.</p>
          <a href={corsica.source} target="_blank" rel="noreferrer">Source EDF Corse</a>
        </>
      ) : <p>{sourceStatus(data?.corsica)}</p>}
      {data?.corsica?.status === 'stale' && <p role="status">{sourceStatus(data.corsica)}</p>}
      {corsicaOnly && <p><a href="https://opendata-corse.edf.fr/datasets/ecorsicawatt" target="_blank" rel="noreferrer">Signal eCorsicaWatt (source EDF)</a></p>}
      {!corsicaOnly && <>
        <hr /><h3>Énergies renouvelables · bilan mensuel</h3>
        {monthly ? <>
          <p>RTE · {monthly.month} (pas une mesure en direct)</p>
          <p>Facteur de charge moyen : éolien {display(monthly.windCapacity, '%')} · solaire {display(monthly.solarCapacity, '%')}</p>
          <p>Taux de couverture moyen : éolien {display(monthly.windCoverage, '%')} · solaire {display(monthly.solarCoverage, '%')}</p>
          <a href={monthly.source} target="_blank" rel="noreferrer">Source RTE/ODRÉ</a>
        </> : <p>{sourceStatus(data?.renewableMonth)}</p>}
        {data?.renewableMonth?.status === 'stale' && <p role="status">{sourceStatus(data.renewableMonth)}</p>}
        <hr /><h3>Stockage électrique national</h3>
        {measured ? <><p>Pompage STEP : {display(live.pompage, 'MW')} · Charge batteries : {display(live.stockage_batterie, 'MW')} · Décharge : {display(live.destockage_batterie, 'MW')}</p><p>Observation RTE : {instant(live.date_heure)} · convention de signe de la source (charges négatives).</p></> : <p>Mesure indisponible pour le mode courant.</p>}
        <hr /><h3>EcoGaz · réseau gazier</h3>
        <p>Signal gazier, indépendant d’EcoWatt (électricité).</p>
        {data?.ecogaz?.data ? <>
          {data.ecogaz.data.map(day => <p key={day.date}>{day.date} : {day.color || 'indisponible'}</p>)}
          <a href={data.ecogaz.data[0]?.source} target="_blank" rel="noreferrer">Source EcoGaz/ODRÉ</a>
        </> : <p>{sourceStatus(data?.ecogaz)}</p>}
        {data?.ecogaz?.status === 'stale' && <p role="status">{sourceStatus(data.ecogaz)}</p>}
      </>}
    </section>
  );
}
