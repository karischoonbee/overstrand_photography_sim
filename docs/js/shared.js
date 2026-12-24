// Values every module may read. Only main.js and render.js write to them.
// Grown from shared.js in Mabamba by soldierinwhite (GPL-3.0).
import * as THREE from 'three';
Math.hypot = (a = 0, b = 0, c = 0, d = 0) => Math.sqrt(a * a + b * b + c * c + d * d); // V8's own is several times slower

export const U = {                        // shared uniforms: reference these objects directly in materials
  uTime:     { value: 0 },                // seconds
  uWind:     { value: new THREE.Vector3(-.55, -.83, .5) }, // the south-easter: direction the air moves (x, z), strength 0..1 in .z
  uSunDir:   { value: new THREE.Vector3(.8, .2, .5).normalize() }, // towards the sun
  uSunColor: { value: new THREE.Color(1, .9, .7) },
  uSkyColor: { value: new THREE.Color(.5, .6, .7) },       // ambient sky colour
  uZen:      { value: new THREE.Color(.2, .4, .7) },       // sky overhead and half way up, for cheap reflections
  uMid:      { value: new THREE.Color(.5, .6, .7) },
  uFog:      { value: null },             // the atmosphere's vec4[6], set by render/fog.js
  uPlayer:   { value: new THREE.Vector3() },               // the aeroplane
  uAnchor:   { value: new THREE.Vector3() },               // whole-metre point near the camera; subtract it early to keep precision
  uWaveOff:  { value: Array.from({ length: 5 }, () => new THREE.Vector2()) }, // scroll of the five wave layers, relative to the anchor
  uPixel:    { value: .001 },             // angle of one pixel (radians): size on the ground = uPixel * distance
  uSwell:    { value: 1 },                // height of the sea state, about 0.6..1.4
};
export const quality = { level: 2 };      // 0 low, 1 medium, 2 high. Set before modules are created.

export function rng(seed = 1) {
  let s = seed >>> 0;
  return () => { s = (s + 0x6D2B79F5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
export const clamp = (x, a = 0, b = 1) => x < a ? a : x > b ? b : x;
export const lerp = (a, b, t) => a + (b - a) * t;
export const LENS = { min: 150, max: 1200 };  // the zoom, in millimetres on full frame
export const fNumber = mm => 5 + 1.3 * clamp(mm / 600) + 2.7 * clamp((mm - 600) / 600); // wide open: f/5 .. 6.3 at 600 mm .. 9 at 1200 mm
export const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
export const damp = (a, b, rate, dt) => a + (b - a) * (1 - Math.exp(-rate * dt));
export const angleDelta = (a, b) => { let d = (b - a) % (Math.PI * 2); if (d > Math.PI) d -= Math.PI * 2; if (d < -Math.PI) d += Math.PI * 2; return d; };
export const hash2 = (a, b) => { let n = Math.imul(a, 374761393) + Math.imul(b, 668265263) | 0; n = Math.imul(n ^ (n >>> 13), 1274126177); return ((n ^ (n >>> 16)) >>> 0) / 4294967296; };
export function noise2(x, y) {            // 2D value noise, 0..1
  const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi, u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  return lerp(lerp(hash2(xi, yi), hash2(xi + 1, yi), u), lerp(hash2(xi, yi + 1), hash2(xi + 1, yi + 1), u), v);
}
export const NOISE_GLSL = /* glsl */`
float h31(vec3 p){p=fract(p*.1031);p+=dot(p,p.zyx+31.32);return fract((p.x+p.y)*p.z);}
float vn3(vec3 p){vec3 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);
 return mix(mix(mix(h31(i),h31(i+vec3(1,0,0)),f.x),mix(h31(i+vec3(0,1,0)),h31(i+vec3(1,1,0)),f.x),f.y),
            mix(mix(h31(i+vec3(0,0,1)),h31(i+vec3(1,0,1)),f.x),mix(h31(i+vec3(0,1,1)),h31(i+vec3(1,1,1)),f.x),f.y),f.z);}
float fbm3(vec3 p){return vn3(p)*.5+vn3(p*2.03+7.1)*.27+vn3(p*4.1+3.7)*.15+vn3(p*8.3+1.3)*.08;}
`;
