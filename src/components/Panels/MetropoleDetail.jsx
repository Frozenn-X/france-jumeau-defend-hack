import { useState, useMemo, useEffect } from 'react';
import { useMetropoles } from '../../hooks/useMetropoles';
import { PlugIcon, LightningIcon, AlertIcon } from '../Common/Icons';
import { useAppContext } from '../../context/AppContext';
import { numericMeasurement, formatMeasurement } from '../../utils/regionalMeasurements';

import { getCoordsForMetro } from '../../data/metroCoords';

export default function MetropoleDetail() {
  const { setDetailedItem, mapInstance: map } = useAppContext();
  const { data: metropoles, isLoading } = useMetropoles();
  const [selectedMetroName, setSelectedMetroName] = useState('');

  // Extract unique and latest records for each metropole
  const latestMetropoles = useMemo(() => {
    if (!metropoles || metropoles.length === 0) return {};
    
    const groups = {};
    metropoles.forEach((record) => {
      const name = record.libelle_metropole;
      if (name) {
        if (!groups[name] || record.date_heure > groups[name].date_heure) {
          groups[name] = record;
        }
      }
    });

    return groups;
  }, [metropoles]);

  // Set initial selected metropole cleanly in useEffect
  useEffect(() => {
    const names = Object.keys(latestMetropoles);
    if (names.length > 0 && !selectedMetroName) {
      const defaultMetro = names.find(n => n.includes('Paris') || n.includes('Lyon') || n.includes('Lille')) || names[0];
      setSelectedMetroName(defaultMetro);
    }
  }, [latestMetropoles, selectedMetroName]);

  // Fly to metropole coords when chosen
  useEffect(() => {
    if (!map || !selectedMetroName) return;
    const coords = getCoordsForMetro(selectedMetroName);
    if (coords) {
      map.flyTo({
        center: [coords[1], coords[0]], // [lng, lat]
        zoom: 10.5,
        essential: true,
        duration: 2000
      });
    }
  }, [selectedMetroName, map]);

  if (isLoading) {
    return <div style={{ color: 'var(--text-secondary)', fontSize: '12px' }}>Chargement des métropoles...</div>;
  }

  const metroNames = Object.keys(latestMetropoles);
  const activeMetro = latestMetropoles[selectedMetroName];

  if (!activeMetro) {
    return (
      <div style={{ color: 'var(--text-secondary)', fontSize: '11px', textAlign: 'center', padding: '10px' }}>
        Aucune métropole disponible
      </div>
    );
  }

  const conso = numericMeasurement(activeMetro.consommation);
  const prod = numericMeasurement(activeMetro.production);
  const hasProd = prod !== null;
  const coverage = hasProd && conso !== null && conso > 0 ? 100 * prod / conso : null;
  const net = hasProd && conso !== null ? prod - conso : null;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', width: '100%', height: '100%', fontFamily: 'Inter, sans-serif' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px', borderBottom: '1px solid var(--border-light)', paddingBottom: '4px' }}>
        <h3 style={{ fontSize: '14px', margin: 0, color: 'var(--text-primary)' }}>
          Zoom Métropoles
        </h3>
        
        <select
          value={selectedMetroName}
          onChange={(e) => setSelectedMetroName(e.target.value)}
          style={{
            background: 'var(--bg-secondary)',
            color: 'var(--text-primary)',
            border: '1px solid var(--border-light)',
            borderRadius: '4px',
            fontSize: '10px',
            padding: '2px 4px',
            outline: 'none',
            cursor: 'pointer'
          }}
        >
          {metroNames.map((name) => (
            <option key={name} value={name}>
              {name.replace('Métropole du ', '').replace('Métropole d\'', '').replace('Métropole ', '')}
            </option>
          ))}
        </select>
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', flex: 1, justifyContent: 'center' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '11px', alignItems: 'center' }}>
          <span style={{ color: 'var(--text-secondary)', display: 'flex', alignItems: 'center', gap: '5px' }}>
            <PlugIcon size={12} color="var(--text-secondary)" />
            <span>Consommation</span>
          </span>
          <b style={{ color: 'var(--color-import)' }}>{formatMeasurement(conso)}</b>
        </div>

        {hasProd ? (
          <>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '11px', alignItems: 'center' }}>
              <span style={{ color: 'var(--text-secondary)', display: 'flex', alignItems: 'center', gap: '5px' }}>
                <LightningIcon size={12} color="var(--text-secondary)" />
                <span>Production locale</span>
              </span>
              <b style={{ color: 'var(--color-export)' }}>{formatMeasurement(prod)}</b>
            </div>

            {/* Compare production coverage bar */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: '2px', margin: '2px 0' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '9px', color: 'var(--text-secondary)' }}>
                <span>Couverture locale (production / consommation)</span>
                <span>{coverage === null ? '—' : `${Math.round(coverage)}%`}</span>
              </div>
              <div style={{ height: '6px', background: 'rgba(255,255,255,0.05)', borderRadius: '3px', overflow: 'hidden' }}>
                <div style={{
                  width: `${Math.min(100, Math.max(0, coverage ?? 0))}%`,
                  height: '100%',
                  background: 'linear-gradient(90deg, var(--color-hydro), var(--color-export))',
                  borderRadius: '3px'
                }} />
              </div>
            </div>

            {/* Local net Solde */}
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '10px', paddingTop: '4px', borderTop: '1px dashed var(--border-light)' }}>
              <span style={{ color: 'var(--text-secondary)' }}>Production − consommation</span>
              <span style={{ color: net >= 0 ? 'var(--color-export)' : 'var(--color-import)', fontWeight: 'bold' }}>
                {net === null ? '—' : `${net >= 0 ? '+' : '−'}${Math.round(Math.abs(net)).toLocaleString('fr-FR')} MW`}
              </span>
            </div>
          </>
        ) : (
          <div style={{
            fontSize: '10px',
            color: 'var(--text-secondary)',
            padding: '6px',
            background: 'rgba(255,255,255,0.02)',
            borderRadius: '4px',
            textAlign: 'center',
            border: '1px solid var(--border-light)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: '6px'
          }}>
            <AlertIcon size={12} color="var(--color-warning)" />
            <span>Production locale non disponible (ND)</span>
          </div>
        )}
      </div>

      <small style={{ color: 'var(--text-secondary)' }}>RTE · {activeMetro.date_heure ? new Date(activeMetro.date_heure).toLocaleString('fr-FR', { timeZone:'Europe/Paris' }) : 'date inconnue'} · La différence locale ne constitue pas un flux mesuré.</small>
      <div style={{ marginTop: '10px', display: 'flex', justifyContent: 'center' }}>
        <button
          onClick={() => setDetailedItem({
            type: 'metropole',
            id: selectedMetroName,
            name: selectedMetroName,
            data: activeMetro
          })}
          style={{
            width: '100%',
            background: 'rgba(96, 165, 250, 0.1)',
            border: '1px solid rgba(96, 165, 250, 0.3)',
            borderRadius: '6px',
            color: '#60a5fa',
            padding: '6px 0',
            fontSize: '11px',
            fontWeight: '600',
            cursor: 'pointer',
            transition: 'all 0.2s'
          }}
          onMouseEnter={e => e.currentTarget.style.background = 'rgba(96, 165, 250, 0.2)'}
          onMouseLeave={e => e.currentTarget.style.background = 'rgba(96, 165, 250, 0.1)'}
        >
          + de détails (Audit sources & calculs)
        </button>
      </div>
    </div>
  );
}
