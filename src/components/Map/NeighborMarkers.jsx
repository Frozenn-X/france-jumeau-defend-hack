import { useState } from 'react';
import { Marker, Popup } from 'react-map-gl/maplibre';
import { NEIGHBORS } from '../../data/neighbors';

const DETAILS = {
  angleterre: { code: 'UK', color: '#60a5fa' }, espagne: { code: 'ES', color: '#fbbf24' },
  italie: { code: 'IT', color: '#f97316' }, suisse: { code: 'CH', color: '#10b981' },
  allemagne_belgique: { code: 'DE/BE', color: '#f43f5e' },
};
function commercialValue(record, key) { return Number.isFinite(record?.[key]) ? record[key] : null; }
function label(value) {
  return value === null ? 'Indisponible' : value === 0 ? '0 MW' : `${value < 0 ? 'Export' : 'Import'} ${Math.abs(value).toLocaleString('fr-FR')} MW`;
}
const flowColor = value => value === null || value === 0 ? '#e2e8f0' : value < 0 ? 'var(--color-export)' : 'var(--color-import)';

export default function NeighborMarkers({ nationalData }) {
  const [hoveredId, setHoveredId] = useState(null);
  const [pinnedId, setPinnedId] = useState(null);
  const latestRecord = nationalData?.[0];
  if (!latestRecord || latestRecord.isForecast || latestRecord.simulationStatus === 'unavailable') return null;
  const activeId = pinnedId ?? hoveredId;
  const active = activeId ? NEIGHBORS[activeId] : null;
  // Only selection identity lives in state. Amount, nature and timestamp always use the same record.
  const activeValue = active ? commercialValue(latestRecord, active.key) : null;
  const close = () => { setPinnedId(null); setHoveredId(null); };
  return <>
    {Object.entries(NEIGHBORS).map(([id, neighbor]) => {
      const val = commercialValue(latestRecord, neighbor.key);
      const details = DETAILS[id];
      return <Marker key={id} longitude={neighbor.coords[1]} latitude={neighbor.coords[0]} anchor="center">
        <button type="button" data-testid={`neighbor-marker-${id}`} data-map-label={`neighbor-${id}`} data-priority="0" data-longitude={neighbor.coords[1]} data-latitude={neighbor.coords[0]} aria-label={`${neighbor.name} · Programme commercial : ${label(val)}`} aria-expanded={activeId === id}
          onMouseEnter={() => setHoveredId(id)} onMouseLeave={() => setHoveredId(current => current === id ? null : current)}
          onFocus={() => setHoveredId(id)} onBlur={() => setHoveredId(current => current === id ? null : current)}
          onClick={event => { event.stopPropagation(); if (pinnedId === id) close(); else setPinnedId(id); }}
          onKeyDown={event => { if (event.key === 'Escape') { event.stopPropagation(); close(); } }}
          style={{ background:'rgba(17, 24, 39, 0.94)', border:`1px solid ${details.color}`, borderRadius:12, padding:'5px 8px', fontSize:11, fontWeight:700, color:'#fff', display:'flex', alignItems:'center', gap:5, cursor:'pointer', boxShadow:'0 4px 12px rgba(0,0,0,.5)', pointerEvents:'auto', whiteSpace:'nowrap' }}>
          <span style={{color:details.color}}>{details.code}</span>{latestRecord.isSimulation && <span>Sim.</span>}<span style={{color:flowColor(val)}}>{label(val)}</span>
        </button>
      </Marker>;
    })}
    {active && <Popup longitude={active.coords[1]} latitude={active.coords[0]} anchor="bottom" closeButton={false} closeOnClick={false} offset={18}>
      <div data-testid="neighbor-popup" role="status" style={{background:'rgba(17,24,39,.96)',border:`1px solid ${DETAILS[activeId].color}`,borderRadius:8,padding:'10px 14px',color:'#f9fafb',maxWidth:240,pointerEvents:'none'}}>
        <div style={{fontWeight:700,fontSize:13,marginBottom:4}}>{DETAILS[activeId].code} · {active.name}</div>
        <p style={{fontSize:11,color:'#cbd5e1'}}>Intensité carbone de ce pays non disponible dans ces données ; ne pas déduire le mix des importations.</p>
        <div style={{fontSize:11,display:'flex',gap:6,justifyContent:'space-between',background:'rgba(255,255,255,.03)',padding:'4px 6px',borderRadius:4}}>
          <span>{latestRecord.isSimulation ? 'Échange commercial simulé :' : 'Programme commercial RTE :'}</span><strong style={{color:flowColor(activeValue)}}>{label(activeValue)}</strong>
        </div>
        <div style={{fontSize:10,color:'#cbd5e1',marginTop:6}}>Données : {Number.isFinite(Date.parse(latestRecord.date_heure)) ? new Date(latestRecord.date_heure).toLocaleString('fr-FR',{timeZone:'Europe/Paris',timeZoneName:'shortOffset'}) : 'Horodatage indisponible'}</div>
      </div>
    </Popup>}
  </>;
}
