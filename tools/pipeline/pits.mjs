// Fills false sinkholes in the 8 m heights (docs/data/f): holes one or two pixels of the elevation model wide, with walls like a well.
// node tools/pipeline/pits.mjs        lists closed hollows that are small and deep (and leaves the hollows between dunes alone)
// node tools/pipeline/pits.mjs fill   closes the ones listed in PITS with a smooth sheet hung on their rim
import fs from 'fs'; import zlib from 'zlib';
const F = new URL('../../docs/data/f/', import.meta.url).pathname, G = 129, S = 1024;
// [x, z, radius in m] from the list, looked at one by one
const PITS = [[-57996, -16040, 52], [-57684, -16456, 56], [-21318, -72, 52], [-21360, -30, 44], [-21374, 12, 44], [-21488, 212, 48], [-8808, 13968, 36], [-8776, 13850, 40], [-60756, -23932, 40], [-59470, -21400, 26]];
const T = new Map(), dirty = new Set();
function tile(k) { if (!T.has(k)) { const f = F + k + '.bin'; let h = null; if (fs.existsSync(f)) { const b = new Uint8Array(zlib.gunzipSync(fs.readFileSync(f))); h = new Int16Array(b.buffer, 0, G * G); let p = 0; for (let i = 0; i < h.length; i++) p = h[i] = (h[i] + p) << 16 >> 16; } T.set(k, h); } return T.get(k); }
const spots = (c, r) => { const o = [], i = Math.floor(c / 128), j = Math.floor(r / 128); for (const [a, x] of c % 128 ? [[i, c - i * 128]] : [[i, 0], [i - 1, 128]]) for (const [b, y] of r % 128 ? [[j, r - j * 128]] : [[j, 0], [j - 1, 128]]) o.push([a + '_' + b, y * G + x]); return o; }; // a height on an edge lives in two tiles, on a corner in four
const get = (c, r) => { for (const [k, q] of spots(c, r)) { const t = tile(k); if (t) return t[q]; } return NaN; };
const put = (c, r, v) => { for (const [k, q] of spots(c, r)) { const t = tile(k); if (t) { t[q] = v; dirty.add(k); } } };
if (process.argv[2] === 'fill') {
  for (const [x, z, R] of PITS) { const c0 = Math.round(x / 8), r0 = Math.round(z / 8), n = Math.ceil(R / 8) + 1, W = 2 * n + 1, h = new Float64Array(W * W), was = new Float64Array(W * W), inside = [];
    for (let b = 0; b < W; b++) for (let a = 0; a < W; a++) { const q = b * W + a; h[q] = was[q] = get(c0 + a - n, r0 + b - n); if (Math.hypot(a - n, b - n) * 8 <= R && was[q] > 0) inside.push(q); }
    for (let k = 0; k < 4000; k++) for (const q of inside) { const v = (h[q - 1] + h[q + 1] + h[q - W] + h[q + W]) / 4; h[q] += (v - h[q]) * 1.7; }
    let deep = 0, m = 0; for (const q of inside) { const d = h[q] - was[q]; if (d > 8) { m++; deep = Math.max(deep, d / 10); put(c0 + q % W - n, r0 + (q / W | 0) - n, Math.round(h[q])); } } console.log(x, z, 'raised', m, 'heights by up to', deep.toFixed(1), 'm'); }
  for (const k of dirty) { const t = tile(k), d = new Int16Array(G * G); let p = 0; for (let i = 0; i < d.length; i++) { d[i] = t[i] - p; p = t[i]; } fs.writeFileSync(F + k + '.bin', zlib.gzipSync(Buffer.from(d.buffer), { level: 9 })); } console.log('wrote', [...dirty].join(' '));
} else for (const f of fs.readdirSync(F).filter(f => f.endsWith('.bin'))) { const k = f.slice(0, -4), [i, j] = k.split('_').map(Number); tile(k); const P = 6; // small and deep: the lowest rim within 48 m is far above the bottom
  for (let y = 0; y < 128; y++) for (let x = 0; x < 128; x++) { const c = i * 128 + x, r = j * 128 + y, v = get(c, r); if (v <= 2 || [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([a, b]) => get(c + a, r + b) < v)) continue; let rim = 1e9; // the lowest way out, over straight lines in 16 directions
    for (let a = 0; a < 16; a++) { let top = 0; for (let s = 1; s <= P; s++) top = Math.max(top, get(c + Math.round(Math.cos(a * Math.PI / 8) * s), r + Math.round(Math.sin(a * Math.PI / 8) * s)) || 0); rim = Math.min(rim, top); } if (rim - v > 50) console.log(c * 8, r * 8, 'height', v / 10, 'rim', rim / 10); } if (T.size > 40) T.clear(); }
