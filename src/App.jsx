import React, { useMemo, useState, lazy, Suspense } from 'react';
import { useQuery } from '@tanstack/react-query';
import { LightningIcon, GameIcon } from './components/Common/Icons';
import { AppProvider, useAppContext } from './context/AppContext';
import { useEnergyData, useEnergySelection, utcKey } from './hooks/useEnergyData';
import { useWeatherData } from './hooks/useWeatherData';
import { useCarbonData } from './hooks/useCarbonData';
import { useEcowatt } from './hooks/useEcowatt';
import KPIBar from './components/Panels/KPIBar';
import ObservationStatus from './components/Panels/ObservationStatus';
import EnergyMixDonut from './components/Panels/EnergyMixDonut';
import EducationalOverlay from './components/Panels/EducationalOverlay';
import ExchangePanel from './components/Panels/ExchangePanel';
import EcowattBadge from './components/Panels/EcowattBadge';
import NarratorBar from './components/Narrator/NarratorBar';
import ModeSelector from './components/Controls/ModeSelector';
import MapLayerSelector from './components/Controls/MapLayerSelector';
import Timeline from './components/Controls/Timeline';
import HistoricalScenariosPanel from './components/Panels/HistoricalScenariosPanel';
import PredictiveTwinEntry, { PredictiveTwinModal } from './components/Panels/PredictiveTwinEntry';
import FourTwinsEntry, { FourTwinsModal } from './components/FourTwins/FourTwinsEntry';
import ProjectFooter from './components/Common/ProjectFooter';
import { simulateEnergy, weatherTemperatureAt } from './utils/energyModel';
import DeferredMap from './components/Map/DeferredMap';
const CapacityPanel = lazy(() => import('./components/Panels/CapacityPanel'));
const WeatherCorrelation = lazy(() => import('./components/Panels/WeatherCorrelation'));
const MetropoleDetail = lazy(() => import('./components/Panels/MetropoleDetail'));
const SimulationPanel = lazy(() => import('./components/Simulation/SimulationPanel'));
const RegionEnergyExplainer = lazy(() => import('./components/Panels/RegionEnergyExplainer'));
const ObservatoryPanel = lazy(() => import('./components/Panels/ObservatoryPanel'));
const ScenarioInfoDrawer = lazy(() => import('./components/Panels/ScenarioInfoDrawer'));
const DiscoveryDashboard = lazy(() => import('./components/Pedagogical/DiscoveryDashboard'));
const DataDetailModal = lazy(() => import('./components/Panels/DataDetailModal'));
const PanelLoading = () => <p role="status">Chargement du panneau…</p>;

// Custom SVG Icons for mode selector and headers
const BookOpen = ({ color }) => (
  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink: 0 }}>
    <path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z" />
    <path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z" />
  </svg>
);

const Activity = ({ color }) => (
  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink: 0 }}>
    <polyline points="22 12 18 12 15 21 9 3 6 12 2 12" />
  </svg>
);

const Sliders = ({ color }) => (
  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink: 0 }}>
    <line x1="4" y1="21" x2="4" y2="14" />
    <line x1="4" y1="10" x2="4" y2="3" />
    <line x1="12" y1="21" x2="12" y2="12" />
    <line x1="12" y1="8" x2="12" y2="3" />
    <line x1="20" y1="21" x2="20" y2="16" />
    <line x1="20" y1="12" x2="20" y2="3" />
    <line x1="2" y1="14" x2="6" y2="14" />
    <line x1="10" y1="8" x2="14" y2="8" />
    <line x1="18" y1="16" x2="22" y2="16" />
  </svg>
);

const PlugIcon = ({ color }) => (
  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink: 0 }}>
    <path d="M18 10h-1.25A3 3 0 0 0 14 12.75V17" />
    <path d="M6 10h1.25A3 3 0 0 1 10 12.75V17" />
    <path d="M10 17h4v2a2 2 0 0 1-2 2h0a2 2 0 0 1-2-2z" />
    <path d="M12 2v6" />
  </svg>
);

