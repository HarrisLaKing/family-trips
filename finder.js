// Gas, food and rest stops near the road. The lists are files on this site, so where you are never leaves the phone.
import * as C from './core.js';
export const KINDS = { r: ['Rest stops', '#ffffff', 1.5], g: ['Gas', '#e8590c', 10], f: ['Fast food', '#f2c14e', 10], s: ['Restaurants', '#c2255c', 10], m: ['Must see', '#7048e8', 20] };
/** Must-see places are saved with a trip: rows of [name, lat, lon, about]. */
export const sights = (route, items) => Object.values(items).filter(i => i.kind === 'settings' && Array.isArray(i.sights)).flatMap(i => i.sights).map(([name, lat, lon, info]) => ({ k: 'm', name, lat, lon, info, side: 0, ...C.along(route, lat, lon) })).filter(p => p.off <= KINDS.m[2]);
/** Sightseeing spots near the road from the national list, best known first. A big park counts from its edge. */
export async function loadSights(route, alive = () => true) {
  const have = new Set(await file('index', 'sights/')), todo = squares(route, KINDS.m[2]).filter(s => have.has(s.key)), all = []; let missed = 0;
  const worker = async () => { while (todo.length && alive()) { const s = todo.shift(); try { for (const [name, lat, lon, info, rank, reach] of await file(s.key, 'sights/')) { const a = C.along(route, lat, lon), off = Math.max(0, a.off - reach); if (off <= KINDS.m[2]) all.push({ k: 'm', name, lat, lon, info, rank, side: 0, mile: a.mile, off }); } } catch { missed++; } await new Promise(r => setTimeout(r)); } };
  await Promise.all([worker(), worker(), worker()]); if (missed && !all.length) throw Error('offline'); return all.sort((a, b) => b.rank - a.rank || a.off - b.off);
}
const CACHE = 'family-places-1', PAD = 10;
async function file(name, dir = 'data/') {
  const u = dir + name + '.json'; let c = null; try { c = await caches.open(CACHE); const hit = await c.match(u); if (hit) return hit.json(); } catch { /* no storage: just fetch it */ }
  const r = await fetch(u, { signal: AbortSignal.timeout(60000) }); if (!r.ok) throw Error('offline'); if (c) try { await c.put(u, r.clone()); } catch { /* phone is full */ } return r.json();
}
/** The half-degree squares near the road (10 miles unless told otherwise), in road order. */
export function squares(route, pad = PAD) {
  const out = new Map();
  for (let i = 0; i < route.length; i++) { const a = route[i], b = route[Math.min(i + 1, route.length - 1)], n = Math.ceil(C.dist(a, b) / 8) || 1;
    for (let k = 0; k < n; k++) { const la = a[0] + (b[0] - a[0]) * k / n, lo = a[1] + (b[1] - a[1]) * k / n, p = pad / 69, q = p / Math.cos(la * Math.PI / 180);
      for (const y of [la - p, la, la + p]) for (const x of [lo - q, lo, lo + q]) { const key = Math.floor(y * 2) + '_' + Math.floor(x * 2); if (!out.has(key)) out.set(key, a[2]); } } }
  return [...out].map(([key, mile]) => ({ key, mile }));
}
const bearing = (a, b) => (Math.atan2((b[1] - a[1]) * Math.cos(a[0] * Math.PI / 180), b[0] - a[0]) * 180 / Math.PI + 360) % 360;
/** True only when the map says there are restrooms, with or without hours after it. */
export const restrooms = info => /^Restrooms(\.|$)/.test(info);
/** Which side a rest stop is on, going out: 1 ours, -1 the other side, 0 not sure. */
export function side(route, mile, heading) {
  if (heading == null || heading < 0) return 0; const end = route.at(-1)[2], ours = bearing(C.at(route, Math.max(0, mile - .7)), C.at(route, Math.min(end, mile + .7))), d = Math.abs((heading - ours + 540) % 360 - 180);
  return d < 60 ? 1 : d > 120 ? -1 : 0;
}
/** Turn one square's rows into places near this road. */
export function match(route, key, rows) {
  const [y, x] = key.split('_').map(n => n / 2), pad = .35, near = []; let run = [];
  // only the pieces of road that pass this square, so long trips stay quick
  route.forEach((p, i) => { const q = route[i + 1] || p, inside = Math.max(p[0], q[0]) > y - pad && Math.min(p[0], q[0]) < y + .5 + pad && Math.max(p[1], q[1]) > x - pad && Math.min(p[1], q[1]) < x + .5 + pad; if (inside) { if (!run.length) near.push(run = [p]); run.push(q); } else run = []; });
  const out = []; for (const [k, name, lat, lon, info, heading] of rows) { let best = { off: 1e9, mile: 0 }; for (const r of near) { const a = C.along(r, lat, lon); if (a.off < best.off) best = a; } if (best.off <= KINDS[k][2]) out.push({ k, name, lat, lon, info, mile: best.mile, off: best.off, side: k === 'r' && best.off < .6 ? side(route, best.mile, heading) : 0 }); }
  return out;
}
/** Load everything near the road, nearest squares ahead first. onpart(places, done, total) runs as they arrive. */
export async function load(route, from, onpart, alive) {
  const have = new Set(await file('index')), todo = squares(route).filter(s => have.has(s.key)).sort((a, b) => (a.mile < from - 60) - (b.mile < from - 60) || a.mile - b.mile), all = []; let n = 0, missed = 0;
  const worker = async () => { while (todo.length && alive()) { const s = todo.shift(); try { all.push(...match(route, s.key, await file(s.key))); } catch { missed++; } n++; onpart(all, n, n + todo.length, missed); await new Promise(r => setTimeout(r)); } };
  await Promise.all([worker(), worker(), worker()]); return { all, missed };
}
/** The best place to pull off near a mile: gas by the road, with the most food and gas around it. Null when nothing is close or the list won't load. */
export async function pullOff(route, mile, reach = 18) {
  const end = route.at(-1)[2], part = route.filter(p => p[2] >= mile - reach && p[2] <= mile + reach); if (part.length < 2) return null;
  const have = new Set(await file('index')), rows = (await Promise.all(squares(part, 2).filter(s => have.has(s.key)).map(async s => match(part, s.key, await file(s.key))))).flat().filter(p => 'gf'.includes(p.k) && p.off <= 1.5 && p.mile > 5 && p.mile < end - 5);
  let best = null; for (const p of rows) { if (p.k !== 'g' || p.off > 1) continue; const by = rows.filter(q => q !== p && C.dist([p.lat, p.lon], [q.lat, q.lon]) < .8), score = Math.abs(p.mile - mile) / 4 + p.off * 4 - Math.min(8, by.length) / 2; if (!best || score < best.score) best = { ...p, by, score }; }
  if (!best) return null; const names = [...new Set([best.name, ...best.by.map(q => q.name)])].filter(n => !/^(gas|fast food|gas station)$/i.test(n)); return { lat: best.lat, lon: best.lon, mile: best.mile, info: names.length ? `Nearby: ${names.slice(0, 3).join(', ')}${names.length > 3 ? ` and ${names.length - 3} more` : ''}.` : 'Gas nearby.' };
}
