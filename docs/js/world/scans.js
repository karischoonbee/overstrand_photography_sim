// Real ground: scanned surfaces (Poly Haven, CC0) as tiling detail for the terrain, roofs and walls. Baked by tools/pipeline/scans.py.
// A layer has no colour of its own: it multiplies the colour you already have (mean 1) and tilts the normal. Seen from so far that a pixel
// spans the tile it fades to nothing by itself, through its mipmaps.
//
//   const g = await createScans(renderer, { set: 'ground' });       // or 'built'. Returns once scans.json is here; pictures fade in after that
//   Object.assign(material.uniforms, g.uniforms);  fragmentShader = g.glsl + ...;   each frame, only if p is relative to a moving anchor: g.follow(x, z)
//   vec2 dx = dFdx(p), dy = dFdy(p);                                 // outside of any if
//   Scan s = ground(G_slabs, p, dx, dy); albedo *= s.mul; n = normalize(n + vec3(s.push.x, 0., s.push.y) * strength);
import * as THREE from 'three';

const HERE = new URL('../../assets/ground/', import.meta.url).href, HEX = .85; // patches of about one tile, each a random cut out of the scan
const NONE = 128 / 255;

// ---- runs in a worker: picture -> RGBA (tone, tint, slope x, slope z) with all mipmaps. Brightness is averaged as light, not as code values
function unpack(px, S, N, a, b) { // px: RGBA of the picture, S its tile size, N the size wanted (S, S / 2 or 2 S)
  let d = new Uint8ClampedArray(S * S * 4), h = S >> 1; const at = (x, y) => px[(y * S + x) * 4], p1 = S + 24, p2 = 2 * S + 40, p3 = 3 * S + 56; // planes with 8 spare rows above and below
  for (let y = 0, o = 0; y < S; y++) { const v = (y - .5) / 2, y0 = Math.floor(v), fy = v - y0, r0 = p3 + (y0 + h) % h, r1 = p3 + (y0 + 1) % h;
    for (let x = 0; x < S; x++, o += 4) { const u = (x - .5) / 2, x0 = Math.floor(u), fx = u - x0, c0 = (x0 + h) % h, c1 = (x0 + 1) % h;
      d[o] = at(x, y + 8); d[o + 1] = (at(c0, r0) * (1 - fx) + at(c1, r0) * fx) * (1 - fy) + (at(c0, r1) * (1 - fx) + at(c1, r1) * fx) * fy; d[o + 2] = at(x, y + p1); d[o + 3] = at(x, y + p2); } }
  if (N > S) { const e = new Uint8ClampedArray(N * N * 4); for (let y = 0, o = 0; y < N; y++) { const v = (y - .5) / 2, y0 = Math.floor(v), fy = v - y0, r0 = (y0 + S) % S * S, r1 = (y0 + 1) % S * S; for (let x = 0; x < N; x++) { const u = (x - .5) / 2, x0 = Math.floor(u), fx = u - x0, c0 = (x0 + S) % S, c1 = (x0 + 1) % S; for (let c = 0; c < 4; c++) e[o++] = (d[(r0 + c0) * 4 + c] * (1 - fx) + d[(r0 + c1) * 4 + c] * fx) * (1 - fy) + (d[(r1 + c0) * 4 + c] * (1 - fx) + d[(r1 + c1) * 4 + c] * fx) * fy; } } d = e; S = N; }
  const mips = [], sq = new Float32Array(256); for (let i = 0; i < 256; i++) sq[i] = (a + b * i / 255) ** 2;
  let f = new Float32Array(S * S * 4); for (let i = 0; i < f.length; i += 4) { f[i] = sq[d[i]]; f[i + 1] = d[i + 1]; f[i + 2] = d[i + 2]; f[i + 3] = d[i + 3]; }
  for (; ; S >>= 1) {
    if (S <= N) { const u = new Uint8ClampedArray(S * S * 4); for (let i = 0; i < u.length; i += 4) { u[i] = (Math.sqrt(f[i]) - a) / b * 255; u[i + 1] = f[i + 1]; u[i + 2] = f[i + 2]; u[i + 3] = f[i + 3]; } mips.push(new Uint8Array(u.buffer)); }
    if (S === 1) break; const n = S >> 1, g = new Float32Array(n * n * 4);
    for (let y = 0, o = 0; y < n; y++) for (let x = 0; x < n; x++) { const i = (y * 2 * S + x * 2) * 4, j = i + S * 4; for (let c = 0; c < 4; c++) g[o++] = (f[i + c] + f[i + 4 + c] + f[j + c] + f[j + 4 + c]) * .25; } f = g; }
  return mips;
}
async function decode({ url, N, a, b }) {
  const r = await fetch(url); if (!r.ok) throw new Error('scan ' + r.status); const im = await createImageBitmap(await r.blob(), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' }), w = im.width, h = im.height;
  const c = typeof OffscreenCanvas === 'undefined' ? Object.assign(document.createElement('canvas'), { width: w, height: h }) : new OffscreenCanvas(w, h), x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(im, 0, 0); im.close(); return unpack(x.getImageData(0, 0, w, h).data, w, N, a, b);
}
function decoder() { // one worker, or the main thread where a worker cannot draw
  let w, n = 0; const wait = new Map(), here = q => decode(q), fall = () => { w = null; for (const [q, ok, no] of wait.values()) here(q).then(ok, no); wait.clear(); };
  try { if (typeof OffscreenCanvas !== 'undefined') { const src = URL.createObjectURL(new Blob([`${unpack}\n${decode}\nonmessage = async e => { const { id, q } = e.data; try { const m = await decode(q); postMessage({ id, m }, m.map(x => x.buffer)); } catch (err) { postMessage({ id, err: String(err) }); } };`], { type: 'text/javascript' }));
    w = new Worker(src); w.onmessage = ({ data: { id, m, err } }) => { const [q, ok, no] = wait.get(id); wait.delete(id); m ? ok(m) : here(q).then(ok, no); }; w.onerror = fall; } } catch { w = null; }
  return { get: q => w ? new Promise((ok, no) => { wait.set(++n, [q, ok, no]); w.postMessage({ id: n, q }); }) : here(q), end: () => w?.terminate() };
}

// quality 0, 1, 2 -> pixels a tile. ground: 1024 at level 2, else 512; built: 512, 512, 256
const SIZE = { ground: [512, 512, 1024], built: [256, 512, 512] };
export async function createScans(renderer, { set = 'ground', quality = 2, size = SIZE[set][quality], layers, anisotropy = [2, 4, 8][quality] } = {}) {
  const meta = await (await fetch(HERE + 'scans.json')).json(), names = (layers || Object.keys(meta.layers).filter(k => meta.layers[k].set === set)), L = names.map(k => { if (!meta.layers[k]) throw new Error('no scan ' + k); return { name: k, ...meta.layers[k] }; }), n = L.length;
  const gl = renderer.getContext(), T = gl.TEXTURE_2D_ARRAY, tex = new THREE.DataArrayTexture(null, size, size, n), id = gl.createTexture(), levels = Math.log2(size) + 1, P = set[0].toUpperCase();
  // three.js cannot fill an array layer by layer with mipmaps of our own, so the texture is made here and lent to it (version 0: it only binds)
  renderer.state.bindTexture(T, id); gl.texStorage3D(T, levels, gl.RGBA8, size, size, n); gl.texParameteri(T, gl.TEXTURE_WRAP_S, gl.REPEAT); gl.texParameteri(T, gl.TEXTURE_WRAP_T, gl.REPEAT); gl.texParameteri(T, gl.TEXTURE_MAG_FILTER, gl.LINEAR); gl.texParameteri(T, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  const af = gl.getExtension('EXT_texture_filter_anisotropic'); if (af) gl.texParameterf(T, af.TEXTURE_MAX_ANISOTROPY_EXT, Math.min(anisotropy, gl.getParameter(af.MAX_TEXTURE_MAX_ANISOTROPY_EXT))); renderer.state.unbindTexture();
  renderer.properties.get(tex).__webglTexture = id;
  const A = L.map(() => new THREE.Vector4(1, 0, 0, 0)), B = L.map(l => new THREE.Vector4(l.axis[0], l.axis[2], 1 / l.metres, l.spin * Math.PI)), O = L.map(() => new THREE.Vector4());
  const s = { set, size, names, layers: Object.fromEntries(L.map((l, i) => [l.name, { index: i, ...l }])), texture: tex, loaded: 0, bytes: size * size * 4 * n * 4 / 3, uniforms: { ['t' + P + 'Scan']: { value: tex }, ['u' + P + 'A']: { value: A }, ['u' + P + 'B']: { value: B }, ['u' + P + 'O']: { value: O } },
    glsl: glsl(set, P, names),
    follow(x, z) { for (let i = 0; i < n; i++) { const k = HEX / L[i].metres, u = x * k - .57735027 * z * k, v = 1.15470054 * z * k, a = Math.floor(u), b = Math.floor(v); O[i].set(u - a, v - b, a & 65535, b & 65535); } }, // p = world - anchor: the same anchor here, every time it moves
    dispose() { dead = true; dec.end(); gl.deleteTexture(id); renderer.properties.remove(tex); } };
  let dead = false; const dec = decoder(), rise = [], frame = () => new Promise(ok => { let d = 0; const f = () => d++ || ok(); requestAnimationFrame(f); setTimeout(f, 120); }); // (no frames come in a hidden window)
  const put = (i, mips) => { gl.bindBuffer(gl.PIXEL_UNPACK_BUFFER, null); for (const [k, v] of [[gl.UNPACK_FLIP_Y_WEBGL, false], [gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false], [gl.UNPACK_ALIGNMENT, 4], [gl.UNPACK_ROW_LENGTH, 0], [gl.UNPACK_IMAGE_HEIGHT, 0], [gl.UNPACK_SKIP_PIXELS, 0], [gl.UNPACK_SKIP_ROWS, 0], [gl.UNPACK_SKIP_IMAGES, 0]]) gl.pixelStorei(k, v);
    renderer.state.bindTexture(T, id); mips.forEach((m, q) => gl.texSubImage3D(T, q, 0, 0, i, size >> q, size >> q, 1, gl.RGBA, gl.UNSIGNED_BYTE, m)); renderer.state.unbindTexture(); };
  const show = async () => { while (rise.length && !dead) { await frame(); for (let j = rise.length; j--;) { const r = rise[j], l = L[r.i], k = r.k = Math.min(1, r.k + .04); A[r.i].set(1 + (l.a - 1) * k, l.b * k, l.tint * 2 * k, l.slope * 2 * k); if (k === 1) rise.splice(j, 1); } } };
  s.ready = (async () => { for (let i = 0; i < n && !dead; i++) { const l = L[i], have = Object.keys(l.bytes).map(Number).sort((a, b) => a - b), S = have.find(x => x >= size) || have.at(-1);
    try { const mips = await dec.get({ url: `${HERE}${l.name}_${S}.webp`, N: size, a: l.a, b: l.b }); await frame(); if (dead) return s; put(i, mips); s.loaded++; rise.push({ i, k: 0 }); if (rise.length === 1) show(); } catch (e) { console.warn('scan', l.name, e); } } dec.end(); return s; })(); // a layer that fails stays neutral
  return s;
}

// Scan: mul = factor for the albedo (mean 1), push = add to the normal's x and z (y up), tone = its brightness alone, low in cracks and between stones
export const SCAN_GLSL = /* glsl */`
#ifndef SCAN_TYPE
#define SCAN_TYPE
struct Scan { vec3 mul; vec2 push; float tone; };
Scan scanOf(vec4 d, vec2 ax) { return Scan(max(1. + d.x, .02) * max(1. + d.y * vec3(ax.x, -(.2126 * ax.x + .0722 * ax.y) / .7152, ax.y), .05), d.zw, 1. + d.x); }
Scan scanMix(Scan a, Scan b, float k) { return Scan(mix(a.mul, b.mul, k), mix(a.push, b.push, k), mix(a.tone, b.tone, k)); }
Scan scanFade(Scan a, float k) { return Scan(mix(vec3(1.), a.mul, k), a.push * k, mix(1., a.tone, k)); }
Scan scanAdd(Scan a, Scan b) { return Scan(a.mul * b.mul, a.push + b.push, a.tone * b.tone); }
// how much of b shows at share k: b (sand, soil) fills the dark hollows of a (rock) first, so the border runs between the stones
float scanFill(Scan a, Scan b, float k) { return smoothstep(-.18, .18, (k * 2. - 1.) * 1.1 + (b.tone - a.tone) * .55 * (1. - abs(k * 2. - 1.))); }
vec3 scanCell(vec2 c) { uvec2 q = uvec2(ivec2(c) & 65535); uint n = q.x * 1597334677u ^ q.y * 3812015801u; n = (n ^ (n >> 15)) * 2246822519u; n ^= n >> 13; return vec3(n & 1023u, (n >> 10) & 1023u, (n >> 20) & 1023u) / 1023.; }
#endif
`;
const glsl = (set, P, names) => /* glsl */`
precision highp sampler2DArray;
${SCAN_GLSL}
#define ${P}_COUNT ${names.length}
${names.map((k, i) => `#define ${P}_${k} ${i}`).join('\n')}
uniform sampler2DArray t${P}Scan; uniform vec4 u${P}A[${P}_COUNT], u${P}B[${P}_COUNT], u${P}O[${P}_COUNT];
vec4 ${set}Texel(vec4 t, vec4 A) { float s = A.x + A.y * t.r; return vec4(s * s - 1., (t.gba - ${NONE.toFixed(6)}) * A.zww); }
// plain tiling, 1 fetch: roofs, sheets, small things. p in metres
Scan ${set}Plain(int i, vec2 p, vec2 dx, vec2 dy) { vec4 B = u${P}B[i]; return scanOf(${set}Texel(textureGrad(t${P}Scan, vec3(p * B.z, float(i)), dx * B.z, dy * B.z), u${P}A[i]), B.xy); }
// never repeats: triangular patches, each cut and turned at random from the scan; the third and weakest is dropped without a jump. 1 fetch inside a patch, 2 at the borders
Scan ${set}From(int i, vec2 p, vec2 dx, vec2 dy, vec4 O) {
  vec4 A = u${P}A[i], B = u${P}B[i]; vec2 q = p * B.z * ${HEX}, s = vec2(q.x - .57735027 * q.y, 1.15470054 * q.y) + O.xy, c = floor(s), f = s - c; float z = 1. - f.x - f.y;
  vec2 v0, v1 = vec2(1., 0.), v2 = vec2(0., 1.); vec3 w; if (z > 0.) { v0 = vec2(0.); w = vec3(z, f.x, f.y); } else { v0 = vec2(1.); w = vec3(-z, 1. - f.y, 1. - f.x); }
  if (w.x < w.y) { w.xy = w.yx; vec2 t = v0; v0 = v1; v1 = t; } if (w.y < w.z) { w.yz = w.zy; vec2 t = v1; v1 = v2; v2 = t; } if (w.x < w.y) { w.xy = w.yx; vec2 t = v0; v0 = v1; v1 = t; }
  vec2 k = w.xy - w.z; k *= k; k *= k; k /= k.x + k.y; k.y = max(k.y - .02, 0.); k.x = 1. - k.y; vec4 r = vec4(0.); dx *= B.z; dy *= B.z;
  for (int j = 0; j < 2; j++) { float kj = j == 0 ? k.x : k.y; if (kj <= 0.) break; vec2 v = j == 0 ? v0 : v1, e = f - v; e.y /= 1.15470054; e.x += .57735027 * e.y; e /= ${HEX}; vec3 h = scanCell(c + v + O.zw); float t = (h.z * 2. - 1.) * B.w; mat2 R = mat2(cos(t), sin(t), -sin(t), cos(t));
    vec4 d = ${set}Texel(textureGrad(t${P}Scan, vec3(R * e + h.xy, float(i)), R * dx, R * dy), A); d.zw = d.zw * R; r += d * kj; }
  return scanOf(r / sqrt(dot(k, k)), B.xy); }
Scan ${set}(int i, vec2 p, vec2 dx, vec2 dy) { return ${set}From(i, p, dx, dy, u${P}O[i]); }
Scan ${set}Wall(int i, vec2 p, vec2 dx, vec2 dy) { return ${set}From(i, p, dx, dy, vec4(0.)); } // seen from the side: p = (metres along, height), not relative to the anchor
Scan ${set}(int i, vec2 p) { return ${set}(i, p, dFdx(p), dFdy(p)); }
Scan ${set}Plain(int i, vec2 p) { return ${set}Plain(i, p, dFdx(p), dFdy(p)); }
`;
