// The skin of the world: one material for mountains, fynbos, beaches, surf and open sea. Colour comes from satellite and aerial pictures;
// everything finer than those pictures, and everything that moves, is made here.
import * as THREE from 'three';
import { FOG_GLSL } from '../render/fog.js';
import { SEA_GLSL, seaUniforms } from './sea.js';

// Shared by terrain and buildings. Shadow of the mountains: the height of the skyline towards three bearings of the morning sun travels with each vertex.
export const HORIZON_GLSL = /* glsl */`
float mountainShade(vec3 hz) { // hz: tan of the skyline's elevation towards azimuth 118, 105 and 92 degrees
  float az = degrees(atan(uSunDir.x, -uSunDir.z)); float k = clamp((118. - az) / 13., 0., 2.); float h = k < 1. ? mix(hz.x, hz.y, k) : mix(hz.y, hz.z, k - 1.);
  float e = uSunDir.y / max(length(uSunDir.xz), .001); return smoothstep(h - .012, h + .022, e + .004); }
`;
const VERT = /* glsl */`
attribute vec3 hz; varying vec3 vRel, vHz, vN; varying vec2 vUv0, vP; varying float vY; uniform vec3 uAnchor; uniform float uSize, uSink;
#include <common>
#include <fog_pars_vertex>
#include <shadowmap_pars_vertex>
void main() {
  vec3 objectNormal = normal, transformedNormal = normalMatrix * normal; vN = normal; vHz = hz; vUv0 = position.xz / uSize;
  vP = position.xz + (modelMatrix[3].xz - uAnchor.xz);
  vec4 worldPosition = modelMatrix * vec4(position, 1.); vY = worldPosition.y; vec2 far = worldPosition.xz - cameraPosition.xz;
  worldPosition.y -= dot(far, far) / 14.8e6 + (uSink > 0. ? 700. * (1. - smoothstep(uSink - 2600., uSink - 500., length(far))) : 0.); // the far sheet stays below the detailed tiles;                      // the round earth, with a little refraction
  vec4 mvPosition = viewMatrix * worldPosition; gl_Position = projectionMatrix * mvPosition; vRel = worldPosition.xyz - cameraPosition;
  #include <shadowmap_vertex>
  #include <fog_vertex>
}`;
const FRAG = /* glsl */`
uniform vec4 fogDensity[6]; uniform vec3 fogColor; uniform sampler2D tA, tB, tAux; uniform vec4 uTA, uTB, uTX; uniform float uMix, uFine, uOpen, uBlur, uRes;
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
void main() {
  float dist = length(vRel), px = uPixel * dist; vec3 V = -vRel / dist;
  vec4 aux = uOpen > .5 ? vec4(0., 1., 0., 1.) : texture2D(tAux, vUv0 * uTX.xy + uTX.zw);
  float s = (aux.r * 255. - 128.) * 2.;                             // metres to the shore, positive on land
  vec4 g1 = texture2D(tGrain, vP / 47.), g2 = texture2D(tGrain, vP / 6.3), g3 = texture2D(tGrain, vP / .9);
  s += (g1.r - .5) * 7. + (g2.r - .5) * 1.6;                         // a shoreline is never smooth
  vec3 wide = photo(tB, uTB, 0.), near = wide;
  if (uFine > .5) { // aerial photograph: its detail, in the colours of the satellite. The blue haze of the aerial camera comes off first
    vec3 hz0 = vec3(.022, .032, .042), a0 = max(photo(tA, uTA, 0.) - hz0, .002), a1 = max(photoLod(tA, uTA, uBlur) - hz0, .008), w1 = photoLod(tB, uTB, uRes);
    near = mix(wide, w1 * min(a0 / a1, vec3(5.)), uMix); }
  float shade = mountainShade(vHz) * getShadowMask(); vec3 col = vec3(0.), land = vec3(0.);
  float water = smoothstep(.6, -.6, s);
  if (water < 1.) { // ---- land ----
    float sand = aux.g, rock = aux.b, veg = clamp(1. - sand - rock, 0., 1.); vec3 al = near;
    float f1 = 1. - smoothstep(1., 9., px), f2 = 1. - smoothstep(.12, 1.3, px), f3 = 1. - smoothstep(.02, .16, px), h = 0.; vec2 dn = vec2(0.);
    if (uFine * uMix < .99) { // no photograph here: kloofs, bands of rock and thickets at the scale of a mountainside
      vec4 m1 = texture2D(tGrain, vP / 730.), m2 = texture2D(tGrain, vP / 190.); float k = (1. - uFine * uMix) * (1. - smoothstep(20., 90., px)), steep = smoothstep(.97, .80, vN.y), r2 = (m1.a - .45) * .7 + (m2.a - .45) * .8;
      al *= 1. + k * (r2 * (.35 + .9 * steep) + (m2.r - .5) * .7 * veg) * (1. - sand); float q0 = 7.; dn += k * steep * vec2(m2.a - texture2D(tGrain, vP / 190. + vec2(q0 / 190., 0.)).a, m2.a - texture2D(tGrain, vP / 190. + vec2(0., q0 / 190.)).a) * 1.7; }
    // finer than the picture: clumps and gaps in fynbos, ledges and cracks in sandstone, ripples in sand
    float clump = (g2.r - .5) * 1.6 * f2 + (g3.r - .5) * .9 * f3 + (g1.r - .5) * .5 * f1, crack = (g2.a - .45) * 1.1 * f2 + (g3.a - .45) * .8 * f3 + (g1.a - .45) * .6 * f1;
    al *= 1. + veg * clump * .85 + rock * crack * .8 + sand * ((g3.b - .5) * .18 * f3 + (g1.r - .5) * .10 * f1);
    al = mix(al, al * vec3(1.12, 1.06, .78), veg * smoothstep(.55, .75, g2.g) * f2 * .35);    // restios among the darker proteas
    float e = max(px * 1.5, .06); vec2 q = vP / 6.3, qq = vP / .9;
    if (f2 > .01) { float a = g2.r * veg + g2.a * rock, bx = texture2D(tGrain, q + vec2(e / 6.3, 0.)).r * veg + texture2D(tGrain, q + vec2(e / 6.3, 0.)).a * rock, bz = texture2D(tGrain, q + vec2(0., e / 6.3)).r * veg + texture2D(tGrain, q + vec2(0., e / 6.3)).a * rock; dn += vec2(a - bx, a - bz) / e * (1.1 * veg + 1.5 * rock) * f2; }
    dn.x += sand * cos((vP.x * .83 + vP.y * .55 + g1.r * 5.) * 8.) * .10 * f3;
    vec3 n = normalize(vN + vec3(dn.x, 0., dn.y) * .8);
    float nl = max(dot(n, uSunDir), 0.), soft = max(dot(n, normalize(uSunDir + vec3(0., .6, 0.))), 0.);
    float trans = veg * pow(max(dot(-V, uSunDir), 0.), 3.) * .35 * f1;                          // leaves lit from behind
    vec3 lit = uSunColor * shade * (nl * .8 + soft * .16 + trans) + uSkyColor * (.55 + .45 * n.y) * (1. - veg * .25 * (1. - g2.r) * f2);
    al = min(al * mix(vec3(.78, .84, .94), vec3(.70, .90, 1.12), veg) * (1. - .22 * sand), vec3(.58));
    float swash = 5. + 4. * sin(uTime * .55 + vP.x * .013 + g1.r * 4.) + 2. * sin(uTime * .31 + vP.y * .021), wet = sand * smoothstep(swash + 7., swash, s) * smoothstep(3., 1., vY) + rock * smoothstep(5., 0., vY) * .6 * smoothstep(30., 8., s);
    al *= 1. - .48 * wet; col = al * lit;
    if (wet > .02) { vec3 R = reflect(-V, vec3(0., 1., 0.)); float fr = .02 + .98 * pow(1. - max(V.y, 0.), 5.); col = mix(col, skyAt(R, fogDensity), wet * sand * min(fr + .05, .6)); float gl = pow(max(dot(normalize(V + uSunDir), vec3(0., 1., 0.)), 0.), 260.); col += uSunColor * shade * gl * wet * sand * 1.4; }
    float lace = smoothstep(swash + .6, swash - 1.2, s) * sand * smoothstep(3., 1., vY); col = mix(col, vec3(.80) * (uSunColor * shade * max(uSunDir.y + .15, 0.) + uSkyColor), lace * (.35 + .6 * g2.g)); // the last thin sheet of a wave
    land = col;
  }
  if (water > 0.) { // ---- sea ----
    float expo = uOpen > .5 ? 1. : aux.g, deep = -s, kelp = uOpen > .5 ? 0. : aux.b; Sea w = sea(vP, expo);
    vec2 toShore = vec2(0.); if (uOpen < .5) { vec2 st = vUv0 * uTX.xy + uTX.zw; float e = 1.5 / 512.; toShore = vec2(texture2D(tAux, st + vec2(e, 0.)).r - texture2D(tAux, st - vec2(e, 0.)).r, texture2D(tAux, st + vec2(0., e)).r - texture2D(tAux, st - vec2(0., e)).r); float l = length(toShore); toShore = l > .001 ? toShore / l : vec2(0.); }
    // the picture gives the body colour: turquoise over sand, ink over deep rock. Its own waves are blurred away, except in the surf, where they are real
    float surfZone = smoothstep(95., 25., deep) * step(uOpen, .5); vec3 body = photo(tB, uTB, 3.2), close = uFine > .5 ? near : photo(tB, uTB, 1.);
    float lum0 = dot(body, vec3(.3, .5, .2)); body = mix(body, close, surfZone * .7); float lum = dot(close, vec3(.3, .5, .2)); float white = smoothstep(.05, .22, lum - lum0) * surfZone;            // foam that was there when the picture was taken
    body.g = min(body.g, body.b * 1.02 + .006); body.r = min(body.r, body.g * .72); body = min(body * vec3(.62, .66, .74), vec3(.055, .175, .205) + white * .4);
    // swell stands up as it reaches the shallows and breaks in lines that follow the coast
    float brk = 0., foam = white * (.35 + .4 * g2.g + .25 * sin(uTime * .8 + g1.r * 9.) * g1.g);
    if (deep < 230. && uOpen < .5 && expo > .12) {
      float wander = (texture2D(tGrain, vP / 610.).r - .5) * 5. + (g1.r - .5) * .7, L = mix(24., 62., smoothstep(20., 200., deep)), ph = deep / L + uTime * .105 + wander, f = fract(ph), set = .45 + .55 * sin(floor(ph) * 2.4 + wander * 1.3 + uTime * .02);
      float zone = smoothstep(210., 95., deep) * expo, face = exp(-pow((f - .24) * 9., 2.)), breaks = smoothstep(120. * set + 10., 60. * set, deep) * expo;
      w.slope += toShore * (face * 2. - exp(-pow((f - .40) * 7., 2.))) * -.20 * zone * (.4 + .6 * set); w.h += face * 2. * zone;
      brk = breaks * smoothstep(.17, .24, f) * exp(-(f - .2) * 4.2) * step(.12, set); float torn = g2.g * .55 + g1.g * .5 + g1.r * .5;
      foam += brk * smoothstep(.28, .85, torn + brk * .75) * 1.15 + breaks * face * .9 * smoothstep(.35, .7, g1.r + set * .4);
      float suds = texture2D(tGrain, vP / 210. + 3.1).r; foam += smoothstep(8. + 34. * suds, 0., deep) * expo * smoothstep(.25, .8, g2.g * .5 + g1.g * .5 + suds * .3) * (.5 + .5 * sin(uTime * .5 + wander * 6.));     // suds along rocks and beach
      body += vec3(.02, .10, .095) * face * zone * (1. - brk);                                                            // light through the standing wave
    }
    float gusty = texture2D(tGrain, vP / 1700. + uTime * .0008).r, caps = smoothstep(.0, .22, w.pinch - 1.16 + uWind.z * .14 + (gusty - .5) * .7) * smoothstep(.3, .8, expo) * smoothstep(.2, .6, uWind.z); foam += caps * smoothstep(.25, .8, g2.g * .6 + g3.r * .6) * .9;
    if (kelp > .05) { float bed = smoothstep(.45, .75, g1.r * .6 + g2.r * .5) * kelp; body = mix(body, vec3(.030, .026, .012), bed * .75); w.slope *= 1. - .6 * kelp; w.var += bed * .004; }
    col = seaLight(body, w, V, shade, fogDensity); foam = clamp(foam, 0., 1.);
    vec3 fl = (uSunColor * shade * max(uSunDir.y * .85 + .14, 0.) + uSkyColor * .95) * vec3(.80, .83, .84) * (.72 + .28 * g3.r + .1 * w.h * .3); col = mix(col, fl, foam * .93);
    col = mix(land, col, water);
  }
  gl_FragColor = vec4(col, 1.);
  { vec4 a = atmosphere(cameraPosition, vRel, fogDensity); gl_FragColor.rgb = mix(gl_FragColor.rgb, a.rgb, a.a); }
}`;
export const blank = (() => { let t; return () => { if (!t) { t = new THREE.DataTexture(new Uint8Array([10, 34, 48, 255]), 1, 1); t.needsUpdate = true; } return t; }; })();
export function surfaceMaterial() {
  const m = new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, lights: true, fog: true, uniforms: { ...THREE.UniformsUtils.clone(THREE.UniformsLib.lights), fogDensity: { value: null }, fogColor: { value: new THREE.Color() }, ...seaUniforms(),
    tA: { value: blank() }, tB: { value: blank() }, tAux: { value: blank() }, uTA: { value: new THREE.Vector4(1, 1, 0, 0) }, uTB: { value: new THREE.Vector4(1, 1, 0, 0) }, uTX: { value: new THREE.Vector4(1, 1, 0, 0) }, uMix: { value: 0 }, uFine: { value: 0 }, uBlur: { value: 6 }, uRes: { value: 0 }, uOpen: { value: 0 }, uSize: { value: 4096 }, uSink: { value: 0 } } });
  return m;
}
