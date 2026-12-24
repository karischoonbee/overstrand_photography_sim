// Watches the viewfinder: what is in frame, is anything in the way, is it sharp. Then judges the picture. From Mabamba by soldierinwhite (GPL-3.0),
// refitted for long lenses, groups, landmarks and morning light.
import * as THREE from 'three';
import { clamp, smooth, damp, fNumber } from './shared.js';
import { byId } from './subjects.js';
import { P as L } from './render/palette.js';

const v = new THREE.Vector3(), fw = new THREE.Vector3(), ASPECT = 1.5; // photographs are 3:2
export function createPhotographer({ camera, view, items, terrain }) {
  let live = null, veiled = null, busy = false, focus = 300, wantFocus = 300, settled = 0, shake = 0, slide = 0, kept = 0; // slide: how much further off (log) the picture's middle is than the spot the camera is held on. kept: seconds on the same subject
  let held = null, fresh = false; const inv = new THREE.Quaternion(), mark = new THREE.Vector3(), seen = new THREE.Vector3(), rel = new THREE.Vector3(), smear = { x: 1, y: 0 }; // smear: which way the view was moving on screen
  // frame height is the full screen height on wide screens; narrower screens crop to 3:2
  const frame = () => { const h = Math.min(1, camera.aspect / ASPECT); return { h, w: h * ASPECT / camera.aspect }; };

  function measure(a) {
    if (!byId[a.id] || a.visible !== undefined && a.visible < 0.05) return null;
    const pts = a.points(), f = frame(); let x0 = 9, x1 = -9, y0 = 9, y1 = -9, inside = 0;
    for (const p of pts) { v.copy(p).project(camera); if (v.z > 1 || v.z < -1) return null;
      const x = v.x / f.w, y = v.y / f.h; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); if (Math.abs(x) < 1 && Math.abs(y) < 1) inside++; }
    if (!inside && !(x0 < 0 && x1 > 0 && y0 < 0 && y1 > 0)) return null; // so close that every mark lies outside: it still fills the frame
    const dist = camera.position.distanceTo(pts[0]), rad = a.size * .5 / (dist * Math.tan(camera.fov * Math.PI / 360) * f.h); // body radius in half-frames
    v.copy(pts[0]).project(camera); const hx = v.x / f.w, hy = v.y / f.h;
    let face = .3; if (a.facing) { a.facing(fw); face = fw.setY(0).normalize().dot(v.copy(camera.position).sub(pts[0]).setY(0).normalize()); }
    v.copy(pts[0]).sub(camera.position).setY(0).normalize(); const sun = v.x * L.sunDir.x + v.z * L.sunDir.z; // 1: straight into the light, -1: sun behind the photographer
    return { a, id: a.id, special: !!a.special, pts, dist, sun, inside: inside / pts.length, size: Math.max(rad * .24, (x1 - x0) / 2 * .85, (y1 - y0) / 2), w: (x1 - x0) / 2, h: (y1 - y0) / 2, cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, hx, hy, face, headIn: Math.abs(hx) < .97 && Math.abs(hy) < .97, clear: 1 };
  }
  const weigh = m => (live && m.a === live.a ? 1.6 : 1) * /* a bird flying through does not steal the focus */ m.size * (0.3 + m.inside) * (1.4 - clamp(Math.hypot(m.cx, m.cy), 0, 1)) * (0.6 + byId[m.id].level * .15) * (byId[m.id].kind === 'places' ? .45 : 1) * (m.special ? 1.5 : 1);
  function candidates() { return items.filter(a => a.dist < (a.reach ?? 3000) && (!a.group || a.group.visible)).map(measure).filter(Boolean).sort((p, q) => weigh(q) - weigh(p)); }

  // depth-test the best candidates against the real picture; everything is measured before the first wait
  async function test() {
      const at = camera.position.clone(), dir = camera.getWorldDirection(new THREE.Vector3());
      const c = candidates().slice(0, 3), aim = camera.getWorldDirection(new THREE.Vector3()).multiplyScalar(3000).add(camera.position) /* far off: the camera has flown on since the picture was drawn, and a near point would lie outside a long lens */, pts = [aim];
      c.forEach(m => { m.pts = m.pts.map(p => Object.assign(p.clone(), { z0: v.copy(p).sub(at).dot(dir) })); pts.push(...m.pts); });
      const d = await Promise.race([view.probe(pts), new Promise(r => setTimeout(r, 900, null))]); let i = 1; if (!d) return null;
      for (const m of c) { let ok = 0; for (const p of m.pts) { const z = p.z0; if (d[i++] > z - m.a.size * .6 - 4) ok++; } m.clear = ok / m.pts.length; }
      const seen = c.filter(m => m.clear > .2 && m.size > .008); const veil = c.find(m => m.clear > .04 && m.clear <= .2 && m.size > .04) || null; /* a glimpse through the reeds */ return { m: seen.sort((p, q) => weigh(q) * q.clear - weigh(p) * p.clear)[0] || null, veil, ahead: d[0] };
  }
  async function look(aim) {
    if (busy) return; busy = true; const held = aim.distanceTo(camera.position);
    try { const r = await test(); if (r) { live = r.m; veiled = r.veil; wantFocus = live && Math.hypot(live.cx, live.cy) < .8 ? live.dist : clamp(r.ahead, 20, 20000); const far = wantFocus === live?.dist && byId[live.id].kind !== 'places' ? wantFocus : clamp(r.ahead, 0, 20000); if (far > 60) slide = Math.log(far / held); } } catch (e) { console.warn(e); } finally { busy = false; }
  }
  // how much of the frame is sea or sky, from a few lines of sight
  function sides() { const f = frame(), o = camera.position; let sea = 0, sky = 0; for (let i = 0; i < 5; i++) for (let j = 0; j < 4; j++) { rel.set((i / 4 * 2 - 1) * .9 * f.w, (j / 3 * 2 - 1) * .9 * f.h, .5).unproject(camera).sub(o).normalize(); const far = rel.y < -.002 ? -o.y / rel.y : 3e4; let land = false; for (const q of [.25, .45, .62, .77, .89, .96]) if (terrain.heightAt(o.x + rel.x * far * q, o.z + rel.z * far * q) > o.y + rel.y * far * q + 1) { land = true; break; } if (land) continue; if (far > 25000) sky++; else if (terrain.shoreAt(o.x + rel.x * far, o.z + rel.z * far) < -4) sea++; } return { sea: sea / 20, sky: sky / 20 }; }
  // The fifth star is for the picture, not for having the subject: three of four things for a place, the great moment or everything right for a living thing. [got, what is missing]
  function fifth(m, s, size, sharp, clear) {
    if (s.kind === 'secret') return [true]; const lit = m.sun < .25;
    if (s.kind === 'places' || s.id === 'beach_morning') { const w = sides(), low = (camera.position.y - m.pts[0].y) / m.dist, all = [[w.sea + w.sky >= .15, 'some sea or sky in the picture'], [lit, 'the light on its front, from the other side or on the way back'], [low < (s.id === 'beach_morning' ? .62 : .46) && (!m.a.facing || m.face > .3), m.a.facing && m.face <= .3 ? 'its good side' : 'a lower angle, from further off'], [m.inside === 1 && clear > .92 && m.size > (s.id === 'beach_morning' ? .16 : .34) && m.size < .92, m.size >= .92 ? 'a little air round it' : m.size <= .34 ? 'a tighter frame' : 'all of it in the frame, and nothing in the way']], miss = all.filter(a => !a[0]); return [miss.length < 2 && all[0][0] && all[3][0], (miss.find(a => a === all[0] || a === all[3]) || miss[0])?.[1]]; }
    if (m.special) return [true]; return [m.face > .5 && lit && size > .9 && sharp > .9 && clear > .9 && !s.special, s.special ? s.special[0].toLowerCase() + s.special.slice(1) : !lit ? 'the light on it' : 'it coming towards you, close and sharp'];
  }
  let acc = 0;
  return {
    get subject() { return live; }, get focus() { return focus; }, get kept() { return kept; }, takeSlide() { const s = slide; slide = 0; return s; },  get shake() { return shake; }, smear, frame,
    get state() { return !live ? 'none' : settled < .5 ? 'focusing' : 'locked'; },
    update(dt, up, aim) {
      if (!up) { live = null; slide = kept = 0; settled = 0; fresh = false; shake = 0; return; }
      acc += dt; if (acc > .12) { acc = 0; look(aim); }
      const err = Math.abs(1 / focus - 1 / wantFocus) * Math.min(focus, wantFocus);
      focus = 1 / damp(1 / focus, 1 / wantFocus, 7, dt); settled = err < .06 ? settled + dt * 3 : 0;
      // Blur is how fast the subject slides across the picture. Swinging the lens along with it, as the aeroplane passes, costs nothing.
      inv.copy(camera.quaternion).invert(); const moving = live && live.a === held && byId[live.id].kind !== 'places' ? live.a.center : null; let w = 0;
      if (dt > 0 && fresh) { rel.copy(moving || mark).sub(camera.position).applyQuaternion(inv).normalize().sub(seen); const l = rel.length(); w = Math.min(l / dt, 1.5); if (l > 1e-6) { smear.x = rel.x / l; smear.y = -rel.y / l; } }
      kept = live && live.a === held ? kept + dt : 0; held = live?.a; mark.copy(moving || held?.center && byId[live.id].kind !== 'places' && held.center || aim); seen.copy(mark).sub(camera.position).applyQuaternion(inv).normalize(); fresh = true;
      shake = damp(shake, w / (camera.fov * Math.PI / 180), 10, dt); // frame-heights per second
    },
    async judge() { // call right after capture
      const still = clamp(1.15 - shake * .8), at = focus; const r = await test() || { m: live, veil: veiled }, m = r.m;
      if (!m && r.veil) return { ok: false, why: 'hidden', id: r.veil.id };
      if (!m || m.size < .018) return { ok: false, why: m ? 'far' : 'empty', id: m?.id };
      const s = byId[m.id], mm = 12 / Math.tan(camera.fov * Math.PI / 360), small = (s.kind === 'places' ? .42 : s.size < 1 ? .08 : s.size < 1.6 ? .115 : s.size < 3.2 ? .15 : .36) * (s.kind === 'places' ? 1 : 1 + .4 * clamp((mm - 600) / 600)); // what counts as a good size, in half pictures: a penguin at 300 m can never fill the frame. Past 600 mm more is asked for, though less than the lens gives
      if (m.clear < .3) return { ok: false, why: 'hidden', id: m.id };
      const fl = .012 / Math.tan(camera.fov * Math.PI / 360), soft = fl * fl / fNumber(fl * 1000) * Math.abs(1 / at - 1 / m.dist) / .024, sharp = still * (1 - .8 * smooth(.002, .010, soft)); // soft: the blur disc of a thin lens, in picture heights
      let size = smooth(.012, small, m.size) * (1 - smooth(s.kind === 'places' ? .9 : 1.05, s.kind === 'places' ? 1.4 : 1.9, m.size) * .5); const crowd = m.a.count || 1;
      if (crowd > 4 && s.kind !== 'places') size = Math.max(size, .8 * smooth(.012, small * .7, m.size)); // a flock or a pod is a picture before one of them is
      if (s.id === 'beach_morning') size *= .5 + .5 * smooth(.02, .15, .85 / (m.dist * Math.tan(camera.fov * Math.PI / 360) * frame().h)); // and people have to be people, not dots with shadows
      const off = Math.min(Math.hypot(m.hx, m.hy), ...[-1, 1].flatMap(a => [-1, 1].map(b => Math.hypot(m.hx - a / 3, m.hy - b / 3) + .05)), Math.hypot(m.cx, m.cy));
      const framing = (m.headIn ? 1 : .35) * (1 - smooth(.35, .95, off) * .7) * (.55 + .45 * m.inside), clear = smooth(.25, .95, m.clear), pose = smooth(-.9, .1, m.face), special = m.special, n = m.a.count || 1, light = L.elev < .30 ? 1 : .6;
      let score = Math.round(clamp(size * .36 + framing * .17 + clear * .15 + sharp * .14 + pose * .06 + light * .05 + (special ? .12 : s.special ? 0 : .08)) * (.48 + .52 * smooth(0, .4, size)) * (m.headIn ? 1 : .75) * (.6 + .4 * smooth(0, .4, framing)) * (.7 + .3 * smooth(0, .6, sharp)) * 100); // a speck, a cut-off head or a smear never makes a good picture, whatever else is right
      const [won, lacks] = fifth(m, s, size, sharp, clear); const cut = s.kind !== 'places' && crowd <= 4 && m.inside < .9; if (!won || cut) score = Math.min(score, 85); const stars = score >= 86 ? 5 : score >= 74 ? 4 : score >= 58 ? 3 : score >= 38 ? 2 : 1;
      const notes = []; if (stars === 4 && lacks && !won) notes.push('For the fifth star: ' + lacks);
      if (special && s.special) notes.push(s.special);
      if (m.size > 1.05) notes.push('Very tight, zoom out a little'); else if (size <= .5) notes.push('Zoom in, or ask Tannie Bets to circle'); // what to do better comes first, the card shows three
      if (!m.headIn || cut) notes.push('Cut off at the edge'); if (sharp < .6) notes.push(still < .7 ? 'A little blurred, hold still' : 'Not in focus yet, wait for the green frame'); if (clear < .7) notes.push('Something in the way'); if (pose < .4) notes.push('Facing away'); if (m.sun > .75) notes.push('Against the light'); else if (m.sun < -.5 && light === 1) notes.push('Golden light'); if (n > 20) notes.push('A whole crowd of them');
      if (m.size <= 1.05 && size > .5) notes.push(size > .85 ? 'Fills the frame' : 'Good size'); if (sharp > .92) notes.push('Pin sharp'); if (!cut && m.headIn && framing > .88 && size > .5) notes.push('Well composed');
      return { ok: true, id: m.id, title: m.a.title, score, stars, special, notes, dist: m.dist, ms: +m.size.toFixed(3), parts: { size, framing, clear, sharp, pose } };
    },
  };
}
