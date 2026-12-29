// The thinking behind "Try a different route". No page or network in here, so it can be tested alone.
import * as C from './core.js';
const at = p => [p.lat, p.lon];
/** Where a new place fits best: the gap between points it adds the least distance to. */
export function slot(pts, p, from, end) {
  const all = [from, ...pts, end].map(at), x = at(p); let best = 0, least = Infinity;
  for (let i = 0; i <= pts.length; i++) { const more = C.dist(all[i], x) + C.dist(x, all[i + 1]) - C.dist(all[i], all[i + 1]); if (more < least - 1e-6) { least = more; best = i; } }
  return best;
}
/** The road already driven, up to mile m, and then the new one. */
export function splice(old, m, line, miles) {
  const ahead = C.thin(line, miles).map(p => [p[0], p[1], +(p[2] + m).toFixed(2)]); let done = m > 0 ? old.filter(p => p[2] < m - .05) : [];
  const k = Math.ceil(done.length / Math.max(1, 3000 - ahead.length)); if (k > 1) done = done.filter((_, i) => i % k === 0); return [...done, ...ahead];
}
/** Miles on the part still ahead, so a place never lands on road that is already behind. */
export const onto = (route, m, p) => C.along(route.filter(q => q[2] >= m - .05), p.lat, p.lon);
export const NEAR = 10;
/**
 * Lay places on a new road. pts: { lat, lon, stop, shape, old } in driving order; the ones with shape steer the road, and miles[i] is where the i-th of those is.
 * stops: the trip's own stops still ahead. left: ids the person took out. Returns what is on the road, in order, and what is not.
 */
export function lay(route, m, pts, miles, stops, left) {
  let i = 0; const on = [], off = [], used = new Set(pts.map(p => p.old).filter(Boolean));
  for (const p of pts) { if (p.shape) on.push({ ...p, mile: miles[i++] }); else { const a = onto(route, m, p); if (a.off <= NEAR) on.push({ ...p, mile: a.mile }); } }
  for (const s of stops) { if (used.has(s.id)) continue; const a = onto(route, m, s); if (left.includes(s.id) || a.off > NEAR) off.push(s); else on.push({ id: s.id, old: s.id, name: s.name, town: s.town, lat: s.lat, lon: s.lon, stop: true, shape: false, mile: a.mile, ...(s.night && { night: true }) }); }
  return { on: on.sort((a, b) => a.mile - b.mile), off };
}
/** Everything that has to be saved to make the new road the real one, and how to take it back. */
export function changes(items, trip, m, route, mph, laid, fresh, frozen = []) {
  const miles = route.at(-1)[2], by = new Map(), put = p => by.set(p.id, { ...by.get(p.id), ...p }), all = Object.values(items); frozen.forEach(put);
  for (const i of all) if ((i.kind === 'stop' || i.kind === 'note') && i.lat != null && i.mile > m && !i.start && !i.end) put({ id: i.id, mile: onto(route, m, i).mile });
  for (const p of laid.on) if (p.old) put({ id: p.old, mile: p.mile }); else if (p.stop) put(fresh(p));
  for (const s of laid.off) put({ id: s.id, removed: true });
  const end = all.find(i => i.kind === 'stop' && i.end), settings = items.settings || {}; put({ id: end.id, mile: miles });
  put({ id: 'settings', kind: 'settings', via: laid.on.filter(p => p.shape && !p.stop).map(({ name, lat, lon, mile }) => ({ name, lat, lon, mile })) });
  const patches = [...by.values()], back = patches.map(p => items[p.id] ? Object.fromEntries(Object.keys(p).map(k => [k, k === 'id' || k === 'kind' ? p[k] : items[p.id][k] ?? null])) : p.id === 'settings' ? { id: 'settings', kind: 'settings', via: settings.via || [] } : { id: p.id, removed: true });
  return { trip: { route, miles, mph, routePublic: C.publicRoute(route) }, patches, back: { trip: { route: trip.route, miles: trip.miles, mph: trip.mph, routePublic: trip.routePublic }, patches: back } };
}
/** Well-known places that could be on the way: not too far around, and not right at either end. */
export function between(cities, from, end, most = 40) {
  const D = C.dist(at(from), at(end)); if (D < 60) return [];
  return cities.map(([name, lat, lon]) => { const a = C.dist(at(from), [lat, lon]), b = C.dist([lat, lon], at(end)); return { name, town: name, lat, lon, around: (a + b) / D, ends: Math.min(a, b) }; })
    .filter(c => c.around <= 1.4 && c.ends > Math.max(20, D * .12)).sort((a, b) => a.around - b.around).slice(0, most);
}
/** A few really different ways: off the roads they already have, apart from each other, quickest first. hours[i] = going by way of cands[i]. */
export function choose(cands, hours, fast, roads, D, most = 3) {
  const out = []; for (const c of cands.map((c, i) => ({ ...c, hours: hours[i] })).filter(c => c.hours > 0 && c.hours - fast <= Math.max(1, fast * .35)).sort((a, b) => a.hours - b.hours)) {
    if (roads.some(r => C.along(r, c.lat, c.lon).off < Math.max(15, D * .04)) || out.some(o => C.dist(at(o), at(c)) < D * .15)) continue; out.push(c); if (out.length === most) break; }
  return out;
}
/** Where a dropped dot should land. Zoomed out, a finger covers a whole county, so it goes to a known city under it. */
export const under = (cities, p, reach) => cities.map(([name, lat, lon]) => ({ name, town: name, lat, lon, d: C.dist(at(p), [lat, lon]) })).filter(c => c.d <= reach).sort((a, b) => a.d - b.d)[0];
