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
  if (mile >= route.at(-1)[2]) return route.at(-1).slice(0, 2);
  const i = Math.max(1, route.findIndex(p => p[2] >= mile)), a = route[i - 1], b = route[i], t = b[2] > a[2] ? (mile - a[2]) / (b[2] - a[2]) : 0;
  return [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])];
}
/** Miles where a break is due: every `every` hours, unless the end is within an hour of it. */
export function breaks(miles, hours, every) {
  const out = []; for (let h = every; hours - h > 1; h += every) out.push(miles * h / hours); return out;
}
export const inOrder = stops => stops.filter(s => !s.removed).sort((a, b) => (a.end - 0 || 0) - (b.end - 0 || 0) || (b.start - 0 || 0) - (a.start - 0 || 0) || a.mile - b.mile);
/** Hours at a stop. A stop can carry its own: hours (0 = just driving through) and nightHours. */
const leaves = (s, t) => s.leave ? Math.max(t, +new Date(s.leave)) : t + stay(s, t);
const stay = (s, t) => s.start || s.end ? 0 : (s.night ? s.nightHours ?? (s.tz || s.lon < -45 ? morning(t, s.tz || 'Etc/GMT+' + Math.min(12, Math.round(-s.lon / 15))) : 10) : s.hours ?? 1) * HOUR;
/** A night is at least 8 hours and ends no earlier than 8 AM there; one that starts in the day lasts until the next morning. Without a known time zone it goes by the longitude. */
function morning(t, tz) { const [h, m] = new Date(t + 8 * HOUR).toLocaleTimeString('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit' }).split(':').map(Number); const at = h + m / 60; return 8 + (at >= 17 ? 32 - at : Math.max(0, 8 - at)); }
export const plan = (stops, depart, mph) => walk(inOrder(stops), +new Date(depart), 0, mph);
function walk(list, t, mile, mph) {
  const out = {}; for (const s of list) { t += Math.max(0, s.mile - mile) / mph * HOUR; mile = Math.max(mile, s.mile); out[s.id] = new Date(t).toISOString(); t = leaves(s, t); } return out;
}
/** Where to stop: { every } hours or { count } stops, with nights so no day has much more than perDay hours of driving. Returns [{ mile, night }]. */
export function stopsFor(miles, hours, { every = 0, count = 0, perDay = 0 } = {}) {
  const days = perDay ? Math.ceil(hours / perDay - .1) : 1, day = hours / Math.max(1, days), out = [];
  for (let d = 1; d < days; d++) out.push({ h: day * d, night: true });
  if (every) for (let d = 0; d < Math.max(1, days); d++) for (let h = every; day - h > 1; h += every) out.push({ h: day * d + h, night: false });
  else if (count) { const plain = Math.max(0, count - out.length), step = hours / (plain + 1); for (let i = 1; i <= plain; i++) if (!out.some(o => o.night && Math.abs(o.h - step * i) < .75)) out.push({ h: step * i, night: false }); }
  return out.sort((a, b) => a.h - b.h).map(o => ({ mile: miles * o.h / hours, night: o.night }));
}
/** "1 day 19 hours", "3 hours", "40 minutes" */
export function span(ms) {
  const m = Math.round(Math.abs(ms) / 6e4), n = (x, w) => `${x} ${w}${x === 1 ? '' : 's'}`; if (m < 60) return n(m, 'minute'); const h = Math.round(m / 60); return h < 24 ? n(h, 'hour') : n(Math.floor(h / 24), 'day') + (h % 24 ? ' ' + n(h % 24, 'hour') : '');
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
  return walk(on.filter(s => !s.arrived && s.mile >= last.mile), leaves(last, +new Date(last.arrived)), last.mile, mph);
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
    out[i.id] = { id: i.id, kind: i.kind, at: i.at, ...(i.stop && { stop: i.stop }), ...(i.text && { text: i.text }), ...(i.clip && { clip: true }), ...(i.secs && { secs: i.secs }) };
  return { role: 'view', trip: { title: settings.title || rec.trip.title, routePublic: rec.trip.routePublic, album: settings.albumShared ? settings.album || '' : '', ...(settings.other?.view && { other: { view: settings.other.view, dir: settings.other.dir } }) }, items: out };
}
export const publicRoute = route => { const out = []; for (const p of route) { const q = [+p[0].toFixed(2), +p[1].toFixed(2)]; if (!out.length || out.at(-1)[0] !== q[0] || out.at(-1)[1] !== q[1]) out.push(q); } return out; };
/** What a clock reads in a zone, for a date box; with no zone it is this phone's clock. */
export function toBox(t, tz) { const d = new Date(t); if (!tz) return new Date(d - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 16); const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).formatToParts(d).map(x => [x.type, x.value])); return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`; }
/** The moment a date box means in that zone. */
export function fromBox(v, tz) { if (!/^\d{4}-\d\d-\d\dT\d\d:\d\d/.test(v)) return null; if (!tz) return new Date(v); const want = Date.parse(v.slice(0, 16) + 'Z'); let t = want; for (let i = 0; i < 2; i++) t += want - Date.parse(toBox(t, tz) + 'Z'); return new Date(t); }
/** Nights for a list of stops picked earlier (each with a mile), worked out fresh for this direction: the stop nearest the end of each day's driving, or a new spot where none is close. Returns the stops with night set, plus the miles still needing one. */
export function nightsFor(stops, miles, hours, perDay) {
  const out = stops.map(s => ({ ...s, night: false })), need = [], reach = miles / hours * 1.25;
  for (const t of stopsFor(miles, hours, { perDay }).filter(x => x.night)) { const s = out.filter(x => !x.night).sort((a, b) => Math.abs(a.mile - t.mile) - Math.abs(b.mile - t.mile))[0]; if (s && Math.abs(s.mile - t.mile) <= reach) s.night = true; else need.push(t.mile); }
  return { stops: out, need };
}
/** A leaving day that has already gone by. Earlier today is fine: they may be on the road already. */
export const past = t => +new Date(t) < Date.now() - 12 * HOUR;
/** The town in a "We are near" note, or '' for any other note. */
export const nearNote = text => (/^(?:[^:]{1,40}: )?We are near (.+)\.$/.exec(text || '') || [])[1] || '';
/** Could they really be at this mile now? 'behind' when a later place is already marked, 'far' when it would take over 90 mph from the last one, '' when it fits. */
export function unlikely(from, mile, now = Date.now()) { if (!from) return ''; const gap = mile - from.mile; return gap < -10 ? 'behind' : gap > 10 && gap / Math.max(1 / 60, (now - new Date(from.at)) / HOUR) > 90 ? 'far' : ''; }
