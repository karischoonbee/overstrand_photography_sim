// The flight: a real line along the coast and back, flown by the pilot. The player only decides how fast the coast goes by.
import * as THREE from 'three';
import { clamp, lerp, damp, smooth, noise2, angleDelta } from './shared.js';
export async function createFlight() {
  const R = await (await fetch(new URL('../data/route.json', import.meta.url))).json(), P = R.p, N = P.length, ST = R.step, LEN = (N - 1) * ST, TURN = R.turn[0] * ST;
  const cr = (a, b, c, d, t) => .5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t * t * t), at = i => P[clamp(i, 0, N - 1)];
  function path(s, out = new THREE.Vector3()) { const f = clamp(s, 0, LEN - .01) / ST, i = f | 0, t = f - i, a = at(i - 1), b = at(i), c = at(i + 1), d = at(i + 2); return out.set(cr(a[0], b[0], c[0], d[0], t), cr(a[2], b[2], c[2], d[2], t), cr(a[1], b[1], c[1], d[1], t)); }
  const v0 = new THREE.Vector3(), v1 = new THREE.Vector3();
  const headingAt = (s, w = 60) => { path(s - w, v0); path(s + w, v1); return Math.atan2(-(v1.x - v0.x), -(v1.z - v0.z)); }; // 0 faces north (-z), positive turns left
  // nearest point of a leg to a place: { s, d metres, side: +1 right-hand window, -1 left }
  function nearest(x, z, from = 0, to = LEN) { let best = 0, bd = 1e12; for (let i = Math.max(0, from / ST | 0); i < Math.min(N, to / ST + 1); i++) { const d = (P[i][0] - x) ** 2 + (P[i][1] - z) ** 2; if (d < bd) { bd = d; best = i; } } const s = best * ST, h = headingAt(s), dx = x - P[best][0], dz = z - P[best][1]; return { s, d: Math.sqrt(bd), side: Math.sign(dx * Math.cos(h) - dz * Math.sin(h)) || 1 }; }
  const F = {
    LEN, TURN, route: P, path, headingAt, nearest, pos: new THREE.Vector3(), heading: 0, bank: 0, pitch: 0, s: 0, speed: 0, warp: 0, hour: 5.75, orbit: null, quat: new THREE.Quaternion(), airborne: false, vel: new THREE.Vector3(),
    outward: true,
    // want: { slow: something worth looking at is near or the camera is up, hurry: fly on }
    update(dt, t, want) {
      const up = smooth(500, 1500, F.s) * smooth(LEN - 700, LEN - 2600, F.s), cruise = 46, target = F.s >= LEN - 60 ? 0 : F.s < 700 ? 8 + F.s * .06 : LEN - F.s < 1300 ? Math.max(6, 40 * (LEN - F.s) / 1300) : want.hurry && !want.slow ? lerp(60, 900, up) : want.slow ? (want.raised ? 34 : cruise) : lerp(52, want.cruise || 330, up);
      F.speed = damp(F.speed, target, target < F.speed ? 1.5 : .55, dt); F.warp = smooth(70, 320, F.speed);
      if (F.orbit) { const o = F.orbit; o.a += o.dir * Math.min(F.speed, 40) / o.r * dt; o.k = Math.min(1, o.k + dt / 6); if (Math.abs(o.a - o.a0) > Math.PI * 2) o.out = true; if (o.out) { o.k2 = (o.k2 || 0) + dt / 6; if (o.k2 >= 1) F.orbit = null; } } else F.s = Math.min(LEN, F.s + F.speed * dt);
      place(dt, t);
    },
    set(s) { F.s = clamp(s, 0, LEN); F.orbit = null; F.speed = 46; F.heading = headingAt(F.s); F.bank = 0; place(0, 0); F.outward = F.s < TURN; },
    takeoff() { F.set(0); F.speed = 0; },
    // ask for a full circle round a place; the aeroplane leaves its line, goes round once, and comes back to where it left
    circle(x, z) { if (F.orbit || !F.airborne) return false; const h = F.heading, dx = x - F.pos.x, dz = z - F.pos.z, side = dx * Math.cos(h) - dz * Math.sin(h) > 0 ? 1 : -1, r = clamp(Math.hypot(dx, dz), 380, 700), cx = F.pos.x + Math.cos(h) * r * side, cz = F.pos.z - Math.sin(h) * r * side, a0 = Math.atan2(F.pos.z - cz, F.pos.x - cx); F.orbit = { x: cx, z: cz, r, a: a0, a0, dir: side, k: 0, y: F.pos.y }; return true; },
    done: () => F.s >= LEN - 1 && F.speed < 1,
  };
  const e = new THREE.Euler(0, 0, 0, 'YXZ'), was = new THREE.Vector3();
  function place(dt, t) {
    was.copy(F.pos); path(F.s, F.pos); let h = headingAt(F.s), turn;
    if (F.orbit) { const o = F.orbit; F.pos.set(o.x + Math.cos(o.a) * o.r, o.y, o.z + Math.sin(o.a) * o.r); h = Math.atan2(-(-Math.sin(o.a) * o.dir), -(Math.cos(o.a) * o.dir)); turn = -o.dir * 40 / o.r; const k = Math.min(o.k, 1 - (o.k2 || 0)); if (o.k2) { path(F.s, v0); F.pos.lerp(v0, smooth(0, 1, o.k2)); h += angleDelta(h, headingAt(F.s)) * smooth(0, 1, o.k2); } turn *= k; }
    else turn = angleDelta(headingAt(F.s - 40), headingAt(F.s + 140)) / 180 * 46;
    F.airborne = F.s > 900 && F.s < LEN - 900; const air = smooth(700, 1500, F.s) * smooth(LEN - 500, LEN - 1500, F.s), b = (noise2(t * .31, 3.3) - .5), p = (noise2(t * .37, 9.1) - .5);
    F.heading += angleDelta(F.heading, h) * (dt ? 1 - Math.exp(-dt * 3) : 1); F.bank = damp(F.bank, clamp(turn * 3.2, -.5, .5) * air + b * .05 * air, 1.4, dt); path(F.s + 80, v1); path(F.s - 20, v0); F.pitch = damp(F.pitch, F.orbit ? .02 : clamp((v1.y - v0.y) / 100, -.12, .16) + p * .03 * air, 1.5, dt);
    F.pos.y += (noise2(t * .23, 1.7) - .5) * 5 * air + (air < .5 ? 0 : 0); e.set(F.pitch, F.heading, F.bank); F.quat.setFromEuler(e);
    if (dt > 0) F.vel.copy(F.pos).sub(was).divideScalar(dt); F.outward = F.s < TURN; F.hour = lerp(5.75, 8.9, Math.pow(F.s / LEN, .9));
  }
  F.set(0); F.speed = 0; return F;
}
