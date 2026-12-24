// Two small pictures made once for each 4 km tile, on the graphics card, from the tile and its eight neighbours. Both reach a little over the
// edge, so that nothing shows where one tile meets the next:
//   shore: r metres to the waterline, g sand (land) or openness (water), b rock or kelp, a how much of the ocean swell arrives here
//   water: the colour of the water itself, with every wave blurred away
// and one for each tile of any size:
//   relief: rg the slope of the ground (x and z of its normal, square roots), b bare rock, a how high above the gullies. The elevation model knows
//   only what is wider than 30 m; ravines, spurs and ledges of sandstone are cut into it here
import * as THREE from 'three';
import { pass, draw, target } from '../render/pass.js';
import { ll } from '../geo.js';

const S0 = 4096, GA = 8, NA = 512 + GA * 2, GB = 8, NB = 128 + GB * 2;
// walls in the sea that no map of the land shows: the breakwaters of scenery/landmarks/sites.js, as lines in metres from the place
const WALLS = [
  [-34.1641, 18.859, [[25, 143], [-55, 102], [-97, 50], [-105, -122]], [[148, -60], [85, -82], [-55, -80]]],
  [-34.434, 19.226, [[-28, 108], [30, 65], [120, 2], [200, -56]]],
  [-34.4205, 19.244, [[28, -33], [28, -1], [24, 28], [0, 41]]],
  [-34.5862, 19.3428, [[-362, 290], [-378, 40], [-375, -10], [-312, -98], [-176, -88]], [[14, 150], [-60, 100], [-118, 18], [-182, 2]], [[330, -430], [200, -345], [75, -258]]],
  [-34.80034, 20.058, [[93, 8], [98, -20], [128, -120], [146, -172]]],
].flatMap(([la, lo, ...paths]) => { const p = ll(la, lo); return paths.flatMap(q => q.slice(1).map((b, i) => [p.x + q[i][0], p.z + q[i][1], p.x + b[0], p.z + b[1]])); });
const NINE = [0, 1, 2, 3, 4, 5, 6, 7, 8], MAXW = 16;
const COMMON = /* glsl */`
uniform sampler2D t0, t1, t2, t3, t4, t5, t6, t7, t8, tFar; uniform vec4 uFarT; uniform float uHas[9];
int cell(vec2 p) { return (p.x < 0. ? 0 : p.x < 1. ? 1 : 2) + (p.y < 0. ? 0 : p.y < 1. ? 3 : 6); }
vec4 far(vec2 p, float lod) { return textureLod(tFar, p * uFarT.xy + uFarT.zw, lod); }
vec4 at(vec2 p, float lod) { int c = cell(p); if (uHas[c] < .5) return far(p, max(lod, 0.)); p = fract(p);
  return c == 4 ? textureLod(t4, p, lod) : c == 0 ? textureLod(t0, p, lod) : c == 1 ? textureLod(t1, p, lod) : c == 2 ? textureLod(t2, p, lod) : c == 3 ? textureLod(t3, p, lod) : c == 5 ? textureLod(t5, p, lod) : c == 6 ? textureLod(t6, p, lod) : c == 7 ? textureLod(t7, p, lod) : textureLod(t8, p, lod); }
`;
const uni = o => ({ ...Object.fromEntries(NINE.map(i => ['t' + i, { value: null }])), tFar: { value: null }, uFarT: { value: new THREE.Vector4() }, uHas: { value: new Float32Array(9) }, ...o });

