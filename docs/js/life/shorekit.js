// Kit for the animals of the shore: a sculptor that works in small steps, bones whose movements are baked into a texture,
// and crowds: hundreds of individuals, each with its own movement, in one draw call per level of detail.
// sculpt() and makeRig() are adapted from beastkit.js and kit.js in Mabamba by soldierinwhite (GPL-3.0).
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { U, clamp, noise2, quality } from '../shared.js';
import { grainTile } from '../world/sea.js';
import { createScans } from '../world/scans.js';

// ---------- work in small steps, so that no frame ever waits for a model ----------
const jobs = [];
export const later = (gen, done) => jobs.push({ gen, done });
export function work(ms) { const t0 = performance.now(); while (jobs.length && performance.now() - t0 < ms) { const j = jobs[0], r = j.gen.next(); if (r.done) { jobs.shift(); j.done?.(r.value); } } return jobs.length; }

// ---------- solids ----------
const C = new Map(), col = c => { if (c.isColor) return c; if (!C.has(c)) C.set(c, new THREE.Color(c)); return C.get(c); };
export const cone = (a, ra, b, rb, o = {}) => ({ t: 0, a, ra, b, rb, ...o });
export const ball = (c, r, o = {}) => ({ t: 0, a: c, ra: r, b: c, rb: r, ...o });
export const ell = (c, r, o = {}) => ({ t: 1, c, r, ...o });
export const chain = (pts, o = {}) => pts.slice(1).map((q, i) => cone(pts[i].slice(0, 3), pts[i][3], q.slice(0, 3), q[3], { ...o, bone: o.bones ? o.bones[i] : o.bone, color: o.colors ? o.colors[i] : o.color }));
export const mirror = prims => prims.flat(9).flatMap(p => { const m = v => v && [-v[0], v[1], v[2]], q = { ...p, a: m(p.a), b: m(p.b), c: m(p.c) }; if (p.rot) q.rot = [p.rot[0], -p.rot[1], -p.rot[2]]; if (p.bone) q.bone = p.bone.replace(/L$/, 'R'); return [p, q]; });
const EU = new THREE.Euler(), M4 = new THREE.Matrix4();
class Solid {
  d(x, y, z) {
    if (this.ell) { x -= this.x; y -= this.y; z -= this.z; const e = this.e, X = (e[0] * x + e[1] * y + e[2] * z) * this.ix, Y = (e[3] * x + e[4] * y + e[5] * z) * this.iy, Z = (e[6] * x + e[7] * y + e[8] * z) * this.iz, k = Math.sqrt(X * X + Y * Y + Z * Z), a = X * this.ix, b = Y * this.iy, c = Z * this.iz; return k < 1e-6 ? -this.min : k * (k - 1) / Math.sqrt(a * a + b * b + c * c); }
    x = (x - this.x) * this.ix; y = (y - this.y) * this.iy; z = (z - this.z) * this.iz; let t = (x * this.bx + y * this.by + z * this.bz) * this.il; t = t < 0 ? 0 : t > 1 ? 1 : t;
    x -= this.bx * t; y -= this.by * t; z -= this.bz * t; return (Math.sqrt(x * x + y * y + z * z) - this.ra - this.dr * t) * this.min;
  }
}
function compile(p, rig) {
  const o = new Solid(), f = p.t === 1 ? p.r : p.flat || [1, 1, 1], a = p.t === 1 ? p.c : p.a; o.ell = p.t === 1; o.k = p.k ?? .02; o.sub = !!p.sub; o.col = col(p.color ?? '#888'); o.bi = rig ? rig.index(p.bone || rig.names[0]) : 0;
  o.x = a[0]; o.y = a[1]; o.z = a[2]; o.ix = 1 / f[0]; o.iy = 1 / f[1]; o.iz = 1 / f[2]; o.min = Math.min(...f);
  const q = M4.makeRotationFromEuler(EU.set(...(p.rot || [0, 0, 0]))).elements; o.e = [q[0], q[1], q[2], q[4], q[5], q[6], q[8], q[9], q[10]];
  const b = p.b || a; o.bx = (b[0] - a[0]) * o.ix; o.by = (b[1] - a[1]) * o.iy; o.bz = (b[2] - a[2]) * o.iz; const l = o.bx ** 2 + o.by ** 2 + o.bz ** 2; o.il = l > 1e-14 ? 1 / l : 0; o.ra = p.ra || 0; o.dr = (p.rb || 0) - o.ra;
  if (o.ell) { const m = Math.max(...f), r = p.rot ? [m, m, m] : f; o.lo = a.map((v, i) => v - r[i]); o.hi = a.map((v, i) => v + r[i]); }
  else { o.lo = a.map((v, i) => Math.min(v - p.ra * f[i], b[i] - p.rb * f[i])); o.hi = a.map((v, i) => Math.max(v + p.ra * f[i], b[i] + p.rb * f[i])); }
  return o;
}
/* A generator: surface nets over a smooth union of solids. fat: metres every solid is swollen by (keeps thin legs alive in coarse versions).
   Gives position, normal, color, aBi (4 bones), aBw (weights). */
