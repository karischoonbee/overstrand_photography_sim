// Geometry for the aeroplane: the shell's shape (shared by model, window cut-outs and sunlight), a builder that packs every part into one buffer, and a small solid sculptor.
// The sculptor (signed distance solids, surface nets) is condensed from animals/kit.js in Mabamba by soldierinwhite (GPL-3.0).
// Aeroplane space: metres, X right from the centre line, y up and z aft from the photographer's eye level, nose towards -z.
import * as THREE from 'three';
const { abs, max, min, pow, sqrt, sign, cos, sin, PI, hypot } = Math;

// ---------- shell: stations [z, half width, top, bottom, squareness] ----------
const NOSE = [[-2.10, .17, -.42, -.74, 2.1], [-2.04, .29, -.35, -.86, 2.4], [-1.85, .385, -.292, -.94, 2.8], [-1.5, .455, -.262, -.985, 3.2], [-1.12, .52, -.24, -1.01, 4]];
const TAIL = [[-.62, .56, .46, -1.02, 5], [-.2, .565, .465, -1.02, 5], [.55, .56, .46, -1.01, 5], [.95, .535, .41, -.96, 4.6], [1.6, .42, .16, -.84, 3.6], [2.6, .27, -.08, -.64, 2.8], [3.6, .15, -.16, -.47, 2.3], [4.40, .055, -.17, -.34, 2.1], [4.46, .010, -.225, -.265, 2]];
function curve(T, z, c) { // monotone cubic through the stations
  let i = 0; while (i < T.length - 2 && z > T[i + 1][0]) i++; const n = T.length, d = j => (T[j + 1][c] - T[j][c]) / (T[j + 1][0] - T[j][0]), sl = j => j <= 0 ? d(0) : j >= n - 1 ? d(n - 2) : d(j - 1) * d(j) <= 0 ? 0 : 2 * d(j - 1) * d(j) / (d(j - 1) + d(j));
  const h = T[i + 1][0] - T[i][0], t = max(0, min(1, (z - T[i][0]) / h)), t2 = t * t, t3 = t2 * t; return (2 * t3 - 3 * t2 + 1) * T[i][c] + (t3 - 2 * t2 + t) * h * sl(i) + (3 * t2 - 2 * t3) * T[i + 1][c] + (t3 - t2) * h * sl(i + 1);
}
export function station(z, inset = 0) {
  let r; if (z <= -1.12) r = [1, 2, 3, 4].map(c => curve(NOSE, z, c)); else if (z >= -.62) r = [1, 2, 3, 4].map(c => curve(TAIL, z, c)); else { const t = (z + 1.12) / .5; r = [1, 2, 3, 4].map(c => NOSE[4][c] + (TAIL[0][c] - NOSE[4][c]) * t); }
  return { hw: r[0] - inset, yc: (r[1] + r[2]) / 2, hh: (r[1] - r[2]) / 2 - inset, n: r[3] };
}
export const shellX = (y, z, inset = 0) => { const s = station(z, inset); return s.hw * pow(max(0, 1 - pow(min(1, abs((y - s.yc) / s.hh)), s.n)), 1 / s.n); };
export const shellY = (x, z, inset = 0) => { const s = station(z, inset); return s.yc + s.hh * pow(max(0, 1 - pow(min(1, abs(x / s.hw)), s.n)), 1 / s.n); };

// ---------- openings: signed distances, negative inside. The same three functions exist in GLSL below ----------
const smax = (a, b, k) => { const h = max(k - abs(a - b), 0) / k; return max(a, b) + h * h * k * .25; };
export const door = (z, y) => smax(smax(abs(y) - .345, z - .43, .16), (-.86 + (y + .345) * .44 - z) * .915, .16);
export const quarter = (z, y) => smax(smax(-.12 - y, .58 - z, .12), (y - .30 + (z - .6) * .42) * .92, .12) ;
export const screen = (x, s) => smax(abs(x) - .475, abs(s - .43) - .392, .2);
export const OPEN_GLSL = `
float sx(float a,float b,float k){float h=max(k-abs(a-b),0.)/k;return max(a,b)+h*h*k*.25;}
float doorD(float z,float y){return sx(sx(abs(y)-.345,z-.43,.16),(-.86+(y+.345)*.44-z)*.915,.16);}
float quartD(float z,float y){return sx(sx(-.12-y,.58-z,.12),(y-.30+(z-.6)*.42)*.92,.12);}
float screenD(float x,float s){return sx(abs(x)-.475,abs(s-.43)-.392,.2);}
`;
export function outline(sdf, cx, cy, n) { // the zero line of an opening as seen from a point inside it
  const o = []; for (let i = 0; i < n; i++) { const a = i / n * 2 * PI, c = cos(a), s = sin(a); let lo = 0, hi = 1.6; for (let k = 0; k < 26; k++) { const m = (lo + hi) / 2; if (sdf(cx + c * m, cy + s * m) < 0) lo = m; else hi = m; } o.push([cx + c * lo, cy + s * lo]); } return o;
}

