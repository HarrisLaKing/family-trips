import cfg from './config.js';
import store from './store.js';
import * as C from './core.js';
import { suggest, townNear, drive, placesAt } from './places.js';
import * as W from './weather.js';
import * as F from './finder.js';
import { interview, speed, hushed, draft as talked, stopAt } from './interview.js';
import { tryout } from './tryout.js';
import { record, canRecord } from './recap.js';
import { squeeze, warm, isFilm, MOST } from './film.js';

const $ = i => document.getElementById(i);
const el = (t, p = {}, ...k) => { const n = document.createElement(t); for (const [a, v] of Object.entries(p)) a.includes('-') || a === 'for' ? n.setAttribute(a, v) : n[a] = v; n.append(...k.filter(x => x != null && x !== false)); return n; };
const btn = (text, onclick, className = '', more = {}) => el('button', { type: 'button', textContent: text, onclick, className, ...more });
let sayTimer; const say = (t, bad) => { clearTimeout(sayTimer); $('status').hidden = !t; $('status').textContent = t; $('status').className = bad ? 'bad' : ''; if (t && !bad) sayTimer = setTimeout(() => $('status').hidden = true, 6000); };
const year = t => new Date(t).getFullYear() !== new Date().getFullYear() && { year: 'numeric' };
const when = t => new Date(t).toLocaleString([], { weekday: 'short', month: 'short', day: 'numeric', ...year(t), hour: 'numeric', minute: '2-digit' });
const clock = (t, tz) => new Date(t).toLocaleString([], { weekday: 'short', month: 'short', day: 'numeric', ...year(t), hour: 'numeric', minute: '2-digit', timeZone: tz, timeZoneName: 'short' });
const out = (href, textContent, className = '') => el('a', { href, textContent, className, target: '_blank', rel: 'noopener noreferrer' });
const here = (wait = 20000) => new Promise((ok, no) => navigator.geolocation ? navigator.geolocation.getCurrentPosition(g => ok({ lat: g.coords.latitude, lon: g.coords.longitude }), e => no(Error(e.code === 1 ? 'Location is turned off for this page. Allow it in your browser settings.' : 'Could not find where you are. Try again outside.')), { enableHighAccuracy: true, timeout: wait, maximumAge: 5000 }) : no(Error('This phone does not share its location.')));
const guard = f => async (...a) => { try { await f(...a); } catch (e) { say(e.message === 'offline' ? 'No signal right now. Try again in a bit.' : e.message || 'That did not save. Try again.', true); } };

/* ---- a box that suggests places as you type ---- */
let boxes = 0;
function placeBox(label, onpick, near, value = '') {
  const id = 'place' + ++boxes, input = el('input', { id, type: 'text', autocomplete: 'off', value, placeholder: 'Town, address or place' }), hits = el('div', { className: 'hits', 'aria-live': 'polite' }); let timer, ctl;
  input.oninput = () => {
    onpick(null); clearTimeout(timer); ctl?.abort(); hits.replaceChildren(); const q = input.value.trim(); if (q.length < 3) return;
    timer = setTimeout(async () => { ctl = new AbortController(); const mine = ctl, stop = setTimeout(() => mine.abort('slow'), 12000);
      try { const list = await suggest(q, near && near(), mine.signal); if (mine !== ctl) return;
        hits.replaceChildren(...(list.length ? list.map(p => btn(p.name, () => { input.value = p.name; hits.replaceChildren(); onpick(p); })) : [el('p', { className: 'meta', textContent: 'Nothing found. Try the town and state.' })]));
      } catch { if (mine === ctl && (!mine.signal.aborted || mine.signal.reason === 'slow')) hits.replaceChildren(el('p', { className: 'meta', textContent: 'Suggestions need signal. Try again in a moment.' })); } finally { clearTimeout(stop); } }, 450);
  };
  return el('div', {}, el('label', { for: id, textContent: label }), input, hits);
}

/* ---- map ---- */
let map, lineLayer, rainLayer, pins, shown = '', picking = null;
function drawMap(line, stops) {
  $('mapbox').hidden = false; if (!window.L) return;
  if (!map) { map = L.map('map'); L.tileLayer(cfg.tiles, { maxZoom: 18, attribution: cfg.credit, crossOrigin: 'anonymous' }).addTo(map); lineLayer = L.layerGroup().addTo(map); rainLayer = L.layerGroup().addTo(map); map.on('click', e => { const f = picking; if (!f) return; picking = null; pins.addTo(map); fnd?.layer?.addTo(map); f({ lat: e.latlng.lat, lon: e.latlng.lng }); }); pins = L.layerGroup().addTo(map); }
  map.invalidateSize(); const pts = line.map(p => [p[0], p[1]]), sig = [pts.length, pts[0], pts[pts.length >> 1], pts.at(-1)] + '';
  if (sig !== shown) { shown = sig; lineLayer.clearLayers(); rainLayer.clearLayers(); L.polyline(pts, { color: '#222', weight: 5, interactive: false }).addTo(lineLayer); map.fitBounds(pts, { padding: [24, 24] }); }
  if (pins.getLayers().some(l => l.isPopupOpen())) return; pins.clearLayers();
  for (const s of stops) L.marker([s.lat, s.lon], { title: s.title, alt: s.title, icon: L.divIcon({ className: '', html: `<div class="pin ${s.done ? 'done' : ''}">${s.mark}</div>`, iconSize: [34, 34], iconAnchor: [17, 17] }) }).bindPopup(() => el('div', {}, el('b', { textContent: s.title }), s.sub ? el('div', { textContent: s.sub }) : null, s.info ? el('div', { textContent: s.info }) : null, ...(cur?.role === 'edit' ? navLinks(s) : [out(gmap(s), 'Open in Google Maps')]).map(a => el('div', {}, a)))).addTo(pins);
}
function stopPick() { if (!picking) return; picking = null; pins?.addTo(map); fnd?.layer?.addTo(map); }
/** The next tap on the map picks a spot. The dots hide until then, so none of them catches the tap. */
function pickSpot(f) { picking = f; if (!map) return; map.closePopup(); pins.remove(); fnd?.layer?.remove(); }
const gmap = s => `https://www.google.com/maps/search/?api=1&query=${s.lat},${s.lon}`;
const waze = s => `https://waze.com/ul?ll=${s.lat},${s.lon}&navigate=yes`;
const apple = s => `https://maps.apple.com/?daddr=${s.lat},${s.lon}&dirflg=d`, onApple = /iPhone|iPad|Macintosh/.test(navigator.userAgent);
const gdir = s => `https://www.google.com/maps/dir/?api=1&destination=${s.lat},${s.lon}`;
/** Links to the map apps, the one they like first. Apple Maps shows on Apple phones, or when they chose it. */
function navLinks(s, className = '') {
  const like = localStorage['family-trips-nav'] || '', all = [['waze', className ? 'Waze' : 'Go with Waze', waze(s)], ['google', className ? 'Google Maps' : 'Open in Google Maps', className ? gdir(s) : gmap(s)]];
  if (onApple || like === 'apple') all.push(['apple', className ? 'Apple Maps' : 'Open in Apple Maps', apple(s)]); if (like === 'other' && /Android/.test(navigator.userAgent)) all.push(['other', 'My map app', `geo:${s.lat},${s.lon}?q=${s.lat},${s.lon}`]);
  return all.sort((a, b) => (b[0] === like) - (a[0] === like)).map(([k, text, href]) => { const a = out(href, text, className); a.addEventListener('click', () => { localStorage['family-trips-nav'] = k; }); return a; });
}
/** One button that opens the map app they used last. Google Maps until they pick another. */
function directions(s) { const like = localStorage['family-trips-nav'], [app, href] = like === 'waze' ? ['Waze', waze(s)] : like === 'apple' ? ['Apple Maps', apple(s)] : ['Google Maps', gdir(s)]; return el('a', { className: 'btn', href, target: '_blank', rel: 'noopener noreferrer', textContent: 'Directions', title: 'Opens ' + app, 'aria-label': `Directions to ${s.name}, opens ${app}` }); }
const marks = stops => { let n = 0; return Object.fromEntries(stops.map(s => [s.id, s.start ? 'A' : s.end ? 'B' : s.pass ? '•' : String(++n)])); };

/* ---- start a trip ---- */
async function road(points) { let d; try { d = await drive(points); } catch (e) { throw Error(e.message === 'no road' || /400/.test(e.message) ? 'There is no road between those places.' : 'The route service did not answer. Check your signal and try again.'); } return { route: C.thin(d.line, d.miles), miles: d.miles, hours: d.hours }; }
const stopFrom = (p, extra = {}) => ({ id: C.uid(), kind: 'stop', name: p.name, town: p.town || '', lat: p.lat, lon: p.lon, ...extra });
/** One leg as a saved trip. */
const pack = (L, title, S, first) => [{ title, depart: L.depart, miles: L.road.miles, mph: speed(L.road), route: L.road.route, routePublic: C.publicRoute(L.road.route) },
  [stopFrom(L.start, { start: true, mile: 0, ...(L.start.share && { share: L.start.share }) }), ...L.stops, stopFrom(L.end, { end: true, mile: L.road.miles, ...(L.end.share && { share: L.end.share }) }), { id: 'settings', kind: 'settings', title, album: S.album, albumShared: S.albumShared, ...(L.by && { arriveBy: L.by }) }, ...(first && S.note ? [{ id: C.uid(), kind: 'note', text: S.note, at: new Date().toISOString(), hide: true }] : [])]];
