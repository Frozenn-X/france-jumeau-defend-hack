import { Component, lazy, Suspense, useMemo } from 'react';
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

function LocalFallback({ regionalData, ecowattData }) {
  const { mapLayer, selectedRegion, setSelectedRegion, setSelectedPlant, setSelectedCityName } = useAppContext();
  const data = useMemo(() => enrichRegions(LOCAL_REGIONS, regionalData, ecowattData), [regionalData, ecowattData]);
  function select(code) {
    setSelectedRegion(code ? String(code) : null);
    setSelectedPlant(null);
    setSelectedCityName(null);
  }
  return <MapFallback data={data} layer={mapLayer} selectedRegion={selectedRegion} onSelect={select} reason="Le téléchargement de la carte avancée a échoué." />;
}

export default function DeferredMap(props) {
  return (
    <MapDownloadBoundary fallback={<LocalFallback {...props} />}>
      <Suspense fallback={<div role="status" className="map-pending">Chargement de la carte…</div>}>
        <EnergyMapLayer {...props} />
      </Suspense>
    </MapDownloadBoundary>
  );
}
