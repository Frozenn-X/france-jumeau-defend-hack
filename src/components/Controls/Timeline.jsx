import { useEffect, useMemo, useRef, useState } from 'react';
import { useAppContext } from '../../context/AppContext';
import { utcKey, useEnergyData } from '../../hooks/useEnergyData';
import TimeMachine from './TimeMachine';

export default function Timeline() {
  const { mode, selection, selectInstant, timelinePauseVersion } = useAppContext();
  const { history, forecasts, at, national, prediction, isLoading } = useEnergyData();
  const [playback, setPlayback] = useState({ active: false, version: timelinePauseVersion });
  const isPlaying = playback.active && playback.version === timelinePauseVersion;
  const setIsPlaying = active => setPlayback({ active, version: timelinePauseVersion });
  const [replayOpen, setReplayOpen] = useState(false);
  const replayButton = useRef(null);
  const restoreFocus = useRef(false);
  useEffect(() => {
    if (!replayOpen && restoreFocus.current) { replayButton.current?.focus(); restoreFocus.current = false; }
  }, [replayOpen]);
  const locked = mode === 'simulation';
  const live = selection.kind === 'live';
  const { points, index } = useMemo(() => {
    const points = [
      ...history.slice(1).reverse().map(row => ({ kind: 'observation', at: utcKey(row) })),
      { kind: 'live' },
      ...forecasts.map(row => ({ kind: 'forecast', at: utcKey(row) })),
    ];
    let index = points.findIndex(point => point.kind === selection.kind && point.at === selection.at);
    if (index < 0) {
      // Conserver les sélections sorties de la fenêtre, y compris les prévisions expirées.
      index = points.findIndex(point => point.at > at || (point.kind === 'live' && utcKey(history[0]) >= at));
      if (index < 0) index = points.length;
      points.splice(index, 0, selection);
    }
    return { points, index };
  }, [history, forecasts, selection, at]);
  const available = Boolean(national[0] || prediction);
  // A settled missing observation/expired forecast is a stop, not a pause that
  // resumes when the data returns. Keep playback while the request is pending.
  if (isPlaying && !available && !isLoading) setIsPlaying(false);
  useEffect(() => {
    if (!isPlaying || locked || !available || points.length < 2) return;
    const timer = setTimeout(() => selectInstant(points[(index + 1) % points.length]), 1500);
    return () => clearTimeout(timer);
  }, [isPlaying, locked, available, selectInstant, points, index]);

  if (replayOpen) return <TimeMachine onClose={() => { restoreFocus.current = true; setReplayOpen(false); selectInstant({ kind: 'live' }); }} />;

  const activeTimeLabel = at ? new Date(at).toLocaleString('fr-FR', {
    timeZone: 'Europe/Paris', day: 'numeric', month: 'short',
    hour: '2-digit', minute: '2-digit', timeZoneName: 'shortOffset',
  }) : 'Temps réel';

  return (
    <div style={{
      display: 'flex',
      alignItems: 'center',
      gap: '8px',
      width: '100%',
      fontFamily: 'Inter, sans-serif'
    }}>
      <button ref={replayButton} type="button" disabled={locked} onClick={() => { setIsPlaying(false); setReplayOpen(true); }} style={{ fontSize: '10px', whiteSpace: 'nowrap', padding: '4px 6px', borderRadius: '6px', background: '#1e293b', color: '#e2e8f0', border: '1px solid #475569' }}>Time Machine</button>      {/* Play/Pause Button */}
      <button
        disabled={locked || (!isPlaying && (!available || points.length < 2))}
        onClick={() => setIsPlaying(!isPlaying)}
        aria-label={isPlaying && !locked ? "Mettre en pause" : "Lire la chronologie"}
        style={{
          background: isPlaying && !locked ? 'var(--color-import)' : 'var(--color-export)',
          color: '#ffffff',
          border: 'none',
          borderRadius: '50%',
          width: '32px',
          height: '32px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          cursor: 'pointer',
          fontWeight: 'bold',
          fontSize: '14px',
          boxShadow: `0 0 10px ${isPlaying ? 'var(--color-import)' : 'var(--color-export)'}`,
          transition: 'all 0.2s ease',
          outline: 'none'
        }}
      >
        {isPlaying && !locked ? '⏸' : '▶'}
      </button>

      {/* Slider & Label Container */}
      <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: '4px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '11px' }}>
          <span style={{ color: 'var(--text-secondary)' }}>Historique & Prévisions</span>
          <span style={{ color: 'var(--text-accent)', fontWeight: 'bold' }}>{activeTimeLabel}{!available && !isLoading && ' · indisponible'}</span>
        </div>

        <input
          type="range"
          aria-label="Chronologie des mesures et prévisions"
          min="0"
          max={points.length - 1}
          value={index}
          disabled={locked}
          onChange={event => {
            setIsPlaying(false);
            selectInstant(points[Number(event.target.value)]);
          }}
          style={{
            width: '100%',
            height: '6px',
            borderRadius: '3px',
            background: 'rgba(255,255,255,0.1)',
            outline: 'none',
            cursor: 'pointer',
            WebkitAppearance: 'none'
          }}
        />
      </div>

      {/* Realtime label Indicator */}
      <button
        onClick={() => {
          setIsPlaying(false);
          selectInstant({ kind: 'live' });
        }}
        disabled={locked || live}
        style={{
          background: live ? 'rgba(34,197,94,0.15)' : 'transparent',
          color: live ? 'var(--color-export)' : 'var(--text-secondary)',
          border: `1px solid ${live ? 'var(--color-export)' : 'var(--border-light)'}`,
          borderRadius: '4px',
          padding: '4px 8px',
          fontSize: '10px',
          fontWeight: 'bold',
          cursor: 'pointer',
          outline: 'none',
          transition: 'all 0.2s ease'
        }}
      >
        Live ●
      </button>
    </div>
  );
}