/** Save a leg once, even when a dropped signal means they tap Create again. */
const saver = () => { const got = new Map(); return async (L, title, S, first) => { const k = JSON.stringify([L, title, S.album, S.albumShared, first && S.note]); if (!got.has(k)) got.set(k, await store.create(...pack(L, title, S, first))); return got.get(k); }; };
/** Point two trips at each other, so one link opens both ways. */
const join = async (there, back) => { await store.put(there.edit, [{ id: 'settings', kind: 'settings', other: { ...back, dir: 'back' } }]); await store.put(back.edit, [{ id: 'settings', kind: 'settings', other: { ...there, dir: 'there' } }]); };
const tools4 = extra => ({ el, btn, say, guard, placeBox, drawMap, stopFrom, road, setNav: k => localStorage['family-trips-nav'] = k, cancel: () => route(), ...extra });
/** Shown once a trip is made: which link is theirs and which one to share. */
function links(made, title) {
  const to = t => location.href.split('#')[0] + '#t=' + t, card = (head, about, url, what, cls) => el('div', { className: 'box' }, el('h2', { textContent: head }), el('p', { textContent: about }), el('p', { className: 'url', textContent: url }), btn(what === 'Your' ? 'Send or copy my link' : 'Send or copy the family link', share(url, what), cls + ' wide'));
  $('below').replaceChildren(); $('mapbox').hidden = true; document.title = title; scrollTo(0, 0);
  $('app').replaceChildren(el('h1', { textContent: title + ' is ready' }), card('Your link', 'Keep this one. Anyone with it can change the trip, so only share it with people going with you.', to(`${made.edit}&v=${made.view}`), 'Your', 'main'),
    card('The link for everyone else', 'They can look but not change anything, and they never see your planned times.', to(made.view), 'View-only', ''), store.shared ? '' : el('p', { className: 'meta', textContent: 'This trip is saved on this phone only, so the links will not open on other phones.' }), btn('Open my trip', () => { location.hash = `t=${made.edit}&v=${made.view}`; }, 'main wide'));
}
const share = (url, what) => guard(async () => { if (navigator.share) { try { await navigator.share({ title: document.title, url }); } catch (e) { if (e.name !== 'AbortError') throw e; } } else { try { await navigator.clipboard.writeText(url); say(what + ' link copied.'); } catch { say('Copy this link: ' + url); } } });
async function home() {
  const app = $('app'), below = $('below'), draft = { start: null, end: null, stops: null, road: null }; $('mapbox').hidden = true;
  const mine = await store.mine().catch(() => []), tomorrow = new Date(Date.now() + 864e5); tomorrow.setHours(8, 0, 0, 0);
  const local = d => new Date(d - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 16);
  const title = el('input', { id: 'title', type: 'text', maxLength: 80, placeholder: 'Summer road trip' }), depart = el('input', { id: 'depart', type: 'datetime-local', value: local(tomorrow) });
  const kept = (() => { try { return JSON.parse(localStorage['family-trips-form']) || {}; } catch { return {}; } })(), keep = () => { localStorage['family-trips-form'] = JSON.stringify({ start: draft.start, end: draft.end, title: title.value, depart: depart.value }); }; draft.start = kept.start || null; draft.end = kept.end || null; title.value = kept.title || ''; if (kept.depart && !C.past(kept.depart)) depart.value = kept.depart; title.onchange = depart.onchange = keep;
  const tidy = history.state?.talk == null ? null : new Promise(ok => { addEventListener('popstate', ok, { once: true }); setTimeout(ok, 700); history.go(-(history.state.talk + 1)); });   // steps left over from a chat that was reloaded
  const go = btn('Plan my route', guard(async () => {
    if (!draft.start || !draft.end) throw Error('Pick your start and end from the suggestions first.');
    go.disabled = true; go.textContent = 'Finding the road…';
    try { draft.road = await road([draft.start, draft.end]); draft.stops = []; say('Looking for towns along the way…');
      for (const m of C.breaks(draft.road.miles, draft.road.hours, cfg.driveHours)) { const s = await stopAt(draft.road.route, m); draft.stops.push(stopFrom(s, { mile: s.mile, ...(s.info && { info: s.info }) })); }
      say(''); review(); $('review').scrollIntoView({ block: 'start' });
    } finally { go.disabled = false; go.textContent = 'Plan my route'; } }), 'main wide');
  const form = el('div', { id: 'form', hidden: true },
    placeBox('Where are you starting?', p => { draft.start = p; keep(); reset(); }, null, draft.start?.name), placeBox('Where are you going?', p => { draft.end = p; keep(); reset(); }, null, draft.end?.name),
    el('label', { for: 'title', textContent: 'Name your trip' }), title, el('label', { for: 'depart', textContent: 'When do you leave?' }), depart, go);
  const yours = mine.length ? el('div', { className: 'box' }, el('b', { textContent: 'Your trips' }), ...mine.map(m => el('div', {}, el('a', { href: '#t=' + m.edit + (m.view ? '&v=' + m.view : ''), textContent: m.title })))) : '';
  const half = talked.load(), chat = async saved => { await tidy; const once = saver(); below.replaceChildren(); $('mapbox').hidden = true; interview(app, tools4({
    create: async S => { const there = await once(S.there, S.title, S, true); if (S.back) await join(there, await once(S.back, S.title + ', coming back', S)); return there; }, done: (S, made) => links(made, S.title) }), null, saved); }, talk = btn('Answer a few questions', () => { if (half) talked.clear(); chat(); }, half ? 'wide' : 'main wide');
  const more = half?.past?.length ? el('div', { className: 'box' }, el('b', { textContent: 'You have a plan started' }), el('p', { textContent: [half.S.there.start?.name, half.S.there.end?.name].filter(Boolean).join(' to ') }), btn('Pick up where you left off', () => chat(half), 'main wide'), btn('Clear it', () => { talked.clear(); home(); }, 'wide')) : '';
  app.replaceChildren(el('h1', { textContent: 'Plan a family trip' }), el('p', { textContent: 'We will draw the road and suggest where to stop. How would you like to start?' }), more, yours, talk, el('p', { className: 'meta', textContent: 'A quick chat, a few minutes. It covers stops, sights and the way back.' }), btn('Fill it out myself', () => { form.hidden = !form.hidden; if (!form.hidden) form.querySelector('input').focus(); }, 'wide'), form);
  below.replaceChildren();
  function reset() { if (draft.road) { draft.road = draft.stops = null; $('mapbox').hidden = true; below.replaceChildren(); } }
  const album = el('input', { id: 'album', type: 'text', inputMode: 'url', placeholder: 'https://' }), share = el('input', { id: 'albumshare', type: 'checkbox' });
  function review() {
    const r = draft.road, near = () => C.at(r.route, r.miles / 2), list = draft.stops.sort((a, b) => a.mile - b.mile), adder = el('div');
    const put = p => { const { mile, off } = C.along(r.route, p.lat, p.lon); if (off > 100) throw Error(`That is ${Math.round(off)} miles from your road, so it was not used.`); return mile; };
    const row = s => { const edit = el('div'); return el('div', { className: 'stop' }, el('div', { className: 'dot', textContent: list.indexOf(s) + 1 }), el('div', {}, el('b', { textContent: s.name }), el('div', { className: 'meta', textContent: `About ${Math.round(s.mile).toLocaleString()} miles in${s.night ? '. Staying the night.' : ''}` }),
      el('div', { className: 'row' }, btn('Change', () => { edit.replaceChildren(placeBox('Stop here instead', guard(async p => { if (p) { Object.assign(s, { ...p, mile: put(p), added: true }); review(); } }), () => [s.lat, s.lon])); edit.querySelector('input').focus(); }),
        btn(s.night ? 'Staying the night ✓' : 'Stay the night', () => { s.night = !s.night; review(); }, '', { ariaPressed: String(!!s.night) }), btn('Remove', () => { draft.stops = list.filter(x => x !== s); review(); })), edit)); };
    const make = btn('Create my trip', guard(async () => {
      const link = C.albumLink(album.value); if (link === null) throw Error('That album link does not look right. It should start with https://');
      const leave = new Date(depart.value); if (isNaN(leave)) throw Error('Pick the day and time you leave.'); if (C.past(leave)) throw Error(when(leave) + ' has already passed. Check the day and the year.');
      make.disabled = true; try {
        let final = r; if (list.some(s => C.along(r.route, s.lat, s.lon).off > 2)) { final = await road([draft.start, ...list, draft.end]); for (const s of list) s.mile = C.along(final.route, s.lat, s.lon).mile; }
        const trip = { title: title.value.trim() || 'Our trip', depart: leave.toISOString(), miles: final.miles, mph: Math.max(20, Math.min(70, final.miles / final.hours)), route: final.route, routePublic: C.publicRoute(final.route) };
        const items = [stopFrom(draft.start, { start: true, mile: 0 }), ...list, stopFrom(draft.end, { end: true, mile: final.miles }), { id: 'settings', kind: 'settings', title: trip.title, album: link, albumShared: share.checked }];
        const made = await store.create(trip, items); localStorage.removeItem('family-trips-form'); links(made, trip.title);
      } finally { make.disabled = false; } }), 'main wide');
    drawMap(r.route, [{ ...draft.start, mark: 'A', title: draft.start.name }, ...list.map((s, i) => ({ ...s, mark: i + 1, title: s.name })), { ...draft.end, mark: 'B', title: draft.end.name }]);
    below.replaceChildren(el('section', { id: 'review' }, el('h2', { textContent: 'Your road and stops' }), el('p', { textContent: `${Math.round(r.miles).toLocaleString()} miles, about ${Math.round(r.hours)} hours of driving. ${list.length ? 'Keep these stops, or change them.' : 'No stops suggested. Add one if you like.'}` }), ...list.map(row),
      btn('Add a stop', () => { adder.replaceChildren(placeBox('Where do you want to stop?', guard(async p => { if (p) { draft.stops.push(stopFrom(p, { mile: put(p), added: true })); review(); } }), near)); adder.querySelector('input').focus(); }, 'wide'), adder,
      el('h2', { textContent: 'Photo album (optional)' }), el('label', { for: 'album', textContent: 'Paste a shared album link' }), album, el('p', { className: 'meta', textContent: 'Google Photos, iPhone or any other album. Your full-size photos and videos stay there.' }),
      el('label', { className: 'check' }, share, 'Show this album to people with the view-only link'), el('p', { className: 'meta', textContent: 'Album photos can carry the exact spot where they were taken.' }), make));
  }
}

