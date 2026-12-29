// Place suggestions and driving routes. Nothing about the person or the trip is sent, only the words typed or the points.
import cfg from './config.js';
const get = async (u, signal) => { const r = await fetch(u, { signal: signal || AbortSignal.timeout(20000), credentials: 'omit' }); if (!r.ok) throw Error('service ' + r.status); return r.json(); };
function read(f) {
  const p = f.properties, [lon, lat] = f.geometry.coordinates, town = [p.osm_key === 'place' ? p.name : p.city || p.town || p.village || p.county, p.state || p.country].filter(Boolean).join(', ');
  const street = p.street && [p.housenumber, p.street].filter(Boolean).join(' '), name = [...new Set([p.name && town.startsWith(p.name + ',') ? '' : p.name, street, town].filter(Boolean))].join(', ');
  return { name, town, lat, lon };
}
export async function suggest(text, near, signal) {
  const q = new URLSearchParams({ q: text, limit: 6, lang: 'en' }); if (near) { q.set('lat', near[0].toFixed(1)); q.set('lon', near[1].toFixed(1)); }
  const seen = new Set(); return (await get(`${cfg.search}/api/?${q}`, signal)).features.map(read).filter(p => p.name && !seen.has(p.name) && seen.add(p.name));
}
/** The nearest town, asked about to roughly half a mile, never the exact spot. */
export async function townNear(lat, lon) {
  try { const f = (await get(`${cfg.search}/reverse?${new URLSearchParams({ lat: lat.toFixed(2), lon: lon.toFixed(2), radius: 40, layer: 'city', limit: 1, lang: 'en' })}`)).features[0]; return f ? read(f).town : ''; } catch { return ''; }
}
export async function drive(points) {
  const j = await get(cfg.router + points.map(p => `${p.lon.toFixed(5)},${p.lat.toFixed(5)}`).join(';') + '?overview=full&geometries=geojson'), r = j.routes && j.routes[0];
  if (!r || !r.distance) throw Error('no road');
  return { line: r.geometry.coordinates.map(c => [c[1], c[0]]), miles: r.distance / 1609.344, hours: r.duration / 3600, legs: r.legs.map(l => l.distance / 1609.344) };
}
/** Driving hours between every pair of points. */
export async function hoursBetween(points) {
  const j = await get(cfg.router.replace('/route/', '/table/') + points.map(p => `${p.lon.toFixed(3)},${p.lat.toFixed(3)}`).join(';') + '?annotations=duration'); if (!j.durations) throw Error('no road');
  return j.durations.map(r => r.map(s => s == null ? null : s / 3600));
}
/** The nearest town as a place to drive to, or null. */
export async function townAt(lat, lon) {
  try { const f = (await get(`${cfg.search}/reverse?${new URLSearchParams({ lat: lat.toFixed(2), lon: lon.toFixed(2), radius: 40, layer: 'city', limit: 1, lang: 'en' })}`)).features[0], p = f && read(f); return p && p.town ? { ...p, name: p.town } : null; } catch { return null; }
}
