// Dolphins, sharks, sunfish, stingrays and shoals: everything that is mostly seen through the water.
// Bodies are lofted from measured profiles and painted by code; one small instanced system swims them all, bending each spine in the vertex shader.
// Approach to sculpting from code after the animals of Mabamba by soldierinwhite (GPL-3.0).
import * as THREE from 'three';
import { U, quality, rng as makeRng, clamp, lerp, smooth, damp, angleDelta, noise2 } from '../shared.js';
import { wet } from '../world/fx.js';
import { grainTile, seaUniforms, SEA_GLSL } from '../world/sea.js';

const TAU = Math.PI * 2, { sin, cos, abs, min, max, sqrt, atan2, hypot, floor } = Math;
const rgb = h => [(h >> 16 & 255) / 255, (h >> 8 & 255) / 255, (h & 255) / 255];
const mix3 = (a, b, t) => { t = clamp(t); return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]; };
const dim = (c, k) => [c[0] * k, c[1] * k, c[2] * k];

// ---------- shapes ----------
// smooth curve through rows [x, a, b, c...], monotone tangents so that a profile never overshoots
function curve(rows) {
  const n = rows.length, k = rows[0].length - 1, M = Array.from({ length: k }, (_, c) => { const d = [], m = []; for (let i = 0; i < n - 1; i++) d.push((rows[i + 1][c + 1] - rows[i][c + 1]) / (rows[i + 1][0] - rows[i][0])); for (let i = 0; i < n; i++) { const a = d[i - 1] ?? d[i], b = d[i] ?? a; m.push(a * b <= 0 ? 0 : 2 * a * b / (a + b)); } return m; });
  return (x, out = []) => { let i = 0; while (i < n - 2 && x > rows[i + 1][0]) i++; const h = rows[i + 1][0] - rows[i][0], t = clamp((x - rows[i][0]) / h), t2 = t * t, t3 = t2 * t;
    for (let c = 0; c < k; c++) out[c] = (2 * t3 - 3 * t2 + 1) * rows[i][c + 1] + (t3 - 2 * t2 + t) * h * M[c][i] + (3 * t2 - 2 * t3) * rows[i + 1][c + 1] + (t3 - t2) * h * M[c][i + 1]; return out; };
}
class Shape { // collects closed parts; every part gets smooth normals and is turned outside out if need be
  constructor() { this.P = []; this.N = []; this.C = []; this.T = []; this.I = []; }
  add(P, T, C, I) {
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); let v = 0;
    for (let i = 0; i < I.length; i += 3) { const a = I[i] * 3, b = I[i + 1] * 3, c = I[i + 2] * 3; v += P[a] * (P[b + 1] * P[c + 2] - P[b + 2] * P[c + 1]) + P[a + 1] * (P[b + 2] * P[c] - P[b] * P[c + 2]) + P[a + 2] * (P[b] * P[c + 1] - P[b + 1] * P[c]); }
    if (v < 0) for (let i = 0; i < I.length; i += 3) { const a = I[i]; I[i] = I[i + 1]; I[i + 1] = a; }
    g.setIndex(I); g.computeVertexNormals(); const n = g.attributes.normal.array, base = this.P.length / 3;
    for (let i = 0; i < P.length; i++) { this.P.push(P[i]); this.N.push(n[i]); this.C.push(C[i]); } for (const t of T) this.T.push(t); for (const i of I) this.I.push(i + base);
  }
  // rings along t; prof(t) -> [w, h, yc] as fractions of L. sq > 0 flattens the sides, lens thins the edge (rays)
  loft(prof, L, n, m, { t0 = 0, t1 = 1, nose = .42, sq = 0, lens = 0, ease = 1.5, x0 = 0, tint = null, bow = 0 } = {}) {
    const P = [], T = [], C = [], I = [], o = [], col = tint || [1, 1, 1];
    for (let i = 0; i <= n; i++) { const u = i / n, t = t0 + (t1 - t0) * (ease === 1 ? u : u < .5 ? Math.pow(u * 2, ease) / 2 : 1 - Math.pow((1 - u) * 2, 1.25) / 2); prof(t, o);
      for (let j = 0; j < m; j++) { const a = j / m * TAU, s = sin(a), c = -cos(a), q = 1 + sq * (s * c) * (s * c) * 1.6, e = lens ? Math.pow(max(0, 1 - s * s), lens) : 1;
        P.push(x0 + s * o[0] * .5 * L * q, (o[2] + c * o[1] * .5 * q * e) * L, (nose - t - bow * t * t * t * (1 - c * c)) * L); T.push(t0 === 0 ? clamp(t / t1) : .5, tint ? .97 : (1 - abs(1 - a / Math.PI)) * .9); C.push(...col); } }
    for (let i = 0; i < n; i++) for (let j = 0; j < m; j++) { const a = i * m + j, b = i * m + (j + 1) % m; I.push(a, a + m, b, b, a + m, b + m); }
    for (const e of [0, n]) { prof(e ? t1 : t0, o); const c = P.length / 3; P.push(x0, o[2] * L, (nose - (e ? t1 : t0)) * L); T.push(e ? 1 : 0, tint ? .97 : .45); C.push(...col); for (let j = 0; j < m; j++) { const a = e * m + j, b = e * m + (j + 1) % m; e ? I.push(c, b, a) : I.push(c, a, b); } }
    this.add(P, T, C, I); return this;
  }
  // a fin: leading and trailing edge as rows [x, y, t] from root to tip (fractions of L), th = thickness at the root, col(s, u, side) -> rgb
  fin(le, te, L, { th = .02, ns = 7, nu = 5, nose = .42, col = () => [1, 1, 1], pair = false, round = .35 } = {}) {
    const rows = r => curve(r.map((q, i) => [i / (r.length - 1), ...q])), A = rows(le), B = rows(te), us = nu < 4 ? [0, .35, 1] : [0, .05, .18, .42, .72, 1].slice(0, nu + 1), nU = us.length - 1, ring = nU * 2, a = [], b = [], a2 = [], b2 = [];
    for (const m of pair ? [1, -1] : [1]) {
      const P = [], T = [], C = [], I = [], nn = new THREE.Vector3(), ch = new THREE.Vector3(), sp = new THREE.Vector3();
      for (let i = 0; i <= ns; i++) { const s0 = i / ns, s = 1 - (1 - s0) * (1 - s0 * .35), k = s > 1 - round ? sqrt(max(0, 1 - ((s - 1 + round) / round) ** 2)) * .97 + .03 : 1; A(s, a); B(s, b); A(max(0, s - .1), a2); B(max(0, s - .1), b2);
        ch.set(b[0] - a[0], b[1] - a[1], -(b[2] - a[2])); sp.set(a[0] + b[0] - a2[0] - b2[0], a[1] + b[1] - a2[1] - b2[1], -(a[2] + b[2] - a2[2] - b2[2])); if (s < .001) { A(.1, a2); B(.1, b2); sp.set(a2[0] + b2[0] - a[0] - b[0], a2[1] + b2[1] - a[1] - b[1], -(a2[2] + b2[2] - a[2] - b[2])); } nn.crossVectors(ch, sp).normalize(); if (nn.y < -.2 || nn.x < 0 && abs(nn.y) < .2) nn.negate();
        const h = th * (1 - .86 * s) * (1 + .7 * Math.exp(-s * 14)), mx = .5;
        for (let j = 0; j < ring; j++) { const top = j <= nU, u0 = us[top ? j : ring - j], u = mx + (u0 - mx) * (.35 + .65 * k), y = (top ? 1 : -1) * h * .5 * 2.6 * (sqrt(u0) - u0) * (u0 < .001 ? 0 : 1);
          P.push(m * (a[0] + (b[0] - a[0]) * u + nn.x * y) * L, (a[1] + (b[1] - a[1]) * u + nn.y * y) * L, (nose - a[2] - (b[2] - a[2]) * u) * L + nn.z * y * L); T.push(.5, .97); C.push(...col(s, u0, top ? 1 : -1)); } }
      for (let i = 0; i < ns; i++) for (let j = 0; j < ring; j++) { const p = i * ring + j, q = i * ring + (j + 1) % ring; I.push(p, p + ring, q, q, p + ring, q + ring); }
      const c = P.length / 3, l = ns * ring; let x = 0, y = 0, z = 0; for (let j = 0; j < ring; j++) { x += P[(l + j) * 3]; y += P[(l + j) * 3 + 1]; z += P[(l + j) * 3 + 2]; I.push(c, l + (j + 1) % ring, l + j); } P.push(x / ring, y / ring, z / ring); T.push(.5, .97); C.push(...col(1, .5, 1)); this.add(P, T, C, I);
    } return this;
  }
  done() { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(this.P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(this.N, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(this.T, 2));
    const c = new THREE.Color(), C = new Float32Array(this.C.length); for (let i = 0; i < C.length; i += 3) { c.setRGB(this.C[i], this.C[i + 1], this.C[i + 2], THREE.SRGBColorSpace); C[i] = c.r; C[i + 1] = c.g; C[i + 2] = c.b; } g.setAttribute('color', new THREE.BufferAttribute(C, 3)); g.setIndex(this.I); return g; }
}
// the skin of the body: across = nose to tail, up = belly (0) to back (1), both sides alike. The top rows stay white for the fins
function skin(w, h, paint) {
  const d = new Uint8Array(w * h * 4); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const v = (y + .5) / h / .9, c = v > 1.03 ? [1, 1, 1] : paint((x + .5) / w, min(1, v)), i = (y * w + x) * 4; d[i] = c[0] * 255; d[i + 1] = c[1] * 255; d[i + 2] = c[2] * 255; d[i + 3] = 255; }
  const t = new THREE.DataTexture(d, w, h); t.colorSpace = THREE.SRGBColorSpace; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = true; t.anisotropy = 4; t.needsUpdate = true; return t;
}
const spot = (t, v, a, b, ra, rb) => Math.exp(-(((t - a) / ra) ** 2 + ((v - b) / rb) ** 2)), fb = (x, y) => noise2(x, y) * .6 + noise2(x * 2.1 + 5, y * 2.1) * .4;

// ---------- the animals ----------  shape(d): d = 1 close, 0 far.   Lengths are fractions of L
const DOLPHIN_FINS = (S, L, d, o) => { const q = { ns: d ? 9 : 3, nu: d ? 5 : 3 }, back = rgb(o.fin), low = rgb(o.low || o.fin);
  S.fin([[0, .075, .425], [0, .115, .47], [0, .148, .515], [0, .172, .553]], [[0, .075, .575], [0, .105, .553], [0, .136, .556], [0, .172, .566]].map(r => o.dorsal ? [r[0], r[1], r[2]] : r), L, { ...q, th: .022, col: (s, u) => mix3(back, dim(back, 1.25), (1 - abs(u - .55) * 2) * .5) });
  S.fin([[.045, -.042, .225], [.085, -.075, .262], [.115, -.10, .31], [.13, -.115, .358]], [[.045, -.045, .292], [.075, -.074, .315], [.10, -.098, .342], [.122, -.114, .366]], L, { ...q, th: .02, pair: true, col: () => low });
  S.fin([[.0, 0, .925], [.045, 0, .955], [.088, 0, .985], [o.fluke || .115, 0, 1.022]], [[.0, 0, 1.0], [.04, 0, 1.005], [.082, 0, 1.012], [o.fluke || .115, 0, 1.032]], L, { ...q, th: .017, pair: true, col: () => dim(back, 1.05) }); };
