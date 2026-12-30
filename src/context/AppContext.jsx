import { createContext, useContext, useState, useRef, useEffect } from 'react';
import { emptySimulation } from '../utils/energyModel';

const AppContext = createContext();

export function AppProvider({ children }) {
  const [mode, updateMode] = useState('pedagogical'); // pedagogical, expert, simulation
  const [selectedRegion, setSelectedRegion] = useState(null);
  const [mapLayer, setMapLayer] = useState('production'); // production, consumption, co2, ecowatt
  const [timelineIndex, setTimelineIndex] = useState(0); // 0 = real-time, larger = further in past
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
    setTimelineIndex(0);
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
      beforeSimulation.current = { mode, mapLayer, selectedRegion };
      setSimulation(emptySimulation());
      setActiveScenario(null);
      setTimelineIndex(0); // never start a mix simulation on a consumption-only forecast.
      setSelectedRegion(null);
    }
    updateMode(nextMode);
  }

  function startScenario(scenario) {
    setMode('simulation');
    setTimelineIndex(0);
    setSelectedRegion(null);
    setSimulation({ ...emptySimulation(), windDelta: scenario.windDelta, solarDelta: scenario.solarDelta,
      tempDelta: scenario.tempDelta, importOverrides: scenario.importOverrides || {} });
    setActiveScenario(scenario);
  }

  return (
    <AppContext.Provider value={{
      mode, setMode, leaveSimulation, startScenario,
      selectedRegion, setSelectedRegion,
      mapLayer, setMapLayer,
      simulation, setSimulation,
      timelineIndex, setTimelineIndex,
      activeScenario, setActiveScenario,
      showDiscovery, setShowDiscovery,
      detailedItem, setDetailedItem,
      selectedPlant, setSelectedPlant,
      selectedCityName, setSelectedCityName,
      mapInstance, setMapInstance,
      lastClickCoords
    }}>
      {children}
    </AppContext.Provider>
  );
}

export function useAppContext() {
  return useContext(AppContext);
}
