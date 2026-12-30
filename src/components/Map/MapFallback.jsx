import { useMemo } from 'react';
import { geoMercator, geoPath } from 'd3';
import { MAP_LAYERS, UNAVAILABLE_COLOR, regionColor, regionValue } from './mapData';
import './MapFallback.css';

const WIDTH = 560;
const HEIGHT = 460;

export default function MapFallback({ data, layer, selectedRegion, onSelect, reason }) {
  const paths = useMemo(() => {
    const projection = geoMercator().fitExtent([[12, 12], [WIDTH - 12, HEIGHT - 12]], data);
    const path = geoPath(projection);
    return data.features.map(feature => ({ ...feature.properties, path: path(feature) }));
  }, [data]);
  const selected = paths.find(region => region.code === selectedRegion);
  const spec = MAP_LAYERS[layer];

  return (
    <section className="map-fallback" aria-label="Carte régionale simplifiée" data-testid="map-fallback">
      <div className="map-fallback__intro" role="status">
        <strong>Carte 2D simplifiée</strong>
        <span>{reason} Les régions et les indicateurs disponibles restent consultables. Les marqueurs et flux de la carte avancée ne sont pas affichés.</span>
      </div>
      <label className="map-fallback__picker">
        Région
        <select value={selectedRegion || ''} onChange={event => onSelect(event.target.value || null)}>
          <option value="">France entière</option>
          {paths.map(region => (
            <option key={region.code} value={region.code}>{region.nom}</option>
          ))}
        </select>
      </label>
      <div aria-live="polite" className="map-fallback__value">
        {selected ? <><b>{selected.nom}</b> · {regionValue(layer, selected)}{selected.code === '94' && !Number.isFinite(selected[spec.property]) ? ' (hors périmètre des données RTE disponibles)' : ''}</> : <span>Sélectionnez une région pour consulter sa valeur et son détail.</span>}
      </div>
      <svg className="map-fallback__svg" viewBox={`0 0 ${WIDTH} ${HEIGHT}`} role="group" aria-label={spec.title}>
        {paths.map(region => (
          <path
            key={region.code}
            d={region.path}
            fill={regionColor(layer, region)}
            stroke={region.code === selectedRegion ? '#ffffff' : '#cbd5e1'}
            strokeWidth={region.code === selectedRegion ? 3 : 1}
            fillOpacity={region.code === selectedRegion ? 1 : 0.8}
            role="button"
            tabIndex={0}
            aria-label={`${region.nom} : ${regionValue(layer, region)}`}
            aria-pressed={region.code === selectedRegion}
            onClick={() => onSelect(region.code)}
            onKeyDown={event => {
              if (event.key === 'Enter' || event.key === ' ') {
                event.preventDefault();
                onSelect(region.code);
              }
            }}
          ><title>{region.nom} : {regionValue(layer, region)}</title></path>
        ))}
      </svg>
      <div className="map-fallback__legend" aria-label="Légende">
        <strong>{spec.title}{spec.unit && ` (${spec.unit})`}</strong>
        {spec.categories ? (
          <div className="map-fallback__swatches">{spec.categories.map(([id, color, label]) => (
            <span key={id}><i style={{ background: color }} />{label}</span>
          ))}</div>
        ) : (
          <div>
            <div className="map-fallback__gradient" style={{ background: `linear-gradient(to right, ${spec.stops.map(([value, color]) => `${color} ${(value - spec.stops[0][0]) / (spec.stops.at(-1)[0] - spec.stops[0][0]) * 100}%`).join(', ')})` }} />
            <div className="map-fallback__ends"><span>{spec.stops[0][0]}</span><span>{spec.stops.at(-1)[0]}+</span></div>
          </div>
        )}
        <span><i style={{ background: UNAVAILABLE_COLOR }} />Donnée indisponible</span>
      </div>
    </section>
  );
}