/* ---- a trip ---- */
let tok = '', viewTok = '', cur = null; const pics = new Map(), openNote = new Set(), drafts = new Map();   // half-typed notes survive a redraw
const save = (patches, msg) => guard(async () => { await store.put(tok, patches); await refresh(); if (msg) say(msg); })();
/** Redrawn in the browser, so nothing hidden in the original file (like where it was taken) comes along. */
async function shrink(file) {
  if (!file.type.startsWith('image/')) throw Error('Only pictures and videos can go on a stop.');
  let bmp; try { bmp = await createImageBitmap(file, { imageOrientation: 'from-image' }); } catch { throw Error('This phone could not open that picture. Try a JPEG or a screenshot of it.'); }
  for (const size of [1000, 700, 480]) { const k = Math.min(1, size / Math.max(bmp.width, bmp.height)), c = el('canvas', { width: Math.max(1, Math.round(bmp.width * k)), height: Math.max(1, Math.round(bmp.height * k)) }); c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height); const out = c.toDataURL('image/jpeg', .75); if (out.length < 600000) return out; }
  throw Error('That picture is too big.');
}
/** Put any number of pictures and videos on a stop, one after another. One that will not open does not stop the rest. */
let inLine = Promise.resolve();
let adding = 0, report = '';   // what the last batch said, so "sent" adds to it and does not cover it
const addMedia = (files, stop, t, after) => inLine = inLine.then(async () => { adding++; report = ''; try {
  const all = [...files], bad = []; let done = 0, films = 0, silent = 0, cut = 0; const nth = i => all.length > 1 ? ` ${i + 1} of ${all.length}` : '';
  for (const [i, f] of all.entries()) try {
    const item = { id: C.uid(), kind: 'photo', stop, at: new Date().toISOString() }; let image;
    if (isFilm(f)) { let was = 0; say(`Getting video${nth(i)} ready…`); const v = await squeeze(f, left => { if (left !== was) { was = left; say(!left ? 'Tap the page to keep getting the video ready.' : `Getting video${nth(i)} ready, ${left} ${left === 1 ? 'second' : 'seconds'} left. Keep this page open.`); } }); image = v.poster; await store.addPhoto(t, { ...item, clip: C.uid(), secs: v.secs }, image, v.blob); films++; if (v.silent) silent++; if (v.cut) cut++; }
    else { say(`Adding picture${nth(i)}…`); image = await shrink(f); await store.addPhoto(t, item, image); } pics.set(item.id, image); done++;
  } catch (e) { bad.push(e.message === 'This link can only look.' ? e.message : `${f.name}: ${e.message || 'did not save.'}`); }
  await after().catch(() => {}); const text = [done && (all.length === 1 ? (films ? 'Video added.' : 'Picture added.') : `${done} added.`), cut && `Only the first ${MOST} seconds of ${cut === 1 ? 'a long video' : cut + ' long videos'} went on.`, silent && `${silent === 1 ? 'A video has' : silent + ' videos have'} no sound.`, films && store.shared && 'Videos send in the background, so keep this page open a bit.', bad.length && `${bad.length} did not go on. ${bad.slice(0, 2).join(' ')}`].filter(Boolean).join(' '); report = bad.length ? text : ''; say(text, !!bad.length);
} finally { adding--; } });
/** The button and the file box for a stop. */
const mediaBox = (s, t, after) => { const file = el('input', { type: 'file', accept: 'image/*,video/*', multiple: true, hidden: true, 'aria-label': 'Add pictures or videos to ' + s.name }); file.onchange = () => { const f = [...file.files]; file.value = ''; if (f.some(isFilm)) warm(); if (f.length) addMedia(f, s.id, t, after); }; return [btn('Add pictures or videos', () => file.click()), file]; };
const hider = (i, what) => btn(i.hide ? 'Hidden. Show to family' : 'Hide from family', () => save([{ id: i.id, hide: !i.hide }], what + (i.hide ? ' is back on the family page.' : ' hidden from the family page.')), '', { ariaPressed: String(!!i.hide) });
const SHARES = { hide: ['Nothing', 'Family can’t see this stop, or its notes and pictures.'], town: ['Town', 'Family sees the town, not the exact spot.'], exact: ['Exact spot', 'Family sees this stop’s name and exact spot.'] };
/** What the family page gets for one stop. */
function sharing(s) {
  const now = C.shares(s); return el('div', { className: 'sharing', role: 'group', 'aria-label': 'What family sees for ' + s.name }, el('div', { className: 'meta', textContent: 'Family sees:' }), el('div', { className: 'row' }, ...Object.entries(SHARES).map(([k, [label, about]]) => btn(label, () => save([{ id: s.id, share: k }], about), '', { ariaPressed: String(k === now) }))),
    s.added && !s.arrived && !s.share ? el('div', { className: 'meta', textContent: 'The town shows once you mark that you’re here.' }) : null);
}
function pictures(list, own, from = tok) {
  return list.length ? el('div', { className: 'pics' }, ...list.map(p => { const img = el('img', { alt: 'Trip picture, ' + when(p.at), loading: 'lazy' }); if (pics.has(p.id)) img.src = pics.get(p.id); else store.photo(from, p.id).then(d => { if (d) { pics.set(p.id, d); img.src = d; } else img.alt = 'Picture not loaded yet'; }).catch(() => {});
    const what = p.clip ? 'Video' : 'Picture', box = el('figure', {}, img, p.clip && btn('▶ Play', guard(async e => { const b = e.currentTarget; b.disabled = true; b.textContent = 'Loading…'; try { const c = await store.clip(from, p.id); if (!c) throw Error('This video is not here yet.'); const v = el('video', { src: c.blob ? URL.createObjectURL(c.blob) : c.url, controls: true, playsInline: true, autoplay: true }); v.onerror = () => say('This phone could not play that video.', true); img.replaceWith(v); b.remove(); box.className = 'big'; } catch (x) { b.disabled = false; b.textContent = '▶ Play'; throw x.message === 'Still uploading.' ? Error('This video is still being sent. Try again in a bit.') : x; } }), 'play'), own && hider(p, what), own && btn('Remove', () => save([{ id: p.id, removed: true }], what + ' removed.'))); return box; })) : null;
}
const notes = (list, own) => list.map(n => el('div', { className: 'note' }, n.text, el('div', { className: 'meta', textContent: when(n.at) }), own && el('div', { className: 'row' }, hider(n, 'Note'), btn('Remove', () => save([{ id: n.id, removed: true }], 'Note removed.')))));
const byTime = (a, b) => a.at < b.at ? -1 : 1;
/** The plan is frozen the first time something real happens, so it can be compared with later. */
function freeze(stops, trip) { if (stops.some(s => s.planned)) return []; const p = C.plan(stops, trip.depart, trip.mph); return stops.map(s => ({ id: s.id, planned: p[s.id] })); }
/* ---- weather: each line on the page is filled in place, so a slow forecast never redraws a half-typed note ---- */
const SOON = 6.5 * 864e5; let wx = [], times = [];
function weather() {
  if (!cur) return; for (const x of times) x.node.textContent = clock(x.t, cur.role === 'edit' ? W.zone(x.stop) : undefined) + (x.extra || ''); const near = wx.filter(w => !w.time || new Date(w.time) - Date.now() < SOON), own = cur.role === 'edit', name = s => own ? s.name : s.name || s.town;
  for (const w of wx) { const now = !w.time || new Date(w.time) <= new Date(); w.node.textContent = near.includes(w) ? (now ? 'Weather now: ' : 'Weather then: ') + W.line(w.stop, w.time) : ''; }
  if ($('wxlater')) $('wxlater').hidden = near.length === wx.length;
  const box = $('alerts'); if (box) { const list = W.alerts(near.map(w => w.stop), name); box.hidden = !list.length; box.replaceChildren(el('b', { textContent: 'Weather warnings now' }), ...list.map(([ev, ends, at]) => el('p', { textContent: `${ev} until ${when(ends)}: ${at.join('; ')}` })), el('a', { href: 'https://www.weather.gov', target: '_blank', rel: 'noopener noreferrer', textContent: 'Read more at weather.gov' })); }
  drawRain(); W.update(near.map(w => w.stop), weather);
}
/** Blue where rain is 40% or more likely around the time they get there. */
function drawRain() {
  const note = $('rainnote'); if (!rainLayer || !cur || cur.role !== 'edit') return; rainLayer.clearLayers(); const list = wx.filter(w => w.time).sort((a, b) => a.stop.mile - b.stop.mile), wet = w => W.rain(w.stop, w.time) >= 40; let any = false;
  for (let i = 1; i < list.length; i++) { const a = list[i - 1], b = list[i], mid = (a.stop.mile + b.stop.mile) / 2; for (const [on, f, t] of [[wet(a), a.stop.mile, mid], [wet(b), mid, b.stop.mile]]) if (on) { any = true; L.polyline(cur.trip.route.filter(p => p[2] >= f - 1 && p[2] <= t + 1).map(p => [p[0], p[1]]), { color: '#0b4f8a', weight: 11, opacity: .75, interactive: false }).addTo(rainLayer); } }
  if (note) note.hidden = !any;
}
/* ---- gas, food and rest stops: edit link only, and kept outside #below so a redraw doesn't close it ---- */
let fnd = null; const about = n => n < 10 ? n.toFixed(1) : Math.round(n).toLocaleString();
function endFinder() { if (fnd?.watch != null) navigator.geolocation.clearWatch(fnd.watch); fnd?.layer?.remove(); fnd?.dot?.remove(); fnd = null; if (picking) { picking = null; pins?.addTo(map); } $('find').hidden = true; $('find').replaceChildren(); }
function startFinder() {
  if (fnd) return paintFinder(); const f = fnd = { miles: cur.trip.miles, all: [], on: Object.fromEntries([...(localStorage['family-trips-kinds'] ?? 'rg')].map(k => [k, true])), ahead: true, more: {}, here: null, watch: null, state: '', msg: el('p', { className: 'meta' }), list: el('div') };
  f.sights = F.sights(cur.trip.route, cur.items); f.kinds = Object.entries(F.KINDS);
  const toggles = f.kinds.map(([k, [name, color]]) => { const b = btn(name, () => { f.on[k] = !f.on[k]; if (f.failed) f.asked = f.failed = false; localStorage['family-trips-kinds'] = Object.keys(f.on).filter(x => f.on[x]).join(''); b.setAttribute('aria-pressed', String(!!f.on[k])); paintFinder(); }, '', { 'aria-pressed': String(!!f.on[k]) }); const i = el('i', { className: 'swatch' }); i.style.background = color; b.prepend(i); return b; });
  const where = btn('Show where we are', () => {
    if (f.watch != null) { navigator.geolocation.clearWatch(f.watch); f.watch = f.here = null; f.dot?.remove(); f.dot = null; where.textContent = 'Show where we are'; return paintFinder(); }
    if (!navigator.geolocation) return say('This phone does not share its location.', true); where.textContent = 'Finding where you are…';
    f.watch = navigator.geolocation.watchPosition(g => { const p = [g.coords.latitude, g.coords.longitude]; if (f !== fnd) return; where.textContent = 'Stop showing where we are'; if (map) { if (f.dot) f.dot.setLatLng(p); else { f.dot = L.circleMarker(p, { radius: 10, color: '#fff', weight: 4, fillColor: '#1a66d9', fillOpacity: 1 }).bindPopup('You are here').addTo(map); map.setView(p, 11); } } if (f.here && C.dist(f.here, p) < .5) return; f.here = p; paintFinder(); },
      e => { if (f !== fnd || f.here && e.code !== 1) return; navigator.geolocation.clearWatch(f.watch); f.watch = f.here = null; where.textContent = 'Show where we are'; say(e.code === 1 ? 'Location is turned off for this page. Allow it in your browser settings.' : 'Could not find where you are. Try again outside.', true); paintFinder(); }, { enableHighAccuracy: true, timeout: 30000, maximumAge: 30000 });
  });
  const ahead = el('input', { type: 'checkbox', checked: true, onchange: () => { f.ahead = ahead.checked; paintFinder(); } });
  f.box = el('details', { ontoggle: () => f.box.open ? loadFinder() : paintFinder() }, el('summary', { textContent: 'Find gas, food, rest stops and sights' }), el('div', { className: 'row' }, ...toggles), el('div', { className: 'row' }, where, btn('Show whole route', () => map?.fitBounds(cur.trip.route.map(p => [p[0], p[1]]), { padding: [24, 24] }))), el('label', { className: 'check' }, ahead, 'Only what is ahead of us'), f.msg, f.list);
  $('find').replaceChildren(f.box); $('find').hidden = false;
}
/** Their spot, unless it came from one tap more than 10 minutes ago. */
const spotNow = () => fnd?.here && (fnd.watch != null || Date.now() - fnd.hereAt < 6e5) ? fnd.here : null;
/** One tap on the Next stop card: the nearest restrooms or gas ahead, in big rows. */
async function quick(kind) {
  if (fnd.quick === kind) { fnd.quick = ''; return paintQuick(); } const f = fnd; f.quick = kind; f.finding = true; paintQuick(); loadFinder();
  if (f.watch == null) try { const p = await here(); if (f !== fnd) return; f.here = [p.lat, p.lon]; f.hereAt = Date.now(); } catch { /* count from the last place they marked */ }
  f.finding = false; if (f === fnd) { paintFinder(); if (f.state === 'failed') loadFinder(); }
}
function paintQuick() {
  const f = fnd, box = $('near'); if (!f || !box) return; for (const b of document.querySelectorAll('[data-quick]')) b.setAttribute('aria-pressed', String(b.dataset.quick === f.quick)); if (!f.quick) return box.replaceChildren();
  const from = fromMile(), rest = f.quick === 'r', fits = p => rest ? p.k === 'g' || p.k === 'r' && F.restrooms(p.info) : p.k === 'g', cost = p => p.mile - from.mile + p.off * 2, list = f.finding ? [] : f.all.filter(p => fits(p) && p.mile >= from.mile - .3 && p.side >= 0 && p.off < 5).sort((a, b) => cost(a) - cost(b)).slice(0, 3);
  box.replaceChildren(el('div', { className: 'box' }, el('b', { textContent: rest ? 'Nearest restrooms ahead' : 'Nearest gas ahead' }), ...(list.length ? list.map(p => placeRow(p, from, rest ? p.k === 'r' ? 'Rest stop with restrooms' : 'Gas station. Most have a restroom.' : '')) : [el('p', { textContent: f.finding || f.state === 'loading' ? 'Looking…' : f.state === 'failed' ? 'The list needs signal the first time. Try again in a bit.' : 'None found ahead on this road.' })]),
    el('p', { className: 'meta', textContent: spotNow() ? from.off > 10 ? `You are about ${about(from.off)} miles off the planned road, so these are the nearest on it.` : 'Miles count from where you are.' : `Miles count from ${from.name}. Turn on location for closer ones.` }), btn('Close', () => { f.quick = ''; paintQuick(); }, 'wide')));
}
function placeRow(p, from, note = '') {
  const gap = p.mile - from.mile, adding = btn('Add as a stop', guard(async () => { adding.disabled = true; try { await add({ lat: p.lat, lon: p.lon, town: await townNear(p.lat, p.lon), info: p.info }, p.name); } finally { adding.disabled = false; } }));
  return el('div', { className: 'found' }, el('b', { textContent: p.name }), el('div', { textContent: `${Math.abs(gap) < .3 ? 'Right here' : `${about(Math.abs(gap))} miles ${gap < 0 ? 'back' : 'ahead'}`}${p.k === 'r' ? '' : p.off < .3 ? ', by the road' : `, about ${about(p.off)} off the road`}` }), note ? el('div', { textContent: note }) : p.k === 'r' ? el('div', { textContent: p.side > 0 ? 'On your side of the highway' : p.side < 0 ? 'On the other side of the highway' : 'Check which side it is on' }) : null, p.info && !note ? el('div', { className: 'meta', textContent: p.info }) : null,
    el('div', { className: 'row' }, directions(p), adding));
}
const fromMile = () => { const r = cur.trip.route, last = Object.values(cur.items).filter(i => i.kind === 'stop' && i.arrived && !i.removed).sort((a, b) => a.arrived < b.arrived ? -1 : 1).pop(), m = lastMark(), late = m && (!last || m.at > last.arrived), base = late ? m.mile : last ? last.mile : 0; const spot = spotNow(); if (!spot) return { mile: base, off: 0, name: late ? 'the last spot you marked' : last ? last.name : 'your start' };
  const rest = r.filter(p => p[2] >= base - 5), a = rest.length > 1 ? C.along(rest, ...spot) : null; return a && a.off < 10 ? a : C.along(r, ...spot); };
