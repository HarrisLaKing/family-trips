// "Trip recap": plays the trip on a canvas and records it as a video, right on the phone. The pictures and the video never leave it.
// It is given only what the view-only link may see (C.forView), so the video is as safe to pass around as that link.
import * as C from './core.js';
import STATES from './states.js';
import CITIES from './cities.js';
const W = 720, H = 1280, MID = [W / 2, 560], BACK = '#000', RED = '#e5262b', INKS = ['#2f6fa3', '#37855a', '#b06f24', '#7355a6', '#25868a', '#a34f76'];
const LIMIT = 270, MOST = 80, CLIP = 6, rad = Math.PI / 180;
const zoneOf = s => 'Etc/GMT' + (s.lon > 0 ? '-' : '+') + Math.min(12, Math.round(Math.abs(s.lon) / 15)), day = s => new Date(s.arrived).toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric', timeZone: zoneOf(s) });
/** The road with miles on it, and how far along each reached stop is. Stops go in the order they were reached and never move backward. */
export function leg({ name, v, miles, mileOf = () => null }) {
  const line = v.trip.routePublic; let long = 0; for (let i = 1; i < line.length; i++) long += C.dist(line[i - 1], line[i]); const total = miles || long, road = C.thin(line, total), items = Object.values(v.items); let at = 0;
  const stops = items.filter(i => i.kind === 'stop' && i.arrived).sort((a, b) => a.arrived < b.arrived ? -1 : 1).map(s => {
    let m = s.start ? 0 : s.end ? total : mileOf(s.id); if (m == null) { let best = Infinity; for (const p of road) if (p[2] >= at) { const x = C.dist([s.lat, s.lon], p) + (p[2] - at) * .01; if (x < best) { best = x; m = p[2]; } } }
    at = Math.min(total, Math.max(at, m ?? at)); const mine = k => items.filter(i => i.kind === k && i.stop === s.id).sort((a, b) => a.at < b.at ? -1 : 1); return { ...s, label: s.name || s.town, mile: at, pics: mine('photo'), notes: mine('note').filter(n => n.text) };
  });
  return { name, road, stops, miles: at, done: stops.some(s => s.end) };
}
/** What the video shows, in order, and for how long. clips: { stop id: [{ id, s }] }, videos picked on this phone. Long trips get shorter looks at each picture, and past a point only some of them. */
export function scenes(title, legs, clips = {}) {
  const whole = legs.length > 0 && legs.every(l => l.done); legs = legs.filter(l => l.stops.length); const all = legs.flatMap(l => l.stops.flatMap(s => s.pics)), keep = new Set(all.length > MOST ? Array.from({ length: MOST }, (_, i) => all[Math.floor(i * all.length / MOST)].id) : all.map(p => p.id)), out = [{ k: 'title', title, s: 3.5 }]; let before = 0;
  legs.forEach((l, n) => { let from = 0; if (n) out.push({ k: 'leg', leg: n, title: l.name, mile: 0, sum: before, s: 2.4 });
    for (const s of l.stops) {
      const sum = Math.round(before + s.mile), was = Math.round(before + from), base = { leg: n, stop: s, mile: s.mile, sum }, shows = [...s.pics.filter(p => keep.has(p.id)).map(p => ({ k: 'pic', id: p.id, s: 2.5 })), ...(clips[s.id] || []).map(c => ({ k: 'clip', id: c.id, s: Math.min(CLIP, c.s) })), ...s.notes.slice(0, 3).map(x => ({ k: 'note', text: x.text, s: Math.min(4.5, 2 + x.text.length / 60) }))];
      if (sum > was) out.push({ ...base, k: 'go', from, sum: was, s: 1.5 + Math.min(1.2, (s.mile - from) / 250) }, { ...base, k: 'miles', add: sum - was, was, s: 1.5 });
      if (shows.length) out.push({ ...base, k: 'in', s: 1.3 }, ...shows.map((x, i) => ({ ...base, ...x, tilt: i % 2 ? 1 : -1 })), { ...base, k: 'out', s: .8 }); else out.push({ ...base, k: 'name', s: 1.9 }); from = s.mile;
    } before += l.miles; });
  out.push({ k: 'end', s: 5, miles: before, stops: legs.reduce((a, l) => a + l.stops.filter(s => !s.start && !s.end).length, 0), pics: all.length, done: whole, leg: legs.length - 1, mile: legs.at(-1)?.miles || 0, sum: Math.round(before) });
  const slow = out.filter(x => x.k === 'pic' || x.k === 'note'), sum = a => a.reduce((t, x) => t + x.s, 0), k = Math.max(.55, Math.min(1, (LIMIT - sum(out) + sum(slow)) / (sum(slow) || 1))); slow.forEach(x => { x.s *= k; });
  return { list: out, total: clock(out), left: all.length - keep.size };
}
/** Give each scene its start, and return the whole length. */
const clock = list => { let t = 0; for (const x of list) { x.at = t; t += x.s; } return t; };
/** The stop a video most likely belongs to: the last one reached before it was filmed. */
export const guess = (stops, t) => (stops.filter(s => +new Date(s.arrived) <= t + 18e5).pop() || stops[0])?.id;
/* ---- weather at each stop for the hour they were there, from Open-Meteo. Asked by town, to about 7 miles ---- */
const SKY = c => c <= 1 ? ['Clear', 'sun'] : c === 2 ? ['Partly cloudy', 'part'] : c === 3 ? ['Cloudy', 'cloud'] : c <= 48 ? ['Foggy', 'cloud'] : c >= 95 ? ['Thunderstorms', 'storm'] : c >= 71 && c <= 77 || c === 85 || c === 86 ? ['Snow', 'snow'] : c === 56 || c === 57 || c === 66 || c === 67 ? ['Icy rain', 'snow'] : ['Rain', 'rain'];
export async function pastWeather(all, url, signal) {
  const old = s => Date.now() - new Date(s.arrived) > 80 * 864e5, got = await Promise.allSettled([all.filter(s => !old(s)), all.filter(old)].map((s, i) => weatherFrom(s, url[i], signal))); return new Map(got.flatMap(r => r.value ? [...r.value] : []));   // the first service only goes back about 90 days, the second lags by a few
}
async function weatherFrom(stops, url, signal) {
  const out = new Map(), spots = new Map(); for (const s of stops) { const k = s.lat.toFixed(1) + ',' + s.lon.toFixed(1); spots.set(k, [...(spots.get(k) || []), s]); }
  const keys = [...spots.keys()], ts = stops.map(s => +new Date(s.arrived)), ymd = t => new Date(t).toISOString().slice(0, 10); if (!keys.length) return out;
  for (let i = 0; i < keys.length; i += 40) { const part = keys.slice(i, i + 40), q = new URLSearchParams({ latitude: part.map(k => k.split(',')[0]).join(','), longitude: part.map(k => k.split(',')[1]).join(','), hourly: 'temperature_2m,weather_code', temperature_unit: 'fahrenheit', timeformat: 'unixtime', start_date: ymd(Math.min(...ts)), end_date: ymd(Math.max(...ts)) });
    const r = await fetch(url + '?' + q, { credentials: 'omit', signal: AbortSignal.any ? AbortSignal.any([signal, AbortSignal.timeout(15000)]) : signal }); if (!r.ok) throw Error('weather'); const all = [await r.json()].flat();
    part.forEach((k, n) => { const h = all[n]?.hourly; if (h) for (const s of spots.get(k)) { const at = h.time.indexOf(Math.round(+new Date(s.arrived) / 36e5) * 3600), t = h.temperature_2m[at], c = h.weather_code[at]; if (t != null && c != null) { const [text, icon] = SKY(c); out.set(s.id, { text: `${Math.round(t)}°F, ${text.toLowerCase()}`, icon }); } } }); }
  return out;
}
const KINDS = ['video/mp4;codecs=avc1.42E01F', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'];
export const canRecord = () => !!(window.MediaRecorder && HTMLCanvasElement.prototype.captureStream && KINDS.some(k => MediaRecorder.isTypeSupported(k)));
const image = (src, cross) => new Promise((ok, no) => { const i = new Image(), t = setTimeout(() => no(Error('slow')), 15000); if (cross) i.crossOrigin = 'anonymous'; i.onload = () => { clearTimeout(t); ok(i); }; i.onerror = () => { clearTimeout(t); no(Error('no picture')); }; i.src = src; });
/* ---- the drawn map: the flat-topped curve people know from U.S. maps (Albers), with a camera that can move in on a town ---- */
const N = (Math.sin(29.5 * rad) + Math.sin(45.5 * rad)) / 2, K = Math.cos(29.5 * rad) ** 2 + 2 * N * Math.sin(29.5 * rad), R0 = Math.sqrt(K - 2 * N * Math.sin(37.5 * rad)) / N;
const flat = (lat, lon) => { const r = Math.sqrt(Math.max(0, K - 2 * N * Math.sin(lat * rad))) / N, a = N * (((lon + 96 + 540) % 360) - 180) * rad; return [r * Math.sin(a), r * Math.cos(a) - R0]; };
export const shapes = STATES.map(([name, rings]) => ({ name, rings: rings.map(r => { const o = []; for (let j = 0; j < r.length; j += 2) o.push([r[j] / 100, r[j + 1] / 100]); return o; }) })).map(s => ({ ...s, flat: s.rings.map(r => r.map(p => flat(...p))) }));
// neighbors never share a color: each state takes the first one no state touching it has
{ const at = new Map(), ink = {}; for (const s of shapes) { const near = new Set(); for (const p of s.rings.flat()) { const k = p + ''; for (const n of at.get(k) || []) near.add(ink[n]); at.set(k, [...(at.get(k) || []), s.name]); } const start = Object.keys(ink).length; s.ink = ink[s.name] = INKS.map((_, i) => INKS[(i + start) % INKS.length]).find(c => !near.has(c)) || INKS[0]; } }
const inside = (ring, lat, lon) => { let on = false; for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) { const [a, b] = ring[i], [c, d] = ring[j]; if (a > lat !== c > lat && lon < (d - b) * (lat - a) / (c - a) + b) on = !on; } return on; };
export const stateAt = (lat, lon) => shapes.find(s => s.rings.some(r => inside(r, lat, lon)))?.name || '';
const ease = t => t < .5 ? 2 * t * t : 1 - (2 - 2 * t) ** 2 / 2, soft = t => Math.max(0, Math.min(1, t)), pop = t => { t = soft(t); return 1 + 2.2 * (t - 1) ** 3 + 1.2 * (t - 1) ** 2; };
function wrap(g, text, width, most) {
  const out = []; let line = ''; for (let w of text.replace(/\s+/g, ' ').trim().split(' ')) { while (g.measureText(w).width > width && w.length > 1) { let n = w.length - 1; while (n > 1 && g.measureText(w.slice(0, n)).width > width) n--; if (line) { out.push(line); line = ''; } out.push(w.slice(0, n)); w = w.slice(n); } const next = line ? line + ' ' + w : w; if (g.measureText(next).width > width && line) { out.push(line); line = w; } else line = next; }
  if (line) out.push(line); if (out.length > most) { out.length = most; let l = out[most - 1]; while (l && g.measureText(l + '…').width > width) l = l.slice(0, -1); out[most - 1] = l.trimEnd() + '…'; } return out;
}
function painter(g, legs, list, media, sky) {
  const F = 'system-ui, Arial, sans-serif', words = (text, x, y, n, { w = 700, color = '#fff', most = 3, align = 'left', width = W - 80, a = 1 } = {}) => { if (a <= 0) return y; g.save(); g.globalAlpha *= soft(a); g.font = `${w} ${n}px ${F}`; g.fillStyle = color; g.textAlign = align; const l = wrap(g, text, width, most); l.forEach((t, i) => g.fillText(t, x, y + i * n * 1.2)); g.restore(); return y + l.length * n * 1.2; };
  for (const l of legs) { l.flat = l.road.map(p => flat(p[0], p[1])); l.seen = new Map(); l.road.forEach((p, i) => { if (i % 3 && i < l.road.length - 1) return; const s = stateAt(p[0], p[1]); if (s && !l.seen.has(s)) l.seen.set(s, p[2]); }); }
  const all = [...shapes.flatMap(s => s.flat.flat()), ...legs.flatMap(l => l.flat)], box = [0, 1].map(k => all.reduce(([a, b], p) => [Math.min(a, p[k]), Math.max(b, p[k])], [Infinity, -Infinity])), wide = Math.min((W - 36) / (box[0][1] - box[0][0]), 620 / (box[1][1] - box[1][0])), mid = box.map(([a, b]) => (a + b) / 2), close = W / (170 / 3959), towns = CITIES.map(([n, a, b]) => ({ n: n.split(',')[0], at: flat(a, b) }));
  /** How the map sits: 0 is the whole country, 1 is right over the stop. The stop slides to the middle while the map grows. */
  const camera = (spot, e) => { if (!spot || !e) return p => [MID[0] + (p[0] - mid[0]) * wide, MID[1] + (p[1] - mid[1]) * wide]; const s = wide * (close / wide) ** e, x = MID[0] + (spot[0] - mid[0]) * wide * (1 - e), y = MID[1] + (spot[1] - mid[1]) * wide * (1 - e); return p => [x + (p[0] - spot[0]) * s, y + (p[1] - spot[1]) * s]; };
  const trace = (pts, put) => pts.forEach((p, i) => g[i ? 'lineTo' : 'moveTo'](...put(p)));
  const dot = (x, y, r, color) => { g.beginPath(); g.arc(x, y, r, 0, 7); g.fillStyle = color; g.fill(); g.lineWidth = r / 3.4; g.strokeStyle = '#fff'; g.stroke(); };
  const map = (n, mile, spot, e, pulse) => {
    g.fillStyle = BACK; g.fillRect(0, 0, W, H); const put = camera(spot, e), fresh = new Map(); legs.forEach((l, i) => { if (i <= n) for (const [s, m] of l.seen) { const f = i < n ? 1 : soft((mile - m) / 25 + (m === 0 ? 1 : 0)); fresh.set(s, Math.max(f, fresh.get(s) || 0)); } }); g.lineJoin = g.lineCap = 'round';
    for (const s of shapes) { g.beginPath(); for (const r of s.flat) { trace(r, put); g.closePath(); } g.fillStyle = '#20262d'; g.fill(); const f = fresh.get(s.name); if (f) { g.save(); g.globalAlpha *= f; g.fillStyle = s.ink; g.fill(); g.restore(); } g.strokeStyle = '#aab4bd'; g.lineWidth = 1.3 + e; g.stroke(); g.save(); g.translate(1.6, -1.2); g.globalAlpha *= .35; g.lineWidth = 1; g.stroke(); g.restore(); }   // drawn twice, a hair apart, like a pen
    if (e > .6) for (const t of towns) { const [x, y] = put(t.at); if (x > 30 && x < W - 30 && y > 170 && y < 1000 && Math.hypot(x - MID[0], y - MID[1]) > 60) { g.save(); g.globalAlpha *= (e - .6) / .4; g.beginPath(); g.arc(x, y, 5, 0, 7); g.fillStyle = '#fff'; g.fill(); g.restore(); words(t.n, x, y - 14, 24, { w: 400, align: 'center', a: (e - .6) / .4, most: 1 }); } }
    legs.forEach((l, i) => { if (i > n) return; const to = i < n ? l.miles : mile; g.beginPath(); let any = false; l.road.forEach((p, j) => { if (p[2] <= to) { g[any ? 'lineTo' : 'moveTo'](...put(l.flat[j])); any = true; } }); if (to > 0) g.lineTo(...put(flat(...C.at(l.road, to)))); g.strokeStyle = '#000'; g.lineWidth = 8 + 4 * e; g.stroke(); g.strokeStyle = i < n ? '#c9ced3' : '#fff'; g.lineWidth = 4 + 3 * e; g.stroke(); for (const s of l.stops) if (s.mile < to - .5 || s.mile <= to && i < n) { g.beginPath(); g.arc(...put(flat(...C.at(l.road, s.mile))), 4 + 3 * e, 0, 7); g.fillStyle = '#fff'; g.fill(); } });
    const [x, y] = put(flat(...C.at(legs[n].road, mile))); if (pulse) { g.save(); g.globalAlpha *= .5 * (1 - pulse); g.beginPath(); g.arc(x, y, 12 + 34 * pulse, 0, 7); g.fillStyle = RED; g.fill(); g.restore(); } dot(x, y, 12 + 5 * e, RED);
  };
  const total = n => words(`${Math.round(n).toLocaleString()} mi`, W - 36, 84, 44, { align: 'right', width: 400, most: 1 });
  const ICON = (kind, x, y) => { g.save(); g.translate(x, y); g.lineCap = 'round'; const cloud = c => { g.fillStyle = c; g.beginPath(); g.arc(-12, 4, 12, 0, 7); g.arc(4, -5, 15, 0, 7); g.arc(17, 5, 11, 0, 7); g.rect(-12, 4, 29, 12); g.fill(); }, sun = (a, b, r) => { g.fillStyle = g.strokeStyle = '#ffc933'; g.lineWidth = 4; g.beginPath(); g.arc(a, b, r, 0, 7); g.fill(); for (let i = 0; i < 8; i++) { g.beginPath(); g.moveTo(a + Math.cos(i * .785) * (r + 6), b + Math.sin(i * .785) * (r + 6)); g.lineTo(a + Math.cos(i * .785) * (r + 12), b + Math.sin(i * .785) * (r + 12)); g.stroke(); } };
    if (kind === 'sun') sun(0, 0, 13); else { if (kind === 'part') sun(12, -12, 10); cloud(kind === 'part' || kind === 'snow' ? '#e6ebef' : '#aeb8c1'); if (kind === 'rain' || kind === 'storm') { g.strokeStyle = '#5db1ff'; g.lineWidth = 4; for (const a of [-10, 3, 16]) { g.beginPath(); g.moveTo(a, 22); g.lineTo(a - 5, 32); g.stroke(); } } if (kind === 'storm') { g.fillStyle = '#ffc933'; g.beginPath(); g.moveTo(6, 8); g.lineTo(-6, 26); g.lineTo(2, 26); g.lineTo(-3, 40); g.lineTo(13, 20); g.lineTo(5, 20); g.fill(); } if (kind === 'snow') { g.fillStyle = '#fff'; for (const a of [-10, 3, 16]) { g.beginPath(); g.arc(a, 26 + (a === 3 ? 6 : 0), 4, 0, 7); g.fill(); } } } g.restore(); };
  /** The stop's name, day and weather, under the map or the picture. */
  const label = (s, a, up = 0) => { if (a <= 0) return; g.save(); g.globalAlpha *= soft(a); g.font = `700 54px ${F}`; const y = words(s.label, W / 2, 1085 + up, g.measureText(s.label).width > W - 80 ? 42 : 54, { align: 'center', most: 2 }), w = sky.get(s.id); words(day(s), W / 2, y + 2, 30, { w: 400, color: '#cfd5da', align: 'center' }); if (w) { g.font = `600 34px ${F}`; const wide = g.measureText(w.text).width; ICON(w.icon, W / 2 - wide / 2 - 14, y + 50); words(w.text, W / 2 + 30, y + 62, 34, { w: 600, align: 'center' }); } g.restore(); };
  /** A picture, a video or a note, like a print laid on the map. */
  const print = (x, a, part) => {
    if (a <= 0) return; const m = media.get(x.id), iw = m?.videoWidth || m?.naturalWidth, ih = m?.videoHeight || m?.naturalHeight; if (x.k !== 'note' && !iw) return; g.save(); g.globalAlpha *= soft(a); g.translate(W / 2, 565); g.rotate(x.tilt * .018); const z = .94 + .06 * ease(soft(a)) + .025 * part; g.scale(z, z); g.shadowColor = '#000a'; g.shadowBlur = 30; g.fillStyle = '#fdfcf8';
    if (x.k === 'note') { g.font = `400 40px ${F}`; const n = wrap(g, x.text, 520, 13).length, h = Math.max(220, n * 48 + 110); g.fillRect(-310, -h / 2, 620, h); g.shadowColor = 'transparent'; words(x.text, -260, -h / 2 + 88, 40, { w: 400, color: '#1b1b1b', width: 520, most: 13 }); }
    else { const k = Math.min(620 / iw, 850 / ih), w = iw * k, h = ih * k; g.fillRect(-w / 2 - 14, -h / 2 - 14, w + 28, h + 28); g.shadowColor = 'transparent'; g.drawImage(m, -w / 2, -h / 2, w, h); } g.restore();
  };
  const isShow = x => x && /^(pic|clip|note)$/.test(x.k);
  return (x, t) => {
    const part = soft(t / x.s), i = list.indexOf(x), prev = list[i - 1], next = list[i + 1], spot = x.stop && flat(...C.at(legs[x.leg].road, x.mile)), first = prev?.k === 'title'; g.globalAlpha = 1;
    if (x.k === 'title') { g.fillStyle = '#000'; g.fillRect(0, 0, W, H); g.save(); g.translate(W / 2, 600); const z = .92 + .08 * ease(part); g.scale(z, z); g.globalAlpha = Math.min(soft(t / .9), soft((x.s - t) / .5)); words(x.title, 0, 0, 84, { w: 900, align: 'center', most: 4, width: 620 }); g.restore(); return; }
    if (x.k === 'leg') { map(x.leg, 0, null, 0); total(x.sum); g.fillStyle = '#000'; g.globalAlpha = .8 * Math.min(soft(t / .4), soft((x.s - t) / .4)); g.fillRect(0, 0, W, H); words(x.title, W / 2, 620, 72, { w: 900, align: 'center' }); g.globalAlpha = 1; return; }
    if (x.k === 'end') { map(x.leg, x.mile, null, 0); const a = soft((t - .5) / .9); g.globalAlpha = a; g.fillStyle = '#000'; g.fillRect(0, 0, W, H); g.globalAlpha = 1; let y = words(x.done ? 'The end' : 'Our trip so far', W / 2, 480, 76, { w: 900, align: 'center', a }) + 24; for (const l of [x.miles >= 1 && `${Math.round(x.miles).toLocaleString()} miles`, x.stops && `${x.stops} ${x.stops === 1 ? 'stop' : 'stops'}`, x.pics && `${x.pics} ${x.pics === 1 ? 'picture' : 'pictures'}`].filter(Boolean)) y = words(l, W / 2, y + 16, 44, { w: 400, align: 'center', a }); words('Road from OpenStreetMap. ' + (sky.size ? 'Weather from Open-Meteo.com.' : ''), W / 2, 1230, 22, { w: 400, color: '#9aa3ab', align: 'center', a }); return; }
    if (x.k === 'go') { map(x.leg, x.from + (x.mile - x.from) * ease(part), null, 0); total(x.sum); return; }
    if (x.k === 'miles') {   // the miles for this stretch show up big, then fly up into the total
      map(x.leg, x.mile, null, 0, part); const f = ease(soft((t - .8) / .7)), n = (a, b) => a + (b - a) * f, big = pop(t / .35); total(f < 1 ? x.was : x.sum); if (f < 1) { g.save(); g.translate(n(W / 2, W - 110), n(960, 70)); g.scale(big * n(1, .4), big * n(1, .4)); words(`+${x.add.toLocaleString()} ${x.add === 1 ? 'mile' : 'miles'}`, 0, 0, 96, { w: 900, align: 'center', most: 1, width: 1000, a: 1 - .5 * f }); g.restore(); } return;
    }
    if (x.k === 'name') { map(x.leg, x.mile, null, 0, part); total(x.sum); label(x.stop, Math.min(t / .4, (x.s - t) / .3), 30 * (1 - ease(soft(t / .4)))); }
    else if (x.k === 'in') { map(x.leg, x.mile, spot, ease(soft(t / 1.05)), part); total(x.sum); label(x.stop, (t - .5) / .5, 30 * (1 - ease(soft((t - .5) / .5)))); }
    else if (x.k === 'out') { map(x.leg, x.mile, spot, 1 - ease(part)); total(x.sum); if (isShow(prev)) print(prev, 1 - t / .35, 1); label(x.stop, 1 - t / .4); }
    else { map(x.leg, x.mile, spot, 1); g.fillStyle = '#0007'; g.globalAlpha = prev?.k === 'in' ? soft(t / .4) : 1; g.fillRect(0, 0, W, H); g.globalAlpha = 1; total(x.sum); label(x.stop, 1); if (isShow(prev) && t < .45) print(prev, 1 - t / .45, 1); print(x, t / .45, part); }
    if (first && t < .6) { g.globalAlpha = 1 - t / .6; g.fillStyle = '#000'; g.fillRect(0, 0, W, H); g.globalAlpha = 1; }
  };
}
/** A video picked on this phone, ready to play without sound inside the recap. */
const clipOf = file => new Promise((ok, no) => { const v = document.createElement('video'), url = URL.createObjectURL(file), fail = () => { v.remove(); URL.revokeObjectURL(url); no(Error('no video')); }, t = setTimeout(fail, 15000); v.muted = v.playsInline = true; v.setAttribute('muted', ''); v.setAttribute('playsinline', ''); v.preload = 'auto'; v.style.cssText = 'position:fixed;left:0;top:0;width:2px;height:2px;opacity:.01;pointer-events:none'; v.done = () => { v.pause(); v.remove(); URL.revokeObjectURL(url); }; v.onloadeddata = () => { clearTimeout(t); v.videoWidth ? ok(v) : fail(); }; v.onerror = () => { clearTimeout(t); fail(); }; v.src = url; document.body.append(v); v.load(); });
/** Make the video. legs: [{ name, v, miles, mileOf, photo }]. clips: [{ file, stop }]. Resolves to { blob, type, left, missing, lost, sky }, or null when stopped. */
export async function record({ title, legs: raw, clips = [], canvas, weather, onstep, signal }) {
  const both = raw.map(leg), legs = both.filter(l => l.stops.length), g = canvas.getContext('2d'), media = new Map(), files = new Map(), byStop = {}; canvas.width = W; canvas.height = H; let missing = 0, lost = 0, got = 0; g.fillRect(0, 0, W, H);
  const drop = () => { for (const id of files.keys()) { media.get(id)?.done(); media.delete(id); } }; onstep('Getting your map, weather and pictures…');
  const sky = await pastWeather(legs.flatMap(l => l.stops), weather, signal).catch(() => new Map());
  for (const [i, c] of clips.entries()) { if (signal.aborted) break; try { const v = await clipOf(c.file), id = 'clip' + i; v.done(); files.set(id, c.file); (byStop[c.stop] ||= []).push({ id, s: Number.isFinite(v.duration) ? Math.max(.5, v.duration) : CLIP }); } catch { lost++; } }
  const plan = scenes(title, both, byStop), data = new Map(), ids = plan.list.filter(x => x.k === 'pic'), photo = id => raw.find(l => l.v.items[id]).photo(id), todo = [...ids];
  await Promise.all([1, 2, 3, 4].map(async () => { while (todo.length && !signal.aborted) { const x = todo.shift(), d = await photo(x.id).catch(() => null); if (d) data.set(x.id, d); else missing++; onstep(`Getting your pictures, ${++got} of ${ids.length}…`); } })); if (signal.aborted) { drop(); return null; }
  // a picture that did not load leaves no blank in the video
  const list = plan.list.filter(x => x.k !== 'pic' || data.has(x.id)), total = clock(list), paint = painter(g, legs, list, media, sky), pics = list.filter(x => x.k === 'pic' || x.k === 'clip'); let closed = false;   // only a few pictures and videos are open at once, so the phone does not run out of room
  const near = async now => { for (const x of pics) { if (x.at + x.s < now - 2) { media.get(x.id)?.done?.(); media.delete(x.id); } else if (x.at < now + 8 && !media.has(x.id)) { media.set(x.id, null); await (x.k === 'clip' ? clipOf(files.get(x.id)) : image(data.get(x.id))).then(i => closed ? i.done?.() : media.set(x.id, i), () => {}); } } };
  await near(0); paint(list[0], 0); const type = KINDS.find(k => MediaRecorder.isTypeSupported(k)), stream = canvas.captureStream(30), rec = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: 2500000 }), parts = []; rec.ondataavailable = e => e.data.size && parts.push(e.data);
  let lock = null; const awake = () => navigator.wakeLock?.request('screen').then(l => { closed ? l.release() : lock = l; }, () => {}); awake();
  return new Promise((ok, no) => {
    let now = 0, before = performance.now(), i = 0, frame = 0, over = false, loading = false, film = null;
    const end = () => { if (rec.state !== 'inactive') rec.stop(); }, clean = () => { over = closed = true; cancelAnimationFrame(frame); document.removeEventListener('visibilitychange', seen); stream.getTracks().forEach(x => x.stop()); drop(); lock?.release().catch(() => {}); };
    const seen = () => { if (over) return; if (document.hidden) { cancelAnimationFrame(frame); film?.pause(); if (rec.state === 'recording') rec.pause(); } else { before = performance.now(); if (rec.state === 'paused') rec.resume(); film?.play().catch(() => {}); awake(); cancelAnimationFrame(frame); frame = requestAnimationFrame(step); } };
    const step = () => {
      if (over) return; if (signal.aborted) { rec.onstop = null; end(); clean(); return ok(null); } const n = performance.now(); now += Math.min(.25, (n - before) / 1000); before = n;
      if (now >= total) { over = true; return end(); } while (i < list.length - 1 && now >= list[i + 1].at) i++; const want = list[i].k === 'clip' ? media.get(list[i].id) : null; if (want !== film) { film?.pause(); film = want; film?.play().catch(() => {}); }
      try { paint(list[i], now - list[i].at); } catch (e) { rec.onstop = null; end(); clean(); return no(e); } { const left = Math.ceil((total - now) / 5) * 5; onstep(`Making your video. About ${left > 90 ? Math.round(left / 60) + ' minutes' : left + ' seconds'} left.`); }
      if (!loading) { loading = true; near(now).finally(() => { loading = false; }); } frame = requestAnimationFrame(step);
    };
    rec.onstop = () => { clean(); ok({ blob: new Blob(parts, { type: type.split(';')[0] }), type: type.split(';')[0], left: plan.left, missing, lost, sky: sky.size > 0 }); }; rec.onerror = e => { clean(); no(e.error || Error('The video stopped.')); };
    document.addEventListener('visibilitychange', seen); rec.start(1000); frame = requestAnimationFrame(step); if (document.hidden) seen();
  });
}