export function* sculpt(prims, { cell, displace, paint, rig, spread = cell * 2.2, colorSpread = cell * .65, fat = 0 }) {
  const ps = prims.flat(9).map(p => compile(p, rig)), kmax = Math.max(...ps.map(p => p.k)), pad = cell * 2.5 + kmax * .3 + fat, lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9]; let budget = performance.now();
  const pause = () => performance.now() - budget > 3;
  for (const p of ps) if (!p.sub) for (let i = 0; i < 3; i++) { lo[i] = Math.min(lo[i], p.lo[i] - pad); hi[i] = Math.max(hi[i], p.hi[i] + pad); }
  const nx = Math.ceil((hi[0] - lo[0]) / cell) + 1, ny = Math.ceil((hi[1] - lo[1]) / cell) + 1, nz = Math.ceil((hi[2] - lo[2]) / cell) + 1, nxy = nx * ny, D = new Float32Array(nxy * nz), B = 6, half = B * cell * .87, ds = new Float64Array(ps.length), blocks = [];
  for (let k = 0; k < nz; k += B) for (let j = 0; j < ny; j += B) { if (pause()) { yield; budget = performance.now(); } for (let i = 0; i < nx; i += B) {
    const cx = lo[0] + (i + 2.5) * cell, cy = lo[1] + (j + 2.5) * cell, cz = lo[2] + (k + 2.5) * cell; let m = 1e9;
    for (let q = 0; q < ps.length; q++) { const d = ps[q].d(cx, cy, cz); ds[q] = d; if (!ps[q].sub && d < m) m = d; }
    const c1 = Math.min(nz, k + B), b1 = Math.min(ny, j + B), a1 = Math.min(nx, i + B);
    if (m > half * 1.5 + kmax * .4 + cell + fat || (m < -half * 1.7 - cell * 4 && !ps.some((p, q) => p.sub && ds[q] < half * 2 + p.k))) { for (let c = k; c < c1; c++) for (let b = j; b < b1; b++) D.fill(m, i + nx * b + nxy * c, a1 + nx * b + nxy * c); continue; }
    const near = ps.filter((p, q) => p.sub ? ds[q] < half * 1.5 + p.k + cell * 4 : ds[q] < m + half * 2.4 + p.k), n = near.length; blocks.push([i, j, k, near]);
    for (let c = k; c < c1; c++) for (let b = j; b < b1; b++) for (let a = i, o = i + nx * b + nxy * c; a < a1; a++, o++) {
      const x = lo[0] + a * cell, y = lo[1] + b * cell, z = lo[2] + c * cell; let d = 1e9;
      for (let q = 0; q < n; q++) { const p = near[q], e = p.d(x, y, z), kk = p.k; let h; if (p.sub) { h = kk - Math.abs(e + d); d = Math.max(d, -e); if (h > 0) d += h * h / kk * .25; } else { h = kk - Math.abs(e - d); d = Math.min(d, e); if (h > 0) d -= h * h / kk * .25; } }
      if (displace && Math.abs(d) < cell * 4) d += displace(x, y, z); D[o] = d - fat;
    }
  } }
  const id = new Int32Array(nxy * nz).fill(-1), P = [], I = [], own = [], O = [0, 1, nx, nx + 1, nxy, nxy + 1, nxy + nx, nxy + nx + 1], v = new Float64Array(8);
  for (const [i0, j0, k0, near] of blocks) { if (pause()) { yield; budget = performance.now(); } for (let k = k0; k < Math.min(nz - 1, k0 + B); k++) for (let j = j0; j < Math.min(ny - 1, j0 + B); j++) for (let i = i0; i < Math.min(nx - 1, i0 + B); i++) {
    const o = i + nx * j + nxy * k; let mask = 0; for (let q = 0; q < 8; q++) if ((v[q] = D[o + O[q]]) < 0) mask |= 1 << q;
    if (mask === 0 || mask === 255) continue; let n = 0, X = 0, Y = 0, Z = 0;
    for (let q = 0; q < 7; q++) for (let ax = 1; ax < 8; ax <<= 1) { if (q & ax) continue; const e = v[q], f = v[q | ax]; if (e < 0 === f < 0) continue; const t = e / (e - f); n++; X += (q & 1) + (ax === 1 ? t : 0); Y += (q >> 1 & 1) + (ax === 2 ? t : 0); Z += (q >> 2 & 1) + (ax === 4 ? t : 0); }
    id[o] = P.length / 3; P.push(lo[0] + (i + X / n) * cell, lo[1] + (j + Y / n) * cell, lo[2] + (k + Z / n) * cell); own.push(near);
  } }
  yield; budget = performance.now();
  const quad = (a, b, c, d, f) => { if (a < 0 || b < 0 || c < 0 || d < 0) return; f ? I.push(a, b, c, a, c, d) : I.push(a, c, b, a, d, c); };
  for (const [i0, j0, k0] of blocks) { if (pause()) { yield; budget = performance.now(); } for (let k = Math.max(1, k0); k < Math.min(nz - 1, k0 + B); k++) for (let j = Math.max(1, j0); j < Math.min(ny - 1, j0 + B); j++) for (let i = Math.max(1, i0); i < Math.min(nx - 1, i0 + B); i++) {
    const o = i + nx * j + nxy * k, s = D[o] < 0;
    if (s !== D[o + 1] < 0) quad(id[o - nx - nxy], id[o - nxy], id[o], id[o - nx], s);
    if (s !== D[o + nx] < 0) quad(id[o - 1 - nxy], id[o - 1], id[o], id[o - nxy], s);
    if (s !== D[o + nxy] < 0) quad(id[o - 1 - nx], id[o - nx], id[o], id[o - 1], s);
  } }
  yield; budget = performance.now();
  const g = new THREE.BufferGeometry(), pos = new Float32Array(P), nv = pos.length / 3; g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setIndex(I); g.computeVertexNormals(); yield; budget = performance.now();
  const N = g.attributes.normal.array, cs = new Float32Array(nv * 3), si = new Uint8Array(nv * 4), sw = new Float32Array(nv * 4), c = new THREE.Color(), bw = new Float64Array(rig ? rig.names.length : 1), reach = 6.5 * Math.max(spread, colorSpread);
  for (let q = 0; q < nv; q++) {
    if ((q & 127) === 0 && pause()) { yield; budget = performance.now(); }
    const x = pos[q * 3], y = pos[q * 3 + 1], z = pos[q * 3 + 2], near = own[q]; let m = 1e9, r = 0, gg = 0, b = 0, w = 0;
    for (let i = 0; i < near.length; i++) if (!near[i].sub) { ds[i] = near[i].d(x, y, z); if (ds[i] < m) m = ds[i]; }
    bw.fill(0);
    for (let i = 0; i < near.length; i++) { const p = near[i]; if (p.sub) continue; const e = ds[i] - m; if (e > reach) continue; const a = Math.exp(-e / colorSpread); r += p.col.r * a; gg += p.col.g * a; b += p.col.b * a; w += a; if (rig) { const h = Math.exp(-e / spread); if (h > bw[p.bi]) bw[p.bi] = h; } }
    c.setRGB(r / w, gg / w, b / w); paint?.(c, x, y, z, N[q * 3], N[q * 3 + 1], N[q * 3 + 2]); cs[q * 3] = c.r; cs[q * 3 + 1] = c.g; cs[q * 3 + 2] = c.b;
    if (rig) { let s = 0; for (let i = 0; i < 4; i++) { let t = 0; for (let h = 1; h < bw.length; h++) if (bw[h] > bw[t]) t = h; if (bw[t] < .02) break; si[q * 4 + i] = t; sw[q * 4 + i] = bw[t]; s += bw[t]; bw[t] = 0; } for (let i = 0; i < 4; i++) sw[q * 4 + i] /= s; } else sw[q * 4] = 1;
  }
  g.setAttribute('color', new THREE.BufferAttribute(cs, 3)); g.setAttribute('aBi', new THREE.BufferAttribute(si, 4)); g.setAttribute('aBw', new THREE.BufferAttribute(sw, 4)); return g;
}
// small extra parts (ears, horns, eyes, bills): any plain geometry in one colour on one bone
export function part(geo, color, rig, bone) {
  if (geo.index === null) { const n = geo.attributes.position.count; geo.setIndex(Array.from({ length: n }, (_, i) => i)); }
  const n = geo.attributes.position.count, c = col(color), a = new Float32Array(n * 3), bi = new Uint8Array(n * 4), bw = new Float32Array(n * 4), b = rig.index(bone); for (let i = 0; i < n; i++) { c.toArray(a, i * 3); bi[i * 4] = b; bw[i * 4] = 1; }
  geo.deleteAttribute('uv'); geo.setAttribute('color', new THREE.BufferAttribute(a, 3)); geo.setAttribute('aBi', new THREE.BufferAttribute(bi, 4)); geo.setAttribute('aBw', new THREE.BufferAttribute(bw, 4)); return geo;
}
export const spike = (a, b, r, sides = 5, r1 = .001) => { const A = new THREE.Vector3(...a), d = new THREE.Vector3(...b).sub(A), L = d.length(), g = new THREE.CylinderGeometry(r1, r, L, sides, 1); return g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize())).translate((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2); };
export const bead = (at, r, n = 8) => new THREE.SphereGeometry(r, n, n * .75 | 0).translate(...at);
export const merge = list => mergeGeometries(list.flat(9).filter(Boolean).map(g => { for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'color', 'aBi', 'aBw'].includes(k)) g.deleteAttribute(k); return g; }));

