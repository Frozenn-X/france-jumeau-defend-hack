import { productionMW, renewableMW } from '../../utils/energyModel.js';
import { LightningIcon, PlugIcon, BioIcon, CarbonIcon, WorldIcon } from '../Common/Icons';

const fmt = (v, unit = '') => Number.isFinite(v) ? `${Number(v.toFixed(1)).toLocaleString('fr-FR')}${unit}` : '—';
const dateText = value => value && Number.isFinite(Date.parse(value)) ? new Date(value).toLocaleString('fr-FR', { timeZone: 'Europe/Paris', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : null;

function KPI({ label, value, icon: Icon, help, color = 'var(--text-primary)', detail, first, last, testId }) {
  return <div className={`kpi${first ? ' kpi-first' : ''}${last ? ' kpi-last' : ''}`} title={help} data-tooltip={help} style={{ cursor: 'help', flex: 1, textAlign: 'center', minWidth: 0 }}>
    <div style={{ color: 'var(--text-secondary)', fontSize: 10, textTransform: 'uppercase', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 4 }}><Icon size={12} color="var(--text-secondary)" />{label}</div>
    <div data-testid={testId} style={{ fontSize: 15, fontWeight: 'bold', color }}>{value}</div>
    {detail && <div style={{ fontSize: 10, color: 'var(--text-secondary)', marginTop: 2 }}>{detail}</div>}
  </div>;
}

export default function KPIBar({ nationalData, carbonData, missingMessage, statusManaged = false }) {
  const latest = nationalData?.[0];
  if (!latest) return <div className="glass-panel" role={statusManaged ? undefined : "status"} style={{ padding: 12 }}>{missingMessage ?? "Aucune observation nationale disponible."}</div>;
  if (latest.isForecast || latest.dataKind === 'FORECAST') return (
    <div className="glass-panel" role="status" style={{ padding: 12 }}>
      Prévision RTE de consommation {latest.forecastHorizon ? `(${latest.forecastHorizon})` : ''} : {fmt(latest.consommation, ' MW')}{dateText(latest.date_heure) && ` à ${dateText(latest.date_heure)}`} · Production, échanges, ENR et CO₂ non prévus.
    </div>
  );
  const isSimulation = latest.isSimulation === true || latest.dataKind === 'SIMULATED';
  if (isSimulation && latest.simulationStatus === 'unavailable') return <div className="glass-panel" role="status" style={{ padding: 12 }}>Simulation indisponible : données de référence incomplètes.</div>;

  const produced = productionMW(latest);
  const renewables = renewableMW(latest);
  const renewablePct = Number.isFinite(produced) && produced > 0 && Number.isFinite(renewables) ? 100 * renewables / produced : null;
  const exchanges = Number.isFinite(latest.ech_physiques) ? latest.ech_physiques : null;
  const exchangeTitle = exchanges === null ? 'Solde physique' : exchanges === 0 ? 'Solde physique nul' : exchanges < 0 ? 'Export net physique' : 'Import net physique';
  const co2 = latest.taux_co2;
  const isFreshCarbon = !isSimulation
    && carbonData?.sourceStatus === 'fresh'
    && dateText(carbonData?.date_heure_utc) !== null;
  const consumption = isFreshCarbon ? carbonData : null;
  const historicalCarbonDate = !isSimulation && carbonData?.sourceStatus === 'stale'
    ? dateText(carbonData?.historical?.date_heure_utc ?? carbonData?.date_heure_utc)
    : null;
  const observation = dateText(latest.date_heure);
  const suffix = isSimulation ? ' (sim.)' : '';
  const consumptionDate = consumption
    ? dateText(consumption.date_heure_utc)
    : historicalCarbonDate
      ? `Donnée ancienne (${historicalCarbonDate})`
      : null;
  return (
    <div className="glass-panel" style={{ display: 'flex', justifyContent: 'space-between', padding: '8px 16px', borderRadius: 8, gap: 12, alignItems: 'center', border: '1px solid var(--border-light)' }}>
      <KPI first testId="kpi-production" label={`Production${suffix}`} value={fmt(produced, ' MW')} icon={LightningIcon} help="Production brute des filières du réseau métropolitain continental RTE, hors batteries et pompage." detail={`${isSimulation ? 'Simulation' : 'RTE'}${observation ? ` · ${observation}` : ' · date inconnue'}`} />
      <KPI testId="kpi-consumption" label={`Consommation${suffix}`} value={fmt(latest.consommation, ' MW')} icon={PlugIcon} help="Consommation du réseau métropolitain continental, pertes réseau comprises, pompage et stockage séparés." />
      <KPI testId="kpi-exchanges-physical" label={`${exchangeTitle}${suffix}`} value={fmt(exchanges === null ? null : Math.abs(exchanges), ' MW')} icon={WorldIcon} color={exchanges === null || exchanges === 0 ? 'var(--text-primary)' : exchanges < 0 ? 'var(--color-export)' : 'var(--color-import)'} help="Échanges physiques nets aux frontières (positifs à l’import, négatifs à l’export). Ils diffèrent des échanges commerciaux par pays." />
      <KPI label={`ENR production${suffix}`} value={fmt(renewablePct, '%')} icon={BioIcon} color="var(--color-bio)" help="Estimation sur la production nationale : éolien, solaire, hydraulique hors turbinage STEP, biomasse, biogaz et 50 % des déchets. Ne pas confondre avec la part renouvelable de la consommation officielle RTE." detail={<>Estimation{!isSimulation && <><br />ENR consommation RTE : {fmt(consumption?.part_enr_conso, '%')}{consumptionDate && <><br />{consumptionDate}</>}</>}</>} />
      <KPI last testId="kpi-carbon-production" label={`CO₂ production${suffix}`} value={fmt(co2, ' gCO₂e/kWh')} icon={CarbonIcon} color={!Number.isFinite(co2) ? 'var(--text-secondary)' : co2 < 50 ? 'var(--color-success)' : co2 < 90 ? 'var(--color-warning)' : 'var(--color-danger)'} help="Intensité directe de la production continentale hors échanges. Intensité de la consommation distincte et publiée avec retard par RTE." detail={!isSimulation && <>CO₂ consommation RTE : {fmt(consumption?.intensite_emissions_conso, ' gCO₂e/kWh')}{consumptionDate && <><br />{consumptionDate}</>}</>} />
    </div>
  );
}