const K = {
  common_dolphin: { L: 2.25, mode: 0, clear: 15, rough: .2, tex: [256, 96],
    shape(d) { const S = new Shape(), L = this.L, p = curve([[0, .009, .010, -.022], [.035, .021, .021, -.021], [.072, .029, .030, -.019], [.092, .052, .060, -.008], [.128, .094, .106, .002], [.2, .135, .150, .004], [.32, .165, .182, .002], [.42, .168, .186, 0], [.55, .140, .162, .002], [.7, .080, .112, .004], [.85, .032, .060, .003], [.95, .020, .030, 0], [1, .012, .010, 0]]); S.loft(p, L, d ? 40 : 10, d ? 22 : 8, {}); DOLPHIN_FINS(S, L, d, { fin: 0x2c3239, low: 0x3a4046 }); return S.done(); },
    paint() { const back = rgb(0x1b2026), ochre = rgb(0x7f7b71), grey = rgb(0x656e73), white = rgb(0xbfc0ba), dark = rgb(0x191d21), cape = curve([[0, .50], [.08, .54], [.14, .58], [.25, .53], [.38, .42], [.48, .34], [.55, .40], [.64, .58], [.74, .76], [.85, .86], [1, .90]]), white0 = curve([[0, .30], [.1, .36], [.3, .33], [.5, .26], [.66, .16], [.8, .06], [1, .0]]), o = [];
      return (t, v) => { const n = (fb(t * 60, v * 14) - .5) * .03, c = cape(t, o)[0], w = white0(t, o)[0], fl = mix3(ochre, grey, smooth(.44, .54, t + (v - .4) * .12)); let k = mix3(white, fl, smooth(w - .035, w + .045, v + n)); k = mix3(k, back, smooth(c - .02, c + .025, v + n)); k = mix3(k, mix3(back, grey, .35), smooth(.72, .95, t) * smooth(.3, .8, v));
        k = mix3(k, dark, max(spot(t, v, .125, .54, .009, .045), .85 * smooth(.012, 0, abs(v - lerp(.50, .545, smooth(.05, .12, t)))) * smooth(.125, .11, t), .6 * smooth(.02, .0, abs(v - lerp(.33, .20, smooth(.07, .22, t)))) * smooth(.05, .09, t) * smooth(.24, .2, t))); return dim(k, .93 + .14 * fb(t * 18, v * 5)); }; } },
  humpback_dolphin: { L: 2.55, mode: 0, clear: 15, rough: .24, tex: [192, 64],
    shape(d) { const S = new Shape(), L = this.L, p = curve([[0, .012, .013, -.02], [.04, .024, .025, -.02], [.08, .032, .033, -.018], [.102, .058, .066, -.006], [.15, .1, .115, .002], [.25, .15, .165, .002], [.36, .17, .192, .004], [.42, .172, .208, .011], [.49, .162, .212, .016], [.57, .142, .178, .009], [.72, .08, .115, .003], [.86, .034, .062, .002], [.95, .02, .03, 0], [1, .012, .01, 0]]); S.loft(p, L, d ? 38 : 10, d ? 20 : 8);
      const q = { ns: d ? 7 : 3, nu: d ? 5 : 3 }, c = rgb(0x4d5051), tip = rgb(0xa5a39c); S.fin([[0, .085, .38], [0, .118, .425], [0, .130, .46]], [[0, .085, .60], [0, .116, .555], [0, .128, .53]], L, { ...q, th: .06, round: .2, col: () => c }); S.fin([[0, .115, .455], [0, .142, .49], [0, .165, .525]], [[0, .115, .54], [0, .14, .532], [0, .164, .538]], L, { ...q, th: .02, col: s => mix3(c, tip, s * .9) });
      S.fin([[.045, -.045, .245], [.09, -.075, .285], [.118, -.095, .345]], [[.045, -.045, .315], [.082, -.074, .345], [.108, -.094, .368]], L, { ...q, th: .02, pair: true, col: () => dim(c, .9) }); S.fin([[0, 0, .925], [.05, 0, .955], [.095, 0, .988], [.118, 0, 1.025]], [[0, 0, 1], [.045, 0, 1.006], [.088, 0, 1.014], [.118, 0, 1.034]], L, { ...q, th: .017, pair: true, col: () => c }); return S.done(); },
    paint() { const back = rgb(0x4a4d4e), side = rgb(0x666867), belly = rgb(0xaeaca2), dark = rgb(0x2c3032), pale = rgb(0xa7a6a0); return (t, v) => { const n = fb(t * 30, v * 9); let k = mix3(belly, side, smooth(.22, .5, v + (n - .5) * .12)); k = mix3(k, back, smooth(.5, .82, v + (n - .5) * .1)); k = mix3(k, dark, max(spot(t, v, .14, .52, .009, .05), .7 * smooth(.02, 0, abs(v - .46)) * smooth(.12, .1, t))); k = mix3(k, pale, .5 * smooth(.62, .72, noise2(t * 90, v * 9)) * smooth(.6, .9, v) * smooth(.3, .45, t)); return dim(k, .92 + .16 * n); }; } },
  great_white_shark: { L: 4.3, mode: 1, clear: 18, rough: .42, tex: [384, 112],
    shape(d) { const S = new Shape(), L = this.L, p = curve([[0, .008, .008, .002], [.018, .034, .032, 0], [.05, .078, .074, -.004], [.1, .122, .124, -.007], [.16, .152, .16, -.008], [.22, .168, .182, -.006], [.33, .176, .2, -.002], [.45, .158, .186, .002], [.55, .122, .15, .004], [.65, .082, .102, .005], [.75, .05, .062, .005], [.81, .054, .036, .004], [.86, .036, .034, .004], [.9, .012, .03, .006], [.93, .004, .02, .008]]); S.loft(p, L, d ? 44 : 11, d ? 26 : 8, { t1: .93 });
      const q = { ns: d ? 10 : 3, nu: d ? 5 : 3 }, b = rgb(0x5c615e), u = rgb(0xdcddd6), tip = rgb(0x2b2e2e), g = (s, x) => mix3(b, dim(b, .8), s * .6), two = (s, x, side) => side > 0 ? mix3(b, dim(b, .8), s) : mix3(u, tip, smooth(.75, .9, s));
      S.fin([[0, .078, .335], [0, .125, .378], [0, .165, .418], [0, .196, .455]], [[0, .078, .475], [0, .118, .455], [0, .158, .459], [0, .196, .468]], L, { ...q, th: .024, col: g }); S.fin([[.07, -.035, .255], [.135, -.062, .305], [.20, -.085, .372], [.245, -.097, .435]], [[.07, -.04, .365], [.13, -.064, .372], [.195, -.086, .408], [.243, -.097, .444]], L, { ...q, th: .024, pair: true, col: two });
      S.fin([[0, .03, .855], [0, .08, .895], [0, .15, .955], [0, .205, 1.0]], [[0, .012, .925], [0, .075, .945], [0, .145, .982], [0, .203, 1.012]], L, { ...q, th: .018, col: g }); S.fin([[0, -.015, .855], [0, -.06, .885], [0, -.115, .93], [0, -.165, .975]], [[0, .018, .925], [0, -.052, .93], [0, -.11, .953], [0, -.164, .984]], L, { ...q, th: .018, col: g });
      const s = { ...q, ns: d ? 4 : 2 }; S.fin([[0, .038, .70], [0, .06, .722]], [[0, .038, .735], [0, .06, .742]], L, { ...s, th: .01, col: g }); S.fin([[0, -.03, .725], [0, -.055, .748]], [[0, -.03, .755], [0, -.055, .765]], L, { ...s, th: .01, col: g }); S.fin([[.025, -.05, .575], [.065, -.075, .625]], [[.025, -.05, .64], [.06, -.075, .65]], L, { ...s, th: .012, pair: true, col: two }); return S.done(); },
    paint() { const back = rgb(0x565b58), side = rgb(0x767a74), belly = rgb(0xe9ebe5), dark = rgb(0x1d2020), scar = rgb(0xa9aca5); return (t, v) => { const n = fb(t * 26, v * 8), edge = .47 - .10 * spot(t, .5, .3, .5, .08, 1) + .05 * sin(t * 21 + 1) + (noise2(t * 55, 3) - .5) * .05; let k = mix3(side, back, smooth(.5, .85, v + (n - .5) * .15)); k = mix3(belly, k, smooth(edge - .012, edge + .018, v + (noise2(t * 130, v * 20) - .5) * .02));
      for (let i = 0; i < 5; i++) k = mix3(k, dark, .75 * smooth(.0042, .001, abs(t - .19 - i * .0145 - (v - .5) * .02)) * smooth(.26, .34, v) * smooth(.66, .58, v)); k = mix3(k, dark, spot(t, v, .066, .6, .006, .035)); k = mix3(k, dark, .7 * smooth(.02, 0, abs(v - lerp(.18, .30, smooth(.045, .1, t)))) * smooth(.035, .05, t) * smooth(.115, .1, t));
      const sc = abs((v - .72) - (t - .4) * 1.7 - sin(t * 90) * .006); k = mix3(k, scar, .6 * smooth(.008, .002, sc) * smooth(.36, .38, t) * smooth(.47, .44, t)); return dim(k, .9 + .2 * n); }; } },
  bronze_whaler: { L: 2.6, mode: 1, clear: 16, rough: .4, tex: [320, 80],
    shape(d) { const S = new Shape(), L = this.L, p = curve([[0, .02, .012, .002], [.02, .055, .034, .002], [.05, .082, .054, 0], [.12, .108, .092, -.003], [.22, .126, .126, -.002], [.33, .13, .14, 0], [.45, .115, .13, .002], [.55, .09, .105, .004], [.65, .06, .075, .006], [.73, .036, .046, .008], [.78, .026, .034, .012], [.84, .012, .03, .024], [.88, .005, .02, .036]]); S.loft(p, L, d ? 42 : 10, d ? 22 : 8, { t1: .88 });
      const q = { ns: d ? 9 : 3, nu: d ? 5 : 3 }, b = rgb(0x735f3c), u = rgb(0xd9d4c4), tip = rgb(0x4a3f2e), g = s => mix3(b, tip, smooth(.55, 1, s) * .7), two = (s, x, side) => side > 0 ? g(s) : mix3(u, tip, smooth(.8, .95, s));
      S.fin([[0, .055, .285], [0, .095, .328], [0, .128, .36], [0, .15, .385]], [[0, .055, .40], [0, .085, .375], [0, .12, .377], [0, .15, .393]], L, { ...q, th: .02, col: g }); S.fin([[.05, -.028, .205], [.11, -.045, .245], [.17, -.058, .31], [.21, -.064, .385]], [[.05, -.03, .295], [.10, -.046, .298], [.158, -.058, .335], [.206, -.064, .392]], L, { ...q, th: .019, pair: true, col: two });
      S.fin([[0, .025, .775], [0, .07, .845], [0, .125, .925], [0, .165, .995]], [[0, .012, .87], [0, .062, .905], [0, .115, .958], [0, .158, 1.005]], L, { ...q, th: .014, col: g }); S.fin([[0, .0, .775], [0, -.04, .805], [0, -.09, .855]], [[0, .02, .87], [0, -.028, .85], [0, -.088, .868]], L, { ...q, th: .014, col: g });
      const s = { ...q, ns: d ? 4 : 2 }; S.fin([[0, .034, .615], [0, .055, .64]], [[0, .034, .655], [0, .052, .668]], L, { ...s, th: .01, col: g }); S.fin([[0, -.03, .62], [0, -.055, .65]], [[0, -.03, .66], [0, -.052, .675]], L, { ...s, th: .01, col: g }); S.fin([[.02, -.045, .5], [.055, -.062, .55]], [[.02, -.045, .56], [.05, -.062, .572]], L, { ...s, th: .012, pair: true, col: two }); return S.done(); },
    paint() { const back = rgb(0x6d5c3a), side = rgb(0x967c4e), belly = rgb(0xe6e1d3), dark = rgb(0x231e16); return (t, v) => { const n = fb(t * 24, v * 7); let k = mix3(side, back, smooth(.52, .85, v + (n - .5) * .12)); k = mix3(belly, k, smooth(.34, .47, v + (n - .5) * .06 - .09 * spot(t, .5, .62, .5, .13, 1))); for (let i = 0; i < 5; i++) k = mix3(k, dark, .7 * smooth(.0045, .001, abs(t - .165 - i * .0125)) * smooth(.3, .38, v) * smooth(.64, .57, v)); k = mix3(k, dark, spot(t, v, .066, .56, .006, .04)); return dim(k, .88 + .24 * n); }; } },
  ocean_sunfish: { L: 1.6, mode: 2, clear: 12, rough: .5, tex: [256, 256],
    shape(d) { const S = new Shape(), L = this.L, p = curve([[0, .06, .13, .02], [.02, .085, .22, .02], [.1, .14, .44, .012], [.3, .21, .67, 0], [.5, .22, .7, 0], [.75, .145, .67, 0], [.9, .07, .62, 0], [.97, .035, .58, 0], [1, .015, .53, 0]]); S.loft(p, L, d ? 30 : 10, d ? 26 : 10, { nose: .5, bow: .1 });
      const q = { ns: d ? 9 : 3, nu: d ? 5 : 3, nose: .5 }, b = rgb(0x7f8685), e = rgb(0x5d6564), c = (s, u) => mix3(b, e, s * .7 + u * .3); for (const m of [1, -1]) S.fin([[0, .27 * m, .64], [0, .45 * m, .73], [0, .6 * m, .80], [0, .72 * m, .865]], [[0, .27 * m, .95], [0, .44 * m, .93], [0, .59 * m, .925], [0, .715 * m, .93]], L, { ...q, th: .05, col: c }); S.fin([[.095, .02, .35], [.13, .05, .40]], [[.095, -.05, .40], [.13, .0, .46]], L, { ...q, ns: 3, th: .015, pair: true, col: c }); return S.done(); },
    paint() { const a = rgb(0xc3c7c3), b = rgb(0x8b9391), c = rgb(0x636b6b), w = rgb(0xe3e4de), dark = rgb(0x15181a); return (t, v) => { const y = -cos(v * Math.PI), n = fb(t * 9, y * 6 + 9), m = fb(t * 24 + 7, y * 17); let k = mix3(a, b, smooth(.3, .75, n)); k = mix3(k, w, .55 * smooth(.5, .8, m) * smooth(.95, .4, abs(y))); k = mix3(k, c, smooth(.72, 1, abs(y) + (n - .5) * .25) * .75 + .6 * smooth(.9, .97, t + (n - .5) * .03)); k = mix3(k, b, .5 * smooth(.06, 0, abs(t - .93))); return mix3(k, dark, max(spot(t, y, .145, .1, .018, .05), .8 * spot(t, y, .0, .05, .012, .2))); }; } },
  short_tail_stingray: { L: 1.65, mode: 3, clear: 20, rough: .5, tex: [160, 128],
    shape(d) { const S = new Shape(), L = this.L, p = curve([[0, .04, .012, 0], [.03, .2, .03, 0], [.1, .42, .06, .002], [.2, .66, .095, .008], [.33, .94, .125, .01], [.45, 1.08, .13, .01], [.56, 1.04, .125, .008], [.7, .82, .105, .006], [.82, .55, .08, .004], [.92, .3, .062, .002], [1, .11, .045, 0]]); S.loft(p, L, d ? 34 : 11, d ? 36 : 12, { lens: .62, nose: .45 });
      const tail = curve([[.93, .1, .05, 0], [1.05, .075, .045, 0], [1.3, .042, .034, 0], [1.42, .024, .026, 0], [1.6, .012, .012, 0], [1.75, .004, .004, 0]]), c = rgb(0x3c3a35); S.loft(tail, L, d ? 12 : 4, d ? 8 : 4, { t0: .93, t1: 1.75, nose: .45, tint: c }); S.fin([[.05, 0, .88], [.13, -.005, .95], [.15, -.01, 1.0]], [[.04, 0, 1.02], [.1, -.005, 1.05], [.13, -.01, 1.03]], L, { ns: d ? 5 : 2, nu: 3, nose: .45, th: .02, pair: true, col: () => c });
      for (const m of [-1, 1]) if (d) { const e = curve([[.17, .005, .005, .05], [.19, .03, .03, .056], [.215, .038, .036, .058], [.245, .02, .02, .052]]); S.loft(e, L, 6, 8, { t0: .17, t1: .245, nose: .45, x0: m * .07 * L, ease: 1, tint: rgb(0x23221f) }); } return S.done(); },
    paint() { const top = rgb(0x4b4942), hi = rgb(0x66625a), belly = rgb(0xe9e6dc), pore = rgb(0xc4c1b4), dark = rgb(0x24231f); return (t, v) => { if (v < .47) return belly; const x = sin(v * Math.PI), n = fb(t * 11, x * 9), m = fb(t * 40, x * 34); let k = mix3(top, hi, smooth(.35, .75, n) * .8); k = mix3(k, dark, .4 * smooth(.88, 1, x) + .35 * smooth(.6, .75, m) * smooth(.95, .5, x)); const r = abs(x - .13 - max(0, t - .22) * 1.1); k = mix3(k, pore, .55 * smooth(.02, .006, r) * smooth(.2, .24, t) * smooth(.5, .44, t) * smooth(.35, .5, noise2(t * 160, 1))); return mix3(k, dark, .8 * spot(t, x, .26, .1, .012, .025)); }; } },
};

