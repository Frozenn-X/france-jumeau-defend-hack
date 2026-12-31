import { createContext, useContext, useState, useRef, useEffect, useCallback } from 'react';
import { emptySimulation } from '../utils/energyModel';
import { EnergyContext } from '../hooks/useEnergyData';

const AppContext = createContext();

export function AppProvider({ children, energy }) {
  const [mode, updateMode] = useState('pedagogical'); // pedagogical, expert, simulation
  const [selectedRegion, setSelectedRegion] = useState(null);
  const [mapLayer, setMapLayer] = useState('production'); // production, consumption, co2, ecowatt
  const [frozen, setFrozen] = useState(null);
  const [timelinePauseVersion, setTimelinePauseVersion] = useState(0);
  const current = frozen ?? energy;
  const canSimulate = Boolean(current?.national[0]);
  const setSelection = energy?.setSelection;
  const [detailedItem, setDetailedItem] = useState(null); // { type, id, name, data, extra }
  const [selectedPlant, setSelectedPlant] = useState(null); // { name, capacity, reactors, statusLabel, ... }
  const [selectedCityName, setSelectedCityName] = useState(null); // fullName
  const [mapInstance, setMapInstance] = useState(null);
  
  // Store coordinates of the last click on screen to position detail modals dynamically
  const lastClickCoords = useRef({ x: 0, y: 0 });

  useEffect(() => {
    const handleGlobalClick = (e) => {
      lastClickCoords.current = { x: e.clientX, y: e.clientY };
    };
    window.addEventListener('mousedown', handleGlobalClick, true);
    return () => window.removeEventListener('mousedown', handleGlobalClick, true);
  }, []);
  
  // Simulation states
  const [simulation, setSimulation] = useState(emptySimulation);
  const [activeScenario, setActiveScenario] = useState(null);
  const [showDiscovery, setShowDiscovery] = useState(false);
  const beforeSimulation = useRef({ mode: 'pedagogical', mapLayer: 'production', selectedRegion: null });

  function leaveSimulation(nextMode = beforeSimulation.current.mode) {
    // All scenario state belongs to this mode; a user cannot leave hidden offsets active.
    setSimulation(emptySimulation());
    setActiveScenario(null);
    setFrozen(null);
    setSelection({ kind: 'live' });
    setDetailedItem(null);
    setMapLayer(beforeSimulation.current.mapLayer);
    setSelectedRegion(beforeSimulation.current.selectedRegion);
    updateMode(nextMode === 'simulation' ? 'pedagogical' : nextMode);
  }

  function setMode(nextMode) {
    if (nextMode === mode) return;
    if (mode === 'simulation') {
      leaveSimulation(nextMode);
      return;
    }
    if (nextMode === 'simulation') {
      if (!canSimulate) return;
      beforeSimulation.current = { mode, mapLayer, selectedRegion };
      setSimulation(emptySimulation());
      setActiveScenario(null);
      setFrozen({ ...energy, selection: { kind: 'observation', at: energy.at } });
      setDetailedItem(null);
      setSelectedRegion(null);
    }
    updateMode(nextMode);
  }

  function startScenario(scenario) {
    if (!canSimulate) return;
    setMode('simulation');
    setSelectedRegion(null);
    setSimulation({ ...emptySimulation(), windDelta: scenario.windDelta, solarDelta: scenario.solarDelta,
      tempDelta: scenario.tempDelta, importOverrides: scenario.importOverrides || {} });
    setActiveScenario(scenario);
  }

  const selectInstant = useCallback((selection, { pausePlayback = false } = {}) => {
    if (frozen) return;
    if (pausePlayback) setTimelinePauseVersion(version => version + 1);
    setDetailedItem(null);
    setSelection(selection);
  }, [frozen, setSelection]);

  return (
    <AppContext.Provider value={{
      mode, setMode, leaveSimulation, startScenario,
      selectedRegion, setSelectedRegion,
      mapLayer, setMapLayer,
      simulation, setSimulation,
      canSimulate,
      selection: current?.selection,
      selectInstant, timelinePauseVersion,
      activeScenario, setActiveScenario,
      showDiscovery, setShowDiscovery,
      detailedItem, setDetailedItem,
      selectedPlant, setSelectedPlant,
      selectedCityName, setSelectedCityName,
      mapInstance, setMapInstance,
      lastClickCoords
    }}>
      {current ? <EnergyContext.Provider value={current}>{children}</EnergyContext.Provider> : children}
    </AppContext.Provider>
  );
}

export function useAppContext() {
  return useContext(AppContext);
}
