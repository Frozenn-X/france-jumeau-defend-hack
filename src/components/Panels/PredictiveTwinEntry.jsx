import { Component, lazy, Suspense, useState } from 'react';
import './PredictiveTwin.css';

const PredictiveTwinDialog = lazy(() => import('./PredictiveTwin').then(module => ({ default: module.PredictiveTwinDialog })));
class PredictiveDownloadBoundary extends Component {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() {
    return this.state.failed ? <div role="alert">Prévisions indisponibles. <button onClick={this.props.onClose}>Fermer</button></div> : this.props.children;
  }
}
export default function PredictiveTwinEntry({ dock = false }) {
  const [open, setOpen] = useState(false);
  const close = () => setOpen(false);
  return <><button className="predictive-open" onClick={() => setOpen(true)} aria-haspopup="dialog" aria-label="Prévoir · 48 h">{dock ? <><span aria-hidden="true">↗</span>Prévisions</> : 'Prévoir 48 h'}</button>
    {open && <PredictiveDownloadBoundary onClose={close}><Suspense fallback={<p role="status">Chargement des prévisions…</p>}><PredictiveTwinDialog onClose={close} /></Suspense></PredictiveDownloadBoundary>}</>;
}