// ---------- swimming, in the vertex shader ----------
// aSw: phase of the tail beat, its amplitude (fractions of the length), bend (1/m: turning left for fish, arching down for dolphins), brightness
const FLEX = /* glsl */`
attribute vec4 aSw; uniform float uL;
vec3 flexD(vec3 p, out vec3 g) { // offset of a point, and the slope of that offset along the body
  float zz = p.z / uL, ph = aSw.x, A = aSw.y * uL; g = vec3(0.);
#if MODE == 0
  float e = max(.22 - zz, 0.) / .8, s = sin(ph + zz * 3.2), c = cos(ph + zz * 3.2), h = max(zz - .1, 0.); g.y = A * (-2. * e / .8 * s + e * e * 3.2 * c) / uL - A * .5 * c / uL * step(.1, zz) - aSw.z * p.z; return vec3(0., A * e * e * s - A * .5 * h * c - .5 * aSw.z * p.z * p.z, 0.);
#elif MODE == 1
  float e = .07 + 1.05 * pow(max(.40 - zz, 0.), 1.6), de = -1.68 * pow(max(.40 - zz, .0001), .6), a = ph + zz * 5.2, s = sin(a), c = cos(a); g.x = A * (de * s + e * 5.2 * c) / uL + aSw.z * p.z; return vec3(A * e * s + .5 * aSw.z * p.z * p.z, 0., 0.);
#elif MODE == 2
  float y = max(abs(p.y) / uL - .27, 0.), s = sin(ph - y * 2.6); return vec3(A * y * s * 2.4, 0., 0.);
#else
  float r = abs(p.x) / (.54 * uL), tl = max(-.55 - zz, 0.), a = ph + zz * 3.4 - r * 1.1; g.y = A * r * r * 3.4 * cos(a) / uL; return vec3(tl * tl * uL * .35 * sin(ph * .5 + zz * 2.), A * r * r * sin(a) + A * r * r * .25, 0.);
#endif
}`;
// how much of the light from below gets out through the waves at a point of the surface: the rest is sky and glitter. at: world xz where the line of sight meets the sea
const VEIL = `uniform vec3 uAnchor;
${SEA_GLSL}
float veil(vec3 w, vec3 cam) { vec3 V = normalize(cam - w); vec2 at = w.xz + (cam.xz - w.xz) * clamp(-w.y / max(cam.y - w.y, .1), 0., 1.); Sea s = sea(at - uAnchor.xz, 1.); vec3 n = normalize(vec3(-s.slope.x, 1., -s.slope.y)); float nv = max(dot(n, V), .02), rough = sqrt(s.var), fr = .02 + .98 * pow(1. - nv, 5.) / (1. + 22. * rough * (1. - nv));
  vec3 H = normalize(V + uSunDir); vec2 e = -H.xz / max(H.y, .05) - s.slope; float v2 = s.var * 2., p = exp(-dot(e, e) / v2) / (3.14159 * v2); return (1. - clamp(fr * 1.5, 0., .9)) / (1. + p * .06); }`;
let grain = null, seaU = null;
function material(k) {
  const m = new THREE.MeshPhysicalMaterial({ map: k.map, vertexColors: true, roughness: k.rough, metalness: 0, clearcoat: k.mode === 2 ? .3 : .6, clearcoatRoughness: .16 }), uL = { value: k.L }; m.defines = { ...m.defines, MODE: k.mode };
  m.onBeforeCompile = s => { s.uniforms.uL = uL; s.uniforms.tCau = { value: grain ??= grainTile() }; Object.assign(s.uniforms, seaU ??= seaUniforms());
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying float vBri; varying float vUp;' + FLEX).replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\n vec3 fgr, fof = flexD(position, fgr); objectNormal.z -= dot(fgr.xy, objectNormal.xy); objectNormal = normalize(objectNormal);').replace('#include <begin_vertex>', '#include <begin_vertex>\n transformed += fof; vBri = aSw.w;')
      .replace('#include <defaultnormal_vertex>', '#include <defaultnormal_vertex>\n vUp = dot(transformedNormal, viewMatrix[1].xyz);');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vBri; varying float vUp; uniform sampler2D tCau;')
      .replace('#include <fog_pars_fragment>', '#include <fog_pars_fragment>\n' + VEIL)
      .replace('#include <color_fragment>', `#include <color_fragment>
        { float sd = fract(vBri * 91.7); vec2 su = vMapUv + sd * vec2(3.1, 7.7); vec4 k1 = texture2D(tCau, su * vec2(.55, .10)), k2 = texture2D(tCau, su * vec2(.23, .31)); if (MODE < 2) { float sc = smoothstep(.030, .0, abs(k1.a - .5)) * smoothstep(.50, .64, k2.r) + .6 * smoothstep(.62, .75, k2.a) * smoothstep(.55, .7, k1.r); diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * .6 + vec3(.13, .135, .13), sc * (.25 + .6 * fract(sd * 5.3))); } diffuseColor.rgb *= mix(vec3(1.05, 1., .93), vec3(.94, 1., 1.06), fract(sd * 3.7)); } // tooth rakes and old marks
        diffuseColor.rgb *= vBri; float under = smoothstep(.02, -.25, vWetY); diffuseColor.rgb *= mix(vec3(1.), mix(vec3(1.04, 1.04, 1.03), vec3(.66, .64, .62), smoothstep(-.1, .75, vUp)), under * float(MODE < 2)); if (MODE == 3) diffuseColor.rgb *= .66; // sunlight netted by the waves, sliding over the backs
        { vec2 q = vWetP.xz + uSunDir.xz * vWetY; float a = texture2D(tCau, q * .115 + uTimeW * .021).g, b = texture2D(tCau, q.yx * .134 - uTimeW * .017).g; diffuseColor.rgb *= 1. + under * smoothstep(-.1, .6, vUp) * (smoothstep(.12, .5, a * b * 1.5 + min(a, b) * .4) * 1.5 - .12) * smoothstep(-5., -.4, vWetY); if (under > 0.) diffuseColor.a *= mix(1., veil(vWetP, cameraPosition), under * .45); }`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, .95, under);')
      .replace('#include <clearcoat_normal_fragment_begin>', '#include <clearcoat_normal_fragment_begin>\n').replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\nmaterial.clearcoat *= 1. - under;'); };
  m.customProgramCacheKey = () => 'fish2' + k.mode; wet(m, { clear: k.clear }); const patched = m.onBeforeCompile; // under water everything on one line of sight has nearly the same depth: spread it again, so that the roots of fins stay hidden inside the body
  m.onBeforeCompile = (s, r) => { patched(s, r); s.fragmentShader = s.fragmentShader.replace('exp(-path / uClear) * .92 * (1. - fr)', 'min(1., exp(-path / uClear) * 1.07) * (1. - fr)'); /* dark backs just under clear water stay dark */ s.vertexShader = s.vertexShader.replace('(.9 - min(.8, dW * .1))', '(1.1 - min(1., dW * .1 + .5 * dot(mat3(modelMatrix) * mat3(instanceMatrix) * transformed, normalize(ray))))'); }; return m;
}
// where the eye meets the surface: the same trick as wet(), so that things under water are not hidden by the flat sea
const LIFT = `vec4 lift(vec3 w, float bias) { vec3 ray = w - cameraPosition; float k = w.y < 0. ? cameraPosition.y / max(cameraPosition.y - w.y, .01) : 1.; k *= 1. - bias / max(length(ray) * k, 6.); vec4 q = projectionMatrix * viewMatrix * vec4(cameraPosition + ray * k, 1.), g = projectionMatrix * viewMatrix * vec4(w, 1.); g.z = q.z / q.w * g.w; return g; }`;
// the soft shadow on the sand: the animal's own outline from above, blurred, on a strip that bends with it
function shadowOf(k, geo) {
  const W = 64, H = 128, a = new Float32Array(W * H), p = geo.attributes.position.array, I = geo.index.array, box = [0, 0]; for (let i = 0; i < p.length; i += 3) { box[0] = max(box[0], abs(p[i])); box[1] = max(box[1], abs(p[i + 2])); } const w = box[0] * 2 * 1.5, h = box[1] * 2 * 1.3;
  const X = i => (p[i * 3] / w + .5) * W, Y = i => (p[i * 3 + 2] / h + .5) * H;
  for (let i = 0; i < I.length; i += 3) { const x0 = X(I[i]), y0 = Y(I[i]), x1 = X(I[i + 1]), y1 = Y(I[i + 1]), x2 = X(I[i + 2]), y2 = Y(I[i + 2]), A = (x1 - x0) * (y2 - y0) - (x2 - x0) * (y1 - y0); if (A > -1e-6) continue;
    for (let y = floor(min(y0, y1, y2)); y <= max(y0, y1, y2); y++) for (let x = floor(min(x0, x1, x2)); x <= max(x0, x1, x2); x++) { const u = x + .5, v = y + .5, e0 = (x1 - x0) * (v - y0) - (u - x0) * (y1 - y0), e1 = (x2 - x1) * (v - y1) - (u - x1) * (y2 - y1), e2 = (x0 - x2) * (v - y2) - (u - x2) * (y0 - y2); if (e0 <= .4 && e1 <= .4 && e2 <= .4) a[y * W + x] = 1; } }
  const b = new Float32Array(W * H), R = 2; for (let n = 0; n < 2; n++) for (const [src, dst, st, lim] of [[a, b, 1, W], [b, a, W, H]]) for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { let s = 0; const c = st === 1 ? x : y; for (let q = -R; q <= R; q++) if (c + q >= 0 && c + q < lim) s += src[y * W + x + q * st]; dst[y * W + x] = s / (2 * R + 1); }
  const d = new Uint8Array(W * H * 4); for (let i = 0; i < W * H; i++) d[i * 4] = d[i * 4 + 1] = d[i * 4 + 2] = d[i * 4 + 3] = a[i] * 255; const t = new THREE.DataTexture(d, W, H); t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = true; t.needsUpdate = true;
  const g = new THREE.PlaneGeometry(1, 1, 1, 14).rotateX(-Math.PI / 2), q = g.attributes.position, uv = g.attributes.uv; for (let i = 0; i < q.count; i++) { uv.setXY(i, q.getX(i) + .5, q.getZ(i) + .5); q.setX(i, q.getX(i) * w); q.setZ(i, q.getZ(i) * h); } g.deleteAttribute('normal');
  const m = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, fog: true, defines: { MODE: k.mode === 1 ? 1 : 2 }, uniforms: { ...seaUniforms(), fogDensity: { value: null }, fogColor: { value: new THREE.Color() }, uL: { value: k.L }, tS: { value: t } },
    vertexShader: `${FLEX}\n${LIFT} varying vec2 vQ; varying float vA; varying vec3 vW; uniform float uTime;\n#include <fog_pars_vertex>\nvoid main() { vec3 g, p = position + flexD(position, g) * float(MODE == 1); vec4 w = modelMatrix * instanceMatrix * vec4(p, 1.); vQ = uv; vA = aSw.w; vW = w.xyz;
      w.xz += vec2(sin(w.z * 1.3 + uTime * 1.9) + .6 * sin(w.x * 2.7 - uTime * 2.6), sin(w.x * 1.1 - uTime * 1.7) + .6 * sin(w.z * 2.3 + uTime * 2.9)) * .11; gl_Position = lift(w.xyz, 2.); vec4 mvPosition = viewMatrix * w;\n#include <fog_vertex>\n}`,
    fragmentShader: `varying vec2 vQ; varying float vA; varying vec3 vW; uniform sampler2D tS;\n#include <common>\n#include <fog_pars_fragment>\n${VEIL}\nvoid main() { float a = smoothstep(.02, .95, texture2D(tS, vQ).r) * vA; if (a < .004) discard; gl_FragColor = vec4(vec3(.012, .06, .062) * uSkyColor * 1.6, a * veil(vW, cameraPosition));\n#include <fog_fragment>\n}` });
  return { geo: g, mat: m };
}
// built once per species, in steps of a few milliseconds
const jobs = []; let warm = null;
const run = () => { const j = jobs.shift(); j?.(); };
function kit(name, now = false) {
  const k = K[name]; if (k.kit) return k.kit; const q = k.kit = { ready: false }, steps = [() => { k.map = skin(k.tex[0], k.tex[1], k.paint()); }, () => { q.lo = k.shape(0); }, () => { q.hi = quality.level ? k.shape(1) : k.shape(1); q.mat = material(k); }, () => { q.sh = shadowOf(k, q.lo); q.ready = true; }];
  if (now) steps.forEach(f => f()); else jobs.push(...steps); return q;
}

