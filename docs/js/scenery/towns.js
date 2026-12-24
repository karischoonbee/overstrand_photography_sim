// The towns of the Overstrand: every mapped roof becomes a house. Footprints: OpenStreetMap (data/o) and, where that has none,
// Microsoft Global ML Building Footprints (data/m, ODbL). Roofs take their colour from the aerial photograph under them.
// Also creates scatter.js (trees, bushes, rocks, vines, kelp, cars), which wants to know where the houses stand.
import * as THREE from 'three';
import { U, quality, clamp, hash2 } from '../shared.js';
import { FOG_GLSL } from '../render/fog.js';
import { SEA_GLSL, seaUniforms } from '../world/sea.js';
import { HORIZON_GLSL, blank } from '../world/surface.js';
import { skins as built, loadSkins } from './landmarks/skins.js';

const S = 1024, key = (i, j) => i + '_' + j, NB = 8, BS = S / NB; // tiles are drawn in 8 x 8 blocks of 128 m
const WALL = 0, ROOF = 1, TRIM = 2, STONE = 3, WOOD = 4, GLASS = 5, FLAT = 6, LAWN = 7, POOL = 8;

// ---- light and photograph, shared with scatter.js ----
// The picture and the light are those of world/surface.js, so that a roof or a tree sits in the ground it stands on.
export const PHOTO_GLSL = /* glsl */`
uniform sampler2D tA, tB; uniform vec4 uTA, uTB; uniform float uMix, uFine, uBlur, uRes;
vec3 linA(vec3 c) { return c * c * (c * .305306 + .682171) + c * .012523; }
vec3 photoAt(vec2 uv, float lod) { vec3 w0 = linA(textureLod(tB, uv * uTB.xy + uTB.zw, 0.).rgb); if (uFine < .5) return w0;
  vec2 q = uv * uTA.xy + uTA.zw; vec3 h = vec3(.022, .032, .042), a0 = max(linA(textureLod(tA, q, lod).rgb) - h, .002), a1 = max(linA(textureLod(tA, q, uBlur).rgb) - h, .008), w1 = linA(textureLod(tB, uv * uTB.xy + uTB.zw, max(uRes, 0.)).rgb);
  return mix(w0, w1 * min(a0 / a1, vec3(5.)), uMix); }
`;
export const photoUniforms = () => ({ tA: { value: blank() }, tB: { value: blank() }, uTA: { value: new THREE.Vector4(1, 1, 0, 0) }, uTB: { value: new THREE.Vector4(1, 1, 0, 0) }, uMix: { value: 0 }, uFine: { value: 0 }, uBlur: { value: 6 }, uRes: { value: 0 } });
const paintUniforms = () => ({ tG: { value: blank() }, uTG: { value: new THREE.Vector4(1, 1, 0, 0) }, uPaint: { value: 0 } }); // roads, as surface.js knows them
export const PHOTO_KEYS = ['tA', 'tB', 'uTA', 'uTB', 'uMix', 'uFine', 'uBlur', 'uRes'];
export const lightUniforms = () => ({ ...THREE.UniformsUtils.clone(THREE.UniformsLib.lights), fogDensity: { value: null }, fogColor: { value: new THREE.Color() }, ...seaUniforms() });

