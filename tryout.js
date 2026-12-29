// "Try a different route": play with the road on this phone only. The trip changes when they tap Use this route, and not before.
import * as C from './core.js';
import * as R from './reroute.js';
import cities from './cities.js';
import { drive, hoursBetween, townAt } from './places.js';
import { stopAt, speed } from './interview.js';

const KEEP = 'family-trips-try', BACK = 'family-trips-undo', n0 = n => Math.round(n).toLocaleString(), drives = h => h < 1 ? C.span(h * 36e5) : `${n0(h)} hour${Math.round(h) === 1 ? '' : 's'}`;
const read = k => { try { return JSON.parse(localStorage[k]); } catch { return null; } }, write = (k, v) => { try { v ? localStorage[k] = JSON.stringify(v) : localStorage.removeItem(k); } catch { /* phone is full: it still works, it just is not remembered */ } };
/**
 * P: page tools { el, btn, say, guard, placeBox, stopFrom, clock, zone, freeze, map, hideTrip, save(trip, patches), done(message), closed() }.
 * now: { trip, items, stops, m, from, mark, started, driveHours }. m = miles already driven, from = where that is.
 */
export function tryout(P, now) {
  const { el, btn, say, guard, map } = P, { trip, stops, m, from } = now, end = stops.find(s => s.end), key = stops[0].id;
  const ahead = stops.filter(s => !s.start && !s.end && !s.arrived && !s.skipped && s.mile > m), vias = (now.items.settings?.via || []).filter(v => v.mile == null || v.mile > m);
  const asPoint = s => ({ id: s.id, old: s.id, name: s.name, town: s.town, lat: s.lat, lon: s.lon, stop: true, shape: true, mile: s.mile, ...(s.night && { night: true }) });
  const first = () => ({ pts: [...ahead.map(asPoint), ...vias.map(v => ({ ...v, id: C.uid(), stop: false, shape: true, mile: v.mile ?? C.along(trip.route, v.lat, v.lon).mile }))].sort((a, b) => a.mile - b.mile), left: [] });
  const oldRoad = { route: trip.route, miles: trip.miles - m, hours: (trip.miles - m) / trip.mph, mph: trip.mph };
  let S = first(), road = oldRoad, laid = { on: S.pts, off: [] }, past = [], run = 0, busy = false, over = false, layer, ideas = null, ideasAt = 0;

  const head = el('div', { id: 'tryhead', className: 'box form' }), body = el('div', { id: 'try' }), box = document.getElementById('mapbox'); box.before(head); box.after(body); document.body.classList.add('trying'); P.hideTrip(true);
  const goBy = P.placeBox('Go by way of', p => { if (!p) return; goBy.querySelector('input').value = ''; bring({ ...p, id: C.uid(), stop: true, shape: true }); }, () => C.at(road.route, m + road.miles / 2)), ways = el('div', { id: 'ways' }), list = el('div');
  body.append(el('p', { className: 'meta', textContent: 'Gray dashes: your route now. Purple: the one you are trying. Drag a numbered dot to move it, or drag a + to pull the road another way. Zoom in to see more of them.' }), el('p', { className: 'meta', textContent: 'This does not know about closed roads or snow. Check those before you count on a new road.' }), el('div', { className: 'box' }, goBy), ways, list);

  const mine = () => run, keep = () => write(KEEP, past.length ? { key, miles: trip.miles, S } : null);
  /** Try a change. If the road service does not answer, everything stays as it was. */
  async function change(next, { quiet } = {}) {
    if (busy) return; const id = ++run; busy = true; paintHead(); if (!quiet) say('Working out that road…');
    try { const made = await work(next); if (id !== mine() || over) return; past.push({ S, road, laid }); S = next; road = made.road; laid = made.laid; for (const p of S.pts) { const q = laid.on.find(x => x.id === p.id); if (q) p.mile = q.mile; } keep(); say(''); }
    catch (e) { if (id === mine() && !over) say(e.message === 'no road' || /400/.test(e.message) ? 'There is no road that way. Nothing changed.' : 'The route service did not answer. Check your signal and try again.', true); }
    finally { if (id === mine() && !over) { busy = false; paint(); } }
  }
  async function work(next) {
    const steer = next.pts.filter(p => p.shape), d = await drive([from, ...steer, end]), route = R.splice(trip.route, m, d.line, d.miles); let c = m; const miles = d.legs.slice(0, -1).map(x => c += x);
    return { road: { route, miles: d.miles, hours: d.hours, mph: speed(d) }, laid: R.lay(route, m, next.pts, miles, ahead, next.left) };
  }
  const copy = () => ({ pts: S.pts.map(p => ({ ...p })), left: [...S.left] });
  /** Put a place in where it adds the least driving. */
  function bring(p, i) { const x = copy(), steer = x.pts.filter(q => q.shape), k = i ?? R.slot(steer, p, from, end); if (p.old) x.left = x.left.filter(id => id !== p.old); x.pts = [...steer.slice(0, k), p, ...steer.slice(k), ...x.pts.filter(q => !q.shape)]; return change(x); }
  function drop(p) { const x = copy(); x.pts = x.pts.filter(q => q.id !== p.id); if (p.old) x.left.push(p.old); return change(x); }
  /** Zoomed out it lands on a town. Zoomed in close it lands right where they let go. */
  async function land(ll) { const z = map().getZoom(), spot = { lat: ll.lat, lon: ll.lng }, reach = 28 * 97.27 * Math.cos(ll.lat * Math.PI / 180) / 2 ** z; const city = z < 12 && R.under(cities, spot, reach); if (city) return { name: city.name, town: city.town, lat: city.lat, lon: city.lon };
    const t = await townAt(spot.lat, spot.lon); return t && z < 12 ? t : { name: t ? 'Near ' + t.town : 'A spot on the map', town: t ? t.town : '', ...spot }; }
  const moved = (p, ll) => guard(async () => { if (busy) return draw(); busy = true; paintHead(); const to = await land(ll); busy = false; if (over) return; const x = copy(), i = x.pts.filter(q => q.shape).findIndex(q => q.id === p.id); x.pts = x.pts.filter(q => q.id !== p.id); if (p.old) x.left.push(p.old);
    const q = { ...to, id: C.uid(), stop: p.stop, shape: true, ...(p.night && { night: true }) }, steer = x.pts.filter(a => a.shape), k = i >= 0 ? i : R.slot(steer, q, from, end); x.pts = [...steer.slice(0, k), q, ...steer.slice(k), ...x.pts.filter(a => !a.shape)]; await change(x); })();
  const pulled = (mile, ll) => guard(async () => { if (busy) return draw(); busy = true; paintHead(); const to = await land(ll); busy = false; if (over) return; await bring({ ...to, id: C.uid(), stop: false, shape: true }, laid.on.filter(p => p.shape && p.mile < mile).length); })();

  /** What the times would be, as if this were the real trip. */
  function times() {
    const set = laid.on.filter(p => p.stop).map(p => ({ ...(now.items[p.old] || {}), ...p, kind: 'stop', id: p.id })), seen = stops.filter(s => s.start || s.arrived), all = [...seen, ...set, { ...end, mile: m + road.miles }];
    return now.started ? C.likely(all, road.mph, now.mark) : C.plan(all, trip.depart, road.mph);
  }
  const back = read(BACK), canBack = back && back.key === key && back.miles === trip.miles && back.m === m;
  const more = () => { const h = road.hours - oldRoad.hours, mi = road.miles - oldRoad.miles, w = (x, unit) => `${n0(Math.abs(x))} ${unit}${Math.round(Math.abs(x)) === 1 ? '' : 's'} ${x > 0 ? 'more' : 'less'}`; return Math.abs(mi) < 1 ? 'About the same as your route now.' : `${w(mi, 'mile')} than your route now${Math.abs(h) < .1 ? '.' : `, and about ${drives(Math.abs(h))} ${h > 0 ? 'more' : 'less'} driving.`}`; };
  function paintHead() {
    const t = times()[end.id], by = now.items.settings?.arriveBy, gap = by && t ? new Date(by) - new Date(t) : null, fresh = past.length > 0;
    head.replaceChildren(el('h1', { textContent: 'Try a different route' }), el('p', { textContent: 'Your trip stays the same until you tap Use this route.' }),
      el('p', { id: 'trysum' }, el('b', { textContent: `${n0(road.miles)} miles${m ? ' to go' : ''}, about ${drives(road.hours)} of driving.` }), ` ${fresh ? more() + ' ' : ''}${t ? `You would get there about ${P.clock(t, P.zone(end))}, counting your stops.` : ''}${gap == null ? '' : gap >= 0 ? ` That leaves about ${C.span(gap)} to spare.` : ''}`),
      gap != null && gap < 0 ? el('p', { className: 'warn', textContent: `That is about ${C.span(gap)} too late.` }) : '',
      btn(busy ? 'Working…' : 'Use this route', use, 'main wide', { disabled: busy || !fresh, id: 'useroute' }),
      el('div', { className: 'row' }, btn('Undo', () => { if (busy) return; ({ S, road, laid } = past.pop()); keep(); paint(); }, '', { disabled: busy || !fresh }), btn('Close', () => history.back(), '', { id: 'closetry' })),
      canBack && !fresh ? btn('Put the old route back', putBack, 'wide') : '');
  }
  function paintList() {
    const t = times(); let k = 0;
    list.replaceChildren(el('h2', { textContent: 'On this route' }), m ? el('p', { className: 'meta', textContent: `Starts from ${now.fromName}, the last place you marked. If you are well past there, close this and tap Mark where we are first.` }) : '',
      ...(laid.on.length ? laid.on.map(p => { const num = p.stop ? String(++k) : ''; return el('div', { className: 'found' }, el('b', { textContent: (num ? num + '. ' : '') + p.name }), el('div', { className: 'meta', textContent: `${n0(p.mile - m)} miles ahead${p.stop ? t[p.id] ? ', about ' + P.clock(t[p.id], P.zone(p)) : '' : '. Driving through.'}${p.night ? ' Staying the night.' : ''}` }),
        el('div', { className: 'row' }, p.old ? '' : btn(p.stop ? 'Just drive through' : 'Stop there', () => { if (busy) return; past.push({ S, road, laid }); S = copy(); const q = S.pts.find(x => x.id === p.id); q.stop = !q.stop; laid = { ...laid, on: laid.on.map(x => x.id === p.id ? { ...x, stop: q.stop } : x) }; keep(); paint(); }, '', { 'aria-label': `${p.stop ? 'Just drive through' : 'Stop in'} ${p.name}`, hidden: !p.shape }), btn('Take out', () => drop(p), '', { 'aria-label': 'Take out ' + p.name }))); }) : [el('p', { textContent: 'No stops on this road yet.' })]),
      btn(`Suggest a stop about every ${now.driveHours} hours`, suggestStops, 'wide'),
      ...(laid.off.length ? [el('h2', { textContent: 'Not on this route' }), el('p', { className: 'meta', textContent: 'These come off your trip if you use this route. You can get them back later under Removed.' }), ...laid.off.map(s => el('div', { className: 'found' }, el('b', { textContent: s.name }), el('div', { className: 'row' }, btn('Go there too', () => bring(asPoint(s)), '', { 'aria-label': 'Go to ' + s.name + ' too' }))))] : []));
  }
  const suggestStops = guard(async () => {
    if (busy) return; busy = true; paintHead(); say('Looking for places to stop…'); const id = ++run, found = [];
    try { for (const b of C.breaks(road.miles, road.hours, now.driveHours)) { if ([...laid.on, ...found].some(p => p.stop && Math.abs(p.mile - m - b) < 60)) continue; const s = await stopAt(road.route, m + b); if (id !== mine() || over) return; found.push({ ...s, id: C.uid(), stop: true, shape: false }); } }
    finally { if (id === mine() && !over) { busy = false; paintHead(); } }
    if (!found.length) return say('You already have stops about that often.'); past.push({ S, road, laid }); S = copy(); S.pts.push(...found); laid = { ...laid, on: [...laid.on, ...found].sort((a, b) => a.mile - b.mile) }; keep(); say(`${found.length} stop${found.length > 1 ? 's' : ''} suggested.`); paint();
  });
  /** A few other ways, worked out once from where they are. */
  async function other() {
    const id = ++ideasAt; ways.replaceChildren(el('h2', { textContent: 'Other ways to go' }), el('p', { className: 'meta', textContent: 'Looking for other ways…' }));
    try {
      const D = C.dist([from.lat, from.lon], [end.lat, end.lon]), cands = R.between(cities, from, end), [fast, table] = await Promise.all([drive([from, end]), cands.length ? hoursBetween([from, ...cands, end]) : null]); if (over || id !== ideasAt) return;
      const line = C.thin(fast.line, fast.miles), hours = cands.map((c, i) => table[0][i + 1] == null || table[i + 1].at(-1) == null ? 0 : table[0][i + 1] + table[i + 1].at(-1)), picks = R.choose(cands, hours, table ? table[0].at(-1) : fast.hours, [line, trip.route.filter(p => p[2] >= m - .05)].filter(r => r.length > 1), D);
      ideas = [{ label: 'The quickest way', hours: fast.hours, pts: [] }, ...picks.map(c => ({ label: 'By way of ' + c.name, hours: c.hours, pts: [{ name: c.name, town: c.town, lat: c.lat, lon: c.lon, stop: true, shape: true }] }))];
    } catch { if (!over && id === ideasAt) ways.replaceChildren(el('h2', { textContent: 'Other ways to go' }), el('p', { textContent: 'These need signal.' }), btn('Try again', other, 'wide')); return; }
    ways.replaceChildren(el('h2', { textContent: 'Other ways to go' }), el('p', { className: 'meta', textContent: 'Driving time only, without the stops on your list. Tap one to see it on the map.' }), ...ideas.map(x => el('div', { className: 'found' }, el('b', { textContent: x.label }), el('div', { textContent: `About ${drives(x.hours)} of driving` }), btn('See it', () => { change({ pts: x.pts.map(p => ({ ...p, id: C.uid() })), left: [] }).then(() => head.scrollIntoView({ block: 'start', behavior: 'smooth' })); }, '', { 'aria-label': 'See ' + x.label }))));
  }
  const line0 = () => road.route.filter(p => p[2] >= m - .05).map(p => [p[0], p[1]]), onzoom = () => draw();
  function draw(fit) {
    if (!map()) return; if (fit) map().fitBounds(line0(), { padding: [30, 30], animate: false }); layer?.remove(); layer = L.layerGroup().addTo(map()); const line = r => r.map(p => [p[0], p[1]]), mark = (p, html, name, dragged) => { const k = L.marker([p[0], p[1]], { draggable: !!dragged, interactive: !!dragged, autoPan: true, title: name, alt: name, zIndexOffset: html === '+' ? 900 : dragged ? 500 : 0, icon: L.divIcon({ className: '', html: `<div class="grab"><div class="pin ${html === '+' ? 'pull' : ''}">${html}</div></div>`, iconSize: [44, 44], iconAnchor: [22, 22] }) }).addTo(layer); if (dragged) k.on('dragend', () => dragged(k.getLatLng())); };
    L.polyline(line(trip.route), { color: '#555', weight: 4, dashArray: '7 8', interactive: false }).addTo(layer); L.polyline(line(road.route.filter(p => p[2] >= m - .05)), { color: '#6a3fc4', weight: 6, interactive: false }).addTo(layer);
    const steer = laid.on.filter(p => p.shape || p.stop), edges = [m, ...steer.map(p => p.mile), m + road.miles]; const px = p => map().latLngToContainerPoint([p[0], p[1]]), gaps = edges.slice(1).map((b, i) => { const mid = (edges[i] + b) / 2, x = C.at(road.route, mid), c = px(x); return { mid, x, room: Math.min(c.distanceTo(px(C.at(road.route, edges[i]))), c.distanceTo(px(C.at(road.route, b)))), long: b - edges[i] }; }).filter(g => g.long > 5), widest = Math.max(...gaps.map(g => g.room));
    for (const g of gaps) if (g.room > 32 || g.room === widest && widest > 14) mark(g.x, '+', 'Pull the road another way', ll => pulled(g.mid, ll));   // only where a finger can hit it. Zooming in shows more
    let k = 0; mark([from.lat, from.lon], m ? 'US' : 'A', now.fromName); for (const p of steer) mark([p.lat, p.lon], p.stop ? String(++k) : '•', p.name, ll => moved(p, ll)); mark([end.lat, end.lon], 'B', end.name);
  }
  let seen = null; const paint = () => { paintHead(); paintList(); const fit = seen !== road; seen = road; draw(fit); };
  const use = guard(async () => {
    if (busy || !past.length) return; busy = true; paintHead(); say('Saving the new route…');
    const fresh = p => P.stopFrom(p, { id: p.id, mile: p.mile, added: true, ...(p.night && { night: true }), ...(p.info && { info: p.info }) }), c = R.changes(now.items, trip, m, road.route, road.mph, laid, fresh, now.started ? P.freeze(stops, trip) : []);
    try { await P.save(trip.miles, c.trip, c.patches); } catch (e) { busy = false; if (!over) paintHead(); throw e; }
    write(KEEP, null); write(BACK, { key, miles: c.trip.miles, m, ...c.back }); finish('Your trip is on the new route. To go back to the old one, open Try a different route.');
  });
  const putBack = guard(async () => {
    if (busy) return; busy = true; paintHead(); say('Putting the old route back…'); const known = new Set(back.patches.map(p => p.id)), extra = Object.values(now.items).filter(i => (i.kind === 'stop' || i.kind === 'note') && i.lat != null && i.mile > m && !known.has(i.id)).map(i => ({ id: i.id, mile: R.onto(back.trip.route, m, i).mile }));
    try { await P.save(trip.miles, back.trip, [...back.patches, ...extra]); } catch (e) { busy = false; if (!over) paintHead(); throw e; }
    write(BACK, null); finish('Your old route is back.');
  });
  let message = ''; const finish = t => { message = t; history.back(); };
  function close() { if (over) return; over = true; run++; removeEventListener('popstate', close); map()?.off('zoomend', onzoom); layer?.remove(); head.remove(); body.remove(); document.body.classList.remove('trying'); P.hideTrip(false); P.closed(message); }
  history.pushState({ trial: 1 }, ''); addEventListener('popstate', close); scrollTo(0, 0); paint(); map()?.on('zoomend', onzoom); other();
  const kept = read(KEEP); if (kept && kept.key === key && kept.miles === trip.miles) { const known = new Set(ahead.map(s => s.id)); kept.S.pts = kept.S.pts.filter(p => p.old ? known.has(p.old) : !(p.mile <= m)); change(kept.S); } else if (kept) write(KEEP, null);
  return { close };
}