// ---------- the camera's view of things, once per frame ----------
const V = { t: -1, fr: new THREE.Frustum(), m: new THREE.Matrix4(), s: new THREE.Sphere(), eye: new THREE.Vector3(), dir: new THREE.Vector3(), k: 1, cam: null, sun: new THREE.Vector2() };
function look(cam, t) { V.cam = cam; if (V.t === t || !cam) return; V.t = t; V.fr.setFromProjectionMatrix(V.m.multiplyMatrices(cam.projectionMatrix, V.m.copy(cam.matrixWorld).invert())); V.eye.setFromMatrixPosition(cam.matrixWorld); cam.getWorldDirection(V.dir); V.k = cam.projectionMatrix.elements[5] * 540;
  const s = U.uSunDir.value, h = hypot(s.x, s.z), r = Math.asin(min(1, h / 1.34)), k = Math.tan(r) / max(h, .01); V.sun.set(-s.x * k, -s.z * k); } // refracted sunlight comes down at 45 degrees or steeper
const seen = (x, y, z, r) => { if (!V.cam) return true; V.s.center.set(x, y, z); V.s.radius = r; return V.fr.intersectsSphere(V.s); };

// ---------- a school: instances of one species round one place ----------
const fract_ = x => x - floor(x), M = new THREE.Matrix4(), Qn = new THREE.Quaternion(), Eu = new THREE.Euler(0, 0, 0, 'YXZ'), Ps = new THREE.Vector3(), Sc = new THREE.Vector3();
class School {
  constructor(name, group, cap, { shadows = true, near = 60 } = {}) {
    this.k = K[name]; const q = this.q = kit(name); this.L = this.k.L; this.group = group; const mk = (geo, mat, n, order) => { const g = geo.clone(), sw = new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4); sw.setUsage(THREE.DynamicDrawUsage); g.setAttribute('aSw', sw); const m = new THREE.InstancedMesh(g, mat, n); m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); m.frustumCulled = false; m.castShadow = m.receiveShadow = false; m.renderOrder = order; m.count = 0; m.sw = sw; group.add(m); return m; };
    this.near = min(cap, near); this.hi = mk(q.hi, q.mat, this.near, 210); this.lo = this.near < cap || cap > 1 ? mk(q.lo, q.mat, cap, 209) : null; this.sh = shadows ? mk(q.sh.geo, q.sh.mat, cap, 150) : null;
  }
  begin() { this.hi.count = 0; if (this.lo) this.lo.count = 0; if (this.sh) this.sh.count = 0; }
  // local x, z; y under the surface; yaw as rotation.y; pitch nose up; roll; size; bottom: depth of the sand (0: none)
  put(x, y, z, yaw, pitch, roll, size, ph, amp, bend, bri = 1, bottom = 0, fat = .93 + .16 * fract_(bri * 37.7)) { // bri: brightness, different for each animal, from which its girth and its scars follow
    const g = this.group.position, L = this.L * size, wx = g.x + x, wz = g.z + z; if (!seen(wx, y, wz, L * 1.2 + bottom)) return false; const px = V.cam ? L * V.k / max(1, hypot(wx - V.eye.x, y - V.eye.y, wz - V.eye.z)) : 999; if (px < .8) return false;
    const m = px > 42 && this.hi.count < this.near || !this.lo ? this.hi : this.lo, i = m.count; if (i < m.instanceMatrix.count) { m.count++; Eu.set(-pitch, yaw, roll); M.compose(Ps.set(x, y, z), Qn.setFromEuler(Eu), Sc.set(size * fat, size * fat, size)); M.toArray(m.instanceMatrix.array, i * 16); const a = m.sw.array, j = i * 4; a[j] = ph; a[j + 1] = amp; a[j + 2] = bend; a[j + 3] = bri; }
    if (this.sh && bottom > 0 && y > -bottom) { const s = this.sh, n = s.count++, h = bottom + y, w = size * (1 + .10 * h); Eu.set(0, yaw, 0); M.compose(Ps.set(x + V.sun.x * h, -bottom, z + V.sun.y * h), Qn.setFromEuler(Eu), Sc.set(w, 1, w)); M.toArray(s.instanceMatrix.array, n * 16); const a = s.sw.array, j = n * 4; a[j] = ph; a[j + 1] = amp; a[j + 2] = bend; a[j + 3] = .62 / (1 + .16 * h) * Math.exp(-bottom * 1.1 / this.k.clear); }
    return px;
  }
  end() { for (const m of [this.hi, this.lo, this.sh]) if (m) { m.visible = m.count > 0; if (m.count) { m.instanceMatrix.clearUpdateRanges(); m.instanceMatrix.addUpdateRange(0, m.count * 16); m.sw.clearUpdateRanges(); m.sw.addUpdateRange(0, m.count * 4); m.instanceMatrix.needsUpdate = m.sw.needsUpdate = true; } } }
}

// ---------- a shoal: thousands of small fish drawn by one square of shader ----------
// A dark, breathing mass that mills slowly round, opens before each hunter and closes behind it.
const HOLES = 14;
function shoal(group, R, depth, bottom) {
  const u = { ...seaUniforms(), fogDensity: { value: null }, fogColor: { value: new THREE.Color() }, uR: { value: R }, uH: { value: Array.from({ length: HOLES }, () => new THREE.Vector4(1e4, 0, 1, 0)) }, uHn: { value: 0 }, uMill: { value: 0 }, uShade: { value: new THREE.Vector3() }, uPanic: { value: 0 }, uD: { value: depth } };
  const m = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, fog: true, uniforms: u, vertexShader: `${LIFT} varying vec2 vP; varying vec3 vW;\n#include <fog_pars_vertex>\nvoid main() { vec4 w = modelMatrix * vec4(position, 1.); vP = position.xz; vW = w.xyz; gl_Position = lift(w.xyz, 2.4); vec4 mvPosition = viewMatrix * w;\n#include <fog_vertex>\n}`,
    fragmentShader: `varying vec2 vP; varying vec3 vW; uniform float uR, uHn, uMill, uPanic; uniform vec3 uShade; uniform vec4 uH[${HOLES}];
    #include <common>
    #include <fog_pars_fragment>
    ${VEIL}
    float mass(vec2 p) { vec4 n = texture2D(tGrain, p / 61. + uTime * .0035), n2 = texture2D(tGrain, p / 23. - uTime * .006); float r = length(p * vec2(1., 1.25)) / uR, d = smoothstep(1., .62, r + (n.r - .5) * 1.35 + (n2.r - .5) * .6) * (.72 + .5 * n2.a);
      for (int i = 0; i < ${HOLES}; i++) { if (float(i) >= uHn) break; vec2 q = p - uH[i].xy, dir = vec2(sin(uH[i].z), cos(uH[i].z)); float a = dot(q, dir), b = dot(q, vec2(dir.y, -dir.x)); a = a > 0. ? a * .95 : a * .42; float w = uH[i].w * (1. + .5 * (n2.r - .5)); d *= smoothstep(.55, 1.15, sqrt(a * a + b * b * 1.35) / w); } return d; }
    vec4 h4(vec2 p) { vec4 q = fract(p.xyxy * vec4(.1031, .1030, .0973, .1099)); q += dot(q, q.wzxy + 33.33); return fract((q.xxyz + q.yzzw) * q.zywx); }
    vec2 layer(vec2 p, float c, float sd, float den, float px) { float cs = cos(uMill + sd * .4), sn = sin(uMill + sd * .4); vec2 q = mat2(cs, -sn, sn, cs) * p / c, i = floor(q), f = fract(q) - .5; vec4 h = h4(i + sd * 37.); vec2 cc = i + .5; float an = atan(cc.y, cc.x) + (h.z - .5) * (.7 + uPanic) + sd * .15; vec2 d = f - (h.xy - .5) * .22, ax = vec2(-sin(an), cos(an)); float y = dot(d, ax) / .40, x = dot(d, vec2(ax.y, -ax.x)); x += sin(y * 3.2 - uTime * 13. + h.x * 40.) * .018 * (1. - y);
      float w = .085 * (1. - y * y) * (.72 + .5 * y) + .02 * smoothstep(-.8, -1., y), e = px / c * .8 + .008; float a = step(h.w, den * 1.05) * smoothstep(w + e, w - e, abs(x)) * step(abs(y), 1.); return vec2(a, a * pow(max(0., sin(h.x * 90. + uTime * (1.2 + uPanic * 3.) + dot(p, vec2(.5, .3)))), 26. - 14. * uPanic)); }
    void main() { float px = length(fwidth(vP)) * .7, d = mass(vP), sh = mass(vP - uShade.xy) * uShade.z; if (d + sh < .004) discard; float fine = 1. - smoothstep(.03, .11, px); vec2 a = vec2(0.); float g = texture2D(tGrain, vP / 5.1 + uTime * .02).r * .6 + texture2D(tGrain, vP / 1.7 - uTime * .03).b * .4;
      if (fine > .01) { vec2 l1 = layer(vP, .30, 1., d, px), l2 = layer(vP * 1.0 + 3., .27, 2., d * .95, px), l3 = layer(vP - 5., .24, 3., d * .9, px), l4 = layer(vP + 9., .21, 4., d * .85, px); a = max(max(l1, l2 * vec2(.86, .8)), max(l3 * vec2(.72, .5), l4 * vec2(.6, .3))); }
      float body = mix(smoothstep(.05, .9, d) * (.62 + .5 * (g - .5)), max(a.x * .93, smoothstep(.1, 1., d) * .5), fine), fl = mix(d * smoothstep(.62, .9, g) * (.04 + .25 * uPanic), a.y, fine);
      vec3 c = vec3(.018, .045, .042) * (uSkyColor + uSunColor * .12) * (.8 + .6 * (g - .5)) + (uSunColor * .16 + uSkyColor * .3) * fl; float al = 1. - (1. - body * .9) * (1. - sh * .42); c = mix(vec3(.012, .06, .062) * uSkyColor * 1.5, c, body / max(body + sh * .3, .001)); gl_FragColor = vec4(c, al * veil(vW, cameraPosition));
      #include <fog_fragment>
    }` });
  const g = new THREE.Mesh(new THREE.PlaneGeometry(R * 3.4, R * 3.4, 4, 4).rotateX(-Math.PI / 2), m); g.position.y = -depth; g.renderOrder = 160; g.frustumCulled = true; group.add(g);
  return { mesh: g, u, bottom, update(dt) { u.uMill.value = (u.uMill.value + dt * (.045 + .05 * u.uPanic.value)) % TAU; const h = bottom - depth; u.uShade.value.set(V.sun.x * h, V.sun.y * h, bottom ? .55 / (1 + .1 * h) : 0); }, hole(i, x, z, yaw, r) { u.uH.value[i].set(x - g.position.x, z - g.position.z, yaw, r); u.uHn.value = max(u.uHn.value, i + 1); } };
}