const VERT = /* glsl */`
attribute vec2 aUV; attribute vec4 aA; attribute vec4 aC;
varying vec3 vRel, vN, vCol, vP; varying vec2 vU; flat varying vec4 vA, vC; uniform sampler2D tHz; varying vec3 vHz;
#include <common>
#include <fog_pars_vertex>
#include <shadowmap_pars_vertex>
${PHOTO_GLSL}
void main() {
  vec3 objectNormal = normal, transformedNormal = normalMatrix * normal; vN = normal; vU = aUV; vA = aA; vC = aC; vP = position; vCol = vec3(0.);
  vec2 q = position.xz / ${S}.; float hn = float(textureSize(tHz, 0).x); vHz = texture2D(tHz, (q * (hn - 1.) + .5) / hn).rgb;
  if (aA.x > .5 && aA.x < 1.5 || aA.x > 5.5 && aA.x < 6.5) { // a roof: the middle of the roof in the picture, not its edges, where trees and shadows lean in
    vec2 c = aC.xy * .1 / ${S}., h = aC.zw * .1 / ${S}., p = vec2(-h.y, h.x) * .35; vec3 s = photoAt(c, 1.) + photoAt(c + h * .5, 1.) + photoAt(c - h * .5, 1.) + photoAt(c + p, 1.) + photoAt(c - p, 1.); vCol = s * .2; }
  vec4 worldPosition = modelMatrix * vec4(position, 1.); vec2 far = worldPosition.xz - cameraPosition.xz; worldPosition.y -= dot(far, far) / 14.8e6;
  vec4 mvPosition = viewMatrix * worldPosition; gl_Position = projectionMatrix * mvPosition; vRel = worldPosition.xyz - cameraPosition;
  if (aA.x > 6.5) { vec4 z = projectionMatrix * viewMatrix * vec4(cameraPosition + vRel * (1. - (aA.x > 7.5 ? 1.5 : 1.1) / max(length(vRel), 6.)), 1.); gl_Position.z = z.z / z.w * gl_Position.w; } // lawns and pools lie on the ground as it is drawn
  #include <shadowmap_vertex>
  #include <fog_vertex>
}`;
const FRAG = () => /* glsl */`
uniform vec4 fogDensity[6]; uniform vec3 fogColor;
varying vec3 vRel, vN, vCol, vP, vHz; varying vec2 vU; flat varying vec4 vA, vC; uniform float uShow, uFine, uMix, uPaint; uniform sampler2D tG; uniform vec4 uTG;
#include <common>
#include <packing>
#include <lights_pars_begin>
#include <shadowmap_pars_fragment>
#include <shadowmask_pars_fragment>
${FOG_GLSL}
${SEA_GLSL}
${HORIZON_GLSL}
${built.glsl}
vec3 T3(vec2 t) { return vec3(t.x, 0., t.y); }
float h1(float n) { return fract(sin(n * 12.9898) * 43758.5453); }
float bx(float x, float c, float h, float w) { return clamp((min(x + w * .5, c + h) - max(x - w * .5, c - h)) / w, 0., 1.); } // how much of a pixel w wide lies within h of c
float box(vec2 p, vec2 c, vec2 h, vec2 w) { return bx(p.x, c.x, h.x, w.x) * bx(p.y, c.y, h.y, w.y); }
float saw(float x, float w) { return mix(fract(x), .5, clamp(w * 2. - .3, 0., 1.)); }
void main() {
  if (vA.x > 6.5 && uPaint > .5) { vec2 rd = textureLod(tG, vP.xz / 1024. * uTG.xy + uTG.zw, 0.).rg; if (max(rd.r, rd.g) > .16) discard; } // no lawn on a road
  float dist = length(vRel); vec3 V = -vRel / dist, N = normalize(vN); float kind = floor(vA.x + .5), seed = vA.y * .713 + 3.1, style = floor(vA.z + .5), px = uPixel * dist;
  vec3 al = vec3(.5), n = N, glow = vec3(0.); float ao = 1., gloss = 0., glassy = 0.; vec2 w = max(fwidth(vU), vec2(.004)); vec2 T = normalize(vec2(N.z, -N.x) + 1e-5); // T: along the wall
  vec4 g1 = texture2D(tGrain, vU / 5.3 + seed), g2 = texture2D(tGrain, vU / .83 + seed);
  float direct = max(dot(N, uSunDir), 0.); vec2 ux = dFdx(vU), uy = dFdy(vU); vec4 g3 = texture2D(tGrain, vU / 17. + seed * .37); float age = h1(seed * 6.13);
  vec3 roofC = vCol; if (uFine * uMix < 1.) { float p = h1(seed * 5.7); if (style > .5 && style < 1.5 && length(vC.zw) > 200.) p *= .45; /* long sheds: bare metal, not paint */ vec3 c;
    if (kind > 5.5) c = p < .40 ? vec3(.37, .355, .325) : p < .70 ? vec3(.25, .24, .225) : p < .85 ? vec3(.31, .265, .21) : vec3(.40, .39, .37);                                                                   // flat: gravel, screed, paint
    else if (style < .5 || style > 2.5) c = p < .15 ? vec3(.27, .150, .100) : p < .27 ? vec3(.31, .200, .135) : p < .42 ? vec3(.185, .125, .095) : p < .60 ? vec3(.165, .155, .140) : p < .76 ? vec3(.100, .098, .095) : p < .88 ? vec3(.24, .205, .160) : vec3(.21, .205, .185); // tiles: faded terracotta, clay, brown, grey, charcoal, sand, stone
    else c = p < .28 ? vec3(.31, .305, .290) : p < .46 ? vec3(.135, .135, .135) : p < .60 ? vec3(.42, .41, .385) : p < .69 ? vec3(.215, .095, .070) : p < .80 ? vec3(.105, .140, .110) : p < .89 ? vec3(.18, .20, .215) : vec3(.27, .235, .185); // sheet iron: bare, charcoal, white, oxide red, green, blue-grey, stone
    roofC = mix(mix(vCol, c * (.78 + .44 * h1(seed * 2.9)), .8), vCol, uFine * uMix); } // no aerial photograph: colours that roofs have here
  if (kind < .5) { // ---- wall: vC = length, height of the eaves (dm), how much it faces the sea (0..1000), storey count ----
    float L = vC.x * .1, H = vC.y * .1, sea = vC.z * .001; float pal = h1(seed * 1.7);
    vec3 paint = pal < .30 ? vec3(.44, .425, .395) : pal < .46 ? vec3(.40, .37, .315) : pal < .58 ? vec3(.36, .315, .245) : pal < .67 ? vec3(.30, .29, .27) : pal < .74 ? vec3(.335, .275, .205) : pal < .80 ? vec3(.29, .295, .245) : pal < .86 ? vec3(.265, .275, .28) : pal < .93 ? vec3(.175, .165, .150) : vec3(.34, .295, .25); paint *= .88 + .2 * h1(seed * 9.1);
    if (style > 1.5 && style < 2.5) paint = vec3(.47, .455, .42) * (.88 + .16 * age);                              // whitewash
    float brick = style > .5 && style < 1.5 ? 1. : 0.;
    if (brick > .5) { vec2 b = vec2(vU.x / .23 + .5 * mod(floor(vU.y / .085), 2.), vU.y / .085), f = fract(b); float m = max(bx(f.x, 0., .03, w.x / .23) + bx(f.x, 1., .03, w.x / .23), bx(f.y, 0., .07, w.y / .085) + bx(f.y, 1., .07, w.y / .085)); float t = h1(dot(floor(b), vec2(3.1, 17.7)) + seed); paint = mix(mix(vec3(.185, .125, .098), vec3(.275, .205, .158), mix(mix(h1(seed * 3.7), t, .55), .5, smoothstep(.05, .2, px))) * (.9 + .2 * h1(seed)), vec3(.42, .37, .32), m * .7); }
    else { Scan p1 = builtPlain(age < .5 ? B_plaster : B_plasterOld, vU + seed * 1.37, ux, uy); paint *= mix(vec3(1.), p1.mul, .55 + .6 * age) * (.93 + .14 * g1.r); n = normalize(N + (T3(T) * p1.push.x + vec3(0., 1., 0.) * p1.push.y) * .5); direct = max(dot(n, uSunDir), 0.) * step(0., dot(N, uSunDir)); }
    paint *= 1. - (.08 + .26 * age) * smoothstep(.50, .85, texture2D(tGrain, vec2(vU.x / 1.3, vU.y / 11.) + seed).r) * smoothstep(-.5, 2.2, H - vU.y + 1.5); // runs from the eaves
    paint = mix(paint, vec3(.215, .175, .125) * (.8 + .5 * g2.r), (.22 + .4 * age) * smoothstep(.95, 0., vU.y - .5 * g1.r + .2));                             // splashed soil at the foot
    float base = floor(vC.w / 32.) * .1, stn = mod(vC.w, 32.), below = 0.; if (vU.y < 0.) { float cl = h1(seed * 4.4); vec2 b = vec2(vU.x / .42 + .5 * mod(floor(vU.y / .19), 2.), vU.y / .19), f = fract(b); float m = clamp(bx(f.x, 0., .035, w.x / .42) + bx(f.x, 1., .035, w.x / .42) + bx(f.y, 0., .08, w.y / .19) + bx(f.y, 1., .08, w.y / .19), 0., 1.);
      vec3 rock = mix(vec3(.25, .215, .165), vec3(.33, .29, .23), mix(h1(dot(floor(b), vec2(3.1, 17.7)) + seed), .5, smoothstep(.1, .3, px))) * (1. - .35 * m); if (style < 1.5) paint = cl < .55 ? rock : paint * .86; else paint = mix(paint * .85, vec3(.27, .245, .205), .4); paint *= mix(.7, 1., smoothstep(-base, -base + .8, vU.y)); below = step(2.05, base) * step(.35, h1(seed * 2.7 + floor(vC.x * .1))); }
    float n0 = max(1., floor(L / 3.5 + .5)), bw = L / n0, b = clamp(floor(vU.x / bw), 0., n0 - 1.), st = clamp(floor(vU.y / 2.75), 0., max(stn - 1., 0.)), lu = vU.x - (b + .5) * bw, lv = vU.y - st * 2.75, r = h1(seed + b * 7.3 + st * 31.7), r2 = h1(r * 91.3 + 1.7), q = h1(seed * 3.3), ws = h1(seed * 8.31);
    float hw = 0., hh = .6, cy = 1.5, door = 0., pane = .75; if (style > 3.5) { hw = .43 * bw; hh = 1.12; cy = 1.18; if (h1(b * 3.7 + q) < .25) { hw = .55; hh = .55; cy = 1.6; } }   // flats: the same column all the way up
    else if (style > 2.5) { hw = r < .4 ? min(1.3, bw * .35) : 0.; hh = .4; cy = 2.0; if (r > .72 && st < .5) { hw = min(1.9, bw * .42); hh = 1.25; cy = 1.27; door = 2.; } }  // shed, shop
    else if (style > 1.5) { hw = r < .62 ? .42 : 0.; hh = .5; cy = 1.42; pane = .42; if (r > .74 && r < .9) { hw = .44; hh = 1.; cy = 1.02; door = 1.; } }        // cottage
    else if (style > 4.5) { hw = L * .42; hh = 1.04; cy = 1.06; door = 2.; if (st > .5) { hw = min(.8, L * .3); hh = .5; cy = 1.55; door = 0.; } }                                    // garage
    else if (st < .5 && r < .10 && L > 6.) { hw = min(2.4, bw * .45); hh = 1.08; cy = 1.1; door = 2.; }
    else if (st < .5 && r < .20) { hw = .46; hh = 1.03; cy = 1.05; door = 1.; }
    else if (r < .20 + (.12 + sea * .45) * mix(.15, 1.35, ws)) { hw = min(mix(1.2, 1.9, ws), bw * .42); hh = 1.06; cy = 1.10; pane = .95; }
    else if (r < .80 - .16 * ws) { hw = r2 < .4 ? .55 : r2 < .8 ? .85 : min(1.25, bw * .4); hh = r2 < .25 ? .35 : .62; cy = 2.12 - hh; }
    hw = min(hw, bw * .46); if (H - st * 2.75 < cy + hh + .12 || L < 1.6 || vU.y < 0. || vU.y > H) hw = 0.;
    if (below > .5) { lv = vU.y + 2.45; door = 2.; hw = min(2.35, bw * .42); hh = 1.02; cy = 1.04; if (r > .45) { door = 0.; hw = .45; hh = .42; cy = 1.6; } if (r > .72 || vU.y < -2.6) hw = 0.; }
    al = paint;
    if (hw > 0.) {
      vec2 p = vec2(lu, lv), c = vec2(0., cy), hs = vec2(hw, hh); float hole = box(p, c, hs, w), dark = q < .42 ? 1. : 0.;
      float down = max(dot(N.xz, uSunDir.xz), .15), sx = clamp(dot(T, uSunDir.xz) / down, -3., 3.) * .13, sy = clamp(uSunDir.y / down, 0., 3.) * .13; // the wall is 13 cm thick here, and throws a shadow into the opening
      float litHole = box(p, c + vec2(-sx, -sy), hs, w + .01);
      vec3 frame = dark > .5 ? vec3(.085, .08, .075) : q > .86 ? vec3(.135, .092, .06) : vec3(.42, .41, .385), in_ = vec3(0.);
      if (door > .5) { float dq = h1(seed * 5.9 + door); vec3 wood = dq < .34 ? vec3(.125, .088, .060) : dq < .68 ? vec3(.40, .39, .365) : dq < .78 ? vec3(.085, .125, .145) : dq < .88 ? vec3(.16, .165, .16) : vec3(.24, .20, .15); float gr = door > 1.5 ? 1. - .35 * bx(fract(lv / .55), 0., .03, w.y / .55) : 1. - .3 * bx(abs(lu), .2, .02, w.x); in_ = wood * gr; }
      else {
        float cols = max(1., floor(2. * hw / pane + .5)), rows = style > 1.5 && style < 2.5 ? 3. : 1.; vec2 f = vec2((lu + hw) / (2. * hw) * cols, (lv - cy + hh) / (2. * hh) * rows), fw = w * vec2(cols / (2. * hw), rows / (2. * hh)), fb = vec2(.045 * cols / (2. * hw), .045 * rows / (2. * hh)), ff = fract(f);
        float bar = 1. - bx(ff.x, .5, .5 - fb.x, fw.x) * bx(ff.y, .5, .5 - fb.y, fw.y), pn = h1(floor(f.x) * 5.1 + r * 77.), cur = step(.35, r2) * max(smoothstep(.26, .40, abs(lu / hw) * .5 + (pn - .5) * .1), step(.8, r2 + pn * .1));
        vec3 room = mix(vec3(.030, .029, .027), vec3(.29, .265, .22), cur * .72 + .12 * step(.8, pn)); room *= .5 + .6 * smoothstep(-hh, hh, cy - lv);
        in_ = mix(room, frame, bar); glassy = hole * (1. - bar) * litHole; gloss = hole * (1. - bar);
        vec3 gn = normalize(N + vec3(T.x, 0., T.y) * (pn - .5) * .02 + vec3(0., (h1(pn * 9.) - .5) * .02, 0.)), R = reflect(-V, gn); float fr = .09 + .91 * pow(1. - max(dot(V, gn), 0.), 5.); glow = gloss * (fr * skyAt(vec3(R.x, abs(R.y) + .02, R.z), fogDensity) * (R.y < 0. ? .45 : 1.) + uSunColor * smoothstep(.9990, .9998, dot(R, uSunDir)) * fr * 60.); }
      al = mix(al, in_, hole); direct *= mix(1., litHole, hole * (door > .5 ? 1. : .8)); ao *= mix(1., .75, hole);
      float sill = box(p, vec2(0., cy - hh - .04), vec2(hw + .07, .04), w) * (1. - step(.5, door)); al = mix(al, paint * 1.06, sill); ao *= 1. - .35 * box(p, vec2(0., cy - hh - .11), vec2(hw + .05, .03), w) * (1. - step(.5, door));
    }
    ao *= mix(.60, 1., smoothstep(0., .7, H - vU.y)) * mix(.75, 1., smoothstep(-.1, .8, vU.y)); if (vU.y > H) ao = 1.;
    if (style > 3.5) ao *= 1. - .35 * bx(fract(vU.y / 2.75), .97, .05, w.y / 2.75);           // floor slabs
  } else if (kind < 1.5) { // ---- pitched roof: vU = along the ridge from its middle, down the slope from the ridge (m); vC as in the vertex shader ----
    al = roofC; float f2 = 1. - smoothstep(.05, .22, px); vec3 S2 = T3(T), D2 = cross(N, S2); D2 *= -sign(D2.y + 1e-5); int lay = style < .5 ? (h1(seed * 1.3) < .55 ? B_roofTile : B_roofGrey) : style < 1.5 ? (h1(seed * 1.3) < .6 ? B_iron : B_ironBox) : style < 2.5 ? B_thatch : B_roofSlate;
    Scan sc = builtPlain(lay, vU + floor(seed * 7.) * vec2(1.7, 2.3), ux, uy); al *= mix(vec3(1.), sc.mul, style < 1.5 && style > .5 ? .8 : .72); n = normalize(N + (S2 * sc.push.x + D2 * sc.push.y) * .8);
    float moss = smoothstep(.50, .78, g3.r * .6 + g1.g * .5), run = smoothstep(.45, .85, texture2D(tGrain, vec2(vU.x / 1.9, vU.y / 13.) + seed).r); // what forty winters do: lichen in patches, dark runs down the slope, a paler repair
    if (style < .5 || style > 2.5) { al = mix(al, mix(vec3(.20, .185, .125), vec3(.085, .08, .065), g2.g), moss * age * .75); al *= 1. - .30 * age * run; al *= .92 + .16 * h1(floor(vU.y / .345) * 13.1 + floor(vU.x / .9) * 7.7 + seed); if (h1(seed * 7.9) < .3) { vec2 q = vU - vec2((h1(seed * 3.1) - .5) * 7., 2.2 + 2. * h1(seed)); al = mix(al, al * vec3(1.35, 1.3, 1.22), step(abs(q.x), 1.4) * step(abs(q.y), .8)); } }
    else if (style < 1.5) { float sheet = floor(vU.x / .76), hs = h1(sheet + seed), old = step(.42, age); al *= .86 + .26 * mix(.5, hs, .4 + .6 * old); al = mix(al, vec3(.185, .100, .058) * (.7 + .6 * g2.r), old * clamp(run * .55 + step(.93, hs) * .5 + moss * .35, 0., .8)); al = mix(al, al * .6 + .1, .25 * age); gloss = .22 * (1. - .8 * age); }
    else if (style < 2.5) { al = mix(vec3(.245, .205, .150), vec3(.115, .105, .085), .25 + .65 * age) * mix(vec3(1.), sc.mul, .8) * (.85 + .3 * g1.r); al = mix(al, vec3(.10, .11, .06), moss * .5 * age); al *= 1. - .3 * run * age; float cap = bx(vU.y, 0., .50 + .10 * g1.g, w.y); al = mix(al, vec3(.40, .385, .345) * (.85 + .3 * g2.r), cap * .85); }
    al *= .88 + .24 * g1.r; if (style < 1.5) { float cap = bx(vU.y, 0., .12, w.y); al = mix(al, al * 1.14 + .015, cap); ao *= 1. - .3 * bx(vU.y, .17, .05, w.y) * f2; }
    if ((style < 1.5 || style > 2.5) && vC.w * vC.w + vC.z * vC.z > 1600. && h1(seed * 7.7) < .22 && N.z < -.25) { // solar panels, on roofs that face north
      vec2 p = vec2(vU.x - (h1(seed * 2.3) - .5) * 3., vU.y - 2.), k = vec2(1.04, 1.7), sz = vec2(k.x * floor(2. + 3. * h1(seed * 4.1)), k.y * .5 * floor(1. + 1.7 * h1(seed * 5.9))); float in1 = box(p, vec2(0.), sz, w); vec2 f = fract(p / k + .5 * mod(sz / k, 1.)); float bar = 1. - bx(f.x, .5, .48, w.x / k.x) * bx(f.y, .5, .488, w.y / k.y);
      al = mix(al, mix(vec3(.013, .016, .026), vec3(.22), bar), in1); if (in1 > .5) { n = N; vec3 R = reflect(-V, N); float fr = .04 + .96 * pow(1. - max(dot(V, N), 0.), 5.); glow = in1 * (fr * .8 * skyAt(R, fogDensity) + uSunColor * smoothstep(.9985, .9997, dot(R, uSunDir)) * 3.); } }
    n = normalize(n); al = min(al * vec3(.70, .75, .82), vec3(.50)); direct = max(dot(n, uSunDir), 0.) * step(0., dot(N, uSunDir));
  } else if (kind > 5.5) { al = min(roofC * vec3(.70, .75, .82), vec3(.45)) * (.86 + .28 * g1.r); al *= mix(vec3(1.), builtPlain(B_plasterOld, vU, ux, uy).mul, .8); al *= 1. - .34 * smoothstep(.45, .72, g3.r); al = mix(al, vec3(.17, .145, .105), .35 * age * smoothstep(.5, .7, g3.g)); }   // flat roof
  else if (kind < 2.5) { al = style < .5 ? vec3(.42, .405, .37) : style < 1.5 ? vec3(.155, .145, .135) : style < 2.5 ? (age < .45 ? vec3(.095, .13, .085) : age < .75 ? vec3(.33, .29, .21) : vec3(.10, .10, .095)) : style < 3.5 ? (age < .5 ? vec3(.12, .135, .10) : vec3(.25, .22, .17)) : vec3(.33, .335, .33); // trim: pale, dark, water tank, shade cloth, bare metal
    al *= .8 + .3 * g1.r; if (style < .5) al = mix(al, vec3(.22, .18, .13), .3 * age * g2.r); }
  else if (kind < 3.5) { { float sk = h1(seed * 4.4); al = sk < .4 ? vec3(.40, .385, .35) : sk < .7 ? vec3(.26, .225, .175) : vec3(.215, .155, .122); al *= mix(vec3(1.), builtPlain(B_plasterOld, vU, ux, uy).mul, .9) * (.82 + .32 * g2.r); al = mix(al, vec3(.20, .165, .115), .45 * smoothstep(.6, 0., vU.y - .4 - .3 * g1.r)); } }
  else if (kind < 4.5) { al = vec3(.20, .14, .09) * (.7 + .6 * texture2D(tGrain, vec2(vU.x / .1, vU.y / 2.) + seed).b); }
  else if (kind > 7.5) { float rim = min(min(vU.x, vC.x * .1 - vU.x), min(vU.y, vC.y * .1 - vU.y)), inn = smoothstep(.75 - w.x, .75 + w.x, rim); // a pool and its paving
    vec3 pave = (h1(seed) < .5 ? vec3(.44, .40, .34) : vec3(.36, .22, .16)) * (.85 + .3 * g2.r), water = mix(vec3(.045, .185, .205), vec3(.11, .29, .29), smoothstep(2.4, .8, rim)) * (.92 + .16 * g2.g); al = mix(pave, water, inn); if (inn > .5) { vec3 R = reflect(-V, normalize(N + vec3(g2.r - .5, 0., g2.g - .5) * .05)); glow = (.03 + .9 * pow(1. - max(dot(V, N), 0.), 5.)) * skyAt(vec3(R.x, abs(R.y) + .02, R.z), fogDensity); } }
  else if (kind > 6.5) { float rim = min(min(vU.x, vC.x * .1 - vU.x), min(vU.y, vC.y * .1 - vU.y)) + (g1.r - .5) * 1.4, bed = smoothstep(1.3, .7, rim); // kikuyu, dry in patches, with a bed of shrubs round it
    al = mix(vec3(.082, .098, .040), vec3(.215, .185, .105), clamp(h1(seed * 3.9) * .9 + .12 + (g1.g - .4) * .9 + (g3.r - .5) * .6, 0., 1.)) * (.85 + .3 * g2.r); al = mix(al, mix(vec3(.035, .050, .022), vec3(.10, .085, .055), smoothstep(.45, .62, g2.g)), bed); if (rim < .22) discard; }
  else { al = vec3(.10, .13, .13); vec3 R = reflect(-V, N); glow = (.06 + .94 * pow(1. - max(dot(V, N), 0.), 5.)) * skyAt(vec3(R.x, abs(R.y), R.z), fogDensity); }
  float shade = mountainShade(vHz) * getShadowMask();
  vec3 ground = uSunColor * max(uSunDir.y, 0.) * vec3(.26, .24, .19) * mix(.15, 1., shade) + uSkyColor * vec3(.16, .16, .14);
  vec3 col = al * (uSunColor * shade * (direct * .86 + max(dot(N, normalize(uSunDir + vec3(0., .6, 0.))), 0.) * .08) + (uSkyColor * (.55 + .45 * N.y) + ground * (.5 - .5 * N.y)) * ao);
  if (gloss > 0. && kind > .5) { vec3 H = normalize(V + uSunDir); col += uSunColor * shade * pow(max(dot(n, H), 0.), 60.) * gloss * .9; }
  col += glow * mix(.55, 1., shade);
  gl_FragColor = vec4(col * .80, uShow);
  { vec4 a = atmosphere(cameraPosition, vRel, fogDensity); gl_FragColor.rgb = mix(gl_FragColor.rgb, a.rgb, a.a); }
}`;

