// Renderer, light and picture finishing. See CONTRACT.md. After render.js in Mabamba by soldierinwhite (GPL-3.0), rebuilt for a world of kilometres.
// Frame: shadow -> world and cockpit into one multisampled float target -> post. The cockpit is squeezed into the nearest sliver of the depth range, so nothing outside can poke into the cabin.
import * as THREE from 'three';
import { FOG } from './render/fog.js';            // must stay first: patches the shader chunks
import { U, quality, clamp } from './shared.js';
import { P, palette } from './render/palette.js';
import { createSky } from './render/sky.js';
import { createPost } from './render/post.js';
import { target, warmPasses } from './render/pass.js';

export function guessQuality() {
  let name = ''; try { const g = document.createElement('canvas').getContext('webgl2'), e = g.getExtension('WEBGL_debug_renderer_info'); name = String(g.getParameter(e ? e.UNMASKED_RENDERER_WEBGL : g.RENDERER)); g.getExtension('WEBGL_lose_context')?.loseContext(); } catch { return 0; }
  const touch = matchMedia?.('(pointer: coarse)').matches && navigator.maxTouchPoints > 0;
  if (/swiftshader|llvmpipe|basic render|software|(u?hd) graphics|intel.*\bhd\b|mali-[gt]?[3-6]\d\b|adreno.*[3-5]\d\d/i.test(name)) return 0;
  if (touch) return /apple|webkit|adreno.*[78]\d\d|immortalis|mali-g7[12]\d|xclipse/i.test(name) ? 1 : 0;
  if (/apple m\d|webkit/i.test(name)) return 2;
  if (/or similar/i.test(name) && !/intel/i.test(name)) return 2;
  if (/intel|iris|apple|adreno|radeon(\(tm\))?( rx)? vega \d+ graphics|radeon(\(tm\))? graphics|radeon(\(tm\))? \d+m\b|mobile|geforce (mx|gt )|gtx (6|7|9[0-5])\d/i.test(name)) return 1;
  return 2;
}
// per level: pixel ratio cap, samples, shadow map size, frames between shadow updates
const CFG = [{ dpr: 1, ms: 2, sm: 1024, every: 2 }, { dpr: 1.25, ms: 4, sm: 1536, every: 2 }, { dpr: 1.5, ms: 4, sm: 2048, every: 1 }];
// The keyframes of palette.js are painted; this turns them into a photograph: grey-blue sky light instead of navy, more air, whites without cream, less colour everywhere.
const grey = new THREE.Color(), mute = (c, k) => { const l = c.r * .2126 + c.g * .7152 + c.b * .0722; return c.lerp(grey.setRGB(l, l, l), k); }, bounce = new THREE.Color();
function grade(P, h) {
  const day = Math.min(1, Math.max(0, (h - 5.7) / 1.1)); // dawn keeps its colour
  mute(P.zen, .2); mute(P.mid, .2); mute(P.hor, .12 + .08 * day); mute(P.glow, .10 + .12 * day); mute(P.sun, .10 + .16 * day); mute(P.lit, .2); mute(P.shd, .12 + .23 * day);
  P.haze *= 1.7; P.bank *= .4; P.md *= .75; /* seen flat over the sea, patches of mist read as stripes */ P.ex *= 1.03 - .19 * day; P.sat *= .97 - .03 * day; P.sh.lerp(ONE, .55); P.hi.lerp(ONE, .35 + .4 * day); P.hi.x -= .012 * day; P.hi.z += .022 * day;
  bounce.copy(P.sun).multiply(EARTH).multiplyScalar(Math.max(P.lightDir.y, .05)); // sunlit ground shining back into the shade
}
const ONE = new THREE.Vector3(1, 1, 1), EARTH = new THREE.Color(.20, .165, .12);
const STEPS = [[1, 0], [.87, 0], [.75, 0], [.66, 1], [.55, 1]]; // render scale, dropped features (1: light shafts)

