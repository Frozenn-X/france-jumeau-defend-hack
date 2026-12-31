import { useEffect, useState, useMemo } from 'react';
import { useWeatherData } from '../../hooks/useWeatherData';
import { computeCorrelations } from '../../../server/services/correlationService.js';
import { generateNarration, generateStoryChain } from '../../../server/services/narratorService.js';
import { useAppContext } from '../../context/AppContext';
import { parseObservationInstant } from '../../utils/observationSeries.js';
import { 
  WindIcon, SolarIcon, TempIcon, PlugIcon, ThermalIcon,
  AlertIcon, CarbonIcon, NuclearIcon, HydroIcon, ScaleIcon,
  EuroIcon, LightningIcon, BatteryIcon
} from '../Common/Icons';

// Custom component to render SVG icon for a given key string
function NarratorIcon({ name, color = 'currentColor', size = 12, style }) {
  switch (name) {
    case 'wind': return <WindIcon size={size} color={color} style={style} />;
    case 'solar': return <SolarIcon size={size} color={color} style={style} />;
    case 'temp': return <TempIcon size={size} color={color} style={style} />;
    case 'plug': return <PlugIcon size={size} color={color} style={style} />;
    case 'thermal': return <ThermalIcon size={size} color={color} style={style} />;
    case 'alert': return <AlertIcon size={size} color="var(--color-danger)" style={style} />;
    case 'carbon': return <CarbonIcon size={size} color="var(--color-success)" style={style} />;
    case 'nuclear': return <NuclearIcon size={size} color="var(--color-nuclear)" style={style} />;
    case 'hydro': return <HydroIcon size={size} color="var(--color-hydro)" style={style} />;
    case 'scale': return <ScaleIcon size={size} color="var(--color-warning)" style={style} />;
    case 'euro': return <EuroIcon size={size} color="var(--color-solar)" style={style} />;
    case 'battery': return <BatteryIcon size={size} color={color} style={style} />;
    case 'exchange': return <PlugIcon size={size} color={color} style={style} />;
    case 'record': return <ScaleIcon size={size} color="var(--color-success)" style={style} />;
    case 'narrator': return <LightningIcon size={size} color="var(--text-accent)" style={{ marginRight: '2px', ...style }} />;
    default: return null;
  }
}

export default function NarratorBar({ nationalData }) {
  const { mode, selection } = useAppContext();
  const { current } = useWeatherData();
  const weather = selection?.kind === 'live' && parseObservationInstant(current?.aggregated?.timestamp) <= parseObservationInstant(nationalData?.[0]?.date_heure)
    ? current : null;
  const [activeIdx, setActiveIdx] = useState(0);
  // Use the exact record rendered by the dashboard (live, history, forecast or simulation),
  // not a separately fetched live narration that could describe another instant.
  const narration = useMemo(() => {
    const c = computeCorrelations({ results: nationalData ?? [] }, weather);
    return { narrations: generateNarration(c, mode), story: generateStoryChain(c, mode) };
  }, [nationalData, weather, mode]);
  const length = narration.narrations.length;
  useEffect(() => {
    if (length <= 1) return;
    const interval = setInterval(() => setActiveIdx(previous => (previous + 1) % length), 6000);
    return () => clearInterval(interval);
  }, [length]);
  const { narrations, story } = narration;
  const currentBullet = length > 0 ? narrations[activeIdx % length] : null;

  return (
    <div style={{
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'space-between',
      width: '100%',
      height: '100%',
      padding: '0 10px',
      fontFamily: 'Inter, sans-serif',
      gap: '15px'
    }}>
      {/* Narrative Chain Summary */}
      <div style={{ flex: 1.2, display: 'flex', alignItems: 'center', gap: '8px', overflow: 'hidden' }}>
        <NarratorIcon name="narrator" size={14} />
        <div title={story} style={{
          fontSize: '11.5px',
          fontWeight: '500',
          color: 'var(--text-primary)',
          whiteSpace: 'nowrap',
          textOverflow: 'ellipsis',
          overflow: 'hidden',
          background: 'rgba(255,255,255,0.02)',
          padding: '4px 10px',
          borderRadius: '20px',
          border: '1px solid var(--border-light)'
        }}>
          {story || "Données électriques indisponibles."}
        </div>
      </div>

      {/* Rotating detail bullet with transition */}
      {currentBullet && (
        <div style={{
          display: 'flex',
          alignItems: 'center',
          gap: '6px',
          background: 'rgba(96,165,250,0.06)',
          border: '1px solid rgba(96,165,250,0.15)',
          padding: '4px 12px',
          borderRadius: '20px',
          maxWidth: '45%',
          flex: 0.8,
          overflow: 'hidden'
        }}>
          <NarratorIcon name={currentBullet.icon} size={12} color="var(--text-accent)" style={{ flexShrink: 0 }} />
          <span style={{
            fontSize: '11px',
            color: 'var(--text-accent)',
            fontWeight: '600',
            whiteSpace: 'nowrap',
            textOverflow: 'ellipsis',
            overflow: 'hidden'
          }} title={currentBullet.text}>
            {currentBullet.text}
          </span>
        </div>
      )}
    </div>
  );
}
