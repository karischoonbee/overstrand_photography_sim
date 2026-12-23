// Saved trips. The trip being played lives in localStorage (main.js); the shelf of saved ones lives in IndexedDB, which has far more room.
// Two stores: 'cards' is what the list shows, 'trips' holds the trip itself with its pictures.
const NAME = 'mabamba-trips', FORMAT = 'mabamba-trip';
const done = r => new Promise((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
let opening = null;
const open = () => opening ??= new Promise((ok, no) => {
  const r = indexedDB.open(NAME, 1); r.onupgradeneeded = () => { r.result.createObjectStore('cards', { keyPath: 'id' }); r.result.createObjectStore('trips'); };
  r.onsuccess = () => { r.result.onversionchange = () => { r.result.close(); opening = null; }; ok(r.result); }; r.onerror = () => no(r.error); r.onblocked = () => no(new Error('blocked'));
}).catch(e => { opening = null; throw e; });
async function write(work) { const t = (await open()).transaction(['cards', 'trips'], 'readwrite'), end = new Promise((ok, no) => { t.oncomplete = ok; t.onerror = t.onabort = () => no(t.error || new Error('not stored')); }); work(t.objectStore('cards'), t.objectStore('trips')); await end; }

const num = (x, d, lo = -Infinity, hi = Infinity) => Number.isFinite(x) ? Math.min(hi, Math.max(lo, x)) : d, text = (x, n) => typeof x === 'string' ? x.slice(0, n) : '';
const PICTURE = /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/;

// Everything that comes from a file or the shelf goes through here: only known fields, only sane values, only embedded pictures.
export function clean(o, ids) {
  if (!o || typeof o !== 'object') throw new Error('not a trip');
  const photos = {}; for (const id of ids) { const p = o.photos?.[id]; if (!p || typeof p !== 'object') continue; const score = num(p.score, 0, 0, 100);
    photos[id] = { url: typeof p.url === 'string' && (PICTURE.test(p.url) || p.url.startsWith('data:image/svg+xml,')) ? p.url : null, score, stars: Math.round(num(p.stars, 1, 1, 5)), special: !!p.special, notes: (Array.isArray(p.notes) ? p.notes : []).slice(0, 6).map(n => text(n, 80)).filter(Boolean), day: Math.round(num(p.day, 1, 1, 9999)), hour: num(p.hour, 7, 0, 24) }; if (!photos[id].url) delete photos[id]; }
  const seen = {}; for (const k in o.seen || {}) if (o.seen[k] && k.length < 40) seen[k] = 1;
  const at = o.pos, pos = at && [at.x, at.z, at.heading].every(Number.isFinite) ? { x: at.x, z: at.z, heading: at.heading } : null;
  return { hour: num(o.hour, 6.4, 0, 24), day: Math.round(num(o.day, 1, 1, 9999)), shots: Math.round(num(o.shots, 0, 0, 1e6)), finished: !!o.finished && ids.every(id => photos[id]), photos, seen, pos };
}
const card = (id, trip) => { const got = Object.values(trip.photos); return { id, at: Date.now(), day: trip.day, hour: trip.hour, count: got.length, stars: got.reduce((n, p) => n + p.stars, 0), cover: got.reduce((a, p) => !a || p.score > a.score ? p : a, null)?.url || null }; };

export const shelf = {
  async list() { return (await done((await open()).transaction('cards').objectStore('cards').getAll())).sort((a, b) => b.at - a.at); },
  async add(trip) { const copy = JSON.parse(JSON.stringify(trip)); let id = Date.now(); const have = new Set((await this.list()).map(c => c.id)); while (have.has(id)) id++; const c = card(id, copy); await write((cards, trips) => { cards.add(c); trips.add(copy, id); }); try { navigator.storage?.persist?.().catch(() => {}); } catch {} return c; }, // persist: ask the browser not to clear it when space runs low
  async get(id) { const t = await done((await open()).transaction('trips').objectStore('trips').get(id)); if (!t) throw new Error('gone'); return t; },
  remove(id) { return write((cards, trips) => { cards.delete(id); trips.delete(id); }); },
};
export const toFile = trip => new Blob([JSON.stringify({ format: FORMAT, version: 1, trip })], { type: 'application/json' });
export async function fromFile(file, ids) { if (file.size > 40e6) throw new Error('too big'); const o = JSON.parse(await file.text()); if (o?.format !== FORMAT) throw new Error('not a trip'); return clean(o.trip, ids); }
