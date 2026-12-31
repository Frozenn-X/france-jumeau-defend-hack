import { Component, lazy, Suspense } from 'react';
import './PredictiveTwin.css';

const PredictiveTwinDialog = lazy(() => import('./PredictiveTwin').then(module => ({ default: module.PredictiveTwinDialog })));
class PredictiveDownloadBoundary extends Component {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() {
    return this.state.failed ? <div role="alert" className="predictive-load-feedback">Prévisions indisponibles. <button onClick={this.props.onClose}>Fermer</button></div> : this.props.children;
  }
}
export function PredictiveTwinModal({ onClose }) {
  return <PredictiveDownloadBoundary onClose={onClose}><Suspense fallback={<div className="predictive-load-feedback"><p role="status">Chargement des prévisions…</p><button onClick={onClose}>Annuler</button></div>}><PredictiveTwinDialog onClose={onClose} /></Suspense></PredictiveDownloadBoundary>;
}
export default function PredictiveTwinEntry({ dock = false, onOpen, buttonRef }) {
  return <button ref={buttonRef} className="predictive-open" onClick={onOpen} aria-haspopup="dialog" aria-label="Prévoir · 48 h">{dock ? <><span aria-hidden="true">↗</span>Prévisions</> : 'Prévoir 48 h'}</button>;
}
