import { useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import './PredictiveTwin.css';

const METRICS = { demand: ['Consommation', '#93c5fd'], wind: ['Éolien', '#5eead4'], solar: ['Solaire', '#fbbf24'] };
const MODELS = { persistence: 'Dernière mesure (persistance)', 'daily-naive': 'Dernier même créneau UTC', 'daily-median': 'Médiane quotidienne UTC', 'weekly-median': 'Médiane hebdomadaire UTC' };
const number = n => Number.isFinite(n) ? new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 1 }).format(n) : '—';
const utc = value => value ? new Date(value).toLocaleString('fr-FR', { timeZone: 'UTC', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) + ' UTC' : '—';
const valid = Number.isFinite;

// Every missing sample interrupts the path; nothing is interpolated across gaps.
function segments(points, getValue) {
  const groups = [];
  let group = [];
  points.forEach((point, index) => {
    const value = getValue(point);
    if (!valid(value)) {
      if (group.length) groups.push(group);
      group = [];
    } else group.push({ index, value });
  });
  if (group.length) groups.push(group);
  return groups;
}

function ForecastChart({ points, metric }) {
  const [label, color] = METRICS[metric];
  const max = Math.max(1, ...points.flatMap(p => [p[metric]?.predictedMw, p[metric]?.p90Mw, metric === 'demand' ? p.officialDemandMw : null]).filter(valid));
  const tick = Math.max(1, Math.ceil(max / 4 / 100) * 100);
  const ceiling = tick * 4;
  const x = i => 66 + i / Math.max(1, points.length - 1) * 628;
  const y = value => 190 - value / ceiling * 162;
  const path = group => group.map((p, i) => (i ? 'L' : 'M') + x(p.index) + ',' + y(p.value)).join(' ');
  const bands = [];
  let band = [];
  points.forEach((p, index) => {
    if (valid(p[metric]?.p10Mw) && valid(p[metric]?.p90Mw)) band.push({ index, low: p[metric].p10Mw, high: p[metric].p90Mw });
    else if (band.length) { bands.push(band); band = []; }
  });
  if (band.length) bands.push(band);
  const actual = segments(points, point => point[metric]?.predictedMw);
  const official = metric === 'demand' ? segments(points, p => p.officialDemandMw) : [];
  return <svg viewBox="0 0 720 235" role="img" aria-label={'Projection ' + label + ' en MW, axe UTC'} className="predictive-chart">
    {[0, 1, 2, 3, 4].map(n => <g key={n}>
      <line x1="66" x2="694" y1={y(n * tick)} y2={y(n * tick)} stroke="#334155" strokeDasharray="3 5" />
      <text x="58" y={y(n * tick) + 4} textAnchor="end" fill="#cbd5e1" fontSize="11">{number(n * tick)}</text>
    </g>)}
    <text x="10" y="12" fill="#cbd5e1" fontSize="11">MW</text>
    {bands.map((group, i) => <polygon key={i} points={[...group.map(p => x(p.index) + ',' + y(p.high)), ...[...group].reverse().map(p => x(p.index) + ',' + y(p.low))].join(' ')} fill={color} fillOpacity=".18" />)}
    {actual.map((group, i) => group.length === 1 ? <circle key={i} cx={x(group[0].index)} cy={y(group[0].value)} r="3" fill={color} /> : <path key={i} d={path(group)} stroke={color} strokeWidth="2.5" fill="none" />)}
    {official.map((group, i) => group.length === 1 ? <circle key={i} cx={x(group[0].index)} cy={y(group[0].value)} r="3" fill="#f1f5f9" /> : <path key={i} d={path(group)} stroke="#f1f5f9" strokeWidth="1.8" strokeDasharray="6 5" fill="none" />)}
    {points.length > 0 && <><text x="66" y="211" fill="#cbd5e1" fontSize="10">{utc(points[0].at)}</text>
      {points.length > 1 && <text x="694" y="211" textAnchor="end" fill="#cbd5e1" fontSize="10">{utc(points.at(-1).at)}</text>}</>}
  </svg>;
}

export function PredictiveTwinView({ data, isLoading = false, isError = false, onRefresh }) {
  const [metric, setMetric] = useState('demand');
  const [horizon, setHorizon] = useState(48);
  if (isLoading) return <p role="status">Calcul de la projection…</p>;
  if (isError || !data || data.status !== 'available') return <div role="status" className="predictive-notice">
    <strong>Projection indisponible</strong>
    <p>{data?.reason === 'stale_observations' ? 'La dernière mesure est trop ancienne. Attendez la prochaine mesure RTE.' : 'Pas de données nationales récentes sur la grille native de 30 minutes.'}</p>
    {onRefresh && <button className="predictive-action" onClick={onRefresh}>Réessayer</button>}
  </div>;
  const meta = data.metrics[metric];
  const points = data.points.slice(0, horizon * 2);
  const values = points.map(p => p[metric]?.predictedMw).filter(valid);
  const hasInterval = points.some(p => valid(p[metric]?.p10Mw) && valid(p[metric]?.p90Mw));
  const hasPastGap = points.some(p => p.period === 'unobserved-past');
  const officialCount = metric === 'demand' ? points.filter(p => valid(p.officialDemandMw)).length : 0;
  const hasOfficial = officialCount > 0;
  const rejected = meta?.validation?.status === 'rejected';
  const reference = rejected || meta?.display?.kind === 'reference';
  return <div className="predictive-body">
    <div className="predictive-top">
      <div><p className="predictive-eyebrow">Jumeau statistique · France continentale</p>
        <p>Dernière mesure : <time dateTime={data.anchorAt}>{utc(data.anchorAt)}</time><br />Calcul : <time dateTime={data.generatedAt}>{utc(data.generatedAt)}</time></p>
      </div>
      {onRefresh && <button className="predictive-action" onClick={onRefresh}>Actualiser</button>}
      <div className="predictive-tabs" aria-label="Horizon">
        {[24, 48].map(n => <button key={n} onClick={() => setHorizon(n)} aria-pressed={horizon === n}>{n} h</button>)}
      </div>
    </div>
    <div className="predictive-tabs" aria-label="Série à afficher">
      {Object.entries(METRICS).map(([key, [label]]) => <button key={key} onClick={() => setMetric(key)} aria-pressed={metric === key}>{label}</button>)}
    </div>
    <div className="predictive-summary">
      <div><span>Première estimation</span><strong>{number(points[0]?.[metric]?.predictedMw)} MW</strong></div>
      <div><span>Pic sur {horizon} h</span><strong>{number(values.length ? Math.max(...values) : null)} MW</strong></div>
      <div><span>Méthode</span><strong className="predictive-model">{MODELS[meta?.model] ?? 'Indisponible'}</strong></div>
    </div>
    <p className="predictive-note">Projection locale : {values.length}/{points.length} créneaux disponibles. {metric === 'demand' && <>Prévision RTE : {officialCount}/{points.length} créneaux disponibles, pas de prolongement inventé.</>}</p>
    {!values.length && <p role="status" className="predictive-notice">Aucune projection disponible pour cette série. L’historique requis est absent.</p>}
    {(values.length > 0 || hasOfficial) && <>
      <ForecastChart points={points} metric={metric} />
      <div className="predictive-legend">
        {values.length > 0 && <span><i style={{ background: METRICS[metric][1] }} />{reference ? 'Référence brute (non validée)' : 'Projection statistique'}</span>}
        {hasInterval && <span><i style={{ background: METRICS[metric][1], opacity: .35 }} />P10–P90</span>}
        {hasOfficial && <span><i className="predictive-dashed" />RTE : consommation uniquement</span>}
      </div>
    </>}
    {hasPastGap && <p className="predictive-note">Les créneaux entre la dernière mesure et l’heure actuelle sont des estimations non observées, pas des mesures.</p>}
    <section className="predictive-validation" aria-label="Validation du modèle">
      <h3>Qualité et incertitude</h3>
      {data.trainingHistory?.status === 'backfilling' && <p>Enrichissement historique en cours : {number(data.trainingHistory.remainingDays)} jours à examiner.</p>}
      {data.trainingHistory?.status === 'error' && <p>Enrichissement historique temporairement indisponible.</p>}
      {meta?.validation?.status === 'rejected' && <p className='predictive-warning'>Candidat rejeté : erreur supérieure à une référence simple. {meta.model ? 'Référence brute affichée, sans intervalle ; ce n’est pas un nouveau modèle validé.' : 'Aucune projection retenue.'}</p>}
      {meta?.qualityGate === 'interval_coverage_below_70' && <p className='predictive-warning'>Intervalle non retenu : couverture inférieure au seuil de qualité de 70 %.</p>}
      {reference && metric === 'wind' && <p>La persistance répète la dernière puissance : une courbe plate est attendue. Aucune prévision météo du vent n'est utilisée.</p>}
      {meta?.historyCoverage && <p>Historique disponible : {number(meta.historyCoverage.availableSlots)} / {number(meta.historyCoverage.expectedSlots)} créneaux sur 84 jours.</p>}
      {meta?.validation?.status === 'insufficient' || meta?.evaluation?.status !== 'available' ?
        <p className="predictive-warning">Projection non validée sur une période de test suffisante. Pas d’intervalle probabiliste affiché.</p> :
        <dl>{reference && valid(meta?.display?.maeMw) && <div><dt>Erreur de la référence affichée</dt><dd>{number(meta.display.maeMw)} MW</dd></div>}<div><dt>Erreur du candidat {rejected ? 'rejeté' : 'testé'} ({MODELS[meta.evaluation.model] ?? 'méthode inconnue'})</dt><dd>{number(meta.evaluation.maeMw)} MW</dd></div>
          <div><dt>Persistance (mêmes mesures)</dt><dd>{number(meta.evaluation.persistenceMaeMw)} MW</dd></div>
          {valid(meta.evaluation.seasonalNaiveMaeMw) && <div><dt>Dernier même créneau UTC</dt><dd>{number(meta.evaluation.seasonalNaiveMaeMw)} MW</dd></div>}
          <div><dt>Origines du test</dt><dd>{number(meta.evaluation.origins)}{meta.evaluation.targetCoverage && ' / ' + number(meta.evaluation.targetCoverage.expectedOrigins)}</dd></div>
          {meta.evaluation.targetCoverage && <><div><dt>Paires origine-cible</dt><dd>{number(meta.evaluation.sampleCount)} / {number(meta.evaluation.targetCoverage.expectedPairs)}</dd></div><div><dt>Instants cibles distincts</dt><dd>{number(meta.evaluation.targetCoverage.distinctTargets)}</dd></div></>}
          {hasInterval && !rejected && valid(meta.evaluation.intervalCoverage) && <div><dt>Couverture P10–P90 mesurée</dt><dd>{number(meta.evaluation.intervalCoverage)} %</dd></div>}
        </dl>}
      {rejected && valid(meta?.evaluation?.intervalCoverage) && <p>Couverture du candidat rejeté : {number(meta.evaluation.intervalCoverage)} %. Non applicable à la référence affichée.</p>}
      {meta?.evaluation?.start && <p>Test chronologique : {utc(meta.evaluation.start)} → {utc(meta.evaluation.end)}. Origines quotidiennes à {meta.evaluation.originTimeUtc} UTC.</p>}
      <p>Évaluation rétrospective sur les mesures disponibles aujourd’hui, révisions incluses. Pas de reconstitution de prévisions historiques ni d’utilisation de météo future observée. Les origines à 48 h se chevauchent.</p>
      {metric === 'demand' && <p>{hasOfficial ? <>Prévision RTE récupérée : {utc(data.official.fetchedAt)}. Heure d’émission inconnue, comparaison non rétrotestée.</> : 'Comparaison RTE indisponible sur ces instants.'}</p>}
      <p>Sources RTE/ODRÉ : <a href="https://odre.opendatasoft.com/explore/dataset/eco2mix-national-tr/" target="_blank" rel="noreferrer">temps réel</a> · <a href="https://odre.opendatasoft.com/explore/dataset/eco2mix-national-cons-def/" target="_blank" rel="noreferrer">consolidées</a>. Pas de prévision de production officielle dans cette source.</p>
    </section>
    <details className="predictive-table">
      <summary>Valeurs à 30 min ({points.length})</summary>
      <div><table><thead><tr><th>Instant UTC</th><th>Projection MW</th>{hasInterval && <><th>P10</th><th>P90</th></>}{hasOfficial && <th>RTE MW</th>}</tr></thead>
        <tbody>{points.map(p => <tr key={p.at}><th scope="row"><time dateTime={p.at}>{utc(p.at)}</time>{p.period === 'unobserved-past' ? ' *' : ''}</th><td>{number(p[metric]?.predictedMw)}</td>{hasInterval && <><td>{number(p[metric]?.p10Mw)}</td><td>{number(p[metric]?.p90Mw)}</td></>}{hasOfficial && <td>{number(p.officialDemandMw)}</td>}</tr>)}</tbody></table></div>
    </details>
  </div>;
}

export function PredictiveTwinDialog({ onClose }) {
  const dialog = useRef(null);
  useEffect(() => {
    const element = dialog.current;
    element.showModal();
  }, []);
  const query = useQuery({ queryKey: ['energy', 'predictive-twin'], queryFn: async ({ signal }) => {
    const response = await fetch('/api/energy/predictive', { signal });
    if (!response.ok) throw new Error('Projection indisponible');
    return response.json();
  }, retry: false, staleTime: 60_000 });
  return <dialog ref={dialog} onClose={onClose} className="predictive-dialog" aria-labelledby="predictive-title">
    <header className="predictive-header">
      <div><p className="predictive-eyebrow">Analyse prospective</p><h2 id="predictive-title">Predictive Twin</h2></div>
      <button onClick={() => dialog.current.close()} className="predictive-close" aria-label="Fermer le jumeau prédictif">×</button>
    </header>
    <PredictiveTwinView data={query.data} isLoading={query.isPending} isError={query.isError} onRefresh={() => query.refetch()} />
  </dialog>;
}