// ---------- white water ----------
// torn patches of froth: made ragged by three sizes of noise, stretched along the way the animal went, and eaten away from the thin parts first
const NF = 420; let froth = null;
function makeFroth(scene) {
  const g = new THREE.InstancedBufferGeometry(), q = new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2), A = (n) => { const a = new THREE.InstancedBufferAttribute(new Float32Array(NF * 4).fill(-1e4), 4); a.setUsage(THREE.DynamicDrawUsage); g.setAttribute(n, a); return a; }; g.index = q.index; g.setAttribute('position', q.attributes.position); const a = A('aP'), b = A('aS'); g.instanceCount = NF;
  const m = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, fog: true, uniforms: { fogDensity: { value: null }, fogColor: { value: new THREE.Color() }, tG: { value: grainTile() }, uTime: U.uTime, uSunColor: U.uSunColor, uSkyColor: U.uSkyColor, uSunDir: U.uSunDir }, vertexShader: `attribute vec4 aP, aS; varying vec2 vQ, vW; varying float vU, vO; uniform float uTime; ${LIFT}
    #include <fog_pars_vertex>
    void main() { float a = uTime - aP.w, u = a / max(aS.z, .01); if (u < 0. || u > 1.) { gl_Position = vec4(2., 2., 2., 1.); return; } float gr = 1. + .7 * sqrt(u), c = cos(aP.z), s = sin(aP.z); vec2 q = position.xz * aS.yx * gr; vec4 w = vec4(aP.x + q.x * c + q.y * s, .04, aP.y - q.x * s + q.y * c, 1.); vQ = position.xz; vW = q + fract(aP.w * vec2(7.31, 3.77)) * 50.; vU = u; vO = aS.w; gl_Position = lift(w.xyz, 2.97); vec4 mvPosition = viewMatrix * w;
      #include <fog_vertex>
    }`, fragmentShader: `varying vec2 vQ, vW; varying float vU, vO; uniform sampler2D tG; uniform vec3 uSunColor, uSkyColor, uSunDir;
    #include <common>
    #include <fog_pars_fragment>
    void main() { vec4 a = texture2D(tG, vW / 7.3); vec2 q1 = mat2(.80, .60, -.60, .80) * (vW + (a.rb - .5) * 1.7), q2 = mat2(.52, -.854, .854, .52) * (vW + (a.br - .5) * .9); vec4 b = texture2D(tG, q1 / 3.1 + .4), c = texture2D(tG, q2 / 1.13); float r = length(vQ), d = 1. - r + (a.r - .5) * 1.2 + (b.r - .5) * .95 - vU * .95; if (d < .01) discard;
      float lace = 1. - smoothstep(.0, .20 + .25 * d, abs(b.r - .5 + (c.r - .5) * .35)), curd = smoothstep(.16, .85, d * .62 + (c.r - .5) * .8 + (c.b - .5) * .35 + lace * (.18 + .30 * vU) - .12 - .25 * vU), air = smoothstep(0., .45, d) * .42 * (1. - vU * .6); // curds of white over water milky with bubbles
      vec3 L = uSunColor * (uSunDir.y * .8 + .14) + uSkyColor * .92; float al = max(curd * (1. - vU * vU) * .94, air * .7) * vO * smoothstep(1., .6, r); gl_FragColor = vec4(L * mix(vec3(.15, .28, .30), vec3(.80, .83, .84) * (.72 + .4 * c.r + .15 * b.r), curd / max(curd + air * .5, .001)), al);
      #include <fog_fragment>
    }` }); const f = new THREE.Mesh(g, m); f.frustumCulled = false; f.renderOrder = 305; f.visible = false; scene.add(f); let n = 0, dirty = false, till = 0;
  return froth = { mesh: f, add(x, z, len, wid, life, yaw, op) { const i = n++ % NF * 4, t = U.uTime.value; a.array[i] = x; a.array[i + 1] = z; a.array[i + 2] = yaw; a.array[i + 3] = t; b.array[i] = len; b.array[i + 1] = wid; b.array[i + 2] = life; b.array[i + 3] = op; dirty = true; till = max(till, t + life); }, update() { if (dirty) { a.needsUpdate = b.needsUpdate = true; dirty = false; } f.visible = till > U.uTime.value; } };
}
export const foam = (x, z, len, wid, life, yaw, op) => { const k = V.cam ? clamp(hypot(x - V.eye.x, V.eye.y, z - V.eye.z) / V.k / .3, 1, 2.1) : 1; froth?.add(x, z, len * k, wid * k, life, yaw, op); }; // a little larger to the naked eye, so that a pod can be found
let tokens = 60, tokT = 0;
function spray(fx, x, z, yaw, { n = 12, up = 2.5, along = 1, r = .3, size = .22, op = .55, life = .7, wide = .5 }) { // droplets thrown up and forward along the way it goes
  const px = V.cam ? hypot(x - V.eye.x, V.eye.y, z - V.eye.z) / V.k : .01, far = clamp(px / .035, .3, 3.2), few = clamp(far, .45, 4); n = max(3, n * 1.4 * [.4, .7, 1][quality.level] / few) | 0; // zoomed in: many fine drops; far off: a few big puffs
  if (tokens < n) return; tokens -= n; const sx = sin(yaw), sz = cos(yaw), R = Math.random;
  for (let i = 0; i < n; i++) { const a = R() * TAU, q = sqrt(R()) * r, v = up * (.35 + .75 * R()), f = along * (.3 + .9 * R()), l = (R() - .5) * wide * 2; fx.drop(x + cos(a) * q, .02, z + sin(a) * q, sx * f + sz * l, v, sz * f - sx * l, life * (.6 + .7 * R()), size * .35 * far, size * (.7 + 1.5 * R() * R()) * far, op * (.6 + .4 * R()), 9.8, R() * .08); }
}

// a heavy body meets the sea: a ragged crown, a column of torn water in the middle, mist that hangs, and a wide field of froth
function crash(fx, x, z, yaw, r, h, amount = 1) {
  const R = Math.random, px = V.cam ? hypot(x - V.eye.x, V.eye.y, z - V.eye.z) / V.k : .01, far = clamp(px / .03, .8, 5), n = [70, 130, 230][quality.level] * amount / sqrt(far) | 0;
  for (let i = 0; i < n; i++) { const a = R() * TAU, k = R(), q = r * (.35 + .75 * sqrt(k)), v = sqrt(19.6 * h) * (i % 3 ? .25 + .6 * R() : .5 + .55 * R()), o = i % 3 ? .5 : .16; fx.drop(x + cos(a) * q, .05, z + sin(a) * q, cos(a) * v * o + sin(yaw) * 1.2, v, sin(a) * v * o + cos(yaw) * 1.2, .5 + v * .16 + R() * .3, .06 * far, (.12 + .3 * R() * R()) * far, .9, 9.8, R() * .16); }
  for (let i = 0; i < n / 5; i++) { const a = R() * TAU, q = r * R(); fx.drop(x + cos(a) * q, .3 + R() * h * .5, z + sin(a) * q, cos(a), 1 + R() * h * .6, sin(a), 1.4 + R() * 1.6, r * .3, r * (.8 + R()), .16, 1.6, .08 + R() * .2); }
  foam(x, z, r * 2.4, r * 1.9, 9, yaw, 1); for (let i = 0; i < 7; i++) { const a = R() * TAU, q = r * (.8 + 1.3 * R()); foam(x + cos(a) * q, z + sin(a) * q, r * (.7 + .8 * R()), r * (.4 + .5 * R()), 3 + R() * 6, a, .95); }
}

// ---------- common dolphins, by the hundred ----------
const hermite = (p0, m0, p1, m1, T, x, o) => { const t = x / T, t2 = t * t, t3 = t2 * t; o[0] = (2 * t3 - 3 * t2 + 1) * p0 + (t3 - 2 * t2 + t) * T * m0 + (3 * t2 - 2 * t3) * p1 + (t3 - t2) * T * m1; o[1] = ((6 * t2 - 6 * t) * p0 + (3 * t2 - 4 * t + 1) * T * m0 + (6 * t - 6 * t2) * p1 + (3 * t2 - 2 * t) * T * m1) / T; return o; }, HO = [0, 0];
class Diver { // one dolphin: cruises under water, now and then rolls up for a breath or leaps clear
  constructor(R, a, b, size) { Object.assign(this, { a, b, a0: a, b0: b, size, d: .34 + 1.5 * R() ** 1.5, rl: (R() - .5) * 1.1, ph: R() * TAU, kind: 0, tau: 0, next: R() * 6, y: -1, pitch: 0, roll: 0, vx: 3.5, vy: 0, T: 1, up: 0, spin: 0, amp: .1, arch: 0, bri: .70 + R() * .44, wx: 0, wz: 0, yaw: 0, px: 0, was: -1, x: 0, z: 0 }); this.y = -this.d; }
  begin(kind, R, o = {}) { this.kind = kind; this.tau = 0; this.up = o.up || 0; this.vl = o.vx || 4.5; this.spin = o.spin || 0; this.air = 2 * this.up / 9.81; this.T = kind === 1 ? 1.7 + R() * .5 : .75; this.vx0 = this.vx; }
  step(dt, R, L) { // height, pitch and bending of the back; returns 'out' or 'in' when the surface is broken
    const y0 = -.22 * this.size; let vy = 0, ev = null; this.was = this.y;
    if (this.kind === 0) { this.y = damp(this.y, -this.d, 1.5, dt); this.arch = damp(this.arch, 0, 4, dt); this.roll = damp(this.roll, this.rl * (.6 + .4 * sin(this.ph * .11 + this.size * 40)), 1.2, dt); this.amp = damp(this.amp, .07, 4, dt); vy = 0; this.next -= dt; }
    else if (this.kind === 1) { this.tau += dt; const u = this.tau / this.T, s = sin(Math.PI * u), top = -.045 * L * this.size; if (u >= 1) { this.kind = 0; this.next = 2 + R() * 5; this.rl = (R() - .5) * 1.2; } else { this.y = lerp(-this.d, top, s * s); vy = (top + this.d) * Math.PI / this.T * sin(TAU * u) * .8; this.roll = damp(this.roll, this.rl * .3, 3, dt); this.arch = .13 * s * s * s; if (u > .36 && u - dt / this.T <= .36) ev = 'breath'; } }
    else { this.tau += dt; const x = this.tau, A = this.T, B = A + this.air, C = B + 1; if (x < A) { hermite(-this.d, 0, y0, this.up, A, x, HO); this.y = HO[0]; vy = HO[1]; this.arch = damp(this.arch, -.05, 6, dt); this.amp = .105; }
      else if (x < B) { const u = x - A; this.y = y0 + this.up * u - 4.905 * u * u; vy = this.up - 9.81 * u; this.arch = damp(this.arch, clamp(9.81 / (this.vl * this.vl) * .40, .05, .20), 7, dt); this.amp = damp(this.amp, .035, 8, dt); this.roll = this.spin * smooth(0, 1, u / this.air); if (u - dt <= 0) ev = 'out'; }
      else if (x < C) { hermite(y0, -this.up, -this.d, 0, 1, x - B, HO); this.y = HO[0]; vy = HO[1]; this.arch = damp(this.arch, -.03, 5, dt); this.amp = damp(this.amp, .1, 4, dt); this.roll = damp(this.roll, Math.round(this.roll / TAU) * TAU, 4, dt); if (x - B - dt <= 0) ev = 'in'; } else { this.kind = 0; this.roll = 0; this.next = 1.2 + R() * 6; } }
    this.vx = damp(this.vx, this.kind === 2 ? this.vl : this.want ?? 3.5, this.kind === 2 ? 5 : 1.4, dt); this.pitch = damp(this.pitch, atan2(vy, max(this.vx, 1.5)), 14, dt); this.ph = (this.ph + dt * TAU * (.55 + .36 * this.vx) * (this.kind === 2 && this.y > 0 ? .5 : 1)) % (TAU * 64); this.vy = vy; return ev;
  }
}
function breakWater(fx, d, ev, yaw, L, strong = 1) {
  const s = L * d.size, x = d.wx + sin(yaw) * s * .3, z = d.wz + cos(yaw) * s * .3, v = abs(d.vy);
  if (ev === 'out') { spray(fx, x, z, yaw, { n: 18 * strong, up: 1 + v * .5, along: d.vx * .55, r: .3, size: .26, life: .62, op: .75 }); foam(x - sin(yaw) * .3, z - cos(yaw) * .3, .95, .20, 1.9, yaw, .75); }
  else if (ev === 'in') { spray(fx, x, z, yaw, { n: 28 * strong, up: 1.3 + v * .55, along: d.vx * .35, r: .38, size: .34, life: .85, op: .85, wide: .8 }); const q = Math.random(); foam(x + sin(yaw) * .4, z + cos(yaw) * .4, .9 + .6 * q, .30 + .25 * q, 2.6 + 1.4 * q, yaw + (q - .5) * .4, .9); if (q > .5) foam(x - sin(yaw) * 1.2, z - cos(yaw) * 1.2, .7, .16, 2, yaw, .6); }
  else if (ev === 'breath') { spray(fx, x, z, yaw, { n: 6, up: 1.7, along: d.vx * .3, r: .1, size: .16, life: .7, op: .3, wide: .2 }); foam(d.wx - sin(yaw) * .5, d.wz - cos(yaw) * .5, 1.1, .16, 1.8, yaw, .5); }
}
const five = () => Array.from({ length: 5 }, () => new THREE.Vector3());
function mark5(p, x, y, z, yaw, pitch, L, wide = .15, high = .1) { const sx = sin(yaw), sz = cos(yaw), cp = cos(pitch), sp = sin(pitch); p[0].set(x + sx * L * .33 * cp, y + L * .33 * sp, z + sz * L * .33 * cp); p[1].set(x - sx * L * .54 * cp, y - L * .54 * sp, z - sz * L * .54 * cp); p[2].set(x + sz * L * wide, y, z - sx * L * wide); p[3].set(x - sz * L * wide, y, z + sx * L * wide); p[4].set(x, y + L * high, z); return p; }
const axis = (x, y, z) => { if (!V.cam) return 0; const dx = x - V.eye.x, dy = y - V.eye.y, dz = z - V.eye.z, l = hypot(dx, dy, dz); return (dx * V.dir.x + dy * V.dir.y + dz * V.dir.z) / l; }; // 1: dead centre of the picture

