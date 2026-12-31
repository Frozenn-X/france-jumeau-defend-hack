import { setWorkerUrl } from "maplibre-gl";
import maplibreWorkerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url";
setWorkerUrl(maplibreWorkerUrl);

import { Component, useMemo, useState, useEffect, useRef } from 'react';
import Map, { Source, Layer, NavigationControl, Popup } from 'react-map-gl/maplibre';
import 'maplibre-gl/dist/maplibre-gl.css';
import { useAppContext } from '../../context/AppContext';
import { useWeatherData } from '../../hooks/useWeatherData';
import FlowLines from './FlowLines';
import PlantMarkers from './PlantMarkers';
import CityMarkers from './CityMarkers';
import GridOverlay from './GridOverlay';
import NeighborMarkers from './NeighborMarkers';
import WeatherOverlay from './WeatherOverlay';
import RegionTooltip from './RegionTooltip';
import MapLegend from './MapLegend';
import { REGION_CENTERS, REGION_NAMES } from '../../data/regionCenters';
import { enrichRegions, LOCAL_REGIONS, mapLibreFillColor, regionValue, supportsWebGL2 } from './mapData';
import MapFallback from './MapFallback';
import useMapLabelLayout from './useMapLabelLayout';
import './MapLabels.css';

class MapErrorBoundary extends Component {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch() { this.props.onError(); }
  render() { return this.state.failed ? null : this.props.children; }
}

const WEBGL_FAILURE = "WebGL 2 indisponible ou contexte graphique perdu.";
const MAP_FAILURE = "La carte avancée n’a pas pu être chargée.";


