import { useEffect, useRef, useState } from 'react';
import { useAppContext } from '../../context/AppContext';
import { utcKey, useEnergyData } from '../../hooks/useEnergyData';
import './TimeMachine.css';

const DAY = 86400000;
const formatMW = value => `${value.toLocaleString('fr-FR')} MW`;
const utcLabel = at => at.replace('T', ' ').slice(0, 16) + ' UTC';
const exactDate = at => typeof at === 'string' && Number.isFinite(Date.parse(at)) && new Date(at).toISOString() === at;

function checkReplay(body, at, hours) {
  const start = Date.parse(at) - hours * 3600000;
  if (body?.at !== at || body.hours !== hours || body.from !== new Date(start).toISOString() ||
      !Array.isArray(body.points) || body.source?.name !== 'RTE/ODRÉ éCO2mix national') throw Error('Replay incohérent');
  let previous = start - 1;
  for (const point of body.points) {
    const time = Date.parse(point.at);
    if (!exactDate(point.at) || time <= previous || time > Date.parse(at) || !Number.isFinite(point.consumptionMW) ||
        (point.previousDay !== null && (!exactDate(point.previousDay?.at) || Date.parse(point.previousDay.at) !== time - DAY || !Number.isFinite(point.previousDay.consumptionMW)))) throw Error('Replay incohérent');
    previous = time;
  }
  return body;
}

function ReplayPlot({ data, index }) {
  const values = data.points.flatMap(point => [point.consumptionMW, point.previousDay?.consumptionMW].filter(Number.isFinite));
  const min = Math.min(0, ...values), max = Math.max(1, ...values);
  const y = raw => 100 - 86 * (raw - min) / (max - min);
  const x = at => 5 + 310 * (Date.parse(at) - Date.parse(data.from)) / (Date.parse(data.at) - Date.parse(data.from));
  return <svg className="replay-plot" viewBox="0 0 320 110" role="img" aria-label="Consommation mesurée en MW et observation à J moins un, points sans interpolation">
    <path d="M5 100H315" stroke="#64748b" fill="none" />
    {data.points.map((point, i) => <g key={point.at}>
      {point.previousDay && <circle cx={x(point.at)} cy={y(point.previousDay.consumptionMW)} r="2.2" fill="#a78bfa" />}
      <circle cx={x(point.at)} cy={y(point.consumptionMW)} r={i === index ? 4 : 2.2} fill="#38bdf8" stroke={i === index ? '#fff' : 'none'} />
    </g>)}
  </svg>;
}

