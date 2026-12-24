// Streams the coast. Three sizes of square tile, each with its own pictures and heights:
//   L0 4096 m (Sentinel-2, 8 m a pixel, in this repository)   L1 1024 m and L2 256 m (aerial photographs, 1 m and 25 cm a pixel)
// The aerial photographs are not ours to copy: they come live from the public map service of South Africa's National Geo-spatial Information.
// If that service is slow or away, the satellite picture and the detail in surface.js carry the scene alone.
// plus one coarse sheet for everything out to the horizon. A tile shows its parent's picture until its own has arrived, then fades over.
import * as THREE from 'three';
import { U, quality, clamp, lerp } from '../shared.js';
import { surfaceMaterial, blank } from './surface.js';
import { createBaker } from './bake.js';
import { createScans } from './scans.js';
import { LAYERS } from './land.js';

const S0 = 4096, S1 = 1024, S2 = 256, G = 129, DATA = new URL('../../data/', import.meta.url).href;
const key = (i, j) => i + '_' + j;
async function bytes(path) { const r = await fetch(DATA + path); if (!r.ok) throw new Error(path + ' ' + r.status); return new Uint8Array(await new Response(r.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()); }
const undelta16 = a => { let p = 0; for (let i = 0; i < a.length; i++) p = a[i] = (a[i] + p) << 16 >> 16; return a; }, undelta8 = a => { let p = 0; for (let i = 0; i < a.length; i++) p = a[i] = (a[i] + p) & 255; return a; };
const NGI = 'https://bp-cdngiapollo.dlrrd.gov.za/erdas-iws/ogc/wms/CDNGI_Imagery_25cm_MOSAIC_Western_Cape?SERVICE=WMS&VERSION=1.3.0&REQUEST=GetMap&LAYERS=CDNGI_Imagery_25cm_MOSAIC_Western_Cape_2021&STYLES=&CRS=EPSG:32734&FORMAT=image/webp';
async function aerial(k, size, px, [E0, N0]) { const [i, j] = k.split('_').map(Number), e = E0 + i * size, n = N0 - (j + 1) * size, c = new AbortController(), t = setTimeout(() => c.abort(), 15000);
  try { const r = await fetch(`${NGI}&WIDTH=${px}&HEIGHT=${px}&BBOX=${e},${n},${e + size},${n + size}`, { signal: c.signal, referrerPolicy: 'no-referrer' }); if (!r.ok || !/image/.test(r.headers.get('content-type'))) throw new Error('aerial ' + r.status); return await createImageBitmap(await r.blob(), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' }); } finally { clearTimeout(t); } }
async function picture(path) { const r = await fetch(DATA + path); if (!r.ok) throw new Error(path + ' ' + r.status); return createImageBitmap(await r.blob(), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' }); }

const NO_PHOTOS = new URLSearchParams(location.search).has('nophotos'); // for tests
export async function createTerrain({ scene, camera, view }) {
  const L = quality.level, [index, scans] = await Promise.all([fetch(DATA + 'index.json').then(r => r.json()), createScans(view.renderer, { set: 'ground', quality: L, layers: LAYERS[L], anisotropy: [2, 3, 4][L] })]);
  const has = { c: new Set(index.c), h: new Set(index.h), f: new Set(index.f), o: new Set(index.o), g: new Set(index.g) }; let photos = false, misses = 0;
  // ask the photo service for one small picture first, and only lean on it once it has answered. When it is away, ask again now and then
  async function probe() { if (NO_PHOTOS) return; try { const b = await aerial('1_0', S1, 64, index.origin); b.close?.(); photos = true; misses = 0; } catch { photos = false; setTimeout(probe, 180000); } }
  const first = probe();
  const R0 = [11000, 15000, 19000][L], R1 = [2000, 3000, 3800][L], R2 = [300, 450, 600][L], aniso = [2, 6, 12][L];
  const group = new THREE.Group(); group.name = 'terrain'; scene.add(group);

  // ---- loading: at most a handful of files in flight, nearest first; finished pictures reach the graphics card one per frame ----
  const store = new Map(), queue = [], ready = []; let flying = 0, stamp = 0;
  function get(kind, k, urgency, ext) { // -> record { data, tex, t } or undefined while loading
    const id = kind + '/' + k; let r = store.get(id); if (r) { r.used = stamp; if (r.wait) r.urgency = Math.min(r.urgency, urgency); return r; }
    r = { id, kind, path: `${id}.${ext}`, urgency, used: stamp, wait: true, data: null, tex: null }; store.set(id, r); queue.push(r); return r;
  }
  const k_ = r => r.id.slice(2);
  function pump() {
    if (!queue.length || flying >= 12) return; queue.sort((a, b) => b.urgency - a.urgency);
    while (queue.length && flying < 12) { const r = queue.pop(); if (stamp - r.used > 240) { store.delete(r.id); continue; } flying++; r.wait = false;
      (r.path.endsWith('.webp') ? (r.kind === 'a' ? aerial(k_(r), S1, [512, 1024, 1024][L], index.origin) : r.kind === 'b' ? aerial(k_(r), S2, [512, 1024, 1024][L], index.origin) : picture(r.path)).then(bmp => { if (r.kind === 'a' || r.kind === 'b') misses = 0; r.bmp = bmp; ready.push(r); }) : bytes(r.path).then(b => { r.data = r.kind === 'h' ? parseH(b) : { h: undelta16(new Int16Array(b.buffer, 0, G * G)) }; }))
        .catch(e => { if (r.kind === 'a' || r.kind === 'b') { if (++misses > 6 && photos) { photos = false; console.info('Aerial photographs are not answering; satellite only for a while.'); setTimeout(probe, 180000); } if (!photos) { store.delete(r.id); return; } }
          r.tries = (r.tries || 0) + 1; if (r.tries < 3) setTimeout(() => { r.wait = true; queue.push(r); }, 1500 * r.tries); else console.warn('tile', e.message); }).finally(() => { flying--; pump(); }); }
  }
  const parseH = b => { const n = G * G; return { h: undelta16(new Int16Array(b.buffer, 0, n)), hz: [0, 1, 2].map(i => undelta8(b.subarray(n * 2 + n * i, n * 3 + n * i))), s: undelta8(b.subarray(n * 5, n * 6)) }; };
  function toCard(r) {
    const t = new THREE.Texture(r.bmp); t.flipY = false; t.generateMipmaps = r.kind !== 'x'; t.minFilter = t.generateMipmaps ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter; t.magFilter = THREE.LinearFilter; t.anisotropy = r.kind === 'x' ? 1 : r.kind === 'c' ? Math.min(aniso, 3) : aniso; t.premultiplyAlpha = false; t.needsUpdate = true;
    t.userData.w = r.bmp.width; if (r.kind === 'c' || r.kind === 'x') arrived(r); view.renderer.initTexture(t); r.bmp.close?.(); r.bmp = null; r.tex = t; r.t = performance.now();
  }

  // ---- pictures made from the pictures (bake.js): done again when a neighbour arrives, one per frame ----
  const baker = createBaker(view.renderer), NEAR = [5000, 7000, 9000][L], soon = new Set(), P9 = new Array(9); let far = null;
  const around = (kind, i, j) => { for (let k = 0; k < 9; k++) P9[k] = store.get(kind + '/' + key(i + k % 3 - 1, j + (k / 3 | 0) - 1))?.tex || null; return P9; };
  function arrived(r) { if (!r.id) return; const [i, j] = k_(r).split('_').map(Number); for (let b = -1; b < 2; b++) for (let a = -1; a < 2; a++) { const q = store.get(r.kind + '/' + key(i + a, j + b)); if (q && (q.tex || q === r) && (r.kind === 'c' || q.baked)) soon.add(q); } }
  function bake() { let r = null; for (const q of soon) if (!r || !q.baked && r.baked || !q.baked === !r.baked && q.urgency < r.urgency) r = q; if (!r) return; soon.delete(r); if (!r.tex || store.get(r.id) !== r) return; const [i, j] = k_(r).split('_').map(Number), T = farUV(i * S0, j * S0, S0);
    r.baked = r.kind === 'x' ? baker.shore(i, j, around('x', i, j), far.aux, T, r.baked || undefined) : baker.water(around('c', i, j), far.tex, T, r.tex.userData.w, r.baked || undefined); }

  // ---- shapes ----
  // One grid of points for each tile, drawn through every one of them near by and through every 2nd to 16th far away or where the land is flat
  const topo = new Map(), HP = baker.HP;
  function indexFor(n, k = 1) { // n x n quads of points, k points a step, and a skirt that hides the cracks between neighbours of different detail
    const id = n * 100 + k; let ix = topo.get(id); if (ix) return ix; const a = [], w = n + 1; for (let y = 0; y < n; y += k) for (let x = 0; x < n; x += k) { const p = y * w + x, q = p + w * k; a.push(p, q, p + k, p + k, q, q + k); }
    let s = w * w; const edge = (f) => { for (let i = 0; i < n; i += k) { const p = f(i), q = f(i + k); a.push(p, q, s + i, q, s + i + k, s + i, p, s + i, q, q, s + i, s + i + k); } s += w; }; edge(i => i); edge(i => n * w + i); edge(i => i * w); edge(i => i * w + n);
    ix = new THREE.BufferAttribute(new (s > 65535 ? Uint32Array : Uint16Array)(a), 1); topo.set(id, ix); return ix;
  }
  // heights H(ix, iy) of n x n quads, and a few beyond the edge
  function grid(n, H) { const w = n + 1 + 2 * HP, a = new Float32Array(w * w); for (let y = 0, o = 0; y < w; y++) for (let x = 0; x < w; x++) a[o++] = H(x - HP, y - HP); return a; }
  // size metres over n quads; D(ix, iy) skyline triple into out
  function sheet(size, n, hh, D, skirt) {
    const w = n + 1, W = w + 2 * HP, V = w * w + 4 * w, pos = new Float32Array(V * 3), nor = new Int16Array(V * 4), hz = new Uint8Array(V * 4), d = size / n, o = [0, 0, 0]; let lo = 1e9, hi = -1e9;
    for (let y = 0; y < w; y++) for (let x = 0; x < w; x++) { const i = y * w + x, q = (y + HP) * W + x + HP, h = hh[q]; lo = Math.min(lo, h); hi = Math.max(hi, h); pos[i * 3] = x * d; pos[i * 3 + 1] = h; pos[i * 3 + 2] = y * d;
      const nx = hh[q - 1] - hh[q + 1], nz = hh[q - W] - hh[q + W], ny = 2 * d, l = 32767 / Math.hypot(nx, ny, nz); nor[i * 4] = nx * l; nor[i * 4 + 1] = ny * l; nor[i * 4 + 2] = nz * l; D(x, y, o); hz[i * 4] = o[0]; hz[i * 4 + 1] = o[1]; hz[i * 4 + 2] = o[2]; }
    const err = [0]; for (let k = 2; k <= 16 && n / k >= 4; k *= 2) { let m = 0, c = 0; if (hi - lo >= .01) for (let y = 0; y < w; y += k / 2) for (let x = 0; x < w; x += k / 2) { const a = x % k, b = y % k; if (!a && !b) continue; const i = y * w + x, h2 = k / 2, p = a ? b ? i - h2 * w + h2 : i - h2 : i - h2 * w, q = a ? b ? i + h2 * w - h2 : i + h2 : i + h2 * w; m += (pos[i * 3 + 1] - (pos[p * 3 + 1] + pos[q * 3 + 1]) / 2) ** 2 + ((hz[i * 4 + 1] - (hz[p * 4 + 1] + hz[q * 4 + 1]) / 2) * .04) ** 2; c++; } err.push(err[err.length - 1] + (c ? 2.2 * Math.sqrt(m / c) : 0)); } // metres that go missing with every halving
    let s = w * w; const edge = f => { for (let i = 0; i <= n; i++) { const p = f(i), q = s + i; pos[q * 3] = pos[p * 3]; pos[q * 3 + 1] = pos[p * 3 + 1] - skirt; pos[q * 3 + 2] = pos[p * 3 + 2]; for (let k = 0; k < 4; k++) { nor[q * 4 + k] = nor[p * 4 + k]; hz[q * 4 + k] = hz[p * 4 + k]; } } s += w; }; edge(i => i); edge(i => n * w + i); edge(i => i * w); edge(i => i * w + n);
    const g = new THREE.BufferGeometry(); g.setIndex(indexFor(n)); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(nor, 4, true)); g.setAttribute('hz', new THREE.BufferAttribute(hz, 4, true)); g.userData = { n, err, lod: 0 };
    const c = new THREE.Vector3(size / 2, (lo + hi) / 2, size / 2); g.boundingSphere = new THREE.Sphere(c, Math.hypot(size * .7072, (hi - lo) / 2 + 40)); g.boundingBox = new THREE.Box3(new THREE.Vector3(0, lo, 0), new THREE.Vector3(size, hi, size)); return g;
  }
  const FINE = [.0042, .0032, .0020][L]; // how far a tile may be off, as a share of its distance: about a pixel
  function detail(g, d, most = 9) { const u = g.userData, tol = Math.max(d, 100) * FINE; let k = 0; while (k + 1 < u.err.length && k < most && u.err[k + 1] <= tol * (k < u.lod ? 1 : .8)) k++; if (k !== u.lod) { u.lod = k; g.setIndex(indexFor(u.n, 1 << k)); } }
  const bil = (a, fx, fy, n = G) => { fx = clamp(fx, 0, n - 1.0001); fy = clamp(fy, 0, n - 1.0001); const x = fx | 0, y = fy | 0, u = fx - x, v = fy - y, i = y * n + x; return (a[i] * (1 - u) + a[i + 1] * u) * (1 - v) + (a[i + n] * (1 - u) + a[i + n + 1] * u) * v; };
  // In the sun's depth map the ground lies a little lower than it is. A low sun rakes over it and it would speckle itself with shadow; what stands on it is not affected
  const casts = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking }); casts.onBeforeCompile = s => { s.uniforms.uLower = view.groundSink; s.vertexShader = 'uniform float uLower;\n' + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\ntransformed.y -= uLower + 1.6 * smoothstep(6., 3., transformed.y);'); };
  const flat = () => 0, noHz = (x, y, o) => { o[0] = o[1] = o[2] = 0; };

  function make(size, x, z, geo, order) { const m = new THREE.Mesh(geo, surfaceMaterial(scans)); m.material.uniforms.uSize.value = size; m.position.set(x, 0, z); m.updateMatrixWorld(); m.matrixAutoUpdate = false; m.receiveShadow = true; m.castShadow = false; m.customDepthMaterial = casts; m.renderOrder = order; group.add(m); return m; }

  // ---- the far sheet ----
  const farI = index.far;
  {
    const [b, bmp, bx] = await Promise.all([bytes('far.bin'), picture('far.webp'), picture('farx.webp')]), { w, h, step, x0, z0 } = farI, n = w * h, H = undelta16(new Int16Array(b.buffer, 0, n)), hz = [0, 1, 2].map(i => undelta8(b.subarray(n * 2 + n * i, n * 3 + n * i)));
    const r = { bmp, kind: 'c' }, rx = { bmp: bx, kind: 'x' }; toCard(r); toCard(rx); const cut = 32, W = (w - 1) * step, D = (h - 1) * step; far = { tex: r.tex, aux: rx.tex, H, hz, meshes: [] };
    const drop = 14, at = (x, y) => H[clamp(y, 0, h - 1) * w + clamp(x, 0, w - 1)] / 10;
    for (let cy = 0; cy < (h - 1) / cut; cy++) for (let cx = 0; cx < (w - 1) / cut; cx++) { // geometry in blocks, so what is behind us costs nothing
      const ox = cx * cut, oy = cy * cut, g = sheet(cut * step, cut, grid(cut, (x, y) => at(ox + x, oy + y) - drop), (x, y, o) => { const i = clamp(oy + y, 0, h - 1) * w + clamp(ox + x, 0, w - 1); o[0] = hz[0][i]; o[1] = hz[1][i]; o[2] = hz[2][i]; }, 200), m = make(cut * step, x0 + ox * step, z0 + oy * step, g, 50), u = m.material.uniforms;
      u.uSink.value = R0; u.tB.value = far.tex; u.tAux.value = far.aux; const T = [cut * step / W, cut * step / D, ox * step / W, oy * step / D]; u.uTB.value.set(...T); u.uTX.value.set(...T); far.meshes.push(m);
    }
  }
  const farUV = (x, z, size) => [size / ((farI.w - 1) * farI.step), size / ((farI.h - 1) * farI.step), (x - farI.x0) / ((farI.w - 1) * farI.step), (z - farI.z0) / ((farI.h - 1) * farI.step)];
  const farH = (x, z) => { const fx = (x - farI.x0) / farI.step, fy = (z - farI.z0) / farI.step; if (fx < 0 || fy < 0 || fx > farI.w - 1 || fy > farI.h - 1) return 0; const xi = Math.min(fx | 0, farI.w - 2), yi = Math.min(fy | 0, farI.h - 2), u = fx - xi, v = fy - yi, i = yi * farI.w + xi, H = far.H; return ((H[i] * (1 - u) + H[i + 1] * u) * (1 - v) + (H[i + farI.w] * (1 - u) + H[i + farI.w + 1] * u) * v) / 10; };

  // ---- tiles ----
  const tiles = new Map(), listeners = []; // tiles: id -> { level, i, j, x, z, size, mesh, seen }
  const rec = (i, j) => store.get('h/' + key(i, j))?.data, fine = (i, j) => store.get('f/' + key(i, j))?.data;
  const FLAT = new Float32Array((8 + 1 + 2 * HP) ** 2), REL0 = [128, 256, 256][L], REL1 = [128, 256, 256][L];
  function build(level, i, j) {
    const size = [S0, S1, S2][level], x = i * size, z = j * size; let g, rel = null;
    if (level === 0) {
      const d = rec(i, j); if (!d) { if (has.h.has(key(i, j))) return null; g = sheet(S0, 8, FLAT, noHz, 60); }
      else { const n = L ? 128 : 64, k = 128 / n, H = grid(n, (a, b) => a < 0 || b < 0 || a > n || b > n ? heightAt(x + a * 32 * k, z + b * 32 * k) : d.h[b * k * G + a * k] / 10); g = sheet(S0, n, H, (a, b, o) => { const q = b * k * G + a * k; o[0] = d.hz[0][q]; o[1] = d.hz[1][q]; o[2] = d.hz[2][q]; }, 60); rel = baker.relief(x, z, size, n, H, REL0); }
    } else {
      const I = Math.floor(x / S0), J = Math.floor(z / S0), d = rec(I, J), I1 = Math.floor(x / S1), J1 = Math.floor(z / S1), f = fine(I1, J1); if (!d) return null; if (has.f.has(key(I1, J1)) && !f) return null;
      const n = level === 1 ? (f ? L ? 128 : 64 : 32) : [16, 32, 32][L], st = size / n, H = grid(n, (a, b) => heightAt(x + a * st, z + b * st));
      g = sheet(size, n, H, (a, b, o) => { const fx = (x + a * st - I * S0) / 32, fy = (z + b * st - J * S0) / 32; o[0] = bil(d.hz[0], fx, fy); o[1] = bil(d.hz[1], fx, fy); o[2] = bil(d.hz[2], fx, fy); }, level === 1 ? 30 : 10); if (level === 1) rel = baker.relief(x, z, size, n, H, REL1);
    }
    const m = make(size, x, z, g, level === 0 ? 20 : 10); m.castShadow = level > 0 && size <= S1 && L > 0; return { level, i, j, x, z, size, mesh: m, rel, id: level + ':' + i + '_' + j };
  }
  const drop = t => { group.remove(t.mesh); t.mesh.geometry.dispose(); t.mesh.material.dispose(); t.rel?.dispose(); };
  function heightAt(x, z) { // metres above the sea; 0 on water
    const f = fine(Math.floor(x / S1), Math.floor(z / S1)); if (f) return bil(f.h, (x / S1 - Math.floor(x / S1)) * 128, (z / S1 - Math.floor(z / S1)) * 128) / 10;
    const d = rec(Math.floor(x / S0), Math.floor(z / S0)); if (d) return bil(d.h, (x / S0 - Math.floor(x / S0)) * 128, (z / S0 - Math.floor(z / S0)) * 128) / 10; return farH(x, z);
  }
  function shoreAt(x, z) { const d = rec(Math.floor(x / S0), Math.floor(z / S0)); return d ? (bil(d.s, (x / S0 - Math.floor(x / S0)) * 128, (z / S0 - Math.floor(z / S0)) * 128) - 128) * 8 : farH(x, z) > .5 ? 1000 : -1000; } // metres to the waterline, positive on land, clamped at about a kilometre

  const heroNear = (x, z) => heightAt(x, z) > 0 || Math.abs(shoreAt(x, z)) < 700; // 25 cm pictures only where there is land in them
  const box = (t) => { const dx = Math.max(t.x - camera.position.x, 0, camera.position.x - t.x - t.size), dz = Math.max(t.z - camera.position.z, 0, camera.position.z - t.z - t.size); return Math.hypot(dx, dz); };
  const look = new THREE.Vector3(), aim = new THREE.Vector3(); let zoom = 1;
  // distance that counts for detail: things near the middle of a long lens are close
  function near(x, z, size) { const cx = clamp(camera.position.x, x, x + size), cz = clamp(camera.position.z, z, z + size), d = Math.hypot(cx - camera.position.x, cz - camera.position.z); if (zoom < 1.5) return d; const q = Math.hypot(clamp(aim.x, x, x + size) - aim.x, clamp(aim.z, z, z + size) - aim.z); return Math.min(d, Math.max(q * 4, d / zoom)); }
  const wanted = new Set(); let made = 0, spent = 0;
  function want(level, i, j, d) {
    const id = level + ':' + i + '_' + j, size = [S0, S1, S2][level]; wanted.add(id); let t = tiles.get(id);
    if (level === 0) { if (has.h.has(key(i, j))) get('h', key(i, j), d - 3000, 'bin'); if (has.c.has(key(i, j))) { get('c', key(i, j), d, 'webp'); const x = get('x', key(i, j), d, 'webp'); if (x.tex) { if (d < NEAR) { if (!x.baked) soon.add(x); } else if (x.baked && d > NEAR + 3000) { x.baked.dispose(); x.baked = null; } } } }
    if (level === 1) { if (has.g?.has(key(i, j))) get('g', key(i, j), d - 200, 'webp'); if (has.f.has(key(i, j))) get('f', key(i, j), d - 1000, 'bin'); if (photos && has.f.has(key(i, j))) get('a', key(i, j), d + 200, 'webp'); }
    if (level === 2 && photos) get('b', key(i, j), d + 300, 'webp');
    if (!t && made < 2 && spent < 5) { const t0 = performance.now(), n = build(level, i, j); if (n) { made++; tiles.set(id, t = n); } spent += performance.now() - t0; }
    if (t) detail(t.mesh.geometry, d);
    return t;
  }
  function paint(t) { // give the tile the best pictures there are
    const u = t.mesh.material.uniforms, I = Math.floor((t.x + 1) / S0), J = Math.floor((t.z + 1) / S0), pk = key(I, J), s = t.size / S0, ox = (t.x - I * S0) / S0, oz = (t.z - J * S0) / S0, c = store.get('c/' + pk), x = store.get('x/' + pk); if (c) c.used = stamp; if (x) x.used = stamp; const hh = store.get('h/' + pk); if (hh) hh.used = stamp;
    if (c?.tex) { u.tB.value = c.tex; u.uTB.value.set(s, s, ox, oz); } else { u.tB.value = far.tex; u.uTB.value.set(...farUV(t.x, t.z, t.size)); }
    if (c?.baked) { const [k, o] = baker.waterT; u.tBody.value = c.baked.texture; u.uTW.value.set(s * k, s * k, ox * k + o, oz * k + o); u.uBody.value = 1; } else u.uBody.value = 0;
    if (x?.baked) { const [k, o] = baker.shoreT; u.tAux.value = x.baked.texture; u.uTX.value.set(s * k, s * k, ox * k + o, oz * k + o); u.uOpen.value = 0; } else if (x?.tex) { u.tAux.value = x.tex; u.uTX.value.set(s, s, ox, oz); u.uOpen.value = 0; } else if (has.c.has(pk)) { u.tAux.value = far.aux; u.uTX.value.set(...farUV(t.x, t.z, t.size)); u.uOpen.value = 0; } else u.uOpen.value = 1;
    if (t.level) { const i = Math.floor((t.x + 1) / S1), j = Math.floor((t.z + 1) / S1), q = store.get('g/' + key(i, j)); if (q) q.used = stamp; if (q?.tex) { u.tG.value = q.tex; u.uTG.value.set(t.size / S1, t.size / S1, (t.x - i * S1) / S1, (t.z - j * S1) / S1); u.uPaint.value = 1; } else u.uPaint.value = 0; }
    { const o = t.rel ? t : t.level === 2 ? tiles.get('1:' + Math.floor(t.i / 4) + '_' + Math.floor(t.j / 4)) : null, r = o?.rel; if (r) { const f = t.size / o.size * r.k; u.tRel.value = r.texture; u.uTR.value.set(f, f, (t.x - o.x) / o.size * r.k + r.o, (t.z - o.z) / o.size * r.k + r.o); u.uRel.value = 1; } else u.uRel.value = 0; }
    let a = null, T = null; if (t.level === 2) { a = store.get('b/' + key(t.i, t.j)); T = [1, 1, 0, 0]; } if (t.level && !a?.tex) { const i = Math.floor((t.x + 1) / S1), j = Math.floor((t.z + 1) / S1), q = store.get('a/' + key(i, j)); if (q) { q.used = stamp; a = q; T = [t.size / S1, t.size / S1, (t.x - i * S1) / S1, (t.z - j * S1) / S1]; } }
    if (a?.tex) { u.tA.value = a.tex; u.uTA.value.set(...T); u.uFine.value = 1; u.uBlur.value = Math.log2(90 * a.tex.userData.w / (a.kind === 'b' ? S2 : S1)); u.uRes.value = Math.log2(90 * (c?.tex ? c.tex.userData.w / S0 : 1 / 64));  u.uMix.value = clamp((performance.now() - a.t) / 700); } else u.uFine.value = 0;
  }
  let tick = 0;
  function update(dt) {
    stamp++; made = 0; spent = 0; scans.follow(U.uAnchor.value.x, U.uAnchor.value.z); camera.getWorldDirection(look); zoom = 50 / camera.fov; if (zoom > 1.5) { const k = look.y < -.005 ? Math.min(9000, camera.position.y / -look.y) : 3000; aim.copy(camera.position).addScaledVector(look, k); }
    wanted.clear(); const cx = camera.position.x, cz = camera.position.z, i0 = Math.floor((cx - R0) / S0), i1 = Math.floor((cx + R0) / S0), j0 = Math.floor((cz - R0) / S0), j1 = Math.floor((cz + R0) / S0);
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const x = i * S0, z = j * S0, d = near(x, z, S0); if (box({ x, z, size: S0 }) > R0) continue; const T0 = want(0, i, j, d); let split = false;
      if (d < R1 && has.h.has(key(i, j)) && rec(i, j)) { split = true; const kids = []; for (let b = 0; b < 4; b++) for (let a = 0; a < 4; a++) { const I = i * 4 + a, J = j * 4 + b, dd = near(I * S1, J * S1, S1), t = want(1, I, J, dd); if (!t) split = false; else kids.push([t, I, J, dd]); }
        for (const [t, I, J, dd] of kids) { let deep = split && zoom > 2 && dd < R2 && fine(I, J); t.mesh.visible = split; if (!split) continue; deep &&= photos && heroNear(I * S1 + 512, J * S1 + 512);
          if (deep) { const g = []; for (let b = 0; b < 4; b++) for (let a = 0; a < 4; a++) { const q = want(2, I * 4 + a, J * 4 + b, dd); if (!q) deep = false; else g.push(q); } for (const q of g) { q.mesh.visible = deep; if (deep) paint(q); } if (deep) t.mesh.visible = false; }
          paint(t); } }
      if (T0) { T0.mesh.visible = !split; paint(T0); }
    }
    for (const [id, t] of tiles) if (!wanted.has(id)) { drop(t); tiles.delete(id); }
    if (stamp % 8 === 0) for (const m of far.meshes) { const s = m.material.uniforms.uSize.value, nx = Math.max(m.position.x - cx, 0, cx - m.position.x - s), nz = Math.max(m.position.z - cz, 0, cz - m.position.z - s), fx = Math.max(cx - m.position.x, m.position.x + s - cx), fz = Math.max(cz - m.position.z, m.position.z + s - cz), a = Math.hypot(nx, nz), b = Math.hypot(fx, fz); m.visible = b > R0 - 2600; detail(m.geometry, Math.max(a, R0 - 500) / Math.max(1, zoom * .5), a < R0 + 1500 && b > R0 - 3500 ? 1 : 9); }
    if (ready.length) { ready.sort((a, b) => a.urgency - b.urgency); const n = zoom > 1.5 ? 1 : 2; for (let k = 0; k < n && ready.length; k++) toCard(ready.shift()); }
    bake(); if (++tick % 60 === 0) { const keep = [150, 260, 420][L]; if (store.size > keep) for (const [id, r] of [...store].sort((a, b) => a[1].used - b[1].used)) { if (store.size <= keep || stamp - r.used < 200) break; if (r.wait || (!r.tex && !r.data)) continue; r.tex?.dispose(); r.baked?.dispose(); store.delete(id); } }
    pump();
  }
  // resolves when everything around the camera has arrived (used before the first picture, and by tests)
  async function settle(ms = 20000, progress) { await Promise.race([first, new Promise(r => setTimeout(r, 2500))]); const end = performance.now() + ms; let calm = 0, most = 1; while (performance.now() < end) { update(0); const left = queue.length + flying + ready.length + soon.size; most = Math.max(most, left); progress?.(1 - left / most); if (!left && !made) { if (++calm > 3) return true; } else calm = 0; await new Promise(r => setTimeout(r, 8)); } return false; }
  return { group, update, has, S1, scans, get photos() { return photos; }, settle, heightAt, shoreAt, index, get busy() { return queue.length + flying + ready.length + soon.size; }, get stats() { return { tiles: tiles.size, files: store.size, queue: queue.length, flying }; }, bytes, tileAt: (x, z) => fine(Math.floor(x / S1), Math.floor(z / S1)), pictureOf(i, j) { return store.get('a/' + key(i, j))?.tex || null; } };
}
