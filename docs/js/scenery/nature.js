// Scanned plants and rocks (Poly Haven, CC0; baked by tools/pipeline/nature.py) for the view from the aeroplane.
// Plants are flat cards that carry 32 pictures of the real plant, taken all round it at four heights, with its colour, shape, normals and the sky each leaf sees;
// the sun, the shadows and the air are the game's own. All plants are one draw call (plus one for shadows, one for the dark soil under them).
// Rocks are the scans themselves, simplified, with the full scan in their normal map. One draw call per kind and detail.
//   const nature = await loadNature({ renderer, level });                       // level 0 | 1 | 2, default quality.level
//   const p = nature.plants(2000); group.add(p.group);                          // group near the plants: positions are relative to it
//   p.add('milkwood', x, y, z, { width, height, turn, color, tint, sun, nx, nz }); p.commit();
//   const r = nature.rocks('boulder', 100, { far: false }); group.add(r.mesh); r.add(x, y, z, { width, height, turn, color, tint, sun }); r.commit();
import * as THREE from 'three';
import { U, quality } from '../shared.js';
import { FOG_GLSL } from '../render/fog.js';
import { SEA_GLSL, seaUniforms } from '../world/sea.js';

const BASE = new URL('../../assets/nature/', import.meta.url).href, AZ = 8, EL = [4, 30, 55, 82].map(e => e * Math.PI / 180), f3 = x => x.toFixed(5);


