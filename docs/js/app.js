// After app.js in Mabamba by soldierinwhite (GPL-3.0).
// Tablets and phones: full screen, a screen that stays awake, the Android back button, and playing offline once installed.
const quiet = p => { try { Promise.resolve(p).catch(() => {}); } catch {} };
const installed = () => ['fullscreen', 'standalone'].some(m => matchMedia(`(display-mode: ${m})`).matches);

export function createApp({ touch, playing, back }) {
  const framed = window.top !== window; let lamp = null, armed = false;
  async function stayAwake() { if (lamp || !playing() || document.hidden || !navigator.wakeLock) return; try { lamp = await navigator.wakeLock.request('screen'); lamp.addEventListener('release', () => { lamp = null; }); } catch {} }
  document.addEventListener('visibilitychange', stayAwake);
  // Back lowers the camera or closes the notebook. With nothing left to close, it leaves the game as usual.
  const arm = () => { if (!armed && !framed && touch()) { armed = true; history.pushState({ flying: 1 }, ''); } };
  if (!framed) addEventListener('popstate', () => { armed = false; if (back()) arm(); });
  if (!framed && navigator.serviceWorker && isSecureContext) quiet(navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).then(r => r.update()));
  return {
    arm,
    start() { // called from a tap, which is what full screen needs
      stayAwake(); const root = document.documentElement;
      if (touch() && !installed() && !document.fullscreenElement && root.requestFullscreen) try { root.requestFullscreen({ navigationUI: 'hide' }).then(() => screen.orientation?.lock?.('landscape')).catch(() => {}); } catch {}
    },
    loaded() { if (!framed && navigator.serviceWorker) quiet(navigator.serviceWorker.ready.then(r => r.active?.postMessage({ keep: [new URL('./', location.href).href, location.origin + location.pathname, ...new Set(performance.getEntriesByType('resource').map(e => e.name).filter(n => n.startsWith('http')))] }))); },
  };
}
