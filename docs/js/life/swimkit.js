// A kit for things that swim: bodies lofted from a few profile curves, fins as real foils, a skin painted at centimetre scale, and a spine that bends in
// the vertex shader along the path the animal has swum. Method after kit.js / beastkit.js in Mabamba by soldierinwhite (GPL-3.0).
//
// Rest pose: nose at +z, back up, left flank at +x. t runs along the body, 0 at the snout, 1 at the fluke notch: z = (.5 - t) * L.
// a runs round a section: 0 belly, PI/2 left flank, PI back. Profile numbers are fractions of the body length L.
import * as THREE from 'three';
import { U, quality, clamp, lerp, smooth } from '../shared.js';
import { wet } from '../world/fx.js';
import { grainTile } from '../world/sea.js';

export const NN = 22, STEP = .05, TMAX = 1.05, TAU = Math.PI * 2;       // spine nodes, one every 5 % of the length
const BODY_V = .75;                                                     // the body has the top three quarters of the skin map, four fin cells share the rest

// smooth monotone curve through [[x, y], ...]: never overshoots between points. m0: slope at the start
export function curve(k, m0) {
  const n = k.length; if (n === 1) return () => k[0][1]; const d = [], m = new Array(n);
  for (let i = 0; i < n - 1; i++) d.push((k[i + 1][1] - k[i][1]) / Math.max(1e-6, k[i + 1][0] - k[i][0]));
  m[0] = m0 ?? d[0]; m[n - 1] = m0 === undefined ? d[n - 2] : 0; for (let i = 1; i < n - 1; i++) m[i] = d[i - 1] * d[i] <= 0 ? 0 : 2 * d[i - 1] * d[i] / (d[i - 1] + d[i]);
  let j = 0; return x => { if (x <= k[0][0]) return k[0][1]; if (x >= k[n - 1][0]) return k[n - 1][1]; if (k[j][0] > x) j = 0; while (k[j + 1][0] < x) j++; const h = k[j + 1][0] - k[j][0], u = (x - k[j][0]) / h, v = u * u, w = v * u; return (2 * w - 3 * v + 1) * k[j][1] + (w - 2 * v + u) * h * m[j] + (3 * v - 2 * w) * k[j + 1][1] + (w - v) * h * m[j + 1]; };
}
const bez = (p, s) => { let q = p.map(x => x.slice()); while (q.length > 1) q = q.slice(1).map((b, i) => b.map((v, j) => lerp(q[i][j], v, s))); return q[0]; };
export const bezier = p => s => bez(p, s);

// spec: { L, top, bot, wid, mid, nt, nb: tables over t (nt, nb: roundness of the upper and lower half, 2 = ellipse), cap, shape(t, a, out, W): extra carving in units of L }
export function body(spec) {
  const L = spec.L, T = curve(spec.top), B = curve(spec.bot), W = curve(spec.wid), M = curve(spec.mid || [[0, .45], [1, .5]]), nT = curve(spec.nt || [[0, 2], [1, 2]]), nB = curve(spec.nb || [[0, 2], [1, 2]]), cap = spec.cap ?? .012;
  function point(t, a, o) {
    const sc = t < cap ? Math.sqrt(Math.max(0, 1 - (1 - t / cap) ** 2)) : t > .992 ? Math.sqrt(Math.max(0, 1 - ((t - .992) / .008) ** 2)) : 1, y1 = T(t), y0 = B(t), ym = lerp(y0, y1, M(t)), w = W(t) * sc, s = Math.sin(a), c = -Math.cos(a), up = c > 0, e = 2 / (up ? nT(t) : nB(t));
    o[0] = w * Math.sign(s) * Math.pow(Math.abs(s), e); o[1] = ym + (up ? (y1 - ym) * Math.pow(c, e) : -(ym - y0) * Math.pow(-c, e)) * sc; o[2] = .5 - t; spec.shape?.(t, a, o, w);
    o[0] *= L; o[1] *= L; o[2] *= L; return o;
  }
  const p = [0, 0, 0], q = [0, 0, 0], r = [0, 0, 0];
  function normal(t, a, o) { const e = .004; point(t, a, p); point(t, a + e * 4, q); point(Math.min(t + e, .99), a, r); if (t + e > .99) { point(t - e, a, r); for (let i = 0; i < 3; i++) r[i] = 2 * p[i] - r[i]; } const ux = q[0] - p[0], uy = q[1] - p[1], uz = q[2] - p[2], vx = r[0] - p[0], vy = r[1] - p[1], vz = r[2] - p[2]; let x = uz * vy - uy * vz, y = ux * vz - uz * vx, z = uy * vx - ux * vy; const l = Math.sqrt(x * x + y * y + z * z) || 1; o[0] = x / l; o[1] = y / l; o[2] = z / l; return o; }
  const girth = t => { const a = W(t), b = (T(t) - B(t)) / 2; return Math.max(.004, Math.PI * (3 * (a + b) - Math.sqrt((3 * a + b) * (a + 3 * b)))) * L; };
  // angle round the section whose surface lies nearest to height y (metres) on the left flank
  const angleAt = (t, y) => { let lo = 0, hi = Math.PI; for (let i = 0; i < 16; i++) { const m = (lo + hi) / 2; point(t, m, p); if (p[1] < y) lo = m; else hi = m; } return (lo + hi) / 2; };
  return { L, spec, point, normal, top: t => T(t) * L, bot: t => B(t) * L, wid: t => W(t) * L, girth, angleAt };
}

