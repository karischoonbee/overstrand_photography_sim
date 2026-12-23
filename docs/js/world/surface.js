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
const FRAG = /* glsl */`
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
void main() {
  dPx = dFdx(vP); dPy = dFdy(vP); vec2 dUx = dFdx(vUv0), dUy = dFdy(vUv0);
  float dist = length(vRel), px = uPixel * dist; vec3 V = -vRel / dist;
  vec4 aux = uOpen > .5 ? vec4(0., 1., 0., 1.) : texture2D(tAux, vUv0 * uTX.xy + uTX.zw);
  float s = (aux.r * 255. - 128.) * 2.;                             // metres to the shore, positive on land
  vec2 vG = vP + uOrg.xz; float k0 = noise(vP, 331.).r, k1 = noise(vP + 12., 61.).a; vec4 g1 = grain(vP, 47., k0), g2 = grain(vP, 6.3, k1), g3 = grain(vP, 1.9, fract(g1.r + k1 * 1.3));
  s += (g1.r - .5) * 7. + (g2.r - .5) * 1.6;                         // a shoreline is never smooth
  vec3 wide = photo(tB, uTB, 0.), near = wide;
  if (uFine > .5) { // aerial photograph: its detail, in the colours of the satellite. The blue haze of the aerial camera comes off first
    vec3 hz0 = vec3(.022, .032, .042), a0 = max(photo(tA, uTA, 0.) - hz0, .002), a1 = max(photoLod(tA, uTA, uBlur) - hz0, .008), w1 = photoLod(tB, uTB, uRes);
    near = mix(wide, w1 * min(a0 / a1, vec3(5.)), uMix); }
  float shade = mountainShade(vHz) * getShadowMask(); vec3 col = vec3(0.), land = vec3(0.);
  float water = smoothstep(.6, -.6, s);
  if (water < 1.) { // ---- land ----
    float sand = aux.g, rock = aux.b * max(smoothstep(.988, .93, vN.y), smoothstep(110., 50., s)), soil = clamp(aux.b - rock, 0., 1.), veg = clamp(1. - sand - rock - soil, 0., 1.); /* pale flat ground inland is a field, not rock */ vec3 al = near;
    float f1 = 1. - smoothstep(1., 9., px), f2 = 1. - smoothstep(.12, 1.3, px), f3 = 1. - smoothstep(.02, .16, px), h = 0.; vec2 dn = vec2(0.);
    if (uFine * uMix < .99) { // no photograph here: kloofs, bands of rock and thickets at the scale of a mountainside
      vec4 m1 = noise(vP, 730.), m2 = noise(vP, 190.); float k = (1. - uFine * uMix) * (1. - smoothstep(20., 90., px)), steep = smoothstep(.97, .80, vN.y), r2 = (m1.a - .45) * .7 + (m2.a - .45) * .8;
      al *= 1. + k * (r2 * (.35 + .9 * steep) + (m2.r - .5) * .7 * veg) * (1. - sand); float q0 = 7.; dn += k * steep * vec2(m2.a - noise(vP + vec2(q0, 0.), 190.).a, m2.a - noise(vP + vec2(0., q0), 190.).a) * 1.7; }
    // finer than the picture: clumps and gaps in fynbos, ledges and cracks in sandstone, ripples in sand
    float lively = smoothstep(.25, .7, g1.b * .3 + g1.r * .7) * 1.3; float clump = (g2.r - .5) * 1.6 * f2 * lively + (g3.r - .5) * .9 * f3 + (g1.r - .5) * .5 * f1, crack = (g2.a - .45) * 1.1 * f2 * lively + (g3.a - .45) * .8 * f3 + (g1.a - .45) * .6 * f1;
    al *= 1. + veg * clump * .85 + rock * crack * .8 + sand * ((g3.b - .5) * .18 * f3 + (g1.r - .5) * .10 * f1);
    al *= 1. + soil * ((g1.r - .5) * .22 * f1 + (g3.b - .5) * .12 * f3 + sin(dot(vG, vec2(.52, .85)) * 2.4 + k0 * 9.) * .05 * f3); // stubble and drill lines
    al = mix(al, al * vec3(1.12, 1.06, .78), veg * smoothstep(.55, .75, g2.g) * f2 * .35);    // restios among the darker proteas
    float e = max(px * 1.5, .06); vec2 q = vP / 6.3, qq = vP / .9;
    float quiet = 1.;
    if (uPaint > .5) { // roads, tracks and gardens, where no photograph shows them
      vec3 pt = textureGrad(tG, vUv0 * uTG.xy + uTG.zw, dUx * uTG.xy, dUy * uTG.xy).rgb; float no = 1. - uFine * uMix, t = pt.b; float yard = smoothstep(.02, .10, t) * no, hedge = smoothstep(.30, .2, t) * yard * smoothstep(.42, .6, k1 * .5 + g1.r * .5) * .85; float mott = smoothstep(.35, .65, g2.r * .6 + g1.g * .3 + g3.r * .2);
      vec3 lawn = mix(vec3(.105, .115, .052), vec3(.19, .17, .095), g1.r), pave = mix(vec3(.30, .265, .21), vec3(.24, .225, .20), g2.b), bush = mix(vec3(.035, .055, .022), vec3(.10, .115, .045), mott), gd = t < .45 ? mix(lawn, bush, mott * .55) : t < .72 ? mix(pave, bush, mott * .65) : mix(bush, lawn, .35);
      gd = mix(gd, vec3(.030, .046, .020), hedge); al = mix(al, gd, yard * (.45 + .3 * smoothstep(.3, .6, g1.a))); veg *= 1. - yard * .7; sand *= 1. - yard; rock *= 1. - yard; quiet = 1. - .85 * yard;
      vec3 tar = vec3(.092, .090, .088) * (.86 + .3 * g1.r + .12 * g3.b), dust = mix(vec3(.40, .31, .21), al * 1.5, .4) * (.85 + .3 * g2.r); float R = pt.r * no, G = pt.g * no; al = mix(al, dust, smoothstep(.15, .7, G) * .8); al = mix(al, mix(dust, tar, smoothstep(.45, .75, R)), smoothstep(.12, .5, R)); veg *= 1. - max(R, G); sand *= 1. - R; rock *= 1. - max(R, G); quiet *= 1. - max(R, G); }
    if (f2 > .01) { float a = g2.r * veg + g2.a * rock; vec4 gx = grain(vP + vec2(e, 0.), 6.3, k1), gz = grain(vP + vec2(0., e), 6.3, k1); dn += vec2(a - (gx.r * veg + gx.a * rock), a - (gz.r * veg + gz.a * rock)) / e * (.55 * veg * mix(.35, 1., smoothstep(.995, .93, vN.y)) + 1.2 * rock) * f2 * quiet * lively; }
    dn.x += sand * cos((vG.x * .83 + vG.y * .55 + g1.r * 9. + k1 * 14.) * 8.) * .085 * f3 * smoothstep(.42, .62, g1.a) * smoothstep(18., 40., s);
    vec3 n = normalize(vN + vec3(dn.x, 0., dn.y) * .8);
    float nl = max(dot(n, uSunDir), 0.), soft = max(dot(n, normalize(uSunDir + vec3(0., .6, 0.))), 0.);
    float trans = veg * pow(max(dot(-V, uSunDir), 0.), 3.) * .35 * f1;                          // leaves lit from behind
    vec3 lit = uSunColor * shade * (nl * .8 + soft * .16 + trans) + uSkyColor * (.55 + .45 * n.y) * (1. - veg * .25 * (1. - g2.r) * f2);
    { float gl = dot(al, vec3(.3, .55, .15)), green = clamp((al.g - max(al.r, al.b)) / max(al.g, .01) * 2.2, 0., 1.) * veg; al = mix(al, gl * vec3(1.16, 1.02, .66), green * .55); }    // December: olive and straw, not spring green
    al = min(al * mix(vec3(.78, .84, .94), vec3(.70, .90, 1.12), veg) * (1. - .22 * sand), vec3(.58));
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
    body.g = min(body.g, body.b * 1.02 + .006); body.r = min(body.r, body.g * .72); body = min(body * vec3(.62, .66, .74), vec3(.055, .175, .205) + white * vec3(.10, .16, .16));
    // swell stands up as it reaches the shallows and breaks in lines that follow the coast
    float torn = g2.g * .42 + g1.g * .30 + g3.g * .22 * f3w + g1.r * .30 + g2.r * .16; white *= .82 + .18 * sin(uTime * .7 + g1.r * 9. + k0 * 6.);
    float brk = 0., foam = smoothstep(1.08 - white * .62, 1.40 - white * .52, torn + .22) * smoothstep(.0, .15, white);
    if (deep < 230. && uOpen < .5 && surf > .03) {
      float wander = (textureLod(tGrain, vP / 610. + org(610.), 3.).r - .5) * 2.8 + (g1.r - .5) * .35, L = 24. + .19 * deep, ph = 5.26 * log(1. + max(deep, 0.) * .00792) + uTime * .105 + wander, f = fract(ph), set = .45 + .55 * sin(floor(ph) * 2.4 + wander * 1.3 + uTime * .02); // the waves crowd together as the water shoals
      float open_ = smoothstep(.05, .75, surf); set *= .45 + .55 * open_; set = clamp(set + 1.5 * (textureLod(tGrain, vP / 390. + org(390.) + floor(ph) * .37, 1.).r - .5) * open_, .0, 1.15);     // a wave breaks here and not there
      float zone = smoothstep(210., 95., deep) * open_, face = exp(-pow((f - .24) * 9., 2.)), breaks = smoothstep(165. * set + 6., 95. * set, deep) * open_;
      w.slope += toShore * (face * 2. - exp(-pow((f - .40) * 7., 2.))) * -.20 * zone * (.4 + .6 * set); w.h += face * 2. * zone;
      brk = breaks * smoothstep(.17, .23, f) * exp(-max(f - .24, 0.) * 5.) * smoothstep(.08, .2, set); // white where it falls, then rags, then threads
      foam += smoothstep(1.06 - brk * .90, 1.36 - brk * .70, torn + .22) * smoothstep(.0, .12, brk) + breaks * face * smoothstep(.62, 1.05, torn * .75 + set * .35 + face * .1) * .8;
      float suds = noise(vP + 650., 210.).r; foam += smoothstep(8. + 34. * suds, 0., deep) * open_ * smoothstep(.25, .8, g2.g * .5 + g1.g * .5 + suds * .3) * (.5 + .5 * sin(uTime * .5 + wander * 6.));     // suds along rocks and beach
      body += vec3(.02, .10, .095) * face * zone * set * set * (1. - brk);                                                            // light through the standing wave
    }
    float gusty = noise(vP + uTime * 1.36, 1700.).r, caps = smoothstep(.0, .22, w.pinch - 1.16 + uWind.z * .14 + (gusty - .5) * .7) * smoothstep(.3, .8, expo) * smoothstep(.2, .6, uWind.z); foam += caps * smoothstep(.25, .8, g2.g * .6 + g3.r * .6) * .9;
    if (kelp > .05) { kelp *= smoothstep(.08, .25, expo); float bed = smoothstep(.45, .75, g1.r * .6 + g2.r * .5) * kelp; body = mix(body, vec3(.030, .026, .012), bed * .75); w.slope *= 1. - .6 * kelp; w.var += bed * .004; }
    col = seaLight(body, w, V, shade, fogDensity); foam = clamp(foam, 0., 1.);
    vec3 fl = (uSunColor * shade * max(uSunDir.y * .85 + .14, 0.) + uSkyColor * .95) * vec3(.80, .83, .84) * (.60 + .34 * g2.r + .22 * g3.r * f3w + .20 * g1.r + .03 * w.h); col = mix(col, fl, foam * .93);
    col = mix(land, col, water);
  }
  gl_FragColor = vec4(col, 1.);
  { vec4 a = atmosphere(cameraPosition, vRel, fogDensity); gl_FragColor.rgb = mix(gl_FragColor.rgb, a.rgb, a.a); }
}`;
export const blank = (() => { let t; return () => { if (!t) { t = new THREE.DataTexture(new Uint8Array([10, 34, 48, 255]), 1, 1); t.needsUpdate = true; } return t; }; })();
export function surfaceMaterial() {
  const m = new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, lights: true, fog: true, uniforms: { ...THREE.UniformsUtils.clone(THREE.UniformsLib.lights), fogDensity: { value: null }, fogColor: { value: new THREE.Color() }, ...seaUniforms(),
    tA: { value: blank() }, tB: { value: blank() }, tAux: { value: blank() }, tBody: { value: blank() }, uTW: { value: new THREE.Vector4(1, 1, 0, 0) }, uBody: { value: 0 }, uTA: { value: new THREE.Vector4(1, 1, 0, 0) }, uTB: { value: new THREE.Vector4(1, 1, 0, 0) }, uTX: { value: new THREE.Vector4(1, 1, 0, 0) }, tG: { value: blank() }, uTG: { value: new THREE.Vector4(1, 1, 0, 0) }, uPaint: { value: 0 }, uMix: { value: 0 }, uFine: { value: 0 }, uBlur: { value: 6 }, uRes: { value: 0 }, uOpen: { value: 0 }, uSize: { value: 4096 }, uSink: { value: 0 } } });
  return m;
}
