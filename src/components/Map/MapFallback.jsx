import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { geoMercator, geoPath } from 'd3';
import { MAP_LAYERS, UNAVAILABLE_COLOR, regionColor, regionValue } from './mapData';
import { NEIGHBORS } from '../../data/neighbors';
import WESTERN_EUROPE from '../../data/western-europe-ne50m.json';
import './MapFallback.css';
import { placeMapLabels } from './mapLabelLayout';

const INITIAL_SIZE = { width: 560, height: 460 };
const magnitude = amount => `${Math.abs(amount).toLocaleString('fr-FR')} MW`;
const direction = amount => amount > 0 ? 'import' : amount < 0 ? 'export' : 'zero';
const transferLabel = amount => amount === null ? 'Indisponible' : amount === 0 ? '0 MW' : `${amount > 0 ? '↓' : '↑'} ${magnitude(amount)}`;

export default function MapFallback({ data, layer, selectedRegion, onSelect, nationalData = [], reason }) {
  const svgRef = useRef(null);
  const [size, setSize] = useState(INITIAL_SIZE);
  useLayoutEffect(() => {
    const svg = svgRef.current;
    if (!svg) return;
    const measure = () => {
      const { width, height } = svg.getBoundingClientRect();
      if (width < 1 || height < 1) return;
      const next = { width: Math.round(width), height: Math.round(height) };
      setSize(previous => previous.width === next.width && previous.height === next.height ? previous : next);
    };
    measure();
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure);
    observer?.observe(svg);
    return () => observer?.disconnect();
  }, []);
  const { width, height } = size;
  const compact = width < 500;
  const labelWidth = compact ? 86 : 112;
  const labelHeight = compact ? 36 : 42;
  const labelFont = compact ? 12 : 14;
  const { paths, neighbors, countries } = useMemo(() => {
    const entries = Object.entries(NEIGHBORS);
    const points = entries.map(([, neighbor]) => ({ type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: [neighbor.coords[1], neighbor.coords[0]] } }));
    const marginX = Math.min(width / 3, labelWidth / 2 + 8);
    const marginY = Math.min(height / 3, labelHeight / 2 + 8);
    const projection = geoMercator().fitExtent([[marginX, marginY], [width - marginX, height - marginY]], { type: 'FeatureCollection', features: [...data.features, ...points] }).clipExtent([[0, 0], [width, height]]);
    const path = geoPath(projection);
    return {
      paths: data.features.map(feature => ({ ...feature.properties, path: path(feature) })),
      countries: WESTERN_EUROPE.features.map(feature => ({ code: feature.properties.code, name: feature.properties.name, path: path(feature) })),
      neighbors: entries.map(([id, neighbor]) => ({ id, ...neighbor, start: projection([neighbor.franceAnchor[1], neighbor.franceAnchor[0]]), end: projection([neighbor.coords[1], neighbor.coords[0]]) })),
    };
  }, [data, width, height, labelWidth, labelHeight]);
  const labelPositions = useMemo(() => placeMapLabels(neighbors.map(neighbor => ({ id: neighbor.id, x: neighbor.end[0], y: neighbor.end[1], width: labelWidth, height: labelHeight, priority: 0 })), { left: 3, top: 3, right: width - 3, bottom: height - 3 }), [neighbors, labelWidth, labelHeight, width, height]);
  const latest = nationalData[0];
  const observation = latest && !latest.isForecast && latest.simulationStatus !== 'unavailable' ? latest : null;
  const value = key => Number.isFinite(observation?.[key]) ? observation[key] : null;
  const balance = value('ech_physiques');
  const selected = paths.find(region => region.code === selectedRegion);
  const spec = MAP_LAYERS[layer];

  return (
    <section className="map-fallback" aria-label="Carte régionale simplifiée" data-testid="map-fallback">
      <div className="map-fallback__intro" role="status">
        <strong>Carte 2D{reason ? ' / mode de secours' : ''}</strong>
        <span>{reason ? `${reason} ` : ''}Régions et échanges à la mesure sélectionnée. Les couches avancées restent réservées à WebGL.</span>
      </div>
      <div className="map-fallback__selection">
      <label className="map-fallback__picker">
        Région
        <select value={selectedRegion || ''} onChange={event => onSelect(event.target.value || null)}>
          <option value="">France entière</option>
          {paths.map(region => <option key={region.code} value={region.code}>{region.nom}</option>)}
        </select>
      </label>
      <div aria-live="polite" className="map-fallback__value">
        {selected ? <><b>{selected.nom}</b> · {regionValue(layer, selected)}{selected.code === '94' && !Number.isFinite(selected[spec.property]) ? ' (hors périmètre des données RTE disponibles)' : ''}</> : <span>Sélectionnez une région pour consulter sa valeur et son détail.</span>}
      </div>
      </div>
      <svg ref={svgRef} className="map-fallback__svg" viewBox={`0 0 ${width} ${height}`} role="group" aria-label={spec.title}>
        <defs>
          <marker id="fallback-import-arrow" markerWidth="7" markerHeight="7" refX="6" refY="3.5" orient="auto"><path d="M0 0 L7 3.5 L0 7Z" fill="#fb7185" /></marker>
          <marker id="fallback-export-arrow" markerWidth="7" markerHeight="7" refX="6" refY="3.5" orient="auto"><path d="M0 0 L7 3.5 L0 7Z" fill="#34d399" /></marker>
        </defs>
        <g aria-hidden="true" pointerEvents="none">{countries.map(country => <path key={country.code} data-testid={`country-${country.code}`} d={country.path} fill="#243447" stroke="#475569" strokeWidth="1"><title>{country.name}</title></path>)}</g>
        {paths.map(region => (
          <path key={region.code} d={region.path} fill={regionColor(layer, region)} stroke={region.code === selectedRegion ? '#ffffff' : '#cbd5e1'} strokeWidth={region.code === selectedRegion ? 3 : 1}
            fillOpacity={region.code === selectedRegion ? 1 : 0.8} role="button" tabIndex={0} aria-label={`${region.nom} : ${regionValue(layer, region)}`} aria-pressed={region.code === selectedRegion} onClick={() => onSelect(region.code)}
            onKeyDown={event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); onSelect(region.code); } }}><title>{region.nom} : {regionValue(layer, region)}</title></path>
        ))}
        <g pointerEvents="none">
          {neighbors.map(neighbor => {
            const amount = value(neighbor.key);
            if (amount === null || amount === 0) return null;
            const importFlow = amount > 0;
            const [from, to] = importFlow ? [neighbor.end, neighbor.start] : [neighbor.start, neighbor.end];
            const dir = direction(amount);
            return <line key={neighbor.id} data-testid={`flow-${neighbor.id}`} data-direction={dir} x1={from[0]} y1={from[1]} x2={to[0]} y2={to[1]} stroke={importFlow ? '#fb7185' : '#34d399'} strokeWidth={2 + Math.min(Math.abs(amount) / 2500, 3)} markerEnd={`url(#fallback-${dir}-arrow)`}><title>Programme commercial {neighbor.name} : {dir} {magnitude(amount)}</title></line>;
          })}
        </g>
        {neighbors.map(neighbor => {
          const amount = value(neighbor.key);
          const [x, y] = neighbor.end;
          const position = labelPositions.get(neighbor.id) || { x, y, dx: 0, dy: 0 };
          const description = amount === null ? 'Programme commercial indisponible' : `${direction(amount)} ${magnitude(amount)}`;
          return <g key={neighbor.id}>{(Math.abs(position.dx) > 2 || Math.abs(position.dy) > 2) && <line x1={x} y1={y} x2={position.x} y2={position.y} stroke="#94a3b8" strokeWidth="1" pointerEvents="none" />}<g data-testid={`neighbor-${neighbor.id}`} transform={`translate(${position.x} ${position.y})`} role="group" aria-label={`${neighbor.name} : ${description}`} pointerEvents="none">
            <title>{neighbor.name} : {description}</title>
            <rect x={-labelWidth / 2} y={-labelHeight / 2} width={labelWidth} height={labelHeight} rx="8" fill="#0f172a" stroke={amount === null || amount === 0 ? '#64748b' : amount > 0 ? '#fb7185' : '#34d399'} />
            <text textAnchor="middle" y="-4" fill="#f1f5f9" fontSize={labelFont} fontWeight="700">{neighbor.code.replace('_','/')}</text>
            <text textAnchor="middle" y={compact ? 11 : 13} fill="#e2e8f0" fontSize={labelFont - 1}>{transferLabel(amount)}</text>
          </g></g>;
        })}
      </svg>
      <div className="map-fallback__flows" aria-label="Échanges électriques">
        <p>Programmes commerciaux, pas les flux physiques. <span style={{color:'#fb7185'}}>↓ import France</span> · <span style={{color:'#34d399'}}>↑ export France</span> · zéro ou absence : sans flèche.</p>
        <p>Solde physique national : {balance === null ? 'Indisponible' : `${balance === 0 ? 'nul' : direction(balance)} ${magnitude(balance)}`}. RTE/ODRÉ {observation?.date_heure ? <time dateTime={observation.date_heure}>{new Date(observation.date_heure).toLocaleString('fr-FR', { timeZone:'Europe/Paris', timeZoneName:'shortOffset' })}</time> : '· aucune observation sélectionnée'}</p>
      </div>
      <div className="map-fallback__legend" aria-label="Légende">
        <small>Fond pays : Natural Earth 1:50m (domaine public).</small>
        <strong>{spec.title}{spec.unit && ` (${spec.unit})`}</strong>
        {spec.categories ? <div className="map-fallback__swatches">{spec.categories.map(([id, color, label]) => <span key={id}><i style={{ background: color }} />{label}</span>)}</div> : (
          <div><div className="map-fallback__gradient" style={{ background: `linear-gradient(to right, ${spec.stops.map(([value, color]) => `${color} ${(value - spec.stops[0][0]) / (spec.stops.at(-1)[0] - spec.stops[0][0]) * 100}%`).join(', ')})` }} />
            <div className="map-fallback__ends"><span>{spec.stops[0][0]}</span><span>{spec.stops.at(-1)[0]}+</span></div></div>
        )}
        <span><i style={{ background: UNAVAILABLE_COLOR }} />Donnée indisponible</span>
      </div>
    </section>
  );
}
