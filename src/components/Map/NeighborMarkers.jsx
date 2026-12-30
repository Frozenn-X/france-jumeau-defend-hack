import React, { useState, useMemo } from 'react';
import { Marker, Popup } from 'react-map-gl/maplibre';
import { NEIGHBORS } from '../../data/neighbors';

const NEIGHBOR_DETAILS = {
  angleterre: { code: 'UK', color: '#60a5fa' },
  espagne: { code: 'ES', color: '#fbbf24' },
  italie: { code: 'IT', color: '#f97316' },
  suisse: { code: 'CH', color: '#10b981' },
  allemagne_belgique: { code: 'DE/BE', color: '#f43f5e' },
};

export default function NeighborMarkers({ nationalData }) {
  const [hoveredNeighbor, setHoveredNeighbor] = useState(null);

  const latestRecord = useMemo(() => {
    if (!nationalData || nationalData.length === 0) return null;
    return nationalData[0];
  }, [nationalData]);

  if (!latestRecord || latestRecord.isForecast || latestRecord.simulationStatus === 'unavailable') return null;

  return (
    <>
      {Object.entries(NEIGHBORS).map(([key, neighbor]) => {
        const val = Number.isFinite(latestRecord[neighbor.key]) ? latestRecord[neighbor.key] : null;
        const details = NEIGHBOR_DETAILS[key] || { code: 'EU', color: '#ffffff' };
        
        const isExport = val < 0;
        const absVal = val === null ? null : Math.abs(val);

        return (
          <React.Fragment key={key}>
            <Marker
              longitude={neighbor.coords[1]}
              latitude={neighbor.coords[0]}
              anchor="center"
            >
              <div
                onMouseEnter={e => {
                  e.currentTarget.style.transform = 'scale(1.1)';
                  setHoveredNeighbor({
                    ...neighbor,
                    ...details,
                    flow: val,
                    absFlow: absVal,
                    isExport
                  });
                }}
                onMouseLeave={e => {
                  e.currentTarget.style.transform = 'scale(1)';
                  setHoveredNeighbor(null);
                }}
                style={{
                  background: 'rgba(17, 24, 39, 0.9)',
                  border: `1px solid ${details.color}`,
                  borderRadius: '16px',
                  padding: '4px 8px',
                  fontSize: '11px',
                  fontWeight: '700',
                  color: '#ffffff',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '5px',
                  cursor: 'pointer',
                  boxShadow: '0 4px 12px rgba(0,0,0,0.5)',
                  transition: 'all 0.2s',
                  pointerEvents: 'auto'
                }}
              >
                <span style={{
                  background: 'rgba(255,255,255,0.1)',
                  padding: '1px 3px',
                  borderRadius: '3px',
                  fontSize: '9px',
                  fontWeight: '800',
                  color: details.color,
                  lineHeight: '1'
                }}>
                  {details.code}
                </span>
                {val !== null && val !== 0 && (
                  <span style={{
                    fontSize: '11px',
                    color: isExport ? 'var(--color-export)' : 'var(--color-import)'
                  }}>
                    {isExport ? '↗' : '↙'}
                  </span>
                )}
              </div>
            </Marker>
          </React.Fragment>
        );
      })}

      {hoveredNeighbor && (
        <Popup
          longitude={hoveredNeighbor.coords[1]}
          latitude={hoveredNeighbor.coords[0]}
          anchor="bottom"
          closeButton={false}
          closeOnClick={false}
          offset={18}
        >
          <div style={{
            background: 'rgba(17, 24, 39, 0.96)',
            border: `1px solid ${hoveredNeighbor.color}`,
            borderRadius: '8px',
            padding: '10px 14px',
            color: '#f9fafb',
            fontFamily: 'Inter, sans-serif',
            boxShadow: '0 4px 20px rgba(0,0,0,0.5)',
            maxWidth: '240px',
            pointerEvents: 'none'
          }}>
            <div style={{ fontWeight: 'bold', fontSize: '13px', display: 'flex', alignItems: 'center', gap: '6px', marginBottom: '4px' }}>
              <span style={{
                background: 'rgba(255,255,255,0.1)',
                border: '1px solid var(--border-light)',
                padding: '1px 4px',
                borderRadius: '3px',
                fontSize: '9px',
                fontWeight: '800',
                color: hoveredNeighbor.color
              }}>
                {hoveredNeighbor.code}
              </span>
              <span>{hoveredNeighbor.name}</span>
            </div>
            
            <p style={{ fontSize: 11, color: '#cbd5e1' }}>Intensité carbone de ce pays non disponible dans ces données ; ne pas déduire le mix des importations.</p>

            <div style={{ fontSize: '11px', display: 'flex', justifyContent: 'space-between', background: 'rgba(255,255,255,0.03)', padding: '4px 6px', borderRadius: '4px' }}>
              <span>{latestRecord.isSimulation ? 'Échange commercial simulé :' : 'Programme commercial RTE :'}</span>
              <strong style={{ color: hoveredNeighbor.flow === null || hoveredNeighbor.flow === 0 ? '#ffffff' : hoveredNeighbor.isExport ? 'var(--color-export)' : 'var(--color-import)' }}>
                {hoveredNeighbor.flow === null ? 'Indisponible' : hoveredNeighbor.flow === 0 ? '0 MW' : `${hoveredNeighbor.isExport ? 'Export' : 'Import'} ${Math.round(hoveredNeighbor.absFlow).toLocaleString('fr-FR')} MW`}
              </strong>
            </div>
            <div style={{ fontSize: '8.5px', color: '#9ca3af', marginTop: '6px', borderTop: '1px dashed rgba(255,255,255,0.15)', paddingTop: '4px', textAlign: 'right' }}>
              Données : {latestRecord ? (latestRecord.date && latestRecord.heure ? `${latestRecord.date.split('-').reverse().join('/')} à ${latestRecord.heure}` : new Date(latestRecord.date_heure).toLocaleString('fr-FR', { timeZone: 'Europe/Paris' })) : 'En attente...'}
            </div>
          </div>
        </Popup>
      )}
    </>
  );
}
