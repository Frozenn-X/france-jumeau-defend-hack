// Describe the selected snapshot. Relationships in these sentences are not causal estimates.
const number = value => new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 1 }).format(value);
const mw = value => `${number(value)} MW`;
const signedPercent = value => `${value > 0 ? '+' : ''}${number(value)} %`;
const part = (amount, total) => Number.isFinite(amount) && Number.isFinite(total) && total > 0 ? ` (${number(100 * amount / total)} % de la production)` : '';
const observedAt = date => Number.isFinite(Date.parse(date)) ? new Intl.DateTimeFormat('fr-FR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Paris' }).format(new Date(date)) : 'date inconnue';
const exchangeLabel = value => value === 0 ? 'Solde physique nul' : `${value < 0 ? 'Export' : 'Import'} physique net : ${mw(Math.abs(value))}`;

export function generateNarration(c, mode = 'pedagogical') {
  if (!c) return [];
  const items = [];
  const add = (icon, text, priority = 2) => items.push({ icon, text, priority });
  const production = c.production;
  const consumption = c.consumption;
  const changes = c.changes;
  if (c.kind === 'FORECAST') {
    if (Number.isFinite(consumption.current)) add('temp', `Prévision de consommation RTE : ${mw(consumption.current)} au ${observedAt(c.timestamp)}. Production, échanges et carbone non prévus.`, 1);
    return items;
  }
  if (c.kind === 'SIMULATED') {
    if (c.simulation?.status === 'unavailable') return [{ icon: 'alert', text: 'Simulation indisponible : données de référence ou paramètres insuffisants.', priority: 1 }];
    if (c.simulation?.deficit > 0) add('alert', `Simulation : déficit de puissance non couvert de ${mw(c.simulation.deficit)}.`, 1);
    if (c.simulation?.surplus > 0) add('alert', `Simulation : surplus non absorbé de ${mw(c.simulation.surplus)}.`, 1);
  }
  const prefix = c.kind === 'SIMULATED' ? 'Simulation : ' : '';
  for (const [field, label, icon, change] of [['nucleaire', 'Nucléaire', 'nuclear', null], ['eolien', 'Éolien', 'wind', changes.windPercent], ['solaire', 'Solaire', 'solar', changes.solarPercent]]) {
    const current = production.mix[field];
    if (!Number.isFinite(current)) continue;
    const evolution = Number.isFinite(change) && Number.isFinite(changes.elapsedMinutes) ? ` ; variation mesurée ${signedPercent(change)} sur ${number(changes.elapsedMinutes)} min` : '';
    add(icon, `${prefix}${label} : ${mw(current)}${part(current, production.total)}${evolution}.`);
  }
  if (Number.isFinite(consumption.current)) {
    const evolution = Number.isFinite(changes.consumptionPercent) ? ` ; variation mesurée ${signedPercent(changes.consumptionPercent)} sur ${number(changes.elapsedMinutes)} min` : '';
    add('temp', `${prefix}Consommation : ${mw(consumption.current)}${evolution}.`);
  }
  if (Number.isFinite(c.exchanges.net)) add('exchange', `${prefix}${exchangeLabel(c.exchanges.net)}.`, 1);
  if (mode === 'expert' && Number.isFinite(c.exchanges.commercialNet)) add('plug', `Solde commercial ${prefix ? 'hypothétique' : 'RTE'} (distinct des flux physiques) : ${mw(c.exchanges.commercialNet)}.`);
  if (Number.isFinite(c.carbon.intensity)) add('carbon', `${prefix}Intensité carbone de la production : ${number(c.carbon.intensity)} gCO₂/kWh.`, 1);
  if (Number.isFinite(production.renewablePercent)) add('record', `${prefix}Part renouvelable estimée dans la production : ${number(production.renewablePercent)} % (${mw(production.renewable)} / ${mw(production.total)}). Ce n'est pas la couverture de consommation.`, 2);
  if (Number.isFinite(c.weather.temperature)) add('temp', `Météo Open-Meteo : moyenne indicative des 12 points continentaux, ${number(c.weather.temperature)} °C ; ce n'est pas une mesure nationale pondérée.`, 3);
  if (Number.isFinite(c.weather.windSpeed)) add('wind', `Vent à 10 m aux points météo : moyenne ${number(c.weather.windSpeed)} km/h. Aucun effet de causalité n'est déduit.`, 3);
  return items.sort((a, b) => a.priority - b.priority);
}

export function generateStoryChain(c, mode = 'pedagogical') {
  if (!c) return '';
  if (c.kind === 'FORECAST') return generateNarration(c, mode)[0]?.text ?? 'Prévision de consommation indisponible.';
  if (c.kind === 'SIMULATED' && c.simulation?.status === 'unavailable') return 'Simulation indisponible : référence ou paramètres insuffisants.';
  const parts = [c.kind === 'SIMULATED' ? `Simulation (base RTE du ${observedAt(c.timestamp)})` : `RTE · ${observedAt(c.timestamp)}`];
  if (Number.isFinite(c.production.total)) parts.push(`Production : ${mw(c.production.total)}`);
  if (Number.isFinite(c.consumption.current)) parts.push(`Consommation : ${mw(c.consumption.current)}`);
  if (Number.isFinite(c.exchanges.net)) parts.push(exchangeLabel(c.exchanges.net));
  if (Number.isFinite(c.carbon.intensity)) parts.push(`CO₂ production : ${number(c.carbon.intensity)} gCO₂/kWh`);
  if (parts.length === 1) return 'Données électriques insuffisantes.';
  return parts.join(' · ');
}
