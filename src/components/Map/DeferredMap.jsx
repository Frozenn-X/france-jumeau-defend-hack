import { Component, lazy, Suspense, useMemo, useState } from 'react';
import { useAppContext } from '../../context/AppContext';
import MapFallback from './MapFallback';
import { enrichRegions, LOCAL_REGIONS } from './mapData';

const EnergyMapLayer = lazy(() => import('./EnergyMapLayer'));

class MapDownloadBoundary extends Component {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}

function LocalFallback({ regionalData, ecowattData, nationalData, reason }) {
  const { mapLayer, selectedRegion, setSelectedRegion, setSelectedPlant, setSelectedCityName } = useAppContext();
  const data = useMemo(() => enrichRegions(LOCAL_REGIONS, regionalData, ecowattData), [regionalData, ecowattData]);
  function select(code) {
    setSelectedRegion(code ? String(code) : null);
    setSelectedPlant(null);
    setSelectedCityName(null);
  }
  return <MapFallback data={data} layer={mapLayer} selectedRegion={selectedRegion} onSelect={select} nationalData={nationalData} reason={reason} />;
}

function MapSurface(props) {
  const visible = props.visible !== false;
  const [mounted, setMounted] = useState(visible);
  if (visible && !mounted) setMounted(true);
  if (!mounted && !visible) return null;
  if (props.mapView === '2d') return <LocalFallback {...props} />;
  return (
    <MapDownloadBoundary fallback={<LocalFallback {...props} reason="Le téléchargement de la carte avancée a échoué." />}>
      <Suspense fallback={<div role="status" className="map-pending">Chargement de la carte…</div>}>
        <EnergyMapLayer {...props} />
      </Suspense>
    </MapDownloadBoundary>
  );
}

export default function DeferredMap(props) {
  return <MapSurface key={props.mapView ?? '3d'} {...props} />;
}