// ---- mesh builder: everything of one animal goes into one geometry ----
// aK: part (0 body, 1 left flipper, 2 right flipper, 3 flukes, 4 back fin, 5 callosity or barnacle, 6 lower jaw, 7 baleen, 8 inside of the mouth), a 0..1 value of the part, pouch, shade (occlusion)
export function builder() {
  const P = [], N = [], UV = [], M = [], K = [], I = []; const g = { P, N, UV, M, K, I };
  // a grid of (nu + 1) x (nv + 1) points; vert(i, j) writes o = { p, uv, m, k }; wrap: the first and last column are the same line. Normals come from the grid itself
  g.grid = (nu, nv, vert, { wrap = false, flip = false, fix = null } = {}) => {
    const base = P.length / 3, w = nu + 1, o = { p: [0, 0, 0], uv: [0, 0], m: [0, 0], k: [0, 0, 0, 1] }, info = [];
    for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) { o.k[1] = o.k[2] = 0; o.k[3] = 1; vert(i, j, o); P.push(o.p[0], o.p[1], o.p[2]); UV.push(o.uv[0], o.uv[1]); M.push(o.m[0], o.m[1]); K.push(o.k[0], o.k[1], o.k[2], o.k[3]); if (fix) info.push(o.x); }
    const at = (i, j, c) => P[(base + j * w + i) * 3 + c], sg = flip ? -1 : 1;
    for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) {
      const i0 = i ? i - 1 : wrap ? nu - 1 : 0, i1 = i < nu ? i + 1 : wrap ? 1 : nu, j0 = j ? j - 1 : 0, j1 = j < nv ? j + 1 : nv; let ux = at(i1, j, 0) - at(i0, j, 0), uy = at(i1, j, 1) - at(i0, j, 1), uz = at(i1, j, 2) - at(i0, j, 2); const vx = at(i, j1, 0) - at(i, j0, 0), vy = at(i, j1, 1) - at(i, j0, 1), vz = at(i, j1, 2) - at(i, j0, 2);
      if (ux * ux + uy * uy + uz * uz < 1e-10) { const jj = j === 0 ? 1 : j === nv ? nv - 1 : j; ux = at(i1, jj, 0) - at(i0, jj, 0); uy = at(i1, jj, 1) - at(i0, jj, 1); uz = at(i1, jj, 2) - at(i0, jj, 2); }
      let x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx; const l = sg / (Math.sqrt(x * x + y * y + z * z) || 1); const n = [x * l, y * l, z * l]; fix?.(n, info[j * w + i], i, j); N.push(n[0], n[1], n[2]);
      if (i < nu && j < nv) { const q = base + j * w + i, r = q + w; flip ? I.push(q, r, q + 1, q + 1, r, r + 1) : I.push(q, q + 1, r, q + 1, r + 1, r); }
    }
  };
  g.done = L => { const b = new THREE.BufferGeometry(), f = (n, a, k) => b.setAttribute(n, new THREE.BufferAttribute(new Float32Array(a), k)); f('position', P, 3); f('normal', N, 3); f('uv', UV, 2); f('aM', M, 2); f('aK', K, 4); b.setIndex(P.length / 3 > 65535 ? new THREE.BufferAttribute(new Uint32Array(I), 1) : new THREE.BufferAttribute(new Uint16Array(I), 1)); b.boundingSphere = new THREE.Sphere(new THREE.Vector3(), L * 1.25); b.boundingBox = new THREE.Box3(new THREE.Vector3(-L, -L, -L), new THREE.Vector3(L, L, L)); return b; };
  return g;
}
export const uvBody = (t, a, o) => { o[0] = t / TMAX; o[1] = clamp(a / TAU, .002, .998) * BODY_V; return o; };
const uvFin = (cell, s, c, o) => { o[0] = (cell + .02 + .96 * s) * .25; o[1] = BODY_V + .01 + .23 * c; return o; };

// the trunk. rows: [[t0, t1, count], ...]; around: segments round the body, denser on the back, which is what an aeroplane sees
export function loft(g, B, { rows, around = 72, k = 1, pouch, shade } = {}) {
  const ts = [rows[0][0]]; for (const [a, b, n] of rows) { const m = Math.max(2, Math.round(n * k)); for (let i = 1; i <= m; i++) ts.push(a + (b - a) * i / m); } const nu = Math.max(12, Math.round(around * k / 2) * 2);
  const as = Array.from({ length: nu + 1 }, (_, i) => { const u = i / nu; return TAU * u + .38 * Math.sin(TAU * u); });
  g.grid(nu, ts.length - 1, (i, j, o) => { const t = ts[j], a = as[i]; B.point(t, a, o.p); uvBody(t, a, o.uv); o.m[0] = -o.p[2]; o.m[1] = (a - Math.PI) / TAU * B.girth(clamp(t, .06, .97)); o.k[0] = 0; o.k[2] = pouch ? pouch(t, a) : 0; o.k[3] = shade ? shade(t, a) : 1; }, { wrap: true, flip: true });
}
// a foil. le(s), te(s): leading and trailing edge as points in metres, s from 0 (root) to 1 (tip), or -1..1 for flukes (span: true); th(s) half thickness; up: thickness axis (or function of s)
export function foil(g, { le, te, th, up = [0, 1, 0], ns = 20, nc = 10, span = false, part, cells, mirror = false, blend = null, val = null, bend = null }) {
  const ss = Array.from({ length: ns + 1 }, (_, i) => { const u = i / ns; if (!span) return 1 - Math.pow(1 - u, 1.35); const w = u * 2 - 1; return Math.sign(w) * (1 - Math.pow(1 - Math.abs(w), 1.3)); }), sx = mirror ? -1 : 1, nl = nc * 2;
  const prof = c => (1.4845 * Math.sqrt(c) - .63 * c - 1.758 * c * c + 1.4215 * c * c * c - .518 * c * c * c * c) * 2, sec = ss.map(s => { const a = le(s), b = te(s), u = typeof up === 'function' ? up(s) : up; return { a, b, u, h: th(s) }; });
  // two sheets (upper, lower), each a grid; normals are fixed at the shared edges so that the edge is round and seamless
  for (const side of [1, -1]) g.grid(nc, ns, (i, j, o) => {
    const c = .5 - .5 * Math.cos(Math.PI * i / nc), q = sec[j], h = prof(c) * q.h * side; for (let k = 0; k < 3; k++) o.p[k] = lerp(q.a[k], q.b[k], c) + q.u[k] * h; o.p[0] *= sx; if (bend) bend(o.p, ss[j]);
    uvFin(cells[side > 0 ? 0 : 1], span ? ss[j] * .5 + .5 : ss[j], c, o.uv); o.m[0] = -(q.a[2] + (q.b[2] - q.a[2]) * c); o.m[1] = (span ? 1 : 1) * (Math.abs(q.a[0] - sec[span ? ns >> 1 : 0].a[0]) + Math.abs(q.a[1] - sec[0].a[1])) + side * 3.7; o.k[0] = part; o.k[1] = val ? val(ss[j], c) : Math.abs(ss[j]); o.x = [c, ss[j], j];
  }, { flip: (side > 0) !== mirror, fix: (n, x) => {
    const [c, s, j] = x, q = sec[j]; if (c < .001 || c > .999) { let ax = q.a[0] - q.b[0], ay = q.a[1] - q.b[1], az = q.a[2] - q.b[2]; const l = (c < .5 ? 1 : -1) / (Math.sqrt(ax * ax + ay * ay + az * az) || 1); n[0] = ax * l * sx; n[1] = ay * l; n[2] = az * l; if (c > .5) { n[0] += q.u[0] * side * 2 * sx; n[1] += q.u[1] * side * 2; n[2] += q.u[2] * side * 2; const m = Math.hypot(n[0], n[1], n[2]); n[0] /= m; n[1] /= m; n[2] /= m; } }
    if (blend) blend(n, s, side, q, c); } });
}
// a raised patch grown on the skin: callosities, tubercles, barnacles. rl, rw: radii along and across (m), h height, rough: 0 smooth dome .. 1 crusty
export function patch(g, B, r, { t, a, rl, rw = rl, h, rough = 0, seg = 9, rings = 3, val = .5, part = 5, sink = .02, turn = 0 }) {
  const lob = Array.from({ length: 5 }, () => r() * 6.28), n = [0, 0, 0], G = B.girth(t), ct = Math.cos(turn), st = Math.sin(turn);
  const hs = Array.from({ length: (seg + 1) * (rings + 1) }, () => r()); g.grid(seg, rings, (i, j, o) => {
    const w = i % seg / seg * TAU, rr = j / rings, e = 1 + (rough ? .28 * Math.sin(w * 2 + lob[0]) + .18 * Math.sin(w * 3 + lob[1]) + .12 * Math.sin(w * 5 + lob[2]) : 0), px = Math.cos(w) * rr * rl * e, py = Math.sin(w) * rr * rw * e, dz = px * ct - py * st, dx = px * st + py * ct, tt = clamp(t + dz / B.L, .002, .98), aa = a + dx / G * TAU;
    B.point(tt, aa, o.p); B.normal(tt, aa, n); const u = 1 - rr * rr, H = h * (rough ? Math.pow(u, .32) * (.72 + .56 * hs[(j * (seg + 1) + i % seg)] * rough) : Math.pow(u, .75)) - sink * h - (rr > .99 ? h * .15 : 0); for (let k = 0; k < 3; k++) o.p[k] += n[k] * H; uvBody(tt, aa, o.uv); o.m[0] = -o.p[2]; o.m[1] = (aa - Math.PI) / TAU * G; o.k[0] = part; o.k[1] = val; o.k[3] = .55 + .45 * u; o.x = n.slice();
  }, { wrap: true, flip: true, fix: (m, x, i, j) => { if (j === 0) { m[0] = x[0]; m[1] = x[1]; m[2] = x[2]; } } });
}
// makes the root of a fin grow out of the body: near the root the normal of the foil turns into the normal of the skin
export const grow = (B, reach = .16) => (n, s, side, q, c) => {
  s = Math.abs(s); if (s > reach) return; const w = 1 - smooth(0, reach, s), z = lerp(q.a[2], q.b[2], c), y = lerp(q.a[1], q.b[1], c), t = clamp(.5 - z / B.L, .01, .985), a = B.angleAt(t, y), m = [0, 0, 0], sx = Math.sign(n[0] * q.u[0]) || 1; B.normal(t, a, m); if (Math.abs(q.u[0]) > .5) m[0] *= Math.sign(q.u[0] * side) || 1; for (let k = 0; k < 3; k++) n[k] = lerp(n[k], m[k], w); const l = Math.hypot(n[0], n[1], n[2]) || 1; for (let k = 0; k < 3; k++) n[k] /= l;
};

