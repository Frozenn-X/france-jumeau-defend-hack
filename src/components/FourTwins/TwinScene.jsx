
import { useId } from 'react';

const positions={
  hydro:[['Réservoir',180,118],['Barrage',290,172],['Turbine',420,242],['Réseau',632,220]],
  wind:[['Vent',170,80],['Rotor',313,105],['Génératrice',440,156],['Réseau',632,220]],
  nuclear:[['Chaleur',215,155],['Vapeur',340,125],['Alternateur',465,215],['Réseau',632,220]],
  solar:[['Soleil',190,60],['Panneaux DC',305,200],['Onduleur AC',490,240],['Réseau',632,220]],
};
const details={
  hydro:['Le volume utilisable évolue à chaque pas selon le débit entrant, turbiné et déversé.','La hauteur de chute supposée constante convertit le débit en énergie potentielle.','La turbine et la génératrice délivrent une puissance limitée par le débit et les hypothèses du modèle.','Le transformateur symbolise l’injection d’électricité. Le trajet est pédagogique, pas le réseau réel.'],
  wind:['Vitesse du vent supposée constante sur le scénario, à la hauteur des turbines.','Un rotor transforme une partie de l’énergie cinétique du vent. La courbe générique sature et coupe au-delà des seuils.','La génératrice convertit la rotation en électricité. Les pertes du parc réduisent la puissance disponible.','La puissance agrégée est injectée dans le bilan national pédagogique.'],
  nuclear:['Source thermique représentée symboliquement. Aucun paramètre de réacteur ni de conduite n’est modélisé.','Une centrale transforme la chaleur en travail mécanique via un cycle vapeur générique.','L’alternateur convertit ce travail en électricité. La puissance affichée est une hypothèse agrégée de disponibilité.','L’électricité est ajoutée au bilan national, sans modèle de réseau ni d’exploitation d’installation.'],
  solar:['Irradiation dans le plan des modules : pic et heures de lever/coucher hypothétiques. La température des cellules est un autre paramètre.','Les cellules convertissent l’énergie solaire en courant continu. La surface est celle des panneaux, pas du terrain.','L’onduleur convertit le courant continu en courant alternatif et limite la puissance AC.','L’électricité injectée est limitée par les pertes et la capacité d’onduleur.'],
};