function item(ctx, id, x, z, o) { // the shared part: a group at the place, lazy building, warmed shaders
  const group = new THREE.Group(); group.position.set(x, 0, z); group.name = id; ctx.scene.add(group); group.visible = false; const it = { id, group, center: new THREE.Vector3(x, 0, z), reach: 2600, visible: 0, special: false, pts: five(), points() { return this.pts; }, ...o }; let state = 0, last = -99;
  it.update = (dt, t, env) => { look(ctx.camera, t); if (state < 2) { if (!state) { it.need.forEach(n => kit(n)); state = 1; } else if (it.need.every(n => K[n].kit.ready)) { it.build(); state = 2; if (ctx.view?.warm) { for (const c of group.children) c.visible = true; group.visible = true; ctx.view.warm(group); } } return; } if (t - last > 6) it.wake?.(t, env); last = t; it.visible = 1; it.swim(min(dt, .1), t, env); };
  return it;
}
function dolphinPod(ctx, R, site) {
  const n = [80, 130, 220][quality.level], L = K.common_dolphin.L, D = [], c = new THREE.Vector2(); let S, best = null, dirA = 0, hold = 0, noise = 0, gone = 0;
  for (let g = 0; D.length < n; g++) { const ga = (R() - .5) * 80, gb = (R() - .5) * 170, m = 5 + R() * 15 | 0; for (let i = 0; i < m && D.length < n; i++) for (let tr = 0; tr < 8; tr++) { const u = R() * TAU, q = sqrt(-2 * Math.log(R() + 1e-6)), a = ga + cos(u) * q * 6, b = gb + sin(u) * q * 7.5; if (D.some(o => abs(o.a - a) < 2.6 && abs(o.b - b) < 1.3)) continue; D.push(new Diver(R, a, b, R() < .13 ? .52 + R() * .2 : .84 + R() * .28)); break; } }
  const it = item(ctx, 'common_dolphin', site.x, site.z, { reach: 3600, size: 2.3, count: n, need: ['common_dolphin'], facing: o => o.set(sin(best?.yaw || dirA), 0, cos(best?.yaw || dirA)),
    build() { S = new School('common_dolphin', it.group, n, { shadows: false, near: [20, 36, 56][quality.level] }); it.wake(); },
    wake() { const h = ctx.flight.heading, a = -sin(h) * sin(site.yaw) - cos(h) * cos(site.yaw); dirA = site.yaw + (a < 0 ? Math.PI : 0); gone = -min(280, max(0, hypot(site.x - V.eye.x, site.z - V.eye.z) - 500) * .08); c.set(sin(dirA) * gone, cos(dirA) * gone); }, // they travel the way we fly, and are where they should be when we come past
    swim(dt, t) { const V0 = gone < 500 ? 3.6 : 1.5; gone += V0 * dt; const wob = (noise2(t * .05, site.x) - .5) * .25, yaw0 = dirA + wob, fx = sin(dirA), fz = cos(dirA); c.x += sin(yaw0) * V0 * dt; c.y += cos(yaw0) * V0 * dt; tokens = min(140, tokens + dt * 500); S.begin(); let bs = -9, bd = null; const near = V.cam ? hypot(it.group.position.x + c.x - V.eye.x, it.group.position.z + c.y - V.eye.z) : 0;
      for (const d of D) { const front = smooth(-20, 45, d.a), act = noise2(d.b * .035 + 9, t * .11 + d.a * .012); if (d.kind === 0 && d.next < 0) { const j = R(), lively = act * .75 + front * .3; if (j < lively * .85) { const big = R(); d.begin(2, R, big > .93 ? { up: 6 + R() * 1.4, vx: 4 + R(), spin: R() < .4 ? (R() < .5 ? 1 : -1) * (1.2 + R() * 1.2) : 0 } : { up: 3.1 + R() * 1.7, vx: 4.6 + R() * 1.3, spin: (R() - .5) * 1.1 }); } else d.begin(1, R); d.next = 9; }
        d.want = V0 + clamp((d.a0 - d.a) * .22, -1.3, 1.6); const ev = d.step(dt, R, L); d.a += (d.vx - V0) * dt; const side = (noise2(d.b0 + t * .12, d.a0) - .5) * .5; d.b += (side * V0 + (d.b0 - d.b) * .1) * dt; d.yaw = yaw0 + atan2(side * V0, d.vx) * .8;
        d.x = c.x + fx * d.a + fz * d.b; d.z = c.y + fz * d.a - fx * d.b; d.wx = it.group.position.x + d.x; d.wz = it.group.position.z + d.z; d.px = S.put(d.x, d.y, d.z, d.yaw, d.pitch, d.roll, d.size, d.ph, d.amp, d.arch, d.bri);
        if (d.px !== false) { if (ev && near < 2600) breakWater(ctx.fx, d, ev, d.yaw, L); if (d.kind === 2 && d.y > 0 && d.px > 40 && Math.random() < dt * 26) { const q = L * d.size * (.1 + .4 * Math.random()), o = Math.random(); ctx.fx.drop(d.wx - sin(d.yaw) * q, d.y - .1, d.wz - cos(d.yaw) * q, sin(d.yaw) * d.vx * .6 + o - .5, d.vy * .5 + o * .6, cos(d.yaw) * d.vx * .6 + .5 - o, .55, .04, .14, .7); } const s = axis(d.wx, d.y, d.wz) * 40 + (d.kind === 2 && d.y > -.25 ? .02 : 0) + (d.y > -.5 ? .01 : 0) + (d === best ? .008 : 0); if (s > bs) { bs = s; bd = d; } } }
      best = bd || best || D[0]; if (best.kind === 2 && best.y > -.2) hold = 1.5; hold -= dt; it.special = hold > 0; mark5(it.pts, best.wx, best.y, best.wz, best.yaw, best.pitch, L * best.size); it.center.set(it.group.position.x + c.x, 0, it.group.position.z + c.y); it.visible = 1; S.end();
      noise -= dt; if (noise < 0 && near < 1300) { noise = .8 + Math.random() * 2.2; ctx.sound(Math.random() < .3 ? 'dolphin' : 'splash', it.pts[0], .35 + .3 * Math.random()); } } });
  return it;
}

// ---------- humpback dolphins, shy, in the back of the surf ----------
function surfDolphins(ctx, R, site) {
  const n = 3 + (R() * 3 | 0), L = K.humpback_dolphin.L, D = Array.from({ length: n }, (_, i) => new Diver(R, (i - n / 2) * 2.4 + R(), (R() - .5) * 5, i === n - 1 && n > 3 ? .62 : .92 + R() * .14)); let S, best = D[0], p = { x: 0, z: 0, yaw: site.yaw }, mode = 0, clock = 6, shore = site.yaw + Math.PI / 2, home = 0, dir = 1;
  const it = item(ctx, 'humpback_dolphin', site.x, site.z, { reach: 2000, size: 2.5, count: n, need: ['humpback_dolphin'], facing: o => o.set(sin(best.yaw), 0, cos(best.yaw)),
    build() { S = new School('humpback_dolphin', it.group, n, { near: n }); },
    wake() { p.x = p.z = 0; mode = 0; clock = 5; dir = ctx.flight.outward ? 1 : -1; it.inland(); },
    inland() { const at = ctx.terrain.shoreAt, x = site.x + p.x, z = site.z + p.z, gx = at(x + 24, z) - at(x - 24, z), gz = at(x, z + 24) - at(x, z - 24); if (hypot(gx, gz) > 4) shore = atan2(gx, gz); },
    swim(dt, t) { const s = ctx.terrain.shoreAt(site.x + p.x, site.z + p.z), along = shore + Math.PI / 2 * dir, fine = s < -300 || s > 100 ? -80 : s; clock -= dt; const near = hypot(site.x + p.x - V.eye.x, site.z + p.z - V.eye.z) < 1500;
      let want = along, V0 = 1.4; if (mode === 0) { want = along + clamp((fine + site.out) / 40, -.8, .8) * -dir * -1; if (clock < 0) { it.inland(); mode = 1; clock = 7.5; D.forEach((d, i) => { d.b0 = (i - (n - 1) / 2) * 2.1; d.a0 = (i % 2) * 1.1; }); } } else if (mode === 1) { want = shore; V0 = clock > 6.2 ? 2.5 : 5.4; if (clock < 0 || fine > -48) { mode = 2; clock = 7; dir = -dir; D.forEach((d, i) => { d.a0 = (i - n / 2) * 2.4; d.b0 = (R() - .5) * 5; if (d.kind !== 2 && i < 3) d.begin(2, R, { up: 3.2 + R() * 1.2, vx: 4.2 }); }); } } else { want = shore + Math.PI - .5 * dir; V0 = 2.4; if (fine < -site.out - 8 || clock < -14) { mode = 0; clock = 13 + R() * 5; } }
      p.yaw += clamp(angleDelta(p.yaw, want), -1.1 * dt, 1.1 * dt); p.x += sin(p.yaw) * V0 * dt; p.z += cos(p.yaw) * V0 * dt; const fx = sin(p.yaw), fz = cos(p.yaw), surfing = mode === 1 && clock < 6; tokens = min(140, tokens + dt * 100); S.begin(); let bs = -9;
      D.forEach((d, i) => { if (d.kind === 0 && !surfing && mode !== 1 && d.next < 0) { d.begin(1, R); d.next = 8; } d.d = surfing ? .26 : mode === 1 ? .5 : .6 + i * .09; d.want = V0 + clamp((d.a0 - d.a) * .3, -.9, 1.2); const ev = d.step(dt, R, L); if (d.kind === 0) d.next = min(d.next, 7); d.a += (d.vx - V0) * dt; d.b += (d.b0 - d.b) * .5 * dt; d.yaw = p.yaw + (noise2(t * .3 + i * 9, i) - .5) * .3; d.x = p.x + fx * d.a + fz * d.b; d.z = p.z + fz * d.a - fx * d.b; d.wx = site.x + d.x; d.wz = site.z + d.z;
        const y = d.y + (surfing ? sin(t * 2.1 + i) * .07 : 0), px = S.put(d.x, y, d.z, d.yaw, d.pitch + (surfing ? -.12 : 0), d.roll, d.size, d.ph, d.amp * (surfing ? .5 : 1), d.arch, d.bri, site.bottom); if (px) { if (ev && near) breakWater(ctx.fx, d, ev, d.yaw, L); if (surfing && near && Math.random() < dt * 9) { spray(ctx.fx, d.wx + fx * .5, d.wz + fz * .5, d.yaw, { n: 5, up: 1.5, along: 3.4, r: .4, size: .24, life: .5, op: .5, wide: .9 }); } } const q = axis(d.wx, y, d.wz) * 40 + (y > -.4 ? .01 : 0) + (d === best ? .01 : 0); if (q > bs) { bs = q; best = d; } });
      if (surfing && near) { home += dt; if (home > .16) { home = 0; for (let k = -1.5; k < 2; k++) { const o = k * 2.9 + (Math.random() - .5) * 2, a = -2 - Math.random() * 1.2; foam(site.x + p.x + fx * a + fz * o, site.z + p.z + fz * a - fx * o, 1, 1.7, 1.5, p.yaw, .5); } } }
      it.special = surfing || mode === 2 && clock > 5.4; mark5(it.pts, best.wx, best.y, best.wz, best.yaw, best.pitch, L * best.size); it.center.set(site.x + p.x, 0, site.z + p.z); S.end(); } });
  return it;
}