// ---- the skin map: r pale (0 dark skin, 1 white skin), g tone (.5 neutral), b height (.5 neutral). Painted once per species ----
export function skinMap(B, { base, fin, res = [1024, 384], w = [1024, 1536, 2048][quality.level] }) {
  const cv = document.createElement('canvas'), W = cv.width = w, H = cv.height = w / 2, c = cv.getContext('2d'), HB = H * BODY_V; c.fillStyle = 'rgb(0,128,128)'; c.fillRect(0, 0, W, H);
  const image = (nw, nh, f, x, y, ww, hh) => { const k = document.createElement('canvas'); k.width = nw; k.height = nh; const q = k.getContext('2d'), im = q.createImageData(nw, nh), d = im.data, o = [0, .5]; for (let j = 0; j < nh; j++) for (let i = 0; i < nw; i++) { f((i + .5) / nw, (j + .5) / nh, o); const e = (j * nw + i) * 4; d[e] = clamp(o[0]) * 255; d[e + 1] = clamp(o[1]) * 255; d[e + 2] = 128; d[e + 3] = 255; } q.putImageData(im, 0, 0); c.imageSmoothingQuality = 'high'; c.drawImage(k, x, y, ww, hh); };
  const S = {
    c, W, H, X: t => t / TMAX * W, Y: a => a / TAU * HB, mx: W / (TMAX * B.L), my: t => HB / B.girth(t),
    paintBase() { image(res[0], res[1], (u, v, o) => base(u * TMAX, v * TAU, o), 0, 0, W, HB); }, paintFins() { for (let k = 0; k < 4; k++) image(192, 96, (u, v, o) => fin(k, (u - .02) / .96, (v - .04) / .92, o), k * W / 4, HB, W / 4, H - HB); },
    cell: k => ({ x: k * W / 4, y: HB, w: W / 4, h: H - HB }),
    // op: 'lighter' adds the colour, 'multiply' darkens; rgb 0..255
    pen(op, r, g, b, lw = 1) { c.globalCompositeOperation = op; c.strokeStyle = c.fillStyle = `rgb(${r | 0},${g | 0},${b | 0})`; c.lineWidth = lw; c.lineCap = 'round'; c.lineJoin = 'round'; },
    // a line through [t, a] points
    line(p) { c.beginPath(); p.forEach(([t, a], i) => i ? c.lineTo(S.X(t), S.Y(a)) : c.moveTo(S.X(t), S.Y(a))); c.stroke(); },
    dot(t, a, r, ry = r) { c.beginPath(); c.ellipse(S.X(t), S.Y(a), Math.max(.5, r * S.mx), Math.max(.5, ry * S.my(t)), 0, 0, TAU); c.fill(); },
    // old scratches: single lines and parallel rakes. strength 0..1
    scars(r, n, { t0 = .1, t1 = .95, a0 = 1.2, a1 = 5.1, len = .6, strength = .3 } = {}) { for (let i = 0; i < n; i++) { const t = lerp(t0, t1, r()), a = lerp(a0, a1, r()), l = len * (.25 + r() * r() * 1.6) / B.L, d = (r() - .5) * 1.1 / B.girth(t) * B.L, m = r() < .22 ? 3 + r() * 3 | 0 : 1, s = strength * (.25 + .75 * r() * r()), cu = (r() - .5) * .5; for (let k = 0; k < m; k++) { const da = k * .045 / B.girth(t) * TAU, wd = .007 * S.mx * (.5 + r()); S.pen('lighter', 255 * s * Math.min(1, wd), 0, 22 * s, Math.max(1, wd)); S.line([0, .25, .5, .75, 1].map(u => [t + l * (u + k * .03), a + da + (d * u + cu * Math.sin(u * 3.1)) * l * TAU])); } } },
    // oval healed bites of cookie-cutter sharks and lampreys, pale with a darker rim
    bites(r, n, { t0 = .25, t1 = .9, a0 = 1.2, a1 = 5.1, size = .035, strength = .35 } = {}) { for (let i = 0; i < n; i++) { const t = lerp(t0, t1, r()), a = lerp(a0, a1, r()), q = size * (.6 + r() * .8), s = strength * (.4 + .6 * r()); S.pen('multiply', 255, 200, 215); S.dot(t, a, q * 1.35, q); S.pen('lighter', 200 * s, 20, 0); S.dot(t, a, q, q * .7); } },
    barnacles(r, n, { t, a, st = .02, sa = .2, size = .022 }) { for (let i = 0; i < n; i++) { const u = (r() + r() + r()) / 1.5 - 1, v = (r() + r() + r()) / 1.5 - 1, q = size * (.5 + r()), tt = t + u * st, aa = a + v * sa; S.pen('lighter', 120, 18, 90); S.dot(tt, aa, q); S.pen('multiply', 90, 150, 110); S.dot(tt, aa, q * .42); } },
    texture() { const x = new THREE.CanvasTexture(cv); x.flipY = false; x.colorSpace = THREE.NoColorSpace; x.wrapS = THREE.ClampToEdgeWrapping; x.wrapT = THREE.ClampToEdgeWrapping; x.anisotropy = [2, 4, 8][quality.level]; x.generateMipmaps = true; x.minFilter = THREE.LinearMipmapLinearFilter; return x; },
  }; return S;
}

