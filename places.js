// Place suggestions and driving routes. Nothing about the person or the trip is sent, only the words typed or the points.
import cfg from './config.js';
import { dist } from './core.js';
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
const SPOTS = { amenity: 1, shop: 1, tourism: 1, leisure: 1, historic: 1, natural: 1, craft: 1, club: 1, healthcare: 1, aeroway: 1, office: 1 }, DULL = /^(parking|parking_space|bench|atm|vending_machine|waste_|recycling|post_box|telephone|charging_station|artwork|tree|information|pitch|swimming_pool|yes$)/;
/** Named places right around a spot, nearest first, for "Where is this?". Asked only when they mark or name a place, with the spot rounded to a couple hundred feet. */
export async function placesAt(lat, lon) {
  const q = new URLSearchParams({ lat: lat.toFixed(3), lon: lon.toFixed(3), radius: .5, limit: 50, lang: 'en' }); q.append('layer', 'house'); q.append('layer', 'other'); const seen = new Set();
  return (await get(`${cfg.search}/reverse?${q}`)).features.map(f => { const p = f.properties, [b, a] = f.geometry.coordinates; return { name: p.name, key: p.osm_key, kind: p.osm_value || '', lat: a, lon: b, miles: dist([lat, lon], [a, b]) }; })
    .filter(p => p.name && (SPOTS[p.key] && !(DULL.test(p.kind) && p.key !== 'shop') || p.key === 'highway' && /^(rest_area|services)$/.test(p.kind))).sort((a, b) => a.miles - b.miles).filter(p => !seen.has(p.name.toLowerCase()) && seen.add(p.name.toLowerCase())).slice(0, 20);
}
