// Makes a phone video small enough to send and share. It is played once into a new recording, so nothing hidden in the original file (like where it was filmed) comes along.
const KINDS = ['video/mp4;codecs=avc1.42E01F,mp4a.40.2', 'video/mp4', 'video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm'];
export const MOST = 60;   // seconds kept of one video
export const isFilm = f => f.type.startsWith('video/') || !f.type && /\.(mp4|mov|m4v|webm|3gp)$/i.test(f.name);
let sound = null;
/** Call this right in the tap that picked the files: phones only let sound start from a tap, and one batch shares it. */
export function warm() { try { if (!sound || sound.state === 'closed') sound = new (window.AudioContext || window.webkitAudioContext)(); sound.resume().catch(() => {}); } catch { sound = null; } }
/** Resolves to { blob, poster, secs, silent, cut }. onstep(seconds left) runs as it goes, with 0 when the phone wants a tap before it goes on. Takes as long as the video does, and waits while the page is hidden. */
export async function squeeze(file, onstep = () => {}) {
  const type = window.MediaRecorder && HTMLCanvasElement.prototype.captureStream && KINDS.find(k => MediaRecorder.isTypeSupported(k)); if (!type) throw Error('This browser can’t add videos. Try an up-to-date Chrome or Safari.');
  const v = document.createElement('video'), url = URL.createObjectURL(file); let lock = null, from = null, over = false, frame = 0, watch = 0, rec = null, stream = null; const noOpen = () => Error('This phone could not open that video.');
  const awake = () => navigator.wakeLock?.request('screen').then(l => { over ? l.release() : lock = l; }, () => {});
  v.playsInline = true; v.setAttribute('playsinline', ''); v.preload = 'auto'; v.style.cssText = 'position:fixed;left:0;top:0;width:2px;height:2px;opacity:.01;pointer-events:none';
  let seen = () => {}, tap = () => {};
  try {
    warm(); if (sound) await Promise.race([sound.resume().catch(() => {}), new Promise(r => setTimeout(r, 800))]);
    await new Promise((ok, no) => { const t = setTimeout(() => no(noOpen()), 20000); v.onloadeddata = () => { clearTimeout(t); v.videoWidth ? ok() : no(noOpen()); }; v.onerror = () => { clearTimeout(t); no(noOpen()); }; v.src = url; document.body.append(v); v.load(); });
    const long = Number.isFinite(v.duration) ? v.duration : 0, goal = Math.min(MOST, long || MOST), k = Math.min(1, 1280 / Math.max(v.videoWidth, v.videoHeight), 720 / Math.min(v.videoWidth, v.videoHeight)), c = document.createElement('canvas'), even = n => Math.max(2, Math.round(n * k / 2) * 2), g = c.getContext('2d'), parts = []; c.width = even(v.videoWidth); c.height = even(v.videoHeight);
    stream = c.captureStream(30); let silent = true;
    if (sound?.state === 'running') { const to = sound.createMediaStreamDestination(); from = sound.createMediaElementSource(v); from.connect(to); stream.addTrack(to.stream.getAudioTracks()[0]); silent = false; } else v.muted = true;
    const draw = () => g.drawImage(v, 0, 0, c.width, c.height), still = () => { for (const q of [.75, .5, .3]) { const d = c.toDataURL('image/jpeg', q); if (d.length < 600000) return d; } throw Error('That video is too big.'); }; draw(); let poster = still(), posed = false;
    try { await v.play(); } catch { v.muted = silent = true; await v.play().catch(() => { throw noOpen(); }); } awake();
    rec = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: 2000000, audioBitsPerSecond: 96000 }); rec.ondataavailable = e => e.data.size && parts.push(e.data);
    const secs = await new Promise((ok, no) => {
      let at = -1, stuck = 0, last = 0, ask = false; const end = () => { if (over) return; over = true; last = v.currentTime; rec.onstop = () => ok(last); rec.state === 'inactive' ? ok(last) : rec.stop(); };
      const step = () => { if (over) return; draw(); if (!posed && v.currentTime > .5) { posed = true; poster = still(); } if (v.ended || v.currentTime >= goal) return end(); onstep(Math.max(1, Math.ceil(goal - v.currentTime))); frame = requestAnimationFrame(step); };
      seen = () => { if (over) return; if (document.hidden) { cancelAnimationFrame(frame); v.pause(); if (rec.state === 'recording') rec.pause(); } else { if (!silent) sound.resume().catch(() => {}); v.play().then(() => { if (over || document.hidden) return; ask = false; stuck = 0; if (rec.state === 'paused') rec.resume(); awake(); cancelAnimationFrame(frame); frame = requestAnimationFrame(step); }, () => { if (!over && !document.hidden) { ask = true; onstep(0); } }); } }; tap = () => { if (ask) seen(); };
      watch = setInterval(() => { if (document.hidden || ask) return; if (v.currentTime !== at) { at = v.currentTime; stuck = 0; } else if (++stuck > 12) { over = true; no(noOpen()); } }, 1000);
      v.onended = end; v.onerror = () => { over = true; no(noOpen()); }; rec.onerror = () => { over = true; no(Error('That video did not finish.')); }; document.addEventListener('visibilitychange', seen); document.addEventListener('click', tap); rec.start(1000); frame = requestAnimationFrame(step); if (document.hidden) seen();
    });
    const blob = new Blob(parts, { type: type.split(';')[0] }); if (!blob.size) throw noOpen(); if (blob.size > 26000000) throw Error('That video is too big.'); return { blob, poster, secs: Math.max(.5, Math.round(secs * 10) / 10), silent, cut: long > MOST + 1 };
  } finally { over = true; clearInterval(watch); cancelAnimationFrame(frame); document.removeEventListener('visibilitychange', seen); document.removeEventListener('click', tap); if (rec && rec.state !== 'inactive') { rec.onstop = null; rec.stop(); } stream?.getTracks().forEach(t => t.stop()); v.pause(); v.remove(); URL.revokeObjectURL(url); from?.disconnect(); lock?.release().catch(() => {}); }
}