// ---------- sharks ----------
class Cruiser { // something that steers: keeps its own heading, speed and depth
  constructor(R, x, z, yaw, size) { Object.assign(this, { x, z, yaw, w: 0, v: 1.2, y: -1.2, ty: -1.2, tv: 1.2, size, ph: R() * TAU, pitch: 0, roll: 0, bri: .9 + R() * .2, seed: R() * 99, amp: .1, state: 0, clock: R() * 20 }); }
  steer(dt, want, turn = .5) { this.w = damp(this.w, clamp(angleDelta(this.yaw, want) * 1.2, -turn, turn), 1.8, dt); this.yaw += this.w * dt; this.v = damp(this.v, this.tv, 1.5, dt); this.x += sin(this.yaw) * this.v * dt; this.z += cos(this.yaw) * this.v * dt; const y = this.y; this.y = damp(this.y, this.ty, .8, dt); this.pitch = damp(this.pitch, clamp((this.y - y) / max(dt, .001) / this.v, -.5, .5), 4, dt); }
  beat(dt, L) { const s = L * this.size, f = (this.v / s * 1.15 + .22); this.ph = (this.ph + dt * TAU * f) % (TAU * 64); this.amp = damp(this.amp, clamp(.085 + this.v * .012, .08, .14), 2, dt); this.roll = damp(this.roll, clamp(-this.w * .5, -.35, .35), 3, dt); }
  bend() { return clamp(this.w / max(this.v, .4) * .85, -.42, .42); }
}
function whalers(ctx, R, site) {
  const n = min(HOLES, site.n), L = K.bronze_whaler.L, A = Array.from({ length: n }, (_, i) => { const a = i / n * TAU + R() * .6, r = 9 + R() * 11, c = new Cruiser(R, cos(a) * r, sin(a) * r, -a, .78 + R() * .34); c.r = r; c.spin = R() < .8 ? 1 : -1; c.deep = -.62 - (i % 5) * .24; c.ty = c.y = c.deep; return c; }); let S, B, best = A[0], clock = 9, hunt = 0, wave = 0, noise = 0;
  const it = item(ctx, 'bronze_whaler', site.x, site.z, { reach: 2400, size: 2.6, count: n, need: ['bronze_whaler'], facing: o => o.set(sin(best.yaw), 0, cos(best.yaw)), build() { S = new School('bronze_whaler', it.group, n, { near: n }); B = shoal(it.group, site.R, min(1.6, site.bottom - .7), site.bottom); }, wake() { clock = 7 + R() * 4; hunt = 0; },
    swim(dt, t) { const near = it.center.distanceTo(V.eye) < 1500; clock -= dt; if (clock < 0) { clock = 21 + R() * 7; hunt = 6.5; wave++; let k = 0; for (let j = 0; j < n && k < 4; j++) { const c = A[(j * 3 + wave * 5) % n]; if (c.state === 0) { c.state = 1; c.clock = k++ * .75; c.side = (R() - .5) * 5; } } if (near) ctx.sound('splash', it.pts[0], .5); }
      hunt = max(0, hunt - dt); const bx = B.mesh.position.x = sin(t * .031 + site.x) * 5, bz = B.mesh.position.z = cos(t * .024 + site.x) * 5; B.u.uPanic.value = damp(B.u.uPanic.value, hunt > 0 ? 1 : 0, hunt > 0 ? 3 : .7, dt); B.update(dt); S.begin(); let bs = -9;
      A.forEach((c, i) => { const dx = c.x - bx, dz = c.z - bz, r = hypot(dx, dz) || 1, ang = atan2(dx, dz); let want, turn = .55;
        if (c.state === 1) { c.clock -= dt; want = atan2(bx + c.side - c.x, bz - c.side - c.z); turn = 2; c.tv = 2.6; if (c.clock < 0) { c.tv = 6; if (r < 5) { c.state = 2; c.clock = 1.7; c.out = c.yaw; } } }
        else if (c.state === 2) { want = c.out; c.clock -= dt; c.tv = 5; if (c.clock < 0) { c.state = 0; } }
        else { c.r = damp(c.r, 9.5 + 8 * noise2(t * .05, c.seed), .2, dt); want = ang + Math.PI / 2 * c.spin + clamp((r - c.r) * .16, -.9, 1.1) * c.spin + (noise2(t * .2, c.seed + 4) - .5) * .9; for (const o of A) if (o !== c) { const ox = o.x - c.x, oz = o.z - c.z, q = ox * ox + oz * oz; if (q < 7 && abs(o.y - c.y) < .5) want -= Math.sign(angleDelta(c.yaw, atan2(ox, oz)) || 1) * .5; } c.tv = 1.15 + .5 * noise2(t * .1, c.seed + 8); }
        c.ty = c.state === 1 ? -.75 : c.state === 0 && noise2(t * .06, c.seed + 20) > .70 ? -.13 * L * c.size + .06 : c.deep; c.steer(dt, want, turn); c.beat(dt, L); const px = S.put(c.x, c.y, c.z, c.yaw, c.pitch, c.roll, c.size, c.ph, c.amp, c.bend(), c.bri, site.bottom); B.hole(i, c.x, c.z, c.yaw, (c.state ? 3.1 : 1.9) * c.size);
        const wx = site.x + c.x, wz = site.z + c.z; if (px && near) { if (c.state && c.v > 3.5 && r < site.R * .8 && Math.random() < dt * 5) { spray(ctx.fx, wx + sin(c.yaw), wz + cos(c.yaw), c.yaw, { n: 7, up: 1.8, along: 2, r: 1.2, size: .16, life: .5, op: .4, wide: 1.4 }); foam(wx + (R() - .5) * 3, wz + (R() - .5) * 3, .7 + R() * .6, .4, 1.8, c.yaw, .45); } }
        const q = axis(wx, c.y, wz) * 40 + (c.state ? .012 : 0) + (c === best ? .01 : 0); if (q > bs) { bs = q; best = c; } });
      it.special = hunt > 0 && hunt < 6; mark5(it.pts, site.x + best.x, best.y, site.z + best.z, best.yaw, best.pitch, L * best.size); tokens = min(140, tokens + dt * 100); S.end(); } });
  return it;
}
function greatWhite(ctx, R, site) {
  const L = K.great_white_shark.L, c = new Cruiser(R, 10, 0, site.yaw, 1); c.ty = c.y = -.8; let S, mode = 0, clock = 0, wait = 1e9, tried = 0, vy = 0, fin = 12, roll = 0, sp = 0, vh = 0;
  const it = item(ctx, 'great_white_shark', site.x, site.z, { reach: 2400, size: 4.3, count: 1, need: ['great_white_shark'], facing: o => o.set(sin(c.yaw), 0, cos(c.yaw)), breach() { wait = 0; }, build() { S = new School('great_white_shark', it.group, 1, { near: 1 }); }, wake() { mode = 0; c.x = c.z = 0; c.y = -.8; tried = 0; wait = 1e9; },
    swim(dt, t) { const d = it.center.distanceTo(V.eye); if (d < 520 && !tried) { tried = 1; wait = 2 + R() * 4; } wait -= dt; clock -= dt; const wx = () => site.x + c.x, wz = () => site.z + c.z;
      if (mode < 1) { const r = hypot(c.x, c.z), back = atan2(-c.x, -c.z), want = c.yaw + (noise2(t * .07, 5) - .5) * 1.4 + angleDelta(c.yaw, back) * smooth(12, 28, r); fin -= dt; if (fin < -11) fin = 12 + R() * 14; c.tv = 1.7; c.ty = fin < 0 ? -.42 : -.7 - .35 * noise2(t * .05, 2); c.steer(dt, want, .28); c.beat(dt, L); if (wait < 0) { mode = 1; clock = 2.4; wait = 1e9; } }
      else if (mode === 1) { c.ty = -5; c.tv = 2.6; { const a = atan2(wx() - V.eye.x, wz() - V.eye.z), l = a + Math.PI / 2, q = a - Math.PI / 2; c.steer(dt, V.cam ? (abs(angleDelta(c.yaw, l)) < abs(angleDelta(c.yaw, q)) ? l : q) : c.yaw, 1); } c.beat(dt, L); if (clock < 0) { mode = 2; clock = .8; vy = 8.4; vh = 3.1; roll = (R() < .5 ? 1 : -1) * (1.1 + R() * .7); c.y0 = c.y; } } // it fades away under you, and then
      else if (mode === 2) { const u = 1 - clock / .8; hermite(c.y0, 1, -1.2, vy, .8, max(0, u * .8), HO); c.y = HO[0]; c.v = damp(c.v, vh, 4, dt); c.pitch = damp(c.pitch, 1.15, 5, dt); c.ph += dt * TAU * 3.2; c.amp = .13; c.x += sin(c.yaw) * c.v * dt; c.z += cos(c.yaw) * c.v * dt; if (clock < 0) { mode = 3; clock = 0; c.y = -1.2; const x = wx(), z = wz(); crash(ctx.fx, x, z, c.yaw, 1.1, 2.4, .7); ctx.sound('bigsplash', it.pts[0], .9); } }
      else if (mode === 3) { vy -= 9.81 * dt; c.y += vy * dt; c.x += sin(c.yaw) * vh * dt; c.z += cos(c.yaw) * vh * dt; const u = clamp(-clock / 1.6); c.pitch = lerp(1.15, -.45, smooth(.25, 1, u)); c.roll = roll * smooth(.1, .9, u); c.amp = damp(c.amp, .07, 3, dt); c.ph += dt * TAU * 1.6; c.w = .8 * sin(u * 5) * Math.sign(roll); if (Math.random() < dt * 40 && c.y < 2.4) spray(ctx.fx, wx() - sin(c.yaw), wz() - cos(c.yaw), c.yaw, { n: 6, up: 5, along: 2, r: .8, size: .3, life: .8, op: .5, wide: 1 });
        if (vy < 0 && c.y < -.1) { mode = 4; clock = 2.6; const x = wx() + sin(c.yaw), z = wz() + cos(c.yaw); crash(ctx.fx, x, z, c.yaw, 1.9, 3.8, 1.1); ctx.sound('bigsplash', it.pts[0], 1); c.v = 2.4; wait = 20 + R() * 14; } }
      else { c.y += (clock > 2.1 ? -2.2 : 0) * dt; c.ty = -1.8; c.tv = 1.7; c.steer(dt, c.yaw, .2); c.pitch *= 1 - 2 * dt; c.beat(dt, L); if (clock < 0) mode = 0; }
      S.begin(); S.put(c.x, c.y, c.z, c.yaw, c.pitch, c.roll, 1, c.ph, c.amp, c.bend(), 1, site.bottom); S.end(); it.special = mode === 3 || mode === 4 && clock > 1.2; it.visible = c.y < -4 ? .3 : 1; mark5(it.pts, wx(), c.y, wz(), c.yaw, c.pitch, L); it.center.set(wx(), 0, wz()); tokens = min(140, tokens + dt * 120); } });
  return it;
}