export function createBaker(renderer) {
  const shore = pass(/* glsl */`${COMMON}
    uniform vec4 uWall[${MAXW}]; uniform int uWalls;
    float cross2(vec2 a, vec2 b) { return a.x * b.y - a.y * b.x; }
    void main() {
      vec2 p = (gl_FragCoord.xy - ${GA}.) / 512.; vec4 c = at(p, 0.); float s = (c.r * 255. - 128.) * 2.; vec2 q = p;
      if (s > 0.) { // on land: the water nearest to here
        if (s > 110.) { gl_FragColor = vec4(c.rgb, 1.); return; }
        vec2 e = vec2(1.5 / 512., 0.), g = vec2(at(p + e.xy, 0.).r - at(p - e.xy, 0.).r, at(p + e.yx, 0.).r - at(p - e.yx, 0.).r); q = p - g / max(length(g), .001) * (s + 14.) / ${S0}.; }
      float open = at(q, 0.).g, sum = 0., s0 = (at(q, 0.).r * 255. - 128.) * 2.;
      for (int i = 0; i < 16; i++) { // how much of the swell from the south-west, and of the sea the wind makes, finds its way in
        float a = (float(i) + .5) * .3927; vec2 d = vec2(cos(a), sin(a)); float w = .12 + .88 * max(dot(d, vec2(-.64, .77)), 0.), t = 12., see = 1.;
        for (int k = 0; k < 16; k++) { float h = (128. - at(q + d * t / ${S0}., 0.).r * 255.) * 2.; if (h < -2.) { see = 0.; break; } see = min(see, clamp((h + 6.) / t * 3., 0., 1.)); t += clamp(h * .9, 9., 200.); if (t > 1300.) break; }
        for (int k = 0; k < uWalls; k++) { vec2 A = uWall[k].xy, r = uWall[k].zw - A, o = q * ${S0}. - A; float den = cross2(d, r); if (abs(den) > .001) { float u = cross2(-o, r) / den, v = cross2(-o, d) / den; if (u > 0. && u < 500. && v >= -.02 && v <= 1.02) see = 0.; } }
        sum += see * w; }
      float in_ = clamp(sum / 5.2, 0., 1.) * smoothstep(.02, .22, open);
      if (s <= 0.) c.g = c.g * mix(.3, 1., smoothstep(0., .6, in_));
      gl_FragColor = vec4(c.rgb, in_); }`, uni({ uWall: { value: Array.from({ length: MAXW }, () => new THREE.Vector4()) }, uWalls: { value: 0 } }));
  const water = pass(/* glsl */`${COMMON}
    vec3 lin(vec3 c) { return c * c * (c * .305306 + .682171) + c * .012523; }
    uniform float uLod;
    void main() {
      vec2 p = (gl_FragCoord.xy - ${GB}.) / 128.; vec3 c = vec3(0.); float n = 0.;
      for (int y = -3; y <= 3; y++) for (int x = -3; x <= 3; x++) { vec2 o = vec2(x, y); float w = exp(-dot(o, o) * .22); c += lin(at(p + o * 22. / ${S0}., uLod).rgb) * w; n += w; }
      c /= n; vec2 lo = p, hi = 1. - p; float k = 1.; // towards a side where only the coarse picture of the open sea exists, become that picture
      #define SIDE(i, d) if (uHas[i] < .5) k = min(k, smoothstep(0., .3, d));
      SIDE(3, lo.x) SIDE(5, hi.x) SIDE(1, lo.y) SIDE(7, hi.y) SIDE(0, length(max(lo, 0.))) SIDE(2, length(max(vec2(hi.x, lo.y), 0.))) SIDE(6, length(max(vec2(lo.x, hi.y), 0.))) SIDE(8, length(max(hi, 0.)))
      gl_FragColor = vec4(sqrt(mix(lin(far(p, 3.).rgb), c, k)), 1.); }`, uni({ uLod: { value: 1 } }));
  const HP = 3, heights = new Map(), field = n => { let t = heights.get(n); if (!t) { t = new THREE.DataTexture(new Float32Array(n * n), n, n, THREE.RedFormat, THREE.FloatType); t.minFilter = t.magFilter = THREE.NearestFilter; heights.set(n, t); } return t; };
  const relief = pass(/* glsl */`
    precision highp float; precision highp int; uniform highp sampler2D tH; uniform int uN; uniform float uCell, uSize, uRes, uRough; uniform vec2 uAt;
    float hh(ivec2 c) { return texelFetch(tH, clamp(c, ivec2(0), ivec2(uN - 1)), 0).r; }
    vec3 ground(vec2 m) { // height and slope, m metres from the corner: cubic, so that the grid leaves no creases
      vec2 q = m / uCell + ${HP}., i = floor(q), f = q - i, g = 1. - f; ivec2 c = ivec2(i) - 1;
      vec4 X = vec4(g.x * g.x * g.x, 4. - 6. * f.x * f.x + 3. * f.x * f.x * f.x, 4. - 6. * g.x * g.x + 3. * g.x * g.x * g.x, f.x * f.x * f.x) / 6., Y = vec4(g.y * g.y * g.y, 4. - 6. * f.y * f.y + 3. * f.y * f.y * f.y, 4. - 6. * g.y * g.y + 3. * g.y * g.y * g.y, f.y * f.y * f.y) / 6.;
      vec4 dX = vec4(-g.x * g.x, -4. * f.x + 3. * f.x * f.x, 4. * g.x - 3. * g.x * g.x, f.x * f.x) * .5, dY = vec4(-g.y * g.y, -4. * f.y + 3. * f.y * f.y, 4. * g.y - 3. * g.y * g.y, f.y * f.y) * .5; vec3 o = vec3(0.);
      for (int y = 0; y < 4; y++) { vec4 r = vec4(hh(c + ivec2(0, y)), hh(c + ivec2(1, y)), hh(c + ivec2(2, y)), hh(c + ivec2(3, y))); o += vec3(dot(r, X) * Y[y], dot(r, dX) * Y[y] / uCell, dot(r, X) * dY[y] / uCell); } return o; }
    vec2 rnd(ivec2 c) { uvec2 q = uvec2(c); uint n = q.x * 1597334677u ^ q.y * 3812015801u; n = (n ^ (n >> 15)) * 2246822519u; n ^= n >> 13; return vec2(n & 1023u, (n >> 10) & 1023u) / 1023.; }
    vec3 rills(vec2 p, vec2 dir) { // stripes along the fall of the slope, in cells that each start at another phase: water runs together and parts again
      vec2 ip = floor(p), fp = p - ip; vec3 v = vec3(0.); float n = 0.;
      for (int j = -1; j < 3; j++) for (int i = -1; i < 3; i++) { vec2 o = vec2(i, j), d = fp - o + (rnd(ivec2(ip + o)) - .5) * .9; float w = exp(-dot(d, d) * 2.), a = dot(d, dir) * 6.2832; v += vec3(cos(a), -sin(a) * dir) * w; n += w; } return v / n; }
    float noise(vec2 p) { vec2 i = floor(p), f = p - i; f = f * f * (3. - 2. * f); ivec2 c = ivec2(i); return mix(mix(rnd(c).x, rnd(c + ivec2(1, 0)).x, f.x), mix(rnd(c + ivec2(0, 1)).x, rnd(c + ivec2(1, 1)).x, f.x), f.y); }
    void main() {
      vec2 m = (gl_FragCoord.xy - 2.) / uRes * uSize, w = uAt + m; vec3 g = ground(m); float px = uSize / uRes, sl = length(g.yz), wet = step(g.x, .12);
      float k = smoothstep(.10, .42, sl) * uRough, cav = 0.; vec2 d = g.yz, add = vec2(0.); float L = 260., a = 1.;
      vec2 bend = vec2(noise(w / 260.), noise(w / 260. + 37.)) - .5; d += bend * .35 * sl;
      for (int o = 0; o < 5; o++) { float show = smoothstep(L * .45, L * .22, px); if (show <= 0.) break; vec2 t = d + add * .6; float l = length(t); t = vec2(-t.y, t.x) / max(l, .02); vec3 r = rills(w / L * vec2(1.) + float(o) * 7.3, t); float h = .5 + noise(w / L * .37 + float(o) * 11.); add += r.yz * a * (.20 + .24 * smoothstep(.45, .9, sl)) * h * show * k; cav += r.x * a * h * show; a *= .74; L *= .5; }
      // beds of sandstone, all dipping gently to the north, of every thickness: a stack of slow and quick noise up the mountain. Along the slope they swell, thin out and break off
      float y = g.x + dot(w, vec2(.027, .041)) + (noise(w / 410.) - .5) * 60. + (noise(w / 90.) - .5) * 9., lat = noise(w / 170. + 5.), bed = noise(vec2(y / 27., lat * .9)) * .62 + noise(vec2(y / 10.5 + 40., lat * 2.1)) * .38, hard = smoothstep(.42, .66, bed), here = smoothstep(.30, .68, noise(w / 230. + 21.) * .6 + noise(w / 80. + 9.) * .4), fine_ = smoothstep(9., 4., px / max(sl, .3) * .6);
      float s = length(g.yz + add), ridge = clamp(cav * .5, -1., 1.) * k, stony = smoothstep(.40, .78, s * .62 + sl * .38 + ridge * .10 + (hard - .5) * .26 * here + (noise(w / 95. + 3.) - .5) * .42 + (noise(w / 31. + 8.) - .5) * .22) * uRough;
      vec2 G = (g.yz + add) * mix(1., .72 + .75 * hard * fine_ + .1 * (1. - fine_), stony * here * smoothstep(.35, .7, sl));
      vec3 n = normalize(vec3(-G.x, 1., -G.y)); if (wet > .5) { n = vec3(0., 1., 0.); stony = 0.; cav = 0.; }
      gl_FragColor = vec4(sign(n.xz) * sqrt(abs(n.xz)) * .5 + .5, stony, clamp(.5 + cav * .30 * k, 0., 1.)); }`, { tH: { value: null }, uN: { value: 1 }, uCell: { value: 8 }, uSize: { value: 1024 }, uRes: { value: 256 }, uRough: { value: 1 }, uAt: { value: new THREE.Vector2() } });
  function set(m, nine, far, farUV) { const u = m.uniforms; u.tFar.value = far; u.uFarT.value.set(...farUV); for (const i of NINE) { u['t' + i].value = nine[i] || far; u.uHas.value[i] = nine[i] ? 1 : 0; } }
  function run(m, rt) { const was = renderer.getRenderTarget(); draw(renderer, m, rt); renderer.setRenderTarget(was); }
  return {
    // H: heights on a grid of n x n cells and HP more on every side. res: pixels along a side
    HP, relief(x, z, size, n, H, res) { const w = n + 1 + 2 * HP, t = field(w); t.image.data.set(H); t.needsUpdate = true;
      const u = relief.uniforms, rt = target(res + 4, res + 4, { type: THREE.UnsignedByteType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, anisotropy: 4 }); u.tH.value = t; u.uN.value = w; u.uCell.value = size / n; u.uSize.value = size; u.uRes.value = res; u.uAt.value.set(x, z); run(relief, rt); rt.k = res / (res + 4); rt.o = 2 / (res + 4); return rt; },
    shoreT: [512 / NA, GA / NA], waterT: [128 / NB, GB / NB],
    // nine: the raw pictures of the tile and its neighbours, row by row from the north-west; far, farUV: the sheet that covers everything
    shore(i, j, nine, far, farUV, rt = target(NA, NA, { type: THREE.UnsignedByteType })) {
      set(shore, nine, far, farUV); const X = i * S0, Z = j * S0, L = WALLS.filter(w => Math.max(w[0], w[2]) > X - 500 && Math.min(w[0], w[2]) < X + S0 + 500 && Math.max(w[1], w[3]) > Z - 500 && Math.min(w[1], w[3]) < Z + S0 + 500).slice(0, MAXW);
      L.forEach((w, k) => shore.uniforms.uWall.value[k].set(w[0] - X, w[1] - Z, w[2] - X, w[3] - Z)); shore.uniforms.uWalls.value = L.length; run(shore, rt); return rt; },
    water(nine, far, farUV, px, rt = target(NB, NB, { type: THREE.UnsignedByteType })) { set(water, nine, far, farUV); water.uniforms.uLod.value = Math.log2(px * 22 / S0); run(water, rt); return rt; },
  };
}
