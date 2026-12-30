import { useEnergyData } from '../../hooks/useEnergyData';
import { productionMW, physicalBalanceMW } from '../../utils/energyModel.js';

const fmt = value => Number.isFinite(value) ? `${value.toLocaleString('fr-FR')} MW` : '—';
const FILIERES = [['nucleaire', 'Nucléaire'], ['eolien', 'Éolien'], ['solaire', 'Solaire'], ['hydraulique', 'Hydraulique'], ['gaz', 'Gaz'], ['bioenergies', 'Bioénergies'], ['fioul', 'Fioul'], ['charbon', 'Charbon']];

/** Dernière observation RTE, volontairement indépendante du scénario courant. */
export default function EnergyFlowSankey({ isOpen, onClose }) {
  const { national } = useEnergyData();
  if (!isOpen) return null;
  const record = national?.[0];
  const total = productionMW(record);
  const residual = physicalBalanceMW(record);
  const exchange = Number.isFinite(record?.ech_physiques) ? record.ech_physiques : null;
  const date = record?.date_heure && Number.isFinite(Date.parse(record.date_heure)) ? new Date(record.date_heure).toLocaleString('fr-FR', { timeZone: 'Europe/Paris' }) : 'inconnue';
  const panel = { flex: 1, minWidth: 145, border: '1px solid var(--border-light)', borderRadius: 8, padding: 10 };
  const numberRow = { display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 8, marginBottom: 6 };
  // The aggregate bars share one MW scale; no invented allocation of a given source to an end user.
  const inputs = residual === null ? [] : [['Production', total, '#60a5fa'], ['Import net', Math.max(0, exchange), '#34d399'], ['Décharge batteries', record.destockage_batterie, '#fbbf24']];
  const outputs = residual === null ? [] : [['Consommation', record.consommation, '#60a5fa'], ['Export net', Math.max(0, -exchange), '#34d399'], ['Pompage STEP', -record.pompage, '#a78bfa'], ['Charge batteries', -record.stockage_batterie, '#fbbf24']];
  const inputMW = inputs.reduce((n, [, value]) => n + value, 0);
  const outputMW = outputs.reduce((n, [, value]) => n + value, 0);
  const flowScale = Math.max(inputMW, outputMW, 1);
  return <div onClick={onClose} style={{ position: 'fixed', inset: 0, zIndex: 9999, background: 'rgba(0,0,0,0.7)', backdropFilter: 'blur(6px)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 10, fontFamily: 'Inter, sans-serif' }}>
    <section role="dialog" aria-modal="true" aria-label="Bilan électrique national" onClick={e => e.stopPropagation()} style={{ background: 'linear-gradient(145deg, #0f1629, #111827)', border: '1px solid var(--border-light)', borderRadius: 16, width: '740px', maxWidth: '100%', maxHeight: '88vh', overflowY: 'auto', padding: 16, fontSize: 12, color: '#d1d5db' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}><h2 style={{ margin: 0, fontSize: 17 }}>D’où vient l’électricité et où va-t-elle ?</h2><button aria-label="Fermer" onClick={onClose}>✕</button></div>
      <p>Dernière observation nationale RTE (France métropolitaine continentale, hors Corse) : {date}. Indépendante du scénario affiché sur la carte.</p>
      {!record ? <p role="status">Aucune observation disponible.</p> : <>
        {residual !== null && <figure style={{ margin: '0 0 12px', padding: 10, border: '1px solid var(--border-light)', borderRadius: 8 }}>
          <figcaption style={{ fontWeight: 'bold', marginBottom: 6 }}>Puissances entrantes et sortantes · même échelle (MW)</figcaption>
          {[["Entrées", inputs, inputMW], ["Sorties", outputs, outputMW]].map(([label, components, sum]) => <div key={label} style={{ marginBottom: 8 }}>
            <div style={numberRow}><span>{label}</span><b>{fmt(sum)}</b></div>
            <div aria-hidden="true" style={{ height: 12, borderRadius: 4, background: '#1e293b', overflow: 'hidden', display: 'flex' }}>
              {components.map(([name, value, color]) => <span key={name} title={`${name} : ${fmt(value)}`} style={{ background: color, width: `${100 * value / flowScale}%` }} />)}
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '3px 12px', fontSize: 10, marginTop: 4 }}>
              {components.map(([name, value, color]) => <span key={name}><span aria-hidden="true" style={{ color }}>●</span> {name} : {fmt(value)}</span>)}
            </div>
          </div>)}
          <small>Résidu entrées − sorties : {fmt(residual)}. Cette visualisation globale ne déduit pas les flux entre filières et secteurs.</small>
        </figure>}
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
          <div style={panel}>
            <h3 style={{ color: '#60a5fa', margin: '0 0 8px' }}>Production · {fmt(total)}</h3>
            {FILIERES.map(([key, name]) => <div key={key} style={numberRow}><span>{name}</span><b>{fmt(record[key])}</b></div>)}
            <small>L’hydraulique inclut le turbinage STEP. Les batteries sont comptées séparément.</small>
          </div>
          <div style={panel}>
            <h3 style={{ color: '#fbbf24', margin: '0 0 8px' }}>Échanges et stockage</h3>
            <div style={numberRow}><span>Solde physique {exchange !== null && exchange !== 0 ? exchange < 0 ? '(export)' : '(import)' : ''}</span><b>{fmt(exchange)}</b></div>
            <div style={numberRow}><span>Pompage STEP</span><b>{fmt(record.pompage)}</b></div>
            <div style={numberRow}><span>Charge batteries</span><b>{fmt(record.stockage_batterie)}</b></div>
            <div style={numberRow}><span>Décharge batteries</span><b>{fmt(record.destockage_batterie)}</b></div>
            <small>Signes RTE : import / décharge positifs, export / pompage / charge négatifs.</small>
          </div>
          <div style={panel}>
            <h3 style={{ color: '#f43f5e', margin: '0 0 8px' }}>Consommation · {fmt(record.consommation)}</h3>
            <p>La consommation RTE inclut les pertes électriques des réseaux. Il ne faut donc pas les ajouter une seconde fois.</p>
            <p>La ventilation résidentiel, industrie, tertiaire et transports n’est pas observée à ce pas de temps et n’est pas inventée.</p>
          </div>
        </div>
        <div style={{ marginTop: 12, padding: 12, borderRadius: 8, border: '1px solid rgba(96,165,250,0.3)', background: 'rgba(96,165,250,0.05)' }}>
          <strong>Contrôle du bilan électrique :</strong><p>Production + solde physique + pompage + charge batteries + décharge batteries − consommation = <b>{fmt(residual)}</b></p>
          {residual === null ? <p role="status">Contrôle impossible : au moins un terme manque.</p> : <p>Résidu observé (arrondis et écarts de mesure possibles), pas une estimation des pertes ni un diagnostic de risque de blackout.</p>}
          <p>Source : <a href="https://www.rte-france.com/donnees-publications/eco2mix-donnees-temps-reel/consommation-france" target="_blank" rel="noopener noreferrer">RTE éCO₂mix – consommation France</a>.</p>
        </div>
      </>}
    </section>
  </div>;
}