let F = 1; export const setDetail = f => { F = f; }; const seg = (n, lo) => max(min(n, lo), Math.round(n * F)); // fewer segments on slower machines

// ---------- builder ----------
const tc = new THREE.Color();
export class Builder {
  constructor() { this.P = []; this.N = []; this.C = []; this.T = []; this.K = []; this.V = []; this.I = []; this.n = 0; }
  // o: k kind, c colour, part, piv [x,y,z], w weight or (x,y,z)=>weight, ins 0 outside | 1 inside, ao, m Matrix4, uv [u0,v0,u1,v1] atlas rectangle, col (color,x,y,z)=>void
  add(g, o = {}) {
    if (!g.attributes.normal) g.computeVertexNormals(); if (o.m) { g.applyMatrix4(o.m); }
    const p = g.attributes.position, n = g.attributes.normal, t = g.attributes.uv, c = g.attributes.color, base = this.n, piv = o.piv || [0, 0, 0], R = o.uv;
    tc.set(o.c ?? '#888'); const r0 = tc.r, g0 = tc.g, b0 = tc.b, w = o.w ?? 1, ins = o.ins ?? 1, ao = o.ao ?? 1;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i); this.P.push(x, y, z); this.N.push(n.getX(i), n.getY(i), n.getZ(i));
      if (c) tc.setRGB(c.getX(i), c.getY(i), c.getZ(i)); else tc.setRGB(r0, g0, b0); o.col?.(tc, x, y, z); this.C.push(tc.r, tc.g, tc.b);
      let u = t ? t.getX(i) : 0, v = t ? t.getY(i) : 0; if (R) { u = R[0] + (R[2] - R[0]) * u; v = R[1] + (R[3] - R[1]) * v; } this.T.push(u, v);
      this.K.push(o.k ?? 1, o.part ?? 0, typeof w === 'function' ? w(x, y, z) : w, ins ? (typeof ao === 'function' ? ao(x, y, z) : ao) : -1); this.V.push(piv[0], piv[1], piv[2]);
    }
    const ix = g.index; if (ix) for (let i = 0; i < ix.count; i++) this.I.push(base + ix.getX(i)); else for (let i = 0; i < p.count; i++) this.I.push(base + i);
    this.n += p.count; g.dispose(); return this;
  }
  build(isCut) { // isCut(kind): triangles whose shader discards go last, as a second group, so the rest keeps its early depth test
    if (isCut) { const a = [], c = []; for (let i = 0; i < this.I.length; i += 3) (isCut(this.K[this.I[i] * 4]) ? c : a).push(this.I[i], this.I[i + 1], this.I[i + 2]); this.I = a.concat(c); this.split = a.length; }
    const g = new THREE.BufferGeometry(), A = (n, a, k) => g.setAttribute(n, new THREE.BufferAttribute(new Float32Array(a), k)); A('position', this.P, 3); A('normal', this.N, 3); A('color', this.C, 3); A('uv', this.T, 2); A('aK', this.K, 4); A('aPiv', this.V, 3);
    g.setIndex(new THREE.BufferAttribute(this.n > 65535 ? new Uint32Array(this.I) : new Uint16Array(this.I), 1)); g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 9); if (isCut) { g.addGroup(0, this.split, 0); g.addGroup(this.split, this.I.length - this.split, 1); } return g;
  }
}
export function grid(nu, nv, f, closeV = false) { // f(u, v) -> [x, y, z, tu?, tv?], u and v 0..1
  const P = [], T = [], I = [], w = closeV ? nv : nv + 1; for (let i = 0; i <= nu; i++) for (let j = 0; j < w; j++) { const q = f(i / nu, j / nv); P.push(q[0], q[1], q[2]); T.push(q[3] ?? i / nu, q[4] ?? j / nv); }
  for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) { const a = i * w + j, b = i * w + (j + 1) % w, c = a + w, d = b + w; I.push(a, b, c, b, d, c); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(T, 2)); g.setIndex(I); g.computeVertexNormals(); return g;
}
export const loft = (zs, inset = 0, na = 56) => grid(zs.length - 1, seg(na, 32), (u, v) => { const z = zs[Math.round(u * (zs.length - 1))], s = station(z, inset), a = v * 2 * PI, c = cos(a), q = sin(a), e = 2 / s.n; return [s.hw * sign(c) * pow(abs(c), e), s.yc + s.hh * sign(q) * pow(abs(q), e), z]; }, true);
export const vec = p => new THREE.Vector3(p[0], p[1], p[2]);
// a tube along points; r may be a number or (t) => radius; flat squashes it along `up`
export function tube(pts, r, { ns = 24, nr = 8, closed = false, flat = 1, up = null, caps = true, sharp = false } = {}) {
  ns = seg(ns, 2); nr = seg(nr, 5);
  const V = pts.map(vec), cv = sharp ? { getPoint(t) { const f = t * (V.length - 1), i = min(V.length - 2, f | 0); return V[i].clone().lerp(V[i + 1], f - i); }, getTangent(t) { const f = t * (V.length - 1), i = min(V.length - 2, f | 0); return V[i + 1].clone().sub(V[i]).normalize(); } } : new THREE.CatmullRomCurve3(V, closed, 'centripetal'), R = typeof r === 'function' ? r : () => r; let u = null; const rows = [];
  for (let i = 0; i <= ns; i++) { const t = i / ns, p = cv.getPoint(closed && i === ns ? 0 : t), d = cv.getTangent(closed && i === ns ? 0 : t).normalize(); if (up) u = vec(up); else if (!u) u = abs(d.y) < .9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0); u = u.clone().addScaledVector(d, -u.dot(d)).normalize(); rows.push([p, u, new THREE.Vector3().crossVectors(d, u), R(t)]); }
  const e = caps && !closed ? 1 : 0, n = ns + e * 2; return grid(n, nr, (a, b) => { const i = Math.round(a * n) - e, q = rows[max(0, min(ns, i))], cap = i < 0 || i > ns ? .02 : 1, an = b * 2 * PI, c = cos(an) * q[3] * flat * cap, s = sin(an) * q[3] * cap; return [q[0].x + q[1].x * c + q[2].x * s, q[0].y + q[1].y * c + q[2].y * s, q[0].z + q[1].z * c + q[2].z * s]; }, true);
}
export function lathe(prof, n = 28) { return new THREE.LatheGeometry(prof.map(p => new THREE.Vector2(p[0], p[1])), seg(n, 10)); } // about y
export const M = (x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, s = 1) => new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz, 'YXZ')), Array.isArray(s) ? vec(s) : new THREE.Vector3(s, s, s));
export function foil(secs, axis, na = 26, camber = .022) { na = seg(na, 16); // a wing through sections { at: [x, y, z] leading edge, chord, thick }; thickness grows along axis ('y' or 'x')
  return grid(secs.length - 1, na, (u, v) => { const s = secs[Math.round(u * (secs.length - 1))], a = v * 2 * PI, x = .5 + .5 * cos(a), t = s.thick / .2 * (.2969 * sqrt(x) - .126 * x - .3516 * x * x + .2843 * x ** 3 - .1036 * x ** 4), y = (sin(a) >= 0 ? t : -t) + camber * 4 * x * (1 - x); return axis === 'y' ? [s.at[0], s.at[1] + y * s.chord, s.at[2] + x * s.chord] : [s.at[0] + y * s.chord, s.at[1], s.at[2] + x * s.chord]; }, true);
}

