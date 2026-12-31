import { Component, lazy, Suspense, useState } from 'react';

// Keep the full shared map data and rendering out of the first-load bundle.
const MapContent = lazy(() => import('./MapContent'));
class MapLoadBoundary extends Component {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() { return this.state.failed ? <div role="status" className="map-pending">La carte n'a pas pu être téléchargée. Rechargez la page.</div> : this.props.children; }
}

export default function DeferredMap(props) {
  const visible = props.visible !== false;
  const [mounted, setMounted] = useState(visible);
  if (visible && !mounted) setMounted(true);
  if (!mounted && !visible) return null;
  return <MapLoadBoundary><Suspense fallback={<div role="status" className="map-pending">Chargement de la carte.</div>}><MapContent {...props} /></Suspense></MapLoadBoundary>;
}
