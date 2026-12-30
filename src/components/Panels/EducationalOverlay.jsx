import { useState, useEffect, useMemo } from 'react';
import { useEnergyData } from '../../hooks/useEnergyData';
import { useCarbonData } from '../../hooks/useCarbonData';
import { productionMW, renewableMW } from '../../utils/energyModel.js';
import { REGION_NAMES } from '../../data/regionCenters';
import { LightningIcon, EuroIcon, PlugIcon, WorldIcon, CarbonIcon, PinIcon } from '../Common/Icons';

function SlideIcon({ name, size = 18 }) {
  switch (name) {
    case 'lightning': return <LightningIcon size={size} color="var(--color-export)" />;
    case 'euro': return <EuroIcon size={size} color="var(--color-solar)" />;
    case 'plug': return <PlugIcon size={size} color="var(--color-import)" />;
    case 'world': return <WorldIcon size={size} color="#60a5fa" />;
    case 'carbon': return <CarbonIcon size={size} color="var(--color-success)" />;
    case 'pin': return <PinIcon size={size} color="var(--text-accent)" />;
    default: return null;
  }
}

export default function EducationalOverlay() {
  const [currentSlide, setCurrentSlide] = useState(0);
  const [isHovered, setIsHovered] = useState(false);

  const { national, regional } = useEnergyData();
  const { data: carbon } = useCarbonData();

  const latest = useMemo(() => {
    if (!national || national.length === 0) return null;
    return national[0]; // latest record
  }, [national]);

  // Dynamically build slide data from live API states
  const slides = useMemo(() => {
    const prod = productionMW(latest);
    const hasRealData = Number.isFinite(prod) && prod > 0 && Number.isFinite(latest?.consommation);
    const nucPct = hasRealData ? Math.round(latest.nucleaire / prod * 100) : null;
    const renProd = renewableMW(latest);
    const renPct = hasRealData && Number.isFinite(renProd) ? Math.round(renProd / prod * 100) : null;
    const observed = latest?.date_heure && Number.isFinite(Date.parse(latest.date_heure))
      ? new Date(latest.date_heure).toLocaleString('fr-FR', { timeZone: 'Europe/Paris' }) : 'date inconnue';

    const exchanges = latest ? [
      { name: 'Royaume-Uni', val: latest.ech_comm_angleterre },
      { name: 'Espagne', val: latest.ech_comm_espagne },
      { name: 'Italie', val: latest.ech_comm_italie },
      { name: 'Suisse', val: latest.ech_comm_suisse },
      { name: 'Allemagne/Belgique', val: latest.ech_comm_allemagne_belgique }
    ] : [];
    const completeExchanges = exchanges.length === 5 && exchanges.every(x => Number.isFinite(x.val));
    const largestExchange = completeExchanges ? exchanges.reduce((max, curr) => Math.abs(curr.val) > Math.abs(max.val) ? curr : max) : null;
    const exDirection = largestExchange?.val < 0 ? 'export' : 'import';
    const exValueGW = largestExchange ? (Math.abs(largestExchange.val) / 1000).toFixed(1) : null;

    // Live CO2 intensity
    const co2 = carbon?.sourceStatus === 'fresh'
      && typeof carbon?.intensite_emissions_conso === 'number'
      && Number.isFinite(carbon.intensite_emissions_conso)
      && carbon.intensite_emissions_conso >= 0
      ? carbon.intensite_emissions_conso
      : null;

    // Scan regional leaders
    let maxWindRegion = null;
    let maxWindVal = 0;
    let maxSolarRegion = null;
    let maxSolarVal = 0;

    const hasRegionalData = regional && Object.keys(regional).length === 12 && Object.values(regional).every(r => Date.parse(r.date_heure) === Date.parse(latest?.date_heure) && Number.isFinite(r.eolien) && Number.isFinite(r.solaire));
    if (hasRegionalData) {
      Object.entries(regional).forEach(([code, r]) => {
        if ((r.eolien || 0) > maxWindVal) {
          maxWindVal = r.eolien;
          maxWindRegion = REGION_NAMES[code] || maxWindRegion;
        }
        if ((r.solaire || 0) > maxSolarVal) {
          maxSolarVal = r.solaire;
          maxSolarRegion = REGION_NAMES[code] || maxSolarRegion;
        }
      });
    }

    return [
      {
        icon: 'lightning',
        title: "Comment l'électricité est-elle produite ?",
        content: [
          hasRealData
            ? `RTE au ${observed} (France continentale) : ${(prod / 1000).toFixed(1)} GW produits, dont ${nucPct}% de nucléaire${renPct === null ? '' : ` et environ ${renPct}% de renouvelables (estimation de production)`}.`
            : "La France produit son électricité grâce à un mix diversifié. Le nucléaire fournit l'énergie de base stable (environ 70% en moyenne), complété par les énergies renouvelables (hydraulique, éolien, solaire) et le thermique de pointe.",
          "Méthodologie : Le calcul estimé de production renouvelable exclut le turbinage STEP et ne compte que 50 % des déchets. Les batteries et le pompage participent à l'équilibre. La part officielle dans la consommation est un autre indicateur RTE."
        ]
      },
      {
        icon: 'euro',
        title: "Pourquoi le prix de l'électricité change-t-il ?",
        content: [
          hasRealData
            ? `Demande RTE à ${observed} : ${(latest.consommation / 1000).toFixed(1)} GW. Ce chiffre ne permet pas de déduire le prix de gros ni la centrale marginale ; le prix de marché réel n'est pas fourni.`
            : "Le prix de gros de l'électricité varie selon la demande et la disponibilité des centrales. Le coût du marché européen est fixé par le coût de fonctionnement de la dernière centrale appelée pour équilibrer le réseau (le Merit Order).",
          "Comment ça marche : Le principe du 'Merit Order' européen classe les centrales par coût d'exploitation croissant. Dans un exemple simplifié, l’offre marginale fixe le prix d’équilibre ; les marchés réels dépendent aussi des offres, des contraintes et des interconnexions."
        ]
      },
      {
        icon: 'plug',
        title: "Qu'est-ce qui fait varier la consommation ?",
        content: [
          hasRealData
            ? `La consommation nationale s'élève à ${(latest.consommation / 1000).toFixed(1)} GW. Elle dépend étroitement des activités humaines (pics à 12h et 19h) et de la température extérieure (thermo-sensibilité).`
            : "La consommation nationale d'électricité fluctue fortement au cours de la journée (avec des pics à 12h et 19h) et varie considérablement selon la météo, le chauffage électrique en hiver et la climatisation en été.",
          "Explication physique : La France possède une forte proportion de chauffage électrique. La thermosensibilité varie notamment selon la saison, l'heure, les usages et les comportements ; un coefficient pédagogique ne constitue pas une prévision."
        ]
      },
      {
        icon: 'world',
        title: "Import / Export : à quoi ça sert ?",
        content: [
          (hasRealData && largestExchange && largestExchange.val !== 0)
            ? `La France est interconnectée avec ses voisins. Au ${observed}, le plus grand programme commercial net est un ${exDirection} net de ${exValueGW} GW avec le réseau d'interconnexion : ${largestExchange.name}.`
            : "La France est connectée aux réseaux électriques de ses voisins (Angleterre, Espagne, Italie, Suisse, Allemagne/Belgique). Ces liens permettent d'échanger de l'électricité pour optimiser les coûts et assurer la sécurité de l'approvisionnement.",
          "Pourquoi cela se produit : Les échanges commerciaux sont des programmes d’achat/vente ; le flux électrique physique suit les caractéristiques du réseau. Les deux soldes peuvent différer et ne démontrent pas à eux seuls une cause économique."
        ]
      },
      {
        icon: 'carbon',
        title: "Comment est calculé l'impact CO₂ ?",
        content: [
          co2 !== null
            ? `Dernière intensité directe de la consommation : ${co2} gCO₂eq/kWh (${carbon?.date_heure_utc ? new Date(carbon.date_heure_utc).toLocaleString('fr-FR', { timeZone: 'Europe/Paris' }) : 'date inconnue'}). Elle tient compte des échanges et diffère de l’intensité de production.`
            : "L'intensité carbone moyenne de l'électricité française est parmi les plus basses d'Europe (généralement sous les 50 gCO₂eq/kWh) grâce à un mix énergétique décarboné composé principalement de nucléaire et de renouvelables.",
          "Les émissions directes des mesures RTE diffèrent des estimations de cycle de vie (construction, combustibles, etc.). La carte régionale est une estimation pédagogique, et non une mesure officielle de consommation."
        ]
      },
      {
        icon: 'pin',
        title: "Pourquoi les régions produisent-elles différemment ?",
        content: [
          (hasRegionalData && maxWindVal > 0 && maxSolarVal > 0)
            ? `La production s'ajuste selon les atouts climatiques locaux. Sur les 12 observations synchronisées, le leader de la production éolienne est : ${maxWindRegion} (${maxWindVal.toLocaleString()} MW), et le leader de la production solaire est : ${maxSolarRegion} (${maxSolarVal.toLocaleString()} MW).`
            : "La production d'énergies renouvelables varie selon les régions : l'éolien est concentré dans les plaines venteuses du Nord et de l'Est, le solaire dans le Sud ensoleillé, et l'hydraulique dans les massifs montagneux.",
          "Raison scientifique : L'éolien privilégie les plaines dégagées et littorales (Hauts-de-France, Grand Est) tandis que le solaire bénéficie de l'irradiation élevée du sud (Occitanie, PACA, Nouvelle-Aquitaine). L'hydraulique reste l'apanage des montagnes (Alpes, Pyrénées)."
        ]
      }
    ];
  }, [latest, carbon, regional]);

  useEffect(() => {
    if (isHovered) return;
    const timer = setInterval(() => {
      setCurrentSlide((prev) => (prev + 1) % slides.length);
    }, 15000); // rotate every 15s
    return () => clearInterval(timer);
  }, [isHovered, slides.length]);

  const handleNext = () => {
    setCurrentSlide((prev) => (prev + 1) % slides.length);
  };

  const handlePrev = () => {
    setCurrentSlide((prev) => (prev - 1 + slides.length) % slides.length);
  };

  const slide = slides[currentSlide] || slides[0];

  return (
    <div 
      onMouseEnter={() => setIsHovered(true)}
      onMouseLeave={() => setIsHovered(false)}
      style={{
        display: 'flex',
        flexDirection: 'column',
        width: '100%',
        height: '100%',
        fontFamily: 'Inter, sans-serif',
        position: 'relative'
      }}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px', borderBottom: '1px solid var(--border-light)', paddingBottom: '4px' }}>
        <h3 style={{ fontSize: '13px', margin: 0, color: 'var(--text-primary)', display: 'flex', alignItems: 'center', gap: '6px' }}>
          <LightningIcon size={12} color="var(--text-accent)" />
          <span>Comprendre le Réseau en Direct</span>
        </h3>
        <div style={{ display: 'flex', gap: '4px', alignItems: 'center' }}>
          <button onClick={handlePrev} style={btnStyle} title="Fiche précédente">‹</button>
          <span style={{ fontSize: '9px', color: 'var(--text-secondary)', minWidth: '24px', textAlign: 'center' }}>
            {currentSlide + 1} / {slides.length}
          </span>
          <button onClick={handleNext} style={btnStyle} title="Fiche suivante">›</button>
        </div>
      </div>

      <div style={{ 
        flex: 1, 
        display: 'flex', 
        flexDirection: 'column', 
        gap: '4px', 
        justifyContent: 'flex-start',
        padding: '2px 4px',
        marginTop: '6px'
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '4px' }}>
          <SlideIcon name={slide.icon} size={18} />
          <h4 style={{ fontSize: '14px', margin: 0, fontWeight: '700', color: 'var(--text-accent)' }}>
            {slide.title}
          </h4>
        </div>
        
        <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', flex: 1 }}>
          {slide.content.map((p, idx) => {
            const isMethodology = idx === 1;
            return (
              <p key={idx} style={{ 
                fontSize: isMethodology ? '11px' : '12.5px', 
                color: isMethodology ? 'var(--text-secondary)' : '#d1d5db', 
                fontStyle: isMethodology ? 'italic' : 'normal',
                lineHeight: '1.4', 
                margin: 0, 
                textAlign: 'justify' 
              }}>
                {p}
              </p>
            );
          })}
        </div>
      </div>

      {/* Small dot navigation indicators */}
      <div style={{ display: 'flex', justifyContent: 'center', gap: '4px', marginTop: '6px' }}>
        {slides.map((_, idx) => (
          <div 
            key={idx}
            onClick={() => setCurrentSlide(idx)}
            style={{
              width: '5px',
              height: '5px',
              borderRadius: '50%',
              background: idx === currentSlide ? 'var(--text-accent)' : 'var(--border-light)',
              cursor: 'pointer',
              transition: 'all 0.2s'
            }}
          />
        ))}
      </div>
    </div>
  );
}

const btnStyle = {
  background: 'transparent',
  border: '1px solid var(--border-light)',
  color: 'var(--text-secondary)',
  borderRadius: '4px',
  width: '16px',
  height: '16px',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  cursor: 'pointer',
  fontSize: '11px',
  outline: 'none',
  transition: 'all 0.15s'
};
