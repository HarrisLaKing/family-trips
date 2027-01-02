// Keeps the page itself on the phone so it opens with no signal. Trip data is kept by store.js, never here.
const C = 'family-trips-10', FILES = ['./', 'app.js', 'core.js', 'places.js', 'finder.js', 'weather.js', 'interview.js', 'tryout.js', 'reroute.js', 'recap.js', 'states.js', 'film.js', 'cities.js', 'store.js', 'config.js', 'style.css', 'vendor/leaflet.js', 'vendor/leaflet.css'];
self.addEventListener('install', e => { self.skipWaiting(); e.waitUntil(caches.open(C).then(c => c.addAll(FILES))); });
self.addEventListener('activate', e => e.waitUntil((async () => { for (const k of await caches.keys()) if (k.startsWith('family-trips-') && k !== C) await caches.delete(k); await self.clients.claim(); })()));
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url); if (e.request.method !== 'GET' || u.origin !== location.origin || /\/(data|sights)\//.test(u.pathname)) return;   // finder.js keeps the place lists itself
  e.respondWith((async () => { const c = await caches.open(C); try { const r = await fetch(e.request, { signal: AbortSignal.timeout(8000) }); if (r.ok) c.put(u.pathname, r.clone()); return r; } catch { return await c.match(u.pathname) || Response.error(); } })());
});