export default function TimeMachine({ onClose }) {
  const { selectInstant } = useAppContext();
  const { at, national, observations, isLoading } = useEnergyData();
  const [end, setEnd] = useState(() => (at ?? new Date().toISOString()).slice(0, 16));
  const [hours, setHours] = useState(24);
  const [data, setData] = useState(null);
  const [index, setIndex] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [windowRevised, setWindowRevised] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const request = useRef(null);
  const closeButton = useRef(null);
  useEffect(() => { closeButton.current?.focus(); }, []);
  useEffect(() => () => request.current?.abort(), []);
  const point = data?.points[index];
  const actual = national[0];
  const available = Boolean(point && utcKey(actual) === point.at);
  const snapshotNature = row => typeof row?.nature === 'string' && row.nature.trim() ? row.nature : null;
  const currentRevised = available && (actual.consommation !== point.consumptionMW || snapshotNature(actual) !== point.nature);
  const expectedPriorAt = point ? new Date(Date.parse(point.at) - DAY).toISOString() : null;
  const exactPrior = available ? observations?.find(row => utcKey(row) === expectedPriorAt) : null;
  const priorRevised = available && (Boolean(exactPrior) !== Boolean(point.previousDay) ||
    (exactPrior && (exactPrior.consommation !== point.previousDay.consumptionMW || snapshotNature(exactPrior) !== point.previousDay.nature)));
  if (!windowRevised && (currentRevised || priorRevised)) setWindowRevised(true);
  const revised = windowRevised || currentRevised || priorRevised;

  function select(index) {
    const row = data?.points[index];
    if (!row) return;
    setIndex(index);
    selectInstant({ kind: 'observation', at: row.at });
  }
  if (playing && ((!isLoading && !available) || revised || index >= data.points.length - 1)) setPlaying(false);
  useEffect(() => {
    if (!playing || !available || revised || index >= data.points.length - 1) return;
    const timer = setTimeout(() => {
      setIndex(index + 1);
      selectInstant({ kind: 'observation', at: data.points[index + 1].at });
    }, 1500);
    return () => clearTimeout(timer);
  }, [playing, available, revised, index, data, selectInstant]);

  async function load(event) {
    event.preventDefault();
    setPlaying(false);
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    setBusy(true); setError(null); setData(null); setWindowRevised(false);
    try {
      const raw = end.length === 16 ? end + ':00Z' : end + 'Z';
      const instant = new Date(raw).toISOString();
      const response = await fetch('/api/energy/replay?' + new URLSearchParams({ at: instant, hours: String(hours) }), { signal: controller.signal, cache: 'no-store' });
      if (!response.ok) throw Error('Replay indisponible');
      const body = checkReplay(await response.json(), instant, hours);
      if (controller.signal.aborted) return;
      setData(body); setIndex(0);
      if (body.points.length) selectInstant({ kind: 'observation', at: body.points[0].at });
    } catch (error) {
      if (!controller.signal.aborted) setError(error.message === 'Invalid time value' ? 'Date UTC invalide.' : 'Replay indisponible.');
    } finally { if (!controller.signal.aborted) setBusy(false); }
  }

  return <section className="time-machine" aria-label="Time Machine historique">
    <header><div><span className="replay-overline">FRANCE JUMEAU / ARCHIVES</span><h2>Time Machine</h2></div><button ref={closeButton} type="button" onClick={onClose} aria-label="Fermer le replay et revenir au direct">Retour au direct ×</button></header>
    <form onSubmit={load}>
      <label>Fin de fenêtre UTC<input type="datetime-local" required value={end} onChange={event => setEnd(event.target.value)} /></label>
      <label>Durée du replay<select value={hours} onChange={event => setHours(Number(event.target.value))}><option value="24">24 h</option><option value="48">48 h</option></select></label>
      <button type="submit" disabled={busy}>Charger le replay</button>
    </form>
    {busy && <p role="status">Chargement des observations… La sélection précédente est conservée.</p>}
    {error && <p role="alert">{error} La sélection précédente est conservée.</p>}
    {data && <>
      <p className="replay-window">{utcLabel(data.from)} → {utcLabel(data.at)} · {data.points.length} observations natives</p>
      {!point && <p role="status">Aucune observation pour cette fenêtre. La sélection précédente est conservée.</p>}
      {point && <>
        {!revised && <ReplayPlot data={data} index={index} />}
        {!revised && <p className="replay-legend"><span>● Observation</span> <span>● J−1 exact (24 h UTC)</span></p>}
        <div className="replay-current"><div><time dateTime={point.at}>{utcLabel(point.at)}</time><strong>{currentRevised ? formatMW(actual.consommation) : formatMW(point.consumptionMW)}</strong><small>{(currentRevised ? snapshotNature(actual) : point.nature) ?? 'Nature non renseignée'}</small></div><div><small>J−1 exact</small>{revised ? <small>Comparaison à recharger.</small> : point.previousDay ? <><strong>{formatMW(point.previousDay.consumptionMW)}</strong><small>{utcLabel(point.previousDay.at)} · {point.previousDay.nature ?? 'Nature non renseignée'}</small><small>Écart : {formatMW(point.consumptionMW - point.previousDay.consumptionMW)}</small></> : <small>Aucune mesure à J−1 exact.</small>}</div></div>
        {revised && <p role="alert">{priorRevised ? 'Observation J−1 révisée, ajoutée ou retirée' : currentRevised ? 'Observation révisée' : 'Fenêtre de replay révisée'} depuis le chargement. Rechargez la fenêtre pour comparer.</p>}
        {isLoading && <p role="status">Chargement du snapshot exact de la carte…</p>}{!available && !isLoading && <p role="status">Snapshot de la carte indisponible à cet instant.</p>}
        <label className="replay-slider">Observation {index + 1} / {data.points.length}<input type="range" min="0" max={data.points.length - 1} value={index} aria-valuetext={utcLabel(point.at)} onChange={e => { setPlaying(false); select(Number(e.target.value)); }} /></label>
        <div className="replay-controls"><button disabled={index === 0} onClick={() => { setPlaying(false); select(index - 1); }} aria-label="Observation précédente">‹</button><button disabled={index >= data.points.length - 1 || !available || revised} onClick={() => setPlaying(value => !value)}>{playing ? 'Pause' : 'Lire le replay'}</button><button disabled={index >= data.points.length - 1} onClick={() => { setPlaying(false); select(index + 1); }} aria-label="Observation suivante">›</button></div>
        {!revised && data.annotation && <p className="replay-annotation">Plus fort écart mesuré sur deux points successifs de même nature/cadence : {formatMW(data.annotation.deltaMW)} en {data.annotation.minutes} min. <button onClick={() => { setPlaying(false); select(data.points.findIndex(row => row.at === data.annotation.at)); }}>{utcLabel(data.annotation.at)}</button>. Ce constat ne donne pas sa cause.</p>}
      </>}
      <p className="replay-source">Source : {data.source.name}. Données conservées aujourd’hui, pas un ancien état reconstitué. Jeu exact et heure de publication non tracés par mesure. Aucun point ou écart interpolé. <a href="https://odre.opendatasoft.com/explore/dataset/eco2mix-national-tr/" target="_blank" rel="noreferrer">Temps réel</a> · <a href="https://odre.opendatasoft.com/explore/dataset/eco2mix-national-cons-def/" target="_blank" rel="noreferrer">Consolidé/définitif</a>.</p>
    </>}
  </section>;
}
