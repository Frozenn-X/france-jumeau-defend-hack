
import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useEnergyData } from '../../hooks/useEnergyData';
import { makeAssetPlan, makeObservedBaseline, makeDemoBaseline, DEFAULTS } from '../../utils/fourTwinModels.js';
import { simulateScenarioLab, scenarioBaselineSampleFromRte } from '../../utils/scenarioLab.js';
import TwinScene from './TwinScene';
import './fourTwins.css';

const modules={
  hydro:{label:'Barrage hydraulique',short:'Hydro',color:'#60a5fa',intro:'De l’eau stockée à l’électricité. Observe le niveau du réservoir au fil du scénario.',source:'https://www.energy.gov/cmei/water/how-hydropower-works',sourceLabel:'DOE — énergie hydraulique',assumptions:'Chute constante, rendement illustratif 85 %, sans pompage. Les entrées d’eau et la taille pilotent la réserve ; aucun débit réel de barrage.'},
  wind:{label:'Parc éolien',short:'Éolien',color:'#67e8f9',intro:'Du vent au rotor, de la génératrice au réseau. Dimensionne un parc générique.',source:'https://www.energy.gov/cmei/wind/articles/how-do-wind-turbines-survive-severe-weather-and-storms',sourceLabel:'DOE — fonctionnement éolien',assumptions:'Courbe générique : démarrage 3 m/s, puissance nominale à 12 m/s, arrêt à 25 m/s. Pas une courbe constructeur ; vent constant hypothétique.'},
  nuclear:{label:'Centrale nucléaire',short:'Nucléaire',color:'#a5b4fc',intro:'De la chaleur à l’alternateur, puis au réseau. Comparaison agrégée, pas de conduite de réacteur.',source:'https://assets.rte-france.com/prod/public/2026-03/Bilan-electrique-2025-rapport-complet.pdf',sourceLabel:'RTE — Bilan électrique 2025',assumptions:'Centrale moyenne pédagogique : 63 GW installés / 18 sites productifs ≈ 3,5 GW. Disponibilité paramétrique, pas une mesure de parc, pas de simulation d’exploitation.'},
  solar:{label:'Champ solaire',short:'Solaire',color:'#fcd34d',intro:'Des photons au courant continu, puis alternatif. Surface, soleil et température modulent la puissance.',source:'https://pvpmc.sandia.gov/modeling-guide/2-dc-module-iv/point-value-models/pvwatts/',sourceLabel:'Sandia — PVWatts',assumptions:'Température de cellule constante et irradiation en sinusoïde diurne hypothétique (pic, lever/coucher UTC), coefficient −0,4 %/°C illustratif, pertes agrégées 4 %, puissance AC écrêtée avant intégration analytique sur chaque intervalle.'},
};
const fields={
  hydro:[['volumeMm3','Volume utilisable',0,100,.5,'Mm³'],['fillPercent','Remplissage initial',0,100,1,'%'],['head','Hauteur de chute',1,300,1,'m'],['flow','Débit turbiné maximal',0,500,1,'m³/s'],['inflow','Débit entrant',0,200,1,'m³/s']],
  wind:[['turbines','Nombre de turbines',1,100,1,''],['ratingMW','Puissance par turbine',1,12,.5,'MW'],['windSpeed','Vitesse du vent',0,35,.5,'m/s'],['lossPercent','Pertes du parc',0,35,1,'%']],
  nuclear:[['availabilityPercent','Disponibilité hypothétique',0,100,1,'%']],
  solar:[['areaHa','Surface de panneaux',0,1000,1,'ha'],['efficiencyPercent','Rendement module',10,26,.5,'%'],['irradiance','Irradiation dans le plan',0,1200,10,'W/m² max.'],['sunriseHour','Lever hypothétique UTC',0,23,.5,'h'],['sunsetHour','Coucher hypothétique UTC',1,24,.5,'h'],['cellTemperature','Température de cellule',-10,80,1,'°C'],['inverterRatioPercent','Capacité AC / nominal DC',25,100,1,'%']],
};
const display=(number,unit='MW',digits=1)=>Number.isFinite(number)?number.toLocaleString('fr-FR',{maximumFractionDigits:digits})+' '+unit:'Indisponible';
const timeLabel=at=>at?at.slice(0,16).replace('T',' ')+' UTC':'—';
const cloneRows=rows=>(Array.isArray(rows)?rows:[]).map(row=>({...row}));
const utcQuarter=at=>Number.isFinite(Date.parse(at))&&Date.parse(at)%900000===0;
const demoStart=at=>new Date(Math.floor((Date.parse(at)||Date.now())/1800000)*1800000).toISOString();