function Pylon(){
  return <g fill="none" stroke="#92acc1" strokeWidth="2.1" strokeLinejoin="round">
    <path d="M624 254 645 133 666 254M624 254h42M632 211h26M636 182h18M632 211l22-29M658 211l-22-29M625 254l33-43M666 254l-34-43M620 165h50M612 191h66M645 133v-17M619 165v10M671 165v10M612 191v10M678 191v10"/>
    <path stroke="#4f647c" d="M670 165q30 10 54-3M678 191q25 12 50 0"/>
  </g>;
}
function Block({x,y,w=90,h=45,depth=25,color='#3a526a'}){
  return <g stroke="#91b9d1" strokeOpacity=".22" strokeLinejoin="round">
    <path fill={color} d={'M '+x+' '+y+' h'+w+' v'+h+' h-'+w+'z'}/>
    <path fill="#7595ae" d={'M '+x+' '+y+' l'+depth+' -'+depth+' h'+w+' l-'+depth+' '+depth+'z'}/>
    <path fill="#26394c" d={'M '+(x+w)+' '+y+' l'+depth+' -'+depth+' v'+h+' l-'+depth+' '+depth+'z'}/>
    <path stroke="#c1d9e8" strokeOpacity=".35" d={'M '+(x+10)+' '+(y+12)+' h'+Math.max(14,w-20)}/>
  </g>;
}
function WindTurbine({x,y,scale=1,moving}){
  return <g transform={'translate('+x+' '+y+') scale('+scale+')'}>
    <ellipse cx="0" cy="5" rx="33" ry="7" fill="#020e17" opacity=".6"/>
    <path d="M-5 0 -2 -91 4 -91 7 0z" fill="#afc7d7" stroke="#dcecf4" strokeWidth=".8"/>
    <rect x="-7" y="-99" width="21" height="9" rx="3" fill="#dae5ee"/>
    <g transform="translate(0 -95)">
      <g className={moving?'ft-rotor':''}><circle r="50" fill="transparent" stroke="none"/>
        <path d="M0 0 -5 -7 -3 -48 4 -28 3 -6z M0 0 7 0 40 25 19 18 2 6z M0 0 -4 6 -40 25 -15 7 -6 -1z" fill="#d9e9f2"/>
        <circle r="5" fill="#5f8096" stroke="#f1fafb"/>
      </g>
    </g>
  </g>;
}
function SolarRow({x,y}){
  return <g transform={'translate('+x+' '+y+')'} stroke="#6b99b6" strokeWidth="1">
    <path d="M8 32v9m66 -9v9" stroke="#9bb6c5"/>
    <path d="M0 0h79l25 30H25z" fill="#133b64"/>
    <path d="M26 0l25 30M52 0l25 30M8 10h79M17 20h79" stroke="#81b7d4" strokeOpacity=".75"/>
  </g>;
}
function SceneGeometry({type,frame,output,rated}){
  const moving=typeof output==='number'&&output>0;
  if(type==='hydro'){
    const ratio=frame.capacityM3?frame.volumeAfterM3/frame.capacityM3:0;
    const top=238-95*ratio;
    return <>
      <path d="M50 239 122 90 189 132 151 217z" fill="#304e43"/>
      <path d="M52 240 180 156 291 166 321 242 243 291z" fill="#2f5364" opacity=".48"/>
      {ratio>0&&<path data-testid="ft-water-volume" d={'M64 '+top+' L180 '+(top-36)+' 300 '+(top-24)+' 270 239 80 239z'} fill="#1d759e" opacity=".9"/>}
      {ratio>0&&<path d={'M76 '+(top+8)+' L180 '+(top-21)+' 284 '+(top-12)} fill="none" stroke="#72e2fc" strokeWidth="3" opacity=".8"/>}
      <path d="M268 154 307 130 347 242 295 270z" fill="#7e8d9f" stroke="#afc4ce"/>
      <path d="M307 130 326 130 365 238 347 242z" fill="#c1d1d9"/>
      <path d="M269 154 307 130 326 130 287 154z" fill="#c8d6dc"/>
      <path d="M307 185 345 239 462 266 505 258 496 286 333 266" fill="#1f526b" opacity=".7"/>
      <Block x={386} y={191} w={99} h={50} depth={27}/>
      <circle cx="430" cy="215" r="13" fill="#1b3444" stroke="#84bfd6" strokeWidth="3"/>
      <path className={frame.releaseM3>0?'ft-flow ft-water':'ft-idle-flow'} d={'M158 '+(top+20)+' Q258 '+(top+13)+' 285 182 L331 238 Q386 245 430 215'} />
      <path className={moving?'ft-flow':'ft-idle-flow'} d="M443 214 H547 L620 165"/>
    </>;
  }
  if(type==='wind'){
    const count=Math.max(1,Math.min(7,Math.ceil(frame.turbines/5)));
    const points=[[145,218,.82],[250,184,.75],[363,227,1],[440,172,.68],[213,278,1.05],[333,287,1],[480,250,.9]];
    return <>
      <path d="M65 220 266 144 532 218 340 297z" fill="#375d46" opacity=".55"/>
      <path className={moving?'ft-flow ft-water':'ft-idle-flow'} d="M82 84 Q182 69 271 96 M100 120 Q201 103 300 128"/>
      {points.slice(0,count).map(([x,y,scale])=><WindTurbine key={x} x={x} y={y} scale={scale} moving={moving}/>)}
      <Block x={513} y={238} w={48} h={24} depth={14}/>
      <path className={moving?'ft-flow':'ft-idle-flow'} d="M213 266 510 248 545 249 620 165"/>
      <text x="74" y="306" fill="#a2c6d6" fontSize="12">{frame.turbines} turbines au total · scène représentative</text>
    </>;
  }
  if(type==='nuclear') return <>
    <path d="M65 222 210 153 494 214 338 291z" fill="#3c5459" opacity=".7"/>
    <g transform="translate(130 125)">
      <path d="M0 96v-47a60 53 0 0 1 120 0v47z" fill="#698599" stroke="#a8c9dd"/>
      <ellipse cx="60" cy="96" rx="60" ry="14" fill="#536f80"/>
      <path d="M60 -3v106" stroke="#b7c8d5" opacity=".4"/>
      <text x="60" y="58" fill="#f3f5fa" fontSize="12" textAnchor="middle">CHALEUR</text>
    </g>
    <Block x={350} y={174} w={131} h={69} depth={35}/>
    <path d="M370 209h85" stroke="#accbdc" strokeWidth="3"/>
    <ellipse cx="419" cy="210" rx="17" ry="15" stroke="#d6e8ed" strokeWidth="2" fill="#46657d"/>
    <g transform="translate(270 81)" fill="#788d9c" stroke="#9bb5c7">
      <path d="M4 0h44C26 35 33 51 59 92H-7C19 51 26 35 4 0z"/>
      <ellipse cx="26" cy="0" rx="22" ry="7" fill="#acc0cf"/>
    </g>
    <path className={moving?'ft-flow ft-water':'ft-idle-flow'} d="M250 170 L330 169 L382 207"/>
    <path className={moving?'ft-flow':'ft-idle-flow'} d="M434 209 535 209 620 165"/>
    <text x="93" y="303" fill="#a2c6d6" fontSize="12">Cycle thermique conceptuel · aucune installation réelle</text>
  </>;
  const rows=Math.max(0,Math.min(8,Math.ceil(frame.area/40000)));
  return <>
    <circle cx="160" cy="65" r="30" fill="#ffd46a" opacity={frame.irradiance>0?1:.2}/>
    <circle cx="160" cy="65" r="43" fill="#ffd46a" opacity={frame.irradiance>0?.16:0}/>
    {frame.irradiance>0&&<path d="M192 90 265 165 M166 108 208 191 M211 64 338 154" stroke="#fbbf24" strokeWidth="2" strokeDasharray="5 6" opacity=".8"/>}
    <path d="M90 208 264 130 525 219 340 302z" fill="#476b49" opacity=".55"/>
    {Array.from({length:rows},(_,i)=><SolarRow key={i} x={125+(i%3)*110+Math.floor(i/3)*36} y={155+Math.floor(i/3)*39}/>)}
    <Block x={487} y={220} w={56} h={36} depth={17}/>
    <path className={moving?'ft-flow ft-water':'ft-idle-flow'} d="M372 237 H487"/>
    <path className={moving?'ft-flow':'ft-idle-flow'} d="M543 237 588 218 620 165"/>
    <text x="97" y="308" fill="#a2c6d6" fontSize="12">{Math.round(frame.area/10000)} hectares de panneaux · DC → AC</text>
    <text x="480" y="272" fontSize="11" fill="#a2c6d6">{rated.toFixed(1)} MW AC max.</text>
  </>;
}