export function createView({ canvas, scene, camera, cabin }) { // cabin: a second scene drawn with the same camera orientation (cockpit), may be null
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, depth: false, stencil: false, powerPreference: 'high-performance' });
  renderer.autoClear = false; renderer.info.autoReset = false; renderer.toneMapping = THREE.NoToneMapping; renderer.outputColorSpace = THREE.LinearSRGBColorSpace; // the finishing pass encodes by itself
  renderer.shadowMap.enabled = true; renderer.shadowMap.autoUpdate = false; renderer.setClearColor(0, 0);
  const gl = renderer.getContext();
  let gone = false; canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); if (gone) return; gone = true; dispatchEvent(new Event('gl-lost')); });
  scene.fog = new THREE.FogExp2(0x889999, 0); scene.fog.density = FOG;

  const sun = new THREE.DirectionalLight(0xffffff, 1), hemi = new THREE.HemisphereLight(0xffffff, 0x223311, .5); sun.castShadow = true; scene.add(sun, sun.target, hemi);
  const cabSun = new THREE.DirectionalLight(0xffffff, 1), cabHemi = new THREE.HemisphereLight(0xffffff, 0x303030, .5), cabCam = new THREE.PerspectiveCamera(60, 1, .04, 40); cabin?.add(cabSun, cabHemi);
  const F32 = renderer.extensions.has('EXT_color_buffer_float');
  const groundSink = { value: .3 }; // metres the ground is lowered in the shadow map, see terrain.js
  let level = -1, cfg, sky, post, main, W = 1, H = 1, vw = innerWidth, vh = innerHeight, step = 0, frame = 0, lens = null, hour = 7, clock = 0, clearAir = 0, box = 200;
  const focusAt = new THREE.Vector3(); // where the shadow box is centred; main.js moves it to what the player looks at

  function build(l) {
    if (sky) { scene.remove(sky.dome); sky.dispose(); post.dispose(); }
    level = l; cfg = CFG[l]; renderer.shadowMap.type = l ? THREE.PCFSoftShadowMap : THREE.PCFShadowMap;
    sky = createSky({ renderer, level: l }); post = createPost({ renderer, level: l, bytes: !F32 }); scene.add(sky.dome);
    const s = sun.shadow; s.map?.dispose(); s.map = null; s.camera.right = 0; /* placeSun sets the box again */ s.mapSize.set(cfg.sm, cfg.sm); s.camera.near = 1; s.normalBias = .05; s.bias = -.00006;
  }
  function size(w, h) {
    W = Math.max(64, w | 0); H = Math.max(64, h | 0); main?.depthTexture.dispose(); main?.dispose();
    main = target(W, H, { depthBuffer: true, samples: cfg.ms, ...(level || !F32 ? {} : { format: THREE.RGBFormat, internalFormat: 'R11F_G11F_B10F' }) });
    main.depthTexture = new THREE.DepthTexture(W, H, THREE.UnsignedIntType); post.resize(W, H); frame = 0;
  }
  const resize = (w = vw, h = vh) => { vw = Math.max(1, w); vh = Math.max(1, h); renderer.setPixelRatio(Math.min(devicePixelRatio || 1, cfg.dpr)); renderer.setSize(vw, vh, false); const c = renderer.domElement, s = STEPS[step][0]; size(c.width * s, c.height * s); };

  const lx = new THREE.Vector3(), ly = new THREE.Vector3(), c = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0);
  function placeSun() { // the box sits on what the camera looks at, grows with the view, and moves in whole texels so shadow edges never crawl
    const want = Math.min(900, Math.max(clamp(camera.fov * 20, 26, 45), camera.position.distanceTo(focusAt) * Math.tan(camera.fov * Math.PI / 360) * Math.max(1, camera.aspect) * 1.5)), snap = Math.pow(1.25, Math.ceil(Math.log(want) / Math.log(1.25)));
    if (Math.abs(Math.log(snap / box)) > .3 || snap > box) box = snap;
    const s = sun.shadow.camera; if (s.right !== box) { Object.assign(s, { left: -box, right: box, top: box, bottom: -box, far: 1200 + box * 4 }); s.updateProjectionMatrix(); sun.shadow.normalBias = .02 + box * .0006; groundSink.value = .06 + box * 5 / cfg.sm; }
    const d = P.lightDir, tx = box * 2 / cfg.sm; sun.shadow.bias = level ? -.00006 : -.00006 - .9 * tx * Math.sqrt(1 - d.y * d.y) / d.y / (1200 + box * 4); // coarse texels under a low sun stripe the ground unless they are held off it
    lx.crossVectors(UP, d).normalize(); ly.crossVectors(d, lx); const a = focusAt.dot(lx), b = focusAt.dot(ly), e = focusAt.dot(d);
    c.set(0, 0, 0).addScaledVector(lx, Math.round(a / tx) * tx).addScaledVector(ly, Math.round(b / tx) * tx).addScaledVector(d, Math.round(e)); sun.target.position.copy(c); sun.position.copy(c).addScaledVector(d, 600 + box * 2); sun.updateMatrixWorld(); sun.target.updateMatrixWorld();
  }
  let litHour = -9;
  function setHour(h) {
    hour = h; palette(h); grade(P, h); U.uSunDir.value.copy(P.lightDir); U.uSunColor.value.copy(P.sun); U.uZen.value.copy(P.zen); U.uMid.value.copy(P.mid); U.uSkyColor.value.copy(P.mid).lerp(P.zen, .4).lerp(P.hor, .25).multiplyScalar(P.env); mute(U.uSkyColor.value, .16 + .26 * Math.min(1, Math.max(0, (h - 5.7) / 1.1))).add(grey.copy(bounce).multiplyScalar(.5));
    if (Math.abs(h - litHour) > .004) { litHour = h; for (const s of [sun, cabSun]) s.color.copy(P.sun); for (const s of [hemi, cabHemi]) { s.color.copy(P.mid).lerp(P.zen, .6); s.groundColor.copy(P.hor).multiplyScalar(.16).add(bounce); } }
    scene.environmentIntensity = P.env; if (cabin) cabin.environmentIntensity = P.env; scene.fog.color.copy(P.hor);
    const clear = 1 - .45 * clearAir;
    FOG.set([P.glowDir.x, P.glowDir.y, P.glowDir.z, clock, P.hor.r, P.hor.g, P.hor.b, P.haze * clear, P.glow.r, P.glow.g, P.glow.b, 1 / 1100, P.mist.r, P.mist.g, P.mist.b, P.md * clear, 1 / P.mh, P.bank, 0, P.mg, U.uWind.value.x * clock * 2, U.uWind.value.y * clock * 2, 0, 0]);
  }
  const lastVP = new THREE.Matrix4();
  function drawScene(dt) {
    clock += dt; clearAir += ((lens ? 1 : 0) - clearAir) * (1 - Math.exp(-dt * 5)); // a lens hood and a polariser: photographs cut through some haze
    frame++; renderer.info.reset(); FOG[3] = clock; U.uPixel.value = camera.fov * Math.PI / 180 / H;
    const turn = cfg.every > 1 && frame > 2 ? frame % cfg.every : -1;
    sky.update(hour, dt, scene, camera, H, false); if (cabin) cabin.environment = scene.environment;
    if (turn < 1) { placeSun(); renderer.shadowMap.needsUpdate = true; }
    renderer.setRenderTarget(main); renderer.setClearColor(0, 0); renderer.clear(true, true, false); renderer.render(scene, camera);
    if (cabin?.visible) { // same view, own near and far
      cabCam.fov = camera.fov; cabCam.aspect = camera.aspect; cabCam.updateProjectionMatrix(); cabCam.position.set(0, 0, 0); cabCam.quaternion.copy(camera.quaternion); cabCam.updateMatrixWorld(); cabSun.position.copy(P.lightDir);
      gl.depthRange(0, .0002); renderer.render(cabin, cabCam); gl.depthRange(0, 1);
    }
    post.raysOn = STEPS[step][1] < 1; post.process(main, camera, lens?.focus, dt); lastVP.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
  }
  const FULL = new THREE.Vector2(1, 1), crop = new THREE.Vector2(), sharp = () => [.13, .15, .17, .185, .19][step];
  function render(dt) { if (gone) return; drawScene(dt); post.finish(null, FULL, sharp(), lens ? .22 : .14); }

  // ---- photographs ----
  let shot = null, buf = null, cv = null;
  function capture(w = 1200, h = 800) { // the view cropped to w:h, without the interface; one frame is drawn at photo size when the screen is smaller
    const a = camera.aspect, t = w / h; crop.set(Math.min(1, t / a), Math.min(1, a / t));
    if (H * crop.y < h * .92) { const ow = W, oh = H; size(Math.round(h / crop.y * a), Math.round(h / crop.y)); drawScene(0); shoot(w, h); size(ow, oh); drawScene(0); } else shoot(w, h);
    for (let y = 0, r = w * 4; y < h; y++) cv.img.data.set(buf.subarray((h - 1 - y) * r, (h - y) * r), y * r);
    cv.g.putImageData(cv.img, 0, 0); return cv.c.toDataURL('image/jpeg', .86);
  }
  function shoot(w, h) {
    if (!shot || shot.width !== w || shot.height !== h) { shot?.dispose(); shot = target(w, h, { type: THREE.UnsignedByteType }); buf = new Uint8Array(w * h * 4); const cc = document.createElement('canvas'); cc.width = w; cc.height = h; const g = cc.getContext('2d', { willReadFrequently: true }); cv = { c: cc, g, img: g.createImageData(w, h) }; }
    post.finish(shot, crop, .14, .16);
    const held = gl.getParameter(gl.PIXEL_PACK_BUFFER_BINDING); gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
    renderer.readRenderTargetPixels(shot, 0, 0, w, h, buf); gl.bindBuffer(gl.PIXEL_PACK_BUFFER, held); renderer.setRenderTarget(null);
  }
  // ---- depth probe: metres along the view axis at the screen position of each point, 1e4+ where there is only sky ----
  const pt = target(64, 1, { type: F32 ? THREE.FloatType : THREE.UnsignedByteType, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter }), q = new THREE.Vector4();
  async function probe(points) {
    const n = Math.min(64, points.length), out = new Float32Array(points.length).fill(1e5); if (!n) return out; if (!frame) return null;
    post.probe(pt, n, a => { for (let i = 0; i < 64; i++) { if (i < n) { q.set(points[i].x, points[i].y, points[i].z, 1).applyMatrix4(lastVP); a[i * 2] = q.w > 0 ? q.x / q.w * .5 + .5 : -1; a[i * 2 + 1] = q.y / q.w * .5 + .5; } else a[i * 2] = -1; } });
    renderer.setRenderTarget(null); const px = await renderer.readRenderTargetPixelsAsync(pt, 0, 0, 64, 1, F32 ? new Float32Array(256) : new Uint8Array(256)); for (let i = 0; i < n; i++) out[i] = F32 ? px[i * 4] : 60000 * (px[i * 4] / 255 + px[i * 4 + 1] / 65025 + px[i * 4 + 2] / 16581375); return out;
  }
  // ---- adaptation ----
  let ceiling = 0, regret = 0;
  function adapt(d) {
    if (d < 0) { if (step < STEPS.length - 1) { if (regret > 0) ceiling = step + 1; step++; resize(); } else if (level > 0) { step = 1; ceiling = 0; build(level - 1); resize(); setHour(hour); } regret = 0; }
    else if (step > ceiling) { step--; regret = 1; resize(); return true; }
  }
  build(quality.level); resize();
  // ---- start-up: shaders compile in the background ----
  const pending = new Set(warmPasses(renderer)), isReady = m => { const p = renderer.properties.get(m).programs; if (!p) return true; for (const x of p.values()) if (!x.isReady()) return false; return true; };
  const nap = () => new Promise(r => setTimeout(r, 15));
  async function open() { while (![...pending].every(isReady)) await nap(); sky.update(hour, 0, scene, camera, H); if (cabin) cabin.environment = scene.environment; warm(sky.dome); }
  function warm(root, into = scene) { for (const m of renderer.compile(root, camera, into)) pending.add(m); }
  async function warmed(progress) { const n = pending.size; for (;;) { for (const m of pending) if (isReady(m)) pending.delete(m); progress?.(1 - pending.size / (n || 1)); if (!pending.size) return; await nap(); } }
  return {
    open, warm, warmed, renderer, groundSink, setHour, render, resize, capture, probe, adapt, focusAt, setLens: l => { lens = l; },
    setQuality(l) { l = Math.max(0, Math.min(2, l | 0)); if (l === level) { if (step) { step = ceiling = regret = 0; resize(); } return; } step = ceiling = regret = 0; build(l); resize(); setHour(hour); },
    get stats() { return { level, step, W, H, calls: renderer.info.render.calls, tris: renderer.info.render.triangles, tex: renderer.info.memory.textures, geo: renderer.info.memory.geometries }; }, sun, gl,
  };
}
