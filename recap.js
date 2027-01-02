// "Trip recap": plays the trip on a canvas and records it as a video, right on the phone. Nothing is sent anywhere.
// It is given only what the view-only link may see (C.forView), so the video is as safe to pass around as that link.
import * as C from './core.js';
const W = 720, H = 1280, MAP = { x: 0, y: 150, w: W, h: 620 }, INK = '#1b1b1b', GREEN = '#1f4d3a', PAPER = '#f6f5f1';
const LIMIT = 150, MOST = 80, rad = Math.PI / 180;
const day = s => new Date(s.arrived).toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric', timeZone: 'Etc/GMT' + (s.lon > 0 ? '-' : '+') + Math.min(12, Math.round(Math.abs(s.lon) / 15)) });
/** The road with miles on it, and how far along each reached stop is. Stops go in the order they were reached and never move backward. */
export function leg({ name, v, miles, mileOf = () => null }) {
  const line = v.trip.routePublic; let long = 0; for (let i = 1; i < line.length; i++) long += C.dist(line[i - 1], line[i]); const total = miles || long, road = C.thin(line, total), items = Object.values(v.items); let at = 0;
  const stops = items.filter(i => i.kind === 'stop' && i.arrived).sort((a, b) => a.arrived < b.arrived ? -1 : 1).map(s => {
    let m = s.start ? 0 : s.end ? total : mileOf(s.id); if (m == null) { let best = Infinity; for (const p of road) if (p[2] >= at) { const x = C.dist([s.lat, s.lon], p) + (p[2] - at) * .01; if (x < best) { best = x; m = p[2]; } } }
    at = Math.min(total, Math.max(at, m ?? at)); const mine = k => items.filter(i => i.kind === k && i.stop === s.id).sort((a, b) => a.at < b.at ? -1 : 1); return { ...s, label: s.name || s.town, mile: at, pics: mine('photo'), notes: mine('note').filter(n => n.text) };
  });
  return { name, road, stops, miles: at, done: stops.some(s => s.end) };
}
/** What the video shows, in order, and for how long. Long trips get shorter looks at each picture, and past a point only some of the pictures. */
export function scenes(title, legs) {
  const whole = legs.length > 0 && legs.every(l => l.done); legs = legs.filter(l => l.stops.length); const all = legs.flatMap(l => l.stops.flatMap(s => s.pics)), keep = new Set(all.length > MOST ? Array.from({ length: MOST }, (_, i) => all[Math.floor(i * all.length / MOST)].id) : all.map(p => p.id)), out = [{ k: 'title', title, s: 3 }];
  legs.forEach((l, n) => { if (legs.length > 1) out.push({ k: 'leg', leg: n, title: l.name, s: 2 }); let from = 0; for (const s of l.stops) { const pics = s.pics.filter(p => keep.has(p.id)); if (s.mile - from > 1) out.push({ k: 'go', leg: n, from, to: s.mile, stop: s, s: 1.3 }); out.push({ k: 'stop', leg: n, stop: s, s: pics.length || s.notes.length ? .8 : 1.1 }, ...pics.map(p => ({ k: 'pic', leg: n, stop: s, id: p.id, s: 2.6 })), ...s.notes.slice(0, 3).map(x => ({ k: 'note', leg: n, stop: s, text: x.text, s: Math.min(4.5, 2 + x.text.length / 60) }))); from = s.mile; } });
  out.push({ k: 'end', s: 4, miles: legs.reduce((a, l) => a + l.miles, 0), stops: legs.reduce((a, l) => a + l.stops.filter(s => !s.start && !s.end).length, 0), pics: all.length, done: whole });
  const slow = out.filter(x => x.k === 'pic' || x.k === 'note'), sum = a => a.reduce((t, x) => t + x.s, 0), k = Math.max(.55, Math.min(1, (LIMIT - sum(out) + sum(slow)) / (sum(slow) || 1))); slow.forEach(x => { x.s *= k; });
  let t = 0; for (const x of out) { x.at = t; t += x.s; } return { list: out, total: t, left: all.length - keep.size };
}
const KINDS = ['video/mp4;codecs=avc1.42E01F', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'];
export const canRecord = () => !!(window.MediaRecorder && HTMLCanvasElement.prototype.captureStream && KINDS.some(k => MediaRecorder.isTypeSupported(k)));
const world = (lat, lon) => [(lon + 180) / 360, (1 - Math.log(Math.tan(lat * rad) + 1 / Math.cos(lat * rad)) / Math.PI) / 2];
const image = (src, cross) => new Promise((ok, no) => { const i = new Image(), t = setTimeout(() => no(Error('slow')), 15000); if (cross) i.crossOrigin = 'anonymous'; i.onload = () => { clearTimeout(t); ok(i); }; i.onerror = () => { clearTimeout(t); no(Error('no picture')); }; i.src = src; });
/** The map behind the line, drawn once. With no signal it is a plain background. */
async function backdrop(legs, tiles) {
  const pts = legs.flatMap(l => l.road).map(p => world(p[0], p[1])), xs = pts.map(p => p[0]), ys = pts.map(p => p[1]), x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  const size = Math.min((MAP.w - 110) / Math.max(x1 - x0, 1e-5), (MAP.h - 110) / Math.max(y1 - y0, 1e-5)), z = Math.max(1, Math.min(14, Math.round(Math.log2(size / 256)))), n = 2 ** z, cell = size / n, ox = (x0 + x1) / 2 * size - MAP.w / 2, oy = (y0 + y1) / 2 * size - MAP.h / 2;
  const c = document.createElement('canvas'); c.width = MAP.w; c.height = MAP.h; const g = c.getContext('2d'); g.fillStyle = '#dfe7ea'; g.fillRect(0, 0, MAP.w, MAP.h); const jobs = [];
  for (let x = Math.floor(ox / cell); x * cell < ox + MAP.w; x++) for (let y = Math.max(0, Math.floor(oy / cell)); y < n && y * cell < oy + MAP.h; y++) jobs.push(image(tiles.replace('{z}', z).replace('{x}', (x % n + n) % n).replace('{y}', y), true).then(i => g.drawImage(i, x * cell - ox, y * cell - oy, cell + .5, cell + .5), () => {}));
  await Promise.all(jobs); return { c, put: (lat, lon) => { const [a, b] = world(lat, lon); return [MAP.x + a * size - ox, MAP.y + b * size - oy]; } };
}
function wrap(g, text, width, most) {
  const out = []; let line = ''; for (let w of text.replace(/\s+/g, ' ').trim().split(' ')) { while (g.measureText(w).width > width && w.length > 1) { let n = w.length - 1; while (n > 1 && g.measureText(w.slice(0, n)).width > width) n--; if (line) { out.push(line); line = ''; } out.push(w.slice(0, n)); w = w.slice(n); } const next = line ? line + ' ' + w : w; if (g.measureText(next).width > width && line) { out.push(line); line = w; } else line = next; }
  if (line) out.push(line); if (out.length > most) { out.length = most; let l = out[most - 1]; while (l && g.measureText(l + '…').width > width) l = l.slice(0, -1); out[most - 1] = l.trimEnd() + '…'; } return out;
}
function painter(g, title, legs, map, pictures, credit) {
  const font = (n, w = 400) => { g.font = `${w} ${n}px system-ui, Arial, sans-serif`; }, words = (text, x, y, n, { w = 700, color = INK, most = 3, align = 'left', width = W - 80 } = {}) => { font(n, w); g.fillStyle = color; g.textAlign = align; const l = wrap(g, text, width, most); l.forEach((t, i) => g.fillText(t, x, y + i * n * 1.25)); return y + l.length * n * 1.25; };
  const line = (road, to, color, width) => { g.beginPath(); road.forEach((p, i) => { if (p[2] <= to) g[i ? 'lineTo' : 'moveTo'](...map.put(p[0], p[1])); }); if (to > 0) g.lineTo(...map.put(...C.at(road, to))); g.strokeStyle = color; g.lineWidth = width; g.lineJoin = g.lineCap = 'round'; g.stroke(); };
  const card = color => { g.fillStyle = color; g.fillRect(0, 0, W, H); };
  const mapScene = (n, mile, stop, arrived) => {
    card(PAPER); words(title, 40, 90, 40, { most: 1 }); g.drawImage(map.c, MAP.x, MAP.y); g.save(); g.beginPath(); g.rect(MAP.x, MAP.y, MAP.w, MAP.h); g.clip();
    legs.forEach((l, i) => { if (i < n) { line(l.road, l.miles, '#fff', 10); line(l.road, l.miles, '#6b8f80', 6); } }); const l = legs[n]; line(l.road, mile, '#fff', 13); line(l.road, mile, GREEN, 8);
    for (const s of l.stops) if (s.mile <= mile && (arrived || s !== stop)) { g.beginPath(); g.arc(...map.put(s.lat, s.lon), 7, 0, 7); g.fillStyle = '#fff'; g.fill(); g.lineWidth = 4; g.strokeStyle = GREEN; g.stroke(); }
    g.beginPath(); g.arc(...map.put(...C.at(l.road, mile)), 15, 0, 7); g.fillStyle = '#c77700'; g.fill(); g.lineWidth = 5; g.strokeStyle = '#fff'; g.stroke(); g.restore();
    font(17); g.textAlign = 'right'; const cw = g.measureText(credit).width; g.fillStyle = '#ffffffcc'; g.fillRect(W - cw - 16, MAP.y + MAP.h - 28, cw + 16, 28); g.fillStyle = '#333'; g.fillText(credit, W - 8, MAP.y + MAP.h - 8);
    if (legs.length > 1) words(l.name, 40, 830, 28, { color: '#555', most: 1 }); if (stop) { const y = words((arrived ? '' : 'To ') + stop.label, 40, 895, 52, { most: 3 }); if (arrived) words(day(stop), 40, y + 10, 32, { w: 400, color: '#555' }); }
  };
  return (x, part) => {
    if (x.k === 'title') { card(GREEN); let y = words(x.title, W / 2, 520, 72, { color: '#fff', align: 'center', most: 4 }); const a = legs[0]?.stops[0], b = legs.at(-1)?.stops.at(-1); if (a && b) words(day(a) === day(b) ? day(a) : `${day(a)} to ${day(b)}`, W / 2, y + 20, 34, { w: 400, color: '#e5efe9', align: 'center' }); }
    else if (x.k === 'leg') { card(GREEN); words(x.title, W / 2, 620, 64, { color: '#fff', align: 'center' }); }
    else if (x.k === 'go') mapScene(x.leg, x.from + (x.to - x.from) * (part < .5 ? 2 * part * part : 1 - (2 - 2 * part) ** 2 / 2), x.stop, false);
    else if (x.k === 'stop') mapScene(x.leg, x.stop.mile, x.stop, true);
    else if (x.k === 'pic') { const i = pictures.get(x.id); card('#111'); if (i) { const k = Math.min(W / i.naturalWidth, 1060 / i.naturalHeight) * (1 + .04 * part), w = i.naturalWidth * k, h = i.naturalHeight * k; g.save(); g.beginPath(); g.rect(0, 0, W, 1080); g.clip(); g.drawImage(i, (W - w) / 2, (1080 - h) / 2, w, h); g.restore(); } const y = words(x.stop.label, 40, 1145, 40, { color: '#fff', most: 1 }); words(day(x.stop), 40, y + 2, 28, { w: 400, color: '#ccc' }); }
    else if (x.k === 'note') { card(PAPER); g.fillStyle = GREEN; g.fillRect(40, 330, 8, 620); words(x.text, 76, 380, 44, { w: 400, most: 11, width: W - 130 }); const y = words(x.stop.label, 40, 1040, 36, { most: 1 }); words(day(x.stop), 40, y + 4, 28, { w: 400, color: '#555' }); }
    else { card(GREEN); let y = words(x.done ? 'The end' : 'Our trip so far', W / 2, 460, 68, { color: '#fff', align: 'center' }) + 30; for (const t of [x.miles >= 1 && `About ${(x.miles < 100 ? Math.round(x.miles) : Math.round(x.miles / 10) * 10).toLocaleString()} miles`, x.stops && `${x.stops} ${x.stops === 1 ? 'stop' : 'stops'}`, x.pics && `${x.pics} ${x.pics === 1 ? 'picture' : 'pictures'}`].filter(Boolean)) y = words(t, W / 2, y + 16, 42, { w: 400, color: '#fff', align: 'center' }); }
  };
}
/** Make the video. legs: [{ name, v, miles, mileOf, photo }]. Resolves to { blob, type, left, missing }, or null when stopped. */
export async function record({ title, legs: raw, canvas, tiles, credit, onstep, signal }) {
  const both = raw.map(leg), legs = both.filter(l => l.stops.length), plan = scenes(title, both), g = canvas.getContext('2d'), ready = new Map(), data = new Map(), ids = plan.list.filter(x => x.k === 'pic'); canvas.width = W; canvas.height = H; let missing = 0, got = 0;
  onstep('Getting your map and pictures…'); const map = await backdrop(legs, tiles), photo = id => raw.find(l => l.v.items[id]).photo(id), todo = [...ids];
  await Promise.all([1, 2, 3, 4].map(async () => { while (todo.length && !signal.aborted) { const x = todo.shift(), d = await photo(x.id).catch(() => null); if (d) data.set(x.id, d); else missing++; onstep(`Getting your pictures, ${++got} of ${ids.length}…`); } })); if (signal.aborted) return null;
  // a picture that did not load leaves no blank in the video
  const list = plan.list.filter(x => x.k !== 'pic' || data.has(x.id)); let t = 0; for (const x of list) { x.at = t; t += x.s; } const total = t, paint = painter(g, title, legs, map, ready, credit), pics = list.filter(x => x.k === 'pic');
  const near = async now => { for (const x of pics) { if (x.at + x.s < now - 1) ready.delete(x.id); else if (x.at < now + 8 && !ready.has(x.id)) { ready.set(x.id, null); await image(data.get(x.id)).then(i => ready.set(x.id, i), () => {}); } } };
  await near(0); paint(list[0], 0); const type = KINDS.find(k => MediaRecorder.isTypeSupported(k)), stream = canvas.captureStream(30), rec = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: 2500000 }), parts = []; rec.ondataavailable = e => e.data.size && parts.push(e.data);
  let lock = null; const awake = () => navigator.wakeLock?.request('screen').then(l => { lock = l; }, () => {}); awake();
  return new Promise((ok, no) => {
    let now = 0, before = performance.now(), i = 0, frame = 0, over = false, loading = false;
    const clean = () => { over = true; cancelAnimationFrame(frame); document.removeEventListener('visibilitychange', seen); stream.getTracks().forEach(x => x.stop()); lock?.release().catch(() => {}); };
    const end = () => { if (rec.state !== 'inactive') rec.stop(); };
    const seen = () => { if (over) return; if (document.hidden) { cancelAnimationFrame(frame); if (rec.state === 'recording') rec.pause(); } else { before = performance.now(); if (rec.state === 'paused') rec.resume(); awake(); cancelAnimationFrame(frame); frame = requestAnimationFrame(step); } };
    const step = () => {
      if (over) return; if (signal.aborted) { rec.onstop = null; end(); clean(); return ok(null); } const n = performance.now(); now += Math.min(.25, (n - before) / 1000); before = n;
      if (now >= total) { over = true; return end(); } while (i < list.length - 1 && now >= list[i + 1].at) i++; try { paint(list[i], Math.min(1, (now - list[i].at) / list[i].s)); } catch (e) { rec.onstop = null; end(); clean(); return no(e); } { const left = Math.ceil((total - now) / 5) * 5; onstep(`Making your video. About ${left > 90 ? Math.round(left / 60) + ' minutes' : left + ' seconds'} left.`, now / total); }
      if (!loading) { loading = true; near(now).finally(() => { loading = false; }); } frame = requestAnimationFrame(step);
    };
    rec.onstop = () => { clean(); ok({ blob: new Blob(parts, { type: type.split(';')[0] }), type: type.split(';')[0], left: plan.left, missing }); }; rec.onerror = e => { clean(); no(e.error || Error('The video stopped.')); };
    document.addEventListener('visibilitychange', seen); rec.start(1000); frame = requestAnimationFrame(step); if (document.hidden) seen();
  });
}
