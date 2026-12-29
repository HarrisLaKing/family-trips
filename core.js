// Plain logic with no page or network in it. The view rules here must match supabase/migrations/*_functions.sql.
export const uid = () => [...crypto.getRandomValues(new Uint8Array(16))].map(b => b.toString(16).padStart(2, '0')).join('');
export const token = () => uid() + uid();
const HOUR = 36e5, rad = Math.PI / 180;
export function dist(a, b) {
  const h = Math.sin((b[0] - a[0]) * rad / 2) ** 2 + Math.cos(a[0] * rad) * Math.cos(b[0] * rad) * Math.sin((b[1] - a[1]) * rad / 2) ** 2;
  return 7917.5 * Math.asin(Math.sqrt(h));
}
/** Turn a road shape into at most ~1500 [lat, lon, mile] points, scaled to the router's own mileage. */
export function thin(line, miles) {
  let m = 0; const all = line.map((p, i) => [p[0], p[1], m += i ? dist(line[i - 1], p) : 0]);
  const k = m ? miles / m : 1, gap = Math.max(m / 1500, .05), out = [all[0]];
  for (const p of all.slice(1, -1)) if (p[2] - out.at(-1)[2] >= gap) out.push(p);
  out.push(all.at(-1));
  return out.map(p => [+p[0].toFixed(5), +p[1].toFixed(5), +(p[2] * k).toFixed(2)]);
}
/** Nearest spot on the route: { mile, off }, both in miles. */
export function along(route, lat, lon) {
  const w = Math.cos(lat * rad) * 69.1, h = 69; let best = { mile: 0, off: 1e9 };
  for (let i = 1; i < route.length; i++) {
    const a = route[i - 1], b = route[i], ax = (a[1] - lon) * w, ay = (a[0] - lat) * h, dx = (b[1] - a[1]) * w, dy = (b[0] - a[0]) * h;
    const L = dx * dx + dy * dy, t = L ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / L)) : 0, off = Math.hypot(ax + t * dx, ay + t * dy);
    if (off < best.off) best = { off, mile: a[2] + t * (b[2] - a[2]) };
  }
  return best;
}
export function at(route, mile) {
  const i = Math.max(1, route.findIndex(p => p[2] >= mile)), a = route[i - 1], b = route[i], t = b[2] > a[2] ? (mile - a[2]) / (b[2] - a[2]) : 0;
  return [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])];
}
/** Miles where a break is due: every `every` hours, unless the end is within an hour of it. */
export function breaks(miles, hours, every) {
  const out = []; for (let h = every; hours - h > 1; h += every) out.push(miles * h / hours); return out;
}
export const inOrder = stops => stops.filter(s => !s.removed).sort((a, b) => (a.end - 0 || 0) - (b.end - 0 || 0) || (b.start - 0 || 0) - (a.start - 0 || 0) || a.mile - b.mile);
/** Hours at a stop. A stop can carry its own: hours (0 = just driving through) and nightHours. */
const stay = (s, t) => s.start || s.end ? 0 : (s.night ? s.nightHours ?? (s.tz ? morning(t, s.tz) : 10) : s.hours ?? 1) * HOUR;
/** Where the time zone is known, a night is at least 8 hours and ends no earlier than 8 AM there. */
function morning(t, tz) { const [h, m] = new Date(t + 8 * HOUR).toLocaleTimeString('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit' }).split(':').map(Number); return 8 + Math.max(0, 8 - h - m / 60); }
export const plan = (stops, depart, mph) => walk(inOrder(stops), +new Date(depart), 0, mph);
function walk(list, t, mile, mph) {
  const out = {}; for (const s of list) { t += Math.max(0, s.mile - mile) / mph * HOUR; mile = Math.max(mile, s.mile); out[s.id] = new Date(t).toISOString(); t += stay(s, t); } return out;
}
/** Mile for a stop added right after another. It keeps that place in the list, unless it is really more than 25 miles outside that stretch. */
export function between(mile, after, next) {
  if (mile < after - 25 || mile > next + 25) return { mile, moved: true }; const edge = Math.min(.1, Math.max(0, next - after) / 2);
  return { mile: Math.max(after + edge, Math.min(mile, next - edge)), moved: false };
}
/** Likely times for what's left, worked out from the last stop they marked, or a later spot on the road ({ at, mile }). */
export function likely(stops, mph, spot) {
  const on = inOrder(stops).filter(s => !s.skipped), last = on.filter(s => s.arrived).sort((a, b) => a.arrived < b.arrived ? -1 : 1).pop();
  if (spot && (!last || spot.at > last.arrived)) return walk(on.filter(s => !s.arrived && s.mile >= spot.mile - 3), +new Date(spot.at), spot.mile, mph);
  if (!last) return {};
  return walk(on.filter(s => !s.arrived && s.mile >= last.mile), +new Date(last.arrived) + stay(last, +new Date(last.arrived)), last.mile, mph);
}
export function albumLink(text) {
  if (!text.trim()) return '';
  let u; try { u = new URL(text.trim()); } catch { return null; }
  return u.protocol === 'https:' && !u.username && !u.password && u.hostname.includes('.') ? u.href : null;
}
/** What family gets for a stop: 'hide', 'town' or 'exact'. With no choice made, the town, and an added stop only once it is reached. */
export const shares = s => s.share || (s.added && !s.arrived ? 'hide' : 'town');
/** What the view-only link may see. A whitelist: anything not named here stays private. */
export function forView(rec) {
  const items = Object.values(rec.items), settings = rec.items.settings || {}, round = (n, exact) => +n.toFixed(exact ? 5 : 2);
  const stops = inOrder(items.filter(i => i.kind === 'stop')).filter(s => !s.skipped &&
    s.share !== 'hide' && (!s.added || s.arrived || s.share === 'town' || s.share === 'exact'));
  const seen = new Set(stops.map(s => s.id)), out = {};
  stops.forEach((s, n) => out[s.id] = { id: s.id, kind: 'stop', order: n, town: s.town || 'A stop', ...(s.share === 'exact' && { name: s.name }), lat: round(s.lat, s.share === 'exact'), lon: round(s.lon, s.share === 'exact'), ...(s.start && { start: true }), ...(s.end && { end: true }), ...(s.arrived && { arrived: s.arrived }) });
  for (const i of items) if ((i.kind === 'note' || i.kind === 'photo') && !i.removed && !i.hide && (!i.stop || seen.has(i.stop)))
    out[i.id] = { id: i.id, kind: i.kind, at: i.at, ...(i.stop && { stop: i.stop }), ...(i.text && { text: i.text }) };
  return { role: 'view', trip: { title: settings.title || rec.trip.title, routePublic: rec.trip.routePublic, album: settings.albumShared ? settings.album || '' : '' }, items: out };
}
export const publicRoute = route => { const out = []; for (const p of route) { const q = [+p[0].toFixed(2), +p[1].toFixed(2)]; if (!out.length || out.at(-1)[0] !== q[0] || out.at(-1)[1] !== q[1]) out.push(q); } return out; };
