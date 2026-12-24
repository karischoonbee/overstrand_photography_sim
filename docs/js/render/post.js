// From Mabamba by soldierinwhite (GPL-3.0); the lens is now a 150-1200 mm f/5-9.
// Everything after the scene: depth of field, bloom, light shafts, and one combined finishing pass.
import * as THREE from 'three';
import { P } from './palette.js';
import { fNumber } from '../shared.js';
import { pass, draw, target, v } from './pass.js';

const LIN = 'float viewZ(sampler2D t, vec2 uv){ float z = texture2D(t, uv).r; return uNF.x * uNF.y / (uNF.y - z * (uNF.y - uNF.x)); }\n';
// signed blur radius in pixels of a half-size picture: negative in front of the focus
const COC = 'uniform vec4 uLens; float coc(float z){ return clamp(uLens.x * (1. / uLens.y - 1. / z), -uLens.z, uLens.z); }\n';

export function createPost({ renderer, level, bytes }) {
  const nf = v(new THREE.Vector2()), lens = v(new THREE.Vector4(0, 10, 1, 0)), px = v(new THREE.Vector2()), scene = v(null), depth = v(null);
  let T = {}, chain = [], W = 0, H = 0;
  // ---- depth of field ----
  const TAPS = [18, 34, 56][level];
  const dofDown = pass(`uniform sampler2D tS, tD; uniform vec2 uNF, uPx; ${LIN}${COC}
    void main(){ vec3 c = vec3(0.); float w = 0., far = -1e3, near = 1e3; for (int i = 0; i < 4; i++) { vec2 p = vUv + (vec2(i & 1, i >> 1) - .5) * uPx; vec3 s = min(texture2D(tS, p).rgb, vec3(24.)); float k = coc(viewZ(tD, p)), q = 1. / (1. + max(s.r, max(s.g, s.b)) * .25); c += s * q; w += q; near = min(near, k); far = max(far, k); }
      gl_FragColor = vec4(c / w, near < -.7 ? near : far); }`, { tS: scene, tD: depth, uNF: nf, uLens: lens, uPx: px });
  const dofTile = pass(`uniform sampler2D tS; uniform vec2 uPx; void main(){ float m = 0.; for (int y = 0; y < 4; y++) for (int x = 0; x < 4; x++) m = max(m, -texture2D(tS, vUv + (vec2(x, y) - 1.5) * 2. * uPx).a); gl_FragColor = vec4(m, 0., 0., 1.); }`, { tS: v(null), uPx: v(new THREE.Vector2()) });
  const dofDilate = pass(`uniform sampler2D tS; uniform vec2 uPx; uniform float uR; void main(){ float m = 0.; for (int y = -3; y <= 3; y++) for (int x = -3; x <= 3; x++) { vec2 o = vec2(x, y); float s = texture2D(tS, vUv + o * uPx).r; if (s + 6. >= length(o) * 8. - 4.) m = max(m, s); } gl_FragColor = vec4(m, 0., 0., 1.); }`, { tS: v(null), uPx: v(new THREE.Vector2()), uR: v(1) });
  const dofBlur = pass(`uniform sampler2D tS, tT; uniform vec2 uPx;
    void main(){ vec4 c0 = texture2D(tS, vUv); float nr = texture2D(tT, vUv).r, R = max(max(c0.a, 0.), nr); if (R < .6) { gl_FragColor = vec4(c0.rgb, 0.); return; }
      vec3 fc = c0.rgb, nc = vec3(0.); float fw = 1., nw = 0.; const float G = 2.39996323; float a0 = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715)))) * 6.283;
      for (int i = 0; i < ${TAPS}; i++) { float r = sqrt((float(i) + .5) / float(${TAPS})), a = float(i) * G + a0; vec2 o = vec2(cos(a), sin(a)) * r * R; vec4 s = textureLod(tS, vUv + o * uPx, 0.); float d = r * R;
        float far = min(s.a, max(c0.a, 0.) + 1.5), fk = smoothstep(d - 1., d + 1., max(far, 0.)) * (s.a > -.5 ? 1. : 0.);    // sharp things never smear over the background
        float rim = 1. + .35 * smoothstep(.55, 1., d / max(abs(s.a), 1.)); fc += s.rgb * fk * rim; fw += fk * rim;
        float n = -s.a, nk = smoothstep(d - 1., d + 1., n) * step(.7, n) / max(n * n, 1.); nc += s.rgb * nk; nw += nk; }
      float near = clamp(nw * R * R / float(${TAPS}) * 1.35, 0., 1.);
      vec3 far = fc / fw; gl_FragColor = vec4(mix(far, nc / max(nw, 1e-5), near), max(near, smoothstep(.4, 1.6, c0.a))); }`, { tS: v(null), tT: v(null), uPx: v(new THREE.Vector2()) });
  const dofFill = pass(`uniform sampler2D tS; uniform vec2 uPx; void main(){ vec4 s = texture2D(tS, vUv) * 4.; for (int i = 0; i < 4; i++) { vec2 o = vec2(i & 1, i >> 1) * 2. - 1.; s += texture2D(tS, vUv + o * uPx * 1.2) * 2.; s += texture2D(tS, vUv + (i < 2 ? vec2(o.x, 0.) : vec2(0., i == 2 ? 1. : -1.)) * uPx * 1.6) * 1.5; } gl_FragColor = s / 18.; }`, { tS: v(null), uPx: v(new THREE.Vector2()) });
  // ---- bloom ----
  const down = pass(`uniform sampler2D tS; uniform vec2 uPx; uniform float uFirst; vec3 g(vec2 o){ vec3 c = texture2D(tS, vUv + o * uPx).rgb; if (uFirst > .5) { c = min(c, vec3(40.)); float l = max(c.r, max(c.g, c.b)); c *= smoothstep(.55, 1.6, l) / (1. + l * .12); } return c; }
    void main(){ vec3 c = g(vec2(0.)) * .125 + (g(vec2(-1, -1)) + g(vec2(1, -1)) + g(vec2(-1, 1)) + g(vec2(1, 1))) * .125 + (g(vec2(-2, 0)) + g(vec2(2, 0)) + g(vec2(0, -2)) + g(vec2(0, 2))) * .0625 + (g(vec2(-2, -2)) + g(vec2(2, -2)) + g(vec2(-2, 2)) + g(vec2(2, 2))) * .03125; gl_FragColor = vec4(c, 1.); }`, { tS: v(null), uPx: v(new THREE.Vector2()), uFirst: v(0) });
  const up = pass(`uniform sampler2D tS; uniform vec2 uPx; uniform float uK; void main(){ vec3 c = texture2D(tS, vUv).rgb * 4.; for (int i = 0; i < 4; i++) { vec2 o = vec2(i & 1, i >> 1) * 2. - 1.; c += texture2D(tS, vUv + o * uPx).rgb; c += texture2D(tS, vUv + (i < 2 ? vec2(o.x, 0.) : vec2(0., i == 2 ? 1. : -1.)) * uPx).rgb * 2.; } gl_FragColor = vec4(c / 16. * uK, 1.); }`, { tS: v(null), uPx: v(new THREE.Vector2()), uK: v(1) }, { blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, transparent: true });
  // ---- light shafts: smear the bright sky around the sun outwards ----
  const rayMask = pass(`uniform sampler2D tS, tD; uniform vec2 uSun, uAsp; void main(){ float z = texture2D(tD, vUv).r; vec2 d = (vUv - uSun) * uAsp; float k = exp(-dot(d, d) * 5.); vec3 c = z > .99999 ? min(texture2D(tS, vUv).rgb, vec3(3.)) : vec3(0.); gl_FragColor = vec4(c * k, 1.); }`, { tS: scene, tD: depth, uSun: v(new THREE.Vector2()), uAsp: v(new THREE.Vector2()) });
  const rayBlur = pass(`uniform sampler2D tS; uniform vec2 uSun; uniform float uLen; void main(){ vec2 st = (uSun - vUv) * uLen / 14.; vec3 c = vec3(0.); float w = 0.; float j = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715)))); for (int i = 0; i < 14; i++) { float k = 1. - float(i) / 18.; c += texture2D(tS, vUv + st * (float(i) + j)).rgb * k; w += k; } gl_FragColor = vec4(c / w, 1.); }`, { tS: v(null), uSun: rayMask.uniforms.uSun, uLen: v(.3) });

  // ---- light meter: the mean brightness of the picture, kept in one pixel and followed slowly; deep shade gets a longer exposure ----
  const KEY = '-1.75';
  const meter = pass(`uniform sampler2D tS, tP; uniform float uEx, uK; void main(){ float s = 0., w = 0.; for (int y = 0; y < 8; y++) for (int x = 0; x < 8; x++) { vec2 p = (vec2(x, y) + .5) / 8., q = p - .5; float k = exp(-dot(q, q) * 5.); s += k * log(max(dot(texture2D(tS, p).rgb, vec3(.2126, .7152, .0722)), 1e-4) * uEx); w += k; }
      float a = clamp(s / w, -9., 3.), b = texture2D(tP, vec2(.5)).r; if (!(a < 4.)) a = KEY; if (!(b < 4.)) b = a; gl_FragColor = vec4(mix(b, a, uK), 0., 0., 1.); }`, { tS: scene, tP: v(null), uEx: v(1), uK: v(1) }, { defines: { KEY } });
  const one = { type: THREE.FloatType, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter }; let M0 = target(1, 1, one), M1 = target(1, 1, one), metered = false;

  // ---- finish: focus mix, bloom, shafts, filmic curve, grade, vignette, grain, dither ----
  const fin = pass(`uniform sampler2D tS, tD, tDof, tBloom, tRays, tMeter; uniform vec2 uNF, uPx, uCrop; uniform vec3 uSh, uHi, uRayC; uniform float uEx, uSat, uBloom, uSeed, uSharp, uDof, uVig, uNight, uLift, uAuto; ${LIN}${COC}
    vec3 agx(vec3 c){ // AgX (Troy Sobotka), polynomial fit by Benjamin Wrensch, with a firmer look
      c = mat3(.842479062253094, .0423282422610123, .0423756549057051, .0784335999999992, .878468636469772, .0784336, .0792237451477643, .0791661274605434, .879142973793104) * max(c, 1e-6);
      c = clamp((log2(c) + 11.4) / 15.6, 0., 1.); vec3 x2 = c * c, x4 = x2 * x2;
      c = 15.5 * x4 * x2 - 40.14 * x4 * c + 31.96 * x4 - 6.868 * x2 * c + .4298 * x2 + .1191 * c - .00232;
      float l = dot(c, vec3(.2126, .7152, .0722)); c = l + (pow(max(c, 0.), vec3(1.32)) * 1.05 - l) * uSat * 1.14;
      c = mat3(1.19687900512017, -.0528968517574562, -.0529716355144438, -.0980208811401368, 1.15190312990417, -.0980434501171241, -.0990297440797205, -.0989611768448433, 1.15107367264116) * c;
      return clamp(c, 0., 1.); }                                                                                       // already display-encoded (about gamma 2.2)
    vec3 at(vec2 o, vec2 uv){ return min(texture2D(tS, uv + o * uPx).rgb, vec3(12.)); }
    void main(){ vec2 uv = (vUv - .5) * uCrop + .5; vec3 c = at(vec2(0.), uv);
      vec3 l = at(vec2(-1, 0), uv), r = at(vec2(1, 0), uv), u = at(vec2(0, 1), uv), d = at(vec2(0, -1), uv), mn = min(c, min(min(l, r), min(u, d))), mx = max(c, max(max(l, r), max(u, d)));
      vec3 k = sqrt(clamp(min(mn, 1.5 - min(mx, vec3(1.5))) / max(mx, 1e-4), 0., 1.)); float ks = dot(k, vec3(.333)) * uSharp; c = max(vec3(0.), (c - (l + r + u + d) * ks) / (1. - 4. * ks)); // contrast-adaptive sharpening
      if (uDof > .5) { vec4 b = texture2D(tDof, uv); float f = coc(viewZ(tD, uv)); c = mix(c, b.rgb, max(b.a * step(-.6, f), smoothstep(.35, 1.4, abs(f)))); }
      c += texture2D(tBloom, uv).rgb * uBloom + texture2D(tRays, uv).rgb * uRayC;
      vec2 q = vUv - .5; c *= uEx * clamp(exp((KEY - texture2D(tMeter, vec2(.5)).r) * uAuto), 1., 1.8) * (1. - uVig * smoothstep(.08, .75, dot(q, q) * 1.5));
      float sl = dot(c, vec3(.2126, .7152, .0722)); c *= 1. + uLift * sl / (sl + .02) * exp(-sl * 7.);                                                // open the shadows as a photographer would; black stays black
      c = agx(c); float y = dot(c, vec3(.2126, .7152, .0722)); c *= mix(uSh, uHi, smoothstep(.12, .72, y)); c = mix(c, c * c * (3. - 2. * c), .16);
      vec3 p3 = fract(vec3(gl_FragCoord.xyx) * .1031 + uSeed); p3 += dot(p3, p3.yzx + 33.33); float n1 = fract((p3.x + p3.y) * p3.z), n2 = fract((p3.x + p3.z) * p3.y);
      c += (n1 + n2 - 1.) * (1.2 / 255. + (.011 + .012 * uNight) * (1. - y) * sqrt(max(y, 0.)));
      gl_FragColor = vec4(c, 1.); }`, { tS: scene, tD: depth, tDof: v(null), tBloom: v(null), tRays: v(null), uNF: nf, uLens: lens, uPx: px, uCrop: v(new THREE.Vector2(1, 1)), uSh: v(P.sh), uHi: v(P.hi), uRayC: v(new THREE.Color()), uEx: v(1), uSat: v(1), uBloom: v(.3), uSeed: v(0), uSharp: v(.1), uDof: v(0), uVig: v(.5), uNight: v(0), uLift: v(.6), tMeter: v(null), uAuto: v(0) }, { defines: { KEY } });
  const black = new THREE.DataTexture(new Uint8Array(4), 1, 1); black.needsUpdate = true;
  const sun = new THREE.Vector3(), fwd = new THREE.Vector3(); let seed = 0;
  const probeU = { tD: depth, uNF: nf, uP: v(new Float32Array(128)) }, probePass = pass(`uniform sampler2D tD; uniform vec2 uNF, uP[64]; ${LIN} void main(){ vec2 p = uP[int(gl_FragCoord.x)]; float z = texture2D(tD, p).r; float d = p.x < 0. || p.y < 0. || p.x > 1. || p.y > 1. || z > .9999995 ? 1e4 : viewZ(tD, p); ${bytes ? 'd = min(d / 60000., .99999); vec3 e = fract(d * vec3(1., 255., 65025.)); gl_FragColor = vec4(e.xy - e.yz / 255., e.z, 1.);' : 'gl_FragColor = vec4(d, 0., 0., 1.);'} }`, probeU);
  const free = () => { for (const t of Object.values(T)) t.dispose(); for (const t of chain) t.dispose(); T = {}; chain = []; };
  return {
    raysOn: true, dofOn: true, black,
    resize(w, h) {
      free(); W = w; H = h; px.value.set(1 / w, 1 / h); const hw = w >> 1, hh = h >> 1;
      let bw = level ? hw : w >> 2, bh = level ? hh : h >> 2; for (let i = 0; i < [4, 6, 6][level] && bh > 4; i++) { chain.push(target(bw, bh)); bw >>= 1; bh >>= 1; }
      T.r0 = target(w >> 2, h >> 2); T.r1 = target(w >> 2, h >> 2);
    },
    dofTargets() { if (T.d0) return; const a = W >> 1, b = H >> 1; T.d0 = target(a, b); T.d1 = target(a, b); T.d2 = target(a, b); const n = { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter }; T.t0 = target(Math.ceil(a / 8), Math.ceil(b / 8), n); T.t1 = target(Math.ceil(a / 8), Math.ceil(b / 8), n); },
    // runs all intermediate passes for the picture in rt; finish() may then be called more than once
    process(rt, camera, focus, dt) {
      scene.value = rt.texture; depth.value = rt.depthTexture; nf.value.set(camera.near, camera.far); const f = fin.uniforms;
      f.uDof.value = 0;
      if (focus && this.dofOn) { // thin lens, 24 mm high sensor
        this.dofTargets(); const fl = .012 / Math.tan(camera.fov * Math.PI / 360), S = Math.max(fl * 1.5, focus), N = fNumber(fl * 1000), c = fl / N * fl * S / (S - fl) / .024 * (H >> 1) * .5;
        lens.value.set(c, S, (H >> 1) * .05, 0); f.uDof.value = 1; const a = T.d0.width, b = T.d0.height;
        draw(renderer, dofDown, T.d0); dofTile.uniforms.tS.value = T.d0.texture; dofTile.uniforms.uPx.value.set(1 / a, 1 / b); draw(renderer, dofTile, T.t0);
        dofDilate.uniforms.tS.value = T.t0.texture; dofDilate.uniforms.uPx.value.set(1 / T.t0.width, 1 / T.t0.height); draw(renderer, dofDilate, T.t1);
        const g = dofBlur.uniforms; g.tS.value = T.d0.texture; g.tT.value = T.t1.texture; g.uPx.value.set(1 / a, 1 / b); draw(renderer, dofBlur, T.d1);
        dofFill.uniforms.tS.value = T.d1.texture; dofFill.uniforms.uPx.value.set(1 / a, 1 / b); draw(renderer, dofFill, T.d2); f.tDof.value = T.d2.texture;
      } else lens.value.set(0, 10, 1, 0);
      let src = rt; chain.forEach((t, i) => { const d = down.uniforms; d.tS.value = src.texture; d.uPx.value.set(1 / src.width, 1 / src.height); d.uFirst.value = i ? 0 : 1; draw(renderer, down, t); src = t; });
      for (let i = chain.length - 1; i > 0; i--) { const d = up.uniforms; d.tS.value = chain[i].texture; d.uPx.value.set(1 / chain[i].width, 1 / chain[i].height); d.uK.value = .95; draw(renderer, up, chain[i - 1]); }
      f.tBloom.value = chain[0].texture; f.uBloom.value = .085 + .05 * P.night;
      // shafts
      f.tRays.value = black; f.uRayC.value.setRGB(0, 0, 0); camera.getWorldDirection(fwd); const s = P.glowDir, c = fwd.dot(s);
      if (this.raysOn && P.night < .6 && c > .25) {
        sun.copy(camera.position).addScaledVector(s, 100).project(camera); const m = Math.max(Math.abs(sun.x), Math.abs(sun.y)), k = Math.min(1, Math.max(0, (1.7 - m) / .7)) * (1 - P.night);
        if (k > .01) { rayMask.uniforms.uSun.value.set(sun.x * .5 + .5, sun.y * .5 + .5); rayMask.uniforms.uAsp.value.set(camera.aspect, 1); draw(renderer, rayMask, T.r0);
          rayBlur.uniforms.tS.value = T.r0.texture; rayBlur.uniforms.uLen.value = .75; draw(renderer, rayBlur, T.r1); rayBlur.uniforms.tS.value = T.r1.texture; rayBlur.uniforms.uLen.value = .10; draw(renderer, rayBlur, T.r0);
          f.tRays.value = T.r0.texture; f.uRayC.value.copy(P.glow).multiplyScalar(k * (.16 + Math.min(.5, P.md * 7))); }
      }
      f.uEx.value = P.ex * 1.75; meter.uniforms.tP.value = M0.texture; meter.uniforms.uEx.value = f.uEx.value; meter.uniforms.uK.value = metered ? 1 - Math.exp(-dt * 2.5) : 1; metered = true;
      draw(renderer, meter, M1); const m = M0; M0 = M1; M1 = m; f.tMeter.value = M0.texture; f.uAuto.value = (focus ? .5 : .25) * (1 - P.night); f.uSat.value = P.sat; f.uNight.value = P.night; f.uLift.value = .95 - .45 * P.night; seed = (seed + dt * 7.13) % 1; f.uSeed.value = seed;
    },
    finish(out, crop, sharp, vig) { const f = fin.uniforms; f.uCrop.value.copy(crop); f.uSharp.value = sharp; f.uVig.value = vig; draw(renderer, fin, out); },
    probe(out, n, fill) { fill(probeU.uP.value); draw(renderer, probePass, out); },
    meter: () => M0,
    dispose() { free(); black.dispose(); M0.dispose(); M1.dispose(); for (const m of [meter, dofDown, dofTile, dofDilate, dofBlur, dofFill, down, up, rayMask, rayBlur, fin, probePass]) m.dispose(); },
  };
}