const CloudSunIcon = ({ color }) => (
  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink: 0 }}>
    <path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41" />
    <path d="M22 17a3 3 0 0 0-3-3H9a5 5 0 0 0-5 5 5.5 5.5 0 0 0 5.5 5.5A7.5 7.5 0 0 0 22 17z" />
  </svg>
);

const CityIcon = ({ color }) => (
  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink: 0 }}>
    <rect x="2" y="10" width="4" height="11" />
    <rect x="6" y="2" width="4" height="19" />
    <rect x="10" y="12" width="4" height="9" />
    <rect x="14" y="6" width="4" height="15" />
    <rect x="18" y="10" width="4" height="11" />
  </svg>
);

const MapPinIcon = ({ color }) => (
  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink: 0 }}>
    <path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z" />
    <circle cx="12" cy="10" r="3" />
  </svg>
);

const VIEWS = [['overview', 'Vue d’ensemble', '◉'], ['map', 'Carte', '⌖'], ['kpis', 'Indicateurs', '▥'], ['analysis', 'Analyse', '◫'], ['flows', 'Flux', '↔'], ['timeline', 'Chronologie', '◷'], ['tools', 'Outils', '⚙']];
function preference(key, choices, fallback) {
  try { const value = localStorage.getItem(key); return choices.includes(value) ? value : fallback; } catch { return fallback; }
}
function storePreference(key, value) { try { localStorage.setItem(key, value); } catch { /* private browser */ } }
const mobileQuery = '(max-width: 768px)';
function subscribeMobile(listener) {
  const mq = window.matchMedia?.(mobileQuery);
  mq?.addEventListener('change', listener);
  return () => mq?.removeEventListener('change', listener);
}
function readMobile() { return window.matchMedia?.(mobileQuery).matches ?? false; }
function DashboardLayout() {
  const { mode, selection, selectInstant, simulation, selectedRegion, setSelectedRegion, activeScenario, setShowDiscovery, showDiscovery, detailedItem, mapInstance } = useAppContext();

  // Right panel tab state management
  const [rightPanelTab, setRightPanelTab] = useState('exchanges');
  const [discoveryOpened, setDiscoveryOpened] = useState(false);
  const [predictiveOpen, setPredictiveOpen] = useState(false);
  const [twinsSession, setTwinsSession] = useState(null);
  const twinsDesktopButton = React.useRef(null);
  const twinsMobileButton = React.useRef(null);
  function closeTwins() {
    setTwinsSession(null);
    requestAnimationFrame(() => (readMobile() ? twinsMobileButton.current : twinsDesktopButton.current)?.focus());
  }
  const predictiveDesktopButton = React.useRef(null);
  const predictiveMobileButton = React.useRef(null);
  function closePredictive() {
    setPredictiveOpen(false);
    // Native dialog restores the original opener, which may have become hidden after resize.
    requestAnimationFrame(() => (readMobile() ? predictiveMobileButton.current : predictiveDesktopButton.current)?.focus());
  }
  const previousTab = React.useRef('exchanges');
  const [mobileView, setMobileView] = useState(() => preference('FranceJumeau.mobileView.v1', VIEWS.map(view => view[0]), 'overview'));
  const [collapsed, setCollapsed] = useState(() => preference('FranceJumeau.mobileCollapsed.v1', ['yes', 'no'], 'no') === 'yes');
  const [mapView, setMapView] = useState(() => preference('FranceJumeau.mapView.v1', ['2d', '3d'], '3d'));
  const [leftVisible, setLeftVisible] = useState(() => preference('FranceJumeau.desktopLeft.v1', ['yes','no'], 'yes') === 'yes');
  const [rightVisible, setRightVisible] = useState(() => preference('FranceJumeau.desktopRight.v1', ['yes','no'], 'yes') === 'yes');
  const [kpisVisible, setKpisVisible] = useState(() => preference('FranceJumeau.desktopKpis.v1', ['yes','no'], 'yes') === 'yes');
  React.useEffect(() => { storePreference('FranceJumeau.desktopLeft.v1', leftVisible ? 'yes' : 'no'); storePreference('FranceJumeau.desktopRight.v1', rightVisible ? 'yes' : 'no'); storePreference('FranceJumeau.desktopKpis.v1', kpisVisible ? 'yes' : 'no'); }, [leftVisible, rightVisible, kpisVisible]);
  const activeView = collapsed ? 'overview' : mobileView;
  const mobile = React.useSyncExternalStore(subscribeMobile, readMobile, () => false);
  const kpiBar = React.useRef(null);
  React.useLayoutEffect(() => {
    const bar = kpiBar.current;
    if (mobile || !bar || !window.ResizeObserver) return;
    const dashboard = bar.parentElement;
    const observer = new ResizeObserver(() => {
      if (window.matchMedia('(min-width: 1251px)').matches) {
        dashboard.style.setProperty('--kpi-bottom', `${bar.offsetTop + bar.offsetHeight + 8}px`);
      } else {
        dashboard.style.removeProperty('--kpi-bottom');
      }
    });
    observer.observe(bar);
    return () => {
      observer.disconnect();
      dashboard.style.removeProperty('--kpi-bottom');
    };
  }, [mobile]);
  const mapVisible = !mobile || ['overview','map'].includes(activeView);
  const dockButtons = React.useRef({});
  const focusDock = key => dockButtons.current[key]?.focus();
  React.useEffect(() => { storePreference('FranceJumeau.mobileView.v1', mobileView); storePreference('FranceJumeau.mobileCollapsed.v1', collapsed ? 'yes' : 'no'); }, [mobileView, collapsed]);
  React.useEffect(() => { storePreference('FranceJumeau.mapView.v1', mapView); }, [mapView]);
  React.useEffect(() => { const frame = requestAnimationFrame(() => mapInstance?.resize?.()); return () => cancelAnimationFrame(frame); }, [activeView, mobile, mapInstance]);
  function chooseView(view) {
    setMobileView(view);
    setCollapsed(false);
  }
  const panelOpen = !['overview', 'map'].includes(activeView);
  // Adjust only on a real mode/viewport transition, preserving later user-selected views.
  const [lastLayout, setLastLayout] = useState({ mode, mobile });
  if (lastLayout.mode !== mode || lastLayout.mobile !== mobile) {
    setLastLayout({ mode, mobile });
    if (lastLayout.mode !== mode) setRightPanelTab(mode === 'simulation' ? 'simulation' : 'exchanges');
    if (mobile && mode === 'simulation') { setMobileView('flows'); setCollapsed(false); }
  }

  const handleTabChange = (newTab) => {
    setRightPanelTab(newTab);
    if (newTab !== 'region') {
      previousTab.current = newTab;
    }
  };

  // Switch to region focus tab automatically on map selection
  React.useEffect(() => {
    setRightPanelTab(current => selectedRegion ? 'region' : current === 'region' ? previousTab.current : current);
  }, [selectedRegion]);

  React.useEffect(() => { previousTab.current = mode === 'simulation' ? 'simulation' : 'exchanges'; }, [mode]);

  const getRightPanelTabs = () => {
    const tabs = [];
    if (mode === 'simulation') {
      tabs.push({ id: 'simulation', label: 'Sim.', icon: Sliders });
    }
    tabs.push({ id: 'exchanges', label: 'Flux', icon: PlugIcon });
    tabs.push({ id: 'weather', label: 'Météo', icon: CloudSunIcon });
    if (mode === 'expert') {
      tabs.push({ id: 'metropoles', label: 'Métros', icon: CityIcon });
      tabs.push({ id: 'observatory', label: 'Données', icon: Activity });
    }
    if (selectedRegion) {
      tabs.push({ id: 'region', label: 'Région', icon: MapPinIcon });
    }
    return tabs;
  };
  const { national, observations, regional, prediction, at, missing, latestCompleteAt, snapshotFetching, isLoading, nationalStatus, regionalTotal, hasError, weather } = useEnergyData();
  const live = selection.kind === 'live';
  const forecasting = selection.kind === 'forecast';
  // A catalog timestamp is not an observation until its exact snapshot is available.
  const twinsAnchor = !forecasting && at && utcKey(national[0]) === at ? at : null;
  function openTwins() {
    setTwinsSession({anchor:twinsAnchor,rows:(twinsAnchor && Array.isArray(observations)?observations:[]).map(row=>({...row})),weather:twinsAnchor && weather?.aggregated?{...weather.aggregated}:null});
  }
  const { data: carbon, evaluatedAt } = useCarbonData();
  const { data: ecowatt } = useEcowatt();

  const { data: capacityRows } = useQuery({
    queryKey: ['energy', 'simulation-capacity', at],
    queryFn: async () => {
      const response = await fetch('/api/energy/capacity');
      if (!response.ok) throw new Error('Capacités indisponibles');
      const body = await response.json();
      return Array.isArray(body.results) ? body.results : [];
    },
    staleTime: Infinity,
    gcTime: 0,
    enabled: mode === 'simulation',
  });
  const baseRecord = national[0] ?? null;
  const simulationResult = useMemo(() => mode === 'simulation'
    ? simulateEnergy(baseRecord, simulation, { regional, temperature: weatherTemperatureAt(weather, baseRecord?.date_heure), capacities: capacityRows })
    : null, [mode, baseRecord, simulation, regional, weather, capacityRows]);
  const activeRecord = mode === 'simulation'
    ? simulationResult?.simulationStatus === 'ok' ? simulationResult : null
    : prediction ?? baseRecord;
  const wrappedNationalData = useMemo(() => activeRecord ? [activeRecord] : [], [activeRecord]);
  const observationStatus = { mode, forecasting, prediction, at, baseRecord, regional, missing, regionalTotal, nationalStatus, isLoading, hasError, live, latestCompleteAt, snapshotFetching, onComplete: instant => selectInstant({ kind: 'observation', at: instant }, { pausePlayback: true }), onLive: () => selectInstant({ kind: 'live' }, { pausePlayback: true }) };

  return (
    <div className="dashboard-layout" data-mobile-view={activeView} data-desktop-left={leftVisible ? 'yes' : 'no'} data-desktop-right={rightVisible ? 'yes' : 'no'} data-desktop-kpis={kpisVisible ? 'yes' : 'no'} style={{ position: 'relative', width: '100vw', height: '100vh', overflow: 'hidden', background: '#0a0e1a' }}>
      {/* Background Map Component */}
      <div className="dashboard-map" style={{ position: 'absolute', inset: 0, zIndex: 1 }}>
        <DeferredMap mapView={mapView} visible={mapVisible}
          regionalData={regional}
          ecowattData={live && baseRecord ? ecowatt?.results : []}
          nationalData={mode === 'simulation' ? (baseRecord ? [baseRecord] : []) : wrappedNationalData}
        />
      </div>

      {/* Top Header Bar */}
      <div className="dashboard-header" style={{
        position: 'absolute',
        top: 12,
        left: 20,
        right: 20,
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'center',
        zIndex: 20,
        gap: '20px'
      }}>
        <div className="dashboard-header-controls" style={{ display: 'flex', alignItems: 'center', gap: '15px' }}>
          <div style={{
            fontSize: 'clamp(15px, 1.4vw, 20px)',
            fontWeight: '800',
            margin: 0,
            background: 'linear-gradient(135deg, #ffffff, #9ca3af)',
            WebkitBackgroundClip: 'text',
            WebkitTextFillColor: 'transparent',
            letterSpacing: '-0.03em',
            display: 'flex',
            alignItems: 'center',
            gap: '6px'
          }}>
            <LightningIcon size={18} color="#f59e0b" style={{ display: 'inline' }} />
            <span>FranceJumeau</span>
          </div>
          <ModeSelector />
          <HistoricalScenariosPanel />
          <div className="desktop-twins-entry"><FourTwinsEntry onOpen={openTwins} buttonRef={twinsDesktopButton}/></div>
          <div className="desktop-predictive-entry"><PredictiveTwinEntry onOpen={() => setPredictiveOpen(true)} buttonRef={predictiveDesktopButton} /></div>
          <button
            aria-label="Découvrir & Relever les Défis Réseau"
            onClick={() => { setDiscoveryOpened(true); setShowDiscovery(true); }}
            style={{
              background: 'linear-gradient(135deg, #fbbf24, #d97706)',
              border: 'none',
              borderRadius: '20px',
              padding: '8px 18px',
              color: '#ffffff',
              fontSize: '12px',
              fontWeight: '700',
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              gap: '8px',
              transition: 'all 0.25s cubic-bezier(0.4, 0, 0.2, 1)',
              boxShadow: '0 0 15px rgba(251, 191, 36, 0.4)'
            }}
            onMouseEnter={e => {
              e.currentTarget.style.transform = 'translateY(-2px)';
              e.currentTarget.style.boxShadow = '0 0 20px rgba(251, 191, 36, 0.7)';
            }}
            onMouseLeave={e => {
              e.currentTarget.style.transform = 'translateY(0)';
              e.currentTarget.style.boxShadow = '0 0 15px rgba(251, 191, 36, 0.4)';
            }}
          >
            <GameIcon size={14} color="#ffffff" /> Défis réseau
          </button>
        </div>
        <div className="dashboard-map-controls">
          <MapLayerSelector />
          <div className="map-view-control" role="group" aria-label="Type de carte">
            <button type="button" aria-label="Carte 2D" aria-pressed={mapView === '2d'} onClick={() => setMapView('2d')}>2D</button>
            <button type="button" aria-label="Carte 3D WebGL" aria-pressed={mapView === '3d'} onClick={() => setMapView('3d')}>3D WebGL</button>
            <details className="desktop-panel-options"><summary>Panneaux</summary><div>
              <label><input type="checkbox" checked={leftVisible} onChange={event => setLeftVisible(event.target.checked)} /> Analyse</label>
              <label><input type="checkbox" checked={rightVisible} onChange={event => setRightVisible(event.target.checked)} /> Flux / région</label>
              <label><input type="checkbox" checked={kpisVisible} onChange={event => setKpisVisible(event.target.checked)} /> Indicateurs</label>
              <button type="button" onClick={() => { setLeftVisible(true); setRightVisible(true); setKpisVisible(true); }}>Tout restaurer</button>
            </div></details>
          </div>
        </div>
      </div>

      <nav className="mobile-view-dock" aria-label="Vues et panneaux">
        {VIEWS.map(([key, label, icon]) => <button key={key} ref={node => { dockButtons.current[key] = node; }} type="button" aria-pressed={activeView === key} onClick={() => chooseView(key)}><span aria-hidden="true">{icon}</span>{key === 'flows' && selectedRegion ? 'Région' : key === 'flows' && mode === 'simulation' ? 'Simulation' : label}{collapsed && mobileView === key && <small aria-hidden="true"> •</small>}</button>)}
        <FourTwinsEntry dock onOpen={openTwins} buttonRef={twinsMobileButton}/>
        <PredictiveTwinEntry dock onOpen={() => setPredictiveOpen(true)} buttonRef={predictiveMobileButton} />
      </nav>
      {panelOpen && <div className="mobile-panel-toolbar" role="group" aria-label="Commandes du panneau">
        <strong>{activeView === 'flows' && selectedRegion ? 'Région' : activeView === 'flows' && mode === 'simulation' ? 'Simulation' : VIEWS.find(view => view[0] === activeView)?.[1]}</strong>
        <button type="button" aria-label="Réduire le panneau" onClick={() => { focusDock(mobileView); setCollapsed(true); }}>− Réduire</button>
        <button type="button" aria-label="Fermer le panneau" onClick={() => { focusDock('overview'); chooseView('overview'); }}>× Fermer</button>
      </div>}
      {mobile && ['overview', 'map', 'kpis'].includes(activeView) && <ObservationStatus {...observationStatus} compact />}
      {/* Top KPI Bar */}
      <div ref={kpiBar} className="dashboard-kpis" style={{ position: 'absolute', top: 65, left: 20, right: 20, zIndex: 10 }}>
        <KPIBar nationalData={wrappedNationalData} carbonData={carbon} now={evaluatedAt} live={live} statusManaged={mobile ? ["overview", "kpis"].includes(activeView) : leftVisible} missingMessage={isLoading ? "Indicateurs en attente des données." : hasError ? "Source indisponible." : forecasting ? "Indicateurs de prévision indisponibles." : mode === "simulation" ? "Simulation indisponible : données de référence incomplètes." : undefined} />
      </div>

      {/* Left Panel */}
      <div
        className="left-panel-container no-scrollbar"
      >
        {/* Active Mode Guide Banner */}
        <div className="glass-panel" style={{ flexShrink: 0, padding: '6px 10px', background: 'rgba(59, 130, 246, 0.08)', border: '1px solid rgba(59, 130, 246, 0.2)', borderRadius: '8px' }}>
          <h1 className="dashboard-seo-heading">Carte de l’électricité en France</h1>
          <p className="dashboard-seo-intro">Production, consommation, mix électrique et CO₂ par région. RTE : France continentale, mesures généralement au quart d’heure ; Corse séparée. Les scénarios simulés ne sont pas des mesures du réseau.</p>
          <p className="dashboard-seo-intro">{forecasting ? 'Prévision de consommation' : live ? 'Dernière observation nationale' : 'Observation nationale sélectionnée'} : {at ? <time dateTime={at}>{new Date(at).toLocaleString('fr-FR', { timeZone: 'Europe/Paris', timeZoneName: 'shortOffset' })} (heure de Paris)</time> : 'indisponible'}.</p>
          <div style={{ fontSize: '11px', fontWeight: 'bold', color: 'var(--text-accent)', textTransform: 'uppercase', letterSpacing: '0.05em', display: 'flex', alignItems: 'center', gap: '6px' }}>
            {mode === 'pedagogical' ? (
              <>
                <BookOpen color="var(--text-accent)" />
                <span>Mode Pédagogique</span>
              </>
            ) : mode === 'expert' ? (
              <>
                <Activity color="var(--text-accent)" />
                <span>Mode Expert</span>
              </>
            ) : (
              <>
                <Sliders color="var(--text-accent)" />
                <span>Mode Simulation</span>
              </>
            )}
          </div>
          <div style={{ fontSize: '10.5px', color: 'var(--text-secondary)', marginTop: '3px', lineHeight: '1.3' }}>
            {mode === 'pedagogical'
              ? 'Explorez la production et la consommation d\'électricité par région sur la carte.'
              : mode === 'expert'
                ? 'Analyse technique : filières de production, réseau haute tension et corrélations météo.'
                : 'Simulez l\'impact de scénarios climatiques et frontaliers sur le réseau.'}
          </div>
          <ObservationStatus {...observationStatus} />
        </div>

        {/* Energy Mix Donut Chart */}
        <div className="glass-panel" style={{ flexShrink: 0, display: 'flex', flexDirection: 'column', padding: '10px 12px' }}>
          {mode === 'simulation' && <p role="status" style={{ fontSize: 11, color: '#fbbf24', margin: 0 }}>
            SIMULATION · {activeScenario ? activeScenario.title + ' · ' : ''}référence {baseRecord?.date_heure ? new Date(at).toLocaleString('fr-FR', { timeZone: 'Europe/Paris', timeZoneName: 'shortOffset' }) : 'indisponible'} · aucun résultat ne constitue une mesure ou une prévision RTE.
            {simulationResult?.simulationStatus === 'unavailable' && <span> {simulationResult.simulationWarnings.join(' ')}</span>}
          </p>}
          {activeRecord?.isForecast
            ? <p>Prévision officielle de consommation uniquement. Aucun mix de production prévu par cette source.</p>
            : activeRecord ? <EnergyMixDonut data={wrappedNationalData} /> : <p>Aucun mix national disponible pour cette vue.</p>}
        </div>

        {/* Adaptable Lower Left Panel */}
        <div className="glass-panel" style={{ flex: 1, display: 'flex', flexDirection: 'column', minHeight: 0, padding: '10px 12px' }}>
          {mode === 'pedagogical' ? (
            <EducationalOverlay />
          ) : (
            mode === 'simulation' ? <p>Capacités du scénario : {simulationResult?.capacity_year ?? 'non disponibles'}. Les facteurs de charge affichés dans les modes d’observation utilisent un autre jeu de données et ne sont pas projetés ici.</p> :
              activeRecord && !activeRecord.isForecast ? <Suspense fallback={<PanelLoading />}><CapacityPanel nationalData={wrappedNationalData} /></Suspense> : <p>Facteurs de charge non disponibles sans mix national.</p>
          )}
        </div>

      </div>

      {/* Right Panel / Scenario Info Drawer */}
      {activeScenario ? (
        <Suspense fallback={<PanelLoading />}><ScenarioInfoDrawer simulationResult={simulationResult} /></Suspense>
      ) : (
        <div className="right-panel-container">
          {/* Tabs header selector for Expert & Simulation modes */}
          {(mode === 'expert' || mode === 'simulation') && (
            <div style={{
              display: 'flex',
              background: 'rgba(10, 14, 26, 0.6)',
              border: '1px solid var(--border-light)',
              borderRadius: '24px',
              padding: '3px',
              gap: '3px',
              flexShrink: 0,
              boxSizing: 'border-box',
              width: '100%'
            }}>
              {getRightPanelTabs().map((tab) => {
                const isActive = rightPanelTab === tab.id;
                const TabIcon = tab.icon;
                const color = isActive ? '#ffffff' : 'var(--text-secondary)';
                return (
                  <button
                    key={tab.id}
                    onClick={() => handleTabChange(tab.id)}
                    style={{
                      flex: 1,
                      background: isActive ? 'linear-gradient(135deg, var(--color-hydro), #1d4ed8)' : 'transparent',
                      color: color,
                      border: 'none',
                      borderRadius: '20px',
                      padding: '6px 0',
                      fontSize: '10px',
                      fontWeight: '600',
                      cursor: 'pointer',
                      transition: 'all 0.25s cubic-bezier(0.4, 0, 0.2, 1)',
                      boxShadow: isActive ? '0 0 10px rgba(59, 130, 246, 0.3)' : 'none',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: '3px',
                      whiteSpace: 'nowrap'
                    }}
                    onMouseEnter={(e) => {
                      if (!isActive) e.currentTarget.style.color = 'var(--text-primary)';
                    }}
                    onMouseLeave={(e) => {
                      if (!isActive) e.currentTarget.style.color = 'var(--text-secondary)';
                    }}
                  >
                    <TabIcon color={color} />
                    <span>{tab.label}</span>
                  </button>
                );
              })}
            </div>
          )}

          {/* Unified Right Panel Content Wrapper */}
          <div className="glass-panel" style={{ flex: 1, display: 'flex', flexDirection: 'column', minHeight: 0, padding: '10px 12px' }}>
            {mode === 'pedagogical' ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', height: '100%', minHeight: 0 }}>
                {selectedRegion ? (
                  <div style={{ flex: 1, overflowY: 'auto' }}>
                    {selectedRegion === '94' ? <Suspense fallback={<PanelLoading />}><ObservatoryPanel corsicaOnly /></Suspense> : <Suspense fallback={<PanelLoading />}><RegionEnergyExplainer regionCode={selectedRegion} onClose={() => setSelectedRegion(null)} /></Suspense>}
                  </div>
                ) : (
                  <>
                    <div style={{ flex: 1.2, overflowY: 'auto', minHeight: 0 }}>
                      <ExchangePanel nationalData={wrappedNationalData} />
                    </div>
                    <div style={{ flex: 0.8, overflowY: 'auto', minHeight: 0 }}>
                      {live && <EcowattBadge />}
                    </div>
                  </>
                )}
              </div>
            ) : rightPanelTab === 'region' && selectedRegion ? (
              <div style={{ flex: 1, overflowY: 'auto' }}>
                {selectedRegion === '94' ? <Suspense fallback={<PanelLoading />}><ObservatoryPanel corsicaOnly /></Suspense> : <Suspense fallback={<PanelLoading />}><RegionEnergyExplainer regionCode={selectedRegion} onClose={() => setSelectedRegion(null)} /></Suspense>}
              </div>
            ) : rightPanelTab === 'exchanges' ? (
              <div style={{ flex: 1, overflowY: 'auto', display: 'flex', flexDirection: 'column', minHeight: 0 }}>
                <ExchangePanel nationalData={wrappedNationalData} />
              </div>
            ) : rightPanelTab === 'observatory' ? (
              <div style={{ flex: 1, overflowY: 'auto', minHeight: 0 }}>
                <Suspense fallback={<PanelLoading />}><ObservatoryPanel nationalData={wrappedNationalData} /></Suspense>
              </div>
            ) : rightPanelTab === 'weather' ? (
              <div style={{ flex: 1, overflowY: 'auto', display: 'flex', flexDirection: 'column', minHeight: 0 }}>
                <Suspense fallback={<PanelLoading />}><WeatherCorrelation /></Suspense>
              </div>
            ) : rightPanelTab === 'metropoles' ? (
              <div style={{ flex: 1, overflowY: 'auto', display: 'flex', flexDirection: 'column', minHeight: 0 }}>
                {live && baseRecord ? <Suspense fallback={<PanelLoading />}><MetropoleDetail /></Suspense> :
                  <p>Les mesures des métropoles sont disponibles en direct uniquement.</p>}
              </div>
            ) : rightPanelTab === 'simulation' ? (
              <div style={{ flex: 1, overflowY: 'auto', display: 'flex', flexDirection: 'column', minHeight: 0 }}>
                <Suspense fallback={<PanelLoading />}><SimulationPanel baseline={baseRecord} result={simulationResult} /></Suspense>
              </div>
            ) : null}
          </div>
        </div>
      )}

      {/* Bottom Control & Narrator Bar */}
      <div className="glass-panel dashboard-bottom" style={{
        position: 'absolute',
        bottom: 20,
        left: 20,
        right: 20,
        height: '65px',
        display: 'flex',
        alignItems: 'center',
        gap: '30px',
        zIndex: 10,
        padding: '0 20px'
      }}>
        <div style={{ flex: 1.1, minWidth: 0, height: '100%' }}>
          <NarratorBar nationalData={mode === 'simulation' || forecasting ? wrappedNationalData : observations} />
        </div>
        <div style={{ flex: 1.5, minWidth: 0, height: '100%', borderLeft: '1px solid var(--border-light)', paddingLeft: '20px', display: 'flex', alignItems: 'center' }}>
          <Timeline key={mode === 'simulation' ? 'simulation' : 'observation'} />
        </div>
      </div>
      <ProjectFooter />
      {twinsSession && <FourTwinsModal session={twinsSession} onClose={closeTwins} onRefreshReference={twinsSession.anchor==null&&twinsAnchor&&observations?.length?openTwins:null} />}
      {predictiveOpen && <PredictiveTwinModal onClose={closePredictive} />}
      {/* Pedagogical Modals */}
      {(discoveryOpened || showDiscovery) && <Suspense fallback={<PanelLoading />}><DiscoveryDashboard /></Suspense>}
      {detailedItem && <Suspense fallback={<PanelLoading />}><DataDetailModal /></Suspense>}
    </div>
  );
}

function App() {
  const energy = useEnergySelection();
  const { current: weather } = useWeatherData();
  return (
    <AppProvider energy={{ ...energy, weather }}>
      <DashboardLayout />
    </AppProvider>
  );
}

export default App;
