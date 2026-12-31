import { useMemo, useState } from 'react';
import { useEnergyData } from '../../hooks/useEnergyData';
import { useWeatherData } from '../../hooks/useWeatherData';
import { alignWeatherEnergy, correlationR2 } from './weatherCorrelationData.js';
import { parseObservationInstant } from '../../utils/observationSeries.js';

const CHARTS = [
  { title: 'TEMPÉRATURE / DEMANDE', energy: 'conso', weather: 'temp', energyLabel: 'Consommation', weatherLabel: 'Température', weatherUnit: '°C', energyColor: 'var(--color-hydro)', weatherColor: 'var(--color-thermal)', note: 'La demande dépend aussi des horaires, des usages et de nombreux autres facteurs. Une corrélation brute ne mesure pas la thermosensibilité.' },
  { title: 'VENT / PRODUCTION ÉOLIENNE', energy: 'windProd', weather: 'wind', energyLabel: 'Éolien', weatherLabel: 'Vent à 10 m', weatherUnit: 'km/h', energyColor: 'var(--color-wind)', weatherColor: 'var(--text-accent)', note: 'Les points météo ne mesurent ni le vent à hauteur de nacelle ni l’ensemble des parcs.' },
  { title: 'RAYONNEMENT / PRODUCTION SOLAIRE', energy: 'solarProd', weather: 'rad', energyLabel: 'Solaire', weatherLabel: 'Rayonnement', weatherUnit: 'W/m²', energyColor: 'var(--color-solar)', weatherColor: '#fb923c', note: 'Orientation des panneaux, couverture nuageuse, températures et localisation contribuent à la production.' },
];
const fmt = x => Number.isFinite(x) ? new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 1 }).format(x) : 'indisponible';

