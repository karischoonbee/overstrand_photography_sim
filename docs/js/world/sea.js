// The sea as a function: five layers of one baked wave tile, at sizes from a long swell to a hand's breadth.
// Everything that touches water (the surface itself, animals under it, boats' wakes) calls the same GLSL, so it all moves together.
import * as THREE from 'three';
import { U, rng, clamp } from '../shared.js';

// wave length of each tile (metres), turn (radians), drift speed (m/s), and the direction it runs
export const LAYERS = [[410, .35, 9.5], [131, -.5, 6.2], [37, .95, 3.4], [9.7, -1.2, 1.7], [2.6, .2, .8]];
const N = 256;
let tile = null, grain = null;

// a seamless patch of wind sea: sums of sines that all fit the tile a whole number of times. rg = slope, b = height, a = how pinched the crest is
export function waveTile() {
  if (tile) return tile;
  const r = rng(77), h = new Float32Array(N * N), sx = new Float32Array(N * N), sy = new Float32Array(N * N), tab = new Float32Array(N), tac = new Float32Array(N);
  for (let i = 0; i < N; i++) { tab[i] = Math.sin(i / N * Math.PI * 2); tac[i] = Math.cos(i / N * Math.PI * 2); }
  for (let w = 0; w < 90; w++) {
    const k = 2 + Math.pow(r(), 1.7) * 42, a = (r() + r() - 1) * 1.25, kx = Math.round(Math.cos(a) * k), ky = Math.round(Math.sin(a) * k), K = Math.hypot(kx, ky); if (!K) continue;
    const amp = Math.pow(K, -1.55) * (.6 + r() * .8), ph = r() * N | 0;
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { const j = (kx * x + ky * y + ph) & (N - 1), i = y * N + x, s = tab[j], c = tac[j]; h[i] += amp * s; sx[i] += amp * kx * c; sy[i] += amp * ky * c; }
  }
  let ss = 0, hh = 0; for (let i = 0; i < N * N; i++) { ss += sx[i] ** 2 + sy[i] ** 2; hh += h[i] ** 2; } ss = Math.sqrt(ss / N / N / 2); hh = Math.sqrt(hh / N / N);
  const c4 = new Float32Array(N * N * 4), T = N * 2;
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { const i = y * N + x, H = h[i] / hh, dx = sx[(y * N) + ((x + 1) & 255)] - sx[(y * N) + ((x - 1) & 255)], dy = sy[((y + 1) & 255) * N + x] - sy[((y - 1) & 255) * N + x];
    c4[i * 4] = .5 + sx[i] / ss / 7; c4[i * 4 + 1] = .5 + sy[i] / ss / 7; c4[i * 4 + 2] = .5 + H / 7; c4[i * 4 + 3] = clamp(.5 - (dx + dy) / ss * .55); }
  // Twice as fine, with a filter that follows the sines, and in floats: the graphics card draws straight lines between texels, and the long lens and the glitter of the sun show every kink as a weave
  const up = (src, w, hgt, along) => { const W = along ? w * 2 : w, Hh = along ? hgt : hgt * 2, o = new Float32Array(W * Hh * 4), F = [.6121, -.1465, .0405, -.0061], m = (along ? w : hgt) - 1;
    for (let y = 0; y < hgt; y++) for (let x = 0; x < w; x++) for (let c = 0; c < 4; c++) { const at = along ? k => src[(y * w + ((x + k) & m)) * 4 + c] : k => src[(((y + k) & m) * w + x) * 4 + c], i = along ? (y * W + x * 2) * 4 + c : (y * 2 * W + x) * 4 + c; o[i] = at(0); o[i + (along ? 4 : W * 4)] = F[0] * (at(0) + at(1)) + F[1] * (at(-1) + at(2)) + F[2] * (at(-2) + at(3)) + F[3] * (at(-3) + at(4)); } return o; };
  let f = up(up(c4, N, N, true), T, N, false); const half = a => { const o = new Uint16Array(a.length), v = new Float32Array(1), u = new Uint32Array(v.buffer); for (let i = 0; i < a.length; i++) { v[0] = a[i]; const b = u[0], e = (b >> 23 & 255) - 112; o[i] = e <= 0 ? 0 : (b >> 16 & 0x8000) | e << 10 | b >> 13 & 1023; } return o; }, mips = [];
  for (let n = T; ; n >>= 1) { mips.push({ data: half(f), width: n, height: n }); if (n === 1) break; const m = n >> 1, o = new Float32Array(m * m * 4); for (let y = 0; y < m; y++) for (let x = 0; x < m; x++) for (let c = 0; c < 4; c++) { const i = (y * 2 * n + x * 2) * 4 + c; o[(y * m + x) * 4 + c] = (f[i] + f[i + 4] + f[i + n * 4] + f[i + n * 4 + 4]) / 4; } f = o; }
  tile = new THREE.DataTexture(mips[0].data, T, T, THREE.RGBAFormat, THREE.HalfFloatType); tile.mipmaps = mips; tile.wrapS = tile.wrapT = THREE.RepeatWrapping; tile.minFilter = THREE.LinearMipmapLinearFilter; tile.magFilter = THREE.LinearFilter; tile.generateMipmaps = false; tile.anisotropy = 4; tile.needsUpdate = true; return tile;
}
// seamless noise for foam, rock and sand: r soft fbm, g cells (lace of foam), b fine grain, a ridges
export function grainTile() {
  if (grain) return grain;
  const r = rng(5), G = {}, lat = n => G[n] ??= Float32Array.from({ length: n * n }, r), vn = (x, y, n) => { const g = lat(n), xi = Math.floor(x * n), yi = Math.floor(y * n), fx = x * n - xi, fy = y * n - yi, u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy), at = (a, b) => g[((b % n + n) % n) * n + (a % n + n) % n]; return (at(xi, yi) * (1 - u) + at(xi + 1, yi) * u) * (1 - v) + (at(xi, yi + 1) * (1 - u) + at(xi + 1, yi + 1) * u) * v; };
  // foam: films of bubbles of every size, stretched and torn. Cell walls at three scales, bent hard by noise, some thick, some gone
  const cells = C => { const pts = Array.from({ length: C * C }, () => [r(), r()]); return (u, v) => { const px = (u - Math.floor(u)) * C, py = (v - Math.floor(v)) * C, cx = Math.floor(px), cy = Math.floor(py); let d1 = 9, d2 = 9; for (let b = -1; b < 2; b++) for (let c = -1; c < 2; c++) { const p = pts[((cy + b + C) % C) * C + (cx + c + C) % C], q = Math.hypot(cx + c + p[0] - px, cy + b + p[1] - py); if (q < d1) { d2 = d1; d1 = q; } else if (q < d2) d2 = q; } return d2 - d1; }; }, c1 = cells(7), c2 = cells(17), c3 = cells(39), d = new Uint8Array(N * N * 4), wv = (u, v, n) => vn(((u % 1) + 1) % 1, ((v % 1) + 1) % 1, n) - .5;
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const u = x / N, v = y / N, i = (y * N + x) * 4; let f = 0, a = .5, n = 4, ri = 0; for (let o = 0; o < 5; o++) { const s = vn(u, v, n); f += a * s; ri += a * (1 - Math.abs(2 * vn(v, u, n + 1) - 1)); a *= .5; n *= 2; }
    const wu = wv(u, v, 5) * .22 + wv(u, v, 13) * .11 + wv(u, v, 37) * .035, wv2 = wv(v, u, 6) * .22 + wv(v, u, 11) * .11 + wv(v, u, 41) * .035, thick = .35 + 1.5 * vn(u, v, 8), thin = .3 + 1.4 * vn(v, u, 19);
    const w1 = Math.max(0, 1 - c1(u + wu, v + wv2) * 3.2 / thick), w2 = Math.max(0, 1 - c2(u + wu * .6, v + wv2 * .6) * 2.4 / thin), w3 = Math.max(0, 1 - c3(u + wu * .3, v + wv2 * .3) * 1.9), film = Math.max(0, vn(u, v, 10) * .7 + vn(v, u, 27) * .5 - .42) * 1.3;
    d[i] = f * 262; d[i + 1] = 255 * Math.min(1, Math.max(w1 * .85, w2 * .75 * (.3 + film), w3 * film) * .8 + film * .45); d[i + 2] = 255 * (r() * .6 + vn(u, v, 128) * .4); d[i + 3] = Math.min(255, ri * 262);
  }
  grain = new THREE.DataTexture(d, N, N); grain.wrapS = grain.wrapT = THREE.RepeatWrapping; grain.minFilter = THREE.LinearMipmapLinearFilter; grain.magFilter = THREE.LinearFilter; grain.generateMipmaps = true; grain.anisotropy = 4; grain.needsUpdate = true; return grain;
}
// once a frame: where each layer has drifted to, relative to the anchor, in tile units (kept in 0..1 so that floats stay exact)
export function driftWaves(t, camera) {
  const a = U.uAnchor.value.set(Math.round(camera.position.x / 64) * 64, 0, Math.round(camera.position.z / 64) * 64), base = Math.atan2(U.uWind.value.y, U.uWind.value.x);
  LAYERS.forEach(([L, turn, v], i) => { const c = Math.cos(base + turn), s = Math.sin(base + turn), x = (a.x * c + a.z * s - v * t) / L, y = (-a.x * s + a.z * c) / L; U.uWaveOff.value[i].set(x - Math.floor(x), y - Math.floor(y)); });
}
export const seaUniforms = () => ({ tWave: { value: waveTile() }, tGrain: { value: grainTile() }, uWaveOff: U.uWaveOff, uAnchor: U.uAnchor, uOrg: U.uAnchor, uWind: U.uWind, uTime: U.uTime, uSunDir: U.uSunDir, uSunColor: U.uSunColor, uSkyColor: U.uSkyColor, uZen: U.uZen, uMid: U.uMid, uPixel: U.uPixel, uSwell: U.uSwell });