// ---- material ----
const SPINE = /* glsl */`
attribute vec4 aK; attribute vec2 aM; uniform vec4 uNA[${NN}], uNB[${NN}]; uniform mat3 uPL, uPR; uniform vec3 uPiv, uJawAt; uniform vec4 uFlex; uniform float uLen, uJaw; uniform vec4 uInd; // uInd: what makes this one different: seed, girth, scars, tone
// // uFlex: left and right flipper bend, fluke bend, pouch
vec4 crS(vec4 a, vec4 b, vec4 c, vec4 d, float u) { return .5 * (2. * b + (c - a) * u + (2. * a - 5. * b + 4. * c - d) * u * u + (3. * b - a - 3. * c + d) * u * u * u); }
void spineAt(float t, out vec3 S, out vec3 X, out vec3 Y, out vec3 F) {
  float f = clamp(t / ${STEP}, 0., ${NN - 1}. - .001), u = fract(f); int i = int(f), a = max(i - 1, 0), c = i + 1, d = min(i + 2, ${NN - 1});
  vec4 A = crS(uNA[a], uNA[i], uNA[c], uNA[d], u), B = crS(uNB[a], uNB[i], uNB[c], uNB[d], u); float cp = cos(B.x), sp = sin(B.x), cy = cos(B.y), sy = sin(B.y), cr = cos(A.w), sr = sin(A.w);
  S = A.xyz; F = vec3(cp * sy, sp, cp * cy); vec3 x = vec3(cy, 0., -sy), y = vec3(-sp * sy, cp, -sp * cy); X = x * cr + y * sr; Y = y * cr - x * sr;
}
void swim(inout vec3 p, inout vec3 n) {
  if (aK.x < .5 || aK.x > 4.5) p.xy *= 1. + (uInd.y - 1.) * smoothstep(.12, .35, .5 - p.z / uLen) * smoothstep(1., .75, .5 - p.z / uLen);
  vec3 S, X, Y, F, q = p; float t = .5 - p.z / uLen;
  if (aK.x > .5 && aK.x < 2.5) { // flippers turn about the shoulder and bend towards the tip
    bool left = aK.x < 1.5; vec3 v = vec3(left ? uPiv.x : -uPiv.x, uPiv.yz); mat3 M = left ? uPL : uPR; float s = aK.y; vec3 d = p - v, m = n; if (!left) { d.x = -d.x; m.x = -m.x; }
    float b = (left ? uFlex.x : uFlex.y) * s * s; d.y += b * abs(d.x) * .8; m = normalize(m - vec3(b * 1.8 * m.y * .5, 0., 0.)); float w = smoothstep(.0, .16, s); d = mix(d, M * d, w); m = normalize(mix(m, M * m, w)); if (!left) { d.x = -d.x; m.x = -m.x; }
    spineAt(.5 - v.z / uLen, S, X, Y, F); q = v + d; p = S + X * q.x + Y * q.y + F * d.z; n = X * m.x + Y * m.y + F * m.z; return; }
  if (aK.x > 5.5 && aK.x < 8.5 && aK.y > .5) { // lower jaw
    float c = cos(uJaw), s = sin(uJaw); if (aK.x < 6.5) p += n * uFlex.w * uLen * (.050 + .040 * aK.z) * smoothstep(.0, .14, aK.z) * smoothstep(.25, -.5, n.y); // the full throat bellies out under the jaw too
    vec2 d = p.yz - uJawAt.yz; d = vec2(d.x * c - d.y * s, d.x * s + d.y * c); n.yz = vec2(n.y * c - n.z * s, n.y * s + n.z * c); p.x *= 1. + uFlex.w * .16 * smoothstep(0., .4, aK.z);
    spineAt(.5 - uJawAt.z / uLen, S, X, Y, F); p = S + X * p.x + Y * (uJawAt.y + d.x) + F * d.y; n = X * n.x + Y * n.y + F * n.z; return; }
  if (aK.x > 2.5 && aK.x < 3.5) { float b = uFlex.z * aK.y * aK.y; p.y += b * abs(p.x); n = normalize(n - vec3(sign(p.x) * b * 1.8 * n.y, 0., 0.)); }
  if (aK.x > 6.5 && aK.x < 7.5) p.y += aK.z * (1. - smoothstep(.02, .35, uJaw)); // baleen folds away in a closed mouth
  else if (aK.z > 0.) { float fw = smoothstep(.44, .24, t) * aK.z, open = clamp(uJaw * 1.3, 0., 1.); p += n * aK.z * uFlex.w * uLen * mix(.050, .098, smoothstep(.50, .27, t)); p.y -= fw * open * uLen * .040; p.z += fw * open * uFlex.w * uLen * .055; } // the pleats let the throat out, most of all just behind the jaw, so that jaw and throat are one sheet
  spineAt(t, S, X, Y, F); p = S + X * p.x + Y * p.y; n = normalize(X * n.x + Y * n.y + F * n.z);
}`;
export function swimMaterial(B, map, look = {}) {
  const C = c => new THREE.Color(c), u = {
    uNA: { value: Array.from({ length: NN }, () => new THREE.Vector4()) }, uNB: { value: Array.from({ length: NN }, () => new THREE.Vector4()) }, uPL: { value: new THREE.Matrix3() }, uPR: { value: new THREE.Matrix3() }, uPiv: { value: new THREE.Vector3(...(B.pivot || [0, 0, 0])) }, uJawAt: { value: new THREE.Vector3(...(B.hinge || [0, 0, 0])) }, uFlex: { value: new THREE.Vector4() }, uJaw: { value: 0 }, uLen: { value: B.L },
    tSkin: { value: map }, tGrain: { value: grainTile() }, uDark: { value: C(look.dark || '#2a3036') }, uLight: { value: C(look.light || '#d8dcd8') }, uHard: { value: C(look.hard || '#d9d0bb') }, uInd: { value: new THREE.Vector4(.3, 1, .4, 1) }, uSheet: { value: 0 }, uFoam: { value: 0 }, uTimeS: U.uTime, uBumpS: { value: look.bump ?? .03 }, uGlow: { value: look.glow ?? 1 }, uAge: { value: look.scale ?? 1 },
  };
  const vert = s => { Object.assign(s.uniforms, u); };
  const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: .32, metalness: 0, envMapIntensity: 1.15 });
  mat.onBeforeCompile = s => { vert(s);
    s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\n${SPINE}\nvarying vec2 vS, vMs; varying vec4 vKs;`)
      .replace('#include <beginnormal_vertex>', 'vec3 objectNormal = normal, swamAt = position; swim(swamAt, objectNormal); vS = uv; vMs = aM; vKs = aK;').replace('#include <begin_vertex>', 'vec3 transformed = swamAt;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
varying vec2 vS, vMs; varying vec4 vKs; uniform sampler2D tSkin, tGrain; uniform vec3 uDark, uLight, uHard; uniform vec4 uInd; uniform float uSheet, uFoam, uTimeS, uBumpS, uAge; float skFoam, skFilm, skHard;
vec3 bumpS(vec3 P, vec3 n, vec2 dH) { vec3 sx = dFdx(P), sy = dFdy(P), r1 = cross(sy, n), r2 = cross(n, sx); float d = dot(sx, r1); vec3 g = sign(d) * (dH.x * r1 + dH.y * r2); vec3 q = abs(d) * n - g; float l = dot(q, q); return l > 0. ? q * inversesqrt(l) : n; }`)
      .replace('#include <color_fragment>', `
  vec4 sk = texture2D(tSkin, vS), gA = texture2D(tGrain, vMs * .55 / uAge), gB = texture2D(tGrain, vMs * 3.1 / uAge), gC = texture2D(tGrain, vMs * .13 / uAge + .37); float part = floor(vKs.x + .5);
  vec3 alb = mix(uDark, uLight, clamp(sk.r * (1. + (gA.r - .5) * .5 * (1. - sk.r)), 0., 1.)) * (.4 + 1.2 * sk.g) * (.74 + .34 * gA.r + .18 * gC.r) * (.94 + .12 * gB.b); alb = mix(alb, alb * vec3(1.10, 1., .84), smoothstep(.45, .8, gC.r) * .5);
  skHard = part == 5. ? 1. : 0.; if (part == 5.) { float cr = smoothstep(.15, .75, gB.g * .7 + gA.g * .5); alb = mix(uDark * 1.6, uHard, clamp(vKs.y * (.62 + .55 * gB.r) * (1. - .55 * cr) + .1, 0., 1.)) * (.35 + .65 * vKs.w); }
  if (part == 7.) alb = mix(vec3(.040, .042, .048), vec3(.36, .34, .29), smoothstep(.60, .05, vS.x)) * (.55 + .7 * step(.35, fract(vMs.x * 26.))) ;
  if (part == 8.) { alb = vec3(.16, .095, .09) * (.6 + .5 * gA.r) * vKs.w; float wtr = smoothstep(.25, .7, gB.g * .6 + gA.g * .5 + gA.r * .3); alb = mix(alb, mix(vec3(.05, .14, .15), vec3(.62, .68, .69), wtr), .8); } // a mouth full of sea
  if (part < 5.) { vec2 sq = vMs / uAge + uInd.x * vec2(17., 31.); vec4 s1 = texture2D(tGrain, sq * vec2(.045, .33)), s2 = texture2D(tGrain, sq * vec2(.21, .06) + .4), s3 = texture2D(tGrain, sq * .9); alb *= uInd.w * mix(vec3(1.), vec3(1.08, 1.02, .90), uInd.x);
    float rake = smoothstep(.035, .0, abs(s1.r - .5)) * smoothstep(.55, .7, s2.r) + smoothstep(.02, .0, abs(s2.a - .55)) * smoothstep(.58, .7, s1.a), pock = smoothstep(.80, .92, s3.g) * smoothstep(.5, .65, s2.r); alb = mix(alb, uLight * .62, clamp(rake * .45 + pock * .35, 0., .6) * uInd.z); } // rake marks, old scars and barnacle scabs
  // water still running off the skin: thin sheets with torn white edges, sliding down
  float up = vWetY, side = abs(vMs.y), slide = texture2D(tGrain, vec2(vMs.x * .55, side * .13 - uTimeS * .13) / uAge).g, slide2 = texture2D(tGrain, vec2(vMs.x * 1.7 + .3, side * .34 - uTimeS * .32) / uAge).g; skFilm = smoothstep(1.23 - .40 * uSheet, 1.50 - .34 * uSheet, slide * .75 + slide2 * .6) * smoothstep(0., .15, uSheet) * smoothstep(-.1, .5, up);
  float line = uFoam * smoothstep(.12, .0, up / uAge - .09 * (gA.g * .7 + gA.r * .5 - .25)) * smoothstep(-.35, -.02, up); skFoam = clamp(skFilm * .5 + line * smoothstep(.42, .85, gB.g * .6 + gA.g * .5 + line * .15) * .7, 0., 1.) * step(-.4, up);
  diffuseColor.rgb = mix(alb, vec3(.78, .82, .84), skFoam);`)
      .replace('#include <roughnessmap_fragment>', `float roughnessFactor = mix(mix(.27, .40, sk.r) + (gA.r - .5) * .16, .72, max(skFoam, skHard * .85)); if (part > 6.5) roughnessFactor = .6;`)
      .replace('#include <normal_fragment_maps>', `
  { vec2 dx = dFdx(vS), dy = dFdy(vS), ex = dFdx(vMs), ey = dFdy(vMs); float px = length(vec2(length(ex), length(ey))), fine = 1. - smoothstep(.02, .09, px), mid = 1. - smoothstep(.1, .5, px); vec2 dH = vec2(texture2D(tSkin, vS + dx).b - sk.b, texture2D(tSkin, vS + dy).b - sk.b) * uBumpS * 2.;
    dH += mid * .030 * uAge * vec2(texture2D(tGrain, (vMs + ex) * .55 / uAge).r - gA.r, texture2D(tGrain, (vMs + ey) * .55 / uAge).r - gA.r);
    dH += fine * (.0035 + .022 * skHard) * uAge * vec2(texture2D(tGrain, (vMs + ex) * 3.1 / uAge).r - gB.r, texture2D(tGrain, (vMs + ey) * 3.1 / uAge).r - gB.r);
    normal = bumpS(-vViewPosition, normal, clamp(dH, -px * .9, px * .9)); }`)
      .replace('#include <aomap_fragment>', '#include <aomap_fragment>\n  { float ao = vKs.w; reflectedLight.indirectDiffuse *= ao; reflectedLight.indirectSpecular *= ao * ao; }');
  };
  mat.customProgramCacheKey = () => 'swim14'; wet(mat, { clear: look.clear ?? 6 });
  // two refinements to wet(): positions go through modelViewMatrix, which keeps millimetres 80 km from the origin; and a body just under the surface no longer hides foam and slicks lying above it
  const w = mat.onBeforeCompile; mat.onBeforeCompile = (s, r) => { w(s, r); s.vertexShader = s.vertexShader.replace('mvPosition = viewMatrix * wPw;', 'mvPosition = modelViewMatrix * vec4(transformed + vec3(wPw.x - (modelMatrix * vec4(transformed, 1.)).x, 0., wPw.z - (modelMatrix * vec4(transformed, 1.)).z), 1.);').replace('(3. - min(2.8, dW * .22))', '(.9 - min(.8, dW * .1))'); };
  const depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking }); depth.onBeforeCompile = s => { vert(s); s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\n${SPINE}`).replace('#include <begin_vertex>', 'vec3 transformed = position, nD = normal; swim(transformed, nD);'); }; depth.customProgramCacheKey = () => 'swimD10';
  return { mat, depth, u };
}
// how a flipper is held: droop below the horizontal, sweep back, twist nose-up (radians)
const E = new THREE.Euler(0, 0, 0, 'ZYX'), M4 = new THREE.Matrix4();
export const flipper = (m, droop, sweep, twist) => m.setFromMatrix4(M4.makeRotationFromEuler(E.set(twist, sweep, -droop, 'ZYX')));

// ---- foam that clings to a body breaking the surface: a ribbon each side of the hull, one draw call ----
const SK_ROWS = 34, SK_COL = [-1, -.52, -.2, 0, 0, .2, .52, 1];
export function skirt() {
  const nc = SK_COL.length, n = (SK_ROWS + 1) * nc, g = new THREE.BufferGeometry(), P = new THREE.BufferAttribute(new Float32Array(n * 3), 3), Q = new THREE.BufferAttribute(new Float32Array(n * 4), 4), I = []; P.setUsage(THREE.DynamicDrawUsage); Q.setUsage(THREE.DynamicDrawUsage); g.setAttribute('position', P); g.setAttribute('aQ', Q);
  for (let j = 0; j < SK_ROWS; j++) for (let i = 0; i < nc - 1; i++) { if (i === 3) continue; const a = j * nc + i, b = a + nc; I.push(a, b, a + 1, a + 1, b, b + 1); } g.setIndex(I); g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 30);
  const m = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, fog: true, side: THREE.DoubleSide, uniforms: { fogDensity: { value: null }, fogColor: { value: new THREE.Color() }, uSunColor: U.uSunColor, uSkyColor: U.uSkyColor, uSunDir: U.uSunDir, uTime: U.uTime, tGrain: { value: grainTile() }, uOff: { value: new THREE.Vector2() } }, vertexShader: `attribute vec4 aQ; varying vec4 vQ; varying vec2 vP; uniform vec2 uOff;
#include <fog_pars_vertex>
void main() { vQ = aQ; vP = position.xz + uOff; vec4 mvPosition = modelViewMatrix * vec4(position, 1.); gl_Position = projectionMatrix * mvPosition; vec4 z = projectionMatrix * vec4(mvPosition.xyz * (1. - 1.0 / max(length(mvPosition.xyz), 4.)), 1.); gl_Position.z = z.z / z.w * gl_Position.w;
#include <fog_vertex>
}`, fragmentShader: `varying vec4 vQ; varying vec2 vP; uniform sampler2D tGrain; uniform vec3 uSunColor, uSkyColor, uSunDir; uniform float uTime;
#include <common>
#include <fog_pars_fragment>
void main() { float d = abs(vQ.x), I = vQ.y; vec2 q = vP; vec4 a = texture2D(tGrain, q / 9.7 + vec2(0., uTime * .012)), b = texture2D(tGrain, q / 2.3 + vec2(.0, -uTime * .02)); vec4 big = texture2D(tGrain, q / 4.1 - uTime * .005); float lace = a.g * .34 + b.g * .52 + (big.r - .5) * 1.1 + (b.b - .5) * .12;
  float near = exp(-d / (.10 + .30 * a.r)), wide = exp(-d / (.25 + .75 * I)) ; float f = clamp(near * .75 * smoothstep(.1, .6, I) * smoothstep(.2, .6, lace) + smoothstep(.55 - .22 * I, 1.05, lace + wide * .35 * I) * wide * .95, 0., 1.) * smoothstep(.02, .3, I) * smoothstep(1., .7, d / vQ.w);
  vec3 c = (uSunColor * (uSunDir.y * .8 + .15) + uSkyColor * .9) * .64 * (.7 + .6 * b.r); gl_FragColor = vec4(c, clamp(f, 0., .9) * (.45 + .55 * near));
#include <fog_fragment>
}` });
  const mesh = new THREE.Mesh(g, m); mesh.renderOrder = 310; mesh.castShadow = false; mesh.visible = false; mesh.userData.skirt = true;
  return { mesh, P, Q, nc };
}

// ---- the living animal: pose, path, actions ----
const F3 = new THREE.Vector3();
export class Swimmer {
  // geos: LOD geometries, finest first (may be filled in later); B: body(); look: colours
  constructor(B, geos, map, look = {}) {
    this.B = B; this.L = B.L; this.k = look.scale || 1; const m = swimMaterial(B, map, look); this.u = m.u; this.group = new THREE.Group(); this.lods = geos.map(g => { const q = new THREE.Mesh(g, m.mat); q.customDepthMaterial = m.depth; q.castShadow = q.receiveShadow = true; q.visible = false; this.group.add(q); return q; });
    this.skirt = skirt(); this.group.add(this.skirt.mesh); this.pos = new THREE.Vector3(); this.origin = new THREE.Vector3(); this.nose = new THREE.Vector3(); this.yaw = 0; this.turn = 0; this.v = 1.5; this.y = -3; this.pitch = 0; this.time = Math.abs(B.L * 7.3) % 5;
    this.ds = this.L / 48; this.n = 80; this.tr = new Float32Array(this.n * 2); this.head = 0; this.frac = 0; this.ch = { v: 1.5, y: -3, roll: 0, tail: 0, stiff: 0, jaw: 0, gulp: 0, pd: .35, ps: .7, pt: 0, pd2: null, ps2: null, beat: 1, heave: 0, tip: 0, curl: 0 }; this.act = null; this.at0 = 0; this.top = new Float32Array(NN); this.nodesP = new Float32Array(NN * 4); this.rig = { w: 0, x: 0, y: 0, z: 0, pitch: 0, yaw: 0, roll: 0, arch: 0, at: .42 }; this.sheet = 0; this.wasUp = 0; this.exposed = 0; this.lod = 2; this.soft = 1; /* below 1 the body rises and sinks more level than its path: for animals that float rather than swim */ this.reset(-3);
  }
  get w() { return this.group.parent ? this.group.parent : this.group; }
  reset(y, x = this.pos.x, z = this.pos.z) { this.pos.set(x, 0, z); this.y = this.ch.y = y; this.pitch = 0; for (let i = 0; i < this.n; i++) { this.tr[i * 2] = 0; this.tr[i * 2 + 1] = this.yaw; } this.frac = 0; this.rig.w = 0; }
  // action: { dur, y, v, roll, ... : [[time, value], ...], ev: [[time, fn], ...], rigid(time, rig) }. Channels not named keep their value
  play(a) { this.act = a; this.at = 0; this.evi = 0; this.cv = {}; for (const k in this.ch) if (a[k]) { const cur = this.ch[k] ?? (k === 'pd2' ? this.ch.pd : this.ch.ps), key = a[k][0][0] > 0 ? [[0, cur], ...a[k]] : a[k]; this.cv[k] = curve(key, k === 'y' ? Math.sin(this.pitch) * this.v : 0); } for (const k of ['pd2', 'ps2']) if (!a[k]) this.ch[k] = null; }
  get idle() { return !this.act || this.at >= this.act.dur; }
  update(dt) {
    this.time += dt; const c = this.ch, A = this.act; let vy = 0;
    if (A) { const t0 = this.at; this.at += dt; for (const k in this.cv) c[k] = this.cv[k](this.at); if (this.cv.y) vy = (this.cv.y(this.at + .05) - this.cv.y(this.at - .05)) / .1; while (A.ev && this.evi < A.ev.length && A.ev[this.evi][0] <= this.at) A.ev[this.evi++][1](this); if (A.rigid) A.rigid(this.at, this.rig, this); }
    this.v = c.v; const v = Math.max(this.v, .02), sp = clamp(vy / v * this.soft, -.985, .985); this.pitch = Math.asin(sp); this.yaw += this.turn * dt; this.y = c.y;
    const hv = Math.cos(this.pitch) * v; this.pos.x += Math.sin(this.yaw) * hv * dt; this.pos.z += Math.cos(this.yaw) * hv * dt; this.frac += v * dt;
    while (this.frac >= this.ds) { this.frac -= this.ds; this.head = (this.head + this.n - 1) % this.n; this.tr[this.head * 2] = this.pitch; this.tr[this.head * 2 + 1] = this.yaw; }
    this.pose(dt);
  }
  pose(dt) {
    const c = this.ch, L = this.L, NA = this.u.uNA.value, NB = this.u.uNB.value, tr = this.tr, n = this.n, r = this.rig, f = 3.56 * Math.pow(12 * L * L * L * .9, -.29) * (.5 + .35 * this.v) * TAU; this.ph = (this.ph || 0) + f * dt * (c.beat ? 1 : 0); const wob = this.time;
    let x = 0, y = this.y + c.heave + Math.sin(wob * .55) * .05 * this.k, z = 0; const amp = .26 * c.beat * clamp(.35 + this.v * .35, 0, 1.6), midS = .52 / STEP | 0; let pm = 0;
    for (let i = 0; i < NN; i++) {
      const t = i * STEP, d = t * L, q = (d - this.frac) / this.ds; let p, w; if (q < 0) { const k = clamp(d / Math.max(this.frac, 1e-4)); p = lerp(this.pitch, tr[this.head * 2], k); w = lerp(this.yaw, tr[this.head * 2 + 1], k); } else { const j = Math.min(q | 0, n - 2), k = clamp(q - j), a = (this.head + j) % n * 2, b = (this.head + j + 1) % n * 2; p = lerp(tr[a], tr[b], k); w = lerp(tr[a + 1], tr[b + 1], k); }
      p += c.tip; if (i <= midS) pm = p; const back = smooth(.42, 1, t); p = lerp(p, pm, c.stiff * smooth(.5, .74, t)); p += c.tail * back; p += c.curl * smooth(.45, .0, t);
      p += amp * (t < .3 ? .06 : .06 + .94 * Math.pow((t - .3) / .7, 1.7)) * Math.sin(this.ph - t * 3.6); const roll = c.roll * (1 - .10 * Math.sin(t * 3)); NB[i].set(p, w, 0, 0); NA[i].w = roll;
    }
    if (r.w > 0) for (let i = 0; i < NN; i++) { const t = i * STEP; NB[i].x = lerp(NB[i].x, r.pitch + r.arch * (r.at - t) + Math.sin(this.ph - t * 3) * .12 * smooth(.5, 1, t) * r.flap, r.w); NB[i].y = lerp(NB[i].y, r.yaw, r.w); NA[i].w = lerp(NA[i].w, r.roll + (r.twist || 0) * (.4 - t), r.w); }
    NA[0].x = 0; NA[0].y = y; NA[0].z = 0; const h = STEP * L; for (let i = 1; i < NN; i++) { const p = (NB[i].x + NB[i - 1].x) / 2, w = (NB[i].y + NB[i - 1].y) / 2, cp = Math.cos(p); NA[i].x = NA[i - 1].x - h * cp * Math.sin(w); NA[i].y = NA[i - 1].y - h * Math.sin(p); NA[i].z = NA[i - 1].z - h * cp * Math.cos(w); }
    if (r.w > 0) { const i = Math.round(r.at / STEP), dx = (r.x - this.pos.x - NA[i].x) * r.w, dy = (r.y - NA[i].y) * r.w, dz = (r.z - this.pos.z - NA[i].z) * r.w; for (let j = 0; j < NN; j++) { NA[j].x += dx; NA[j].y += dy; NA[j].z += dz; } }
    this.group.position.set(this.pos.x, 0, this.pos.z);
    // flippers: slow sculling on top of how they are held
    const s = Math.sin(this.ph * .5), g = Math.sin(this.ph * .5 + 1.1); flipper(this.u.uPL.value, c.pd + s * .10, c.ps + g * .05, c.pt + s * .12); flipper(this.u.uPR.value, (c.pd2 ?? c.pd) + g * .10, (c.ps2 ?? c.ps) + s * .05, c.pt + g * .12); const fb = Math.cos(this.ph - 3.4); this.u.uFlex.value.set(-s * .10, -g * .10, -fb * .16 * clamp(c.beat), c.gulp); this.u.uJaw.value = c.jaw;
    // how much of the back is out of the water, and the water running off it
    let up = -9, wet1 = 0; for (let i = 0; i < NN; i++) { const t = i * STEP, cr = Math.abs(Math.cos(NA[i].w)), top = NA[i].y + (t <= 1 ? lerp(this.B.wid(t), NA[i].w ** 2 < 2.4 ? this.B.top(t) : -this.B.bot(t), cr) : .02) * Math.cos(NB[i].x) ; this.top[i] = top; if (top > up) up = top; wet1 += top > 0 ? 1 : 0; }
    this.exposed = up; this.out = wet1 / NN; const rise = Math.max(0, this.out - this.wasUp) / Math.max(dt, .001); this.wasUp = this.out; this.sheet = clamp(this.sheet + rise * dt * 1.5 - dt * .28, 0, .62); this.u.uSheet.value = this.sheet; this.u.uFoam.value = clamp(.25 + this.v * .28, .2, 1);
  }
  // where a point of the body is now, in the coordinates of the parent group: t along, x left, y up from the spine (metres)
  place(t, x, y, o) { const NA = this.u.uNA.value, NB = this.u.uNB.value, f = clamp(t / STEP, 0, NN - 1.001), i = f | 0, k = f - i, a = NA[i], b = NA[i + 1], p = lerp(NB[i].x, NB[i + 1].x, k), w = lerp(NB[i].y, NB[i + 1].y, k), r = lerp(a.w, b.w, k), cp = Math.cos(p), sp = Math.sin(p), cy = Math.cos(w), sy = Math.sin(w), cr = Math.cos(r), sr = Math.sin(r), X = x * cr - y * sr, Y = x * sr + y * cr; return o.set(this.pos.x + lerp(a.x, b.x, k) + X * cy - Y * sp * sy, lerp(a.y, b.y, k) + Y * cp, this.pos.z + lerp(a.z, b.z, k) - X * sy - Y * sp * cy); }
  // choose a mesh by its size on screen, and lay the foam round the waterline. dist: metres to the camera, pixel: angle of one pixel
  show(dist, pixel) {
    const px = this.L / Math.max(1e-4, dist * pixel), vis = this.exposed > -11 && px > 5; let l = px > 260 ? 0 : px > 70 ? 1 : 2; while (l < 2 && !this.lods[l].geometry.index) l++; if (!this.lods[l].geometry.index) l = 0; this.lod = l; for (let i = 0; i < 3; i++) if (this.lods[i]) { this.lods[i].visible = vis && i === l; this.lods[i].castShadow = this.exposed > .05; }
    const sk = this.skirt.mesh; sk.visible = vis && px > 40 && this.exposed > -.7; if (sk.visible) this.foam();
  }
  foam() {
    const { P, Q, nc } = this.skirt, NA = this.u.uNA.value, NB = this.u.uNB.value, p = P.array, q = Q.array, sp = clamp(.30 + this.v * .27, .3, 1), reach = (1.0 + .5 * this.v) * this.k; let e = 0, f = 0;
    for (let j = 0; j <= SK_ROWS; j++) {
      const t = lerp(-.02, 1.04, j / SK_ROWS), k = clamp(t, 0, 1.049) / STEP, i = k | 0, m = k - i, a = NA[i], b = NA[i + 1], x = lerp(a.x, b.x, m) + (t < 0 ? -t * Math.sin(this.yaw) * this.L : 0), y = lerp(a.y, b.y, m), z = lerp(a.z, b.z, m) + (t < 0 ? -t * Math.cos(this.yaw) * this.L : 0), w = lerp(NB[i].y, NB[i + 1].y, m), pi = lerp(NB[i].x, NB[i + 1].x, m), tb = Math.min(t, .985), side = Math.abs(Math.sin(a.w)), W = t > .94 || t < 0 ? .02 : lerp(this.B.wid(tb), (this.B.top(tb) - this.B.bot(tb)) / 2, side), H = Math.max(.02, lerp((y < 0 ? this.B.top(tb) : -this.B.bot(tb)), this.B.wid(tb), side)), u = y / H, wl = Math.abs(u) < 1 ? W * Math.sqrt(1 - u * u) : 0;
      const over = this.top[Math.min(NN - 1, Math.round(k))], I = clamp(over > 0 ? Math.min(1, .45 + over * 1.4) : 1 + over / .45) * (y - H > .1 ? 0 : 1) * sp * smooth(-.03, .03, t) * smooth(1.05, .98, t) * (1 + .5 * smooth(.14, 0, t)), cx = Math.cos(w), cz = -Math.sin(w), R = reach * (.55 + .9 * smooth(0, .6, t));
      for (let c = 0; c < nc; c++) { const s = SK_COL[c], sg = c < nc / 2 ? -1 : 1, o = s * R + sg * wl * .96; p[e++] = x + cx * o; p[e++] = .04; p[e++] = z + cz * o; q[f++] = s * R; q[f++] = I; q[f++] = 0; q[f++] = R; }
    }
    P.needsUpdate = Q.needsUpdate = true; this.skirt.mesh.material.uniforms.uOff.value.set(this.pos.x, this.pos.z);
  }
}

// ---- broken water: white foam that tears into lace over a pale cloud of bubbles. One draw call for everything ----
export function foamField(scene, max = [40, 70, 110][quality.level]) {
  const q = new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2), g = new THREE.InstancedBufferGeometry(); g.index = q.index; g.setAttribute('position', q.getAttribute('position')); const at = n => { const a = new THREE.InstancedBufferAttribute(new Float32Array(max * 4), 4); a.setUsage(THREE.DynamicDrawUsage); g.setAttribute(n, a); return a; }, A = at('aP'), B = at('aS'); A.array.fill(-1e5); g.instanceCount = max;
  const m = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, fog: true, uniforms: { fogDensity: { value: null }, fogColor: { value: new THREE.Color() }, uSunColor: U.uSunColor, uSkyColor: U.uSkyColor, uSunDir: U.uSunDir, uTime: U.uTime, tGrain: { value: grainTile() } }, vertexShader: `attribute vec4 aP, aS; varying vec2 vQ, vM; varying vec4 vI; uniform float uTime; // aP: x, z, heading, birth  aS: half length, half width, life, thickness
#include <fog_pars_vertex>
void main() { float a = uTime - aP.w, u = a / max(aS.z, .01); if (u < 0. || u > 1.) { gl_Position = vec4(2., 2., 2., 1.); return; } float gr = .55 + .45 * (1. - exp(-a * 1.6)) + .22 * sqrt(u), c = cos(aP.z), s = sin(aP.z); vec2 q = vec2(position.x * aS.y, position.z * aS.x) * gr; vec3 rel = vec3(aP.x - cameraPosition.x + q.x * c + q.y * s, .05 - cameraPosition.y, aP.y - cameraPosition.z - q.x * s + q.y * c);
  vQ = position.xz; vM = q / (.8 + .2 * gr) + fract(aP.w * vec2(3.17, 7.77)) * 60.; vI = vec4(u, aS.w, a, min(aS.x, aS.y)); vec4 mvPosition = vec4(mat3(viewMatrix) * rel, 1.); gl_Position = projectionMatrix * mvPosition; vec4 z = projectionMatrix * vec4(mvPosition.xyz * (1. - 1.1 / max(length(rel), 4.)), 1.); gl_Position.z = z.z / z.w * gl_Position.w;
#include <fog_vertex>
}`, fragmentShader: `varying vec2 vQ, vM; varying vec4 vI; uniform sampler2D tGrain; uniform vec3 uSunColor, uSkyColor, uSunDir; uniform float uTime;
#include <common>
#include <fog_pars_fragment>
void main() { float u = vI.x; vec4 big = texture2D(tGrain, vM / 13.), w = texture2D(tGrain, vM / 5.1 + uTime * .006), a = texture2D(tGrain, vM / 9.7 + (w.rb - .5) * .055), b = texture2D(tGrain, vM / 4.3 + (big.gr - .5) * .06), c = texture2D(tGrain, vM / 1.1);
  float rim = smoothstep(1., .72, length(vQ)), r = length(vQ) + (big.r - .5) * .75 + (w.r - .5) * .55 + (b.r - .5) * .12, in0 = smoothstep(1., .30, r), k = vI.y * pow(1. - u, .8); if (r > 1.05) discard;
  float lace = a.g * .55 + b.g * .30 + c.g * .12 + (w.r - .5) * .6 + (b.r - .5) * .25, thick = in0 * k, f = smoothstep(1.02 - thick, 1.40 - thick * .72, lace + .30), relief = .52 + .52 * b.r + .34 * (c.r - .5) + .20 * (a.r - texture2D(tGrain, vM / 9.7 + (w.rb - .5) * .055 + uSunDir.xz * .012).r) * 3.;
  f *= mix(1., smoothstep(.12, .62, b.g * .55 + c.g * .55 + a.r * .15 - .05), .75); float milk = smoothstep(1.05, .2, r) * vI.y * (1. - u) * smoothstep(0., .08, u) * (.35 + .4 * w.r); vec3 L = uSunColor * (uSunDir.y * .75 + .12) + uSkyColor * .85, fc = L * vec3(.60, .635, .65) * relief, mc = L * vec3(.10, .22, .245);
  float al = (f + milk * .7 * (1. - f)) * rim;
  if (vI.y < 0.) { float sm = smoothstep(1., .72, length(vQ) + (big.r - .5) * .5 + (w.r - .5) * .22) * smoothstep(0., .12, u) * pow(1. - u, .7); gl_FragColor = vec4(uSkyColor * vec3(.62, .86, .98) + uSunColor * .01, sm * -vI.y * (.85 + .3 * w.r)); // a footprint: water pressed smooth by the flukes, mirroring the sky
#include <fog_fragment>
  return; } gl_FragColor = vec4(mix(mc, fc, f / max(al, .001)), clamp(al, 0., .97) * smoothstep(0., .25, vI.z * 4.));
#include <fog_fragment>
}` });
  const mesh = new THREE.Mesh(g, m); mesh.frustumCulled = false; mesh.renderOrder = 305; scene.add(mesh); let n = 0, until = 0;
  const F = { mesh, add(x, z, len, wid = len, life = 14, thick = 1, heading = 0) { const i = n++ % max * 4, t = U.uTime.value; A.array.set([x, z, heading, t], i); B.array.set([len, wid, life, thick], i); A.needsUpdate = B.needsUpdate = true; until = Math.max(until, t + life); mesh.visible = true; }, update() { if (mesh.visible && U.uTime.value > until) mesh.visible = false; } }; return F;
}