// ---------- sunfish: a pale moon lying on the sea ----------
function sunfish(ctx, R, site) {
  const c = new Cruiser(R, 0, 0, R() * TAU, 1.3 + R() * .2), L = K.ocean_sunfish.L; let S, clock = 0, bask = 1, k = 1, flap = 0;
  const it = item(ctx, 'ocean_sunfish', site.x, site.z, { reach: 1800, size: 2, count: 1, need: ['ocean_sunfish'], facing: o => o.set(sin(c.yaw), 0, cos(c.yaw)), build() { S = new School('ocean_sunfish', it.group, 1, { near: 1, shadows: false }); }, wake() { bask = k = 1; clock = 60; tokens = 60; },
    swim(dt, t) { clock -= dt; if (clock < 0) { bask = 1 - bask; clock = bask ? 34 + R() * 8 : 9; } k = damp(k, bask, .9, dt); c.yaw += (noise2(t * .05, c.seed) - .4) * .16 * dt * 3; c.v = lerp(.5, .12, k); c.x += sin(c.yaw) * c.v * dt; c.z += cos(c.yaw) * c.v * dt; const swell = sin(t * .9) * .05, y = lerp(-.62, -.05, smooth(0, 1, k)) + swell * k, slap = Math.pow(max(0, sin(t * 1.25 + 1.7 * sin(t * .37))), 3);
      flap += dt * TAU * lerp(.5, .33, k); S.begin(); S.put(c.x, y, c.z, c.yaw, .05 * sin(t * .5) * (1 - k), k * 1.5 + sin(t * .7) * .07, c.size, flap, lerp(.35, .28 + .5 * slap, k), 0, 1.05); S.end(); it.special = k > .75; const w = site.x + c.x, z = site.z + c.z, sx = sin(c.yaw), sz = cos(c.yaw), l = L * c.size; it.pts[0].set(w + sx * l * .4, y, z + sz * l * .4); it.pts[1].set(w - sx * l * .5, y, z - sz * l * .5); const f = l * .62 * smooth(0, 1, k), up = l * .62 * (1 - k); it.pts[2].set(w + sz * f, y + up, z - sx * f); it.pts[3].set(w - sz * f, y - up * .2, z + sx * f); it.pts[4].set(w, y, z); it.center.set(w, 0, z); it.visible = 1; if (slap > .9 && k > .8 && Math.random() < dt * 5) { const a = l * .55 * (Math.random() < .5 ? 1 : -1); foam(w + sz * a, z - sx * a, .42, .22, 1.6, c.yaw + Math.random(), .5); spray(ctx.fx, w + sz * a, z - sx * a, c.yaw, { n: 5, up: 1.1, along: .3, r: .2, size: .1, life: .5, op: .5, wide: .5 }); } } });
  return it;
}

// ---------- the stingrays of Struisbaai harbour ----------
function stingrays(ctx, R, site) {
  const n = site.n, L = K.short_tail_stingray.L, A = Array.from({ length: n }, (_, i) => { const c = new Cruiser(R, (R() - .5) * site.r * 1.4, (R() - .5) * site.r * 1.4, R() * TAU, i ? .66 + R() * .42 : 1.18); c.deep = -site.bottom + .22; c.y = c.ty = c.deep; c.clock = R() * 12; return c; }); let S, best = A[0];
  const it = item(ctx, 'short_tail_stingray', site.x, site.z, { reach: 1600, size: 2.2, count: n, title: site.title, need: ['short_tail_stingray'], facing: o => o.set(sin(best.yaw), 0, cos(best.yaw)), build() { S = new School('short_tail_stingray', it.group, n, { near: n }); },
    swim(dt, t) { S.begin(); let bs = -9; A.forEach((c, i) => { c.clock -= dt; if (c.clock < 0) { c.state = 1 - c.state; c.clock = c.state ? 6 + R() * 5 : 17 + R() * 12; } const go = c.state && i ? 0 : 1, r = hypot(c.x, c.z), want = c.yaw + (noise2(t * .13, c.seed) - .5) * 2 + angleDelta(c.yaw, atan2(-c.x, -c.z)) * smooth(site.r * .6, site.r, r); c.tv = go ? .75 + .35 * noise2(t * .1, c.seed + 3) : .02; c.ty = go ? c.deep + (site.bottom - .75) * (.25 + .7 * noise2(t * .07, c.seed + 7)) : -site.bottom + .12; c.steer(dt, go ? want : c.yaw, .5); c.v = max(c.v, .02);
        c.ph = (c.ph + dt * TAU * (.12 + .5 * c.v)) % (TAU * 64); c.amp = damp(c.amp, go ? .105 + .03 * sin(t * .4 + c.seed) : .02, 1.2, dt); c.roll = damp(c.roll, clamp(-c.w * .5, -.3, .3), 2, dt); S.put(c.x, c.y, c.z, c.yaw, clamp(c.pitch, -.2, .2), c.roll, c.size, c.ph, c.amp, 0, c.bri, site.bottom); const q = axis(site.x + c.x, c.y, site.z + c.z) * 40 + go * .004 + (c === best ? .008 : 0); if (q > bs) { bs = q; best = c; } });
      it.special = best.v > .4 && best.y > -site.bottom + .3; mark5(it.pts, site.x + best.x, best.y, site.z + best.z, best.yaw, 0, L * best.size, .5, .03); S.end(); } });
  return it;
}

// ---------- where they are ----------  measured against the coast itself (metres to the waterline), so that they do not depend on the exact line flown
const SITES = {
  dolphins: [{ x: -58163, z: -17970, yaw: .07 }, { x: -18574, z: -343, yaw: 1.34 }, { x: 10779, z: 34700, yaw: .77 }, { x: 37870, z: 39323, yaw: .75 }],
  surf: [{ x: -9751, z: 9995, yaw: .32, out: 85, bottom: 2.6 }, { x: 53134, z: 37924, yaw: 2.86, out: 85, bottom: 2.6 }],
  whalers: [{ x: -12421, z: 4711, n: 9, R: 11, bottom: 3.4 }, { x: 1769, z: 27158, n: 7, R: 9, bottom: 3.2 }, { x: 54317, z: 35835, n: 12, R: 12, bottom: 3.4 }, { x: 64731, z: 29466, n: 8, R: 10, bottom: 3.2 }],
  white: [{ x: -9370, z: 11429, yaw: .23, bottom: 4 }, { x: 21251, z: 37645, yaw: 1.54, bottom: 3.8 }],
  sunfish: [{ x: -51589, z: -5378 }, { x: -26263, z: 1687 }, { x: 31406, z: 38191 }],
  rays: [{ x: 53857, z: 41254, n: 5, r: 24, bottom: 1.9, title: 'Short-tail stingrays of Struisbaai' }, { x: 53190, z: 40756, n: 6, r: 13, bottom: 1.5, title: 'Short-tail stingrays off Struisbaai beach' }, { x: 52912, z: 39826, n: 5, r: 12, bottom: 1.5, title: 'Short-tail stingrays off Struisbaai beach' }],
};
export const BAITBALLS = [{ x: -60400, z: -8260, R: 14 }, { x: -12510, z: 18410, R: 12 }, { x: 26980, z: 38200, R: 13 }, { x: 44180, z: 43660, R: 16 }]; // shoals under the open sea: birds.js sends its gannets to these places, so keep the two in step

export async function create(ctx) {
  makeFroth(ctx.scene); const R = ctx.rng, seed = () => makeRng(R() * 1e9 | 0), items = [...SITES.dolphins.map(s => dolphinPod(ctx, seed(), s)), ...SITES.surf.map(s => surfDolphins(ctx, seed(), s)), ...SITES.whalers.map(s => whalers(ctx, seed(), s)), ...SITES.white.map(s => greatWhite(ctx, seed(), s)), ...SITES.sunfish.map(s => sunfish(ctx, seed(), s)), ...SITES.rays.map(s => stingrays(ctx, seed(), s))];
  const bait = BAITBALLS.map(b => ({ ...b, g: null, s: null, next: 3 }));
  const said = {}, LINES = { common_dolphin: [1500, 'Common dolphins, hundreds of them! Look for the white water.'], bronze_whaler: [900, 'See that dark patch over the sand? That is a shoal, and those are bronze whalers going round it.'], great_white_shark: [900, 'Hau. That big grey one, all by herself. That is no bronze whaler. They have been scarce here for years.'], humpback_dolphin: [800, 'Close behind the breakers, humpback dolphins. Probably fewer than five hundred left in the whole country.'], ocean_sunfish: [650, 'Something pale and round, lying flat on the water. A sunfish, having a lie-down.'], short_tail_stingray: [850, 'Look down into the harbour. The stingrays are in.'] };
  let quiet = 0; const hear = dt => { quiet -= dt; if (quiet > 0) return; for (const i of items) if (!said[i.id] && i.visible > .5 && i.dist < LINES[i.id][0] && ctx.flight.warp < .2) { said[i.id] = 1; quiet = 12; ctx.say(LINES[i.id][1]); return; } };
  return { items, BAITBALLS, update(dt, t) { look(ctx.camera, t); run(); froth.update(); hear(dt);
    for (const b of bait) { const d = hypot(b.x - V.eye.x, b.z - V.eye.z), on = d < 2200; if (on && !b.g) { b.g = new THREE.Group(); b.g.position.set(b.x, 0, b.z); ctx.scene.add(b.g); b.s = shoal(b.g, b.R, 1.3, 0); ctx.view.warm?.(b.g); } if (!b.g) continue; b.g.visible = on; if (!on) continue;
      b.next -= dt; b.s.mesh.position.set(sin(t * .02) * 9, -1.3, cos(t * .017) * 9); b.s.u.uPanic.value = damp(b.s.u.uPanic.value, b.next < 0 ? 1 : .1, 2, dt); b.s.update(dt); if (b.next < -4) b.next = 9 + Math.random() * 9; tokens = min(140, tokens + dt * 60); if (b.next < 0 && d < 1500 && Math.random() < dt * 14) { const a = Math.random() * TAU, r = sqrt(Math.random()) * b.R * .5, x = b.x + b.s.mesh.position.x + cos(a) * r, z = b.z + b.s.mesh.position.z + sin(a) * r; spray(ctx.fx, x, z, a, { n: 7, up: 1.6, along: .6, r: .9, size: .16, life: .5, op: .55, wide: .8 }); foam(x, z, .9, .7, 1.9, a, .6); } } } };
}

// ---------- for the studio ----------
export function buildModel(name, { fx, rng }) {
  const k = K[name]; kit(name, true); const group = new THREE.Group(); makeFroth(group); const S = new School(name, group, 1, { near: 1, shadows: true }), R = rng, L = k.L; let act = 'idle', d = new Diver(R, 0, 0, 1), c = new Cruiser(R, 0, 0, 0, 1); d.next = 1e9;
  return { group, setAction(a) { act = a; }, update(dt, t) { look(null, t); froth.update(); const s = U.uSunDir.value; V.sun.set(-s.x, -s.z).multiplyScalar(.9); S.begin();
    if (act === 'show') S.put(0, 1.2, 0, 0, 0, 0, 1, 0, 0, 0, 1, 0); else if (act === 'swimair') S.put(0, 1.2, 0, 0, 0, 0, 1, t * 5, .1, 0, 1, 0); else if (act === 'lo') { S.hi.geometry = Object.assign(S.q.lo.clone()); S.hi.geometry.setAttribute('aSw', S.hi.sw); S.put(0, 1.2, 0, 0, 0, 0, 1, 0, 0, 0, 1, 0); }
    else if (k.mode === 0) { d.want = 3; if (d.kind === 0) { d.begin(act === 'roll' ? 1 : 2, R, { up: 4.4, vx: 4.6 }); d.next = 1e9; } const ev = d.step(dt, R, L); d.wx = d.wz = 0; if (ev) breakWater(fx, d, ev, 0, L); S.put(0, d.y, 0, 0, d.pitch, d.roll, 1, d.ph, d.amp, d.arch, 1, 0); }
    else if (k.mode === 2) S.put(0, act === 'bask' ? -.05 : -.5, 0, 0, 0, act === 'bask' ? 1.5 : 0, 1, t * 3, .4, 0, 1, 0); else { c.v = 1.2; c.w = act === 'turn' ? .3 : 0; c.beat(dt, L); S.put(0, act === 'fin' ? -.42 : -1.1, 0, 0, 0, c.roll, 1, c.ph, .1, c.bend(), 1, 3); } S.end(); } };
}
