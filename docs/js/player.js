// The photographer: looks around with the eye, or raises a camera with a 150-1200 mm lens. A raised camera is held on the spot it points at
// while the aeroplane moves, as a good photographer would, and follows a moving animal once the focus has locked on to it.
import * as THREE from 'three';
import { clamp, damp, lerp, noise2, angleDelta, LENS } from './shared.js';
export const fovOf = mm => 2 * Math.atan(12 / mm) * 180 / Math.PI, mmOf = fov => 12 / Math.tan(fov * Math.PI / 360);
const EYE = 60;
export function createPlayer({ camera, canvas, view, flight, terrain, ui, settings }) {
  const P = { raised: false, yaw: -1.05, pitch: -.35, auto: true, mm: 200, want: 200, k: 0, aim: new THREE.Vector3(), aimDist: 500, target: null, slide: 0, held: false, enabled: false, steady: false, hurry: false, shake: 0, moved: 0 };
  const dir = new THREE.Vector3(), e = new THREE.Euler(0, 0, 0, 'YXZ'), q = new THREE.Quaternion(), v = new THREE.Vector3(), old = new THREE.Vector3(), pan = new THREE.Vector3(), lag = new THREE.Vector3(), world = { yaw: 0, pitch: 0 };
  const toDir = (y, p, out) => out.set(-Math.sin(y) * Math.cos(p), Math.sin(p), -Math.cos(y) * Math.cos(p));
  // where the line of sight meets land or sea
  function hit(d, out) { const o = camera.position; const up = d.y > -.004; if (d.y > .35) return out.copy(o).addScaledVector(d, 15000); const far = up ? 15000 : Math.min(16000, o.y / -d.y); let a = 0, b = far, s = Math.max(40, far / 40); for (let r = s; r < far; r += s) { if (terrain.heightAt(o.x + d.x * r, o.z + d.z * r) > o.y + d.y * r) { a = r - s; b = r; for (let i = 0; i < 7; i++) { const m = (a + b) / 2; if (terrain.heightAt(o.x + d.x * m, o.z + d.z * m) > o.y + d.y * m) b = m; else a = m; } break; } } return out.copy(o).addScaledVector(d, b); }
  const reaim = () => { toDir(world.yaw, world.pitch, dir); if (P.held) P.aim.copy(camera.position).addScaledVector(dir, P.aimDist); else hit(dir, P.aim); P.aimDist = P.aim.distanceTo(camera.position); };
  P.raise = (up, at) => { if (up === P.raised) return; P.raised = up; P.auto = false; if (up) { if (P.want < LENS.min || P.want > LENS.max) P.want = 200; P.mm = Math.max(120, P.want * .7); world.yaw = flight.heading + P.yaw; world.pitch = P.pitch; if (at) { v.copy(at).sub(camera.position); world.yaw = Math.atan2(-v.x, -v.z); world.pitch = Math.atan2(v.y, Math.hypot(v.x, v.z)); } reaim(); } else { P.yaw = clamp(angleDelta(flight.heading, world.yaw), -2.9, 2.9); P.pitch = clamp(world.pitch, -1.2, .6); P.target = null; P.slide = 0; P.held = false; P.mine = null; } P.onRaise?.(up); };
  // where she would look herself: along the runway, then down the line of the beach, on the way home across at the coast. Until the player looks round.
  P.rest = (dt = 0) => { const [y, p] = flight.s < 700 || flight.s > flight.LEN - 700 ? [-1.12, -.10] : flight.outward ? [-1.05, -.35] : [-1.22, -.23]; if (!dt) { P.auto = true; P.yaw = y; P.pitch = p; return; } P.yaw = damp(P.yaw, y, .7, dt); P.pitch = damp(P.pitch, p, .7, dt); };
  P.zoom = f => { if (!P.raised) { if (f > 1) P.raise(true); return; } const w = P.want * f; if (w < 140 && f < 1 && P.mm < 158) return P.raise(false); P.want = clamp(w, LENS.min, LENS.max); P.onZoom?.(); };
  P.turn = (dx, dy) => { // pixels
    P.moved += Math.abs(dx) + Math.abs(dy); const s = camera.fov * Math.PI / 180 / canvas.clientHeight * (P.raised ? .9 : 1.25) * settings.speed;
    if (P.raised) { world.yaw -= dx * s; world.pitch = clamp(world.pitch - dy * s, -1.35, .5); reaim(); } else { P.auto = false; P.yaw = clamp(P.yaw - dx * s, -2.9, 2.9); P.pitch = clamp(P.pitch - dy * s, -1.25, .7); } };
  P.face = at => { v.copy(at).sub(flight.pos); P.yaw = clamp(angleDelta(flight.heading, Math.atan2(-v.x, -v.z)), -2.9, 2.9); P.pitch = clamp(Math.atan2(v.y, Math.hypot(v.x, v.z)), -1.2, .6); };

  // ---- mouse, keys, touch ----
  const held = new Set(); let locked = false, down = 0;
  const lock = () => { if (P.enabled && !P.touch && canvas.requestPointerLock) try { canvas.requestPointerLock()?.catch?.(() => {}); } catch {} };
  document.addEventListener('pointerlockchange', () => { locked = document.pointerLockElement === canvas; }); let last = null;
  canvas.addEventListener('mousemove', ev => { if (!P.enabled || P.touch) return; if (locked) P.turn(ev.movementX, ev.movementY); else if (ev.buttons & 1 && last) P.turn(-(ev.clientX - last[0]), -(ev.clientY - last[1])); last = [ev.clientX, ev.clientY]; });
  canvas.addEventListener('mousedown', ev => { if (!P.enabled || P.touch) return; last = [ev.clientX, ev.clientY]; if (ev.button === 2) return P.raise(!P.raised); if (ev.button) return; const was = locked; lock(); if (P.raised && (was || !canvas.requestPointerLock)) P.press(true); else down = P.moved; });
  addEventListener('mouseup', ev => { if (P.touch || ev.button) return; if (P.raised && !locked && P.moved - down < 4 && ev.target === canvas) { P.press(true); } P.press(false); });
  canvas.addEventListener('contextmenu', ev => ev.preventDefault());
  canvas.addEventListener('wheel', ev => { if (!P.enabled) return; ev.preventDefault(); P.zoom(Math.exp(-clamp(ev.deltaY, -120, 120) * .0026)); }, { passive: false });
  let burst = 0; P.press = on => { clearInterval(burst); burst = 0; if (on && P.enabled && P.raised) { P.onShutter?.(false); burst = setInterval(() => P.onShutter?.(true), 260); } };
  addEventListener('keydown', ev => { if (ev.target.closest?.('input,select,textarea')) return; const k = ev.code; if (k === 'Escape' && P.enabled && P.raised) P.raise(false); if (P.onKey?.(k, ev.repeat)) { ev.preventDefault(); return; } if (!P.enabled) return; held.add(k);
    if (k === 'Space' && !ev.repeat && !ev.target.closest?.('button')) { ev.preventDefault(); P.raise(!P.raised); } if (k === 'Enter' && !ev.repeat && !ev.target.closest?.('button')) P.press(true); if (k === 'Equal' || k === 'NumpadAdd') P.zoom(1.12); if (k === 'Minus' || k === 'NumpadSubtract') P.zoom(.89); if (k.startsWith('Arrow')) ev.preventDefault(); });
  addEventListener('keyup', ev => { held.delete(ev.code); if (ev.code === 'Enter') P.press(false); }); addEventListener('blur', () => { held.clear(); P.press(false); });
  const pts = new Map(); let pinch = 0; const touching = on => { P.touch = on; document.documentElement.classList.toggle('touch', on); }; // a phone is one from the start; a mouse plugged into a tablet takes over when it is used
  if (matchMedia('(pointer: coarse)').matches) touching(true); addEventListener('pointerdown', ev => { if (P.touch !== (ev.pointerType !== 'mouse')) touching(ev.pointerType !== 'mouse'); }, true);
  canvas.addEventListener('pointerdown', ev => { if (ev.pointerType === 'mouse') return; pts.set(ev.pointerId, [ev.clientX, ev.clientY]); try { canvas.setPointerCapture(ev.pointerId); } catch {} });
  canvas.addEventListener('pointermove', ev => { const p = pts.get(ev.pointerId); if (!p || !P.enabled) return; const dx = ev.clientX - p[0], dy = ev.clientY - p[1]; p[0] = ev.clientX; p[1] = ev.clientY; if (pts.size === 1) P.turn(-dx * 1.15, -dy * 1.15); else { const [a, b] = [...pts.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]); if (pinch) P.zoom(Math.pow(d / pinch, 1.3)); pinch = d; } });
  for (const n of ['pointerup', 'pointercancel']) canvas.addEventListener(n, ev => { pts.delete(ev.pointerId); if (pts.size < 2) pinch = 0; });

  P.setEnabled = on => { P.enabled = on; if (!on) { held.clear(); P.press(false); if (document.pointerLockElement) document.exitPointerLock(); } };
  P.release = () => { if (document.pointerLockElement) document.exitPointerLock(); }; P.lock = lock;
  P.update = (dt, t) => {
    const kx = (held.has('ArrowRight') || held.has('KeyD') ? 1 : 0) - (held.has('ArrowLeft') || held.has('KeyA') ? 1 : 0), ky = (held.has('ArrowDown') || held.has('KeyS') ? 1 : 0) - (held.has('ArrowUp') || held.has('KeyW') ? 1 : 0); if (kx || ky) P.turn(kx * dt * canvas.clientHeight * .7, ky * dt * canvas.clientHeight * .7);
    P.steady = held.has('ShiftLeft') || held.has('ShiftRight'); P.hurry = held.has('KeyF') || !!P.hurryTouch;
    camera.position.copy(flight.pos); P.k = damp(P.k, P.raised ? 1 : 0, 9, dt);
    if (P.raised) {
      const T = P.target && (!P.mine || P.mine === P.target || P.moved !== P.mark) ? P.target : null; if (T) { P.mine = T; P.mark = P.moved; } // when a whale dives the camera waits there; it does not go off after a gull by itself
      if (T && dt) { // panning with a locked subject, as smoothly as a gimbal head, and without the leap when another animal of the pod takes the lead
        if (P.following === T) { v.copy(T.center).sub(old).divideScalar(dt); if (v.distanceTo(pan) < 25 + pan.length() * .5 || (P.odd += dt) > .4) { pan.lerp(v, 1 - Math.exp(-dt * 9)); P.odd = 0; lag.addScaledVector(v, dt).addScaledVector(pan, -dt); } } else { pan.set(0, 0, 0); P.odd = 1; } v.copy(lag).multiplyScalar(1 - Math.exp(-dt * 14)); P.aim.add(v).addScaledVector(pan, dt); lag.sub(v); P.following = T; old.copy(T.center); } else if (!T) { P.following = null; lag.set(0, 0, 0); }
      dir.copy(P.aim).sub(camera.position); if (P.slide) { const k = P.slide * (1 - Math.exp(-dt * 6)); P.slide -= k; P.held = true; P.aim.copy(camera.position).add(dir.multiplyScalar(Math.exp(k))); } P.aimDist = dir.length(); // the spot that is held lies as far off as what is in the picture, or it would slide out of a long lens as we fly past
      dir.normalize(); world.yaw = Math.atan2(-dir.x, -dir.z); world.pitch = Math.asin(clamp(dir.y, -1, 1));
      P.mm = lerp(P.mm, P.want, 1 - Math.exp(-dt * 8)); camera.fov = fovOf(P.mm);
      const h = (P.steady ? .25 : 1) * .00055 * Math.min(1, 600 / P.mm) * /* the stabiliser: past 600 mm no shakier in the picture */ (settings.calm ? .4 : 1), sx = (noise2(t * 1.7, 5) - .5 + (noise2(t * 5.1, 8) - .5) * .35) * h * 2, sy = (noise2(t * 1.5, 15) - .5 + (noise2(t * 4.7, 18) - .5) * .35) * h * 2; e.set(world.pitch + sy, world.yaw + sx, flight.bank * .12); camera.quaternion.setFromEuler(e);
    } else {
      P.target = null; if (P.auto && dt) P.rest(dt); e.set(P.pitch, P.yaw, 0); q.setFromEuler(e); e.set(flight.pitch * .5, flight.heading, flight.bank * .45); camera.quaternion.setFromEuler(e).multiply(q); camera.fov = damp(camera.fov, EYE + (camera.aspect < 1 ? 14 : 0), 9, dt);
    }
    camera.updateProjectionMatrix(); camera.updateMatrixWorld(); camera.getWorldDirection(dir); if (P.raised) view.focusAt.copy(P.aim); else hit(dir, view.focusAt); const reach = 2500 * clamp(camera.fov < 3 ? 2.29 / camera.fov : 1, 1, 2); if (view.focusAt.distanceTo(camera.position) > reach) view.focusAt.copy(camera.position).addScaledVector(dir, reach).setY(0);
    P.lookYaw = P.raised ? angleDelta(flight.heading, world.yaw) : P.yaw; P.worldYaw = P.raised ? world.yaw : flight.heading + P.yaw;
  };
  return P;
}