// needs FOG_GLSL in scope for the horizon colour. `p` is world xz minus uAnchor.xz
export const SEA_GLSL = /* glsl */`
uniform sampler2D tWave, tGrain; uniform vec2 uWaveOff[5]; uniform vec3 uWind, uSunDir, uSunColor, uSkyColor, uZen, uMid; uniform float uTime, uPixel, uSwell; uniform vec3 uOrg;
vec2 org(float L) { return fract(uOrg.xz / L); }                         // where the anchor lies in a tile of L metres: with it noise stays put when the anchor moves
struct Sea { vec2 slope; vec2 broad; vec2 fine; float h; float pinch; float var; };         // slope of the surface, height -3..3, crest sharpness 0..1, slope variance lost below a pixel
vec4 seaLayer(vec2 p, float L, float turn, int i, vec2 dx, vec2 dy) {
  float b = atan(uWind.y, uWind.x) + turn, c = cos(b), s = sin(b); mat2 R = mat2(c, -s, s, c); vec2 off = i == 0 ? uWaveOff[0] : i == 1 ? uWaveOff[1] : i == 2 ? uWaveOff[2] : i == 3 ? uWaveOff[3] : uWaveOff[4];
  vec4 t = textureGrad(tWave, R * p / L + off, R * dx / L, R * dy / L) - .5; return vec4(t.xy * R, t.z, t.w) * 7.;   // t.xy * R turns the slope back into world axes
}
// expo: 0 a sheltered lagoon, 1 the open ocean
vec4 grain3(vec2 u) { ivec2 n = textureSize(tGrain, 3); vec2 q = fract(u) * vec2(n) - .5, i = floor(q), f = q - i; ivec2 a = (ivec2(i) + n) % n, b = (a + 1) % n; return mix(mix(texelFetch(tGrain, a, 3), texelFetch(tGrain, ivec2(b.x, a.y), 3), f.x), mix(texelFetch(tGrain, ivec2(a.x, b.y), 3), texelFetch(tGrain, b, 3), f.x), f.y); } // blended in full precision: the graphics card's own 256 steps show as cracks at 1200 mm
Sea seaGrad(vec2 p, float expo, vec2 dx, vec2 dy) {
  float px = max(length(dx), length(dy)), flat_ = smoothstep(1.5, 25., px), k = mix(.22, 1., expo) * uSwell, w = .6 + .8 * uWind.z;
  vec2 p0 = p; { vec2 h = vec2(grain3(p / 2900. + org(2900.)).r, grain3(p / 1900. + org(1900.) + .6).a) - .5; p += h * 150.; k *= mix(clamp(1. + h.x * 2.2, .5, 1.6), 1., flat_); } // the trains bend and swell and die down, so that from high up no pattern repeats
  float gust = .65 + .7 * textureGrad(tGrain, p / 2300. + org(2300.) + uTime * .0006, dx / 2300., dy / 2300.).r; gust = mix(gust, 1., flat_ * .75);   // cat's paws: patches of rough and smooth. Seen flat they would pile up into bands, so far away they fade
  vec4 g = vec4(.030 * k, .045 * k, .062 * w * gust * mix(.5, 1., expo), .066 * w * gust * mix(.7, 1., expo));
  float q1 = textureLod(tGrain, p / 173. + org(173.), 2.5).r, q2 = textureLod(tGrain, p / 97. + org(97.) + .37, 2.5).r, q3 = textureGrad(tGrain, p / 23. + org(23.) + .11, dx / 23., dy / 23.).r; // no wave train is even: patches where each size of wave is strong or missing, so that the tiles never show
  vec2 ps = p + (vec2(q1, q2) - .5) * 9. + (vec2(q3, q2 + q1 - q3) - .5) * 2.6;
  vec4 a = seaLayer(p, ${LAYERS[0][0]}., ${LAYERS[0][1]}, 0, dx, dy), b = seaLayer(p, ${LAYERS[1][0]}., ${LAYERS[1][1]}, 1, dx, dy), c = seaLayer(ps, ${LAYERS[2][0]}., ${LAYERS[2][1]}, 2, dx, dy), d = seaLayer(ps, ${LAYERS[3][0]}, ${LAYERS[3][1]}, 3, dx, dy), e = seaLayer(ps + (vec2(q2, q3) - .5) * 1.4, ${LAYERS[4][0]}, ${LAYERS[4][1]}, 4, dx, dy);
  a.xy *= 1. - .7 * flat_; b.xy *= 1. - .6 * flat_; c *= .35 + 1.3 * smoothstep(.3, .7, q1); d *= .2 + 1.6 * smoothstep(.32, .68, q2); e *= .2 + 1.6 * smoothstep(.32, .68, mix(q3, q1, .4));
  float mp = sqrt(length(dx) * length(dy)); vec3 seen = 1. - smoothstep(vec3(.22, .07, .09), vec3(.62, .20, .26), vec3(mp)); d *= seen.x; e *= seen.y;   // a small tile seen from far keeps only its longest waves, and those would weave a cloth: let it go before that
  Sea s; float g5 = g.w * .8, g6 = .028 * sqrt(w * gust) * mix(.6, 1., expo), l6 = smoothstep(.02, .35, max(px * .35, min(length(dx), length(dy))) / 1.28 * 6.); vec2 f = vec2(0.);   // a hand's breadth: cat's-paw ripples, only for the long lens. The turn is 3:4:5 and the tile 128 cm, so it fits the 64 m steps of the anchor
  s.fine = vec2(0.); if (l6 < 1.) { mat2 Q = mat2(.8, -.6, .6, .8); vec2 r = p + (vec2(q3, q2) - .5) * 1.3; s.fine = ((textureGrad(tWave, Q * r / 3.2 + vec2(-fract(uTime * .22), 0.), Q * dx / 3.2, Q * dy / 3.2).xy - .5) * 7.) * Q * .045 * seen.z * sqrt(w * gust) * mix(.6, 1., expo) * (.35 + 1.3 * smoothstep(.3, .7, q2)); mat2 R = mat2(.6, .8, -.8, .6); f = ((textureGrad(tWave, R * p / 1.28 + vec2(-fract(uTime * .4), 0.), R * dx / 1.28, R * dy / 1.28).xy - .5) * 7.) * R * g6 * (.45 + 1.1 * smoothstep(.3, .7, q3)); }
  s.broad = a.xy * g.x + b.xy * g.y + c.xy * g.z * .8 + d.xy * g.w * .25; s.slope = a.xy * g.x + b.xy * g.y + c.xy * g.z + d.xy * g.w + e.xy * g5 + f + s.fine; s.fine += e.xy * g5 * .7 + f; s.h = a.z * .45 + b.z * .35 + c.z * .2; s.pinch = clamp(.5 + (b.w * .3 + c.w * .4 + d.w * .3) * .45, 0., 1.);
  vec4 lost = smoothstep(vec4(.02), vec4(.35), px / vec4(${LAYERS[1][0]}., ${LAYERS[2][0]}., ${LAYERS[3][0]}, ${LAYERS[4][0]}) * 6.); // how much of each layer the mip levels have averaged away
  lost.zw = max(lost.zw, 1. - seen.xy); s.var = .00016 + dot(lost, vec4(g.y * g.y, g.z * g.z, g.w * g.w, g5 * g5)) * 1.1 + l6 * g6 * g6 * 1.1; return s;
}
Sea sea(vec2 p, float expo) { return seaGrad(p, expo, dFdx(p), dFdy(p)); }
vec3 skyAt(vec3 d, vec4 F[6]) { float y = max(d.y, 0.); vec3 c = mix(hazeColor(normalize(vec3(d.x, .02, d.z)), F), uMid, 1. - exp(-y * 6.5)); return mix(c, uZen, 1. - exp(-y * 1.7)); }
// light on water of a given body colour. V points to the eye. shade: 0 in shadow .. 1 in sun
vec3 seaLight(vec3 body, Sea s, vec3 V, float shade, vec4 F[6]) {
  float lean = dot(s.slope, V.xz), most = .34 * V.y + .02; vec2 sl = s.slope - V.xz / max(dot(V.xz, V.xz), .01) * (lean > 0. ? lean - lean / sqrt(1. + lean * lean / (most * most)) : 0.);   // the far side of a wave hides itself: no facet is seen from behind
  vec3 n = normalize(vec3(-sl.x, 1., -sl.y)); float nv = max(dot(n, V), .02), rough = sqrt(s.var);
  float fr = .02 + .98 * pow(1. - nv, 5.) / (1. + 22. * rough * (1. - nv));          // rough seas mirror less at the horizon
  vec3 R = reflect(-V, n); R.y = abs(R.y) + rough * .6 + .05; body *= clamp(1. + s.h * .07 - 2.4 * dot(s.broad, uSunDir.xz) * shade, .45, 1.8); vec3 col = body * (uSunColor * (.18 + .82 * shade) * max(uSunDir.y + .12, 0.) * .75 + uSkyColor * .85);
  float back = pow(max(dot(-V.xz, uSunDir.xz), 0.), 3.); col += body * uSunColor * shade * back * clamp(s.h * .35 + .1, 0., 1.) * .5;   // sun through the shoulders of the waves
  col = mix(col, skyAt(normalize(R), F), clamp(fr, 0., 1.));
  { vec2 to = normalize(V.xz * .6 - uSunDir.xz * .8 + 1e-4); float w = dot(s.fine, to); col *= 1. + clamp(w * 2.6, -.24, .34) * smoothstep(.12, .5, V.y); }   // straight down the mirror is weak, yet every wavelet still tips towards brighter or darker sky and bends the light below it
  vec3 H = normalize(V + uSunDir); vec2 hs = -H.xz / max(H.y, .05), e = hs - s.slope; float v2 = s.var * 2., p = exp(-dot(e, e) / v2) / (3.14159 * v2), vh = max(dot(V, H), 0.), Fs = .02 + .98 * pow(1. - vh, 5.);
  col += uSunColor * shade * smoothstep(.125, .21, dot(s.fine, normalize(hs))) * .22 * smoothstep(1.6, .5, length(hs));   // here and there a wavelet steep enough to flash
  return col + uSunColor * shade * min(p * Fs / (4. * max(V.y, .06) * pow(max(H.y, .2), 4.)), 16.) * .5;
}
`;
