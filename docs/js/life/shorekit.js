// Kit for the animals of the shore: a sculptor that works in small steps, bones whose movements are baked into a texture,
// and crowds: hundreds of individuals, each with its own movement, in one draw call per level of detail.
// sculpt() and makeRig() are adapted from beastkit.js and kit.js in Mabamba by soldierinwhite (GPL-3.0).
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { U, clamp, noise2, quality } from '../shared.js';
import { grainTile } from '../world/sea.js';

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
  return { names, b, rest, inv, root, at: Object.fromEntries(names.map(n => [n, all[n].at])), index: n => { const i = names.indexOf(n); if (i < 0) throw new Error('rig: no bone ' + n); return i; }, reset() { for (const n of names) { b[n].position.copy(rest[n]); b[n].rotation.set(0, 0, 0); b[n].scale.set(1, 1, 1); } } };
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
attribute vec4 aBi, aBw, aA, aB; attribute vec2 aX; uniform highp sampler2D tBank; uniform float uBankT; varying vec3 vRest; varying float vWet;
void bone3(int b, int r, out vec4 x, out vec4 y, out vec4 z) { x = texelFetch(tBank, ivec2(b * 3, r), 0); y = texelFetch(tBank, ivec2(b * 3 + 1, r), 0); z = texelFetch(tBank, ivec2(b * 3 + 2, r), 0); }
void clip3(vec4 c, inout vec4 X, inout vec4 Y, inout vec4 Z, float w) {
  float f = fract(uBankT * c.z + c.w) * c.y, i = floor(f); int r0 = int(c.x + i), r1 = int(c.x + mod(i + 1., c.y)); vec4 x, y, z; f -= i;
  for (int k = 0; k < ${far ? 2 : 3}; k++) { if (aBw[k] < .01) break; int b = int(aBi[k] + .5);
    ${far ? 'bone3(b, f > .5 ? r1 : r0, x, y, z); X += x * aBw[k] * w; Y += y * aBw[k] * w; Z += z * aBw[k] * w;' : 'bone3(b, r0, x, y, z); float g = aBw[k] * w; X += x * g * (1. - f); Y += y * g * (1. - f); Z += z * g * (1. - f); bone3(b, r1, x, y, z); X += x * g * f; Y += y * g * f; Z += z * g * f;'} } }
void posed(inout vec3 p, inout vec3 n) { vec4 X = vec4(0.), Y = vec4(0.), Z = vec4(0.);
  ${far ? 'clip3(aX.x > .5 ? aB : aA, X, Y, Z, 1.);' : 'if (aX.x < .999) clip3(aA, X, Y, Z, 1. - aX.x); if (aX.x > .001) clip3(aB, X, Y, Z, aX.x);'}
  float s = dot(aBw.${far ? 'xy, vec2(1.)' : 'xyz, vec3(1.)'}); vec4 q = vec4(p, s); p = vec3(dot(X, vec4(p, 1.)), dot(Y, vec4(p, 1.)), dot(Z, vec4(p, 1.))) / s; n = normalize(vec3(dot(X.xyz, n), dot(Y.xyz, n), dot(Z.xyz, n))); }
