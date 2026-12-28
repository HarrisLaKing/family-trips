// Forecasts from the U.S. National Weather Service. It is asked about towns to roughly half a mile, never the exact spot.
import cfg from './config.js';
const KEY = 'family-trips-weather', HOUR = 36e5, FRESH = HOUR; let box; try { box = JSON.parse(localStorage[KEY] || '{}'); } catch { box = {}; }
const keep = () => { for (const k in box) if (Date.now() - box[k].at > 864e5) delete box[k]; try { localStorage[KEY] = JSON.stringify(box); } catch { /* full: the forecast still works while the page is open */ } };
const spot = s => `${+s.lat.toFixed(2)},${+s.lon.toFixed(2)}`, get = async u => { const r = await fetch(u, { credentials: 'omit', signal: AbortSignal.timeout(15000) }); if (!r.ok) throw Error(String(r.status)); return r.json(); };
const failed = new Map(); let busy = null, again = null;
/** Ask for any forecast older than an hour, then call done(), also when it failed. */
export function update(stops, done) {
  if (busy) { again = [stops, done]; return; }
  const todo = [...new Set(stops.map(spot))].filter(p => Date.now() - (box[p]?.at || 0) > FRESH && Date.now() - (failed.get(p) || 0) > 3e5); if (!todo.length) return;
  busy = (async () => { 
    for (const p of todo) try {
      let hrs = [], outside = false, tz = ''; const alerts = [];
      try { const at = (await get(`${cfg.weather}/points/${p}`)).properties, u = at.forecastHourly; tz = at.timeZone || ''; hrs = (await get(u)).properties.periods.map(h => [+new Date(h.endTime), h.temperature, h.probabilityOfPrecipitation?.value || 0, h.windSpeed, h.shortForecast]); } catch (e) { if (e.message !== '404') throw e; outside = true; }
      if (!outside) for (const a of (await get(`${cfg.weather}/alerts/active?point=${p}`)).features) alerts.push([a.properties.event, +new Date(a.properties.ends || a.properties.expires)]);
      box[p] = { at: Date.now(), hrs, alerts, outside, tz };
    } catch { failed.set(p, Date.now()); } finally { done(); }
    keep(); busy = null; if (again) { const a = again; again = null; update(...a); } })();
}
/** The stop's own time zone, once known. */
export const zone = s => s.tz || box[spot(s)]?.tz || undefined;
/** Chance of rain at a stop at a time, or 0 if not known. */
export function rain(s, time) { const t = Math.max(+new Date(time || 0), Date.now()); return box[spot(s)]?.hrs.find(x => x[0] > t)?.[2] || 0; }
/** One line for a stop at a time (now, if that time has passed). */
export function line(s, time) {
  const w = box[spot(s)]; if (!w) return failed.has(spot(s)) ? 'The forecast did not load. Check weather.gov.' : 'Checking the forecast…'; if (w.outside) return 'No forecast here. It covers the U.S. only.';
  const t = Math.max(+new Date(time || 0), Date.now()), h = w.hrs.find(x => x[0] > t); if (!h) return time && w.hrs.length && t > w.hrs.at(-1)[0] ? 'The forecast shows up about 6 days before you get there.' : 'No forecast right now. Check weather.gov.';
  const old = Math.round((Date.now() - w.at) / HOUR); return `${h[4]}, ${h[1]}°F, rain ${h[2]}%, wind ${h[3]}${old > 3 ? `. Checked ${old} hours ago` : ''}`;
}
/** Warnings in force now, as [name, ends, [places]]. */
export function alerts(stops, name) {
  const out = {}; for (const s of stops) for (const [ev, ends] of box[spot(s)]?.alerts || []) if (ends > Date.now()) { const o = out[ev] ||= [ev, ends, []]; o[1] = Math.max(o[1], ends); if (!o[2].includes(name(s))) o[2].push(name(s)); }
  return Object.values(out);
}
