// The skin of the world: one material for mountains, fynbos, beaches, surf and open sea. Colour comes from satellite and aerial pictures;
// everything finer than those pictures, and everything that moves, is made here.
import * as THREE from 'three';
import { FOG_GLSL } from '../render/fog.js';
import { SEA_GLSL, seaUniforms } from './sea.js';
import { LAND_GLSL } from './land.js';
import { quality } from '../shared.js';

// Shared by terrain and buildings. Shadow of the mountains: the height of the skyline towards three bearings of the morning sun travels with each vertex.
export const HORIZON_GLSL = /* glsl */`
float mountainShade(vec3 hz) { // hz: tan of the skyline's elevation towards azimuth 118, 105 and 92 degrees
  float az = degrees(atan(uSunDir.x, -uSunDir.z)); float k = clamp((118. - az) / 13., 0., 2.); float h = k < 1. ? mix(hz.x, hz.y, k) : mix(hz.y, hz.z, k - 1.);
  float e = uSunDir.y / max(length(uSunDir.xz), .001); return smoothstep(h - .022, h + .040, e + .004); }
`;
const VERT = /* glsl */`
attribute vec3 hz; varying vec3 vRel, vHz, vN; varying vec2 vUv0, vP; varying float vY; uniform vec3 uAnchor; uniform float uSize, uSink, uOpen; uniform sampler2D tAux; uniform vec4 uTX;
#include <common>
#include <fog_pars_vertex>
#include <shadowmap_pars_vertex>
void main() {
  vec3 objectNormal = normal, transformedNormal = normalMatrix * normal; vN = normal; vHz = hz; vUv0 = position.xz / uSize;
  vP = position.xz + (modelMatrix[3].xz - uAnchor.xz);
  vec4 worldPosition = modelMatrix * vec4(position, 1.);
  if (uOpen < .5 && worldPosition.y < 5. && worldPosition.y > .1) { // the grid of heights cuts the low bank of a lagoon into steps: lay it down along the waterline itself. Bays with swell in them keep their rocks
    vec4 q = textureLod(tAux, vUv0 * uTX.xy + uTX.zw, 0.); float m = (q.r * 255. - 128.) * 2.; worldPosition.y = mix(worldPosition.y, min(worldPosition.y, .61 + max(m - 1.5, 0.) * .11), smoothstep(.12, .02, q.a) * smoothstep(5., 3., worldPosition.y)); }
  vY = worldPosition.y; vec2 far = worldPosition.xz - cameraPosition.xz;
  worldPosition.y -= dot(far, far) / 14.8e6 + (uSink > 0. ? 700. * (1. - smoothstep(uSink - 2600., uSink - 500., length(far))) : 0.); // the far sheet stays below the detailed tiles;                      // the round earth, with a little refraction
  vec4 mvPosition = viewMatrix * worldPosition; gl_Position = projectionMatrix * mvPosition; vRel = worldPosition.xyz - cameraPosition;
  #include <shadowmap_vertex>
  #include <fog_vertex>
}`;
const FRAG = scans => /* glsl */`
uniform vec4 fogDensity[6]; uniform vec3 fogColor; uniform sampler2D tA, tB, tAux; uniform vec4 uTA, uTB, uTX, uTG; uniform sampler2D tG, tBody; uniform vec4 uTW; uniform float uBody, uPaint; uniform float uMix, uFine, uOpen, uBlur, uRes;
varying vec3 vRel, vHz, vN; varying vec2 vUv0, vP; varying float vY;
#include <common>
#include <packing>
#include <lights_pars_begin>
#include <shadowmap_pars_fragment>
#include <shadowmask_pars_fragment>
${FOG_GLSL}
${SEA_GLSL}
${HORIZON_GLSL}
vec3 photo(sampler2D t, vec4 T, float bias) { vec3 c = texture2D(t, vUv0 * T.xy + T.zw, bias).rgb; return c * c * (c * .305306 + .682171) + c * .012523; }
vec3 photoLod(sampler2D t, vec4 T, float lod) { vec3 c = textureLod(t, vUv0 * T.xy + T.zw, max(lod, 0.)).rgb; return c * c * (c * .305306 + .682171) + c * .012523; }
// a tile that never shows: the noise is cut into patches along the level lines of a slower noise k, each patch reads another part of the tile
vec2 dPx, dPy;                                                     // of vP, taken before any branch: inside one the card may not know them, and draws a dotted line
vec4 patchOf(vec2 q, vec2 dx, vec2 dy, float i) { float a = i * 2.4; vec2 r = vec2(cos(a), sin(a)); mat2 M = mat2(r.x, r.y, -r.y, r.x); return textureGrad(tGrain, M * q + i * vec2(.7549, .5698), M * dx, M * dy); }
vec4 grain(vec2 p, float L, float k) { float l = k * 11., i = floor(l); vec2 dx = dPx / L, dy = dPy / L, q = p / L + org(L); return mix(patchOf(q, dx, dy, i), patchOf(q, dx, dy, i + 1.), smoothstep(.2, .8, l - i)); }
vec4 noise(vec2 p, float L) { return textureGrad(tGrain, p / L + org(L), dPx / L, dPy / L); }
${scans.glsl}
${LAND_GLSL(quality.level)}
void main() {
  dPx = dFdx(vP); dPy = dFdy(vP); vec2 dUx = dFdx(vUv0), dUy = dFdy(vUv0);
  vec2 dY = vec2(dFdx(vY), dFdy(vY)); float dist = length(vRel), px = uPixel * dist; vec3 V = -vRel / dist;
  vec4 aux = uOpen > .5 ? vec4(0., 1., 0., 1.) : texture2D(tAux, vUv0 * uTX.xy + uTX.zw);
  if (uOpen < .5) { vec2 n = vec2(textureSize(tAux, 0)), q = (vUv0 * uTX.xy + uTX.zw) * n - .5, d = fwidth(q); if (max(d.x, d.y) < .03) { ivec2 i = ivec2(floor(q)), m = ivec2(n) - 1; vec2 f = fract(q); ivec2 a = clamp(i, ivec2(0), m), b = clamp(i + 1, ivec2(0), m); aux = mix(mix(texelFetch(tAux, a, 0), texelFetch(tAux, ivec2(b.x, a.y), 0), f.x), mix(texelFetch(tAux, ivec2(a.x, b.y), 0), texelFetch(tAux, b, 0), f.x), f.y); } } // through the long lens the graphics card's 256 steps between two points of the map would show as stairs
  float s = (aux.r * 255. - 128.) * 2.;                             // metres to the shore, positive on land
  vec2 vG = vP + uOrg.xz; float k0 = noise(vP, 331.).r, k1 = noise(vP + 12., 61.).a; vec4 g1 = grain(vP, 47., k0), g2 = textureLod(tGrain, vec2(0.), 9.), g3 = g2; if (px < 9.) g2 = grain(vP, 6.3, k1); if (px < 2.5) g3 = grain(vP, 1.9, fract(g1.r + k1 * 1.3)); // farther off they are even anyway
  s += (g1.r - .5) * 7. + (g2.r - .5) * 1.6;                         // a shoreline is never smooth
  vec3 wide = photo(tB, uTB, 0.), near = wide;
  if (uFine > .5) { // aerial photograph: its detail, in the colours of the satellite. The blue haze of the aerial camera comes off first
    vec3 hz0 = vec3(.022, .032, .042), a0 = max(photo(tA, uTA, 0.) - hz0, .002), a1 = max(photoLod(tA, uTA, uBlur) - hz0, .008), w1 = photoLod(tB, uTB, uRes);
    near = mix(wide, w1 * min(a0 / a1, vec3(5.)), uMix); }
  float shade = mountainShade(vHz) * getShadowMask(); vec3 col = vec3(0.), land = vec3(0.);
  float water = smoothstep(.6, -.6, s);
  if (water < 1.) { // ---- land ----
    float photoed = uFine * uMix; Land G = landAt(near, aux, s, px, k0, k1, g1, g2, g3, dY, dUx, dUy, photoed); float sand = G.sand, rock = G.rock, veg = G.veg, f1 = 1. - smoothstep(1., 9., px); vec3 al = G.al, n = G.n;
    float nl = max(dot(n, uSunDir), 0.), soft = max(dot(n, normalize(uSunDir + vec3(0., .6, 0.))), 0.);
    float trans = veg * pow(max(dot(-V, uSunDir), 0.), 3.) * .30 * f1;                          // leaves lit from behind
    vec3 lit = uSunColor * shade * (nl * .88 + soft * .10 + trans) + uSkyColor * (.55 + .45 * n.y) * G.ao;
    float swash = 5. + 4. * sin(uTime * .55 + vG.x * .013 + g1.r * 4.) + 2. * sin(uTime * .31 + vG.y * .021), wet = sand * smoothstep(swash + 7., swash, s) * smoothstep(3., 1., vY) + rock * smoothstep(5., 0., vY) * .6 * smoothstep(30., 8., s);
    al *= 1. - .48 * wet; col = al * lit;
    if (wet > .02) { vec3 R = reflect(-V, vec3(0., 1., 0.)); float fr = .02 + .98 * pow(1. - max(V.y, 0.), 5.); col = mix(col, skyAt(R, fogDensity), wet * sand * min(fr + .05, .6)); float gl = pow(max(dot(normalize(V + uSunDir), vec3(0., 1., 0.)), 0.), 260.); col += uSunColor * shade * gl * wet * sand * 1.4; }
    float lace = smoothstep(swash + .6, swash - 1.2, s) * sand * smoothstep(3., 1., vY); col = mix(col, vec3(.80) * (uSunColor * shade * max(uSunDir.y + .15, 0.) + uSkyColor), lace * (.35 + .6 * g2.g)); // the last thin sheet of a wave
    land = col;
  }
  if (water > 0.) { // ---- sea ----
    float expo = uOpen > .5 ? 1. : aux.g, deep = -s, kelp = uOpen > .5 ? 0. : aux.b; Sea w = seaGrad(vP, expo, dPx, dPy); float surf = uOpen > .5 ? 1. : aux.a;
    vec2 toShore = vec2(0.); if (uOpen < .5) { vec2 st = vUv0 * uTX.xy + uTX.zw; vec2 e = 1.5 / vec2(textureSize(tAux, 0)); toShore = vec2(textureLod(tAux, st + vec2(e.x, 0.), 0.).r - textureLod(tAux, st - vec2(e.x, 0.), 0.).r, textureLod(tAux, st + vec2(0., e.y), 0.).r - textureLod(tAux, st - vec2(0., e.y), 0.).r); float l = length(toShore); toShore = l > .001 ? toShore / l : vec2(0.); }
    // the picture gives the body colour: turquoise over sand, ink over deep rock. Its own waves are blurred away, except in the surf, where they are real
    float f3w = 1. - smoothstep(.02, .3, px), surfZone = smoothstep(95., 25., deep) * step(uOpen, .5); vec3 body = uBody > .5 ? textureLod(tBody, vUv0 * uTW.xy + uTW.zw, 0.).rgb : photoLod(tB, uTB, 3.), close = uFine > .5 ? near : wide; if (uBody > .5) body *= body;
    float lum0 = dot(body, vec3(.3, .5, .2)); body = mix(body, close, surfZone * .7); float lum = dot(close, vec3(.3, .5, .2)); float white = smoothstep(.05, .22, lum - lum0) * surfZone * smoothstep(.05, .35, surf);            // foam that was there when the picture was taken
    body.g = min(body.g, body.b * 1.02 + .006); body.r = min(body.r, body.g * .72); body = min(body * vec3(.62, .66, .74), vec3(.052, .150, .178) + white * vec3(.10, .16, .16)); { float l = dot(body, vec3(.25, .55, .2)); body = mix(body, l * vec3(.62, 1.02, 1.30), .42) * .96; }   // water here is jade and slate, not swimming pool
    float sandy = uOpen > .5 ? 0. : smoothstep(.030, .075, lum0) * (1. - kelp) * smoothstep(170., 40., deep), fc = sandy * (1. - smoothstep(.035, .14, px));
    if (fc > .01) { // shallow sand through clear water: ripples on the bottom, and the net of light the wavelets throw on it
      vec2 q = vP + w.slope * 5.; float c1 = textureLod(tGrain, (q + uTime * .21) / 6.4 + org(6.4), 2.6).r, c2 = textureLod(tGrain, (q.yx * vec2(1., -1.) - uTime * .17) / 5. + org(5.).yx * vec2(1., -1.), 2.6).r, net = 1. - smoothstep(.0, .08, abs(c1 - c2)); net *= net; float rp = sin(dot(vG + w.slope * 3., vec2(.47, .88)) * 7.4 + g1.r * 14. + g2.r * 5.) * smoothstep(.35, .6, k1);
      body *= 1. + fc * ((net - .20) * .30 * shade + rp * .055 + (g3.r - .5) * .22); }
    // swell stands up as it reaches the shallows and breaks in lines that follow the coast
    float torn = g2.g * .42 + g1.g * .30 + g3.g * .22 * f3w + g1.r * .30 + g2.r * .16; white *= .82 + .18 * sin(uTime * .7 + g1.r * 9. + k0 * 6.);
    float brk = 0., curl = 0., relief = 0., foam = smoothstep(1.08 - white * .62, 1.40 - white * .52, torn + .22) * smoothstep(.0, .15, white);
    if (deep < 230. && uOpen < .5 && surf > .03) {
      float wander = (textureLod(tGrain, vP / 610. + org(610.), 3.).r - .5) * 2.8 + (g1.r - .5) * .35, L = 24. + .19 * deep, ph = 5.26 * log(1. + max(deep, 0.) * .00792) + uTime * .105 + wander, f = fract(ph), set = .45 + .55 * sin(floor(ph) * 2.4 + wander * 1.3 + uTime * .02); // the waves crowd together as the water shoals
      float open_ = smoothstep(.05, .75, surf); set *= .45 + .55 * open_; set = clamp(set + 1.5 * (textureLod(tGrain, vP / 390. + org(390.) + floor(ph) * .37, 1.).r - .5) * open_, .0, 1.15);     // a wave breaks here and not there
      float zone = smoothstep(210., 95., deep) * open_, fr = f + (g1.r - .5) * .09 + (g2.r - .5) * .05 * f3w, face = exp(-pow((f - .22) * (f < .22 ? 13. : 8.), 2.));
      float bar = 165. * set * (.62 + .76 * g1.a), age = clamp((bar - deep) / 62., 0., 1.5) * open_ * step(.10, set), born = smoothstep(.0, .10, age);   // metres out where this piece of this wave falls; the longer ago, the wider its white water
      w.slope += toShore * (face * 1.5 - exp(-pow((f - .38) * 7., 2.)) * .7) * -.22 * zone * (.4 + .6 * set) * (1. - .6 * born); w.h += face * 2. * zone;
      float back_ = fr - .185, wide_ = .022 + .085 * min(age, 1.), roll = born * smoothstep(.0, .016, back_) * smoothstep(wide_ * 1.9, wide_ * .3, back_ - (torn - .75) * .16);   // the roller: a sharp ragged front towards the beach, dissolving behind
      float tail = born * smoothstep(.0, .05, back_) * exp(-max(back_, 0.) * mix(8., 2.3, min(age, 1.))) * (.55 + .45 * set), net2 = g2.g * .55 + g1.g * .33 + g3.g * .26 * f3w + (g1.r - .5) * .5;   // the lace left behind it, thinner with every metre
      brk = max(roll, tail * .8); foam += max(roll * smoothstep(-.1, .32, torn - .42 + roll * .35), smoothstep(.86 - tail * .62, 1.16 - tail * .60, net2 + .16) * smoothstep(.02, .2, tail));
      float lip = zone * (1. - born) * smoothstep(.45, .85, set) * exp(-pow((fr - .20) * 42., 2.)); foam += lip * smoothstep(.6, .95, torn + set * .2) * .6;                         // the crest just before it falls
      curl = zone * smoothstep(.15, .5, set) * exp(-pow((fr - .150) * 26., 2.)) * (.45 + .55 * born); relief = roll;                                                               // the hollow face under the lip lies in its own shade
      body = mix(body, body * .8 + vec3(.035, .060, .060), clamp(tail * 1.1, 0., .8));                                                                                            // water full of air
      float suds = noise(vP + 650., 210.).r; foam += smoothstep(8. + 34. * suds, 0., deep) * open_ * smoothstep(.25, .8, g2.g * .5 + g1.g * .5 + suds * .3) * (.5 + .5 * sin(uTime * .5 + wander * 6.));     // suds along rocks and beach
      body += vec3(.018, .060, .052) * face * zone * set * set * (1. - brk); body *= 1. - .42 * curl;                                                            // light through the standing wave
    }
    float gusty = noise(vP + uTime * 1.36, 1700.).r, caps = smoothstep(.0, .22, w.pinch - 1.16 + uWind.z * .14 + (gusty - .5) * .7) * smoothstep(.3, .8, expo) * smoothstep(.2, .6, uWind.z); foam += caps * smoothstep(.25, .8, g2.g * .6 + g3.r * .6) * .9;
    if (kelp > .05) { kelp *= smoothstep(.08, .25, expo); float bed = smoothstep(.45, .75, g1.r * .6 + g2.r * .5) * kelp; body = mix(body, vec3(.030, .026, .012), bed * .75); w.slope *= 1. - .6 * kelp; w.var += bed * .004; }
    col = seaLight(body, w, V, shade, fogDensity); foam = clamp(foam, 0., 1.);
    vec3 fl = (uSunColor * shade * max(uSunDir.y * .85 + .14, 0.) + uSkyColor * .95) * vec3(.80, .83, .84) * (.60 + .34 * g2.r + .22 * g3.r * f3w + .20 * g1.r + .03 * w.h) * (1. - relief * .38 * smoothstep(.62, .30, g2.a * .5 + g3.r * .3 * f3w + g1.a * .35)); col = mix(col, fl, foam * .93);
    col = mix(land, col, water);
  }
  gl_FragColor = vec4(col, 1.);
  { vec4 a = atmosphere(cameraPosition, vRel, fogDensity); gl_FragColor.rgb = mix(gl_FragColor.rgb, a.rgb, a.a); }
}`;
export const blank = (() => { let t; return () => { if (!t) { t = new THREE.DataTexture(new Uint8Array([10, 34, 48, 255]), 1, 1); t.needsUpdate = true; } return t; }; })();
export function surfaceMaterial(scans) {
  const m = new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: (scans.land ??= FRAG(scans)), lights: true, fog: true, uniforms: { ...THREE.UniformsUtils.clone(THREE.UniformsLib.lights), fogDensity: { value: null }, fogColor: { value: new THREE.Color() }, ...seaUniforms(), ...scans.uniforms, tRel: { value: blank() }, uTR: { value: new THREE.Vector4(1, 1, 0, 0) }, uRel: { value: 0 },
    tA: { value: blank() }, tB: { value: blank() }, tAux: { value: blank() }, tBody: { value: blank() }, uTW: { value: new THREE.Vector4(1, 1, 0, 0) }, uBody: { value: 0 }, uTA: { value: new THREE.Vector4(1, 1, 0, 0) }, uTB: { value: new THREE.Vector4(1, 1, 0, 0) }, uTX: { value: new THREE.Vector4(1, 1, 0, 0) }, tG: { value: blank() }, uTG: { value: new THREE.Vector4(1, 1, 0, 0) }, uPaint: { value: 0 }, uMix: { value: 0 }, uFine: { value: 0 }, uBlur: { value: 6 }, uRes: { value: 0 }, uOpen: { value: 0 }, uSize: { value: 4096 }, uSink: { value: 0 } } });
  return m;
}
