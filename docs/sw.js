// After sw.js in Mabamba by soldierinwhite (GPL-3.0). Aerial photographs from the map service are never stored.
// Lets the installed game start without a connection. Our own files: newest from the network, the stored copy when offline.
// Libraries and fonts have fixed addresses, so the stored copy is always right.
const STORE = 'good-shots-2', LIBS = ['cdn.jsdelivr.net', 'fonts.googleapis.com', 'fonts.gstatic.com'];
const ours = u => u.origin === location.origin && u.href.startsWith(registration.scope), wanted = u => ours(u) || LIBS.includes(u.hostname);
addEventListener('install', () => skipWaiting());
addEventListener('activate', e => e.waitUntil((async () => { for (const k of await caches.keys()) if (k.startsWith('good-shots-') && k !== STORE) await caches.delete(k); await clients.claim(); })()));
const stored = async r => (await caches.open(STORE)).match(r, { ignoreVary: true });
const keep = async (r, res) => { if (res.ok) await (await caches.open(STORE)).put(r, res); };
const CODE = /(\/|\.(html|js|css|json|webmanifest))$/; // asked for afresh each time, past the browser's own cache: old and new files must never meet
const PATIENCE = 4000; // after this many ms on a bad line, a stored copy is good enough
const pass = (e, r, res) => { e.waitUntil(keep(r, res.clone()).catch(() => {})); return res; }; // hand it on at once, store it meanwhile
addEventListener('fetch', e => {
  const u = new URL(e.request.url); if (e.request.method !== 'GET' || !wanted(u)) return;
  if (!ours(u)) return e.respondWith((async () => (await stored(u.href)) || pass(e, u.href, await fetch(u.href, { mode: 'cors', credentials: 'omit' })))());
  e.respondWith((async () => {
    const code = e.request.mode === 'navigate' || CODE.test(u.pathname), net = fetch(e.request, code ? { cache: 'no-cache' } : {}).then(r => pass(e, e.request, r)), old = async () => await stored(e.request) || e.request.mode === 'navigate' && (await stored(u.origin + u.pathname) || await stored(registration.scope)) || null;
    e.waitUntil(net.catch(() => {}));
    const slow = new Promise(r => setTimeout(r, code ? PATIENCE * 4 : PATIENCE)).then(old); // a line that is there but does not deliver
    try { return await Promise.race([net.then(async r => r.status < 500 ? r : await old() || r), slow.then(h => h || net)]); } catch (err) { const hit = await old(); if (hit) return hit; throw err; }
  })());
});
// the very first visit loads before this worker is in charge, so the page hands over the list of what it used
addEventListener('message', e => { if (!Array.isArray(e.data?.keep)) return; e.waitUntil(Promise.allSettled(e.data.keep.map(async x => { const u = new URL(x); if (wanted(u) && !await stored(u.href)) await keep(u.href, await fetch(u.href, { mode: 'cors', credentials: 'omit' })); })).then(() => e.source?.postMessage({ kept: true }))); });