`;
const VERTS = far => s => { s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\n' + POSE(far)).replace('#include <uv_vertex>', '#include <uv_vertex>\nvec3 pP = position, pN = normal; posed(pP, pN); vRest = position; vWet = aX.y;').replace('#include <beginnormal_vertex>', 'vec3 objectNormal = pN;').replace('#include <begin_vertex>', 'vec3 transformed = pP;'); };
/* coat(): short fur or feathers. scale: metres of one repeat of the pattern. comb: how much the pattern is drawn out along the body. aX.y of an individual makes it wet: darker and glossy. */
export function coat(tex, { far = false, scale = .5, comb = 3, bump = .5, vary = .35, dry = .82, soaked = .30, dark = .42, key = '' } = {}) {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: dry }), u = { tBank: { value: tex }, uBankT: U.uTime, tFur: { value: grainTile() }, uFur: { value: new THREE.Vector4(1 / scale, comb, bump, vary) }, uCoat: { value: new THREE.Vector3(dry, soaked, dark) } };
  m.onBeforeCompile = s => { Object.assign(s.uniforms, u); VERTS(far)(s); if (far) { s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vWet; uniform vec3 uCoat;').replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb *= mix(1., uCoat.z, vWet);').replace('#include <roughnessmap_fragment>', 'float roughnessFactor = mix(uCoat.x, uCoat.y, vWet);'); return; }
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vRest; varying float vWet; uniform sampler2D tFur; uniform vec4 uFur; uniform vec3 uCoat;')
      .replace('#include <color_fragment>', `#include <color_fragment>
        vec2 fA = vec2(vRest.y, vRest.z / uFur.y) * uFur.x, fB = vec2(vRest.x, vRest.z / uFur.y) * uFur.x; float fk = clamp(abs(normalize(vRest - vec3(0., vRest.y * .5, vRest.z)).x) * 1.6 - .3, 0., 1.);
        vec4 fu = mix(texture2D(tFur, fB), texture2D(tFur, fA), fk), fl = mix(texture2D(tFur, fB * .21 + .37), texture2D(tFur, fA * .21 + .37), fk); float hgt = fu.r * .6 + fu.b * .25 + fl.r * .5;
        diffuseColor.rgb *= (1. + uFur.w * ((fl.r - .5) * 1.5 + (fu.r - .5) * .9 + (fu.b - .5) * .5)) * mix(1., uCoat.z, vWet);`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = clamp(mix(uCoat.x, uCoat.y, vWet) + (fu.b - .5) * .25, .1, 1.);')
      .replace('#include <normal_fragment_maps>', `{ vec3 dx = dFdx(vViewPosition), dy = dFdy(vViewPosition), r1 = cross(dy, normal), r2 = cross(normal, dx); float dt = dot(dx, r1); vec2 dh = clamp(vec2(dFdx(hgt), dFdy(hgt)), -.2, .2) * uFur.z * .02 * (1. - .6 * vWet); vec3 gr = sign(dt) * (dh.x * r1 + dh.y * r2); normal = normalize(abs(dt) * normal - gr); }`); };
  m.customProgramCacheKey = () => 'coat' + far + key; return m;
}
export function coatDepth(tex, far) { const m = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking }); m.onBeforeCompile = s => { s.uniforms.tBank = { value: tex }; s.uniforms.uBankT = U.uTime; s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\n' + POSE(far)).replace('#include <begin_vertex>', 'vec3 transformed = position, pN = vec3(0., 1., 0.); posed(transformed, pN);'); }; m.customProgramCacheKey = () => 'coatdepth' + far; return m; }

// ---------- crowds ----------
/* tiers: [{ geo, px, cap }] finest first; an individual uses the first whose px it reaches on screen. mats: [near material, far material]; near is used for tier 0 (and 1 if `fine` says so). */
const V = new THREE.Vector3(), Qn = new THREE.Quaternion(), E = new THREE.Euler(0, 0, 0, 'YXZ'), S = new THREE.Vector3(), M = new THREE.Matrix4(), PM = new THREE.Matrix4(), PL = Array.from({ length: 6 }, () => new THREE.Vector4());
export class Crowd {
  constructor({ parent, n, tiers, mats, depth, size = 2, fine = 1, shadow = true, order, focus = 0, proxy = null }) { // focus: in a great crowd the fine models go to the middle of the picture first
    this.focus = focus;
    this.n = n; this.live = n; this.size = size; this.M = new Float32Array(n * 16); this.A = new Float32Array(n * 4); this.B = new Float32Array(n * 4); this.X = new Float32Array(n * 2); this.C = new Float32Array(n * 3).fill(1); this.S = new Float32Array(n).fill(1); this.on = new Uint8Array(n).fill(1); this.parent = parent; this.count = 0; const animated = !!depth;
    this.t = tiers.map((t, k) => { const cap = Math.min(n, t.cap || n), g = new THREE.InstancedBufferGeometry(); g.index = t.geo.index; for (const a in t.geo.attributes) g.setAttribute(a, t.geo.attributes[a]);
      const mesh = new THREE.InstancedMesh(g, mats[k < fine ? 0 : 1], cap); mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3), 3); const at = [mesh.instanceMatrix, mesh.instanceColor];
      if (animated) { for (const [nm, w] of [['aA', 4], ['aB', 4], ['aX', 2]]) { const a = new THREE.InstancedBufferAttribute(new Float32Array(cap * w), w); g.setAttribute(nm, a); at.push(a); } mesh.customDepthMaterial = depth[k < fine ? 0 : 1]; }
      at.forEach(a => a.setUsage(THREE.DynamicDrawUsage)); mesh.count = 0; mesh.frustumCulled = false; mesh.castShadow = shadow && t.shadow !== false; mesh.receiveShadow = true; if (order != null) mesh.renderOrder = order; parent.add(mesh); return { mesh, cap, px: t.px, at }; });
    if (proxy) { // one cheap body throws the shadows of the finer ones
      const g = new THREE.InstancedBufferGeometry(); g.index = proxy.geo.index; for (const a in proxy.geo.attributes) g.setAttribute(a, proxy.geo.attributes[a]); const mesh = new THREE.InstancedMesh(g, new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false }), proxy.cap), at = [mesh.instanceMatrix]; for (const [nm, w] of [['aA', 4], ['aB', 4], ['aX', 2]]) { const a = new THREE.InstancedBufferAttribute(new Float32Array(proxy.cap * w), w); g.setAttribute(nm, a); at.push(a); } at.forEach(a => a.setUsage(THREE.DynamicDrawUsage)); mesh.customDepthMaterial = depth[1]; mesh.castShadow = true; mesh.frustumCulled = false; mesh.count = 0; parent.add(mesh); this.proxy = { mesh, cap: proxy.cap, upto: proxy.upto, at, k: 0 }; }
  }
  put(i, x, y, z, yaw = 0, scale = 1, pitch = 0, roll = 0) { E.set(pitch, yaw, roll); M.compose(V.set(x, y, z), Qn.setFromEuler(E), S.setScalar(scale)).toArray(this.M, i * 16); this.S[i] = scale; }
  // which movement: rows [first, frames] of the bank, turns per second (0: phase is set by hand every frame), phase
  clip(i, rows, rate = 0, phase = 0) { const o = i * 4; this.A[o] = rows[0]; this.A[o + 1] = rows[1]; this.A[o + 2] = rate; this.A[o + 3] = phase; }
  clipB(i, rows, rate, phase, mix) { const o = i * 4; this.B[o] = rows[0]; this.B[o + 1] = rows[1]; this.B[o + 2] = rate; this.B[o + 3] = phase; this.X[i * 2] = mix; }
  tint(i, r, g = r, b = r) { this.C[i * 3] = r; this.C[i * 3 + 1] = g; this.C[i * 3 + 2] = b; }
  sort(camera) { // everyone in the picture, into the right level of detail
    const o = this.parent.matrixWorld.elements, cx = camera.position.x - o[12], cy = camera.position.y - o[13], cz = camera.position.z - o[14], pix = Math.min(1100, innerHeight * Math.min(devicePixelRatio || 1, 1.5)) / (2 * Math.tan(camera.fov * Math.PI / 360)), t = this.t, T = t.length;
    const e2 = camera.matrixWorldInverse.elements, e = PM.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse).elements; for (let k = 0; k < 4; k++) { const r = k >> 1, s = k & 1 ? -1 : 1, p = PL[k], x = e[3] + s * e[r], y = e[7] + s * e[4 + r], z = e[11] + s * e[8 + r], w = e[15] + s * e[12 + r], l = Math.sqrt(x * x + y * y + z * z); p.set(x / l, y / l, z / l, (w + x * o[12] + y * o[13] + z * o[14]) / l); }
    for (const q of t) q.k = 0; const Pr = this.proxy; if (Pr) Pr.k = 0; const MM = this.M, sz = this.size, pad = 3 + camera.fov * .3; let total = 0; const F = this.focus, vx = -e2[2], vy = -e2[6], vz = -e2[10], rim = 1 / Math.max(.004, camera.fov * Math.PI / 360 * 1.5);
    each: for (let i = 0; i < this.live; i++) { if (!this.on[i]) continue; const x = MM[i * 16 + 12], y = MM[i * 16 + 13], z = MM[i * 16 + 14], r = sz * this.S[i] + pad; for (let k = 0; k < 4; k++) { const p = PL[k]; if (p.x * x + p.y * y + p.z * z + p.w < -r) continue each; }
      const dx = x - cx, dy = y - cy, dz = z - cz, dd = Math.sqrt(dx * dx + dy * dy + dz * dz); let px = sz * this.S[i] * pix / dd, k = 0; if (F) { const c = (dx * vx + dy * vy + dz * vz) / dd; px *= 1 + F * (.5 - Math.min(1.4, Math.sqrt(Math.max(0, 2 - 2 * c)) * rim)); } while (k < T - 1 && (px < t[k].px || t[k].k >= t[k].cap)) k++; const q = t[k]; if (px < q.px || q.k >= q.cap) continue; const j = q.k++; total++;
      const a = q.at; let s = i * 16, d = j * 16, w = a[0].array; for (let c = 0; c < 16; c++) w[d + c] = MM[s + c]; w = a[1].array; for (let c = 0; c < 3; c++) w[j * 3 + c] = this.C[i * 3 + c];
      if (a.length > 2) { w = a[2].array; s = i * 4; d = j * 4; for (let c = 0; c < 4; c++) w[d + c] = this.A[s + c]; w = a[3].array; for (let c = 0; c < 4; c++) w[d + c] = this.B[s + c]; w = a[4].array; w[j * 2] = this.X[i * 2]; w[j * 2 + 1] = this.X[i * 2 + 1]; }
      if (Pr && k <= Pr.upto && Pr.k < Pr.cap) { const h = Pr.k++, b = Pr.at; w = b[0].array; for (let c = 0; c < 16; c++) w[h * 16 + c] = MM[i * 16 + c]; w = b[1].array; for (let c = 0; c < 4; c++) w[h * 4 + c] = this.A[i * 4 + c]; w = b[2].array; for (let c = 0; c < 4; c++) w[h * 4 + c] = this.B[i * 4 + c]; w = b[3].array; w[h * 2] = this.X[i * 2]; w[h * 2 + 1] = this.X[i * 2 + 1]; } }
    if (Pr) { Pr.mesh.count = Pr.k; Pr.mesh.visible = Pr.k > 0; if (Pr.k) for (const a of Pr.at) { a.clearUpdateRanges(); a.addUpdateRange(0, Pr.k * a.itemSize); a.needsUpdate = true; } }
    for (const q of t) { q.mesh.count = q.k; q.mesh.visible = q.k > 0; if (q.k) for (const a of q.at) { a.clearUpdateRanges(); a.addUpdateRange(0, q.k * a.itemSize); a.needsUpdate = true; } } this.count = total;
  }
}

// ---------- rock ----------
/* Sandstone by the sea: colour, damp, guano and cracks by the place on the island (metres from the group's origin), so a boulder belongs to the ledge it lies on.
   guano: 0..1 white of the birds; stain: 0..1 brown polish of the seals; tide: height of the dark wet band */
export function rockMaterial({ guano = .3, stain = .5, tide = 1.1, warm = 0, dip = [.6, .8] } = {}) {
  const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: .95 }); if (quality.level) m.defines.FINE_ROCK = 1; const u = { tG: { value: grainTile() }, uRk: { value: new THREE.Vector4(guano, stain, tide, warm) }, uTimeR: U.uTime, uDip: { value: new THREE.Vector2(...dip) } };
  m.onBeforeCompile = s => { Object.assign(s.uniforms, u);
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vLp, vLn;').replace('#include <project_vertex>', `vec4 lp = vec4(transformed, 1.); vec3 ln = objectNormal;
      #ifdef USE_INSTANCING
        lp = instanceMatrix * lp; ln = normalize(mat3(instanceMatrix) * ln);
      #endif
      vLp = lp.xyz; vLn = ln;
      #include <project_vertex>`);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
      varying vec3 vLp, vLn; uniform sampler2D tG; uniform vec4 uRk; uniform float uTimeR; uniform vec2 uDip;
      vec4 tri(float k, vec3 w) { return texture2D(tG, vLp.zy * k) * w.x + texture2D(tG, vLp.xz * k) * w.y + texture2D(tG, vLp.xy * k) * w.z; }
      float relief_(vec3 p, vec3 w, float wob) { vec2 q = w.y > .4 ? p.xz : w.x > w.z ? p.zy : p.xy; vec4 a = texture2D(tG, q * .17), b = texture2D(tG, q * .83); vec2 d = vec2(dot(p.xz, uDip) + p.y * .8 + wob, dot(p.xz, vec2(-uDip.y, uDip.x)));
        return texture2D(tG, vec2(d.x * .034, d.y * .015)).a * 1.56 + texture2D(tG, vec2(d.x * .13 + .4, d.y * .06)).a * 1.04 + texture2D(tG, q * .031).a * .5 + a.a * .8 + a.r * .5 + b.a * .16 + b.r * .14 + texture2D(tG, q * 3.1).b * .02; }`)
      .replace('#include <color_fragment>', `
        vec3 rw = pow(abs(normalize(vLn)), vec3(3.)); rw /= rw.x + rw.y + rw.z; float up = normalize(vLn).y; vec4 r1 = tri(.031, rw), r2 = tri(.17, rw), r3 = tri(.83, rw), r4 = tri(3.1, rw);
        vec2 dq = vec2(dot(vLp.xz, uDip) + vLp.y * .8 + (r1.r - .5) * 5., dot(vLp.xz, vec2(-uDip.y, uDip.x))); vec4 sA = texture2D(tG, vec2(dq.x * .034, dq.y * .015)), sB = texture2D(tG, vec2(dq.x * .13 + .4, dq.y * .06)); float bed = sA.a * .6 + sB.a * .4, groove = smoothstep(.56, .36, bed) * smoothstep(.55, .85, up) + smoothstep(.45, .25, sB.a) * .4;   // the edges of the beds
        float hR = bed * 2.6 + r1.a * .5 + r2.a * .8 + r2.r * .5 + r3.a * .16 + r3.r * .14 + r4.b * .02, crack = smoothstep(.7, .95, r2.g + (r3.r - .5) * .5) * .55 * smoothstep(.4, .6, r1.r) + smoothstep(.75, .98, r3.g + (r4.r - .5) * .6) * .22;
        vec4 r0 = texture2D(tG, vLp.xz * .0083 + .3); vec3 base = mix(vec3(.15, .12, .092), vec3(.37, .305, .23), smoothstep(.3, .72, r1.r * .45 + r2.r * .3 + r0.r * .35)); base = mix(base, vec3(.40, .26, .14), uRk.w * smoothstep(.45, .7, r1.g * .4 + r2.r * .6) * .6);
        base = mix(base, vec3(.12, .092, .068), uRk.y * smoothstep(.66 - .3 * uRk.y, .84 - .3 * uRk.y, r0.r * .45 + r1.r * .4 + bed * .2 + r2.g * .12) * .8);                                  // where the seals lie the stone is dark and polished
        base = mix(base, vec3(.62, .585, .50), uRk.x * smoothstep(.55, .8, up) * smoothstep(.45, .64, r0.a * .3 + r1.a * .25 + r2.r * .3 + r3.r * .2 + clamp(vLp.y * .04, 0., .2))); // guano
        base *= (.62 + .76 * (r3.r * .55 + r4.b * .45)) * (1. - .55 * crack) * (1. - .62 * groove);
        float line = uRk.z + (r1.r - .5) * 1.6 + (r2.r - .5) * .7 + .12 * sin(uTimeR * .45 + vLp.x * .05), damp_ = smoothstep(line + .35, line - .25, vLp.y); base = mix(base, base * vec3(.32, .31, .28), damp_); base = mix(base, vec3(.045, .06, .022), damp_ * smoothstep(.5, .75, r2.r) * smoothstep(.8, .1, vLp.y) * .7);
        diffuseColor.rgb = base;`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = mix(mix(.95, .72, uRk.y * .5), .30 + .25 * r3.r, damp_);')
      .replace('#include <normal_fragment_maps>', `{ vec3 dx = dFdx(vViewPosition), dy = dFdy(vViewPosition), q1 = cross(dy, normal), q2 = cross(normal, dx); float dt = dot(dx, q1), px = length(dx) + length(dy); 
        #ifdef FINE_ROCK
          float wb = (r1.r - .5) * 5., h0 = relief_(vLp, rw, wb); vec2 dh = vec2(relief_(vLp + dFdx(vLp), rw, wb) - h0, relief_(vLp + dFdy(vLp), rw, wb) - h0) * .22;
        #else
          vec2 dh = vec2(dFdx(hR), dFdy(hR)) * .22;
        #endif
        dh = clamp(dh, -px * .5, px * .5); vec3 gr = sign(dt) * (dh.x * q1 + dh.y * q2); normal = normalize(abs(dt) * normal - gr); }`); };
  m.customProgramCacheKey = () => 'shorerock'; return m;
}
// three weathered boulders, flat-bottomed, about 1 m in radius
let stones; export function boulders() { return stones ??= [0, 1].map(k => [3, 1].map(det => { const g = new THREE.IcosahedronGeometry(1, det), p = g.attributes.position, v = new THREE.Vector3(), seen = new Map(), idx = [], P = [], n3 = (x, y, z) => { const f = (a, b) => noise2(a + 90 + k * 17, b + 90); return (f(x + z * .5, y) + f(z - y * .4, x) + f(y + x * .3, z)) / 3; };
  for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i); const key = v.toArray().map(c => c.toFixed(3)).join(); if (!seen.has(key)) { let r = .72 + .75 * (n3(v.x * 1.3, v.y * 1.3, v.z * 1.3) - .3) + .25 * (n3(v.x * 3.3, v.y * 3.3, v.z * 3.3) - .5); const a = [v.x * 1.15 + v.y * .15, v.y * .8, v.z * .92]; let q = Math.max(Math.abs(a[0] * .8 + a[1] * .55), Math.abs(a[1] + a[2] * .2) * 1.05, Math.abs(a[2] * .9 - a[0] * .3)); r *= 1 - .42 * Math.max(0, q - .62); seen.set(key, P.length / 3); P.push(a[0] * r * 1.25, a[1] * r * 1.15, a[2] * r * 1.25); } idx.push(seen.get(key)); }
  const o = new THREE.BufferGeometry(); o.setAttribute('position', new THREE.BufferAttribute(new Float32Array(P), 3)); o.setIndex(idx); o.computeVertexNormals(); return o; })); }
/* an islet from its outline: poly [[x, z], ...] in metres from the origin. height(d, x, z): d metres inside the outline (negative: outside). Generator; returns { mesh, at(x, z), inside(x, z) } */
export function* islet({ poly, cell, height, mat, skirt = 9 }) {
  let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9; for (const [x, z] of poly) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); } x0 -= skirt + cell; z0 -= skirt + cell; const nx = Math.ceil((x1 + skirt + cell - x0) / cell) + 1, nz = Math.ceil((z1 + skirt + cell - z0) / cell) + 1, D = new Float32Array(nx * nz), H = new Float32Array(nx * nz); let t0 = performance.now();
  for (let j = 0; j < nz; j++) { if (performance.now() - t0 > 3) { yield; t0 = performance.now(); } const z = z0 + j * cell; for (let i = 0; i < nx; i++) { const x = x0 + i * cell; let m = 1e12, c = false; for (let a = 0, b = poly.length - 1; a < poly.length; b = a++) { const [ax, az] = poly[a], [bx, bz] = poly[b], ex = bx - ax, ez = bz - az, px = x - ax, pz = z - az, l = ex * ex + ez * ez, t = l ? Math.max(0, Math.min(1, (px * ex + pz * ez) / l)) : 0, u = px - ex * t, w = pz - ez * t, d = u * u + w * w; if (d < m) m = d; if (az > z !== bz > z && x < (bx - ax) * (z - az) / (bz - az) + ax) c = !c; } D[j * nx + i] = Math.sqrt(m) * (c ? 1 : -1); H[j * nx + i] = height(D[j * nx + i], x, z); } }
  yield; const id = new Int32Array(nx * nz).fill(-1), P = [], I = []; for (let j = 0; j < nz - 1; j++) for (let i = 0; i < nx - 1; i++) { const q = [j * nx + i, j * nx + i + 1, (j + 1) * nx + i, (j + 1) * nx + i + 1]; if (q.every(k => H[k] < -.6)) continue; for (const k of q) if (id[k] < 0) { id[k] = P.length / 3; P.push(x0 + (k % nx) * cell, H[k], z0 + (k / nx | 0) * cell); } const [a, b, c, d] = q.map(k => id[k]); Math.abs(H[q[0]] - H[q[3]]) < Math.abs(H[q[1]] - H[q[2]]) ? I.push(a, c, d, a, d, b) : I.push(a, c, b, b, c, d); }
  yield; const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(P), 3)); g.setIndex(I); g.computeVertexNormals(); const mesh = new THREE.Mesh(g, mat); mesh.castShadow = mesh.receiveShadow = true;
  const bil = A => (x, z) => { const u = clamp((x - x0) / cell, 0, nx - 1.01), v = clamp((z - z0) / cell, 0, nz - 1.01), i = u | 0, j = v | 0, a = u - i, b = v - j, o = j * nx + i; return (A[o] * (1 - a) + A[o + 1] * a) * (1 - b) + (A[o + nx] * (1 - a) + A[o + nx + 1] * a) * b; };
  return { mesh, at: bil(H), inside: bil(D), box: [x0 + skirt, z0 + skirt, x1, z1] };
}