// ---------- solids ----------
export const cone = (a, ra, b, rb, o = {}) => ({ t: 0, a, ra, b, rb, ...o }), ball = (a, r, o = {}) => ({ t: 0, a, ra: r, b: a, rb: r, ...o }), ell = (c, r, o = {}) => ({ t: 1, c, r, ...o }), box = (c, h, e, o = {}) => ({ t: 2, c, h, e, ...o });
export const both = L => L.flat(9).flatMap(p => { const m = v => v && [-v[0], v[1], v[2]], q = { ...p, a: m(p.a), b: m(p.b), c: m(p.c) }; if (p.rot) q.rot = [p.rot[0], -p.rot[1], -p.rot[2]]; return [p, q]; });
function compile(L) {
  return L.flat(9).map(p => { const o = { ...p, k: p.k ?? .02, col: new THREE.Color(p.c0 ?? '#888') };
    if (p.t) { const e = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(...(p.rot || [0, 0, 0]))).transpose().elements, [cx, cy, cz] = p.c, tr = f => (x, y, z) => { x -= cx; y -= cy; z -= cz; return f(e[0] * x + e[4] * y + e[8] * z, e[1] * x + e[5] * y + e[9] * z, e[2] * x + e[6] * y + e[10] * z); };
      if (p.t === 1) { const [rx, ry, rz] = p.r, m = min(rx, ry, rz); o.R = max(rx, ry, rz); o.d = tr((x, y, z) => { const A = x / rx, B = y / ry, C = z / rz, D = A / rx, E = B / ry, G = C / rz, k0 = sqrt(A * A + B * B + C * C), k1 = sqrt(D * D + E * E + G * G); return k0 < 1e-6 ? -m : k0 * (k0 - 1) / k1; }); }
      else { const [hx, hy, hz] = p.h, r = p.e; o.R = sqrt(hx * hx + hy * hy + hz * hz); o.d = tr((x, y, z) => { const a = abs(x) - hx + r, b = abs(y) - hy + r, c = abs(z) - hz + r, A = max(a, 0), B = max(b, 0), C = max(c, 0); return sqrt(A * A + B * B + C * C) + min(max(a, b, c), 0) - r; }); } }
    else { const [ax, ay, az] = p.a, bx = p.b[0] - ax, by = p.b[1] - ay, bz = p.b[2] - az, l2 = bx * bx + by * by + bz * bz, ra = p.ra, dr = p.rb - ra; o.d = (x, y, z) => { x -= ax; y -= ay; z -= az; const t = l2 < 1e-12 ? 0 : max(0, min(1, (x * bx + y * by + z * bz) / l2)); x -= bx * t; y -= by * t; z -= bz * t; return sqrt(x * x + y * y + z * z) - ra - dr * t; }; }
    return o; });
}
function field(ps, x, y, z) { let d = 1e9; for (let i = 0; i < ps.length; i++) { const p = ps[i], e = p.d(x, y, z), k = p.k; if (p.sub) { const h = max(k - abs(-e - d), 0) / k; d = max(d, -e) + h * h * k * .25; } else { const h = max(k - abs(e - d), 0) / k; d = min(d, e) - h * h * k * .25; } } return d; }
export const solid = L => { const ps = compile(L); return (x, y, z) => field(ps, x, y, z); };
export function sculpt(L, { cell, displace, paint, mix = 1.2 }) {
  const ps = compile(L), kx = max(...ps.map(p => p.k)), lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9]; for (const p of ps) if (!p.sub) for (const [q, r] of p.t ? [[p.c, p.rot ? [p.R, p.R, p.R] : p.r || p.h]] : [[p.a, [p.ra, p.ra, p.ra]], [p.b, [p.rb, p.rb, p.rb]]]) for (let i = 0; i < 3; i++) { lo[i] = min(lo[i], q[i] - r[i] - cell * 2.5 - kx * .3); hi[i] = max(hi[i], q[i] + r[i] + cell * 2.5 + kx * .3); }
  const [nx, ny, nz] = [0, 1, 2].map(i => Math.ceil((hi[i] - lo[i]) / cell) + 1), D = new Float32Array(nx * ny * nz), B = 6, hd = B * cell * .87, X = i => lo[0] + i * cell, Y = i => lo[1] + i * cell, Z = i => lo[2] + i * cell;
  for (let k = 0; k < nz; k += B) for (let j = 0; j < ny; j += B) for (let i = 0; i < nx; i += B) {
    let m = 1e9; const ds = ps.map(p => { const d = p.d(X(i + 3), Y(j + 3), Z(k + 3)); if (!p.sub) m = min(m, d); return d; }), far = abs(m) > hd * 1.3 + kx + cell * 2 && (m > 0 || !ps.some((p, q) => p.sub && ds[q] < hd * 2)), near = far ? null : ps.filter((p, q) => p.sub ? ds[q] < hd * 2.2 + p.k * 2 : ds[q] < max(m, 0) + hd * 2.4 + kx * 1.5);
    for (let c = k; c < min(nz, k + B); c++) for (let b = j; b < min(ny, j + B); b++) for (let a = i; a < min(nx, i + B); a++) { let d = m; if (!far) { d = field(near, X(a), Y(b), Z(c)); if (displace && abs(d) < cell * 3) d += displace(X(a), Y(b), Z(c)); } D[a + nx * (b + ny * c)] = d; }
  }
  const id = new Int32Array(nx * ny * nz).fill(-1), P = [], I = [], sz = nx * ny, v = new Float32Array(8);
  for (let k = 0; k < nz - 1; k++) for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
    const o = i + nx * j + sz * k; let mask = 0; for (let q = 0; q < 8; q++) { v[q] = D[o + (q & 1) + (q >> 1 & 1) * nx + (q >> 2) * sz]; if (v[q] < 0) mask |= 1 << q; } if (!mask || mask === 255) continue;
    let n = 0, x = 0, y = 0, z = 0; for (let q = 0; q < 8; q++) for (let ax = 1; ax < 8; ax <<= 1) { const r = q | ax; if (r !== q && (v[q] < 0) !== (v[r] < 0)) { const t = v[q] / (v[q] - v[r]); n++; x += (q & 1) + (ax === 1 ? t : 0); y += (q >> 1 & 1) + (ax === 2 ? t : 0); z += (q >> 2) + (ax === 4 ? t : 0); } }
    id[o] = P.length / 3; P.push(lo[0] + (i + x / n) * cell, lo[1] + (j + y / n) * cell, lo[2] + (k + z / n) * cell);
  }
  const quad = (a, b, c, d, f) => f ? I.push(a, b, c, a, c, d) : I.push(a, c, b, a, d, c);
  for (let k = 1; k < nz - 1; k++) for (let j = 1; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) { const o = i + nx * j + sz * k, s = D[o] < 0; if (s !== D[o + 1] < 0) quad(id[o - nx - sz], id[o - sz], id[o], id[o - nx], s); if (s !== D[o + nx] < 0) quad(id[o - 1 - sz], id[o - 1], id[o], id[o - sz], s); if (s !== D[o + sz] < 0) quad(id[o - 1 - nx], id[o - nx], id[o], id[o - 1], s); }
  const nv = P.length / 3, N = new Float32Array(nv * 3), C = new Float32Array(nv * 3), e = cell * .7, cs = cell * mix, c = new THREE.Color(), all = new Float32Array(ps.length); let close = ps;
  const F = (x, y, z) => field(close, x, y, z) + (displace ? displace(x, y, z) : 0);
  for (let q = 0; q < nv; q++) { const x = P[q * 3], y = P[q * 3 + 1], z = P[q * 3 + 2]; let m = 1e9; for (let i = 0; i < ps.length; i++) { all[i] = ps[i].d(x, y, z); if (!ps[i].sub) m = min(m, all[i]); } close = ps.filter((p, i) => all[i] < (p.sub ? p.k * 1.5 + e * 3 : m + kx * 1.5 + e * 3));
    let a = F(x + e, y, z) - F(x - e, y, z), b = F(x, y + e, z) - F(x, y - e, z), g = F(x, y, z + e) - F(x, y, z - e); const l = hypot(a, b, g) || 1; a /= l; b /= l; g /= l; N.set([a, b, g], q * 3);
    let r = 0, gg = 0, bb = 0, w = 0; for (let i = 0; i < ps.length; i++) if (!ps[i].sub) { const k = Math.exp((m - all[i]) / cs); r += ps[i].col.r * k; gg += ps[i].col.g * k; bb += ps[i].col.b * k; w += k; } c.setRGB(r / w, gg / w, bb / w); paint?.(c, x, y, z, a, b, g); C.set([c.r, c.g, c.b], q * 3); }
  const G = new THREE.BufferGeometry(); G.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); G.setAttribute('normal', new THREE.BufferAttribute(N, 3)); G.setAttribute('color', new THREE.BufferAttribute(C, 3)); G.setIndex(I); return G;
}

export function cull(g, eye, margin) { // drops triangles that face away from every place the eye can be
  const p = g.attributes.position, n = g.attributes.normal, ix = g.index.array, keep = [], away = i => n.getX(i) * (eye[0] - p.getX(i)) + n.getY(i) * (eye[1] - p.getY(i)) + n.getZ(i) * (eye[2] - p.getZ(i)) < -margin;
  for (let i = 0; i < ix.length; i += 3) if (!(away(ix[i]) && away(ix[i + 1]) && away(ix[i + 2]))) keep.push(ix[i], ix[i + 1], ix[i + 2]); g.setIndex(keep); return pack(g);
}
export function pack(g) { // drops vertices nobody uses
  const o = Array.from(g.index.array), m = new Map(), r = new THREE.BufferGeometry(), id = o.map(i => { if (!m.has(i)) m.set(i, m.size); return m.get(i); }); for (const [n, a] of Object.entries(g.attributes)) { const k = a.itemSize, t = new Float32Array(m.size * k); for (const [i, j] of m) for (let q = 0; q < k; q++) t[j * k + q] = a.array[i * k + q]; r.setAttribute(n, new THREE.BufferAttribute(t, k)); } r.setIndex(id); return r;
}
