import { Component, lazy, Suspense } from 'react';
import { createPortal } from 'react-dom';

const Lab = lazy(() => import('./FourTwins').then(module => ({default: module.FourTwinsLab})));
class LabDownloadBoundary extends Component {
  state = {failed: false};
  static getDerivedStateFromError() {return {failed: true};}
  render() {
    return this.state.failed ? <div role="alert" className="predictive-load-feedback">Scenario Lab indisponible. <button onClick={this.props.onClose}>Fermer</button></div> : this.props.children;
  }
}
export function FourTwinsModal({session,onClose,onRefreshReference}) {
  return createPortal(<LabDownloadBoundary onClose={onClose}><Suspense fallback={<div className="predictive-load-feedback"><p role="status">Chargement du Scenario Lab.</p><button onClick={onClose}>Annuler</button></div>}><Lab key={session.anchor??"pending"} session={session} onClose={onClose} onRefreshReference={onRefreshReference}/></Suspense></LabDownloadBoundary>,document.body);
}
export default function FourTwinsEntry({dock=false,onOpen,buttonRef}) {
  return <button type="button" className="twins-direct-entry" ref={buttonRef} onClick={onOpen} aria-haspopup="dialog" aria-label="Scenario Lab : quatre jumeaux">{dock ? <><span aria-hidden="true">◇</span>Scenario Lab · 4 jumeaux</> : '4 jumeaux · Scenario Lab'}</button>;
}