function EnergyMapLayer({ regionalData, ecowattData = [], nationalData = [], visible = true }) {
  const { selection, mapLayer, selectedRegion, setSelectedRegion, setSelectedPlant, setSelectedCityName, setMapInstance, mapInstance } = useAppContext();
  const [franceRegions, setFranceRegions] = useState(LOCAL_REGIONS);
  const [fallbackReason, setFallbackReason] = useState(() => supportsWebGL2() ? null : WEBGL_FAILURE);
  const mapRoot = useRef(null);
  useEffect(() => {
    if (fallbackReason) setMapInstance(null);
    return () => setMapInstance(null);
  }, [fallbackReason, setMapInstance]);
  useEffect(() => {
    if (!visible) mapInstance?.stop?.();
  }, [visible, mapInstance]);
  const mapLoaded = useRef(false);
  const [mapReady, setMapReady] = useState(false);
  const [showCapacityLabels, setShowCapacityLabels] = useState(true);
  const [showWeather, setShowWeather] = useState(true);
  useMapLabelLayout(mapRoot, mapInstance, visible && mapReady && !fallbackReason);

  useEffect(() => {
    if (!visible || fallbackReason || mapReady) return;
    const timeout = setTimeout(() => setFallbackReason(MAP_FAILURE), 15000);
    return () => clearTimeout(timeout);
  }, [fallbackReason, mapReady, visible]);

  useEffect(() => {
    const root = mapRoot.current;
    const onContextLost = () => setFallbackReason(WEBGL_FAILURE);
    root?.addEventListener('webglcontextlost', onContextLost, true);
    return () => root?.removeEventListener('webglcontextlost', onContextLost, true);
  }, []);

  const onMapError = (event) => {
    // Constructor errors have no target; before load, a style failure is also fatal.
    const message = event?.error?.message || '';
    if (!mapLoaded.current || !event?.target || /webgl|context lost/i.test(message)) {
      setFallbackReason(MAP_FAILURE);
    }
  };
  const { current } = useWeatherData();
  const weather = selection?.kind === 'live' && nationalData[0] ? current : null;
  const [hoveredRegionCode, setHoveredRegionCode] = useState(null);

  useEffect(() => {
    const controller = new AbortController();
    fetch('/api/geojson/france-regions', { signal: controller.signal })
      .then(res => res.ok ? res.json() : null)
      .then(data => {
        if (data?.type === 'FeatureCollection' && data.features?.length === LOCAL_REGIONS.features.length &&
          data.features.every(feature => feature?.properties?.code && feature?.geometry)) {
          setFranceRegions(data);
        }
      })
      // A local, bundled copy keeps geographic shapes available without the API.
      .catch(() => {});
    return () => controller.abort();
  }, []);

  const mapData = useMemo(() => enrichRegions(franceRegions, regionalData, ecowattData), [franceRegions, regionalData, ecowattData]);

  const fillLayerStyle = {
    id: 'region-fill',
    type: 'fill',
    paint: {
      'fill-color': mapLibreFillColor(mapLayer),
      'fill-opacity': 0.5,
    },
  };

  const lineLayerStyle = {
    id: 'region-border',
    type: 'line',
    paint: {
      'line-color': '#ffffff',
      'line-width': 1.5,
      'line-opacity': 0.15
    }
  };

  const selectRegion = (code) => {
    setSelectedRegion(code ? String(code) : null);
    setSelectedPlant(null);
    setSelectedCityName(null);
    setHoveredRegionCode(null);
  };

  const onClick = event => selectRegion(event.features?.[0]?.properties?.code);

  const onMouseMove = (event) => {
    const feature = event.features?.[0];
    if (feature) {
      setHoveredRegionCode(feature.properties.code);
    } else {
      setHoveredRegionCode(null);
    }
  };

  const onMouseLeave = () => {
    setHoveredRegionCode(null);
  };

  if (fallbackReason) {
    return <MapFallback data={mapData} layer={mapLayer} selectedRegion={selectedRegion} onSelect={selectRegion} nationalData={nationalData} reason={fallbackReason} />;
  }

  return (
    <div ref={mapRoot} data-testid="map-advanced" data-map-ready={mapReady} style={{ width: '100%', height: '100%', position: 'relative' }}>
      <MapErrorBoundary onError={() => setFallbackReason(MAP_FAILURE)}>
      <Map
        onError={onMapError}
        onLoad={event => { mapLoaded.current = true; setMapReady(true); if (event?.target) setMapInstance(event.target); }}
        initialViewState={{
          longitude: 2.5,
          latitude: 46.5,
          zoom: window.innerWidth <= 768 ? 4.1 : 5.2,
          pitch: 45,
          bearing: 0,
        }}
        mapStyle="https://basemaps.cartocdn.com/gl/dark-matter-gl-style/style.json"
        interactiveLayerIds={['region-fill']}
        onClick={onClick}
        onMouseMove={onMouseMove}
        onMouseLeave={onMouseLeave}
        cursor="pointer"
      >
        <NavigationControl position="bottom-right" visualizePitch />
        
        <Source id="regions" type="geojson" data={mapData}>
          <Layer {...fillLayerStyle} />
          <Layer {...lineLayerStyle} />
        </Source>

        {/* Dynamic Map Layers */}
        <FlowLines nationalData={nationalData} active={visible} />
        <PlantMarkers showCapacityLabels={showCapacityLabels} />
        {selection?.kind === 'live' && nationalData[0] && <CityMarkers />}
        <GridOverlay />
        <NeighborMarkers nationalData={nationalData} />
        
        
        {/* Weather condition badges */}
        {showWeather && <WeatherOverlay weatherDataByRegion={weather?.byRegion} />}

        {/* Selected Region Tooltip */}
        <RegionTooltip 
          selectedRegion={selectedRegion} 
          regionalData={regionalData} 
          ecowattData={ecowattData} 
          weatherData={weather?.byRegion}
          onClose={() => setSelectedRegion(null)}
        />

        {/* Hover Region Tooltip */}
        {hoveredRegionCode && selectedRegion !== hoveredRegionCode && (() => {
          const coords = REGION_CENTERS[hoveredRegionCode];
          if (!coords) return null;
          const data = mapData.features.find(feature => feature.properties.code === hoveredRegionCode)?.properties;
          if (!data) return null;
          
          return (
            <Popup
              longitude={coords[1]}
              latitude={coords[0]}
              anchor="top"
              closeButton={false}
              closeOnClick={false}
              offset={10}
            >
              <div style={{
                background: 'rgba(17, 24, 39, 0.95)',
                border: '1px solid rgba(255, 255, 255, 0.15)',
                borderRadius: '6px',
                padding: '6px 10px',
                color: '#ffffff',
                fontFamily: 'Inter, sans-serif',
                fontSize: '10px',
                pointerEvents: 'none',
                boxShadow: '0 4px 12px rgba(0,0,0,0.5)',
                maxWidth: '200px'
              }}>
                <div style={{ fontWeight: 'bold', fontSize: '11px', marginBottom: '4px' }}>
                  🗺️ {REGION_NAMES[hoveredRegionCode]}
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: '10px' }}>
                    <span style={{ color: 'var(--text-secondary)' }}>Production :</span>
                    <b>{regionValue('production', data)}</b>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: '10px' }}>
                    <span style={{ color: 'var(--text-secondary)' }}>Consommation :</span>
                    <b>{regionValue('consumption', data)}</b>
                  </div>
                </div>
                <div style={{ fontSize: '8px', color: 'var(--text-secondary)', marginTop: '4px', fontStyle: 'italic', textAlign: 'right' }}>
                  Clic pour fixer et voir +
                </div>
              </div>
            </Popup>
          );
        })()}
      </Map>
      </MapErrorBoundary>
      
      {/* Dynamic Layer Color Legend overlay */}
      <svg data-map-label-leaders className="map-label-leaders" aria-hidden="true" />
      <div className="map-label-controls" role="group" aria-label="Repères cartographiques">
        <button type="button" aria-pressed={showCapacityLabels} onClick={() => setShowCapacityLabels(v => !v)}>Capacités</button>
        <button type="button" aria-pressed={showWeather} disabled={!weather?.byRegion} onClick={() => setShowWeather(v => !v)}>Météo</button>
        <small data-label-status aria-live="off" title="Repères hors cadre ou masqués pour éviter les superpositions. Zoomez ou désactivez une couche." />
      </div>
      <MapLegend />
    </div>
  );
}

export default EnergyMapLayer;