function Slider({spec,value,onChange}){
  const [key,label,min,max,step,unit]=spec;
  return <label className="ft-slider">
    <span><span>{label}</span><b>{value.toLocaleString('fr-FR')} {unit}</b></span>
    <input type="range" min={min} max={max} step={step} value={value}
      aria-label={label} aria-valuetext={value+' '+unit} onChange={e=>onChange(key,Number(e.target.value))}/>
  </label>;
}
function Metric({label,value,unit='MW',testId}){
  return <div className="ft-metric"><span>{label}</span><strong data-testid={testId}>{display(value,unit)}</strong></div>;
}
function BalanceChart({steps,index}){
  const values=steps.flatMap(s=>[s.baseline.residualMW,s.scenario.residualMW]).filter(Number.isFinite);
  const ceiling=Math.max(1,...values.map(Math.abs));
  const width=520,height=100;
  const x=i=>steps.length>1?i/(steps.length-1)*width:0;
  const y=v=>height/2-v/ceiling*height*.43;
  function line(section){
    let d='', started=false;
    for(const [i,s] of steps.entries()){
      const v=s[section].residualMW;
      if(!Number.isFinite(v)){started=false;continue;}
      d+=(started?'L':'M')+x(i).toFixed(2)+' '+y(v).toFixed(2)+' ';
      started=true;
    }
    return d;
  }
  return <div className="ft-chart">
    <div><strong>Reste de bilan MW</strong><small>Mesure de référence · scénario</small></div>
    {!values.length?<p role="status">Aucune paire de données de bilan exploitable.</p>:<svg viewBox={'0 0 '+width+' '+height} role="img" aria-label="Courbes du résidu du bilan national de référence et du scénario ; les lacunes ne sont pas interpolées.">
      <path d={'M0 '+height/2+' H'+width} stroke="#7ca0b0" strokeDasharray="4 5" opacity=".5"/>
      <path d={line('baseline')} fill="none" stroke="#90a5bb" strokeWidth="2"/>
      <path d={line('scenario')} fill="none" stroke="var(--ft-accent)" strokeWidth="2.5"/>
      <path d={'M'+x(index)+' 0 V'+height} stroke="#eef4ff" strokeOpacity=".65" strokeDasharray="4 3"/>
    </svg>}
  </div>;
}

