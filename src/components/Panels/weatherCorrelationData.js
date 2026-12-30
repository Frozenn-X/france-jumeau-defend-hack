const value = x => Number.isFinite(x) ? x : null;

// Refuse dates without an explicit UTC offset: browser locale and DST must not change the match.
function parseInstant(date) {
  return typeof date === 'string' && /(?:Z|[+-]\d{2}:\d{2})$/i.test(date) ? Date.parse(date) : NaN;
}

export function alignWeatherEnergy(national, history, now = Date.now()) {
  if (!Array.isArray(national) || !history?.hourly || history.timezone !== 'UTC') return [];
  const hourly = history.hourly;
  const measurements = national.filter(record => !record.isForecast && record.dataKind !== 'FORECAST' && record.dataKind !== 'SIMULATED')
    .map(record => ({ record, instant: parseInstant(record.date_heure) }))
    .filter(x => Number.isFinite(x.instant));
  return (hourly.time || []).flatMap((date, index) => {
    const instant = parseInstant(date);
    if (!Number.isFinite(instant) || instant > now || instant < now - 24 * 3600000) return [];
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