export default function WeatherCorrelation() {
  const { observations, at } = useEnergyData();
  const { history, isLoadingHistory: isLoading } = useWeatherData(observations?.length ? at : null);
  const [hoverIndex, setHoverIndex] = useState(null);
  const chartData = useMemo(() => alignWeatherEnergy(observations, history, parseObservationInstant(at)), [observations, history, at]);
  if (!chartData.length) return <p role="status" style={{ color: 'var(--text-secondary)', padding: 8 }}>{isLoading ? 'Chargement des séries météo…' : history?.reason === 'weather_history_outside_provider_window' ? 'Historique météo hors de la fenêtre disponible chez Open-Meteo (92 jours).' : 'Séries météo et électriques synchronisées indisponibles.'}</p>;

  const width = 310, height = 80, left = 35, right = 5, top = 10, bottom = 16;
  const graphWidth = width - left - right, graphHeight = height - top - bottom;
  const getX = index => left + index / Math.max(chartData.length - 1, 1) * graphWidth;
  const active = hoverIndex !== null && chartData[hoverIndex] ? chartData[hoverIndex] : null;
  function renderChart(chart) {
    const primary = chartData.map(point => point[chart.energy]);
    const secondary = chartData.map(point => point[chart.weather]);
    const r2 = correlationR2(primary, secondary);
    function scale(series) {
      const finite = series.filter(Number.isFinite);
      const min = Math.min(0, ...finite), max = Math.max(0, ...finite);
      return { min, max, y: value => top + (max - value) / Math.max(max - min, 1) * graphHeight };
    }
    function path(series, y) {
      let previous = false;
      return series.map((value, i) => {
        if (!Number.isFinite(value)) { previous = false; return ''; }
        const command = previous ? 'L' : 'M'; previous = true;
        return `${command}${getX(i)} ${y(value)}`;
      }).join(' ');
    }
    const a = scale(primary), b = scale(secondary);
    return <section key={chart.energy} style={{ marginBottom: 10 }}>
      <div style={{ fontSize: 10, fontWeight: 600, color: 'var(--text-primary)' }}>{chart.title} <span style={{ color: 'var(--text-accent)' }} title="R² descriptif de Pearson au carré. Non causal.">R² {r2.value === null ? 'indisponible' : r2.value.toFixed(2)} (n={r2.n})</span></div>
      <div style={{ fontSize: 9 }}><span style={{ color: chart.energyColor }}>● {chart.energyLabel} (MW)</span> · <span style={{ color: chart.weatherColor }}>● {chart.weatherLabel} ({chart.weatherUnit})</span></div>
      <svg viewBox={`0 0 ${width} ${height}`} width="100%" aria-label={`${chart.title} – séries sur axes indépendants`} role="img" style={{ display: 'block', cursor: 'crosshair' }}
        onMouseMove={e => { const rect = e.currentTarget.getBoundingClientRect(); const index = Math.round(((e.clientX - rect.left) / rect.width * width - left) / graphWidth * (chartData.length - 1)); setHoverIndex(index >= 0 && index < chartData.length ? index : null); }} onMouseLeave={() => setHoverIndex(null)}>
        <text x="1" y={top} fill={chart.energyColor} fontSize="7">{fmt(a.max)}</text>
        <text x="1" y={top + graphHeight} fill={chart.weatherColor} fontSize="7">{fmt(b.min)}–{fmt(b.max)}</text>
        <path d={path(primary, a.y)} stroke={chart.energyColor} fill="none" strokeWidth="1.5" />
        <path d={path(secondary, b.y)} stroke={chart.weatherColor} fill="none" strokeWidth="1.2" />
        {chartData.length === 1 && Number.isFinite(primary[0]) && <circle cx={getX(0)} cy={a.y(primary[0])} r="2" fill={chart.energyColor} />}
        {chartData.length === 1 && Number.isFinite(secondary[0]) && <circle cx={getX(0)} cy={b.y(secondary[0])} r="2" fill={chart.weatherColor} />}
        <text x={left} y={height - 1} fontSize="8" fill="var(--text-secondary)">{chartData[0].hourLabel}</text><text x={width-right} y={height-1} textAnchor="end" fontSize="8" fill="var(--text-secondary)">{chartData.at(-1).hourLabel}</text>
        {active && <><line x1={getX(hoverIndex)} x2={getX(hoverIndex)} y1={top} y2={top + graphHeight} stroke="var(--text-secondary)" strokeDasharray="2,2" />{Number.isFinite(primary[hoverIndex]) && <circle cx={getX(hoverIndex)} cy={a.y(primary[hoverIndex])} r="2.5" fill={chart.energyColor} />}{Number.isFinite(secondary[hoverIndex]) && <circle cx={getX(hoverIndex)} cy={b.y(secondary[hoverIndex])} r="2.5" fill={chart.weatherColor} />}</>}
      </svg>
      <p style={{ fontSize: 9, color: 'var(--text-secondary)', margin: '2px 0' }}>{chart.note}</p>
    </section>;
  }
  return <div style={{ display: 'flex', flexDirection: 'column', width: '100%', height: '100%' }}>
    <h3 style={{ fontSize: 13, marginBottom: 4 }}>Corrélations météo / électricité · fenêtre de 24 h</h3>
    {history?.requested && <p role="status" style={{ fontSize: 10, color: 'var(--text-secondary)' }}>
      {chartData.length}/{history.requested.expectedHours} points horaires alignés
      {chartData.length < history.requested.expectedHours && ' · couverture partielle'}.
    </p>}
    <p style={{ fontSize: 10, color: 'var(--text-secondary)', margin: '0 0 8px' }}>RTE / Open-Meteo : moyenne indicative non pondérée de 12 points continentaux. Association au quart d'heure le plus proche à ±30 min ; heure de Paris. Les valeurs manquantes sont écartées. Association ≠ causalité.</p>
    <div style={{ flex: 1, overflowY: 'auto' }}>{CHARTS.map(renderChart)}</div>
    <div style={{ fontSize: 10, color: 'var(--text-secondary)' }}>
      <label htmlFor="weather-hour">Détail d'un pas horaire : </label><select id="weather-hour" value={active ? hoverIndex : ''} onChange={event => setHoverIndex(event.target.value === '' ? null : Number(event.target.value))}><option value="">Sélectionner</option>{chartData.map((point, index) => <option key={point.time} value={index}>{point.hourLabel}</option>)}</select>
      {active && <p>Météo à {active.hourLabel} · mesure RTE décalée de {active.matchOffsetMinutes} min. Temp. {fmt(active.temp)} °C / conso. {fmt(active.conso)} MW · vent {fmt(active.wind)} km/h / éolien {fmt(active.windProd)} MW · rayon. {fmt(active.rad)} W/m² / solaire {fmt(active.solarProd)} MW.</p>}
    </div>
  </div>;
}