// ---------- bones ----------
// makeRig({ hips: { at, parent }, ... }): joints at rest, parents first. A name ending in L with mirror also makes its R.
export function makeRig(def) {
  const all = {}; for (const [n, d] of Object.entries(def)) { all[n] = d; if (d.mirror) all[n.replace(/L$/, 'R')] = { ...d, at: [-d.at[0], d.at[1], d.at[2]], parent: d.parent?.replace(/L$/, 'R') }; }
  const names = Object.keys(all), b = {}, rest = {}, inv = []; for (const n of names) { const o = new THREE.Bone(), d = all[n], p = d.parent && all[d.parent]; o.position.set(...d.at); if (p) { o.position.sub(new THREE.Vector3(...p.at)); b[d.parent].add(o); } b[n] = o; rest[n] = o.position.clone(); }
  const root = b[names[0]]; root.updateMatrixWorld(true); for (const n of names) inv.push(b[n].matrixWorld.clone().invert());
  return { names, b, rest, inv, root, at: Object.fromEntries(names.map(n => [n, all[n].at])), index: n => { const i = names.indexOf(n); if (i < 0) throw new Error('rig: no bone ' + n); return i; }, reset() { for (const n of names) { b[n].position.copy(rest[n]); b[n].rotation.set(0, 0, 0, 'XYZ'); b[n].scale.set(1, 1, 1); } } };
}
// two bones that must put a foot in one place, in the yz plane. a, b, c: rest positions of hip, knee, foot; (ay, az): where the hip is now; (ty, tz): where the foot should be;
// bend: +1 the knee points forwards, -1 backwards; phi: how far the body has pitched. Returns how far the lower leg has turned from rest.
export function ik(A, B, a, b, c, ay, az, ty, tz, bend, phi = 0) {
  const L1 = Math.hypot(b[1] - a[1], b[2] - a[2]), L2 = Math.hypot(c[1] - b[1], c[2] - b[2]), dy = ty - ay, dz = tz - az, D = clamp(Math.hypot(dy, dz), Math.abs(L1 - L2) + .001, (L1 + L2) * .9995), th = Math.atan2(dz, dy), k = Math.acos(clamp((L1 * L1 + D * D - L2 * L2) / (2 * L1 * D), -1, 1));
  const t1 = th - k * bend, t2 = Math.atan2(Math.sin(th) * D - Math.sin(t1) * L1, Math.cos(th) * D - Math.cos(t1) * L1), w1 = t1 - Math.atan2(b[2] - a[2], b[1] - a[1]), w2 = t2 - Math.atan2(c[2] - b[2], c[1] - b[1]);
  A.rotation.x = w1 - phi; B.rotation.x = w2 - w1; return w2;
}
/* bank(rig, { name: { n: frames, pose(b, u) } })  every movement of a species, sampled into one texture. pose: u runs 0..1 and must loop. */
export function bank(rig, clips) {
  const nb = rig.names.length, W = nb * 3; let H = 0; const rows = {}; for (const [k, c] of Object.entries(clips)) { rows[k] = [H, c.n]; H += c.n; }
  const d = new Float32Array(W * H * 4), m = new THREE.Matrix4();
  for (const [k, c] of Object.entries(clips)) for (let f = 0; f < c.n; f++) { rig.reset(); c.pose(rig.b, f / c.n); rig.root.updateMatrixWorld(true); const o = (rows[k][0] + f) * W * 4;
    rig.names.forEach((n, i) => { const e = m.multiplyMatrices(rig.b[n].matrixWorld, rig.inv[i]).elements; for (let r = 0; r < 3; r++) for (let q = 0; q < 4; q++) d[o + i * 12 + r * 4 + q] = e[r + q * 4]; }); }
  rig.reset(); const t = new THREE.DataTexture(d, W, H, THREE.RGBAFormat, THREE.FloatType); t.minFilter = t.magFilter = THREE.NearestFilter; t.needsUpdate = true;
  // where a point fixed to a bone is, in the model, at u of a clip
  const at = (name, u, bone, p, out) => { const [r0, n] = rows[name], o = (r0 + Math.floor((((u % 1) + 1) % 1) * n)) * W * 4 + rig.index(bone) * 12, [x, y, z] = p; return out.set(d[o] * x + d[o + 1] * y + d[o + 2] * z + d[o + 3], d[o + 4] * x + d[o + 5] * y + d[o + 6] * z + d[o + 7], d[o + 8] * x + d[o + 9] * y + d[o + 10] * z + d[o + 11]); };
  return { tex: t, rows, at, bytes: d.byteLength };
}

