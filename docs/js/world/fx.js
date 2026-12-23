// Water thrown about and water disturbed: blows, splashes, foam, wakes, slicks. And wet(): the material patch for anything that swims.
import * as THREE from 'three';
import { U, quality } from '../shared.js';
import { FOG_GLSL } from '../render/fog.js';
import { grainTile } from './sea.js';

// Patch a MeshStandard/Physical/Lambert material so that whatever is under y = 0 is seen through the sea: dimmed and tinted with depth,
// wavering, and never hidden by the flat surface above it. clear: metres at which about a third is still visible (sand bays 9, blue water 5).
export function wet(material, { clear = 6 } = {}) {
  material.transparent = true; material.depthWrite = true; const own = material.onBeforeCompile; const uClear = { value: clear }; material.userData.clear = uClear;
  material.onBeforeCompile = (s, r) => {
    own?.call(material, s, r); s.uniforms.uTimeW = U.uTime; s.uniforms.uClear = uClear;
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying float vWetY; varying vec3 vWetP; uniform float uTimeW;')
      .replace('#include <project_vertex>', `
        vec4 mvPosition = vec4(transformed, 1.);
        #ifdef USE_INSTANCING
          mvPosition = instanceMatrix * mvPosition;
        #endif
        vec4 wPw = modelMatrix * mvPosition; vWetY = wPw.y; float dW = max(-wPw.y, 0.);
        vec2 oW = vec2(sin(wPw.z * 1.3 + uTimeW * 1.9) + .6 * sin(wPw.x * 2.7 - uTimeW * 2.6), sin(wPw.x * 1.1 - uTimeW * 1.7) + .6 * sin(wPw.z * 2.3 + uTimeW * 2.9)) * min(dW, 3.) * .05; wPw.xz += oW; vWetP = wPw.xyz;
        mvPosition = modelViewMatrix * vec4(transformed, 1.); // own space first: world coordinates are too coarse this far out
        #ifdef USE_INSTANCING
          mvPosition = modelViewMatrix * instanceMatrix * vec4(transformed, 1.);
        #endif
        mvPosition.xyz += mat3(viewMatrix) * vec3(oW.x, 0., oW.y); gl_Position = projectionMatrix * mvPosition;
        { vec3 ray = wPw.xyz - cameraPosition; float k = dW > 0. ? cameraPosition.y / max(cameraPosition.y - wPw.y, .01) : 1.; k *= 1. - (.9 - min(.8, dW * .1)) / max(length(ray) * k, 6.); vec4 q = projectionMatrix * viewMatrix * vec4(cameraPosition + ray * k, 1.); gl_Position.z = q.z / q.w * gl_Position.w; }`);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vWetY; varying vec3 vWetP; uniform float uClear, uTimeW;')
      .replace('#include <opaque_fragment>', `#include <opaque_fragment>
        if (vWetY < .15) { float dW = max(-vWetY, 0.); vec3 vW = normalize(cameraPosition - vWetP); float path = dW * (1. + .6 / max(vW.y, .25)); vec3 tint = exp(-path * vec3(.30, .075, .06) * 6. / uClear);
          gl_FragColor.rgb *= tint * mix(1., .62, smoothstep(-.15, .3, dW)); float fr = pow(1. - max(vW.y, 0.), 4.);
          gl_FragColor.a *= mix(1., exp(-path / uClear) * .92 * (1. - fr) , smoothstep(-.1, .25, dW)) ; }`);
  };
  const key = material.customProgramCacheKey?.() ?? ''; material.customProgramCacheKey = () => key + 'wet1'; return material;
}