async function loadFinder() {
  const f = fnd; if (f.state === 'loading' || f.state === 'done') return paintFinder(); f.state = 'loading'; f.all = []; f.part = ''; paintFinder(); let shownAt = 0;
  try { const { missed } = await F.load(cur.trip.route, fromMile().mile, (all, n, total) => { if (f !== fnd) return; f.all = all; f.part = ` ${Math.round(n / total * 100)}%`; if (Date.now() - shownAt > 400) { shownAt = Date.now(); paintFinder(); } }, () => f === fnd); f.state = missed ? 'part' : 'done'; } catch { f.state = 'failed'; }
  if (f === fnd) paintFinder();
}
function paintFinder() {
  const f = fnd; if (!f || !cur) return; paintQuick(); if (!f.box.open) { f.layer?.remove(); f.layer = null; return; }
  if (f.on.m && !f.asked) { f.asked = true; f.seek = 'Looking…'; F.loadSights(cur.trip.route, () => f === fnd).then(more => { const have = new Set(f.sights.map(s => s.name.toLowerCase())); f.sights.push(...more.filter(s => !have.has(s.name.toLowerCase()))); f.seek = ''; }, () => { f.failed = true; f.seek = 'The sights list needs signal the first time. Turn Must see off and on to try again.'; }).then(() => { if (f === fnd) paintFinder(); }); }
  const from = fromMile(), cost = p => Math.abs(p.mile - from.mile) + p.off, near = [...f.all, ...f.sights].filter(p => f.on[p.k] && (!f.ahead || p.mile >= from.mile - .3 && p.side >= 0)).sort((a, b) => cost(a) - cost(b));
  f.msg.textContent = f.state === 'loading' ? 'Loading places near your road…' + f.part : (f.state === 'failed' ? 'The list needs signal the first time.' : f.state === 'part' ? 'Some of the list did not load.' : 'The list is saved on this phone for when there is no signal.') + (spotNow() ? from.off > 10 ? ` You are about ${about(from.off)} miles off the planned road, so miles count from the nearest spot on it.` : ' Miles count from where you are.' : ` Miles count from ${from.name}.`);
  const rests = f.all.filter(p => p.k === 'r' && p.mile >= from.mile && p.side >= 0).sort((a, b) => a.mile - b.mile), first = rests[0], next = rests.find(p => F.restrooms(p.info));
  const row = p => placeRow(p, from);
  f.list.replaceChildren(...(f.state === 'failed' || f.state === 'part' ? [btn('Try again', loadFinder, 'wide')] : []), ...(first && first !== next ? [el('p', {}, el('b', { textContent: 'Next rest stop: ' }), `${first.name}, ${about(first.mile - from.mile)} miles. ${first.info}`)] : []), ...(next ? [el('p', { id: 'nextrest' }, el('b', { textContent: 'Next with restrooms: ' }), `${next.name}, ${about(next.mile - from.mile)} miles`)] : []),
    ...f.kinds.filter(([k]) => f.on[k]).flatMap(([k, [name]]) => { const all = near.filter(p => p.k === k), n = f.more[k] || 5; return [el('h3', { textContent: name }), ...(all.length ? all.slice(0, n).map(row) : [el('p', { className: 'meta', textContent: k === 'm' && f.seek ? f.seek : f.state === 'loading' ? 'Looking…' : 'None found.' })]), all.length > n ? btn('Show more ' + name.toLowerCase(), () => { f.more[k] = n + 10; paintFinder(); }, 'wide') : null].filter(Boolean); }),
    el('p', { className: 'meta', textContent: 'From OpenStreetMap, which volunteers keep up. Hours and restrooms can be wrong, and places close. Miles off the road are straight-line.' }));
  if (!map || picking || trial || f.layer?.getLayers().some(l => l.isPopupOpen())) return; f.layer?.remove(); f.canvas ||= L.canvas({ padding: .3 });
  f.layer = L.layerGroup(Object.keys(F.KINDS).flatMap(k => near.filter(p => p.k === k).slice(0, 100)).map(p => L.circleMarker([p.lat, p.lon], { renderer: f.canvas, radius: 8, color: '#1b1b1b', weight: 2, fillColor: F.KINDS[p.k][1], fillOpacity: 1 }).bindPopup(() => el('div', {}, el('b', { textContent: p.name }), el('div', { textContent: F.KINDS[p.k][0] }), p.info ? el('div', { textContent: p.info }) : null))));
  f.layer.addTo(map);
}
/** Put a place on the trip, in road order. The road on the map stays as planned. */
const lastMark = () => Object.values(cur.items).filter(i => i.kind === 'note' && !i.removed && i.mile != null).sort(byTime).pop();
async function add(p, name, more = {}, also = [], slot = null) { const spot = C.along(cur.trip.route, p.lat, p.lon), off = spot.off, put = slot ? C.between(spot.mile, slot[0], slot[1]) : spot, mile = put.mile; if (off > 100) throw Error(`That is ${Math.round(off)} miles from your road, so it was not added.`); const id = C.uid(), auto = !p.name && unnamed(name); if (auto) naming = id; await store.put(tok, [...also, stopFrom({ ...p, name }, { id, mile, added: true, ...(p.info && { info: p.info }), ...more })]); await refresh(); if (auto) show(id); say(name + ' added.' + (put.moved ? ' It is on a different part of your road, so it went there in the list.' : '') + (off > 3 ? ` It is about ${Math.round(off)} miles off your road. The line on the map stays the same.` : '')); }
function draw() {
  const { role, trip, items } = cur, own = role === 'edit', all = Object.values(items), settings = items.settings || {}, app = $('app'), below = $('below'), other = own ? settings.other : trip.other;
  const title = own ? settings.title || trip.title : trip.title, album = C.albumLink((own ? settings.album : trip.album) || '');
  const stops = own ? C.inOrder(all.filter(i => i.kind === 'stop')) : all.filter(i => i.kind === 'stop').sort((a, b) => a.order - b.order), mark = marks(stops);
  const started = stops.some(s => s.planned), planned = own ? (started ? {} : C.plan(stops, trip.depart, trip.mph)) : {}, mk = own ? lastMark() : null, soon = own ? C.likely(stops, trip.mph, mk) : {};
  const at = i => all.filter(x => !x.removed && x.kind === i).sort(byTime), allNotes = at('note'), allPics = at('photo'), last = stops.filter(s => s.arrived).sort((a, b) => a.arrived < b.arrived ? -1 : 1).pop();
  document.title = title; wx = []; times = []; if (fnd && fnd.miles !== trip.miles) endFinder();   // the lists belong to the old road
  const dropped = other?.view && other.dir === 'there', ways = other?.view ? el('nav', { className: 'row ways', 'aria-label': 'Both ways' }, ...(dropped ? [el('span', { className: 'btn main', textContent: 'Coming back', 'aria-current': 'page' }), btn('Going there ▾', () => { const d = $('there'); if (!d) return; d.open = true; d.scrollIntoView({ block: 'start', behavior: 'smooth' }); })]
    : [el('span', { className: 'btn main', textContent: 'Going there', 'aria-current': 'page' }), el('a', { className: 'btn', href: '#' + address(other), textContent: 'Coming back' })])) : '';
  const seenAt = el('span'); if (last) times.push({ node: seenAt, t: last.arrived, stop: last, extra: '.' }); const nearBy = own ? null : allNotes.filter(n => C.nearNote(n.text) && (!last || n.at > last.arrived)).pop(), near = nearBy ? { town: C.nearNote(nearBy.text), at: nearBy.at } : !own && last && !last.start && !last.end && last.town ? { town: last.town, at: last.arrived } : null, nearAt = el('span'); if (near) times.push({ node: nearAt, t: near.at });
  app.replaceChildren(el('h1', { textContent: title }), ways, near ? el('div', { className: 'box', id: 'latest' }, el('b', { textContent: `Near ${near.town}` }), el('div', {}, nearAt)) : '', near && !nearBy ? '' : el('p', {}, ...(!last ? ['Not started yet.'] : [last.end ? 'Made it. Arrived ' : last.start ? 'On the road since ' : `Last stop: ${own ? last.name : last.name || last.town}, `, seenAt])),
    ...(own ? [progress(stops, last, mk, trip), spare(settings, stops, soon, planned)] : []), ...(cur.stale ? [el('p', { className: 'meta', textContent: 'No signal, so this is the last copy saved on this phone.' })] : []),
    ...(album ? [el('a', { className: 'btn wide', href: album, target: '_blank', rel: 'noopener noreferrer', textContent: own ? 'Open our album to add photos' : 'See the photo album' })] : []));
  if (own && !last?.end) app.append(nextCard(stops, trip, settings, last, mk, soon, planned)); if (own) app.append(el('div', { id: 'dates' }));
  app.append(el('div', { className: 'box', id: 'alerts', hidden: true }));
  if (own) app.append(el('p', { className: 'meta', id: 'rainnote', hidden: true, textContent: 'Thick blue on the map: 40% or higher chance of rain around the time you get there.' }));
  if (cur.refused?.length) app.append(el('div', { className: 'box', id: 'refused' }, el('b', { textContent: 'Not saved for everyone' }), ...cur.refused.map(r => el('div', {}, el('p', { textContent: `${r.film ? 'A video' : r.picture ? 'A picture' : r.text ? 'Note: ' + r.text : 'A change'}. ${r.why}` }),
    el('div', { className: 'row' }, btn('Try again', guard(async () => { await store.retry(r.n); await refresh(); })), btn('Discard', guard(async () => { await store.discard(r.n); await refresh(); })))))));
  drawMap(own ? trip.route : trip.routePublic, stops.map(s => ({ ...s, mark: mark[s.id], title: own ? s.name : s.name || s.town, done: !!s.arrived, sub: s.arrived ? clock(s.arrived, W.zone(s)) : '' })).concat(mk ? [{ lat: mk.lat, lon: mk.lon, mark: 'US', title: 'Where we last marked', sub: when(mk.at) }] : []));
  const mine = s => k => (k === 'note' ? allNotes : allPics).filter(x => x.stop === s.id);
  const row = s => {
    const of = mine(s), dl = el('dl', { className: 'times' }), line = (a, b, extra) => { const node = el('dd', b instanceof Date ? {} : { textContent: b }); if (b instanceof Date) times.push({ node, t: b, stop: s, extra }); dl.append(el('dt', { textContent: a }), node); };
    if (own) { const p = s.planned || planned[s.id]; line('Plan', p ? new Date(p) : 'Not in the plan'); if (s.arrived) line('Real', new Date(s.arrived), gap(s.arrived, p)); else if (s.skipped) line('Real', 'Skipped'); else if (soon[s.id]) line('Likely', new Date(soon[s.id]) < new Date() ? 'Any time now' : new Date(soon[s.id])); } else if (s.arrived) line(s.start ? 'Left' : 'Arrived', new Date(s.arrived));
    if (own && s.leave && !s.skipped) line('Leaving', new Date(s.leave));
    const node = !s.skipped && (!s.arrived || s === last) && (own || last) ? el('div', { className: 'wx' }) : null; if (node) wx.push({ stop: s, node, time: own && !s.arrived ? soon[s.id] || s.planned || planned[s.id] : null });
    const swap = el('div'), box = el('div'), body = el('div', {}, el('b', { textContent: own ? s.name : s.name || s.town }), dl, node, own && s.night ? el('div', { className: 'meta', textContent: 'Staying the night' }) : null, own && s.info ? el('div', { textContent: s.info }) : null, own ? s.tel && el('div', { className: 'links' }, el('a', { href: 'tel:' + s.tel, textContent: 'Call ' + s.tel })) : el('div', { className: 'links' }, out(gmap(s), 'Open in Google Maps'), onApple && out(apple(s), 'Open in Apple Maps')));
    if (own) {
      const text = el('textarea', { rows: 3, maxLength: 4000, value: drafts.get(s.id) || '', oninput: () => drafts.set(s.id, text.value), 'aria-label': 'Note for ' + s.name }); const t = tok, [picture, file] = mediaBox(s, t, async () => { if (tok === t) await refresh(); }), note = btn('Add note', () => { openNote.add(s.id); showNote(); text.focus(); }), ahead = !s.start && !s.end && !s.arrived && !s.skipped, slot = el('div'), asks = el('div'), sees = C.shares(s);
      const more = el('details', { className: 'more', open: openMore.has(s.id), ontoggle: () => more.open ? openMore.add(s.id) : openMore.delete(s.id) }, el('summary', { textContent: s.start || s.end ? 'More' : 'Change this stop', 'aria-label': `More for ${s.name}` }), el('div', { className: 'row' }, ...(s.arrived ? [btn('Undo time', () => save([{ id: s.id, arrived: null }]))] : [picture, note]), driveLink(s.folder) ? out(driveLink(s.folder), 'Drive folder', 'btn') : '',
        ...(ahead ? [btn(s.night ? 'Staying the night ✓' : 'Stay the night', () => save([{ id: s.id, night: !s.night }]), '', { ariaPressed: String(!!s.night) }), btn('Skip', () => save([...freeze(stops, trip), { id: s.id, skipped: true }], 'Skipped. It stays in the plan.')), btn('Change spot', () => change(s, swap, stops, trip))] : []),
        ahead || s.arrived && s === last && !s.start && !s.end ? btn('Set leave time', () => leaving(s, swap, soon[s.id] || s.planned || planned[s.id])) : '', s.start || s.end ? '' : btn('Delete stop', () => save([...freeze(stops, trip), { id: s.id, removed: true }], s.name + ' deleted. To get it back, open Removed below your stops.'))), swap,
        el('div', { className: 'links' }, ...navLinks(s)), s.skipped ? '' : sharing(s), s.end ? '' : btn('+ Add stop after this', () => addAfter(s, slot, stops), 'between'), slot);
      body.append(el('div', { className: 'row' }, ...(s.arrived ? [picture, note, !s.start && !s.end && naming !== s.id ? btn(unnamed(s.name) ? 'Name this place' : 'Change name', () => { naming = s.id; draw(); show(s.id); }) : ''] : s.skipped ? [btn('Not skipped', () => save([{ id: s.id, skipped: false }]))] : [btn(s.start ? 'We left' : 'We’re here', () => arrive(s, stops, trip, asks), 'main'), s.start ? '' : directions(s)])), naming === s.id ? whereBox(s) : '', asks,
        !s.skipped && s.share === 'hide' ? el('div', { className: 'meta', textContent: 'Family can’t see this stop.' }) : !s.skipped && s.share === 'exact' ? el('div', { className: 'meta', textContent: 'Family sees the exact spot.' }) : '', more, file, box);
      const showNote = () => { if (openNote.has(s.id) && !box.childElementCount) box.replaceChildren(text, btn('Save note', () => { const v = text.value.trim(); if (!v) return text.focus(); openNote.delete(s.id); drafts.delete(s.id); save([{ id: C.uid(), kind: 'note', stop: s.id, text: v, at: new Date().toISOString() }], sees === 'hide' ? 'Note saved. Family can’t see it yet, because this stop is hidden from them.' : 'Note saved.'); })); };
      showNote();
    }
    body.append(...notes(of('note'), own)); const pp = pictures(of('photo'), own); if (pp) body.append(pp);
    return el('div', { id: 'stop-' + s.id, className: `stop ${s.arrived ? 'done' : ''} ${s.skipped ? 'skipped' : ''}` }, el('div', { className: 'dot', textContent: mark[s.id] }), body);
  };
  const parts = [el('h2', { textContent: own ? 'Your stops' : 'The trip so far' }), el('p', { className: 'meta', textContent: own ? 'Times are local to each stop. They count one hour at each stop, and a night where you stay over.' : 'Times are in your phone’s time zone.' }), own ? el('p', { className: 'meta', id: 'wxlater', hidden: true, textContent: 'Forecasts show up about 6 days before you get to each stop.' }) : '', ...stops.map(row)];
  const loose = notes(allNotes.filter(n => !n.stop).reverse(), own); if (loose.length) parts.push(el('h2', { textContent: 'Notes' }), ...loose);
  if (dropped) parts.push(thereBox(other));
  const gone = own ? all.filter(i => i.removed && (i.kind === 'stop' || i.kind === 'note' || i.kind === 'photo')) : []; if (gone.length) parts.push(el('details', { id: 'gone' }, el('summary', { textContent: `Removed (${gone.length})` }), ...gone.map(i => el('div', { className: 'found' }, el('b', { textContent: i.name || i.text?.slice(0, 80) || (i.clip ? 'Video, ' : 'Picture, ') + when(i.at) }), el('div', { className: 'row' }, btn('Put back', () => save([{ id: i.id, removed: false }], 'It is back.')))))));
  if (own) parts.push(...tools(settings, album, stops, trip));
  below.replaceChildren(...parts); weather(); if (own) startFinder(); else endFinder(); recapBox(title, other);
}
const openMore = new Set();
const nextStop = (stops, last, mk) => { const m = mk && (!last || mk.at > last.arrived) ? mk.mile : last ? last.mile : 0; return { m, next: stops.find(s => !s.arrived && !s.skipped && s.mile > m + (m ? 1 : 0)) || stops.find(s => s.end && !s.arrived) }; };
const stampIt = (s, stops, trip) => save([...freeze(stops, trip), { id: s.id, arrived: new Date().toISOString(), skipped: false }], s.start ? 'Have a good trip.' : `Marked. You’re at ${s.name}.`);
/** A name short enough for a button. */
const short = s => { const n = s.name.replace(/^Near /, '').split(',')[0]; return n.length <= 22 ? n : (s.town || '').split(',')[0] || 'the stop'; };
function ask(spot, text, options) { say(''); spot.replaceChildren(el('div', { className: 'box form', role: 'alert' }, el('p', { textContent: text }), ...options.map(([t, f], i) => btn(t, () => { spot.replaceChildren(); f(); }, i ? 'wide' : 'main wide')))); spot.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }
/** Mark a stop as reached. If the phone is far from it, or nobody could have driven there yet, ask before saving, so a stop down the road is never marked by accident. */
const arrive = guard(async (s, stops, trip, spot) => {
  if (s.start) return stampIt(s, stops, trip);
  say('Checking where you are…'); const p = await here(6000).catch(() => null), last = stops.filter(x => x.arrived && x !== s).sort((a, b) => a.arrived < b.arrived ? -1 : 1).pop(), mk = lastMark(), from = mk && (!last || mk.at > last.arrived) ? mk : last && { at: last.arrived, mile: last.mile };
  const away = p ? C.dist([p.lat, p.lon], [s.lat, s.lon]) : 0, odd = C.unlikely(from, s.mile), sure = [`We really are at ${short(s)}`, () => stampIt(s, stops, trip)], no = ['Cancel', () => {}];
  if (p ? away <= 15 : !odd) return stampIt(s, stops, trip);
  ask(spot, p ? `You look about ${Math.round(away).toLocaleString()} miles from ${s.name}. Did you stop somewhere else?` : odd === 'behind' ? `You already marked a place farther down the road than ${s.name}. Mark it as reached right now anyway?` : `${s.name} is about ${Math.round(s.mile - from.mile).toLocaleString()} miles past the last place you marked. Did you stop somewhere else?`,
    odd === 'behind' && !p ? [sure, no] : [['Add this place as a stop', () => stopHere(stops, trip, spot, p)], sure, no]);
});
/** Add the place they are stopped at right now. If it is the stop they planned, mark that one instead of adding a twin. */
const stopHere = guard(async (stops, trip, spot, p, name = '', more = {}) => {
  say('Finding where you are…'); p ||= await here(); const mark = stops.filter(s => s.arrived).sort((a, b) => a.arrived < b.arrived ? -1 : 1).pop(); if (mark?.pass && C.dist([p.lat, p.lon], [mark.lat, mark.lon]) < 1) { if (!name && unnamed(mark.name)) naming = mark.id; return save([{ id: mark.id, pass: false, hours: null, name: name || mark.name.replace(/^Near /, 'Stop near '), ...more }], 'You marked this place already, so it is a stop now.'); }
  const twin = stops.find(s => !s.start && !s.arrived && !s.skipped && C.dist([p.lat, p.lon], [s.lat, s.lon]) < 3), put = async () => { const town = await townNear(p.lat, p.lon); await add({ ...p, town }, name || (town ? 'Stop near ' + town : 'Stop near mile ' + Math.round(C.along(cur.trip.route, p.lat, p.lon).mile)), { ...more, arrived: new Date().toISOString() }, freeze(stops, trip)); };
  if (!twin) return put(); ask(spot, `You are right by ${twin.name}, which is already on your trip. Is that where you stopped?`, [[`Yes, we’re at ${short(twin)}`, () => stampIt(twin, stops, trip)], ['No, add this as a new stop', guard(put)], ['Cancel', () => {}]]);
});
/** What they need on the road, on the first screen. Weeks before the trip it is about planning instead. */
function nextCard(stops, trip, settings, last, mk, soon, planned) {
  const start = stops[0], going = !!last || !!mk, next = going ? nextStop(stops, last, mk).next : stops.find(s => !s.start && !s.skipped), early = !going && new Date(trip.depart) - Date.now() > 864e5, eta = next && soon[next.id], at = el('span'), adder = el('div');
  const adding = btn('Add a stop', () => { if (adder.childElementCount) { stopPick(); return adder.replaceChildren(); } addHere(adder, stops); }, '', { id: 'addstop' }), dates = btn('Change dates or name', () => { const b = $('dates'); b.childElementCount ? b.replaceChildren() : datesBox(b, stops, trip, settings); }, early ? '' : 'quiet', { id: 'changedates' });
  const from = !going ? trip.depart : eta && new Date(eta) > new Date() ? eta : null; if (from) times.push({ node: at, t: from, stop: going ? next : start });
  const show = () => { openMore.add(next.id); draw(); const n = document.getElementById('stop-' + next.id); n?.scrollIntoView({ block: 'start', behavior: 'smooth' }); };
  return el('section', { className: 'box', id: 'next' }, el('h2', { textContent: early || !going ? 'Leaving' : 'Next stop' }), going ? el('b', { textContent: next ? next.name : 'The end of your road' }) : '', el('p', {}, going ? from ? 'About ' : 'Any time now' : '', at),
    el('div', { className: 'grid' }, ...(early ? [adding, dates] : [going ? next && btn('We’re at ' + short(next), () => arrive(next, stops, trip, adder), 'main') : btn('We left', () => arrive(start, stops, trip, adder), 'main'), next && directions(next), ...[['r', 'Restroom'], ['g', 'Gas']].map(([k, t]) => { const b = btn(t, () => quick(k)); b.dataset.quick = k; return b; }), adding, btn('Mark where we are', () => markHere(stops, trip), '', { id: 'markhere' })])), el('div', { id: 'near', 'aria-live': 'polite' }), adder,
    btn('Try a different route', () => openTry(stops, trip, settings, last, mk), 'wide', { id: 'tryroute' }), early ? '' : el('div', { className: 'row' }, next && !next.end ? btn('Change this stop', show, 'quiet') : '', dates), early ? '' : el('p', { className: 'meta', textContent: '“Mark where we are” puts this place on your list, so you can add pictures and notes to it. Family sees the nearest town and about where, never the exact spot. It is only sent when you tap.' }));
}
const signed = t => { const w = (localStorage['family-trips-who'] || '').trim(); return w ? w + ': ' + t : t; };
/* ---- the way there, folded under the way back ---- */
const address = o => o.edit ? `t=${o.edit}&v=${o.view}` : 't=' + o.view, key = o => o.edit || o.view; let way = null;
function thereBox(other) {
  const own = !!other.edit, t = key(other); if (way?.t !== t) way = { t, v: null, open: false }; const w = way, head = el('summary'), body = el('div');
  const get = async () => { try { const v = await store.load(t); if (v && !v.offline) w.v = v; else if (!w.v) w.failed = true; } catch { if (!w.v) w.failed = true; } if (w !== way) return; const a = document.activeElement; if (!(body.contains(a) && a.tagName === 'TEXTAREA')) paint(); };
  const paint = () => {
    const v = w.v, all = v ? Object.values(v.items) : [], stops = own ? C.inOrder(all.filter(i => i.kind === 'stop' && !i.skipped)) : all.filter(i => i.kind === 'stop').sort((a, b) => a.order - b.order), mark = marks(stops), of = (s, k) => all.filter(i => i.kind === k && i.stop === s.id && !i.removed).sort(byTime), town = s => s.town || s.name;
    head.textContent = stops.length ? `Going there: ${town(stops[0])} to ${town(stops.at(-1))}` : 'Going there'; if (!w.open) return body.replaceChildren();
    body.replaceChildren(...(!v ? [el('p', { textContent: w.failed ? 'This part needs signal the first time. Close it and open it again in a bit.' : 'Loading…' })] : [...stops.map(s => {
      const real = el('div', { className: 'meta', textContent: s.arrived ? (s.start ? 'Left ' : 'Arrived ') + clock(s.arrived, own ? W.zone(s) : undefined) : 'Not marked' }), spot = el('div'), [picture, file] = mediaBox(s, t, get), text = el('textarea', { rows: 3, maxLength: 4000, value: drafts.get(s.id) || '', oninput: () => drafts.set(s.id, text.value), 'aria-label': 'Note for ' + s.name });
      const write = () => { spot.replaceChildren(text, btn('Save note', guard(async () => { const x = text.value.trim(); if (!x) return text.focus(); await store.put(t, [{ id: C.uid(), kind: 'note', stop: s.id, text: x, at: new Date().toISOString() }]); drafts.delete(s.id); text.blur(); await get(); say('Note saved.'); }))); }; if (own && drafts.get(s.id)) write();
      return el('div', { className: `stop ${s.arrived ? 'done' : ''}` }, el('div', { className: 'dot', textContent: mark[s.id] }), el('div', {}, el('b', { textContent: own ? s.name : s.name || s.town }), real, own ? el('div', { className: 'row' }, picture, btn('Add note', () => { write(); text.focus(); }), file) : '', spot, ...notes(of(s, 'note')), pictures(of(s, 'photo'), false, t)));
    }), el('a', { className: 'btn wide', href: '#' + address(other) + '&stay=1', textContent: own ? 'Open the whole way there to change it' : 'See the way there on the map' })]));
  };
  const box = el('details', { id: 'there', className: 'box', open: w.open, ontoggle: () => { if (w.open === box.open) return; w.open = box.open; paint(); if (w.open) { w.failed = false; get(); } } }, head, body); paint(); if (!w.v) get(); return box;
}
/* ---- trip recap: a video of both ways, made on this phone. It sits outside #below so a redraw can't stop it ---- */
let movie = null; const noMovie = () => { movie?.stop?.abort(); if (movie?.url) URL.revokeObjectURL(movie.url); movie = null; $('recap').replaceChildren(); };
function recapBox(title, other) {
  if (movie) { movie.title = title; movie.other = other; return; } const m = movie = { title, other }, box = el('div', { 'aria-live': 'off' }), mine = tok;
  const idle = () => { go.disabled = false; go.textContent = m.url ? 'Make the recap again' : 'Trip recap'; };
  const go = btn('Trip recap', async () => {
    if (!canRecord()) return box.replaceChildren(el('p', { textContent: 'This browser can’t make videos. Try an up-to-date Chrome or Safari.' })); if (m.url) { URL.revokeObjectURL(m.url); m.url = ''; }
    const stop = m.stop = new AbortController(), canvas = el('canvas', { className: 'movie', 'aria-label': 'Your recap while it is being made' }), step = el('p', { role: 'status', textContent: 'Getting your trip…' }); go.disabled = true; go.textContent = 'Making your recap…';
    box.replaceChildren(step, el('p', { className: 'meta', textContent: 'Keep this page open until it is done. If you leave, it waits for you.' }), canvas, btn('Stop', () => { stop.abort(); box.replaceChildren(); idle(); }, 'wide')); box.scrollIntoView({ block: 'start', behavior: 'smooth' });
    try {
      // only what family may see goes in, so the video is safe to send to anyone with the view-only link
      const one = (v, t, name) => ({ name, v: v.role === 'edit' ? C.forView(v) : v, miles: v.trip.miles, mileOf: id => v.items[id]?.mile ?? null, photo: async id => pics.get(id) || store.photo(t, id), film: async id => { const c = await store.clip(t, id); if (c.blob) return c.blob; const r = await fetch(c.url, { credentials: 'omit', signal: AbortSignal.timeout(9e4) }); if (!r.ok) throw Error('This video did not load.'); return r.blob(); } }), o = m.other?.view ? m.other : null, ov = o && await store.load(key(o)).catch(() => null), here = o?.dir === 'there' ? 'Coming back' : 'Going there', legs = [one(cur, mine, here)];
      if (ov && !ov.offline) legs[o.dir === 'there' ? 'unshift' : 'push'](one(ov, key(o), o.dir === 'there' ? 'Going there' : 'Coming back')); else if (o) say('The other way could not load, so this recap has one way only.', true); if (stop.signal.aborted) return;
      const first = legs[0].v.trip.title; if (!legs.some(l => Object.values(l.v.items).some(i => i.kind === 'stop' && i.arrived))) { box.replaceChildren(el('p', { textContent: 'Nothing to show yet. Mark a stop first, then make the recap.' })); return idle(); }
      const r = await record({ title: first, legs, canvas, weather: cfg.past, signal: stop.signal, onstep: t => { if (step.textContent !== t) step.textContent = t; } }); if (!r || movie !== m) return;
      const file = new File([r.blob], (first.replace(/[^\w ]+/g, '').trim() || 'Trip') + ' recap.' + (r.type === 'video/mp4' ? 'mp4' : 'webm'), { type: r.type }); m.url = URL.createObjectURL(r.blob); const able = (() => { try { return navigator.canShare?.({ files: [file] }); } catch { return false; } })();
      box.replaceChildren(el('video', { src: m.url, controls: true, playsInline: true, className: 'movie' }), el('a', { className: 'btn main wide', href: m.url, download: file.name, textContent: 'Save the video' }), able ? btn('Share the video', guard(async () => { try { await navigator.share({ files: [file], title: first }); } catch (e) { if (e.name !== 'AbortError') throw Error('That did not share. Save the video, then send it from your phone.'); } }), 'wide') : '',
        el('p', { className: 'meta', textContent: ['It shows only what family can see.', r.left && `Your trip has a lot of pictures, so ${r.left} were left out.`, r.missing && `${r.missing} ${r.missing === 1 ? 'picture' : 'pictures'} did not load.`, r.lost && `${r.lost} ${r.lost === 1 ? 'video' : 'videos'} did not load, so a still picture is there instead.`, !r.sky && 'The weather did not load, so it is not in there.', 'Save it now, because it goes away when you close this page.'].filter(Boolean).join(' ') })); say('Your recap is ready.');
    } catch { if (!stop.signal.aborted) box.replaceChildren(el('p', { textContent: 'The video did not finish. Check your signal and try again.' })); }
    idle();
  }, 'main wide', { id: 'makerecap' });
  $('recap').replaceChildren(el('h2', { textContent: 'Trip recap' }), el('p', { className: 'meta', textContent: 'Makes a video of your trip on a map, with your stops, miles, weather, pictures, videos and notes. It has no sound, and uses the first 6 seconds of each video.' }), go, box);
}
/* ---- "Where is this?": after a mark, tap the place they are at instead of typing it ---- */
let naming = ''; const around = new Map(), unnamed = n => /^(Near |Stop near |On the road, mile |Our stop$)/.test(n);
function whereBox(s) {
  const box = el('div', { className: 'box where', role: 'group', 'aria-label': 'Where is this?' }), name = el('input', { type: 'text', id: 'placename', maxLength: 80, placeholder: 'Or type its name', 'aria-label': 'Or type its name', value: drafts.get('name-' + s.id) || '', oninput: () => drafts.set('name-' + s.id, name.value) });
  const close = () => { naming = ''; drafts.delete('name-' + s.id); }, pick = p => { close(); save([{ id: s.id, name: p.name, ...(p.lat != null && { lat: p.lat, lon: p.lon }) }], `Named ${p.name}.${C.shares(s) === 'town' ? ' Family still sees just the town, unless you pick Exact spot.' : ''}`); };
  const far = m => m < .02 ? 'Right here' : m < .19 ? `About ${Math.round(m * 52.8) * 100} feet away` : `About ${m.toFixed(1)} miles away`;
  const paint = all => { const list = around.get(s.id); box.replaceChildren(el('b', { textContent: 'Where is this?' }), ...(!list ? [el('p', { className: 'meta', textContent: 'Looking for places around you…' })] : list === 'failed' ? [el('p', { textContent: 'The list needs signal.' }), btn('Try again', look, 'wide')] : list.length ? list.slice(0, all ? 20 : 5).map(p => btn('', () => pick(p), 'wide spot')).map((b, i) => { b.append(el('span', { textContent: list[i].name }), el('small', { textContent: far(list[i].miles) })); return b; }) : [el('p', { textContent: 'No named places found right here.' })]),
    Array.isArray(list) && list.length > 5 && !all ? btn('Show more places', () => paint(true), 'wide') : '', name, el('div', { className: 'row' }, btn('Save this name', () => { const v = name.value.trim(); if (!v) return name.focus(); pick({ name: v }); }), btn('Not now', () => { close(); draw(); }))); };
  const look = async () => { around.delete(s.id); paint(); let list; try { list = await placesAt(s.lat, s.lon); } catch { list = 'failed'; } around.set(s.id, list); if (box.isConnected) paint(); else if (naming === s.id && cur && !trial) draw(); };
  around.has(s.id) ? paint() : look(); return box;
}
/** Put where they are on the list, as a place they passed. It counts no time, and takes pictures and notes like any stop. */
const markHere = guard(async (stops, trip) => {
  say('Finding where you are…'); const p = await here(), spot = $('near'), gapTo = s => C.dist([p.lat, p.lon], [s.lat, s.lon]), last = stops.filter(s => s.arrived).sort((a, b) => a.arrived < b.arrived ? -1 : 1).pop(), twin = stops.find(s => !s.start && !s.arrived && !s.skipped && gapTo(s) < 3);
  if (last && !last.start && gapTo(last) < 1) { if (unnamed(last.name)) { naming = last.id; draw(); } show(last.id); return say(`You are still at ${last.name}. It is on your list, so add pictures and notes there.`); }
  const put = async () => {
    const town = await townNear(p.lat, p.lon), { mile, off } = C.along(trip.route, p.lat, p.lon), mk = lastMark(), at = last && !(mk && mk.at > last.arrived) ? last.mile : mk ? mk.mile : 0, id = C.uid(), name = town ? 'Near ' + town : 'On the road, mile ' + Math.round(off <= 25 ? mile : at).toLocaleString();
    await store.put(tok, [...freeze(stops, trip), stopFrom({ name, town, lat: p.lat, lon: p.lon }, { id, mile: off <= 25 ? mile : at + .05, added: true, pass: true, hours: 0, ...((localStorage['family-trips-who'] || '').trim() && { info: `Marked by ${localStorage['family-trips-who'].trim()}.` }), arrived: new Date().toISOString() })]); naming = id; await refresh(); show(id);
    say(off <= 25 ? `Marked ${name.replace(/^./, c => c.toLowerCase())}. Tap the place you’re at, if it is listed.` : 'Marked, and it is on your list. You are too far off the planned road to update the times.');
  };
  if (!twin) return put(); ask(spot, `You are right by ${twin.name}, which is already on your trip. Did you stop there?`, [[`Yes, we’re at ${short(twin)}`, () => stampIt(twin, stops, trip)], ['No, just mark where we are', guard(put)], ['Cancel', () => {}]]);
});
const show = id => document.getElementById('stop-' + id)?.scrollIntoView({ block: 'start', behavior: 'smooth' });
/** Add a stop anywhere: type it, use where the phone is, or tap the map. */
function addHere(spot, stops) {
  const nm = el('input', { type: 'text', id: 'herename', maxLength: 80, placeholder: 'Optional' }), night = el('input', { type: 'checkbox', id: 'addnight' }), nights = () => night.checked ? { night: true } : {}, named = (town, p) => nm.value.trim() || (town ? 'Stop near ' + town : 'Stop near mile ' + Math.round(C.along(cur.trip.route, p.lat, p.lon).mile));
  const use = guard(async () => { say('Finding where you are…'); const p = await here(), town = await townNear(p.lat, p.lon); await add({ ...p, town }, named(town, p), nights()); });
  spot.replaceChildren(el('div', { className: 'box form' }, placeBox('Where?', guard(async p => { if (p) await add(p, p.name, nights()); }), () => { const l = stops.filter(s => s.arrived).pop() || stops[0]; return [l.lat, l.lon]; }), el('label', { className: 'check' }, night, 'Staying the night there'),
    el('p', { className: 'meta', textContent: 'Or, without typing a place:' }), btn('We’re stopped here now', () => stopHere(stops, cur.trip, spot, null, nm.value.trim(), nights()), 'main wide'), btn('Use where we are', use, 'wide'),
    btn('Pick on the map', () => { const more = nights(), name = nm.value.trim(); pickSpot(guard(async p => { const town = await townNear(p.lat, p.lon); await add({ ...p, town }, name || named(town, p), more); })); $('mapbox').scrollIntoView({ block: 'start' }); say('Tap the map where the stop is.'); }, 'wide'), el('label', { for: 'herename', textContent: 'Name for it' }), nm, btn('Cancel', () => { stopPick(); spot.replaceChildren(); }, 'wide'))); spot.querySelector('input').focus();
}
/** Play with other roads. Nothing on the trip changes until they say so. */
let trial = null;
function openTry(stops, trip, settings, last, mk) {
  if (trial) return; const late = mk && (!last || mk.at > last.arrived), m = late ? mk.mile : last ? last.mile : 0, start = stops[0], going = !!last || !!mk, spot = m > 0 ? C.at(trip.route, m) : [start.lat, start.lon], mine = tok;
  trial = tryout({ el, btn, say, guard, placeBox, stopFrom, clock, zone: W.zone, freeze, map: () => map,
    hideTrip: on => { if (!map) return; for (const l of [lineLayer, rainLayer, pins]) on ? l.remove() : l.addTo(map); if (on) fnd?.layer?.remove(); map.closePopup(); map.invalidateSize(); },
    save: async (was, next, patches) => { try { await store.reroute(mine, was, next, patches); } catch (e) { const v = e.message === 'offline' && await store.load(mine).catch(() => null); if (!v || v.stale || v.trip?.miles !== next.miles) throw e; /* it did save, only the answer got lost */ } },
    closed: message => { trial = null; shown = ''; if (tok !== mine || !cur) return; draw(); if (message) { flash = message; refresh().then(() => { say(flash); flash = ''; }).catch(() => {}); } } },
  { trip, items: cur.items, stops, m, from: { lat: spot[0], lon: spot[1] }, fromName: m > 0 ? late ? 'the spot you marked' : last.name : start.name, mark: mk, started: going, driveHours: cfg.driveHours });
}
/** Change the name, the leaving day and the day to be there. Times that have not happened yet move with it. */
function datesBox(spot, stops, trip, settings) {
  const a = stops[0], b = stops.at(-1), za = W.zone(a), zb = W.zone(b), off = a.arrived || stops.some(s => s.arrived), name = el('input', { type: 'text', id: 'tripname', maxLength: 80, value: settings.title || trip.title }), go = el('input', { type: 'datetime-local', id: 'leaveday', value: C.toBox(trip.depart, za) }), by = el('input', { type: 'datetime-local', id: 'arriveby', value: settings.arriveBy ? C.toBox(settings.arriveBy, zb) : '' }), local = z => z ? 'local time there' : 'this phone’s time';
  spot.replaceChildren(el('div', { className: 'box form' }, el('label', { for: 'tripname', textContent: 'Trip name' }), name, ...(off ? [] : [el('label', { for: 'leaveday', textContent: `When do you leave? (${local(za)})` }), go]), el('label', { for: 'arriveby', textContent: `When do you need to be there? (${local(zb)}, optional)` }), by,
    btn('Save', guard(async () => {
      const t = off ? new Date(trip.depart) : C.fromBox(go.value, za), d = by.value ? C.fromBox(by.value, zb) : null; if (!t || isNaN(t) || d && isNaN(d)) throw Error('Pick a day and time.'); const move = t - new Date(trip.depart), was = settings.arriveBy && C.toBox(settings.arriveBy, zb) === by.value;
      if (move && C.past(t)) throw Error(clock(t, za) + ' has already passed. Check the day and the year.'); const end = d && move && was ? new Date(+d + move) : d; if (end && end <= t) throw Error('The day to be there is before you leave.');
      await save([{ id: 'settings', kind: 'settings', title: name.value.trim() || 'Our trip', arriveBy: end ? end.toISOString() : null, ...(move && { depart: t.toISOString() }) }, ...(move ? stops.filter(s => s.planned || s.leave).map(s => ({ id: s.id, planned: null, ...(s.leave && { leave: new Date(+new Date(s.leave) + move).toISOString() }) })) : [])], move && end && was ? 'Saved. The day to be there moved by the same amount.' : 'Saved.');
    }), 'main wide'), btn('Cancel', () => spot.replaceChildren(), 'wide'))); spot.scrollIntoView({ block: 'nearest' });
}
/** Add a stop right below this one, by typing a place or from where the phone is now. */
function addAfter(s, spot, stops) {
  if (spot.childElementCount) return spot.replaceChildren(); const nm = el('input', { type: 'text', id: 'aftername', maxLength: 80, placeholder: 'Optional' }), slot = [s.mile, stops[stops.indexOf(s) + 1]?.mile ?? cur.trip.miles];
  spot.replaceChildren(el('div', { className: 'box form' }, placeBox('Where is the new stop?', guard(async p => { if (p) await add(p, p.name, {}, [], slot); }), () => [s.lat, s.lon]), el('p', { className: 'meta', textContent: 'Or use where you are right now:' }), el('label', { for: 'aftername', textContent: 'Name for this place' }), nm,
    btn('Use this location', guard(async () => { say('Finding where you are…'); const p = await here(), town = await townNear(p.lat, p.lon); await add({ ...p, town }, nm.value.trim() || (town ? 'Stop near ' + town : 'Stop near mile ' + Math.round(C.along(cur.trip.route, p.lat, p.lon).mile)), {}, [], slot); }), 'main wide'), btn('Cancel', () => spot.replaceChildren(), 'wide'))); spot.querySelector('input').focus();
}
/** Swap a stop for another place. The old one stays in the plan as skipped, so the plan and the real trip can be compared. */
function change(s, spot, stops, trip) {
  if (spot.childElementCount) return spot.replaceChildren(); const nm = el('input', { type: 'text', id: 'swapname', maxLength: 80 }), old = () => [...freeze(stops, trip), { id: s.id, skipped: true }], more = s.night ? { night: true, ...(W.zone(s) && { tz: W.zone(s) }) } : {};
  spot.replaceChildren(el('div', { className: 'box form' }, placeBox('Where are we stopping instead?', guard(async p => { if (p) await add(p, p.name, more, old()); }), () => [s.lat, s.lon]), el('label', { for: 'swapname', textContent: 'Or, if you are already there, name it (optional)' }), nm,
    btn('We’re here instead', guard(async () => { const name = nm.value.trim(); say('Finding where you are…'); const p = await here(), town = await townNear(p.lat, p.lon); await add({ ...p, town }, name || (town ? 'Stop near ' + town : 'Our stop'), { ...more, arrived: new Date().toISOString() }, old()); }), 'wide'), btn('Cancel', () => spot.replaceChildren(), 'wide'))); spot.querySelector('input').focus();
}
/** Only a Google Drive folder address, so a trip can't carry any other kind of link here. */
const driveLink = id => /^[\w-]{20,60}$/.test(id || '') ? 'https://drive.google.com/drive/folders/' + id : '';
const gap = (real, plan) => { if (!plan) return ''; const m = Math.round((new Date(real) - new Date(plan)) / 6e4), n = Math.abs(m); return n < 5 ? ' (on time)' : ` (${n >= 60 ? Math.floor(n / 60) + ' hr ' : ''}${n % 60} min ${m > 0 ? 'later' : 'earlier'})`; };
function progress(stops, last, mk, trip) { const m = mk && (!last || mk.at > last.arrived) ? mk.mile : last ? last.mile : 0, next = stops.find(s => !s.arrived && !s.skipped && s.mile > m + (m ? 1 : 0)); return el('p', { id: 'progress', textContent: `Mile ${Math.round(m).toLocaleString()} of ${Math.round(trip.miles).toLocaleString()}.${next ? ` Next: ${next.name}, ${Math.round(next.mile - m).toLocaleString()} miles.` : ''}` }); }
/** How the plan compares with when they need to be there. */
function spare(settings, stops, soon, planned) {
  const end = stops.find(s => s.end), t = end && !end.arrived && (soon[end.id] || end.planned || planned[end.id]); if (!settings.arriveBy || !t) return ''; const gap = new Date(settings.arriveBy) - new Date(t);
  const node = el('span'); times.push({ node, t: settings.arriveBy, stop: end }); return el('p', { id: 'spare' }, 'Be there by ', node, gap >= 0 ? `. You have about ${C.span(gap)} to spare.` : `. Right now you would be about ${C.span(gap)} late.`);
}
/** Stay longer than usual: pick when you leave a stop. */
function leaving(s, spot, there) {
  if (spot.childElementCount) return spot.replaceChildren(); const tz = W.zone(s), i = el('input', { type: 'datetime-local', value: C.toBox(s.leave || (s.arrived || !there ? Date.now() + 36e5 : +new Date(there) + (s.night ? 12 : 1) * 36e5), tz), 'aria-label': 'When do you leave ' + s.name });
  spot.replaceChildren(el('div', { className: 'box form' }, el('p', { textContent: 'When do you leave here? Use this to stay longer, even a day or two. ' + (tz ? 'Use the local time there.' : 'It is in this phone’s time zone.') }), i, btn('Save', guard(async () => { const d = C.fromBox(i.value, tz); if (!d || isNaN(d)) throw Error('Pick a day and time.'); if (!s.arrived && there && d < new Date(there)) throw Error('That is before you get there.'); await save([{ id: s.id, leave: d.toISOString() }], 'Saved. The times after it moved.'); }), 'main wide'), s.leave ? btn('Clear it', () => save([{ id: s.id, leave: null }], 'Cleared.'), 'wide') : '', btn('Cancel', () => spot.replaceChildren(), 'wide')));
}
/** Plan the way back for a trip that is already made. */
function wayBack(stops, trip, settings) {
  if (!viewTok) return say('Open your full edit link first, so both ways can be joined.', true); const mine = { edit: tok, view: viewTok }, start = stops[0], end = stops.at(-1), nights = stops.filter(s => s.night).length, hours = trip.miles / trip.mph, soon = C.likely(stops, trip.mph, lastMark()), arrive = end.arrived || soon[end.id] || end.planned || C.plan(stops, trip.depart, trip.mph)[end.id];
  endFinder(); noMovie(); $('below').replaceChildren(); tok = ''; cur = null; turn++;
  const once = saver(), keep = s => ({ name: s.name, town: s.town, lat: s.lat, lon: s.lon, ...hushed(s) }); interview($('app'), tools4({ create: async S => { const back = await once(S.back, S.title, S); await join(mine, back); return back; }, done: (S, back) => { flash = 'The way back is ready. Your same links open both ways.'; location.hash = `t=${back.edit}&v=${back.view}`; } }),
    { there: { start: keep(start), end: keep(end), stops: stops.slice(1, -1).filter(s => !s.pass), sights: [], road: null, end2: arrive, by: settings.arriveBy || null, want: { every: cfg.driveHours, perDay: nights ? Math.min(12, Math.ceil(hours / (nights + 1))) : 0 } }, back: null, title: (settings.title || trip.title) + ', coming back', note: '', album: settings.album || '', albumShared: !!settings.albumShared });
}
const QUESTIONS = { arrive: 'What time did we really get to each stop?', gas: 'What did gas cost in total?', room: 'What did the room cost? Would we stay there again?', shower: 'Which showers were good? Which would we skip?', night: 'What was hard about driving at night?', forgot: 'What did we forget to pack?', best: 'What was the best part?', change: 'What would we change?' };
function tools(settings, album, stops, trip) {
  const who = el('input', { type: 'text', id: 'who', maxLength: 40, value: localStorage['family-trips-who'] || '', oninput: () => localStorage['family-trips-who'] = who.value.trim() }), saved = cur.items.answers || {};
  const post = async text => { const i = { id: C.uid(), kind: 'note', text: signed(text), at: new Date().toISOString() }; await store.put(tok, [i]); await refresh(); };
  const general = el('textarea', { id: 'gnote', rows: 3, maxLength: 4000, value: drafts.get('trip') || '', oninput: () => drafts.set('trip', general.value) }), link = el('input', { id: 'album', type: 'text', inputMode: 'url', placeholder: 'https://', value: settings.album || '' }), shared = el('input', { type: 'checkbox', id: 'albumshare', checked: !!settings.albumShared });
  const link4 = t => location.href.split('#')[0] + '#t=' + t;
  return [
    el('h2', { textContent: 'Add to the trip' }), driveLink(settings.folder) ? out(driveLink(settings.folder), 'Add photos and videos in Google Drive', 'btn wide') : '', el('label', { for: 'who', textContent: 'Your name on notes (optional)' }), who,
    el('label', { for: 'gnote', textContent: 'A note about the whole trip' }), general, btn('Save trip note', () => { const v = general.value.trim(); if (!v) return general.focus(); guard(async () => { drafts.delete('trip'); try { await post(v); } catch (e) { drafts.set('trip', v); throw e; } say('Note saved.'); })(); }, 'wide'),
    ...(settings.other ? [] : [el('h2', { textContent: 'The way back' }), btn('Plan the way back', () => wayBack(stops, trip, settings), 'main wide')]),
    el('h2', { textContent: 'Share' }), ...(store.shared ? [btn('Share the view-only link', share(link4(viewTok), 'View-only'), 'main wide', { disabled: !viewTok }), el('p', { className: 'meta', textContent: viewTok ? 'Family can look but not change anything. You choose what they see at each stop: nothing, the town, or the exact spot. They never see your planned times. Notes and pictures show unless you hide them.' : 'Open the full edit link to get the view-only link.' }), btn('Share the edit link', share(link4(tok + '&v=' + viewTok), 'Edit'), 'wide'), el('p', { className: 'meta', textContent: 'Only for someone on the trip. Anyone with it can change the trip.' })]
      : [el('p', { textContent: 'This trip is saved on this phone only, so its links will not open on other phones yet. Clearing this browser’s data erases it.' }), el('a', { className: 'btn wide', href: '#t=' + viewTok, id: 'preview', textContent: 'See what family would see' })]),
    el('details', {}, el('summary', { textContent: 'Photo album link' }), el('label', { for: 'album', textContent: 'Shared album link' }), link, el('label', { className: 'check' }, shared, 'Show this album to people with the view-only link'), btn('Save album', guard(async () => { const v = C.albumLink(link.value); if (v === null) throw Error('That album link does not look right. It should start with https://'); await save([{ id: 'settings', kind: 'settings', album: v, albumShared: shared.checked }], 'Album saved.'); }), 'wide')),
    el('details', { id: 'nexttime' }, el('summary', { textContent: 'For next time' }), el('p', { className: 'meta', textContent: 'Only people with the edit link see these.' }), ...Object.entries(QUESTIONS).flatMap(([k, q]) => { const a = el('textarea', { id: 'q-' + k, rows: 2, maxLength: 1200, value: drafts.get('q-' + k) ?? saved[k] ?? '', oninput: () => drafts.set('q-' + k, a.value), onchange: guard(async () => { const v = a.value.trim(); await store.put(tok, [{ id: 'answers', kind: 'settings', [k]: v }]); drafts.delete('q-' + k); (cur.items.answers ||= {})[k] = v; say('Saved.'); }) }); return [el('label', { for: 'q-' + k, textContent: q }), a]; })),
    el('p', {}, el('a', { href: '#', textContent: 'Start another trip' }))];
}
let sig = '', turn = 0, flash = '', stay = false;
/** Once they have arrived, the same link opens on the way back. The way there is folded under it. */
async function onBack(v) { const o = v.role === 'edit' ? v.items.settings?.other : v.trip.other; if (stay || o?.dir !== 'back' || !o.view || !Object.values(v.items).some(i => i.kind === 'stop' && i.end && i.arrived && !i.removed)) return ''; const b = await store.load(key(o)).catch(() => null); return b && !b.offline ? '#' + address(o) : ''; }
async function refresh(quiet) {
  const mine = ++turn, v = await store.load(tok); if (mine !== turn) return;
  if (!v || v.offline) { if (!quiet || !cur) { noMovie(); $('mapbox').hidden = true; $('below').replaceChildren(); $('app').replaceChildren(el('h1', { textContent: v ? 'No signal' : 'Trip not found' }), el('p', { textContent: v ? 'This trip is not saved on this phone yet. Open it again when you have signal.' : store.shared ? 'Check that you have the whole link.' : 'This trip was saved on a different phone or browser.' }), el('a', { href: '#', textContent: 'Plan a new trip' })); } return; }
  if (!cur) { const to = await onBack(v); if (mine !== turn) return; if (to) return location.replace(to); }
  if (v.role === 'edit' && v.items.settings?.depart) v.trip = { ...v.trip, depart: v.items.settings.depart }; if (v.view && !viewTok) viewTok = v.view; const s = JSON.stringify(v); if (quiet && (s === sig || [...document.querySelectorAll('.pics video')].some(x => !x.paused) || document.querySelector('.form:not([hidden])') || document.querySelector('main').contains(document.activeElement) && /INPUT|TEXTAREA/.test(document.activeElement.tagName))) return; sig = s; cur = v; draw();
}
async function route() {
  const q = new URLSearchParams(location.hash.slice(1)); tok = q.get('t') || ''; viewTok = q.get('v') || ''; stay = q.has('stay'); cur = null; noMovie(); way = null; wx = []; trial?.close(); endFinder(); sig = ''; shown = ''; turn++; say(flash); flash = ''; $('below').replaceChildren(); scrollTo(0, 0);
  try { await (tok ? refresh() : home()); } catch { $('app').replaceChildren(el('h1', { textContent: 'This browser is not letting the page save' }), el('p', { textContent: 'Private browsing can cause this. Try a regular window.' })); }
}
addEventListener('hashchange', route);
addEventListener('filmed', e => { const { n, problem } = e.detail; if (problem === 'offline') say('A video is still waiting to send. It will go when you have signal and this page is open.', true); else if (problem) { say('One video was not accepted: ' + problem, true); if (tok) refresh().catch(() => {}); } else if (!adding) { const sent = n === 1 ? 'Your video is sent.' : `Your ${n} videos are sent.`; say(report ? report.replace('Videos send in the background, so keep this page open a bit.', sent) : sent, !!report); report = ''; } });
addEventListener('synced', e => { const p = e.detail; if (p === 'offline') store.waiting().then(n => n && say(`${n} change${n > 1 ? 's' : ''} saved on this phone. They will send when you have signal and this page is open.`, true)); else if (p) { say('One change was not accepted: ' + p, true); if (tok) refresh().catch(() => {}); } });
const wake = () => { store.sync(); if (tok) refresh(true).catch(() => {}); };
addEventListener('online', wake); document.addEventListener('visibilitychange', () => { if (!document.hidden) wake(); }); setInterval(() => { if (!document.hidden) weather(); }, 6e5); if (store.shared) setInterval(() => { if (!document.hidden) wake(); }, 60000);
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {}); navigator.storage?.persist?.().catch(() => {});
route(); store.sync();   // anything left from last time goes now