// ---------- materials ----------
const POSE = far => /* glsl */`
attribute vec4 aBi, aBw, aA, aB, aX, aV; uniform highp sampler2D tBank; uniform float uBankT; uniform vec4 uHd, uTo; varying vec3 vRest; varying float vWet; flat varying vec4 vKin; // aX: mix, wet, seed, kind   aV: girth, head, neck, marks
void bone3(int b, int r, out vec4 x, out vec4 y, out vec4 z) { x = texelFetch(tBank, ivec2(b * 3, r), 0); y = texelFetch(tBank, ivec2(b * 3 + 1, r), 0); z = texelFetch(tBank, ivec2(b * 3 + 2, r), 0); }
void clip3(vec4 c, inout vec4 X, inout vec4 Y, inout vec4 Z, float w) {
  float f = fract(uBankT * c.z + c.w) * c.y, i = floor(f); int r0 = int(c.x + i), r1 = int(c.x + mod(i + 1., c.y)); vec4 x, y, z; f -= i;
  for (int k = 0; k < ${far ? 2 : 3}; k++) { if (aBw[k] < .01) break; int b = int(aBi[k] + .5);
    ${far ? 'bone3(b, f > .5 ? r1 : r0, x, y, z); X += x * aBw[k] * w; Y += y * aBw[k] * w; Z += z * aBw[k] * w;' : 'bone3(b, r0, x, y, z); float g = aBw[k] * w; X += x * g * (1. - f); Y += y * g * (1. - f); Z += z * g * (1. - f); bone3(b, r1, x, y, z); X += x * g * f; Y += y * g * f; Z += z * g * f;'} } }
// uHd: pivot of the head and its bone; uTo: axis of the trunk (height, or -1: the animal stands upright), last bone of the trunk
void figure(inout vec3 p) { vec3 w = vec3(0.); for (int k = 0; k < 3; k++) { float b = aBi[k]; if (b < uTo.y + .5) w.x += aBw[k]; else if (b < uHd.w - .5) w.y += aBw[k]; else if (b < uHd.w + .5) w.z += aBw[k]; }
  p = mix(p, uHd.xyz + (p - uHd.xyz) * aV.y, w.z); float g = 1. + (aV.x - 1.) * w.x + (aV.z - 1.) * w.y; p.x *= g; if (uTo.x < 0.) p.z *= g; else { vec2 a = vec2(mix(uTo.x, uHd.y, clamp((p.z - uTo.z) / max(uHd.z - uTo.z, .01), 0., 1.)), 0.); p.y = a.x + (p.y - a.x) * (1. + (g - 1.) * .8); } }
void posed(inout vec3 p, inout vec3 n) { figure(p); vec4 X = vec4(0.), Y = vec4(0.), Z = vec4(0.);
  ${far ? 'clip3(aX.x > .5 ? aB : aA, X, Y, Z, 1.);' : 'if (aX.x < .999) clip3(aA, X, Y, Z, 1. - aX.x); if (aX.x > .001) clip3(aB, X, Y, Z, aX.x);'}
  float s = dot(aBw.${far ? 'xy, vec2(1.)' : 'xyz, vec3(1.)'}); vec4 q = vec4(p, s); p = vec3(dot(X, vec4(p, 1.)), dot(Y, vec4(p, 1.)), dot(Z, vec4(p, 1.))) / s; n = normalize(vec3(dot(X.xyz, n), dot(Y.xyz, n), dot(Z.xyz, n))); }
`;
const VERTS = far => s => { s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\n' + POSE(far)).replace('#include <uv_vertex>', '#include <uv_vertex>\nvec3 pP = position, pN = normal; posed(pP, pN); vRest = position; vWet = aX.y; vKin = vec4(aX.zw, aV.w, aV.x);').replace('#include <beginnormal_vertex>', 'vec3 objectNormal = pN;').replace('#include <begin_vertex>', 'vec3 transformed = pP;'); };
// what makes one animal different from the next: age, moult, scars, blazes. c: colour, r: place on the resting body, n, m: noise (coarse, fine), wetness; vKin: seed, kind, marks, girth
const MARKS = /* glsl */`flat varying vec4 vKin; uniform float uSp; uniform vec3 uSunF, uSunC, uSkyC;
void marks(inout vec3 c, vec3 r, vec4 n, vec4 m, float wet) { float sd = vKin.x, kd = floor(vKin.y + .5), mk = vKin.z, L = dot(c, vec3(.3, .6, .1)), ax = abs(r.x);
  if (uSp < .5) { // seals. 0 cow, 1 bull, 2 pup
    float old = smoothstep(.52, .60, n.r + (mk - .55) * .5) * step(.3, mk) * (1. - wet); c = mix(c, c * vec3(1.5, 1.36, 1.16) + .01, old * .8); // last year's coat, coming off in patches
    if (kd == 1.) { float s1 = smoothstep(.045, .0, abs(fract(r.z * 5. + r.y * 7. * (sd - .5) + n.r * .7 + sd * 9.) - .5)) * smoothstep(.52, .62, n.b) * smoothstep(.05, .3, r.z); c = mix(c, vec3(.30, .23, .19), s1 * mk * .8); c *= mix(1., .72, smoothstep(.3, .55, r.z) * smoothstep(.8, .6, r.z)); }
    if (kd == 2.) c = vec3(.026, .024, .023) * (.7 + .7 * m.r) + vec3(.05, .04, .032) * smoothstep(.12, .02, r.y) * mk; }
  else if (uSp < 1.5) { // penguins. 0 adult, 1 last year's young, 2 chick in down, 3 in moult
    bool front = r.z > .015 && r.y < .47 && ax < .115; 
    if (kd == 0.) c = mix(c, c * vec3(.74, .62, .46), clamp(smoothstep(.26, .06, r.y + n.r * .12) * mk * 1.3, 0., 1.)); // off the nest: mud and guano on the belly
    else if (kd == 1.) { c = front ? vec3(.62, .62, .59) : mix(vec3(.085, .10, .115), c, .25); if (r.y > .5) c = mix(c, vec3(.30, .32, .33), smoothstep(.02, .045, ax) * smoothstep(.6, .57, r.y)); }
    else if (kd == 2.) { c = mix(vec3(.060, .046, .036), vec3(.12, .095, .075), front ? .9 : 0.) * (.7 + .8 * m.r); c = mix(c, vec3(.10, .115, .13), smoothstep(.5, .56, n.r) * step(.55, mk) * step(r.y, .47)); }
    else { float t = smoothstep(.40, .56, n.r * .7 + m.r * .4 - .08); c = mix(c, vec3(.33, .29, .245) * (.7 + .6 * m.r), t * (L < .2 ? .85 : .55)); } }
  else if (uSp < 2.5) { // horses. 0 bay, 1 dark bay, 2 chestnut, 3 grey, 4 foal
    bool pt = L < .024; float hair = .75 + .5 * m.r;
    if (kd == 1.) c = pt ? c : mix(c, vec3(.020, .014, .011), .72); else if (kd == 2.) c = pt && r.y > .55 ? vec3(.12, .062, .034) * hair : pt ? c * vec3(2.4, 1.6, 1.1) : c * vec3(1.45, 1.08, .82);
    else if (kd == 3.) { float dap = smoothstep(.40, .62, n.g + (n.r - .5) * .8); c = pt ? vec3(.075, .076, .08) * hair : mix(vec3(.17, .17, .172), vec3(.42, .41, .39), clamp(dap * .7 + smoothstep(1.3, 1.6, r.y) * .6 + mk * .3, 0., 1.)); } else if (kd == 4.) c = pt && r.y < .75 ? vec3(.12, .09, .065) : c * vec3(1.5, 1.4, 1.35);
    if (mk > .35 && r.z > .98 && r.y > 1.3 && ax < .012 + .03 * mk && r.y - 2.9 + r.z * 1.15 > -.04) if (mk > .7 || r.y > 1.56) c = vec3(.40, .37, .33); // star or blaze
    float leg = fract(sd * 7.3 + step(0., r.x) * .37 + step(0., r.z) * .61); if (leg > .62 && r.y > .07 && r.y < .12 + .3 * fract(sd * 13.7 + leg)) c = mix(c, vec3(.34, .31, .27) * hair, smoothstep(.45, .8, leg) * smoothstep(.12 + .3 * fract(sd * 13.7 + leg), .06 + .22 * fract(sd * 13.7 + leg), r.y)); // socks
    c *= mix(1., .72, smoothstep(.45, .75, n.r) * .5); c = mix(c, vec3(.36, .30, .22), .45 * smoothstep(.62, .2, r.y) * smoothstep(.4, .7, n.r) * (1. - wet)); } // sand and mud
  else if (uSp < 3.5) { // baboons. 0 mother, 1 male, 2 youngster, 3 infant
    float g = smoothstep(.4, .8, m.b) * .5 + n.r * .5; c *= mix(vec3(1.5, 1.46, 1.42), vec3(3., 2.75, 2.3), g); if (kd == 1.) c *= mix(1., .62, smoothstep(.0, .2, r.z) * smoothstep(.42, .55, r.y)); 
    if (kd == 0. && mk > .55 && r.z < -.36 && r.y < .56 && r.y > .42) c = vec3(.24, .115, .10); if (kd == 3.) c = L < .02 || r.z > .5 ? vec3(.26, .15, .125) : vec3(.020, .017, .016); } }
// the lit fringe of hair and down at the outline, which plastic does not have
vec3 fringe(vec3 c, vec3 n, vec3 v, float wet) { float e = 1. - clamp(dot(n, v), 0., 1.), q = e * e * e; vec3 l = (viewMatrix * vec4(uSunF, 0.)).xyz; float b = clamp(.35 - dot(v, l) * .8, 0., 1.) * clamp(dot(n, l) * .8 + .45, 0., 1.); return (c * .8 + .02) * q * (uSkyC * .30 + uSunC * b * .42) * (1. - .8 * wet); }
`;
/* coat(): short fur or feathers. scale: metres of one repeat of the pattern. comb: how much the pattern is drawn out along the body. aX.y of an individual makes it wet: darker and glossy. */
export function coat(tex, { far = false, scale = .5, comb = 3, bump = .5, vary = .35, dry = .82, soaked = .30, dark = .42, key = '', sp = 9, head = [0, 0, 0, 99], trunk = [0, 99, 0] } = {}) {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: dry }), u = { tBank: { value: tex }, uBankT: U.uTime, tFur: { value: grainTile() }, uFur: { value: new THREE.Vector4(1 / scale, comb, bump, vary) }, uCoat: { value: new THREE.Vector3(dry, soaked, dark) }, uSp: { value: sp }, uHd: { value: new THREE.Vector4(...head) }, uTo: { value: new THREE.Vector4(...trunk, 0) }, uSunF: U.uSunDir, uSunC: U.uSunColor, uSkyC: U.uSkyColor };
  m.onBeforeCompile = s => { Object.assign(s.uniforms, u); VERTS(far)(s); if (far) { s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vWet; varying vec3 vRest; uniform vec3 uCoat; uniform vec4 uFur; uniform sampler2D tFur;' + MARKS).replace('#include <color_fragment>', `#include <color_fragment>
      vec4 fl = texture2D(tFur, vRest.zy * uFur.x * vec2(.13, .19) + vRest.x * .1 + vKin.x * vec2(3.1, 7.7)); marks(diffuseColor.rgb, vRest, fl, fl.barg, vWet); diffuseColor.rgb *= mix(1., uCoat.z, vWet) * (.8 + .4 * fl.r);`).replace('#include <roughnessmap_fragment>', 'float roughnessFactor = mix(uCoat.x, uCoat.y, vWet);').replace('#include <opaque_fragment>', 'outgoingLight += fringe(diffuseColor.rgb, normal, normalize(vViewPosition), vWet);\n#include <opaque_fragment>'); return; }
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vRest; varying float vWet; uniform sampler2D tFur; uniform vec4 uFur; uniform vec3 uCoat;' + MARKS)
      .replace('#include <color_fragment>', `#include <color_fragment>
        vec2 fA = vec2(vRest.y, vRest.z / uFur.y) * uFur.x, fB = vec2(vRest.x, vRest.z / uFur.y) * uFur.x; float fk = clamp(abs(normalize(vRest - vec3(0., vRest.y * .5, vRest.z)).x) * 1.6 - .3, 0., 1.);
        vec4 fu = mix(texture2D(tFur, fB), texture2D(tFur, fA), fk), fl = mix(texture2D(tFur, fB * .21 + .37), texture2D(tFur, fA * .21 + .37), fk); vec4 fm = texture2D(tFur, vRest.zy * uFur.x * vec2(.13, .19) + vRest.x * .1 + vKin.x * vec2(3.1, 7.7)); marks(diffuseColor.rgb, vRest, fm, fu, vWet); float hgt = fu.r * .6 + fu.b * .25 + fl.r * .5;
        diffuseColor.rgb *= (1. + uFur.w * ((fl.r - .5) * 1.5 + (fu.r - .5) * .9 + (fu.b - .5) * .5)) * mix(1., uCoat.z, vWet);`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = clamp(mix(uCoat.x, uCoat.y, vWet) + (fu.b - .5) * .25, .1, 1.);')
      .replace('#include <opaque_fragment>', 'outgoingLight += fringe(diffuseColor.rgb, normal, normalize(vViewPosition), vWet);\n#include <opaque_fragment>')
      .replace('#include <normal_fragment_maps>', `{ vec3 dx = dFdx(vViewPosition), dy = dFdy(vViewPosition), r1 = cross(dy, normal), r2 = cross(normal, dx); float dt = dot(dx, r1); vec2 dh = clamp(vec2(dFdx(hgt), dFdy(hgt)), -.2, .2) * uFur.z * .02 * (1. - .6 * vWet); vec3 gr = sign(dt) * (dh.x * r1 + dh.y * r2); normal = normalize(abs(dt) * normal - gr); }`); };
  m.customProgramCacheKey = () => 'coat2' + far + key; return m;
}
export function coatDepth(tex, far, { head = [0, 0, 0, 99], trunk = [0, 99, 0] } = {}) { const m = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking }); m.onBeforeCompile = s => { s.uniforms.tBank = { value: tex }; s.uniforms.uBankT = U.uTime; s.uniforms.uHd = { value: new THREE.Vector4(...head) }; s.uniforms.uTo = { value: new THREE.Vector4(...trunk, 0) }; s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\n' + POSE(far)).replace('#include <begin_vertex>', 'vec3 transformed = position, pN = vec3(0., 1., 0.); posed(transformed, pN);'); }; m.customProgramCacheKey = () => 'coatdepth2' + far; return m; }

// ---------- crowds ----------
/* tiers: [{ geo, px, cap }] finest first; an individual uses the first whose px it reaches on screen. mats: [near material, far material]; near is used for tier 0 (and 1 if `fine` says so). */
const V = new THREE.Vector3(), Qn = new THREE.Quaternion(), E = new THREE.Euler(0, 0, 0, 'YXZ'), S = new THREE.Vector3(), M = new THREE.Matrix4(), PM = new THREE.Matrix4(), PL = Array.from({ length: 6 }, () => new THREE.Vector4());
export class Crowd {
  constructor({ parent, n, tiers, mats, depth, size = 2, fine = 1, shadow = true, order, focus = 0, proxy = null }) { // focus: in a great crowd the fine models go to the middle of the picture first
    this.focus = focus;
    this.n = n; this.live = n; this.size = size; this.M = new Float32Array(n * 16); this.A = new Float32Array(n * 4); this.B = new Float32Array(n * 4); this.X = new Float32Array(n * 2); this.C = new Float32Array(n * 3).fill(1); this.K = new Float32Array(n * 2); this.V = new Float32Array(n * 4).fill(1); this.R = new Float32Array(n * 3).fill(1); for (let i = 0; i < n; i++) { this.K[i * 2] = (i * .754877) % 1; this.V[i * 4 + 3] = 0; } this.S = new Float32Array(n).fill(1); this.on = new Uint8Array(n).fill(1); this.parent = parent; this.count = 0; const animated = !!depth;
    this.t = tiers.map((t, k) => { const cap = Math.min(n, t.cap || n), g = new THREE.InstancedBufferGeometry(); g.index = t.geo.index; for (const a in t.geo.attributes) g.setAttribute(a, t.geo.attributes[a]);
      const mesh = new THREE.InstancedMesh(g, mats[k < fine ? 0 : 1], cap); mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3), 3); const at = [mesh.instanceMatrix, mesh.instanceColor];
      if (animated) { for (const [nm, w] of [['aA', 4], ['aB', 4], ['aX', 4], ['aV', 4]]) { const a = new THREE.InstancedBufferAttribute(new Float32Array(cap * w), w); g.setAttribute(nm, a); at.push(a); } mesh.customDepthMaterial = depth[k < fine ? 0 : 1]; }
      at.forEach(a => a.setUsage(THREE.DynamicDrawUsage)); mesh.count = 0; mesh.frustumCulled = false; mesh.castShadow = shadow && t.shadow !== false; mesh.receiveShadow = true; if (order != null) mesh.renderOrder = order; parent.add(mesh); return { mesh, cap, px: t.px, at }; });
    if (proxy) { // one cheap body throws the shadows of the finer ones
      const g = new THREE.InstancedBufferGeometry(); g.index = proxy.geo.index; for (const a in proxy.geo.attributes) g.setAttribute(a, proxy.geo.attributes[a]); const mesh = new THREE.InstancedMesh(g, new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false }), proxy.cap), at = [mesh.instanceMatrix]; for (const [nm, w] of [['aA', 4], ['aB', 4], ['aX', 4], ['aV', 4]]) { const a = new THREE.InstancedBufferAttribute(new Float32Array(proxy.cap * w), w); g.setAttribute(nm, a); at.push(a); } at.forEach(a => a.setUsage(THREE.DynamicDrawUsage)); mesh.customDepthMaterial = depth[1]; mesh.castShadow = true; mesh.frustumCulled = false; mesh.count = 0; parent.add(mesh); this.proxy = { mesh, cap: proxy.cap, upto: proxy.upto, at, k: 0 }; }
  }
  put(i, x, y, z, yaw = 0, scale = 1, pitch = 0, roll = 0) { E.set(pitch, yaw, roll); M.compose(V.set(x, y, z), Qn.setFromEuler(E), S.set(scale * this.R[i * 3], scale * this.R[i * 3 + 1], scale * this.R[i * 3 + 2])).toArray(this.M, i * 16); this.S[i] = scale; }
  // the figure of one animal. girth, head, neck: factors; marks 0..1; kind: see MARKS; w, h, l: stretch across, up and along. Before put()
  form(i, { girth = 1, head = 1, neck = 1, marks = 0, kind = 0, seed = this.K[i * 2], w = 1, h = 1, l = 1 } = {}) { this.V.set([girth, head, neck, marks], i * 4); this.K[i * 2] = seed; this.K[i * 2 + 1] = kind; this.R.set([w, h, l], i * 3); }
  // which movement: rows [first, frames] of the bank, turns per second (0: phase is set by hand every frame), phase
  clip(i, rows, rate = 0, phase = 0) { const o = i * 4; this.A[o] = rows[0]; this.A[o + 1] = rows[1]; this.A[o + 2] = rate; this.A[o + 3] = phase; }
  clipB(i, rows, rate, phase, mix) { const o = i * 4; this.B[o] = rows[0]; this.B[o + 1] = rows[1]; this.B[o + 2] = rate; this.B[o + 3] = phase; this.X[i * 2] = mix; }
  tint(i, r, g = r, b = r) { this.C[i * 3] = r; this.C[i * 3 + 1] = g; this.C[i * 3 + 2] = b; }
  own(x, v, i, d) { x[d] = this.X[i * 2]; x[d + 1] = this.X[i * 2 + 1]; x[d + 2] = this.K[i * 2]; x[d + 3] = this.K[i * 2 + 1]; for (let c = 0; c < 4; c++) v[d + c] = this.V[i * 4 + c]; }
  sort(camera) { // everyone in the picture, into the right level of detail
    const o = this.parent.matrixWorld.elements, cx = camera.position.x - o[12], cy = camera.position.y - o[13], cz = camera.position.z - o[14], pix = Math.min(1100, innerHeight * Math.min(devicePixelRatio || 1, 1.5)) / (2 * Math.tan(camera.fov * Math.PI / 360)), t = this.t, T = t.length;
    const e2 = camera.matrixWorldInverse.elements, e = PM.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse).elements; for (let k = 0; k < 4; k++) { const r = k >> 1, s = k & 1 ? -1 : 1, p = PL[k], x = e[3] + s * e[r], y = e[7] + s * e[4 + r], z = e[11] + s * e[8 + r], w = e[15] + s * e[12 + r], l = Math.sqrt(x * x + y * y + z * z); p.set(x / l, y / l, z / l, (w + x * o[12] + y * o[13] + z * o[14]) / l); }
    for (const q of t) q.k = 0; const Pr = this.proxy; if (Pr) Pr.k = 0; const MM = this.M, sz = this.size, pad = 3 + camera.fov * .3; let total = 0; const F = this.focus, vx = -e2[2], vy = -e2[6], vz = -e2[10], rim = 1 / Math.max(.004, camera.fov * Math.PI / 360 * 1.5);
    each: for (let i = 0; i < this.live; i++) { if (!this.on[i]) continue; const x = MM[i * 16 + 12], y = MM[i * 16 + 13], z = MM[i * 16 + 14], r = sz * this.S[i] + pad; for (let k = 0; k < 4; k++) { const p = PL[k]; if (p.x * x + p.y * y + p.z * z + p.w < -r) continue each; }
      const dx = x - cx, dy = y - cy, dz = z - cz, dd = Math.sqrt(dx * dx + dy * dy + dz * dz); let px = sz * this.S[i] * pix / dd, k = 0; if (F) { const c = (dx * vx + dy * vy + dz * vz) / dd; px *= 1 + F * (.5 - Math.min(1.4, Math.sqrt(Math.max(0, 2 - 2 * c)) * rim)); } while (k < T - 1 && (px < t[k].px || t[k].k >= t[k].cap)) k++; const q = t[k]; if (px < q.px || q.k >= q.cap) continue; const j = q.k++; total++;
      const a = q.at; let s = i * 16, d = j * 16, w = a[0].array; for (let c = 0; c < 16; c++) w[d + c] = MM[s + c]; w = a[1].array; for (let c = 0; c < 3; c++) w[j * 3 + c] = this.C[i * 3 + c];
      if (a.length > 2) { w = a[2].array; s = i * 4; d = j * 4; for (let c = 0; c < 4; c++) w[d + c] = this.A[s + c]; w = a[3].array; for (let c = 0; c < 4; c++) w[d + c] = this.B[s + c]; this.own(a[4].array, a[5].array, i, d); }
      if (Pr && k <= Pr.upto && Pr.k < Pr.cap) { const h = Pr.k++, b = Pr.at; w = b[0].array; for (let c = 0; c < 16; c++) w[h * 16 + c] = MM[i * 16 + c]; w = b[1].array; for (let c = 0; c < 4; c++) w[h * 4 + c] = this.A[i * 4 + c]; w = b[2].array; for (let c = 0; c < 4; c++) w[h * 4 + c] = this.B[i * 4 + c]; this.own(b[3].array, b[4].array, i, h * 4); } }
    if (Pr) { Pr.mesh.count = Pr.k; Pr.mesh.visible = Pr.k > 0; if (Pr.k) for (const a of Pr.at) { a.clearUpdateRanges(); a.addUpdateRange(0, Pr.k * a.itemSize); a.needsUpdate = true; } }
    for (const q of t) { q.mesh.count = q.k; q.mesh.visible = q.k > 0; if (q.k) for (const a of q.at) { a.clearUpdateRanges(); a.addUpdateRange(0, q.k * a.itemSize); a.needsUpdate = true; } } this.count = total;
  }
}

// ---------- rock ----------
/* Sandstone by the sea: scanned rock (world/scans.js), coloured by the place on the island (metres from the group's origin).
   guano: 0..1 white of the birds; stain: 0..1 brown polish of the seals; tide: height of the dark wet band. rockScans() must have run */
let scans = null; export async function rockScans(renderer, level) { if (!scans && renderer) scans = await createScans(renderer, { set: 'ground', quality: level, size: 512, layers: ['rockWorn', 'cliff', 'rockFine'] }).catch(e => (console.warn('shore: no rock scans', e), null)); return scans; }
export function rockMaterial({ guano = .3, stain = .5, tide = 1.1, warm = 0 } = {}) {
  const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: .95 }), u = { tG: { value: grainTile() }, uRk: { value: new THREE.Vector4(guano, stain, tide, warm) }, uTimeR: U.uTime, ...(scans?.uniforms) }, none = !scans;
  m.onBeforeCompile = s => { Object.assign(s.uniforms, u);
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vLp, vLn;').replace('#include <project_vertex>', `vLp = transformed; vLn = objectNormal;
      #include <project_vertex>`);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
      ${none ? `#define G_rockWorn 0\n#define G_cliff 0\n#define G_rockFine 0\nstruct Scan { vec3 mul; vec2 push; float tone; }; Scan ground(int i, vec2 p) { return Scan(vec3(1.), vec2(0.), 1.); } Scan groundPlain(int i, vec2 p) { return ground(i, p); }` : scans.glsl}
      varying vec3 vLp, vLn; uniform sampler2D tG; uniform vec4 uRk; uniform float uTimeR; vec3 rkN;`)
      .replace('#include <color_fragment>', `
        vec3 rn = normalize(vLn); vec2 st = normalize(rn.xz + 1e-4); float up = rn.y, face = smoothstep(.80, .60, up); vec2 q0 = vLp.xz, q1 = vec2(dot(vLp.xz, vec2(-st.y, st.x)), vLp.y * 1.1 + dot(vLp.xz, st) * .35);
        vec4 r0 = texture2D(tG, q0 * .0083 + .3), r1 = texture2D(tG, q0 * .031), r2 = texture2D(tG, q0 * .17 + vLp.y * .05);
        Scan a = ground(G_rockWorn, q0 * .8), b = ground(G_cliff, q0 * .62 + 7.), c = ground(G_cliff, q1 * .9), f = groundPlain(G_rockFine, mix(q0, q1, step(.5, face)) * .8);
        float ab = smoothstep(.42, .58, r1.r + (a.tone - b.tone) * .12); vec3 mt = mix(mix(b.mul, a.mul, ab), c.mul, face) * mix(vec3(1.), f.mul, .7); float tone = mix(mix(b.tone, a.tone, ab), c.tone, face); vec2 ps = mix(b.push, a.push, ab) + f.push * .6; 
        rkN = mix(vec3(ps.x, 0., ps.y), vec3(-st.y * c.push.x, c.push.y, st.x * c.push.x), face) * 1.1;
        vec3 base = mix(vec3(.205, .176, .142), vec3(.40, .352, .286), smoothstep(.3, .72, r1.r * .5 + r2.r * .15 + r0.r * .35)); base = mix(base, vec3(.30, .205, .125), uRk.w * smoothstep(.45, .7, r1.g * .4 + r2.r * .6) * .5);
        base = mix(base, vec3(.135, .110, .085), uRk.y * smoothstep(.44, .68, r0.r * .5 + r1.a * .5) * .7);           // where the seals lie the stone is dark and polished
        base *= mt;
        float gu = smoothstep(.47, .80, r0.a * .34 + r1.r * .30 + r2.r * .22 + clamp(vLp.y * .035, 0., .16) + (tone - 1.) * .16) * smoothstep(.45, .85, up), run_ = smoothstep(.55, .85, texture2D(tG, vec2(q1.x * .23, q1.y * .02)).r) * face * .5; // droppings: pale wash on the tops, runs down the faces, none in the cracks
        base = mix(base, vec3(.46, .42, .33) * mix(vec3(1.), mt, .55), uRk.x * clamp(gu * 1.2 + run_ * r0.a, 0., 1.));
        float line = uRk.z + (r1.r - .5) * 1.6 + (r2.r - .5) * .7 + .12 * sin(uTimeR * .45 + vLp.x * .05), damp_ = smoothstep(line + .35, line - .25, vLp.y); base = mix(base, base * vec3(.36, .35, .33), damp_); base = mix(base, vec3(.040, .044, .022) * tone, damp_ * smoothstep(.45, .7, r2.r) * smoothstep(.9, .1, vLp.y) * .7);
        diffuseColor.rgb = base;`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = mix(.94, .36 + .22 * r2.r, damp_);')
      .replace('#include <normal_fragment_maps>', 'normal = normalize(normal + (viewMatrix * vec4(rkN, 0.)).xyz);')
      .replace('#include <aomap_fragment>', '#include <aomap_fragment>\n reflectedLight.indirectDiffuse *= vec3(1.02, .84, .66); reflectedLight.indirectSpecular *= mix(.25, 1., damp_);'); }; // in shade the light comes off warm rock too, not only from the blue sky
  m.customProgramCacheKey = () => 'shorerock3' + none; return m;
}
/* an islet from its outline: poly [[x, z], ...] in metres from the origin. height(d, x, z): d metres inside the outline (negative: outside). Generator; returns { mesh, at(x, z), inside(x, z) } */
export function* islet({ poly, cell, height, mat, skirt = 9 }) {
  let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9; for (const [x, z] of poly) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); } x0 -= skirt + cell; z0 -= skirt + cell; const nx = Math.ceil((x1 + skirt + cell - x0) / cell) + 1, nz = Math.ceil((z1 + skirt + cell - z0) / cell) + 1, D = new Float32Array(nx * nz), H = new Float32Array(nx * nz); let t0 = performance.now();
  for (let j = 0; j < nz; j++) { if (performance.now() - t0 > 3) { yield; t0 = performance.now(); } const z = z0 + j * cell; for (let i = 0; i < nx; i++) { const x = x0 + i * cell; let m = 1e12, c = false; for (let a = 0, b = poly.length - 1; a < poly.length; b = a++) { const [ax, az] = poly[a], [bx, bz] = poly[b], ex = bx - ax, ez = bz - az, px = x - ax, pz = z - az, l = ex * ex + ez * ez, t = l ? Math.max(0, Math.min(1, (px * ex + pz * ez) / l)) : 0, u = px - ex * t, w = pz - ez * t, d = u * u + w * w; if (d < m) m = d; if (az > z !== bz > z && x < (bx - ax) * (z - az) / (bz - az) + ax) c = !c; } D[j * nx + i] = Math.sqrt(m) * (c ? 1 : -1); H[j * nx + i] = height(D[j * nx + i], x, z); } }
  yield; const id = new Int32Array(nx * nz).fill(-1), P = [], I = []; for (let j = 0; j < nz - 1; j++) for (let i = 0; i < nx - 1; i++) { const q = [j * nx + i, j * nx + i + 1, (j + 1) * nx + i, (j + 1) * nx + i + 1]; if (q.every(k => H[k] < -.6)) continue; for (const k of q) if (id[k] < 0) { id[k] = P.length / 3; P.push(x0 + (k % nx) * cell, H[k], z0 + (k / nx | 0) * cell); } const [a, b, c, d] = q.map(k => id[k]); Math.abs(H[q[0]] - H[q[3]]) < Math.abs(H[q[1]] - H[q[2]]) ? I.push(a, c, d, a, d, b) : I.push(a, c, b, b, c, d); }
  yield; const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(P), 3)); g.setIndex(I); g.computeVertexNormals(); const mesh = new THREE.Mesh(g, mat); mesh.castShadow = mesh.receiveShadow = true;
  const bil = A => (x, z) => { const u = clamp((x - x0) / cell, 0, nx - 1.01), v = clamp((z - z0) / cell, 0, nz - 1.01), i = u | 0, j = v | 0, a = u - i, b = v - j, o = j * nx + i; return (A[o] * (1 - a) + A[o + 1] * a) * (1 - b) + (A[o + nx] * (1 - a) + A[o + nx + 1] * a) * b; };
  return { mesh, at: bil(H), inside: bil(D), box: [x0 + skirt, z0 + skirt, x1, z1] };
}
