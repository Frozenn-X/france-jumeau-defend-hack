import { Component, lazy, Suspense, useMemo, useState } from 'react';
import { useAppContext } from '../../context/AppContext';
import { useInstallations } from '../../hooks/useInstallations';
import { useWeatherData } from '../../hooks/useWeatherData';
import MapFallback from './MapFallback';
import { enrichRegions, LOCAL_REGIONS } from './mapData';
import { summarizeRegionalCapacity, liveRegionalWeather } from './regionalIndicators';

const EnergyMapLayer = lazy(() => import('./EnergyMapLayer'));
class MapDownloadBoundary extends Component {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() { return this.state.failed ? this.props.fallback : this.props.children; }
}

function LocalFallback({ regionalData, ecowattData, nationalData, reason, indicators, labelOptions }) {
  const { mapLayer, selectedRegion, setSelectedRegion, setSelectedPlant, setSelectedCityName } = useAppContext();
  const data = useMemo(() => enrichRegions(LOCAL_REGIONS, regionalData, ecowattData), [regionalData, ecowattData]);
  function select(code) {
    setSelectedRegion(code ? String(code) : null);
    setSelectedPlant(null);
    setSelectedCityName(null);
  }
  return <MapFallback data={data} layer={mapLayer} selectedRegion={selectedRegion} onSelect={select} nationalData={nationalData} regionalData={regionalData} reason={reason} indicators={indicators} labelOptions={labelOptions} />;
}

export default function MapContent(props) {
  const { selection } = useAppContext();
  const { data: installations } = useInstallations();
  const { current } = useWeatherData();
  const [showCapacityLabels, setShowCapacityLabels] = useState(true);
  const [showWeather, setShowWeather] = useState(true);
  const capacitySummaries = useMemo(() => summarizeRegionalCapacity(installations), [installations]);
  const weather = liveRegionalWeather(selection, props.nationalData, current);
  const indicators = { capacitySummaries, weather };
  const labelOptions = { showCapacityLabels, showWeather, setShowCapacityLabels, setShowWeather };
  if (props.mapView === '2d') return <LocalFallback {...props} indicators={indicators} labelOptions={labelOptions} />;
  return (
    <MapDownloadBoundary fallback={<LocalFallback {...props} indicators={indicators} labelOptions={labelOptions} reason="Le téléchargement de la carte avancée a échoué." />}>
      <Suspense fallback={<div role="status" className="map-pending">Chargement de la carte avancée.</div>}>
        <EnergyMapLayer {...props} indicators={indicators} labelOptions={labelOptions} />
      </Suspense>
    </MapDownloadBoundary>
  );
}