// ---- the builder: everything is written straight into typed arrays ----
class Sink {
  constructor(v = 60000, i = 90000) { this.V = v; this.I = i; this.p = new Float32Array(v * 3); this.n = new Int8Array(v * 4); this.u = new Float32Array(v * 2); this.a = new Uint8Array(v * 4); this.c = new Int16Array(v * 4); this.nv = 0; this.ix = [new Uint32Array(i), new Uint32Array(i)]; this.ni = [0, 0]; this.part = 0; this.k = this.s = this.y = 0; this.c0 = this.c1 = this.c2 = this.c3 = 0; }
  grow() { this.V *= 2; for (const [k, m, T] of [['p', 3, Float32Array], ['n', 4, Int8Array], ['u', 2, Float32Array], ['a', 4, Uint8Array], ['c', 4, Int16Array]]) { const b = new T(this.V * m); b.set(this[k]); this[k] = b; } }
  mat(kind, seed, style = 0, c0 = 0, c1 = 0, c2 = 0, c3 = 0) { this.k = kind; this.s = seed; this.y = style; this.c0 = c0; this.c1 = c1; this.c2 = c2; this.c3 = c3; }
  v(x, y, z, nx, ny, nz, u, w) { if (this.nv >= this.V) this.grow(); const i = this.nv++, a = i * 3, b = i * 4; this.p[a] = x; this.p[a + 1] = y; this.p[a + 2] = z; this.n[b] = nx * 127; this.n[b + 1] = ny * 127; this.n[b + 2] = nz * 127; this.u[i * 2] = u; this.u[i * 2 + 1] = w; this.a[b] = this.k; this.a[b + 1] = this.s; this.a[b + 2] = this.y; this.c[b] = this.c0; this.c[b + 1] = this.c1; this.c[b + 2] = this.c2; this.c[b + 3] = this.c3; return i; }
  tri(a, b, c) { let I = this.ix[this.part], n = this.ni[this.part]; if (n + 3 > I.length) { const J = new Uint32Array(I.length * 2); J.set(I); I = this.ix[this.part] = J; } I[n] = a; I[n + 1] = b; I[n + 2] = c; this.ni[this.part] = n + 3; }
  quad(a, b, c, d) { this.tri(a, b, c); this.tri(a, c, d); }
  // corners counter-clockwise seen from outside; uv given per corner
  face(P, UV) { const [a, b, c] = P, d = P[3], e = d ? b : a, f = d || c, g = d ? c : b, ux = g[0] - a[0], uy = g[1] - a[1], uz = g[2] - a[2], vx = f[0] - e[0], vy = f[1] - e[1], vz = f[2] - e[2]; let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx; const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l; const i = P.map((p, k) => this.v(p[0], p[1], p[2], nx, ny, nz, UV[k][0], UV[k][1])); this.tri(i[0], i[1], i[2]); if (i.length > 3) this.tri(i[0], i[2], i[3]); }
  // an upright box standing on (cx, y0, cz); a: half vector along, b: half vector across (both xz); faces: +a 1, -a 2, +b 4, -b 8, top 16, bottom 32
  box(cx, y0, cz, ax, az, bx, bz, h, faces = 31) {
    const A = [cx - ax - bx, cz - az - bz], B = [cx + ax - bx, cz + az - bz], C = [cx + ax + bx, cz + az + bz], D = [cx - ax + bx, cz - az + bz], y1 = y0 + h, la = 2 * Math.hypot(ax, az), lb = 2 * Math.hypot(bx, bz), side = (P, Q, l) => this.face([[Q[0], y0, Q[1]], [P[0], y0, P[1]], [P[0], y1, P[1]], [Q[0], y1, Q[1]]], [[0, 0], [l, 0], [l, h], [0, h]]);
    if (ax * bz - az * bx < 0) return this.box(cx, y0, cz, ax, az, -bx, -bz, h, faces);
    if (faces & 8) side(A, B, la); if (faces & 1) side(B, C, lb); if (faces & 4) side(C, D, la); if (faces & 2) side(D, A, lb);
    if (faces & 16) this.face([[A[0], y1, A[1]], [D[0], y1, D[1]], [C[0], y1, C[1]], [B[0], y1, B[1]]], [[0, 0], [0, lb], [la, lb], [la, 0]]); if (faces & 32) this.face([[A[0], y0, A[1]], [B[0], y0, B[1]], [C[0], y0, C[1]], [D[0], y0, D[1]]], [[0, 0], [la, 0], [la, lb], [0, lb]]);
  }
}
const area2 = P => { let a = 0; for (let i = 0; i < P.length; i++) { const p = P[i], q = P[(i + 1) % P.length]; a += p[0] * q[1] - q[0] * p[1]; } return a; };
// a pitched roof over a rectangle: centre, unit long axis (ax, az), half length L, half width W, eaves height y, slope t = tan(pitch)
function pitched(K, cx, cz, ax, az, L, W, y, t, hip, over, style, seed, wallC, kind = ROOF) {
  const bx = -az, bz = ax, Lo = L + (hip ? over : over * .7), Wo = W + over, drop = over * t, y0 = y - drop, y1 = y + W * t, c = [cx * 10, cz * 10, ax * L * 10, az * L * 10], at = (u, v, h) => [cx + ax * u + bx * v, h, cz + az * u + bz * v], sl = Wo * Math.sqrt(1 + t * t);
  const R = hip ? Math.max(0, Lo - Wo) : Lo; K.mat(kind, seed, style, ...c);
  K.face([at(Lo, Wo, y0), at(-Lo, Wo, y0), at(-R, 0, y1), at(R, 0, y1)].reverse(), [[R, 0], [-R, 0], [-Lo, sl], [Lo, sl]]); K.face([at(-Lo, -Wo, y0), at(Lo, -Wo, y0), at(R, 0, y1), at(-R, 0, y1)].reverse(), [[R, 0], [-R, 0], [Lo, sl], [-Lo, sl]].map((q, i) => i < 2 ? [-q[0], q[1]] : q));
  if (hip) { const uv = [[0, 0], [-Wo, sl], [Wo, sl]]; K.face([at(R, 0, y1), at(Lo, Wo, y0), at(Lo, -Wo, y0)], uv); K.face([at(-R, 0, y1), at(-Lo, -Wo, y0), at(-Lo, Wo, y0)], uv); }
  else if (wallC) for (const s of [1, -1]) { K.mat(WALL, seed, wallC.style, W * 20, y * 0 + wallC.H * 10, wallC.sea, wallC.st); const f = wallC.floor; K.face([at(s * L, -s * W, y), at(s * L, 0, y1), at(s * L, s * W, y)], [[0, y - f], [W, y1 - f], [2 * W, y - f]]); }
  return { y0, y1, R, at, Lo, Wo, sl };
}
// split a right-angled outline into rectangles: [u0, u1, v0, v1] in the frame of the building; big ones first, overlaps allowed so roofs run into each other
function rects(Q) {
  const snap = k => { const s = [...new Set(Q.map(q => q[k]))].sort((a, b) => a - b), o = []; for (const v of s) { if (o.length && v - o[o.length - 1].a < 1.3) { const g = o[o.length - 1]; g.s += v; g.n++; } else o.push({ a: v, s: v, n: 1 }); } return o.map(g => g.s / g.n); }, us = snap(0), vs = snap(1), near = (s, x) => s.reduce((b, v) => Math.abs(v - x) < Math.abs(b - x) ? v : b, s[0]);
  const P = []; for (const q of Q) { const p = [near(us, q[0]), near(vs, q[1])], l = P[P.length - 1]; if (!l || l[0] !== p[0] || l[1] !== p[1]) P.push(p); } if (P.length > 1 && P[0][0] === P[P.length - 1][0] && P[0][1] === P[P.length - 1][1]) P.pop();
  const nu = us.length - 1, nv = vs.length - 1; if (nu < 1 || nv < 1 || nu > 14 || nv > 14 || P.length < 4) return null; const inn = [], left = []; let cover = 0;
  for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) { const x = (us[i] + us[i + 1]) / 2, y = (vs[j] + vs[j + 1]) / 2; let c = false; for (let a = 0, b = P.length - 1; a < P.length; b = a++) if ((P[a][1] > y) !== (P[b][1] > y) && x < (P[b][0] - P[a][0]) * (y - P[a][1]) / (P[b][1] - P[a][1]) + P[a][0]) c = !c; inn.push(c); left.push(c); if (c) cover += (us[i + 1] - us[i]) * (vs[j + 1] - vs[j]); }
  if (Math.abs(cover - Math.abs(area2(P)) / 2) > cover * .12) return null; const out = [];
  for (let g = 0; g < 7; g++) { let best = null, ba = 0; for (let j0 = 0; j0 < nv; j0++) for (let i0 = 0; i0 < nu; i0++) { let imax = nu; for (let j1 = j0; j1 < nv; j1++) { let i = i0; while (i < imax && inn[j1 * nu + i]) i++; imax = i; if (imax <= i0) break; let fresh = 0; for (let j = j0; j <= j1; j++) for (let q = i0; q < imax; q++) if (left[j * nu + q]) fresh += (us[q + 1] - us[q]) * (vs[j + 1] - vs[j]); const w = us[imax] - us[i0], h = vs[j1 + 1] - vs[j0], a = fresh > 0 ? fresh + w * h * .3 - Math.abs(Math.min(w, h) - 8) * 2 : 0; if (a > ba) { ba = a; best = [i0, imax, j0, j1 + 1]; } } }
    if (!best) break; for (let j = best[2]; j < best[3]; j++) for (let i = best[0]; i < best[1]; i++) left[j * nu + i] = false; out.push([us[best[0]], us[best[1]], vs[best[2]], vs[best[3]]]); }
  return { P, out };
}