const bitmap = async name => { const r = await fetch(BASE + name + '.webp'); if (!r.ok) throw Error(name + ' ' + r.status); return createImageBitmap(await r.blob(), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' }); };
const setup = (t, srgb, aniso) => { t.flipY = false; t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; t.anisotropy = aniso; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.needsUpdate = true; return t; };
const nap = () => new Promise(r => setTimeout(r));
// pictures under one another in one texture, sent to the graphics card in strips so that no frame waits long
async function stack(renderer, parts, srgb, aniso) {
  const t = setup(new THREE.FramebufferTexture(parts[0].width, parts.reduce((s, b) => s + b.height, 0)), srgb, aniso), at = new THREE.Vector2(), H = 512; let y = 0; t.generateMipmaps = false; const all = []; for (const b of parts) for (let v = 0; v < b.height; v += H) all.push([b, v]);
  t.generateMipmaps = true; renderer.initTexture(t); t.generateMipmaps = false;
  for (let i = 0; i < all.length; i++) { const [b, v] = all[i], s = await createImageBitmap(b, 0, v, b.width, Math.min(H, b.height - v), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' }), q = new THREE.Texture(s); q.flipY = false; if (i === all.length - 1) t.generateMipmaps = true; at.set(0, y); renderer.copyTextureToTexture(q, t, null, at); y += s.height; s.close(); await nap(); }
  for (const b of parts) b.close(); return t;
}

// ---------------------------------------------------------------- plants
// iP: foot, height   iQ: width, turn (0..1), kind, share of the sun left by the mountains   iC: colour multiplier, seed   iG: slope of the ground (normal x, z)
const PLANT_INST = n => /* glsl */`
attribute vec4 iP, iQ, iC; attribute vec2 iG; uniform vec4 uKind[${n}]; uniform vec3 uWind; uniform float uTime;
mat2 turnOf(float t) { float a = t * 6.2831853; return mat2(cos(a), -sin(a), sin(a), cos(a)); } // plant to world, columns
const float EL[4] = float[4](${EL.map(f3)});
vec3 frameDir(float a, float r) { float t = a * ${f3(Math.PI * 2 / AZ)}, e = EL[int(r + .5)]; return vec3(sin(t) * cos(e), sin(e), cos(t) * cos(e)); }
void basis(vec3 d, out vec3 x, out vec3 y) { x = normalize(vec3(d.z, 0., -d.x) + vec3(1e-5, 0., 0.)); y = cross(d, x); }
`;
const CARD = /* glsl */`
  vec4 K = uKind[int(iQ.z + .5)]; float h = iP.w, w = iQ.x; vec3 S = vec3(w, h, w); mat2 T = turnOf(iQ.y);
  vec3 v = eye; v.xz = v.xz * T; v = normalize(v / S);                                                    // the direction to the eye, as the plant was photographed: one unit high and wide
  vec3 X, Y; basis(v, X, Y); vec3 q = (X * position.x + Y * position.y); vec3 p = q * K.w * S; p.xz = T * p.xz; p += vec3(0., .5 * h, 0.);
  float az = mod(atan(v.x, v.z) * ${f3(AZ / Math.PI / 2)} + ${AZ}., ${AZ}.), a0 = floor(az), fa = az - a0, e = asin(clamp(v.y, -1., 1.)), r0 = e < EL[1] ? 0. : e < EL[2] ? 1. : 2., fr = clamp((e - EL[int(r0)]) / (EL[int(r0) + 1] - EL[int(r0)]), 0., 1.);
  fa = smoothstep(BLUR, 1. - BLUR, fa); fr = smoothstep(BLUR, 1. - BLUR, fr); vec2 A[4]; vec2 B[4]; vec4 F = vec4(a0, r0, mod(a0 + 1., ${AZ}.), r0 + 1.);
  for (int i = 0; i < 4; i++) { vec3 d = frameDir(i % 2 == 0 ? F.x : F.z, i < 2 ? F.y : F.w), x, y; basis(d, x, y); float k = 1. / max(dot(v, d), .2); vec2 vv = vec2(dot(v, x), dot(v, y)) * k; A[i] = vec2(dot(q, x), dot(q, y)) - vv * dot(q, d); B[i] = vv; }
`;
const PLANT_V = n => /* glsl */`
#define BLUR .22
uniform vec3 uSunDir; varying vec3 vRel; varying vec4 vA0, vA1; flat varying vec4 vB0, vB1, vF, vW, vCol, vK; flat varying vec3 vS;
#include <common>
#include <fog_pars_vertex>
#include <shadowmap_pars_vertex>
${PLANT_INST(n)}
void main() {
  vec3 foot = (modelMatrix * vec4(iP.xyz, 1.)).xyz; vec2 fd = foot.xz - cameraPosition.xz; foot.y -= dot(fd, fd) / 14.8e6; vec3 eye = normalize(cameraPosition - foot - vec3(0., .5 * iP.w, 0.));
  ${CARD}
  vA0 = vec4(A[0], A[1]); vA1 = vec4(A[2], A[3]); vB0 = vec4(B[0], B[1]); vB1 = vec4(B[2], B[3]); vF = F; vW = vec4((1. - fa) * (1. - fr), fa * (1. - fr), (1. - fa) * fr, fa * fr); vCol = iC; vK = vec4(K.xyz, iQ.w); vS = vec3(w, h, iQ.y); 
  float g = max(p.y / h, 0.); p.xz += uWind.xy * uWind.z * h * g * g * .012 * (sin(uTime * 1.3 + foot.x * .11 + foot.z * .07) + .5 * sin(uTime * 3.1 + iC.a * 40.));
  vec3 P = foot + p; vec4 mvPosition = viewMatrix * vec4(P, 1.); gl_Position = projectionMatrix * mvPosition; vRel = P - cameraPosition;
  // the card leans with the view, so its lower half would be under the ground: depth is taken where the ray leaves the plant's own soil
  vec3 c = normalize(cameraPosition - P); float lift = clamp((.03 * h - p.y) / max(c.y, .05), 0., w) + .12 * w; vec4 z = projectionMatrix * viewMatrix * vec4(P + c * lift, 1.); gl_Position.z = z.z / z.w * gl_Position.w;
  vec3 objectNormal = vec3(0., 1., 0.), transformedNormal = normalMatrix * objectNormal; vec4 worldPosition = vec4(P + uSunDir * w * .62, 1.);    // other things' shadows; its own shade is in the pictures
  #include <shadowmap_vertex>
  #include <fog_vertex>
}`;
const PLANT_F = /* glsl */`
uniform vec4 fogDensity[6]; uniform vec3 fogColor; uniform sampler2D tColor, tNormal; uniform float uAR; uniform vec2 uTexel; uniform float uSun;
varying vec3 vRel; varying vec4 vA0, vA1; flat varying vec4 vB0, vB1, vF, vW, vCol, vK; flat varying vec3 vS;
#include <common>
#include <packing>
#include <lights_pars_begin>
#include <shadowmap_pars_fragment>
#include <shadowmask_pars_fragment>
${FOG_GLSL}
${SEA_GLSL}
const float EL[4] = float[4](${EL.map(f3)});
void main() {
  float dist = length(vRel); vec3 V = -vRel / dist; vec4 sum = vec4(0.), N = vec4(0.); float edge = 0.;
  vec2 gx = dFdx(vA0.xy) * .5 * vK.z, gy = dFdy(vA0.xy) * .5 * vK.z; gx.y = -gx.y; gy.y = -gy.y; float px = max(length(gx), length(gy)) / uTexel.x; gx.y *= uAR; gy.y *= uAR; float  lod = max(log2(max(px, 1e-4)), 0.), uFrame = vK.z / uTexel.x, pad = min(.75 * exp2(lod) / uFrame, .4);
  for (int i = 0; i < 4; i++) {
    float w = vW[i]; if (w < .004) continue; vec2 A = i == 0 ? vA0.xy : i == 1 ? vA0.zw : i == 2 ? vA1.xy : vA1.zw, B = i == 0 ? vB0.xy : i == 1 ? vB0.zw : i == 2 ? vB1.xy : vB1.zw, F = vec2(i % 2 == 0 ? vF.x : vF.z, i < 2 ? vF.y : vF.w);
    vec2 uv = A * .5 + .5; if (max(abs(A.x), abs(A.y)) > 1.15) continue; float d = textureGrad(tNormal, (vK.xy + (F + clamp(vec2(uv.x, 1. - uv.y), pad, 1. - pad)) * vK.z) * vec2(1., uAR), gx, gy).b * 2. - 1.; uv += B * d * .5; if (min(uv.x, uv.y) < 0. || max(uv.x, uv.y) > 1.) continue;
    vec2 at = (vK.xy + (F + clamp(vec2(uv.x, 1. - uv.y), pad, 1. - pad)) * vK.z) * vec2(1., uAR); vec4 c = textureGrad(tColor, at, gx, gy), m = textureGrad(tNormal, at, gx, gy); w *= c.a;
    float t = F.x * ${f3(Math.PI * 2 / AZ)}, e = EL[int(F.y + .5)]; vec3 D = vec3(sin(t) * cos(e), sin(e), cos(t) * cos(e)), X = normalize(vec3(D.z, 0., -D.x)), Y = cross(D, X); vec2 nn = m.rg * 2. - 1.;
    sum += vec4(c.rgb * w, w); N += vec4(X * nn.x + Y * nn.y + D * sqrt(max(1. - dot(nn, nn), .02)), m.a) * w; }
  if (sum.a < .02) discard;
#ifdef FINE
  // closer than the pictures hold: the plant's own leaves again, three times smaller, break up the smooth patches and the outline
  float mag = smoothstep(1.1, .45, px); if (mag > .01) { vec2 F = vW.x + vW.z > .5 ? vF.xy : vF.zy, q = abs(fract(vA0.xy * .62 + vCol.a * 7.) * 2. - 1.) * .34 + .33; vec4 s = textureGrad(tColor, (vK.xy + (F + q) * vK.z) * vec2(1., uAR), gx * .9, gy * .9), b = textureLod(tColor, (vK.xy + (F + q) * vK.z) * vec2(1., uAR), 4.); float k = dot(s.rgb, vec3(1.)) / max(dot(b.rgb, vec3(1.)), .01); sum.rgb *= mix(1., clamp(k, .35, 2.2), mag * .75); sum.a *= 1.; edge = mag * (clamp(k, .4, 1.6) - 1.) * .5; }
#endif
  float a = sum.a; vec3 al = sum.rgb / a * vCol.rgb * .84; float ao = N.w / a; vec3 n = N.xyz / vec3(vS.x, vS.y, vS.x) * vS.x; { float t = vS.z * 6.2831853, c = cos(t), s = sin(t); n.xz = vec2(c * n.x + s * n.z, -s * n.x + c * n.z); } n = normalize(n);
  a = a * (1. + min(lod, 5.) * .20) + edge * step(a, .97); a = clamp((a - .46) / max(fwidth(a) * 1.1, .10) + .5, 0., 1.); if (a < .06) discard;                    // edges go to the multisampling, so nothing is dotted and nothing flickers
  float open = clamp(ao * 1.45, 0., 1.), sh = getShadowMask() * uSun * vK.w, nl = dot(n, uSunDir), wrap = clamp((nl + .22) / 1.22, 0., 1.), own = mix(.10, 1., smoothstep(.05, .75, open)), back = pow(max(dot(-V, uSunDir), 0.), 2.) * .55 * clamp(.4 - nl, 0., 1.) * open;
  float tone = fract(vCol.a * 7.3); al *= mix(vec3(1.), vec3(1.10, 1.02, .82), (tone - .5) * .5) * (.93 + .14 * fract(vCol.a * 3.7));
  vec3 col = al * (uSunColor * sh * (wrap * own + back * vec3(1.15, 1.2, .5)) + uSkyColor * (.55 + .45 * n.y) * (.12 + .95 * open));
  vec3 H = normalize(V + uSunDir); col += uSunColor * sh * pow(max(dot(n, H), 0.), 20.) * .018 * own;
  gl_FragColor = vec4(col, a); { vec4 f = atmosphere(cameraPosition, vRel, fogDensity); gl_FragColor.rgb = mix(gl_FragColor.rgb, f.rgb, f.a); }
}`;
const PLANT_DV = n => /* glsl */`
#define BLUR .35
uniform vec3 uSunDir; varying vec4 vA0; flat varying vec4 vB0, vW, vK; flat varying vec3 vF;
${PLANT_INST(n)}
void main() { vec3 eye = uSunDir; ${CARD} int i = fr > .5 ? 2 : 0; vA0 = vec4(A[i], A[i + 1]); vB0 = vec4(B[i], B[i + 1]); vF = vec3(F.x, F.z, fr > .5 ? F.w : F.y); vW = vec4(1. - fa, fa, 0., 0.); vK = K; gl_Position = projectionMatrix * viewMatrix * vec4((modelMatrix * vec4(iP.xyz, 1.)).xyz + p, 1.); }`;
const PLANT_DF = /* glsl */`
#include <packing>
uniform sampler2D tColor, tNormal; uniform float uAR; varying vec4 vA0; flat varying vec4 vB0, vW, vK; flat varying vec3 vF;
void main() { float a = 0.; vec2 gx = dFdx(vA0.xy) * .5 * vK.z, gy = dFdy(vA0.xy) * .5 * vK.z; gx.y *= uAR; gy.y *= uAR; for (int i = 0; i < 2; i++) { float w = vW[i]; if (w < .02) continue; vec2 uv = clamp((i == 0 ? vA0.xy : vA0.zw) * .5 + .5, .01, .99); vec2 at = (vK.xy + (vec2(i == 0 ? vF.x : vF.y, vF.z) + vec2(uv.x, 1. - uv.y)) * vK.z) * vec2(1., uAR); a += w * textureGrad(tColor, at, gx, gy).a; } if (a < .38) discard; gl_FragColor = packDepthToRGBA(gl_FragCoord.z); }`;
// the soil under a plant sees less sky: a soft patch multiplied into the ground, laid along its slope
const SOIL_V = /* glsl */`
attribute vec4 iP, iQ; attribute vec2 iG; varying vec2 vU; varying vec3 vRel; varying float vH; uniform float uPixel;
void main() { vec3 foot = (modelMatrix * vec4(iP.xyz, 1.)).xyz; vec2 fd = foot.xz - cameraPosition.xz; foot.y -= dot(fd, fd) / 14.8e6; vU = position.xy; vH = iP.w / iQ.x; vec2 o = position.xy * iQ.x * .78; vec3 P = foot + vec3(o.x, -dot(o, iG) / max(sqrt(1. - dot(iG, iG)), .3), o.y); vRel = P - cameraPosition; gl_Position = projectionMatrix * viewMatrix * vec4(P, 1.);
  vec4 z = projectionMatrix * viewMatrix * vec4(P - normalize(vRel) * (.25 + .06 * iQ.x), 1.); gl_Position.z = z.z / z.w * gl_Position.w; }`;
const SOIL_F = /* glsl */`uniform vec4 fogDensity[6]; uniform vec3 fogColor; varying vec2 vU; varying vec3 vRel; varying float vH; ${FOG_GLSL}
void main() { float r = dot(vU, vU); if (r > 1.) discard; float k = (1. - r); k *= k * mix(.62, .40, smoothstep(.8, 1.6, vH)); k *= 1. - atmosphere(cameraPosition, vRel, fogDensity).a; gl_FragColor = vec4(vec3(1.) - k * vec3(.96, 1., 1.02), 1.); }`;

// ---------------------------------------------------------------- rocks
const ROCK_INST = /* glsl */`attribute vec4 iP, iQ, iC; mat2 turnOf(float t) { float a = t * 6.2831853; return mat2(cos(a), -sin(a), sin(a), cos(a)); }`; // iP: foot, height  iQ: width, turn, wet by the sea, sun
const ROCK_V = /* glsl */`
varying vec3 vRel, vP; varying float vLow; varying vec2 vUv; flat varying vec4 vCol; flat varying vec4 vS; flat varying float vSun;
#include <common>
#include <fog_pars_vertex>
#include <shadowmap_pars_vertex>
${ROCK_INST}
void main() { vec3 S = vec3(iQ.x, iP.w, iQ.x), p = position * S; mat2 T = turnOf(iQ.y); p.xz = T * p.xz; vUv = uv; vLow = position.y; vCol = iC; vS = vec4(S.xy, iQ.yz); vSun = iQ.w; vP = p + iP.xyz;
  vec4 worldPosition = modelMatrix * vec4(vP, 1.); vec2 far = worldPosition.xz - cameraPosition.xz; worldPosition.y -= dot(far, far) / 14.8e6; vec3 objectNormal = normalize(vec3(p.x, abs(p.y) + .3 * S.x, p.z)), transformedNormal = normalMatrix * objectNormal;
  vec4 mvPosition = viewMatrix * worldPosition; gl_Position = projectionMatrix * mvPosition; vRel = worldPosition.xyz - cameraPosition;
  #include <shadowmap_vertex>
  #include <fog_vertex>
}`;
const ROCK_F = /* glsl */`
uniform vec4 fogDensity[6]; uniform vec3 fogColor; uniform sampler2D tColor, tNormal; uniform float uSun; varying vec3 vRel, vP; varying float vLow; varying vec2 vUv; flat varying vec4 vCol; flat varying vec4 vS; flat varying float vSun;
#include <common>
#include <packing>
#include <lights_pars_begin>
#include <shadowmap_pars_fragment>
#include <shadowmask_pars_fragment>
${FOG_GLSL}
${SEA_GLSL}
void main() {
  float dist = length(vRel); vec3 V = -vRel / dist; vec4 m = texture2D(tNormal, vUv); vec3 al = texture2D(tColor, vUv).rgb * vCol.rgb, n = (m.rgb * 2. - 1.) / vec3(vS.x, vS.y, vS.x) * vS.x; { float t = vS.z * 6.2831853, c = cos(t), s = sin(t); n.xz = vec2(c * n.x + s * n.z, -s * n.x + c * n.z); } n = normalize(n);
  vec3 w = abs(n); w /= w.x + w.y + w.z; vec4 g = texture2D(tGrain, vP.zy * .9) * w.x + texture2D(tGrain, vP.xz * .9) * w.y + texture2D(tGrain, vP.xy * .9) * w.z; float grain = (g.a - .45) * .8 + (g.r - .5) * .5; al *= clamp(1. + grain * .55, .5, 1.5) * (.92 + .16 * vCol.a); // finer than the scan holds
  { float px = uPixel * dist, hh = grain * .05; vec3 dx = dFdx(vRel), dy = dFdy(vRel), r1 = cross(dy, n), r2 = cross(n, dx); float det = dot(dx, r1); n = normalize(abs(det) * n - sign(det) * (dFdx(hh) * r1 + dFdy(hh) * r2) * (1. - smoothstep(.06, .3, px)) + 1e-9); }
  float swash = .9 + .4 * sin(uTime * .55 + vP.x * .05) + g.r * .8, wet = vS.w * smoothstep(swash + .4, swash - .3, vP.y); al *= mix(1., .45, wet); al = mix(al, vec3(.030, .031, .018), wet * smoothstep(.6, .1, vP.y) * .5);
  float sh = getShadowMask() * uSun * vSun, nl = max(dot(n, uSunDir), 0.), ao = clamp(m.a * 1.1, 0., 1.) * mix(.55, 1., smoothstep(-.02, .22, vLow));
  vec3 col = al * (uSunColor * sh * nl * .95 * smoothstep(.0, .25, m.a + .06) + uSkyColor * (.6 + .4 * n.y) * (.10 + .92 * ao)), H = normalize(V + uSunDir), R = reflect(-V, n); float fr = .02 + .30 * pow(1. - max(dot(V, n), 0.), 5.);
  col += uSunColor * sh * pow(max(dot(n, H), 0.), 12.) * .010 + wet * (uSunColor * sh * pow(max(dot(n, H), 0.), 40.) * .10 + fr * skyAt(vec3(R.x, abs(R.y), R.z), fogDensity));
  gl_FragColor = vec4(col, 1.); { vec4 f = atmosphere(cameraPosition, vRel, fogDensity); gl_FragColor.rgb = mix(gl_FragColor.rgb, f.rgb, f.a); }
}`;
const ROCK_DV = `${ROCK_INST} void main() { vec3 p = position * vec3(iQ.x, iP.w, iQ.x); p.xz = turnOf(iQ.y) * p.xz; gl_Position = projectionMatrix * viewMatrix * modelMatrix * vec4(p + iP.xyz, 1.); }`, ROCK_DF = '#include <packing>\nvoid main() { gl_FragColor = packDepthToRGBA(gl_FragCoord.z); }';

const SINK = { ledge: .22, field: .12, reef: .30, cliff: .03 }; // share of the height that lies in the ground
let cache = null, cacheLevel = -1;
export function loadNature(o = {}) { const level = o.level ?? quality.level; if (!cache || cacheLevel !== level) { cacheLevel = level; cache = build(level, o).catch(e => { cache = null; throw e; }); } return cache; }
async function build(level, { renderer }) {
  if (!renderer) throw Error('loadNature needs the renderer'); const big = level > 1, an = [1, 2, 4][level], [meta, bin, a, b, an2, bn, rc0, rn0] = await Promise.all([fetch(BASE + 'nature.json').then(r => r.json()), fetch(BASE + 'rocks.bin').then(r => r.arrayBuffer()), ...[big ? 'trees-2' : 'trees-1', 'shrubs', big ? 'trees-n-2' : 'trees-n-1', 'shrubs-n', big ? 'rocks-2' : 'rocks-1', 'rocks-n'].map(bitmap)]);
  const pc = await stack(renderer, [a, b], true, an), pn = await stack(renderer, [an2, bn], false, 1), rc = await stack(renderer, [rc0], true, an * 2), rn = await stack(renderer, [rn0], false, 2);
  const kinds = Object.keys(meta.plants), index = Object.fromEntries(kinds.map((k, i) => [k, i])), uSun = { value: 1 }, common = () => ({ ...THREE.UniformsUtils.clone(THREE.UniformsLib.lights), fogDensity: { value: null }, fogColor: { value: new THREE.Color() }, ...seaUniforms(), uSun });
  // K: frame corner and size in widths of the atlas; uAR: its width over its height
  const uKind = { value: kinds.map(k => { const p = meta.plants[k]; return new THREE.Vector4(...(big ? p.frame : p.small), p.R); }) }, tex = { tColor: { value: pc }, tNormal: { value: pn }, uAR: { value: big ? 1 : 2 } };
  const plantMat = new THREE.ShaderMaterial({ vertexShader: PLANT_V(kinds.length), fragmentShader: PLANT_F, lights: true, fog: true, side: THREE.DoubleSide, alphaToCoverage: true, defines: level ? { FINE: 1 } : {}, uniforms: { ...common(), ...tex, uKind, uTexel: { value: new THREE.Vector2(1 / 4096, 1 / 4096) } } });
  const plantDepth = new THREE.ShaderMaterial({ vertexShader: PLANT_DV(kinds.length), fragmentShader: PLANT_DF, side: THREE.DoubleSide, uniforms: { ...tex, uKind, uSunDir: U.uSunDir, uWind: U.uWind, uTime: U.uTime } });
  const soilMat = new THREE.ShaderMaterial({ vertexShader: SOIL_V, fragmentShader: SOIL_F, fog: true, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.CustomBlending, blendSrc: THREE.ZeroFactor, blendDst: THREE.SrcColorFactor, uniforms: { fogDensity: { value: null }, fogColor: { value: new THREE.Color() } } });
  const rtex = { tColor: { value: rc }, tNormal: { value: rn } }, rockMat = new THREE.ShaderMaterial({ vertexShader: ROCK_V, fragmentShader: ROCK_F, lights: true, fog: true, side: THREE.DoubleSide, uniforms: { ...common(), ...rtex } }), rockDepth = new THREE.ShaderMaterial({ vertexShader: ROCK_DV, fragmentShader: ROCK_DF, side: THREE.DoubleSide });
  // a card of three rows: the lowest is pulled out of the ground by itself
  const card = new THREE.BufferGeometry(); card.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, -1, -.35, 0, 1, -.35, 0, -1, 1, 0, 1, 1, 0]), 3)); card.setIndex([0, 1, 2, 2, 1, 3, 2, 3, 4, 4, 3, 5]);
  const quad = new THREE.BufferGeometry(); quad.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, -1, 1, 0, 1, 1, 0]), 3)); quad.setIndex([0, 2, 1, 1, 2, 3]);
  const inst = (g, n, names) => { const q = new THREE.InstancedBufferGeometry(), out = {}; q.index = g.index; for (const k in g.attributes) q.setAttribute(k, g.attributes[k]); for (const [k, s] of names) { const a = out[k] = new THREE.InstancedBufferAttribute(new Float32Array(n * s), s); a.setUsage(THREE.DynamicDrawUsage); q.setAttribute(k, a); } q.instanceCount = 0; return [q, out]; };
  const mult = (mean, o, out) => { const c = o.color, t = o.tint; for (let i = 0; i < 3; i++) out[i] = (c ? Math.min(4, Math.max(.15, c[i] / mean[i])) : 1) * (t ? t[i] : 1); return out; }, M = [1, 1, 1];
  const pushAll = (at, n) => { for (const k in at) { const a = at[k]; a.clearUpdateRanges(); a.addUpdateRange(0, n * a.itemSize); a.needsUpdate = true; } };

  function plants(cap, { soil = true, cast = true } = {}) {
    const [g, at] = inst(card, cap, [['iP', 4], ['iQ', 4], ['iC', 4], ['iG', 2]]), mesh = new THREE.Mesh(g, plantMat), group = new THREE.Group(); mesh.customDepthMaterial = plantDepth; mesh.castShadow = cast; mesh.receiveShadow = true; mesh.frustumCulled = false; mesh.name = 'nature plants'; group.add(mesh); let dark = null;
    if (soil) { const s = new THREE.InstancedBufferGeometry(); s.index = quad.index; s.setAttribute('position', quad.attributes.position); for (const k of ['iP', 'iQ', 'iG']) s.setAttribute(k, at[k]); s.instanceCount = 0; dark = new THREE.Mesh(s, soilMat); dark.frustumCulled = false; dark.renderOrder = -1; dark.name = 'nature soil'; group.add(dark); }
    const set = { group, mesh, soil: dark, cap, n: 0, attributes: at,
      clear() { set.n = 0; }, // width and height in metres (default: the scan's own); turn 0..1; color: mean albedo wanted, linear rgb; tint: plain multiplier; sun 0..1; nx, nz: normal of the ground
      put(i, kind, x, y, z, o = {}) { const k = typeof kind === 'number' ? kind : index[kind], m = meta.plants[kinds[k]], w = o.width ?? (o.height ? o.height * m.width / m.height : m.width), h = o.height ?? w * m.height / m.width; mult(m.mean, o, M); const r = o.seed ?? ((i * .618034) % 1); at.iP.setXYZW(i, x, y, z, h); at.iQ.setXYZW(i, w, o.turn ?? r, k, o.sun ?? 1); at.iC.setXYZW(i, M[0], M[1], M[2], r); at.iG.setXY(i, o.nx || 0, o.nz || 0); },
      add(kind, x, y, z, o) { if (set.n >= cap) return -1; set.put(set.n, kind, x, y, z, o); return set.n++; },
      commit() { g.instanceCount = set.n; if (dark) dark.geometry.instanceCount = set.n; mesh.visible = set.n > 0; pushAll(at, set.n); }, dispose() { g.dispose(); dark?.geometry.dispose(); } };
    return set;
  }
  const geos = {}; function rockGeometry(kind, far) {
    const id = kind + (far ? '_' : ''); if (geos[id]) return geos[id]; const m = meta.rocks[kind], g = geos[id] = new THREE.BufferGeometry(); let o = m.at; const base = geos[kind + (far ? '' : '_')];
    if (base) { g.setAttribute('position', base.attributes.position); g.setAttribute('uv', base.attributes.uv); } else { const p = new Int16Array(bin, o, m.verts * 3), q = new Float32Array(p.length); for (let i = 0; i < q.length; i++) q[i] = p[i] / 32000; g.setAttribute('position', new THREE.BufferAttribute(q, 3)); g.setAttribute('uv', new THREE.BufferAttribute(new Uint16Array(bin.slice(o + m.verts * 6, o + m.verts * 10)), 2, true)); }
    o += m.verts * 10; g.setIndex(new THREE.BufferAttribute(new Uint16Array(bin.slice(far ? o + m.near * 2 : o, far ? o + (m.near + m.far) * 2 : o + m.near * 2)), 1)); return g;
  }
  function rocks(kind, cap, { far = false, cast = true } = {}) {
    const m = meta.rocks[kind], [g, at] = inst(rockGeometry(kind, far), cap, [['iP', 4], ['iQ', 4], ['iC', 4]]), mesh = new THREE.Mesh(g, rockMat); mesh.customDepthMaterial = rockDepth; mesh.castShadow = cast; mesh.receiveShadow = true; mesh.frustumCulled = false; mesh.name = 'nature ' + kind;
    const set = { mesh, cap, n: 0, attributes: at, tris: g.index.count / 3, clear() { set.n = 0; },
      put(i, x, y, z, o = {}) { const w = o.width ?? m.width, h = o.height ?? w * m.height, r = o.seed ?? ((i * .618034) % 1); mult(m.mean, o, M); at.iP.setXYZW(i, x, y - (o.sink ?? SINK[kind] ?? .06) * h, z, h / m.height); at.iQ.setXYZW(i, w, o.turn ?? r, o.sea ? 1 : 0, o.sun ?? 1); at.iC.setXYZW(i, M[0], M[1], M[2], r); }, // positions are in units of the width: the height is scaled by h / m.height
      add(x, y, z, o) { if (set.n >= cap) return -1; set.put(set.n, x, y, z, o); return set.n++; },
      commit() { g.instanceCount = set.n; mesh.visible = set.n > 0; pushAll(at, set.n); }, dispose() { g.dispose(); } };
    return set;
  }
  return { meta, kinds, index, rockKinds: Object.keys(meta.rocks), plants, rocks, uSun, materials: { plantMat, plantDepth, soilMat, rockMat, rockDepth }, dispose() { for (const t of [pc, pn, rc, rn]) t.dispose(); for (const m of [plantMat, plantDepth, soilMat, rockMat, rockDepth]) m.dispose(); for (const k in geos) geos[k].dispose(); if (cacheLevel === level) cache = null; } };
}
