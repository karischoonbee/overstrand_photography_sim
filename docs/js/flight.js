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
  const ROLL = 255, LIFT = 620, STOP = 250; // the run starts at ROLL and leaves the ground at LIFT; home again, she stops STOP metres before the end of the line
  const F = {
    LEN, TURN, route: P, path, headingAt, nearest, pos: new THREE.Vector3(), heading: 0, bank: 0, pitch: 0, s: 0, speed: 0, warp: 0, hour: 5.75, orbit: null, quat: new THREE.Quaternion(), airborne: false, vel: new THREE.Vector3(),
    outward: true,
    // want: { slow: something worth looking at is near or the camera is up, hurry: fly on }
    update(dt, t, want) {
      const left = LEN - STOP - F.s, up = smooth(1150, 3600, F.s) * smooth(LEN - 1100, LEN - 3000, F.s), cruise = 46, landing = left < 350, target = F.orbit ? (want.raised ? 36 : 42) : landing ? Math.sqrt(6 * Math.max(0, left)) : F.s < LIFT + 80 ? 60 : LEN - F.s < 1100 || F.s < 1150 ? 48 : want.hurry && !want.slow ? lerp(60, 900, up) : want.slow ? (want.raised ? 34 : cruise) : lerp(52, want.cruise || 330, up);
      const v = damp(F.speed, target, landing ? 9 : target < F.speed ? 1.5 : 1.1, dt); F.speed = Math.min(v, F.speed + (3.6 + (F.s > LIFT ? 2.5 : 0) + Math.max(0, F.speed - 44) * (want.hurry ? .7 : .4)) * dt); // she gathers speed evenly, as an engine does
      F.warp = smooth(70, 320, F.speed);
      if (F.orbit) fly(F.speed, dt); else F.s = Math.min(LEN, F.s + F.speed * dt);
      place(dt, t);
    },
    set(s) { F.s = clamp(s, 0, LEN); F.orbit = null; F.speed = 46; F.heading = headingAt(F.s); F.bank = 0; place(0, 0); F.outward = F.s < TURN; },
    takeoff() { F.set(ROLL); F.speed = 0; },
    // Ask for a full circle round a place. She always turns right-handed, so whatever it is ends up in the photographer's window, also when it was on
    // her own side; once round, she picks the line up again. Answers 'no' (on the ground, or in a turn already), 'high' (a mountain in the way) or 'yes'.
    circle(x, z, live = null) { // live: the position of something that moves
      if (F.orbit || !F.airborne || F.s > LEN - 5000) return 'no'; const r = clamp(Math.hypot(x - F.pos.x, z - F.pos.z), 380, 620);
      let top = 0; for (let i = 0; i < 16; i++) for (const q of [r, r * 1.35]) top = Math.max(top, F.ground(x + Math.cos(i * .3927) * q, z + Math.sin(i * .3927) * q)); if (top > F.pos.y + 130) return 'high';
      F.orbit = { x, z, r, live, h: F.heading, w: 0, y: base, a: Math.atan2(F.pos.z - z, F.pos.x - x), swept: 0, need: (x - F.pos.x) * Math.cos(F.heading) - (z - F.pos.z) * Math.sin(F.heading) > 0 ? 5.9 : 3.4, home: false, back: 0, blend: 0, off: new THREE.Vector3(), px: F.pos.x, pz: F.pos.z, alt: base, vy: 0 }; return 'yes';
    },
    ground: () => 0,
    done: () => F.s >= LEN - STOP - .5,
  };
  // Off the line she steers by eye: towards the ring, round it, and back to the line. Turn rate and climb are those of a small aeroplane.
  function fly(v, dt) {
    const o = F.orbit, p = { x: o.px, z: o.pz }, HOME = 26; let want, near = null;
    if (o.blend) { F.s = Math.min(LEN, F.s + v * dt); if ((o.blend += dt / 3) >= 1) F.orbit = null; return; }
    if (o.live && Math.hypot(o.live.x - o.x, o.live.z - o.z) < 90) { o.x = o.live.x; o.z = o.live.z; }
    if (!o.home) {
      const dx = p.x - o.x, dz = p.z - o.z, d = Math.hypot(dx, dz) || 1, a = Math.atan2(dz, dx); if (Math.abs(d - o.r) < o.r * .4) o.swept += Math.max(0, angleDelta(o.a, a)); o.a = a;
      const tx = -dz / d, tz = dx / d, k = Math.atan((d - o.r) / 110), c = Math.cos(k), s = Math.sin(k); want = Math.atan2(-(tx * c - dx / d * s), -(tz * c - dz / d * s));
      if (o.swept > o.need) { near = nearest(p.x, p.z, Math.max(0, F.s - 2500), F.s + 2500); if (Math.abs(angleDelta(o.h, headingAt(near.s))) < .7 || o.swept > o.need + 2.6) o.home = true; }
    }
    if (o.home) { near = nearest(p.x, p.z, Math.max(0, F.s - 2500), F.s + 2500); const h = headingAt(near.s), rx = Math.cos(h), rz = -Math.sin(h); path(near.s, v0); const e = (p.x - v0.x) * rx + (p.z - v0.z) * rz, al = (p.x - v0.x) * -Math.sin(h) + (p.z - v0.z) * -Math.cos(h); want = h + Math.atan(e / 130) * .95; o.back += dt;
      if (Math.abs(e) < HOME && Math.abs(angleDelta(o.h, h)) < .25 || o.back > 120) { F.s = clamp(near.s + al, 0, LEN); path(F.s, v0); o.off.set(p.x, o.alt, p.z).sub(v0); o.dh = angleDelta(headingAt(F.s), o.h); o.blend = .0001; return; } }
    const rate = clamp(angleDelta(o.h, want) * .9, -.125, .125); o.w = damp(o.w, rate, 1.6, dt); o.h += o.w * dt;
    let top = 0; for (const q of [0, 180, 420, 700]) top = Math.max(top, F.ground(p.x - Math.sin(o.h) * q, p.z - Math.cos(o.h) * q)); const line = near ? path(near.s, v0).y : 0, y = Math.max(o.home ? line : o.y, top + 70); o.vy = damp(o.vy, clamp((y - o.alt) * .25, -3, 7), 1, dt); o.alt += o.vy * dt;
    o.px -= Math.sin(o.h) * v * dt; o.pz -= Math.cos(o.h) * v * dt;
  }
  const e = new THREE.Euler(0, 0, 0, 'YXZ'), was = new THREE.Vector3(); let base = 0;
  function place(dt, t) {
    was.copy(F.pos); path(F.s, F.pos); let h = headingAt(F.s), turn;
    const o = F.orbit; if (o && o.blend) { const k = 1 - smooth(0, 1, o.blend); F.pos.addScaledVector(o.off, k); h += o.dh * k; turn = angleDelta(headingAt(F.s - 40), headingAt(F.s + 140)) / 180 * 46; }
    else if (o) { F.pos.set(o.px, o.alt, o.pz); h = o.h; turn = o.w; }
    else turn = angleDelta(headingAt(F.s - 40), headingAt(F.s + 140)) / 180 * 46;
    F.airborne = F.s > 900 && F.s < LEN - 900; const air = smooth(700, 1500, F.s) * smooth(LEN - 500, LEN - 1500, F.s), b = (noise2(t * .31, 3.3) - .5), p = (noise2(t * .37, 9.1) - .5);
    F.heading += angleDelta(F.heading, h) * (dt ? 1 - Math.exp(-dt * 3) : 1); F.bank = damp(F.bank, clamp(turn * 3.2, -.5, .5) * air + b * .05 * air, 1.4, dt); path(F.s + 80, v1); path(F.s - 20, v0); F.pitch = damp(F.pitch, F.orbit ? .02 : clamp((v1.y - v0.y) / 100, -.12, .16) + p * .03 * air, 1.5, dt);
    base = F.pos.y; F.pos.y += (noise2(t * .23, 1.7) - .5) * 5 * air + (1 - air) * (noise2(t * 9, 4.4) - .5) * Math.min(.05, F.speed * .0016); e.set(F.pitch, F.heading, F.bank); F.quat.setFromEuler(e);
    if (dt > 0) F.vel.copy(F.pos).sub(was).divideScalar(dt); F.outward = F.s < TURN; F.hour = lerp(5.75, 8.9, Math.pow(F.s / LEN, .9));
  }
  F.set(0); F.speed = 0; return F;
}