export async function create(ctx) {
  const { scene, terrain, camera } = ctx; await loadSkins(ctx.view?.renderer); const L = quality.level, RANGE = [1500, 2200, 2900][L], KEEP = new Set(), more = new Set(); let info = null, keepOut = [], ready = false;
  import('./landmarks.js').then(m => { keepOut = (m.KEEP_OUT || []).map(c => Array.isArray(c) ? { x: c[0], z: c[1], r: c[2] } : c); }).catch(() => {}).finally(() => { ready = true; });
  for (const k of terrain.index.o || []) KEEP.add(k); terrain.bytes('m/index.bin').then(b => { info = JSON.parse(new TextDecoder().decode(b)); for (const k of info.tiles) { more.add(k); KEEP.add(k); } known = [...KEEP].map(k => k.split('_').map(Number)); }).catch(e => { console.warn('towns: only OpenStreetMap houses', e.message); info = { roads: [], vines: [] }; });
  let known = [...KEEP].map(k => k.split('_').map(Number)); const group = new THREE.Group(); group.name = 'towns'; scene.add(group);
  const tiles = new Map(), base = new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG(), lights: true, fog: true, blending: THREE.CustomBlending, blendSrc: THREE.SrcAlphaFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor, uniforms: { ...lightUniforms(), ...photoUniforms(), ...paintUniforms(), ...built.uniforms, uShow: { value: 0 }, tHz: { value: null } } });
  const material = () => { const m = base.clone(), u = m.uniforms; Object.assign(u, seaUniforms(), photoUniforms(), paintUniforms(), built.uniforms); return m; };
  const solid = new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: 'void main() { gl_FragColor = vec4(0.); }', lights: true, fog: true, colorWrite: false, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 2, uniforms: base.uniforms });
  ctx.view.warm?.(new THREE.Mesh(new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array(9), 3)), base)); ctx.view.warm?.(new THREE.Mesh(new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array(9), 3)), solid));

  // ---- loading ----
  let flying = 0; const quit = () => null;
  function load(t) {
    t.state = 1; flying++; const id = key(t.i, t.j), get = d => terrain.bytes(`${d}/${id}.bin`).then(b => JSON.parse(new TextDecoder().decode(b)));
    Promise.all([terrain.has.o.has(id) ? get('o').catch(quit) : null, more.has(id) ? get('m').catch(quit) : null]).then(([a, b]) => { t.list = [...(a || []), ...(b || [])]; plan(t); t.state = 2; }).finally(() => { flying--; });
  }
  // what every other part needs to know of a tile before a wall stands: outlines, density of houses, where nothing may grow
  function plan(t) {
    const X = t.i * S, Z = t.j * S, near = keepOut.filter(c => c.x > X - c.r && c.x < X + S + c.r && c.z > Z - c.r && c.z < Z + S + c.r), H = []; t.mask = new Uint8Array(256 * 256); t.dens = new Uint8Array(32 * 32);
    t.list.forEach((b, n) => { const P = []; let cx = 0, cz = 0; for (let k = 2; k < b.length; k += 2) { P.push([b[k] / 10, b[k + 1] / 10]); cx += b[k] / 10; cz += b[k + 1] / 10; } cx /= P.length; cz /= P.length; if (P.length < 3) return; if (area2(P) < 0) P.reverse(); if (!near.some(c => Math.hypot(cx + X - c.x, cz + Z - c.z) < c.r)) H.push({ type: b[0], dm: b[1], P, cx, cz, n, block: clamp(cz / BS | 0, 0, NB - 1) * NB + clamp(cx / BS | 0, 0, NB - 1) });
      const di = clamp(cx / 32 | 0, 0, 31), dj = clamp(cz / 32 | 0, 0, 31); for (let j = Math.max(0, dj - 2); j <= Math.min(31, dj + 2); j++) for (let i = Math.max(0, di - 2); i <= Math.min(31, di + 2); i++) t.dens[j * 32 + i] = Math.min(255, t.dens[j * 32 + i] + (Math.abs(i - di) + Math.abs(j - dj) < 3 ? 12 : 4));
      let r = 0; for (const p of P) r = Math.max(r, Math.hypot(p[0] - cx, p[1] - cz)); for (let j = Math.max(0, (cz - r) / 4 | 0); j <= Math.min(255, (cz + r) / 4 | 0); j++) for (let i = Math.max(0, (cx - r) / 4 | 0); i <= Math.min(255, (cx + r) / 4 | 0); i++) { const x = i * 4 + 2, y = j * 4 + 2; let c = false; for (let a = 0, q = P.length - 1; a < P.length; q = a++) if ((P[a][1] > y) !== (P[q][1] > y) && x < (P[q][0] - P[a][0]) * (y - P[a][1]) / (P[q][1] - P[a][1]) + P[a][0]) c = !c; if (c) t.mask[j * 256 + i] = 1; } });
    H.sort((a, b) => a.block - b.block); t.houses = H; t.list = null;
  }

  // ---- building ----
  const KB = { x: 69614, z: 26007 }; let sinks = [];
  function* build(t) {
    const K = sinks.pop() || new Sink(); K.nv = K.ni[0] = K.ni[1] = 0; const X = t.i * S, Z = t.j * S, first = [new Uint32Array(NB * NB + 1), new Uint32Array(NB * NB + 1)]; let blk = 0, lo = 1e9, hi = -1e9;
    const town = X < -45000 && Z < -26000 ? 1 : 0; // Strand, Somerset West, Gordon's Bay: more facebrick, more tiles
    const grade = new Array(4); let done = 0;
    for (const h of t.houses) {
      while (blk < h.block) { blk++; first[0][blk] = K.ni[0]; first[1][blk] = K.ni[1]; }
      const y = house(K, t, h, X, Z, town, grade); lo = Math.min(lo, y); hi = Math.max(hi, y); if (++done % 24 === 0) yield;
    }
    while (blk < NB * NB) { blk++; first[0][blk] = K.ni[0]; first[1][blk] = K.ni[1]; }
    yield; const g = new THREE.BufferGeometry(), n = K.nv; g.setAttribute('position', new THREE.BufferAttribute(K.p.slice(0, n * 3), 3)); g.setAttribute('normal', new THREE.BufferAttribute(K.n.slice(0, n * 4), 4, true)); g.setAttribute('aUV', new THREE.BufferAttribute(K.u.slice(0, n * 2), 2)); g.setAttribute('aA', new THREE.BufferAttribute(K.a.slice(0, n * 4), 4)); g.setAttribute('aC', new THREE.BufferAttribute(K.c.slice(0, n * 4), 4));
    const T = n > 65535 ? Uint32Array : Uint16Array; g.setIndex(new THREE.BufferAttribute(new T(K.ix[0].subarray(0, K.ni[0])), 1)); const g2 = new THREE.BufferGeometry(); for (const k in g.attributes) g2.setAttribute(k, g.attributes[k]); g2.setIndex(new THREE.BufferAttribute(new T(K.ix[1].subarray(0, K.ni[1])), 1));
    g.boundingSphere = g2.boundingSphere = new THREE.Sphere(new THREE.Vector3(S / 2, (lo + hi) / 2, S / 2), 760 + (hi - lo) / 2); sinks.push(K);
    const m = material(); t.shell = new THREE.Mesh(g, m); t.trim = new THREE.Mesh(g2, m); for (const q of [t.shell, t.trim]) { q.position.set(X, 0, Z); q.updateMatrixWorld(); q.matrixAutoUpdate = false; q.receiveShadow = true; q.castShadow = L > 0; q.visible = false; group.add(q); } t.trim.castShadow = L > 1; const dm = solid.clone(); dm.uniforms = m.uniforms; t.ghost = [t.shell, t.trim].map(q => { const g = new THREE.Mesh(q.geometry, dm); g.position.copy(q.position); g.updateMatrixWorld(); g.matrixAutoUpdate = false; g.visible = false; g.renderOrder = 60; group.add(g); return g; });
    t.first = first; t.mid = (lo + hi) / 2; t.half = (hi - lo) / 2; t.y = new Float32Array(NB * NB).fill(NaN); for (const h of t.houses) if (isNaN(t.y[h.block])) t.y[h.block] = h.y; t.m = m; t.born = 0; t.tris = (K.ni[0] + K.ni[1]) / 3; t.state = 4;
  }
  function house(K, t, h, X, Z, town, gr) {
    const { P } = h, sd = hash2(X + (h.cx * 10 | 0), Z + (h.cz * 10 | 0)), r = k => hash2((sd * 1e6 | 0) + k * 131, 7), seed = sd * 255 | 0, A = Math.abs(area2(P)) / 2; K.part = 0;
    let lo = 1e9, hi = -1e9; for (const p of P) { const y = terrain.heightAt(X + p[0], Z + p[1]); lo = Math.min(lo, y); hi = Math.max(hi, y); } const drop = hi - lo, floor = Math.min(lo + drop * .46 + .2, lo + 2.6); h.y = floor; if (lo < .7 || drop > 7) return floor; // the outline hangs over the sea or a cliff: leave it to the photograph
    // the frame: along the longest side
    const type = h.type === 0 && A > 420 && town && X + h.cx < -57000 && Z + h.cz > -36000 && terrain.shoreAt(X + h.cx, Z + h.cz) < 170 ? 2 : A > 2500 && (t.dens[clamp(h.cz / 32 | 0, 0, 31) * 32 + clamp(h.cx / 32 | 0, 0, 31)] < 60 || h.type === 0 || Z < -36000) ? 1 : h.type; // the flats along the beach front of Strand; packing sheds and plant tunnels in the fields
    let bi = 0, bl = 0; for (let i = 0; i < P.length; i++) { const a = P[i], b = P[(i + 1) % P.length], l = Math.hypot(b[0] - a[0], b[1] - a[1]); if (l > bl) { bl = l; bi = i; } } let ax = (P[(bi + 1) % P.length][0] - P[bi][0]) / (bl || 1), az = (P[(bi + 1) % P.length][1] - P[bi][1]) / (bl || 1); const bx = -az, bz = ax;
    const Q = P.map(p => { const x = p[0] - h.cx, z = p[1] - h.cz; return [x * ax + z * az, x * bx + z * bz]; }); let D = rects(Q);
    // what sort of house
    const dens = t.dens[clamp(h.cz / 32 | 0, 0, 31) * 32 + clamp(h.cx / 32 | 0, 0, 31)], cottage = Math.hypot(X + h.cx - KB.x, Z + h.cz - KB.z) < 330 && A < 220, tiny = A < 62 && dens > 150, shed = A < 34;
    let st = 1, style = 0, roof = 0, t0 = .42; const f = r(1);
    if (type === 2) { style = 4; st = h.dm >= 90 ? Math.min(16, Math.round(h.dm / 30)) : A > 500 ? 3 + f * 3 | 0 : 2 + f * 2 | 0; } else if (type === 1) style = 3; else if (cottage) style = 2; else if (r(2) < (town ? .30 : .12)) style = 1;
    if (type === 0) st = tiny || shed || cottage ? 1 : A > 900 ? (r(3) < .5 ? 2 : 1) : r(3) < (A > 260 ? .55 : A > 160 ? .36 : A > 100 ? .16 : .04) ? 2 : 1; const H = type === 1 ? (A > 2500 ? 4.4 : A > 500 ? 5.4 : 3.6) : type === 3 ? 4.6 : tiny || shed ? 2.35 : cottage ? 2.45 : st * 2.75 + .12;
    let flat = type === 2 && f < .75 || type === 0 && !cottage && (A > 1500 ? f < .5 : tiny ? f < .15 : f < (st > 1 ? .24 : .10)); if (type === 1 && f < .3) flat = true; if (!D) flat = true;
    if (cottage) { roof = r(4) < .72 ? 2 : 1; t0 = roof === 2 ? .95 : .6; } else if (type === 1) { roof = 1; t0 = .22; } else if (tiny || shed) { roof = 1; t0 = .24; } else if (type === 3) { roof = r(4) < .5 ? 0 : 1; t0 = .95; } else { roof = r(4) < (town ? .64 : .44) ? 0 : r(4) > .93 ? 3 : 1; t0 = roof === 1 ? (r(5) < .4 ? .14 + .12 * r(24) : .5 + .24 * r(24)) : .34 + r(5) * .26; if (!town && r(6) < .035) { roof = 2; t0 = .95; } }
    const mono = type === 0 && !cottage && !flat && D && D.out.length < 3 && roof === 1 && t0 < .3 && r(25) < .6; if (mono) t0 = .09 + .09 * r(26);
    const hipped = type === 0 && !cottage && !tiny && roof !== 2 && r(7) < .5 || roof === 2 && !cottage, eave = floor + H, over = flat ? 0 : cottage ? .22 : shed || tiny ? .18 : .28 + .5 * r(27);
    // walls, from the outline
    const W = D ? D.P.map(q => [h.cx + q[0] * ax + q[1] * bx, h.cz + q[0] * az + q[1] * bz]) : P; if (area2(W) < 0) W.reverse(); const y0 = lo - 1.2 - drop * .7, top = flat ? eave + (type === 2 ? .9 : .45) : eave; let seaI = 0, seaV = -2; const cs = terrain.shoreAt(X + h.cx, Z + h.cz), sx = terrain.shoreAt(X + h.cx + 60, Z + h.cz) - cs, sz = terrain.shoreAt(X + h.cx, Z + h.cz + 60) - cs, sl = Math.hypot(sx, sz) || 1, facing = cs < 900;
    for (let i = 0; i < W.length; i++) { const a = W[i], b = W[(i + 1) % W.length], dx = b[0] - a[0], dz = b[1] - a[1], l = Math.hypot(dx, dz); if (l < .1) continue; const nx = dz / l, nz = -dx / l, sea = facing ? clamp(-(nx * sx + nz * sz) / sl) : .15; if (l > 3 && sea * (1 + l * .02) > seaV) { seaV = sea * (1 + l * .02); seaI = i; }
      const deep = clamp(floor - Math.min(terrain.heightAt(X + a[0], Z + a[1]), terrain.heightAt(X + b[0], Z + b[1]), terrain.heightAt(X + (a[0] + b[0]) / 2, Z + (a[1] + b[1]) / 2)), 0, 9); K.mat(WALL, seed, style, l * 10, H * 10, sea * 1000, (type === 1 ? (H > 5 ? 2 : 1) : type === 3 ? 1 : st) + 32 * Math.round(deep * 10)); K.face([[b[0], y0, b[1]], [a[0], y0, a[1]], [a[0], top, a[1]], [b[0], top, b[1]]], [[l, y0 - floor], [0, y0 - floor], [0, top - floor], [l, top - floor]]); }
    let peak = top, main = null;
    if (flat) {
      const C = W.map(p => new THREE.Vector2(p[0], p[1])), F = THREE.ShapeUtils.triangulateShape(C, []); K.mat(FLAT, seed, 0, h.cx * 10, h.cz * 10, ax * bl * 4, az * bl * 4); const y = eave + .05, ids = W.map(p => K.v(p[0], y, p[1], 0, 1, 0, p[0], p[1])); for (const q of F) { const a = W[q[0]], b = W[q[1]], c = W[q[2]], s = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]); s > 0 ? K.tri(ids[q[0]], ids[q[2]], ids[q[1]]) : K.tri(ids[q[0]], ids[q[1]], ids[q[2]]); }
      K.part = 1; K.mat(TRIM, seed, r(8) < .25 && type === 0 ? 1 : 0); const w = .22; // the inside and the top of the parapet
      for (let i = 0; i < W.length; i++) { const a = W[i], b = W[(i + 1) % W.length], dx = b[0] - a[0], dz = b[1] - a[1], l = Math.hypot(dx, dz); if (l < .5) continue; const nx = dz / l, nz = -dx / l; K.box((a[0] + b[0]) / 2 - nx * w / 2, y, (a[1] + b[1]) / 2 - nz * w / 2, dx / 2, dz / 2, nx * (w / 2 + .03), nz * (w / 2 + .03), top - y + .06, 28); }
      if (A > 260) { K.part = 0; const u = (r(9) - .5) * bl * .4, k = type === 2 ? 1 : .55; K.mat(WALL, seed, 3, 40, 26, 0, 0); if (D) { const q = D.out[0], cu = (q[0] + q[1]) / 2 + (q[1] - q[0]) * (r(9) - .5) * .4, cv = (q[2] + q[3]) / 2; K.box(h.cx + cu * ax + cv * bx, y, h.cz + cu * az + cv * bz, ax * 2.4 * k, az * 2.4 * k, bx * 1.8 * k, bz * 1.8 * k, 2.6 * k); } }
    } else for (let g = 0; g < D.out.length; g++) {
      const q = D.out[g]; let u = (q[0] + q[1]) / 2, v = (q[2] + q[3]) / 2, hu = (q[1] - q[0]) / 2, hv = (q[3] - q[2]) / 2, dx = ax, dz = az, cx = h.cx + u * ax + v * bx, cz = h.cz + u * az + v * bz; if (hv > hu) { [hu, hv] = [hv, hu]; dx = bx; dz = bz; } const tt = Math.min(t0, (type === 3 ? 7 : roof === 2 ? 5 : 3.4) / hv), hip = hipped && hu > hv * 1.02 || (hu < hv * 1.15 && !cottage && !tiny && roof === 0);
      if (mono) { // one plane, high towards the view or the street
        const e = r(28) < .5 ? 1 : -1, bx2 = -dz, bz2 = dx, at = (u, v, y) => [cx + dx * u + bx2 * v, y, cz + dz * u + bz2 * v], U = hu + over * .7, V = hv + over, rise = v => eave + (v * e + hv) * t0 - g * .012, P = [at(-U, V, rise(V)), at(U, V, rise(V)), at(U, -V, rise(-V)), at(-U, -V, rise(-V))], uv = [[-U, 0], [U, 0], [U, 2 * V], [-U, 2 * V]], hi = e * hv, top1 = eave + 2 * hv * t0;
        K.part = 0; K.mat(ROOF, seed, roof, cx * 10, cz * 10, dx * hu * 10, dz * hu * 10); K.face(P, uv); K.mat(WALL, seed, style, hu * 20, H * 10, 0, st); const wall = (a, b, ya, yb) => { K.face([[b[0], eave, b[2]], [a[0], eave, a[2]], [a[0], ya, a[2]], [b[0], yb, b[2]]], [[1, H], [0, H], [0, H + ya - eave], [1, H + yb - eave]]); };
        for (const s2 of [1, -1]) { const a = at(s2 * hu, -e * hv, 0), b = at(s2 * hu, e * hv, 0); s2 * e > 0 ? wall(b, a, top1, eave) : wall(a, b, eave, top1); } { const a = at(-hu, hi, 0), b = at(hu, hi, 0); e > 0 ? wall(b, a, top1, top1) : wall(a, b, top1, top1); }
        K.part = 1; K.mat(TRIM, seed, r(8) < .5 ? 1 : 0); for (let q = 0; q < 4; q++) { const a = P[q], b = P[(q + 1) % 4], lo2 = p => [p[0], p[1] - .2, p[2]]; K.face([lo2(b), lo2(a), a, b].reverse(), [[0, 0], [4, 0], [4, .2], [0, .2]]); K.face([lo2(b), lo2(a), a, b], [[0, 0], [4, 0], [4, .2], [0, .2]]); } K.part = 0; peak = Math.max(peak, top1); continue; }
      const R = pitched(K, cx, cz, dx, dz, hu, hv, eave - g * .012, tt, hip, over, roof, seed, { style, H, sea: 100, st, floor }); peak = Math.max(peak, R.y1); if (!main) main = { ...R, hu, hv, cx, cz, dx, dz, hip, tt, style: roof };
      if (g > 2 || tiny || shed) continue; K.part = 1; const th = roof === 2 ? .30 : .16; K.mat(roof === 2 ? WOOD : TRIM, seed, r(8) < .35 ? 1 : 0); // edge of the roof, seen from the side
      const c = [[R.Lo, R.Wo], [-R.Lo, R.Wo], [-R.Lo, -R.Wo], [R.Lo, -R.Wo]]; for (let e = 0; e < 4; e++) { const a = c[e], b = c[(e + 1) % 4]; if (e % 2 === 0 || hip) K.face([R.at(a[0], a[1], R.y0 - th), R.at(b[0], b[1], R.y0 - th), R.at(b[0], b[1], R.y0), R.at(a[0], a[1], R.y0)], [[0, 0], [4, 0], [4, .2], [0, .2]]); else for (const [p0, p1, h0, h1] of [[a, [a[0], 0], R.y0, R.y1], [[a[0], 0], b, R.y1, R.y0]]) K.face([R.at(p0[0], p0[1], h0 - th), R.at(p1[0], p1[1], h1 - th), R.at(p1[0], p1[1], h1), R.at(p0[0], p0[1], h0)], [[0, 0], [2, 0], [2, .2], [0, .2]]); }
      if (!hip && g < 2 && (cottage || type === 3 || r(10) < (town ? .12 : .28))) { K.mat(TRIM, seed, 0); for (const s of [1, -1]) for (const w of [1, -1]) { // white gable walls standing proud of the roof, the oldest habit of the Cape
        const o = .32, u0 = s * (hu - .28), u1 = s * (hu + .04), P0 = (u, v, k) => R.at(u, v, R.y1 - Math.abs(v) * tt + k), a = P0(u0, 0, o), b = P0(u1, 0, o), e = P0(u1, w * (hv + .06), o), d = P0(u0, w * (hv + .06), o), F = (A, uv) => { if (s * w < 0) A.reverse(); K.face(A, uv); }, uv = [[0, 0], [.3, 0], [.3, 4], [0, 4]]; F([a, b, e, d].reverse(), uv); F([P0(u0, 0, -.1), a, d, P0(u0, w * (hv + .06), -.1)].reverse(), uv); F([b, P0(u1, 0, -.35), P0(u1, w * (hv + .06), -.35), e].reverse(), uv); F([P0(u0, w * (hv + .06), -.35), d, e, P0(u1, w * (hv + .06), -.35)].reverse(), uv); } }
      K.part = 0;
    }
    if (type === 2 && st > 1) { K.part = 1; const a = W[seaI], b = W[(seaI + 1) % W.length], dx = b[0] - a[0], dz = b[1] - a[1], l = Math.hypot(dx, dz), nx = dz / l, nz = -dx / l, n = Math.max(1, Math.round(l / 7)); if (l > 6) for (let s = 1; s < st; s++) for (let k = 0; k < n; k++) { const f0 = (k + .5) / n, cx = a[0] + dx * f0 + nx * .7, cz = a[1] + dz * f0 + nz * .7, yy = floor + s * 2.75 - .1, hl = l / n * .42 / l; K.mat(TRIM, seed, 0); K.box(cx, yy, cz, dx * hl, dz * hl, nx * .75, nz * .75, .2, 63); K.mat(r(12) < .5 ? GLASS : TRIM, seed, 0); K.box(cx + nx * .72, yy + .2, cz + nz * .72, dx * hl, dz * hl, nx * .03, nz * .03, .95, 31); } }
    if (main && !shed && !tiny) { K.part = 1; const m = main;
      if (!cottage && r(13) < .30) { // a braai chimney up the outside of a wall, or only a flue
        const i = r(14) * W.length | 0, a = W[i], b = W[(i + 1) % W.length], l = Math.hypot(b[0] - a[0], b[1] - a[1]); if (l > 3 && r(15) < .6) { const ux = (b[0] - a[0]) / l, uz = (b[1] - a[1]) / l, k = l * (.2 + .6 * r(16)), px = a[0] + ux * k + uz * .3, pz = a[1] + uz * k - ux * .3, hh = Math.min(peak - floor + .5, H + 2.2), w = .45 + .35 * r(17); K.mat(WALL, seed, 3, 4, 10, 0, 1); K.box(px, y0, pz, ux * w, uz * w, uz * .32, -ux * .32, floor - y0 + hh * .62, 15); K.box(px, floor + hh * .62, pz, ux * w * .6, uz * w * .6, uz * .28, -ux * .28, hh * .38, 15); K.mat(TRIM, seed, 1); K.box(px, floor + hh, pz, ux * w * .7, uz * w * .7, uz * .34, -ux * .34, .1); }
        else { const p = m.at(m.hu * (r(16) - .5), m.hv * .4, 0), y = m.y1 - m.hv * .4 * m.tt - .1; K.mat(TRIM, seed, r(17) < .5 ? 1 : 4); K.box(p[0], y, p[2], .1, 0, 0, .1, 1.1, 15); K.box(p[0], y + 1.1, p[2], .19, 0, 0, .19, .12); } }
      else if (r(13) < (cottage ? .9 : roof === 2 ? .8 : .62)) { const s = r(14) < .5 ? 1 : -1, u = cottage ? s * (m.hu - .35) : s * m.hu * (.2 + .5 * r(15)), v = cottage ? 0 : m.hv * .35 * (r(16) < .5 ? 1 : -1), p = m.at(u, v, 0), y = m.y1 - Math.abs(v) * m.tt - .5, w = cottage ? .55 : .42; K.mat(STONE, seed, 0); const ch = cottage ? 1.3 + .4 * r(29) : 1.2 + .9 * r(29); K.box(p[0], y, p[2], m.dx * .36, m.dz * .36, -m.dz * w, m.dx * w, ch); K.mat(TRIM, seed, 0); K.box(p[0], y + ch, p[2], m.dx * .43, m.dz * .43, -m.dz * (w + .07), m.dx * (w + .07), .1); if (r(17) < .5) { K.mat(TRIM, seed, 1); K.box(p[0], y + ch + .1, p[2], m.dx * .13, m.dz * .13, -m.dz * .13, m.dx * .13, .35); } }
      if (type === 0 && A > 75 && r(18) < (cottage ? .5 : .55)) { // a stoep on the side that sees the sea: lean-to roof on posts, floor, low wall
        const a = W[seaI], b = W[(seaI + 1) % W.length], dx = b[0] - a[0], dz = b[1] - a[1], l = Math.hypot(dx, dz), nx = dz / l, nz = -dx / l, d = 1.9 + 1.5 * r(23), hl = Math.min(.46, .22 + r(19) * .3), cx = (a[0] + b[0]) / 2, cz = (a[1] + b[1]) / 2; if (l > 5) { const yw = floor + 2.62, yo = floor + 2.2, e = (s, o, y) => [cx + dx * hl * s + nx * o, y, cz + dz * hl * s + nz * o]; const deck = st > 1 && r(20) < .5, y1 = deck ? floor + 2.72 : yw, y2 = deck ? floor + 2.72 : yo;
          if (deck) { K.mat(TRIM, seed, 0); K.box(cx + nx * d / 2, y1 - .16, cz + nz * d / 2, dx * hl, dz * hl, nx * d / 2, nz * d / 2, .2, 63); K.mat(GLASS, seed, 0); K.box(cx + nx * (d - .06), y1 + .04, cz + nz * (d - .06), dx * hl, dz * hl, nx * .02, nz * .02, .95, 31); }
          else { K.mat(ROOF, seed, 1, h.cx * 10, h.cz * 10, ax * bl * 4, az * bl * 4); K.face([e(-1, d, y2), e(1, d, y2), e(1, 0, y1), e(-1, 0, y1)].reverse(), [[-hl * l, 0], [hl * l, 0], [hl * l, d], [-hl * l, d]]); K.mat(TRIM, seed, 0); K.face([e(-1, d, y2 - .16), e(1, d, y2 - .16), e(1, d, y2), e(-1, d, y2)].reverse(), [[0, 0], [0, 1], [1, 1], [1, 0]]); K.face([e(-1, d, y2 - .02), e(1, d, y2 - .02), e(1, 0, y1 - .02), e(-1, 0, y1 - .02)], [[0, 0], [0, 1], [1, 1], [1, 0]]); }
          const n = Math.max(2, Math.round(hl * 2 * l / 3.2) + 1); K.mat(cottage || r(21) < .6 ? TRIM : WOOD, seed, 0); for (let k = 0; k < n; k++) { const s = -1 + 2 * (k + (k ? k === n - 1 ? -.03 : 0 : .03)) / (n - 1), p = e(s, d - .14, 0), w = cottage ? .16 : .08; K.box(p[0], y0, p[2], dx / l * w, dz / l * w, nx * w, nz * w, y2 - .12 - y0, 15); } K.mat(STONE, seed, 0); K.box(cx + nx * d / 2, y0, cz + nz * d / 2, dx * (hl + .01), dz * (hl + .01), nx * (d / 2 + .1), nz * (d / 2 + .1), floor - .06 - y0, 31); } } }
    if (type === 0 && !cottage && !shed && L) extras(K, t, h, X, Z, { W, A, r, seed, floor, y0, H, main, style, seaI, ax, az, sty: st, town });
    if (type === 0 && !tiny && !shed && drop < 3) garden(K, t, h, X, Z, { W, A, r, seed, town, cottage, dens });
    if (type === 3 && main && A > 180) { K.part = 0; const m = main, p = m.at(m.hu + 1.2, 0, 0), w = 1.7, hh = H + 6.5; K.mat(WALL, seed, 2, 34, hh * 10, 0, 0); K.box(p[0], y0, p[2], m.dx * w, m.dz * w, -m.dz * w, m.dx * w, floor - y0 + hh, 15); pitched(K, p[0], p[2], m.dx, m.dz, w, w, floor + hh, 2.4, true, .2, 1, seed, null, TRIM); }
    K.part = 0; return peak;
  }

  // what people add in fifty years: a garage, a lean-to, a porch, a carport, water tanks, a solar geyser. No house gets them all, few get none
  function extras(K, t, h, X, Z, { W, A, r, seed, floor, y0, H, main, style, seaI, sty }) {
    const E = W.map((a, i) => { const b = W[(i + 1) % W.length], l = Math.hypot(b[0] - a[0], b[1] - a[1]); return { a, b, i, l, ux: (b[0] - a[0]) / l, uz: (b[1] - a[1]) / l }; }).filter(e => e.l > 3 && e.i !== seaI).sort((p, q) => q.l - p.l), G = (x, z) => terrain.heightAt(X + x, Z + z);
    const at = (e, u, v) => [e.a[0] + e.ux * u + e.uz * v, e.a[1] + e.uz * u - e.ux * v], free = (e, u0, u1, v) => { for (const u of [u0, (u0 + u1) / 2, u1]) for (const k of [1.6, v * .6 + 1, v + .4]) { const [x, z] = at(e, u, k), i = x / 4 | 0, j = z / 4 | 0; if (x < 1 || z < 1 || x > S - 1 || z > S - 1 || t.mask[j * 256 + i] || Math.abs(G(x, z) - floor) > 1.7) return false; } return true; };
    let used = -1; const s2 = (seed * 7 + 31) & 255;
    if (A > 95 && r(50) < .5) for (const e of E.slice(0, 4)) { const w = r(51) < .45 ? 5.8 : 3.3, d = 4.6 + 1.6 * r(52), u0 = r(53) < .5 ? .1 : Math.max(.1, e.l - w - .1); if (e.l < w * .8 || !free(e, u0, u0 + w, d)) continue; used = e.i; // garage: flat behind a parapet, or a lean-to
      const g = Math.min(floor, Math.max(G(...at(e, u0, d)), G(...at(e, u0 + w, d))) + .1), hh = 2.55 + .3 * r(54), c = at(e, u0 + w / 2, d / 2), low = r(55) < .5 ? .5 : 0, P = (u, v, y) => { const p = at(e, u, v); return [p[0], y, p[1]]; }; K.part = 0; const side = (p, q, yp, yq, st5, l) => { K.mat(WALL, r(56) < .8 ? seed : s2, st5, l * 10, hh * 10, 0, 1); K.face([[q[0], y0, q[2]], [p[0], y0, p[2]], [p[0], yp, p[2]], [q[0], yq, q[2]]], [[l, y0 - g], [0, y0 - g], [0, yp - g], [l, yq - g]]); }, f = g + hh - low, b = g + hh + (low ? .1 : 0), u1 = u0 + w;
      side(P(u0, d, 0), P(u1, d, 0), f, f, 5, w); side(P(u0, 0, 0), P(u0, d, 0), b, f, 3.0, d); side(P(u1, d, 0), P(u1, 0, 0), f, b, 3.0, d); const o = low ? .2 : 0; K.mat(low ? ROOF : FLAT, seed, low ? 1 : 0, c[0] * 10, c[1] * 10, e.ux * w * 5, e.uz * w * 5); K.face([P(u0 - o, d + o, f + .03 - (low ? 0 : .18)), P(u1 + o, d + o, f + .03 - (low ? 0 : .18)), P(u1 + o, 0, b + .03), P(u0 - o, 0, b + .03)].reverse(), [[u0, d], [u1, d], [u1, 0], [u0, 0]].reverse()); break; }
    K.part = 1; const at2 = E.filter(e => e.i !== used);
    if (r(60) < .22 && at2[0]) { const e = at2[0], w = 3 + 2.6 * r(61), d = 4.8, u0 = (e.l - w) * r(62); if (e.l > w && free(e, u0, u0 + w, d)) { const c = at(e, u0 + w / 2, d / 2 + .1), y = floor + 2.25 + .2 * r(63); K.mat(TRIM, seed, 3); K.box(c[0], y, c[1], e.ux * w / 2, e.uz * w / 2, e.uz * d / 2, -e.ux * d / 2, .07, 63); K.mat(r(64) < .5 ? WOOD : TRIM, seed, 1); for (const u of [u0 + .15, u0 + w - .15]) for (const v of [.4, d - .1]) { const p = at(e, u, v); K.box(p[0], G(...p) - .3, p[1], e.ux * .06, e.uz * .06, e.uz * .06, -e.ux * .06, y - G(...p) + .3, 15); } } } // carport of shade cloth
    if (r(65) < .34 && at2.length) { const e = at2[at2.length - 1], n = r(66) < .25 ? 2 : 1, R = .75 + .35 * r(67), hh = 1.5 + .9 * r(68); for (let k = 0; k < n; k++) { const [x, z] = at(e, .3 + R + k * (2 * R + .2), R + .25), g = G(x, z) - .1; if (Math.abs(g - floor) > 2) break; K.mat(TRIM, seed, 2); const N = 9, ring = (rr, y, ny) => Array.from({ length: N + 1 }, (_, i) => { const a = i / N * 6.2832; return K.v(x + Math.sin(a) * rr, y, z + Math.cos(a) * rr, Math.sin(a) * (1 - ny), ny, Math.cos(a) * (1 - ny), a * R, y - g); }), q = [ring(R, g, 0), ring(R, g + hh, .1), ring(R * .82, g + hh + .2, .7), ring(.02, g + hh + .3, 1)]; for (let j = 0; j < 3; j++) for (let i = 0; i < N; i++) K.quad(q[j][i], q[j][i + 1], q[j + 1][i + 1], q[j + 1][i]); } } // rain tanks
    if (main && r(70) < .24) { // solar geyser: its panel and its drum lie on whichever slope looks north
      const m = main, s = -m.dx > 0 === true ? 1 : -1, nz = m.dx * s; if (nz < -.3 || Math.abs(m.dx) < .3) { const v = m.hv * .45 * s, u = m.hu * (r(71) - .5), y = m.y1 - Math.abs(v) * m.tt + .12, k = Math.sqrt(1 + m.tt * m.tt), P = (a, b, l) => { const p = m.at(u + a, v + b * s, 0); return [p[0], y - b * m.tt + l, p[2]]; }; const F = [P(-1, .85 / k, .05), P(1, .85 / k, .05), P(1, -.85 / k, .05), P(-1, -.85 / k, .05)]; K.mat(GLASS, seed, 0); K.face(s > 0 ? F : F.reverse(), [[0, 0], [2, 0], [2, 1.7], [0, 1.7]]); const c = P(0, -1.1 / k, .1); K.mat(TRIM, seed, r(72) < .6 ? 0 : 4); for (let i = 0; i < 6; i++) { const a = i / 6 * 6.2832, b = (i + 1) / 6 * 6.2832, q = (e, w) => [c[0] + m.dx * e * .8 - m.dz * Math.cos(w) * .24, c[1] + .24 + Math.sin(w) * .24, c[2] + m.dz * e * .8 + m.dx * Math.cos(w) * .24]; K.face([q(1, a), q(-1, a), q(-1, b), q(1, b)], [[0, 0], [1.6, 0], [1.6, .2], [0, .2]]); } } }
    if (main && at2.length && sty < 2 && main.y1 - floor > 3.6 && r(75) < .3) { const e = at2[r(76) * Math.min(3, at2.length) | 0], w = 1.3 + .8 * r(77), u = e.l * (.25 + .5 * r(78)), d = .9 + r(79); if (e.l > 5 && free(e, u - w, u + w, d)) { const c = at(e, u, d / 2 - .2), P = (a, v, y) => { const p = at(e, u + a, v); return [p[0], y, p[1]]; }, y = floor + H, k = main.tt; K.part = 0; K.mat(WALL, seed, style, w * 20, H * 10, 900, 1); K.box(c[0], y0, c[1], e.ux * w, e.uz * w, e.uz * (d / 2 + .2), -e.ux * (d / 2 + .2), y - y0, 11); K.face([P(w, d, y), P(-w, d, y), P(0, d, y + w * k)], [[0, H], [w * 2, H], [w, H + w * k]]); K.face([P(-w, d, y), P(w, d, y), P(0, d, y + w * k)], [[0, H], [w * 2, H], [w, H + w * k]]); // a gable over the front door or a bay
      K.mat(ROOF, seed, main.style ?? 0, c[0] * 10, c[1] * 10, e.uz * w * 10, -e.ux * w * 10); const o = .25, b = -w * .9; for (const s of [1, -1]) { const F = [P(s * (w + o), d + o, y - o * k), P(s * (w + o), b, y - o * k), P(0, b, y + w * k), P(0, d + o, y + w * k)]; K.face(s > 0 ? F : F.reverse(), s > 0 ? [[0, w * 1.2], [d, w * 1.2], [d, 0], [0, 0]] : [[0, 0], [d, 0], [d, w * 1.2], [0, w * 1.2]]); } } }
    K.part = 0;
  }

  // what lies round a house: a lawn with its bed, a pool with the bigger ones, a white or brick wall along the street side
  function garden(K, t, h, X, Z, { W, A, r, seed, town, cottage, dens }) {
    const free = (x, z) => { const i = x / 4 | 0, j = z / 4 | 0; return x > 1 && z > 1 && x < S - 1 && z < S - 1 && !t.mask[j * 256 + i] && terrain.shoreAt(X + x, Z + z) > 26; }, G = (x, z) => terrain.heightAt(X + x, Z + z); K.part = 1; let wet = false;
    const E = W.map((a, i) => { const b = W[(i + 1) % W.length]; return [Math.hypot(b[0] - a[0], b[1] - a[1]), i]; }).filter(e => e[0] > 5.5).sort((a, b) => b[0] - a[0]).slice(0, 4); let n = 0;
    for (const [l, i] of E) { if (n > 1) break; const a = W[i], b = W[(i + 1) % W.length], ux = (b[0] - a[0]) / l, uz = (b[1] - a[1]) / l, nx = uz, nz = -ux, len = Math.min(l + 3, 17), d = cottage ? 3.2 : 4.6 + r(30 + i) * 3, cx = (a[0] + b[0]) / 2, cz = (a[1] + b[1]) / 2, at = (u, v) => [cx + ux * u + nx * v, cz + uz * u + nz * v];
      const o0 = .4, clear = [[-.5, 1], [0, 1], [.5, 1], [-.5, .5], [0, .5], [.5, .5]].every(([u, v]) => free(...at(u * len, 2.6 + v * d))); if (!clear || r(34 + i) < (cottage ? .5 : .2)) continue;
      const patch = (kind, u0, u1, v0, v1, lift) => { const q = [[u0, v0], [u0, v1], [u1, v1], [u1, v0]].map(p => at(...p)), y = q.map(p => G(...p) + lift); K.mat(kind, seed, 0, (u1 - u0) * 10, (v1 - v0) * 10); const P = q.map((p, k) => [p[0], y[k], p[1]]), uv = [[0, 0], [0, v1 - v0], [u1 - u0, v1 - v0], [u1 - u0, 0]]; K.face(P, uv); };
      patch(LAWN, -len / 2, len / 2, o0, o0 + d, .05); n++;
      if (!wet && A > 125 && len > 9 && d > 5 && r(38) < (town ? .32 : .16)) { wet = true; const u = (r(39) - .5) * (len - 8.5); patch(POOL, u - 3.6, u + 3.6, o0 + d - 4.6, o0 + d - .3, .10); }
      if (dens > 60 && n === 1 && r(40) < (cottage ? .3 : town ? .72 : .4)) { // the yard: from the wall of the house, round the lawn, with a gate in it, and back to the house. All of it or nothing
        const hh = cottage ? .7 + .4 * r(41) : .9 + .9 * r(41), e = Math.min(len / 2 + .3, l / 2 - .1), f = o0 + d + .3, g0 = -e + 2 * e * (.15 + .6 * r(43)), g1 = Math.min(e, g0 + (r(44) < .5 ? 1.1 : 3)), path = [[-e, -.1], [-e, f], [g0, f], null, [g1, f], [e, f], [e, -.1]].map(p => p && at(...p)), hs = path.map(p => p && G(...p)), all = hs.filter(y => y !== null); if (Math.max(...all) - Math.min(...all) > 2.2) continue;
        const kind = r(42) < (town ? .4 : .2) ? STONE : r(42) > .86 ? WOOD : TRIM, w = kind === WOOD ? .035 : .11; for (let q = 0; q < path.length - 1; q++) { const p0 = path[q], p1 = path[q + 1]; if (!p0 || !p1) continue; const L2 = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]); if (L2 < .3) continue; const k = Math.ceil(L2 / 4), ox = -(p1[1] - p0[1]) / L2 * w, oz = (p1[0] - p0[0]) / L2 * w; K.mat(kind, seed, kind === TRIM && r(45) < .2 ? 1 : 0);
          for (let c = 0; c < k; c++) { const u0 = c / k, u1 = (c + 1) / k, x0 = p0[0] + (p1[0] - p0[0]) * u0, z0 = p0[1] + (p1[1] - p0[1]) * u0, x1 = p0[0] + (p1[0] - p0[0]) * u1, z1 = p0[1] + (p1[1] - p0[1]) * u1, y0 = G(x0, z0), y1 = G(x1, z1), l2 = L2 / k, a = (s, y, m) => [(m ? x1 : x0) + ox * s, y, (m ? z1 : z0) + oz * s], uv = [[u0 * L2, -.4], [u0 * L2 + l2, -.4], [u0 * L2 + l2, hh], [u0 * L2, hh]];
            K.face([a(1, y0 - .4, 0), a(1, y1 - .4, 1), a(1, y1 + hh, 1), a(1, y0 + hh, 0)], uv); K.face([a(-1, y1 - .4, 1), a(-1, y0 - .4, 0), a(-1, y0 + hh, 0), a(-1, y1 + hh, 1)], uv); K.face([a(1, y0 + hh, 0), a(1, y1 + hh, 1), a(-1, y1 + hh, 1), a(-1, y0 + hh, 0)], uv); } } } }
    K.part = 0;
  }

  // ---- every frame ----
  const skins = new Map(), frustum = new THREE.Frustum(), pv = new THREE.Matrix4(), ball = new THREE.Sphere(), look = new THREE.Vector3(), aim = new THREE.Vector3(); let zoom = 1, tick = 0, job = null, jobT = null;
  const api = { tiles, group, S, skins, get info() { return info; }, at(x, z) { return tiles.get(key(Math.floor(x / S), Math.floor(z / S))); }, stats: { ms: 0, worst: 0, calls: 0, tris: 0 }, frustum,
    // something in the picture under this place that stands there already, or how built-up it is (0..1)
    blocked(x, z) { const t = api.at(x, z); if (!t?.mask) return false; const i = Math.floor((x / S - t.i) * 256), j = Math.floor((z / S - t.j) * 256); return !!t.mask[j * 256 + i]; }, density(x, z) { const t = api.at(x, z); return t?.dens ? t.dens[Math.floor((z / S - t.j) * 32) * 32 + Math.floor((x / S - t.i) * 32)] / 255 : 0; } };
  api.reserved = (x, z) => { for (const c of keepOut) { const dx = x - c.x, dz = z - c.z; if (dx * dx + dz * dz < c.r * c.r) return true; } return false; };
  const nearTo = (x, z) => { const p = camera.position, d = Math.hypot(clamp(p.x, x, x + S) - p.x, clamp(p.z, z, z + S) - p.z); if (zoom < 1.5) return d; return Math.min(d, Math.max(Math.hypot(clamp(aim.x, x, x + S) - aim.x, clamp(aim.z, z, z + S) - aim.z) * 3, d / zoom)); };
  let scatter = null; import('./scatter.js').then(m => { scatter = m.createScatter({ ...ctx, towns: api }); api.scatter = scatter; }).catch(e => console.error('scatter', e.stack || e));
  function update(dt, t, env) {
    const T0 = performance.now(); camera.getWorldDirection(look); zoom = 50 / camera.fov; if (zoom > 1.5) aim.copy(camera.position).addScaledVector(look, look.y < -.005 ? Math.min(9000, camera.position.y / -look.y) : 3000);
    skins.clear(); for (const m of terrain.group.children) { const u = m.material.uniforms; if (u && u.uSize.value === S) skins.set(key(Math.round(m.position.x / S), Math.round(m.position.z / S)), m); }
    if (ready && info && tick++ % 8 === 0) for (const [i, j] of known) { const id = key(i, j), d = nearTo(i * S, j * S), q = tiles.get(id); if (!q) { if (d < RANGE && flying < 4) { const n = { i, j, state: 0, d }; tiles.set(id, n); load(n); } } else { q.d = d; if (d > RANGE * 1.35 + 300 && q !== jobT && q.state !== 1) { if (q.shell) { group.remove(q.shell, q.trim, ...q.ghost); q.shell.geometry.dispose(); q.trim.geometry.dispose(); q.m.dispose(); q.hzT?.dispose(); } tiles.delete(id); } } }
    if (!job) { let b = null; for (const q of tiles.values()) if (q.state === 2 && (!b || q.d < b.d) && skins.has(key(q.i, q.j))) b = q; if (b) { if (b.houses.length) { jobT = b; b.state = 3; job = build(b); } else b.state = 5; } }
    if (job) { const end = performance.now() + (dt ? 2.5 : 30); let r; do r = job.next(); while (!r.done && performance.now() < end); if (r.done) job = jobT = null; }
    pv.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse); frustum.setFromProjectionMatrix(pv); const p = camera.position, far = [1.6, 2.0, 2.4][L] / U.uPixel.value, near = [.16, .26, .36][L] / U.uPixel.value; let calls = 0, tris = 0;
    for (const q of tiles.values()) if (q.state === 4) {
      const X = q.i * S, Z = q.j * S, skin = skins.get(key(q.i, q.j)); let a0 = -1, a1 = 0, b0 = -1, b1 = 0; ball.center.set(X + S / 2, q.mid, Z + S / 2); ball.radius = 740 + q.half;
      if (skin && q.d < far * 1.1 && frustum.intersectsSphere(ball)) for (let b = 0; b < NB * NB; b++) { if (q.first[0][b + 1] === q.first[0][b]) continue; const y = q.y[b], cx = X + (b % NB + .5) * BS, cz = Z + ((b / NB | 0) + .5) * BS, d = Math.hypot(cx - p.x, y - p.y, cz - p.z); if (d > far) continue; ball.center.set(cx, y, cz); ball.radius = 125; if (!frustum.intersectsSphere(ball)) continue; if (a0 < 0) a0 = b; a1 = b + 1; if (d < near + 90) { if (b0 < 0) b0 = b; b1 = b + 1; } }
      q.shell.visible = a0 >= 0; q.trim.visible = b0 >= 0; if (a0 < 0) { for (const g of q.ghost) g.visible = false; continue; } const s = q.first[0][a0], e = q.first[0][a1]; q.shell.geometry.setDrawRange(s, e - s); calls++; tris += (e - s) / 3; if (b0 >= 0) { const s = q.first[1][b0], e = q.first[1][b1]; q.trim.geometry.setDrawRange(s, e - s); calls++; tris += (e - s) / 3; }
      for (let g = 0; g < q.ghost.length; g++) q.ghost[g].visible = g ? q.trim.visible : true; if (!q.born) q.born = T0; const u = q.m.uniforms, v = skin.material.uniforms; for (const k of PHOTO_KEYS) { const c = v[k].value; if (c?.isVector4) u[k].value.copy(c); else u[k].value = c; } if (v.tG) { u.tG.value = v.tG.value; u.uTG.value.copy(v.uTG.value); u.uPaint.value = v.uPaint.value; } const show = u.uShow.value = clamp((T0 - q.born) / 450 + .05); if (q.show !== show) { q.show = show; const o = show < 1 ? 61 : 0; /* after the ground, which is drawn at 10 to 50 */ if (!o) { group.remove(...q.ghost); q.ghost[0].material.dispose(); q.ghost = []; } q.shell.renderOrder = o; q.trim.renderOrder = o + .5; q.shell.castShadow = L > 0 && show > .5; q.trim.castShadow = L > 1 && show > .5; } // blends over the ground, then is solid; no dither
      if (q.hzOf !== skin.geometry) { q.hzOf = skin.geometry; const g = skin.geometry, w = Math.round(S / (g.attributes.position.getX(1) || 1)) + 1; q.hzT?.dispose(); q.hzT = u.tHz.value = new THREE.DataTexture(g.attributes.hz.array.slice(0, w * w * 4), w, w); q.hzT.minFilter = q.hzT.magFilter = THREE.LinearFilter; q.hzT.needsUpdate = true; } // the skyline at every point of the ground's own mesh
    }
    api.stats.calls = calls; api.stats.tris = tris; const ms = performance.now() - T0; api.stats.ms += (ms - api.stats.ms) * .05; if (dt) api.stats.worst = Math.max(api.stats.worst, ms);
    scatter?.update(dt, t, env);
  }
  return Object.assign(api, { items: [], update });
}