export function createFx({ scene }) {
  const Q = quality.level, NP = [700, 1600, 3200][Q], NF = [90, 160, 260][Q];
  const light = { uSunColor: U.uSunColor, uSkyColor: U.uSkyColor, uSunDir: U.uSunDir, uTime: U.uTime, fogDensity: { value: null }, fogColor: { value: new THREE.Color() } };
  // ---- spray: torn rags of droplets that fly, slow down in the air and drift with the wind; heavy ones are drawn out along their path. All motion is in the vertex shader ----
  const quad = new THREE.PlaneGeometry(1, 1), sg = new THREE.InstancedBufferGeometry(); sg.index = quad.index; sg.setAttribute('position', quad.getAttribute('position'));
  const p0 = new THREE.InstancedBufferAttribute(new Float32Array(NP * 4), 4), v0 = new THREE.InstancedBufferAttribute(new Float32Array(NP * 4), 4), k0 = new THREE.InstancedBufferAttribute(new Float32Array(NP * 4), 4); for (const a of [p0, v0, k0]) a.setUsage(THREE.DynamicDrawUsage); k0.array.fill(0); p0.array.fill(-1e4);
  sg.setAttribute('aP', p0); sg.setAttribute('aV', v0); sg.setAttribute('aK', k0); sg.instanceCount = NP; // aP: xyz, birth  aV: velocity, life  aK: size from, size to, opacity, gravity
  const sm = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, fog: true, uniforms: { ...light, uWind: U.uWind, uCam: U.uAnchor }, vertexShader: `
    attribute vec4 aP, aV, aK; varying vec2 vQ; varying float vA, vS, vG; uniform float uTime; uniform vec3 uWind;
    #include <fog_pars_vertex>
    void main(){ float a = uTime - aP.w, L = aV.w, u = a / max(L, .01); if (u < 0. || u > 1. || aK.z <= 0.) { gl_Position = vec4(2., 2., 2., 1.); return; }
      float dr = mix(1.1, .25, step(6., aK.w)); vec3 p = aP.xyz + aV.xyz * (1. - exp(-dr * a)) / dr; p.y -= .5 * aK.w * a * a * mix(.35, 1., step(6., aK.w)); p.xz += uWind.xy * uWind.z * 7. * (a - (1. - exp(-a * .8)) / .8) * step(aK.w, 5.99) * .6; 
      float sz = mix(aK.x, aK.y, sqrt(u)) * mix(1.25, 1.7, step(6., aK.w)); vQ = position.xy * 2.; vS = fract(aP.w * 7.31 + aP.x * 1.7); vA = aK.z * smoothstep(0., .06, u) * pow(1. - u, 1.3) * smoothstep(-.6, .1, p.y);
      vec4 mvPosition = viewMatrix * vec4(p, 1.); float r = vS * 6.283 + a * .4; vG = step(6., aK.w); vec2 ax = vec2(cos(r), sin(r)); float st = 1.;
      if (vG > .5) { vec3 v = aV.xyz * exp(-dr * a); v.y -= aK.w * a; vec2 w = (viewMatrix * vec4(v, 0.)).xy; float l = length(w); if (l > .3) { ax = w / l; st = 1. + min(l * .07 / max(sz, .05), 1.6); } }
      vA *= mix(.85, .8, vG) / sqrt(st); mvPosition.xy += mat2(ax, vec2(-ax.y, ax.x)) * (position.xy * vec2(st, 1.)) * sz; gl_Position = projectionMatrix * mvPosition;
      #include <fog_vertex>
    }`, fragmentShader: `varying vec2 vQ; varying float vA, vS, vG; uniform sampler2D tGrain; uniform vec3 uSunColor, uSkyColor, uSunDir;
    #include <common>
    #include <fog_pars_fragment>
    void main(){ float r = length(vQ); if (r > 1.) discard; vec2 o = vec2(vS * 3.7, vS * 9.1); vec4 g = texture2D(tGrain, vQ * .13 + o), h = texture2D(tGrain, vQ * mix(.23, .055, vG) - o.yx); float body = exp(-r * r * 3.2) * smoothstep(1., .6, r);
      float a = vA * body * mix(smoothstep(.22, .85, g.r * .6 + h.r * .5 + body * .1), (.26 + 1.7 * smoothstep(.50, .74, h.b)) * smoothstep(.3, .6, g.r + body * .2), vG); // a veil for breath, beads for thrown water

      vec3 V = normalize(vFogRel); float fw = pow(max(dot(V, uSunDir), 0.), 6.); gl_FragColor = vec4((uSunColor * (.56 + 1.1 * fw) + uSkyColor * .85) * .92, a);
      #include <fog_fragment>
    }` }); sm.uniforms.tGrain = { value: grainTile() };
  const spray = new THREE.Mesh(sg, sm); spray.frustumCulled = false; spray.renderOrder = 400; scene.add(spray); let np = 0, dirtyP = false;
  function drop(x, y, z, vx, vy, vz, life, s0, s1, op, g = 9.8, delay = 0) { const i = np++ % NP, a = i * 4; p0.array.set([x, y, z, U.uTime.value + delay], a); v0.array.set([vx, vy, vz, life], a); k0.array.set([s0, s1, op, g], a); dirtyP = true; }
  // ---- marks on the surface: foam patches, rings, slicks, wakes ----
  const fg = new THREE.InstancedBufferGeometry(), fl = new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2); fg.index = fl.index; fg.setAttribute('position', fl.getAttribute('position'));
  const f0 = new THREE.InstancedBufferAttribute(new Float32Array(NF * 4).fill(-1e4), 4), f1 = new THREE.InstancedBufferAttribute(new Float32Array(NF * 4), 4), f2 = new THREE.InstancedBufferAttribute(new Float32Array(NF * 4), 4); for (const a of [f0, f1, f2]) a.setUsage(THREE.DynamicDrawUsage); fg.setAttribute('aP', f0); fg.setAttribute('aS', f1); fg.setAttribute('aK', f2); fg.instanceCount = NF; // aP: x, z, heading, birth  aS: half length, half width, growth, life  aK: kind, opacity, -, -
  const fm = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, fog: true, uniforms: { ...light, tGrain: { value: grainTile() } }, vertexShader: `attribute vec4 aP, aS, aK; varying vec2 vQ, vW, vS; varying float vU, vK, vO, vL; uniform float uTime;
    #include <fog_pars_vertex>
    void main(){ float a = uTime - aP.w, u = a / max(aS.w, .01); if (u < 0. || u > 1.) { gl_Position = vec4(2., 2., 2., 1.); return; } float g = 1. + aS.z * sqrt(u), c = cos(aP.z), s = sin(aP.z); vec2 q = vec2(position.x * aS.y, position.z * aS.x) * g; vec3 p = vec3(aP.x + q.x * c + q.y * s, .05 + aK.z, aP.y - q.x * s + q.y * c);
      vQ = position.xz; vW = q; vS = fract(vec2(aP.w * 7.31 + aP.x * .37, aP.w * 3.17 + aP.y * .53)); vL = clamp((aS.x + aS.y) * 1.1, 1.3, 11.); vU = u; vK = aK.x; vO = aK.y; vec4 mvPosition = viewMatrix * vec4(p, 1.); gl_Position = projectionMatrix * mvPosition; vec3 ray = p - cameraPosition; vec4 z = projectionMatrix * viewMatrix * vec4(cameraPosition + ray * (1. - 1.2 / max(length(ray), 4.)), 1.); gl_Position.z = z.z / z.w * gl_Position.w;
      #include <fog_vertex>
    }`, fragmentShader: `varying vec2 vQ, vW, vS; varying float vU, vK, vO, vL; uniform sampler2D tGrain; uniform vec3 uSunColor, uSkyColor, uSunDir; uniform float uTime;
    #include <common>
    #include <fog_pars_fragment>
    void main(){ float r = length(vQ), a; vec4 g = texture2D(tGrain, vW / vL + vS + uTime * .003), g2 = texture2D(tGrain, vW.yx / (vL * .37) - vS); float lace = g.g * .6 + g2.g * .5, fade = (1. - vU); vec3 c = uSunColor * (uSunDir.y * .8 + .15) + uSkyColor * .9; c *= .82;
      if (vK < .5) { // foam: churned water, white and thick where it was struck, tearing into lace as it spreads, over a pale cloud of drowned air that outlives it
        vec4 n = texture2D(tGrain, vW / (vL * 2.3) + vS.yx); float q = length(vQ + (vec2(n.r, g.a) - .5) * .85) + (g2.r - .5) * .25, core = smoothstep(1., .1, q), thick = core * (1.25 - 1.35 * vU), film = g.g * .5 + g2.g * .38 + g.r * .22;
        float white = smoothstep(.80 - .72 * thick, 1.12 - .66 * thick, film) * smoothstep(.02, .3, core), cloud = core * smoothstep(1., .3, vU) * .34;
        a = max(white * .9, cloud); vec3 deep = (uSunColor * (uSunDir.y * .7 + .1) + uSkyColor * .7) * vec3(.13, .37, .38); c = mix(deep, c * (.74 + .34 * g2.r + .12 * g.b), white * .9 / max(a, .001) * smoothstep(.0, .4, white)); }
      else if (vK < 1.5) { a = smoothstep(.70, .84, r) * smoothstep(1., .88, r) * smoothstep(.25, .65, g.r + g2.r * .3 - .1) * .5; c = uSkyColor * 1.1 + uSunColor * .10; }   // ring: a ripple that mirrors the sky, never whole
      else if (vK < 2.5) { a = smoothstep(1., .75, r + (g.r - .5) * .25) * .5; c = uSkyColor * 1.05 + uSunColor * .03; }                      // slick: a smooth, bright "footprint"
      else { float y = vQ.y * .5 + .5, w = abs(vQ.x) / mix(.16, 1., y); a = (smoothstep(1., .82, w) * smoothstep(.5, .85, w) * .8 + smoothstep(.45, .0, abs(vQ.x) / mix(.14, .4, y)) * (1. - y * .6)) * smoothstep(1., .55, y) * smoothstep(.15, .6, lace + .2 * (1. - y)); } // wake: arms and a boiling middle; z = -1 is the bow
      gl_FragColor = vec4(c, clamp(a * vO * smoothstep(0., .05, vU) * (vK < 2.5 ? pow(fade, .7) : 1. ), 0., 1.));
      #include <fog_fragment>
    }` });
  const marks = new THREE.Mesh(fg, fm); marks.frustumCulled = false; marks.renderOrder = 300; scene.add(marks); let nf = 0, dirtyF = false;
  const KIND = { foam: 0, ring: 1, slick: 2, wake: 3 };
  const r = Math.random;
  const fx = {
    drop,
    // a whale's breath. at: Vector3 of the blowhole, height m, lean: Vector3 direction it is thrown (length ~0..1), twin: two plumes (right whales)
    blow(at, height = 4, lean = null, twin = false) { const n = [26, 50, 90][Q]; for (let i = 0; i < n; i++) { const k = r(), v = Math.sqrt(2 * 3.4 * height) * (.35 + .75 * k), side = twin ? (i & 1 ? 1 : -1) * .3 : 0; drop(at.x + (r() - .5) * .3, at.y + .1, at.z + (r() - .5) * .3, (lean?.x || 0) * v * .5 + (r() - .5) * v * .16 + side * v * .5, v, (lean?.z || 0) * v * .5 + (r() - .5) * v * .16 + side * v * .2, 1.6 + 2.6 * r(), .25, height * (.22 + .3 * r()), .15, 2.6, r() * .35); } },
    // something heavy meets the water: radius m of the body, height m of the crown
    splash(x, z, radius = 1, height = 2, amount = 1) { const n = Math.min(150, ([14, 30, 60][Q] * Math.sqrt(radius + .3) * amount) | 0); for (let i = 0; i < n; i++) { const a = r() * 6.283, k = r(), v = Math.sqrt(19.6 * height) * (.3 + .8 * r()); drop(x + Math.cos(a) * radius * (.5 + .5 * k), 0, z + Math.sin(a) * radius * (.5 + .5 * k), Math.cos(a) * v * .42, v, Math.sin(a) * v * .42, .5 + v * .13 + r() * .5, .12 + radius * .1, .35 + radius * .5 * r(), .7, 9.8, r() * .12); if (i % 3 === 0) drop(x + Math.cos(a) * radius * k, .1, z + Math.sin(a) * radius * k, Math.cos(a) * v * .15, v * .4, Math.sin(a) * v * .15, 1.5 + r() * 1.5, radius * .4, radius * 1.6, .22, 1.5, .1); } fx.mark('foam', x, z, radius * 1.7, radius * 1.7, 6 + radius * 2.2); },
    // kind: 'foam' | 'ring' | 'slick' | 'wake'. heading: 0 = north, positive left. Wakes: call every ~0.3 s behind a moving boat, or attach wake()
    mark(kind, x, z, halfLen, halfWid = halfLen, life = 6, { heading = 0, grow = .8, opacity = .9, y = 0 } = {}) { const a = (nf++ % NF) * 4; f0.array.set([x, z, heading, U.uTime.value], a); f1.array.set([halfLen, halfWid, grow, life], a); f2.array.set([KIND[kind], opacity, y, 0], a); dirtyF = true; },
    update() { if (dirtyP) { p0.needsUpdate = v0.needsUpdate = k0.needsUpdate = true; dirtyP = false; } if (dirtyF) { f0.needsUpdate = f1.needsUpdate = f2.needsUpdate = true; dirtyF = false; } },
  };
  return fx;
}
