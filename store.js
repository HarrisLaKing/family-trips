// One small storage adapter. Both versions offer: create, load, put, reroute, addPhoto, photo, waiting, sync, mine.
import cfg from './config.js';
import { forView, token } from './core.js';
const open = new Promise((ok, no) => { const r = indexedDB.open('family-trips', 1); r.onupgradeneeded = () => { for (const [n, k] of [['trips', 'key'], ['photos', 'key'], ['out', 'n']]) r.result.createObjectStore(n, { keyPath: k, autoIncrement: n === 'out' }); }; r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
/** Run steps in one transaction, so two quick taps can't overwrite each other. */
async function tx(names, fn) { const d = await open; return new Promise((ok, no) => { const t = d.transaction(names, 'readwrite'); let v; const wrap = n => new Proxy(t.objectStore(n), { get: (s, m) => (...a) => new Promise((y, z) => { const q = s[m](...a); q.onsuccess = () => y(q.result); q.onerror = () => z(q.error); }) }); fn(...names.map(wrap)).then(x => v = x, e => { try { t.abort(); } catch {} no(e); }); t.oncomplete = () => ok(v); t.onerror = t.onabort = () => no(t.error || Error('not saved')); }); }
const merge = (rec, patches) => { for (const p of patches) rec.items[p.id] = { ...rec.items[p.id], ...p }; return rec; };
const find = async (trips, tok) => (await trips.getAll()).find(r => r.edit === tok || r.view === tok);

export const phone = {
  shared: false,
  async create(trip, items) { const rec = merge({ key: token(), edit: token(), view: token(), trip, items: {} }, items); await tx(['trips'], t => t.put(rec)); return { edit: rec.edit, view: rec.view }; },
  async load(tok) { const r = await tx(['trips'], t => find(t, tok)); if (!r) return null; return r.edit === tok ? { role: 'edit', trip: r.trip, items: r.items, view: r.view } : forView(r); },
  async put(tok, patches) { await tx(['trips'], async t => { const r = await find(t, tok); if (!r || r.edit !== tok) throw Error('This link can only look.'); await t.put(merge(r, patches)); }); },
  async reroute(tok, was, trip, patches) { await tx(['trips'], async t => { const r = await find(t, tok); if (!r || r.edit !== tok) throw Error('This link can only look.'); Object.assign(r.trip, trip); await t.put(merge(r, patches)); }); },
  async addPhoto(tok, item, image) { await tx(['trips', 'photos'], async (t, p) => { const r = await find(t, tok); if (!r || r.edit !== tok) throw Error('This link can only look.'); await p.put({ key: item.id, image }); await t.put(merge(r, [item])); }); },
  async photo(tok, id) { const v = await this.load(tok); if (!v || !v.items[id] || v.items[id].removed) return null; const p = await tx(['photos'], s => s.get(id)); return p ? p.image : null; },
  async waiting() { return 0; }, async sync() {},
  async mine() { return (await tx(['trips'], t => t.getAll())).filter(r => r.edit && r.trip).map(r => ({ edit: r.edit, view: r.view, title: (r.items.settings || {}).title || r.trip.title })); }
};

class Refused extends Error {}
async function rpc(name, body, ms = 20000) {
  const r = await fetch(`${cfg.supabase.url}/rest/v1/rpc/${name}`, { method: 'POST', credentials: 'omit', headers: { 'Content-Type': 'application/json', apikey: cfg.supabase.key, Authorization: 'Bearer ' + cfg.supabase.key }, body: JSON.stringify(body), signal: AbortSignal.timeout(ms) });
  if (r.ok) return r.status === 204 ? null : r.json();
  const j = await r.json().catch(() => ({})); throw r.status >= 400 && r.status < 500 && ![401, 408, 429].includes(r.status) ? new Refused(j.message || 'Not accepted.') : Error('offline');
}
let syncing = null, sent = 0;
export const online = {
  shared: true,
  async create(trip, items) { const r = await rpc('create_trip', { p_trip: trip, p_items: items }); await this.load(r.edit_token); await tx(['trips'], async t => { const x = await t.get(r.edit_token); if (x) await t.put({ ...x, view: r.view_token }); }); return { edit: r.edit_token, view: r.view_token }; },
  async load(tok) {
    let fresh; try { for (let i = 0, n; i < 5; i++) { n = sent; fresh = await rpc('load_trip', { p_token: tok }); if (!fresh) return null; if (n === sent) break; } /* a change landed while loading, so this copy may predate it: ask again */ } catch (e) { if (e instanceof Refused) return null; }
    return tx(['trips', 'out'], async (t, o) => {
      const old = await t.get(tok), out = (await o.getAll()).filter(x => x.tok === tok), refused = out.filter(x => x.refused).map(x => ({ n: x.n, why: x.refused, text: x.patches.map(p => p.text).filter(Boolean).join(' '), picture: !!x.image }));
      if (!fresh) return old ? { role: old.role, trip: old.trip, items: old.items, view: old.view, stale: true, refused } : { offline: true };
      const rec = { key: tok, edit: fresh.role === 'edit' ? tok : null, view: fresh.view || (old || {}).view, role: fresh.role, trip: fresh.trip, items: fresh.items };
      for (const x of out) if (!x.refused) merge(rec, x.patches);      // changes still waiting on this phone stay visible
      await t.put(rec); return { role: rec.role, trip: rec.trip, items: rec.items, view: rec.view, refused };
    });
  },
  async put(tok, patches) { await tx(['trips', 'out'], async (t, o) => { const r = await t.get(tok); if (!r || r.role !== 'edit') throw Error('This link can only look.'); await o.add({ tok, patches }); await t.put(merge(r, patches)); }); this.sync(); },
  /** Swap the road and move its stops, all or nothing. Needs signal, and anything still waiting on this phone goes first. */
  async reroute(tok, was, trip, patches) { await this.sync(); if (await this.waiting()) throw Error('offline'); await rpc('save_route', { p_token: tok, p_was: was, p_trip: trip, p_items: patches }, 45000); sent++; },
  async addPhoto(tok, item, image) { await tx(['trips', 'photos', 'out'], async (t, p, o) => { const r = await t.get(tok); if (!r || r.role !== 'edit') throw Error('This link can only look.'); await p.put({ key: item.id, image }); await o.add({ tok, patches: [item], image }); await t.put(merge(r, [item])); }); this.sync(); },
  async photo(tok, id) { const p = await tx(['photos'], s => s.get(id)); if (p) return p.image; try { const image = await rpc('get_photo', { p_token: tok, p_item_key: id }); if (image) await tx(['photos'], s => s.put({ key: id, image })); return image; } catch { return null; } },
  async waiting() { return (await tx(['out'], o => o.getAll())).filter(x => !x.refused).length; },
  async retry(n) { await tx(['out'], async o => { const x = await o.get(n); if (x) { delete x.refused; await o.put(x); } }); await this.sync(); },
  async discard(n) { await tx(['out'], o => o.delete(n)); },
  /** Send waiting changes in order. A change the server refuses is kept aside and reported, never dropped silently. */
  sync() {
    return syncing ||= (async () => { let problem = ''; try { for (;;) {
      const x = (await tx(['out'], o => o.getAll())).find(y => !y.refused); if (!x) break;
      try { x.image ? await rpc('save_photo', { p_token: x.tok, p_item: x.patches[0], p_image: x.image }, 90000) : await rpc('save_items', { p_token: x.tok, p_items: x.patches }); sent++; await tx(['out'], o => o.delete(x.n)); }
      catch (e) { if (!(e instanceof Refused)) throw e; await tx(['out'], o => o.put({ ...x, refused: e.message })); problem = e.message; }
    } } catch { problem = 'offline'; } finally { syncing = null; } dispatchEvent(new CustomEvent('synced', { detail: problem })); })();
  },
  async mine() { return phone.mine(); }
};
export default cfg.storage === 'online' ? online : phone;
