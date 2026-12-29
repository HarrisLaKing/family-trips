// The planning chat. Fixed questions with buttons, not an AI: nothing typed here goes anywhere except the place search.
import * as C from './core.js';
import * as F from './finder.js';
import * as W from './weather.js';
import { townNear } from './places.js';

const HOUR = 36e5, GROUPS = { All: /./, 'Parks and nature': /park|monument|seashore|lakeshore|preserve|recreation|scenic|waterfall|arch|cave|geyser|viewpoint/i, 'Museums and history': /museum|histor|fort|battlefield|ancient|memorial|lighthouse|ship/i, 'Family fun': /zoo|aquarium|theme|attraction/i };
const ALBUMS = { 'Google Photos': 'In Google Photos, open the album, tap Share, then Create link or Copy link.', 'Apple Photos': 'In Photos, make a Shared Album. In its settings turn on Public Website, then copy the link.', 'Something else': 'Any album works if it can give you a link that starts with https://' };
const local = d => new Date(d - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 16), miles = n => Math.round(n).toLocaleString();
const day = t => new Date(t).toLocaleString([], { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

/** On the way back, keep what family could not see on the way there hidden. */
export const hushed = s => s.share === 'hide' || (s.added && !s.arrived && !s.share) ? { share: 'hide' } : {};
/** Everything on one leg, in road order, with the start and end. */
export const legStops = L => C.inOrder([{ ...L.start, id: 'start', start: true, mile: 0 }, ...L.stops, { ...L.end, id: 'end', end: true, mile: L.road.miles }]);
export const speed = r => Math.max(20, Math.min(70, r.miles / r.hours));
export const times = L => C.plan(legStops(L), L.depart, speed(L.road));

/**
 * T: page tools { el, btn, say, guard, placeBox, drawMap, stopFrom, road, getNav, setNav, create(S), done(S, made) }.
 * from: an existing trip to plan the way back for, or nothing for a new trip.
 */
export function interview(root, T, from) {
  const { el, btn, say, guard } = T, log = el('div', { className: 'chat', 'aria-live': 'polite' }), now = el('div', { className: 'chat now' }), past = [];
  let S = from || { there: { start: null, end: null, stops: [], sights: [], road: null, depart: null, by: null, want: {} }, back: null, title: '', note: '', album: '', albumShared: false }, step = '';
  root.replaceChildren(el('h1', { textContent: from ? 'Plan the way back' : 'Let’s plan your trip' }), log, now, T.cancel ? btn(from ? 'Back to my trip' : 'Start over', T.cancel, 'wide quiet') : '');
  const say1 = (text, ...more) => el('div', { className: 'ask' }, el('p', { textContent: text }), ...more);
  function show(...nodes) { now.replaceChildren(...nodes.filter(Boolean)); (log.lastElementChild || root).scrollIntoView({ block: 'start', behavior: 'smooth' }); }
  /** Keep the answer in the chat, with a way to come back to it. */
  function answer(question, text, next) {
    const keep = past.length, was = { S: before, step }; past.push(was); say('');
    const entry = el('div', {}, say1(question), el('div', { className: 'reply' }, el('span', { textContent: text }), btn('Change', () => { S = structuredClone(was.S); while (log.childElementCount > keep) log.lastElementChild.remove(); past.length = keep; map(); go(was.step); }))); log.append(entry); go(next);
  }
  let before = null, run = 0;
  const go = name => { step = name; before = structuredClone(S); const mine = ++run; Promise.resolve(steps[name](() => mine === run)).catch(e => { if (mine !== run) return; say(e.message === 'offline' ? 'No signal right now. Try again in a bit.' : e.message || 'That did not work. Try again.', true); show(say1('That did not load.'), btn('Try again', () => go(name), 'main wide')); }); };
  const choose = (q, options, extra) => show(say1(q, extra), el('div', { className: 'choices' }, ...options.map(([label, f]) => btn(label, guard(async () => f(label))))));
  const map = (L = S.back?.road ? S.back : S.there) => { if (L.road) T.drawMap(L.road.route, legStops(L).map((s, i, a) => ({ ...s, mark: s.start ? 'A' : s.end ? 'B' : String(i), title: s.name }))); else document.getElementById('mapbox').hidden = true; };
  const place = (q, set, next, near) => { show(say1(q), T.placeBox('Type a town, address or place', p => { if (p) { set(p); answer(q, p.name, next); } }, near)); now.querySelector('input').focus({ preventScroll: true }); };
  const time = (q, value, ok, skip) => { const i = el('input', { type: 'datetime-local', value: local(value), 'aria-label': q }); show(say1(q), i, el('p', { className: 'meta', textContent: 'In this phone’s time zone.' }), btn('Next', guard(async () => { const d = new Date(i.value); if (isNaN(d)) throw Error('Pick a day and time.'); await ok(d); }), 'main wide'), skip && btn(skip[0], skip[1], 'wide')); };

  /** Work out the road and stops for one leg. */
  async function lay(L, alive = () => true) {
    show(say1('Working out your road and stops…'));
    if (!L.road) { let line = await T.road([L.start, L.end]); if (L.sights.length) { const order = L.sights.map(s => [C.along(line.route, s.lat, s.lon).mile, s]).sort((a, b) => a[0] - b[0]).map(x => x[1]); line = await T.road([L.start, ...order, L.end]); } if (!alive()) return; L.road = line; }
    const r = L.road, seen = L.sights.map(s => T.stopFrom(s, { mile: C.along(r.route, s.lat, s.lon).mile, hours: 2, sight: true, info: s.info || '' })), stops = [];
    for (const m of L.copy ? [] : C.stopsFor(r.miles, r.hours, L.want)) { if (!m.night && seen.some(s => Math.abs(s.mile - m.mile) < 45)) continue; const [lat, lon] = C.at(r.route, m.mile), town = await townNear(lat, lon); if (!alive()) return; stops.push(T.stopFrom({ name: town ? 'Near ' + town : 'Stop near mile ' + miles(m.mile), town, lat, lon }, { mile: m.mile, ...(m.night && { night: true }) })); }
    for (const s of L.copy || []) { const a = C.along(r.route, s.lat, s.lon); if (a.off < 30 && a.mile > 10 && a.mile < r.miles - 10) stops.push(T.stopFrom(s, { mile: a.mile, ...(s.night && { night: true }), ...(s.share && { share: s.share }) })); }
    L.stops = [...stops, ...seen].sort((a, b) => a.mile - b.mile); if (alive()) map(L);
  }
  const list = (L, wx) => { const t = times(L), rows = legStops(L).map(s => { const w = el('div', { className: 'meta' }), soon = new Date(t[s.id]) - Date.now() < 6.5 * 864e5; if (wx && soon) { wx.push(() => w.textContent = W.line(s, t[s.id])); } return el('li', {}, el('b', { textContent: s.name }), el('div', { textContent: day(t[s.id]) + (s.night ? '. Staying the night.' : s.sight ? '. Sightseeing, about 2 hours.' : '') }), w); }); return el('ol', { className: 'plan', start: 0 }, ...rows); };
  const totals = L => { const t = times(L); return `${miles(L.road.miles)} miles, about ${Math.round(L.road.hours)} hours of driving. Start to finish with stops: ${C.span(new Date(t.end) - new Date(L.depart))}.`; };
  /** The latest sensible time to leave and still make it with some hours to spare: 8 AM if one works, or else any hour from 5 AM to 8 PM. */
  function leaveAt(L, room, after, before) {
    const works = hour => { for (const d = new Date(before); d > after; d.setDate(d.getDate() - 1)) { d.setHours(hour, 0, 0, 0); if (d > after && d < before && new Date(C.plan(legStops(L), d, speed(L.road)).end) <= new Date(L.by) - room * HOUR) return new Date(d); } };
    return works(8) || Array.from({ length: 16 }, (_, i) => works(20 - i)).filter(Boolean).sort((a, b) => b - a)[0];
  }
  /** Does the plan meet the time they gave? Offers ways to fix it. */
  function fit(L, next, arriving) {
    const end = new Date(times(L).end), q = `With these stops, you would ${arriving} ${day(end)}.`; if (!L.by) return choose(q + ' Does that work?', [['Yes', () => answer(q, 'That works', next)]], list(L));
    const spare = new Date(L.by) - end, slower = [4, 5, 6, 7, 8, 9].filter(n => L.want.perDay ? n < L.want.perDay : L.road.hours > n), opts = [];
    const tryDay = n => { const w = { ...L.want, perDay: n }, p = C.stopsFor(L.road.miles, L.road.hours, w).map((m, i) => ({ id: 'x' + i, ...m })); return new Date(L.by) - new Date(C.plan([{ id: 'start', start: true, mile: 0 }, ...p, ...L.stops.filter(s => s.sight), { id: 'end', end: true, mile: L.road.miles }], L.depart, speed(L.road)).end); };
    if (spare < 0) { const n = L.want.perDay && [L.want.perDay + 2, L.want.perDay + 4].find(n => n <= 12 && tryDay(n) >= 0); if (n) opts.push([`Drive about ${n} hours a day`, async l => { L.want.perDay = n; delete L.copy; await lay(L); answer(q, l, next); }]); const early = leaveAt(L, 0, L === S.back ? Math.max(Date.now(), +new Date(S.there.end2 || times(S.there).end)) : Date.now(), +new Date(L.depart)); if (early) opts.push(['Leave earlier, ' + day(early), l => { L.depart = early.toISOString(); answer(q, l, next); }]); opts.push(['Keep it. Later is fine', l => answer(q, l, next)]); return choose(`${q} That is ${C.span(spare)} later than you wanted.`, opts, list(L)); }
    if (spare < 6 * HOUR) return choose(`${q} That is right on time, with ${C.span(spare)} to spare.`, [['Looks good', l => answer(q, l, next)]], list(L));
    opts.push(['Get there early', l => answer(q, l, next)]); const late = leaveAt(L, 2, +new Date(L.depart), +new Date(L.by)); if (late) opts.push(['Leave later, ' + day(late), l => { L.depart = late.toISOString(); answer(q, l, next); }]);
    const easy = slower.find(n => tryDay(n) >= HOUR); if (easy) opts.push([`Take it easy, about ${easy} hours of driving a day`, async l => { L.want.perDay = easy; delete L.copy; await lay(L); answer(q, l, next); }]);
    choose(`${q} That leaves ${C.span(spare)} to spare. What would you like to do with it?`, opts, list(L));
  }
  /** Choose from the national list. */
  async function pick(L, next, alive) {
    const q = 'Here is what is near your road. Tap the ones you want.'; show(say1('Looking for sights near your road…')); let all; try { all = await F.loadSights(L.road.route, alive); } catch { if (alive()) choose('The list of sights did not load.', [['Try again', () => go(step)], ['Go on without it', () => answer(q, 'None for now', next)]]); return; } if (!alive()) return; const chosen = new Set(L.sights.map(s => s.name)); let group = 'All', n = 8; const box = el('div'), count = btn('', guard(async () => { const got = all.filter(s => chosen.has(s.name)); L.sights = [...L.sights.filter(s => !all.some(a => a.name === s.name)), ...got.map(s => ({ name: s.name, town: s.town || '', lat: s.lat, lon: s.lon, info: s.info }))]; for (const s of L.sights) s.town ||= await townNear(s.lat, s.lon); L.road = null; answer(q, got.length ? got.map(s => s.name).join(', ') : 'None of these', next); }), 'main wide');
    const paint = () => { const some = all.filter(s => GROUPS[group].test(s.info)), top = some.slice(0, n).sort((a, b) => a.mile - b.mile); count.textContent = chosen.size ? `Use ${chosen.size === 1 ? 'this place' : `these ${chosen.size} places`}` : 'None of these';
      box.replaceChildren(el('div', { className: 'row' }, ...Object.keys(GROUPS).map(g => btn(g, () => { group = g; n = 8; paint(); }, '', { ariaPressed: String(g === group) }))), ...(top.length ? top.map(s => el('div', { className: 'found' }, el('b', { textContent: s.name }), el('div', { className: 'meta', textContent: `${s.info}. ${miles(s.mile)} miles in, ${s.off < 1 ? 'by the road' : `about ${miles(s.off)} miles off the road`}` }), btn(chosen.has(s.name) ? 'Added ✓' : 'Add', () => { if (chosen.has(s.name)) chosen.delete(s.name); else if (chosen.size >= 10) return say('Ten is the most for one trip.', true); else chosen.add(s.name); paint(); }, '', { ariaPressed: String(chosen.has(s.name)), 'aria-label': (chosen.has(s.name) ? 'Take off ' : 'Add ') + s.name }))) : [el('p', { textContent: 'None of these near your road.' })]), some.length > n ? btn('Show more', () => { n += 10; paint(); }, 'wide') : '', count); };
    paint(); show(say1(q), box);
  }
  function mind(L, next, more) {
    const q = 'Which places do you have in mind?', names = el('div'), paint = () => names.replaceChildren(...L.sights.map(s => el('div', { className: 'found' }, el('b', { textContent: s.name }), btn('Take off', () => { L.sights = L.sights.filter(x => x !== s); paint(); }))));
    const input = () => T.placeBox('Type a place', p => { if (!p) return; if (L.sights.length >= 10) return say('Ten is the most for one trip.', true); const { off } = C.along(L.road.route, p.lat, p.lon); if (off > 300) return say(`That is ${miles(off)} miles from your road. Pick something closer.`, true); L.sights.push(p); paint(); hold.replaceChildren(input()); }, () => C.at(L.road.route, L.road.miles / 2)), hold = el('div', {}, input());
    paint(); show(say1(q), names, hold, btn('Done', () => { L.road = null; answer(q, L.sights.map(s => s.name).join(', ') || 'Nothing yet', next); }, 'main wide'), btn('Show me options too', () => { L.road = L.road || null; answer(q, L.sights.map(s => s.name).join(', ') || 'Nothing yet', more); }, 'wide'));
  }
  const perDay = (L, q, next) => choose(q, [...[6, 8, 10].filter(n => n < L.road.hours).map(n => [`About ${n} hours a day`, l => { L.want.perDay = n; answer(q, l, next); }]), ['Drive straight through, taking turns', l => { L.want.perDay = 0; answer(q, l, next); }]]);

  const steps = {
    start: () => place('Where are you starting?', p => S.there.start = p, 'end'),
    end: () => place('Where are you going?', p => S.there.end = p, 'when', () => [S.there.start.lat, S.there.start.lon]),
    when() { const d = new Date(Date.now() + 864e5), q = 'When do you want to leave?'; d.setHours(8, 0, 0, 0); time(q, d, t => { S.there.depart = t.toISOString(); answer(q, day(t), 'by'); }); },
    by() { const q = 'When do you want to get there?'; time(q, new Date(+new Date(S.there.depart) + 2 * 864e5), t => { if (t <= new Date(S.there.depart)) throw Error('That is before you leave.'); S.there.by = t.toISOString(); answer(q, 'By ' + day(t), 'nav'); }, ['No set time', () => { S.there.by = null; answer(q, 'No set time', 'nav'); }]); },
    nav() { const q = 'Which map app do you like for directions?'; choose(q, [['Google Maps', 'google'], ['Apple Maps', 'apple'], ['Waze', 'waze'], ['Something else', 'other']].map(([l, k]) => [l, () => { T.setNav(k); answer(q, l, 'stops'); }])); },
    async stops(alive) { const L = S.there; show(say1('Finding the road…')); L.road = await T.road([L.start, L.end]); if (!alive()) return; before = structuredClone(S); map(L); const q = `It’s ${miles(L.road.miles)} miles, about ${Math.round(L.road.hours)} hours of driving. Do you want to plan stops?`; choose(q, [['Yes', l => answer(q, l, 'how')], ['No', l => { L.want = {}; answer(q, l, L.road.hours > 9 ? 'days' : 'sights'); }]]); },
    how() { const L = S.there, q = 'How often do you want to stop?', next = L.road.hours > 9 ? 'days' : 'suggest', n = el('input', { type: 'number', min: 1, max: 20, inputMode: 'numeric', 'aria-label': 'Number of stops' });
      choose(q, [2, 3, 4, 5].map(h => [`Every ${h} hours`, l => { L.want = { every: h }; answer(q, l, next); }])); now.append(el('p', { textContent: 'Or, if you know how many stops you want:' }), n, btn('Use that many', guard(async () => { const c = Math.round(+n.value); if (!(c >= 1 && c <= 20)) throw Error('Type a number from 1 to 20.'); L.want = { count: c }; answer(q, `${c} stop${c > 1 ? 's' : ''}`, next); }), 'wide')); },
    days: () => perDay(S.there, 'That is a long drive. How much do you want to drive in a day?', 'suggest'),
    async suggest(alive) { const L = S.there; await lay(L, alive); if (!alive()) return; before = structuredClone(S); const q = L.stops.length ? 'Here is a route with stops. You can change any of them later.' : 'Here is your route.'; choose(`${q} ${totals(L)}`, [['Looks good', l => answer(q, l, 'sights')]], list(L)); },
    sights() { const q = 'Is there time for sightseeing or detours?'; choose(q, [['Yes', l => answer(q, l, 'mind')], ['No', l => answer(q, l, 'fit')]]); },
    mind() { const q = 'Do you have places in mind, or do you want to see options?'; choose(q, [['I have places in mind', l => answer(q, l, 'mine')], ['Show me options', l => answer(q, l, 'options')]]); },
    mine: () => mind(S.there, 'updated', 'options'),
    options: alive => pick(S.there, 'updated', alive),
    async updated(alive) { const L = S.there; await lay(L, alive); if (!alive()) return; before = structuredClone(S); if (!L.sights.length) return go('fit'); const q = 'Here is your new map with those places on it.'; choose(`${q} ${totals(L)}`, [['Looks good', l => answer(q, l, 'fit')]], list(L)); },
    fit: () => fit(S.there, 'else', 'get there'),
    else() { const q = 'Anything else to remember for this trip?', t = el('textarea', { rows: 3, maxLength: 2000, 'aria-label': q, value: S.note }); show(say1(q, el('p', { className: 'meta', textContent: 'This is saved as a note only you can see.' })), t, btn('Save it', () => { S.note = t.value.trim(); answer(q, S.note || 'Nothing else', 'round'); }, 'main wide'), btn('Nothing else', () => { S.note = ''; answer(q, 'Nothing else', 'round'); }, 'wide')); },
    round() { const q = 'Is this a round trip?'; choose(q, [['Yes', l => answer(q, l, 'backwhen')], ['No', l => { S.back = null; answer(q, l, 'pictures'); }]]); },
    backwhen() { const q = 'When do you leave to come back?', here = new Date(S.there.end2 || times(S.there).end), base = new Date(Math.max(+here, +new Date(S.there.by || 0)) + 864e5); base.setHours(8, 0, 0, 0); time(q, base, t => { if (t < here) throw Error(`That is before you get there, ${day(here)}.`); S.back = { start: S.there.end, end: S.there.start, stops: [], sights: [], road: null, depart: t.toISOString(), by: null, want: { ...S.there.want } }; answer(q, day(t), 'backby'); }); },
    backby() { const q = 'When do you need to be home?', L = S.back; time(q, new Date(+new Date(L.depart) + 2 * 864e5), t => { if (t <= new Date(L.depart)) throw Error('That is before you leave.'); L.by = t.toISOString(); answer(q, 'By ' + day(t), 'backhow'); }, ['No set time', () => { L.by = null; answer(q, 'No set time', 'backhow'); }]); },
    backhow() { const q = 'Should the way back look the same?', L = S.back; choose(q, [['About the same stops', l => { L.copy = S.there.stops.filter(s => !s.sight && !s.skipped && !s.removed).map(s => ({ name: s.name, town: s.town, lat: s.lat, lon: s.lon, night: !!s.night, ...hushed(s) })); answer(q, l, 'backsuggest'); }], ['Quicker, with fewer stops', l => { L.want = { every: 5, perDay: L.want.perDay ? Math.min(12, L.want.perDay + 3) : 0 }; answer(q, l, 'backsuggest'); }], ['Slower, with time to look around', l => { L.want = { every: Math.min(3, L.want.every || 3), perDay: Math.max(5, (L.want.perDay || 8) - 2) }; answer(q, l, 'backmind'); }]]); },
    async backmind(alive) { const L = S.back; if (!L.road) { show(say1('Finding the road back…')); L.road = await T.road([L.start, L.end]); if (!alive()) return; before = structuredClone(S); map(L); } const q = 'Any sights for the way back?'; choose(q, [['I have places in mind', l => answer(q, l, 'backmine')], ['Show me options', l => answer(q, l, 'backoptions')], ['No', l => answer(q, l, 'backsuggest')]]); },
    backmine: () => mind(S.back, 'backsuggest', 'backoptions'),
    backoptions: alive => pick(S.back, 'backsuggest', alive),
    async backsuggest(alive) { await lay(S.back, alive); if (!alive()) return; before = structuredClone(S); fit(S.back, from ? 'summary' : 'pictures', 'get home'); },
    pictures() { const q = 'Do you want to share pictures?'; choose(q, [['Yes', l => answer(q, l, 'service')], ['Not now', l => { S.album = ''; answer(q, l, 'name'); }]]); },
    service() { const q = 'Where do you keep your pictures?'; choose(q, Object.keys(ALBUMS).map(k => [k, l => { S.service = k; answer(q, l, 'album'); }])); },
    album() { const q = 'Paste your shared album link.', i = el('input', { type: 'text', inputMode: 'url', placeholder: 'https://', 'aria-label': q, value: S.album }), c = el('input', { type: 'checkbox', checked: S.albumShared }); show(say1(q, el('p', { className: 'meta', textContent: ALBUMS[S.service] })), i, el('label', { className: 'check' }, c, 'Show this album to people with the view-only link'), el('p', { className: 'meta', textContent: 'Album photos can carry the exact spot where they were taken.' }), btn('Next', guard(async () => { const v = C.albumLink(i.value); if (!v) throw Error('That link does not look right. It should start with https://'); S.album = v; S.albumShared = c.checked; answer(q, 'Album added', 'name'); }), 'main wide'), btn('I’ll add it later', () => answer(q, 'Later', 'name'), 'wide')); },
    name() { const q = 'What do you want to call this trip?', i = el('input', { type: 'text', maxLength: 60, placeholder: 'Summer road trip', 'aria-label': q, value: S.title }); show(say1(q), i, btn('Next', () => { S.title = i.value.trim() || 'Our trip'; answer(q, S.title, 'summary'); }, 'main wide')); },
    summary() {
      const wx = [], legs = [...(from ? [] : [['Going there', S.there]]), ...(S.back ? [['Coming back', S.back]] : [])], paint = () => wx.forEach(f => f()), body = legs.map(([n, L]) => el('section', {}, legs.length > 1 ? el('h2', { textContent: n }) : '', el('p', { textContent: totals(L) }), list(L, wx)));
      const make = btn(from ? 'Add the way back' : 'Create my trip', guard(async () => { make.disabled = true; make.textContent = 'Saving…'; try { T.done(S, await T.create(S)); } finally { make.disabled = false; make.textContent = from ? 'Add the way back' : 'Create my trip'; } }), 'main wide');
      map(legs[0][1]); show(say1('Here is the whole plan.'), ...body, el('p', { className: 'meta', textContent: 'Times are in this phone’s time zone until the trip is made. Forecasts reach about 6 days out.' }), make); const soon = legs.flatMap(([, L]) => { const t = times(L); return legStops(L).filter(s => new Date(t[s.id]) - Date.now() < 6.5 * 864e5); }); if (soon.length) { paint(); W.update(soon, paint); }
    }
  };
  go(from ? 'backwhen' : 'start');
}
