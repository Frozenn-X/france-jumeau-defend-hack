import { ANALYSIS_WINDOW_MS, observationTime, parseObservationInstant } from '../../utils/observationSeries.js';

const value = x => Number.isFinite(x) ? x : null;

export function alignWeatherEnergy(national, history, anchor) {
  if (!Number.isFinite(anchor) || !Array.isArray(national) || !history?.hourly || history.timezone !== 'UTC') return [];
  const hourly = history.hourly;
  const start = anchor - ANALYSIS_WINDOW_MS;
  const measurements = national.map(record => ({ record, instant: observationTime(record) }))
    .filter(x => x.instant >= start && x.instant <= anchor);
  return (hourly.time || []).flatMap((date, index) => {
    const instant = parseObservationInstant(date);
    if (!Number.isFinite(instant) || instant > anchor || instant < start) return [];
    const closest = measurements.reduce((best, item) => {
      const delta = Math.abs(item.instant - instant);
      if (delta > 30 * 60000) return best;
      if (!best || delta < best.delta || (delta === best.delta && item.instant < best.instant)) return { ...item, delta };
      return best;
    }, null);
    if (!closest) return [];
    const record = closest.record;
    return [{ time: date, energyTime: record.date_heure, matchOffsetMinutes: (closest.instant - instant) / 60000,
      hourLabel: new Date(instant).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Paris' }),
      temp: value(hourly.temperature_2m?.[index]), wind: value(hourly.wind_speed_10m?.[index]), rad: value(hourly.shortwave_radiation_instant?.[index]),
      conso: value(record.consommation), windProd: value(record.eolien), solarProd: value(record.solaire) }];
  }).sort((a, b) => Date.parse(a.time) - Date.parse(b.time));
}

export function correlationR2(xs, ys) {
  const pairs = xs.flatMap((x, i) => Number.isFinite(x) && Number.isFinite(ys[i]) ? [[x, ys[i]]] : []);
  const n = pairs.length;
  if (n < 3) return { value: null, n };
  const mx = pairs.reduce((sum, p) => sum + p[0], 0) / n;
  const my = pairs.reduce((sum, p) => sum + p[1], 0) / n;
  let xy = 0, xx = 0, yy = 0;
  for (const [x, y] of pairs) { xy += (x - mx) * (y - my); xx += (x - mx) ** 2; yy += (y - my) ** 2; }
  if (!xx || !yy) return { value: null, n };
  return { value: Math.max(0, Math.min(1, xy ** 2 / (xx * yy))), n };
}