export default function TwinScene({type,frame,output,rated,activePart,setActivePart}){
  const id=useId();
  return <div className="ft-scene-wrap">
    <div className="ft-scene-heading"><span>VUE CONCEPTUELLE · MOYENNE DU PAS</span><strong>{Number.isFinite(output)?output.toLocaleString('fr-FR',{maximumFractionDigits:1})+' MW':'— MW'}</strong></div>
    <div className="ft-viewport">
      <svg viewBox="0 0 760 340" aria-hidden="true" focusable="false">
        <defs>
          <linearGradient id={id+'sky'} x2=".8" y2="1"><stop stopColor="#0d2940"/><stop offset="1" stopColor="#071320"/></linearGradient>
          <pattern id={id+'grid'} width="34" height="20" patternUnits="userSpaceOnUse"><path d="M0 10 17 0 34 10 17 20z" stroke="#536f81" strokeOpacity=".28" fill="none"/></pattern>
        </defs>
        <rect width="760" height="340" rx="13" fill={'url(#'+id+'sky)'}/>
        <path d="M24 224 347 72 735 225 404 333z" fill="#1d3b3e" stroke="#5b7c88" strokeWidth="1.5"/>
        <path d="M24 224 347 72 735 225 404 333z" fill={'url(#'+id+'grid)'}/>
        <path d="M24 224 404 333 735 225 735 239 404 345 24 236z" fill="#11282c" opacity=".9"/>
        <SceneGeometry type={type} frame={frame} output={output} rated={rated}/>
        <Pylon/>
        <g fill="#c4dae6" fontSize="12" fontWeight="600">
          {positions[type].map(([label,x,y],i)=><g key={label} opacity={activePart===i?1:.7}><circle cx={x} cy={y} r={activePart===i?14:10} fill="#162f44" stroke="var(--ft-accent)" strokeWidth={activePart===i?2:1}/><text x={x} y={y+4} textAnchor="middle" fill="#fff">{i+1}</text></g>)}
        </g>
      </svg>
    </div>
    <div className="ft-legend" role="group" aria-label="Étapes de conversion">
      {positions[type].map(([label],i)=><button type="button" key={label} onClick={()=>setActivePart(i)} aria-pressed={i===activePart}><span>{i+1}</span>{label}</button>)}
    </div>
    <div className="ft-detail"><strong>{positions[type][activePart][0]}</strong><p>{details[type][activePart]}</p></div>
    <p className="ft-small">Flux animés schématiques ; leur présence suit la production simulée (pas la vitesse réelle de l’électricité).</p>
  </div>;
}
