import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { geoMercator, geoPath } from 'd3';
import { MAP_LAYERS, UNAVAILABLE_COLOR, regionColor, regionValue } from './mapData';
import { NEIGHBORS } from '../../data/neighbors';
import { REGION_CENTERS, REGION_NAMES } from '../../data/regionCenters';
import { capacityLabel, CAPACITY_SOURCE, CAPACITY_TIME, weatherDetail } from './regionalIndicators';
import WESTERN_EUROPE from '../../data/western-europe-ne50m.json';
import './MapFallback.css';
import { placeMapLabels } from './mapLabelLayout';

const INITIAL_SIZE = { width: 560, height: 460 };
const magnitude = amount => `${Math.abs(amount).toLocaleString('fr-FR')} MW`;
const direction = amount => amount > 0 ? 'import' : amount < 0 ? 'export' : 'zero';
const transferLabel = amount => amount === null ? 'Indisponible' : amount === 0 ? '0 MW' : `${amount > 0 ? '↓' : '↑'} ${magnitude(amount)}`;

export default function MapFallback({ data, layer, selectedRegion, onSelect, nationalData = [], regionalData = {}, reason, indicators = {}, labelOptions = {} }) {
  const svgRef = useRef(null);
  const focusReturn = useRef(null);
  const detailCloseRef = useRef(null);
  useLayoutEffect(()=>{if(selectedRegion && focusReturn.current) detailCloseRef.current?.focus();},[selectedRegion]);
  const { showCapacityLabels = true, showWeather = true, setShowCapacityLabels, setShowWeather } = labelOptions;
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
  const { paths, neighbors, countries, regionAnchors } = useMemo(() => {
    const entries = Object.entries(NEIGHBORS);
    const points = entries.map(([, neighbor]) => ({ type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: [neighbor.coords[1], neighbor.coords[0]] } }));
    const marginX = Math.min(width / 3, labelWidth / 2 + 8);
    const marginY = Math.min(height / 3, labelHeight / 2 + 8);
    const projection = geoMercator().fitExtent([[marginX, marginY], [width - marginX, height - marginY]], { type: 'FeatureCollection', features: [...data.features, ...points] }).clipExtent([[0, 0], [width, height]]);
    const path = geoPath(projection);
    return {
      regionAnchors: Object.fromEntries(Object.entries(REGION_CENTERS).map(([code, coords]) => [code, projection([coords[1], coords[0]])])),
      paths: data.features.map(feature => ({ ...feature.properties, path: path(feature) })),
      countries: WESTERN_EUROPE.features.map(feature => ({ code: feature.properties.code, name: feature.properties.name, path: path(feature) })),
      neighbors: entries.map(([id, neighbor]) => ({ id, ...neighbor, start: projection([neighbor.franceAnchor[1], neighbor.franceAnchor[0]]), end: projection([neighbor.coords[1], neighbor.coords[0]]) })),
    };
  }, [data, width, height, labelWidth, labelHeight]);
  const capacities = indicators.capacitySummaries ?? [];
  const weatherByRegion = indicators.weather?.byRegion ?? {};
  const regionLabels = [
    ...(showCapacityLabels ? capacities.map(summary => ({ id: `capacity-${summary.regionCode}`, type: 'capacity', code: summary.regionCode, value: capacityLabel(summary.totalCapacity), color: '#c4b5fd', width: compact ? 76 : 85, height: compact ? 24 : 27, priority: 1 })) : []),
    ...(showWeather ? Object.entries(weatherByRegion).flatMap(([code, weather]) => { const detail=weatherDetail(weather); return detail ? [{ id: `weather-${code}`, type: 'weather', code, value: detail.label, color: '#7dd3fc', width: compact ? 45 : 54, height: compact ? 24 : 27, priority: 2 }] : []; }) : []),
  ].filter(mark => regionAnchors[mark.code]).map(mark => ({ ...mark, x:regionAnchors[mark.code][0], y:regionAnchors[mark.code][1] }));
  const labelPositions = placeMapLabels([
    ...neighbors.map(neighbor=>({id:neighbor.id,x:neighbor.end[0],y:neighbor.end[1],width:labelWidth,height:labelHeight,priority:0})),
    ...regionLabels,
  ], {left:3,top:3,right:width-3,bottom:height-3}, [], {step:12,angles:16,radius:144,maxDisplacement:155});
  const hiddenCount = regionLabels.filter(mark => !labelPositions.has(mark.id)).length;
  const latest = nationalData[0];
  const observation = latest && !latest.isForecast && latest.simulationStatus !== 'unavailable' ? latest : null;
  const value = key => Number.isFinite(observation?.[key]) ? observation[key] : null;
  const balance = value('ech_physiques');
  const selected = paths.find(region => region.code === selectedRegion);
  const spec = MAP_LAYERS[layer];
  const selectedCapacity = capacities.find(item => item.regionCode === selectedRegion);
  const selectedWeather = weatherDetail(weatherByRegion[selectedRegion]);
  const selectedRecord = regionalData?.[selectedRegion];
  const selectedStamp = selectedRecord?.date_heure;
  const activate = (event, code) => { focusReturn.current = event.currentTarget; onSelect(code); };
  const closeDetail = () => { onSelect(null); requestAnimationFrame(() => { if (focusReturn.current?.isConnected) focusReturn.current.focus(); focusReturn.current=null; }); };
  const time = stamp => Number.isFinite(Date.parse(stamp)) ? <time dateTime={stamp}>{new Date(stamp).toLocaleString('fr-FR',{timeZone:'Europe/Paris',timeZoneName:'shortOffset'})}</time> : 'Horodatage indisponible';

  return (
    <section className="map-fallback" aria-label="Carte régionale simplifiée" data-testid="map-fallback" onKeyDown={event=>{if(event.key==='Escape' && selected){event.preventDefault();closeDetail();}}}>
      <div className="map-fallback__intro" role="status">
        <strong>Carte 2D{reason ? ' / mode de secours' : ''}</strong>
        <span>{reason ? `${reason} ` : ''}Régions et échanges à la mesure sélectionnée.</span>
        <div className="map-fallback__controls" role="group" aria-label="Repères cartographiques">
          <button type="button" title="Capacité installée, pas production instantanée" aria-pressed={showCapacityLabels} disabled={!capacities.length} onClick={()=>setShowCapacityLabels?.(value=>!value)}>Capacités</button>
          <button type="button" title={indicators.weather ? "Température du modèle au point régional" : "Météo directe indisponible pour cette sélection"} aria-pressed={showWeather} disabled={!Object.values(weatherByRegion).some(weather=>weatherDetail(weather))} onClick={()=>setShowWeather?.(value=>!value)}>Météo</button>
          <small data-2d-hidden-count={hiddenCount}>{hiddenCount ? `${hiddenCount} masqués · région ou couche` : 'Repères visibles'}</small>
        </div>
      </div>
      <div className="map-fallback__selection">
      <label className="map-fallback__picker">
        Région
        <select value={selectedRegion || ''} onChange={event => {focusReturn.current=event.currentTarget;onSelect(event.target.value || null);}}>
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
            fillOpacity={region.code === selectedRegion ? 1 : 0.8} role="button" tabIndex={0} aria-label={`${region.nom} : ${regionValue(layer, region)}`} aria-pressed={region.code === selectedRegion} onClick={event => activate(event,region.code)}
            onKeyDown={event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); activate(event,region.code); } }}><title>{region.nom} : {regionValue(layer, region)}</title></path>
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
        <g aria-hidden="true" pointerEvents="none">
          {[...neighbors.map(neighbor=>({id:neighbor.id,x:neighbor.end[0],y:neighbor.end[1],color:'#94a3b8'})),...regionLabels].map(mark=>{const position=labelPositions.get(mark.id);return position&&(Math.abs(position.dx)>2||Math.abs(position.dy)>2)?<line key={mark.id} x1={mark.x} y1={mark.y} x2={position.x} y2={position.y} stroke={mark.color} strokeWidth="1" strokeOpacity=".7"/>:null;})}
        </g>
        {neighbors.map(neighbor => {
          const amount = value(neighbor.key);
          const [x, y] = neighbor.end;
          const position = labelPositions.get(neighbor.id) || { x, y, dx: 0, dy: 0 };
          const description = amount === null ? 'Programme commercial indisponible' : `${direction(amount)} ${magnitude(amount)}`;
          return <g key={neighbor.id}><g data-testid={`neighbor-${neighbor.id}`} transform={`translate(${position.x} ${position.y})`} role="group" data-2d-label aria-label={`${neighbor.name} : ${description}`} pointerEvents="none">
            <title>{neighbor.name} : {description}</title>
            <rect x={-labelWidth / 2} y={-labelHeight / 2} width={labelWidth} height={labelHeight} rx="8" fill="#0f172a" stroke={amount === null || amount === 0 ? '#64748b' : amount > 0 ? '#fb7185' : '#34d399'} />
            <text textAnchor="middle" y="-4" fill="#f1f5f9" fontSize={labelFont} fontWeight="700">{neighbor.code.replace('_','/')}</text>
            <text textAnchor="middle" y={compact ? 11 : 13} fill="#e2e8f0" fontSize={labelFont - 1}>{transferLabel(amount)}</text>
          </g></g>;
        })}
        {regionLabels.map(mark=>{
          const position=labelPositions.get(mark.id);
          if (!position) return null;
          const title=`${mark.type === 'capacity' ? 'Capacité installée' : 'Météo'} ${REGION_NAMES[mark.code]} : ${mark.value}`;
          return <g key={mark.id}>
            <g data-testid={`2d-${mark.id}`} data-2d-label role="button" tabIndex={0} aria-label={title} aria-pressed={selectedRegion===mark.code} transform={`translate(${position.x} ${position.y})`} onClick={event=>activate(event,mark.code)} onKeyDown={event=>{if(event.key==='Enter'||event.key===' '){event.preventDefault();activate(event,mark.code);}}}>
              <title>{title}</title><rect x={-mark.width/2} y={-mark.height/2} width={mark.width} height={mark.height} rx="10" stroke={mark.color} fill="#0f172a" />
              <text fontSize={compact ? 11 : 12} fill={mark.color} textAnchor="middle" y="4" fontWeight="600" pointerEvents="none">{mark.value}</text>
            </g>
          </g>;
        })}
      </svg>
      {selected && <aside data-testid="2d-region-detail" className="map-fallback__detail" role="region" aria-label={`Détail ${selected.nom}`}>
        <header><strong>{selected.nom}</strong><button ref={detailCloseRef} type="button" aria-label="Fermer le détail" onClick={closeDetail}>×</button></header>
        <dl>
          <dt>{spec.title}</dt><dd>{regionValue(layer,selected)}{(layer==='production'||layer==='consumption'||layer==='co2') && <small>{layer==='co2' ? 'Estimation ACV illustrative sur mix RTE/ODRÉ' : 'Mesure RTE/ODRÉ'} · {time(selectedStamp)}</small>}</dd>
          <dt>Capacité installée</dt><dd>{selectedCapacity ? capacityLabel(selectedCapacity.totalCapacity) : 'Indisponible'}<small>{CAPACITY_SOURCE}. {CAPACITY_TIME}. Pas la production instantanée.</small></dd>
          <dt>Température modèle</dt><dd>{selectedWeather?.label ?? 'Indisponible'}{selectedWeather && <small>{selectedWeather.point || 'Point régional'} · {selectedWeather.source} · {time(selectedWeather.timestamp)}. Point représentatif, pas une moyenne régionale.</small>}</dd>
        </dl>
      </aside>}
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
