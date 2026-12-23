// Two small pictures made once for each 4 km tile, on the graphics card, from the tile and its eight neighbours. Both reach a little over the
// edge, so that nothing shows where one tile meets the next:
//   shore: r metres to the waterline, g sand (land) or openness (water), b rock or kelp, a how much of the ocean swell arrives here
//   water: the colour of the water itself, with every wave blurred away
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
  function set(m, nine, far, farUV) { const u = m.uniforms; u.tFar.value = far; u.uFarT.value.set(...farUV); for (const i of NINE) { u['t' + i].value = nine[i] || far; u.uHas.value[i] = nine[i] ? 1 : 0; } }
  function run(m, rt) { const was = renderer.getRenderTarget(); draw(renderer, m, rt); renderer.setRenderTarget(was); }
  return {
    shoreT: [512 / NA, GA / NA], waterT: [128 / NB, GB / NB],
    // nine: the raw pictures of the tile and its neighbours, row by row from the north-west; far, farUV: the sheet that covers everything
    shore(i, j, nine, far, farUV, rt = target(NA, NA, { type: THREE.UnsignedByteType })) {
      set(shore, nine, far, farUV); const X = i * S0, Z = j * S0, L = WALLS.filter(w => Math.max(w[0], w[2]) > X - 500 && Math.min(w[0], w[2]) < X + S0 + 500 && Math.max(w[1], w[3]) > Z - 500 && Math.min(w[1], w[3]) < Z + S0 + 500).slice(0, MAXW);
      L.forEach((w, k) => shore.uniforms.uWall.value[k].set(w[0] - X, w[1] - Z, w[2] - X, w[3] - Z)); shore.uniforms.uWalls.value = L.length; run(shore, rt); return rt; },
    water(nine, far, farUV, px, rt = target(NB, NB, { type: THREE.UnsignedByteType })) { set(water, nine, far, farUV); water.uniforms.uLod.value = Math.log2(px * 22 / S0); run(water, rt); return rt; },
  };
}