export function FourTwinsLab({session,onClose,onRefreshReference}){
  const modal=useRef(null), pending=useRef(null);
  const [type,setType]=useState('hydro'),[configs,setConfigs]=useState(()=>({...DEFAULTS}));
  const [part,setPart]=useState(0),[horizon,setHorizon]=useState(24),[source,setSource]=useState('observed');
  const [rows,setRows]=useState(()=>cloneRows(session.rows)),[fetching,setFetching]=useState(false),[fetchStatus,setFetchStatus]=useState('');
  const [mobilePanel,setMobilePanel]=useState(null),[mobileSource,setMobileSource]=useState(false);
  const [index,setIndex]=useState(0),[playing,setPlaying]=useState(false),[delta,setDelta]=useState(0);
  const config=configs[type], meta=modules[type];
  const baseline=useMemo(()=>{
    if(source==='demo') return makeDemoBaseline(demoStart(session.anchor),horizon);
    if(!utcQuarter(session.anchor)) return null;
    return makeObservedBaseline(rows,session.anchor,horizon,scenarioBaselineSampleFromRte);
  },[source,session.anchor,horizon,rows]);
  const plan=useMemo(()=>makeAssetPlan(type,config,baseline?.samples.length??horizon*2,baseline?.stepMinutes??30,baseline?.samples[0]?.at??demoStart(session.anchor)),[type,config,baseline,horizon,session.anchor]);
  const run=useMemo(()=> {
    if(!baseline)return null;
    try{return simulateScenarioLab({baseline,scenario:{assets:[plan.asset],demandDeltaMW:delta}});}
    catch{return null;}
  },[baseline,plan,delta]);
  const actualCount=run?.steps.length??plan.frames.length;
  const selected=Math.min(index,actualCount-1);
  const current=run?.steps[selected],frame=plan.frames[selected];
  const totals=run?.summary.scenario;
  const output=current?.scenario.assetGenerationMW;
  const producedMWh=run?.summary.assetGeneration.fullOutputMWh??null;
  useEffect(()=>{
    const dialog=modal.current, previouslyFocused=document.activeElement;
    if(typeof dialog.showModal==='function')dialog.showModal();else dialog.setAttribute('open','');
    return ()=>{
      pending.current?.abort();
      if(typeof dialog.close==='function'&&dialog.open)dialog.close();
      const fallback = window.matchMedia?.('(max-width: 768px)').matches
        ? document.querySelector('.mobile-view-dock button[aria-pressed="true"]')
        : document.querySelector('.desktop-panel-options summary');
      const target = previouslyFocused?.isConnected && previouslyFocused.getClientRects().length ? previouslyFocused : fallback;
      target?.focus?.();
    };
  },[]);
  const ended=selected>=actualCount-1;
  useEffect(()=>{
    if(!playing||ended)return;
    const id=setTimeout(()=>setIndex(selected+1),800);
    return ()=>clearTimeout(id);
  },[playing,ended,selected]);
  function changeModule(next){setType(next);setPart(0);setPlaying(false);setIndex(0);}
  function chooseSource(next){setPlaying(false);setIndex(0);setSource(next);}
  function chooseHorizon(next){setPlaying(false);setIndex(0);setHorizon(next);}
  function changeParam(key,value){setPlaying(false);setConfigs(prev=>{const next={...prev[type],[key]:value};if(type==="solar"&&key==="sunriseHour"&&next.sunriseHour>=next.sunsetHour)next.sunsetHour=Math.min(24,next.sunriseHour+.5);if(type==="solar"&&key==="sunsetHour"&&next.sunsetHour<=next.sunriseHour)next.sunriseHour=Math.max(0,next.sunsetHour-.5);return {...prev,[type]:next};});}
  async function loadHistory(){
    pending.current?.abort();
    const controller=new AbortController();pending.current=controller;
    setFetching(true);setFetchStatus('Chargement du catalogue national…');
    try{
      const response=await fetch('/api/energy/national?limit=1000',{signal:controller.signal,cache:'no-store'});
      const body=await response.json();
      if(!response.ok||!Array.isArray(body.results))throw new Error('Données indisponibles');
      if(controller.signal.aborted)return;
      setPlaying(false);setIndex(0);
      setRows([...cloneRows(session.rows),...cloneRows(body.results)]);
      setFetchStatus('Historique chargé. L’ancre UTC ne change pas.');
    }catch{if(!controller.signal.aborted)setFetchStatus('Historique étendu indisponible. Les données initiales restent inchangées.');}
    finally{if(!controller.signal.aborted)setFetching(false);}
  }
  return <dialog ref={modal} className="ft-dialog" aria-labelledby="ft-heading" onCancel={e=>{e.preventDefault();onClose();}} style={{'--ft-accent':meta.color}}>
    <header className="ft-header">
      <div><div className="ft-eyebrow">FRANCEJUMEAU / SCENARIO LAB</div><h2 id="ft-heading">Jumeaux énergétiques</h2><p>Explorer, comparer et comprendre l’énergie. Aucun pilotage réel.</p></div>
      <button className="ft-close" type="button" onClick={onClose} aria-label="Fermer les jumeaux énergétiques">×</button>
    </header>
    <nav className="ft-modules" aria-label="Filières énergétiques">
      {Object.entries(modules).map(([id,m])=><button type="button" key={id} aria-pressed={type===id} onClick={()=>changeModule(id)} style={{'--module-color':m.color}}>
        <span className="ft-dot"/><span>{m.label}</span>
      </button>)}
    </nav>
    <button type="button" className="ft-mobile-source" aria-controls="ft-source-panel" aria-expanded={mobileSource} onClick={()=>setMobileSource(v=>!v)}>{source==="demo"?"Hypothèse":"Historique"} · {horizon} h · source et horizon {mobileSource?"−":"+"}</button>
    <div id="ft-source-panel" className="ft-source" data-mobile-open={mobileSource}>
      <div className="ft-source-choices">
        <button type="button" aria-pressed={source==='observed'} onClick={()=>chooseSource('observed')}>Historique observé</button>
        <button type="button" aria-pressed={source==='demo'} onClick={()=>chooseSource('demo')}>Démonstration hypothétique</button>
      </div>
      <div className="ft-source-text"><b>{source==='demo'?'HYPOTHÈSE':'RÉFÉRENCE HISTORIQUE GELÉE'}</b><span>Source : {baseline?.source??'indisponible'}</span>
        {source==='observed'&&<small>Ancre sélectionnée : {timeLabel(session.anchor)} · fin exclusive du scénario : {timeLabel(run?.baseline.endAt)} · référence échantillonnée, intégration approximative ; apport simulé moyen du pas.</small>}
        {source==='observed'&&session.anchor==null&&onRefreshReference!==undefined&&<><small>La référence historique n'était pas disponible à l'ouverture. Vous pouvez choisir une observation dès son chargement, ou utiliser la démonstration hypothétique.</small><button type="button" disabled={!onRefreshReference} onClick={onRefreshReference}>Utiliser la première observation disponible</button></>}
        {source==='observed'&&<button type="button" disabled={fetching||session.anchor==null} onClick={loadHistory}>Charger l’historique étendu</button>}
        {fetchStatus&&<small role="status">{fetchStatus}</small>}
      </div>
      <div className="ft-horizons" aria-label="Durée">{[24,48].map(h=><button key={h} type="button" aria-pressed={horizon===h} onClick={()=>chooseHorizon(h)}>{h} h</button>)}</div>
    </div>
    <div className="ft-mobile-controls" aria-label="Panneaux du jumeau">
      {[["inputs","Conditions"],["timeline","Temps"],["metrics","Résultats"]].map(([key,label])=><button type="button" key={key} aria-expanded={mobilePanel===key} aria-controls={"ft-"+key+"-panel"} onClick={()=>setMobilePanel(prev=>prev===key?null:key)}>{label} {mobilePanel===key?"−":"+"}</button>)}
    </div>
    <div className="ft-layout">
      <aside id="ft-inputs-panel" className="ft-panel ft-inputs" data-mobile-open={mobilePanel==="inputs"}><div className="ft-panel-label">01 / CONDITIONS</div><h3>{meta.label}</h3><p className="ft-small">{meta.intro}</p>
        <div className="ft-badge">Paramètres de scénario hypothétiques</div>
        {fields[type].map(spec=><Slider key={spec[0]} spec={spec} value={config[spec[0]]} onChange={changeParam}/>)}
        <hr/>
        <Slider spec={['demand','Variation nationale de demande',-5000,5000,100,'MW']} value={delta} onChange={(_,v)=>{setPlaying(false);setDelta(v);}}/>
        <p className="ft-small">Contexte météo à l’ancre : {session.weather?.complete && Date.parse(session.weather.timestamp)===Date.parse(session.anchor) ? <>{display(session.weather.temperature,'°C')} · vent moyen 10 m {display(session.weather.windSpeed,'km/h')} · Open-Meteo (modèle, non utilisé dans les calculs)</> : 'indisponible ou non aligné (non utilisé)'}</p>        <small className="ft-small">Pas de météo réelle déduite des mesures. Les conditions sont des hypothèses définies ci-dessus (cycle diurne solaire simplifié).</small>
        <button type="button" className="ft-reset" onClick={()=>{setConfigs(prev=>({...prev,[type]:DEFAULTS[type]}));setIndex(0);setPlaying(false);setDelta(0);}}>Réinitialiser</button>
      </aside>
      <section className="ft-center" aria-label="Vue et chronologie">
        <TwinScene type={type} frame={frame} rated={plan.asset.ratedMW} output={output} activePart={part} setActivePart={setPart}/>
        <div id="ft-timeline-panel" className="ft-panel ft-timeline" data-mobile-open={mobilePanel==="timeline"}>
          <div className="ft-timeline-top"><span className="ft-panel-label">02 / TEMPS</span><strong>{timeLabel(current?.at)}{current&&' → '+timeLabel(current.endAt)}</strong></div>
          <div className="ft-player">
            <button type="button" aria-label="Instant précédent" disabled={selected===0} onClick={()=>{setPlaying(false);setIndex(Math.max(0,selected-1));}}>‹</button>
            <button type="button" disabled={!run} onClick={()=>{if(ended)setIndex(0);setPlaying(!playing||ended);}}>{playing&&!ended?'Pause':'Lecture'}</button>
            <input type="range" aria-label="Instant UTC" aria-valuetext={timeLabel(current?.at)} min="0" max={actualCount-1} value={selected} onChange={e=>{setPlaying(false);setIndex(Number(e.target.value));}}/>
            <button type="button" aria-label="Instant suivant" disabled={ended} onClick={()=>{setPlaying(false);setIndex(selected+1);}}>›</button>
          </div>
          <div className="ft-timeline-labels"><span>{timeLabel(run?.steps[0]?.at)}</span><span>{actualCount} pas · {baseline?.stepMinutes??30} min</span><span>{timeLabel(run?.steps.at(-1)?.endAt)}</span></div>
        </div>
        <div className="ft-panel ft-chart-card" data-mobile-open={mobilePanel==="timeline"}><BalanceChart steps={run?.steps??[]} index={selected}/></div>
      </section>
      <aside id="ft-metrics-panel" className="ft-panel ft-metrics" data-mobile-open={mobilePanel==="metrics"}>
        <div className="ft-panel-label">03 / ÉNERGIE & BILAN</div>
        <Metric label="Installation — puissance" value={output} testId="ft-asset-output"/>
        <Metric label="Puissance nominale" value={plan.asset.ratedMW}/>
        <Metric label="Énergie modélisée sur l’horizon" value={producedMWh} unit="MWh"/>
        {type==='hydro'&&<>
          <Metric label="Réserve après le pas" value={frame.volumeAfterM3/1000000} unit="Mm³"/>
          <Metric label="Eau déversée sur le pas" value={frame.spillM3} unit="m³"/>
        </>}
        {type==='solar'&&<Metric label="Puissance DC moyenne avant pertes" value={frame.dcMW}/>}
        <hr/>
        <Metric label="Demande nationale — référence" value={current?.baseline.demandMW}/>
        <Metric label="Reste de bilan — référence" value={current?.baseline.residualMW}/>
        <Metric label="Reste de bilan — scénario" value={current?.scenario.residualMW}/>
        <Metric label="Variation du bilan" value={current?.scenario.deltaResidualMW}/>
        <Metric label="Déficit scénario (horizon complet)" value={totals?.fullTotals?.deficitMWh} unit="MWh"/>
        <Metric label="Surplus scénario (horizon complet)" value={totals?.fullTotals?.surplusMWh} unit="MWh"/>
        <p className="ft-small" role="status">{totals?totals.completeIntervals+' sur '+totals.totalIntervals+' intervalles avec bilan complet':'Aucun bilan calculable à cette ancre. Choisir une démonstration hypothétique si nécessaire.'}</p>
        <p className="ft-small">Ajout hypothétique au système national, pas un remplacement de centrale. Un résidu ne signifie ni coupure ni ordre de dispatch.</p>
      </aside>
    </div>
    <footer className="ft-footer"><strong>Hypothèses et sources :</strong> {meta.assumptions} <a href={meta.source} target="_blank" rel="noopener noreferrer">{meta.sourceLabel}</a>
      {type==='nuclear'&&<> · <a href="https://www.edf.fr/groupe-edf/comprendre/production/nucleaire/fonctionnement-centrale-nucleaire" target="_blank" rel="noopener noreferrer">EDF — parc nucléaire</a></>}
      {' · '}<a href="https://odre.opendatasoft.com/explore/dataset/eco2mix-national-cons-def/information/" target="_blank" rel="noopener noreferrer">ODRÉ — données nationales</a>
    </footer>
  </dialog>;
}

export default function FourTwinsLauncher(){
  const {at,observations,weather}=useEnergyData();
  const [session,setSession]=useState(null);
  return <>
    <button className="ft-launch" type="button" onClick={()=>setSession({anchor:at??null,rows:cloneRows(observations),weather:weather?.aggregated?{...weather.aggregated}:null})}>Jumeaux énergétiques · Scenario Lab</button>
    {session&&createPortal(<FourTwinsLab session={session} onClose={()=>setSession(null)}/>,document.body)}
  </>;
}
