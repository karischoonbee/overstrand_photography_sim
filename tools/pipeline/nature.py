"""Plants and rocks for docs/assets/nature/ from Poly Haven scans (CC0).
  python nature.py plants RAW_DIR [name..] ; python nature.py atlas RAW_DIR ; node nature_rocks.mjs ... ; python nature.py rocks RAW_DIR
plants: nature_bake.html (three.js in headless Chrome through tools/shot.py) draws every plant from 8 directions at 4 heights: colour without light,
coverage, normal, depth, sky seen. atlas: packs them. rocks: nature_rocks.mjs simplifies the scans (meshoptimizer), the page bakes their textures.
RAW_DIR is filled and served on 127.0.0.1:8791 by nature_fetch.py, the repository on localhost:8777."""
import json, os, sys, subprocess
import numpy as np
from PIL import Image
ROOT = os.path.realpath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..')); OUT = ROOT + '/docs/assets/nature'
AZ, EL = 8, [4, 30, 55, 82]
def P(id, node, x=0, z=0, rot=0, s=1, alpha='Alpha.png', **k): return dict(id=id, node=node, x=x, z=z, rot=rot, s=s, alpha=alpha, **k)
SB, SL, RO, OT, DI, G1, G2 = 'searsia_burchellii', 'searsia_lucida', 'wild_rooibos_bush', 'othonna_cerarioides', 'didelta_spinosa', 'grass_medium_01', 'grass_medium_02'
sb = lambda v, *a, **k: P(SB, f'{SB}_{v}_LOD0', *a, **k)
sl = lambda v, *a, **k: P(SL, f'{SL}_{v}_LOD0', *a, **k)
ro = lambda v, *a, **k: P(RO, f'{RO}_{v}', *a, **k)
ot = lambda v, *a, **k: P(OT, f'{OT}_{v}', *a, **k)
g1 = lambda v, *a, **k: P(G1, f'{G1}_{v}_LOD0', *a, all=True, **k)
g2 = lambda v, *a, **k: P(G2, f'{G2}_{v}', *a, all=True, **k)
it = lambda v, x, z, rot, s, sy=1, **k: P('island_tree_02', 'island_tree_02_LOD0', x, z, rot, s, sy=sy, y=-1.2 * s * sy, alpha='leaves_alpha.png', tint=[.62, .84, .72], skip='^island_tree_02$', **k)  # the crown alone, set on the ground
def ring(f, vs, n, r, s, seed, r0=0.0, **k):  # n plants spread over a disc
    g = np.random.default_rng(seed); o = []
    for i in range(n): a = i * 2.399963 + g.random() * .5; q = r0 + (r - r0) * ((i + .5) / n) ** .5; o.append(f(vs[int(g.integers(len(vs)))], q * np.cos(a), q * np.sin(a), g.random() * 6.28, s * (.75 + .5 * g.random()) * (1.15 - .35 * q / r), **k))
    return o
PLANTS = {  # name: (frame size, parts). The first six are trees, 256 px a frame, the others 128
    'milkwood': (256, ring(it, ' ', 6, 1.5, 1.0, 31, 0) + ring(it, ' ', 6, 2.4, .62, 36, 2.0)),  # a closed dome, as the wind keeps it
    'thicket': (256, ring(it, ' ', 5, 1.4, .95, 41, 0, sy=.85) + [dict(q, x=q['x'] + 2.7, z=q['z'] + 1.0) for q in ring(it, ' ', 4, 1.1, .75, 43, 0, sy=.85)] + [dict(q, x=q['x'] - 2.4, z=q['z'] - 1.1) for q in ring(it, ' ', 4, 1.0, .7, 44, 0, sy=.8)]),
    'windtree': (256, [P('island_tree_02', 'island_tree_02_LOD0', y=-.14, alpha='leaves_alpha.png', tint=[.70, .90, .95])]),
    'broad': (256, [P('jacaranda_tree', 'jacaranda_tree_LOD0', alpha='leaves_alpha.png', tint=[.74, .90, 1.0])]),
    'gum': (256, [P('tree_small_02', 'tree_small_02_LOD0', alpha='leaves_alpha.png', tint=[.95, .86, 1.05])]),
    'pine': (256, [P('pine_sapling_medium', f'pine_sapling_medium_{v}_LOD0', rot=r, s=q, sy=h, y=y, alpha='twig_alpha.png', tint=[.72, 1.0, .62], **({'skip': 'bark|dead'} if k else {})) for k, (v, r, q, h, y) in enumerate([('a', 0, 1, 1, 0), ('a', 2.3, .95, .9, .6), ('b', 4.1, 1.1, 1.05, 1.3)])]),
    'taaibos': (128, [sl('a', y=-.25), sl('b', .55, .35, 1.2, y=-.3), sl('c', -.55, .3, 3.0, y=-.25), sl('b', .1, -.7, 4.0, .9, y=-.3), sl('c', -.1, .75, 5.0, y=-.3)] + ring(sl, 'def', 9, 1.05, .9, 21, .75, y=-.18)),
    'fynbos': (128, ring(ro, 'aab', 11, .55, 1.0, 3)),
    'heath': (128, ring(ro, 'abc', 16, 1.0, 1.2, 5) + ring(sl, 'def', 14, 1.05, .75, 6, .3, sy=.8, y=-.08) + ring(ot, 'defg', 9, 1.1, .75, 7, .2) + ring(g2, 'cde', 18, 1.15, 1.6, 8)),
    'othonna': (128, [ot('a'), ot('b', .45, .3, 2), ot('c', -.45, .2, 4), ot('b', -.05, -.45, 5, .9), ot('d', .4, -.35, 1), ot('e', -.35, .55, 3)]),
    'bietou': (128, [P(DI, f'{DI}_large_LOD0', 0, 1.76, 0, 1, all=True, tint=[.72, .76, .85], y=-.3), P(DI, f'{DI}_medium_LOD0', .7, .2, 2, 1.3, all=True, tint=[.72, .76, .85], y=-.2), P(DI, f'{DI}_medium_LOD0', -.6, .5, 4, 1.3, all=True, tint=[.72, .76, .85], y=-.2), P(DI, f'{DI}_medium_LOD0', .1, -.6, .5, 1.35, all=True, tint=[.72, .76, .85], y=-.2)]),
    'dune': (128, ring(sl, 'cde', 20, 1.05, .85, 11, y=-.18, sy=.8) + ring(g2, 'de', 10, 1.2, 1.5, 12)),
    'grass': (128, ring(g1, ['large_a', 'large_b', 'mid_a', 'tall_a', 'tall_b', 'mid_b'], 46, .5, 1.6, 9)),
    'restio': (128, ring(g2, 'cdee', 46, .30, 1.7, 10)),
}
# RAW_DIR/<id>/ holds the 1k glTF and alpha map of every scan named below (nature_fetch.py)
def bake(raw, names):
    for n in names:
        F, parts = PLANTS[n]; f = f'{raw}/baked_{n}.bin'; m = subprocess.run([sys.executable, ROOT + '/tools/shot.py', 'http://localhost:8777/tools/pipeline/nature_bake.html', 'until:window.ready', f'save:{f}|await bakePlant({json.dumps(parts)},{F})', 'js:meta'], capture_output=True, text=True); print(n, m.stdout[-600:], m.stderr[-300:], flush=True)
        for l in m.stdout.splitlines():
            if l.startswith('=> {'): open(f'{raw}/baked_{n}.json', 'w').write(l[3:])
def load(raw, n):
    m = json.load(open(f'{raw}/baked_{n}.json')); a = np.fromfile(f'{raw}/baked_{n}.bin', np.uint8).reshape(2, m['H'], m['W'], 4); return m, a[0], a[1]

# ---- packing
SLOT = {n: (i % 2 * 2048, i // 2 * 1024) for i, n in enumerate(list(PLANTS)[:6])} | {n: (i % 4 * 1024, 3072 + i // 4 * 512) for i, n in enumerate(list(PLANTS)[6:])}
def grow(rgb, mask, far=5):  # colour carried outwards from the covered pixels, the mean of the frame further out
    from scipy.ndimage import distance_transform_edt as edt
    d, (y, x) = edt(~mask, return_indices=True); o = rgb[y, x]; m = rgb[mask].mean(0) if mask.any() else np.full(rgb.shape[2], 128.); k = np.clip((d - far) / far, 0, 1)[..., None]; return o * (1 - k) + m * k
def half(c, a):  # half size, colour weighted by coverage
    f = lambda x: x.reshape(x.shape[0] // 2, 2, x.shape[1] // 2, 2, -1).mean((1, 3)); w = a[..., None] + 1e-3; return f(c * w) / f(w), f(a[..., None])[..., 0]
def webp(a, f, q, aq=80): Image.fromarray(np.clip(a + .5, 0, 255).astype(np.uint8)).save('/tmp/_n.png'); subprocess.run(['cwebp', '-quiet', '-q', str(q), '-alpha_q', str(aq), '-m', '6', '-sharp_yuv', '-exact', '/tmp/_n.png', '-o', f], check=True); os.remove('/tmp/_n.png'); print(os.path.basename(f), os.path.getsize(f))
def lin(x): return (x / 255.) ** 2.2
GREY = {'fynbos': .5, 'heath': .42, 'taaibos': .4, 'dune': .4, 'bietou': .42, 'grass': .3, 'restio': .35, 'othonna': .25}
def atlas(raw):
    from scipy.ndimage import gaussian_filter as G
    os.makedirs(OUT, exist_ok=True); C = np.zeros((4096, 4096, 4), np.float32); N = np.zeros((2048, 2048, 4), np.float32); meta = {}
    for n, (F, _) in PLANTS.items():
        m, c, b = load(raw, n); X, Y = SLOT[n]; lum = (lin(c[..., :3].astype(np.float32)) * (c[..., 3:] / 255.) * [.3, .55, .15]).sum() / (c[..., 3] / 255.).sum(); even = .075 * (lum / .075) ** .45 / lum; tot = np.zeros(3); w = 0
        for r in range(4):
            for k in range(8):
                f = np.s_[r * F:r * F + F, k * F:k * F + F]; cf, bf = c[f].astype(np.float32), b[f].astype(np.float32); a = cf[..., 3] / 255; ms = a > .02
                bl = lambda x, s: G(x * a, s) / (G(a, s) + 1e-3); ao = bf[..., 3] / 255; fine = np.clip((ao + .06) / (bl(ao, F / 32) + .06), .22, 2.) ** 1.1  # the small gaps between leaves stay with the colour at full size
                L = lin(cf[..., :3]) * even; L = L * fine[..., None]; Lb = bl(L[..., 1], 1.6) + 1e-3; L = L * np.clip(L[..., 1] / Lb, .3, 3)[..., None] ** (1.0 if F == 128 else .7); g = (L * [.3, .55, .15]).sum(-1, keepdims=True); L = L * (1 - GREY.get(n, .22)) + g * np.array([1.0, 1.02, .86]) * GREY.get(n, .22); tot += (L * a[..., None]).sum((0, 1)); w += a.sum(); rgb = 255 * np.clip(L, 0, 1) ** (1 / 2.2)  # sharpened against the lens and the coder, and greyed: scans are taken in soft light and look greener than a hillside
                C[Y + r * F:Y + r * F + F, X + k * F:X + k * F + F] = np.dstack([grow(rgb, ms), a * 255])
                bf[..., 2] = 255 * bl(bf[..., 2] / 255, F / 50); hb, ha = half(bf, a); hm = ha > .02; g = grow(hb, hm); g[..., 3] = np.maximum(g[..., 3], 8); N[(Y + r * F) // 2:(Y + r * F + F) // 2, (X + k * F) // 2:(X + k * F + F) // 2] = g
        i = list(PLANTS).index(n); small = (X / 4096, (Y - 2048) / 4096, F / 4096) if F == 128 else (i % 4 / 4, i // 4 / 8, F / 8192)
        meta[n] = dict(frame=[X / 4096, Y / 4096, F / 4096], small=small, R=round(m['R'], 4), width=round(m['w'], 3), height=round(m['h'], 3), mean=[round(float(v), 4) for v in tot / w])
    # trees at full and half size, small plants once: the loader puts them together (4096 x 4096 or 4096 x 2048; small: trees in rows of four, then the small plants)
    webp(C[:3072], OUT + '/trees-2.webp', 38, 40); webp(C[3072:], OUT + '/shrubs.webp', 42, 45); webp(N[:1536], OUT + '/trees-n-2.webp', 38, 25); webp(N[1536:], OUT + '/shrubs-n.webp', 45, 30)
    h, ha = half(C[:3072, :, :3], C[:3072, :, 3]); H = np.dstack([h, ha]); hn = N[:1536].reshape(768, 2, 1024, 2, 4).mean((1, 3)); S, SN = np.zeros((1024, 4096, 4), np.float32), np.zeros((512, 2048, 4), np.float32)
    for i in range(6): x, y, u, v = i % 2 * 1024, i // 2 * 512, i % 4 * 1024, i // 4 * 512; S[v:v + 512, u:u + 1024] = H[y:y + 512, x:x + 1024]; SN[v // 2:v // 2 + 256, u // 2:u // 2 + 512] = hn[y // 2:y // 2 + 256, x // 2:x // 2 + 512]
    webp(S, OUT + '/trees-1.webp', 48, 45); webp(SN, OUT + '/trees-n-1.webp', 55, 35)
    return meta
# ---- rocks: name, scan, turn, how grey (0..1), cell in the atlas (x, y, size) of 2048 x 2560
ROCKS = {'reef': ('coast_rocks_03', 0, .25, (0, 0, 1024)), 'field': ('coast_land_rocks_03', 0, .35, (1024, 0, 1024)), 'cliff': ('coastal_cliff_02', 0, .1, (0, 1024, 1024)), 'ledge': ('coast_rocks_05', 0, .4, (1024, 1024, 1024)),
         'stack': ('namaqualand_boulder_02', 0, .72, (0, 2048, 512)), 'block': ('namaqualand_boulder_03', 0, .7, (512, 2048, 512)), 'boulder': ('namaqualand_boulder_04', 0, .72, (1024, 2048, 512)), 'slab': ('namaqualand_boulder_05', 0, .55, (1536, 2048, 512))}
def rocks(raw):
    from scipy.ndimage import distance_transform_edt as edt
    C = np.zeros((2560, 2048, 3), np.float32); N = np.zeros((2560, 2048, 4), np.float32); meta = {}; blob = b''
    for n, (id, turn, grey, (X, Y, T)) in ROCKS.items():
        j = json.load(open(f'{raw}/rock_{n}.json')); f = f'{raw}/baked_rock_{n}.bin'
        if not os.path.exists(f): print(subprocess.run([sys.executable, ROOT + '/tools/shot.py', 'http://localhost:8777/tools/pipeline/nature_bake.html', 'until:window.ready', f'save:{f}|await bakeRock("{id}",{T},{json.dumps(j["xf"])})'], capture_output=True, text=True).stdout[-500:])
        a = np.fromfile(f, np.uint8).reshape(2, 2 * T, 2 * T, 4).astype(np.float32); m = a[0, ..., 3] > 128; y, x = edt(~m, return_distances=False, return_indices=True); h = lambda q: q.reshape(T, 2, T, 2, -1).mean((1, 3)); L = lin(a[0, ..., :3])[y, x]; b = a[1][y, x]
        l = (L * [.3, .55, .15]).sum(-1, keepdims=True); L = L * (1 - grey) + l * np.array([1.06, 1.0, .90]) * grey; mean = L[m].mean(0)
        ao = b[..., 3:] / 255; L = L * np.clip(1.25 - .5 * (1 - ao), .6, 1.05); C[Y:Y + T, X:X + T] = 255 * np.clip(h(L), 0, 1) ** (1 / 2.2); nn = h(b); nn[..., 3] = np.maximum(nn[..., 3], 8); N[Y:Y + T, X:X + T] = nn
        P = np.array(j['pos'], np.float32).reshape(-1, 3); U = np.clip(np.array(j['uv'], np.float32).reshape(-1, 2), 0, 1); U = U * [T, T] + [X, Y]; U = U / [2048, 2560]
        o = len(blob); p16 = np.round(P * 32000).astype('<i2'); u16 = np.round(U * 65535).astype('<u2'); near, far = np.array(j['near'], '<u2'), np.array(j['far'], '<u2'); blob += p16.tobytes() + u16.tobytes() + near.tobytes() + far.tobytes(); blob += b'\0' * (-len(blob) % 4)
        meta[n] = dict(at=o, verts=len(P), near=len(near), far=len(far), width=round(j['w'], 2), height=round(j['h'] / j['w'], 4), depth=round(j['d'] / j['w'], 4), mean=[round(float(v), 4) for v in mean])
    open(OUT + '/rocks.bin', 'wb').write(blob); print('rocks.bin', len(blob)); h = lambda q: q.reshape(1280, 2, 1024, 2, -1).mean((1, 3)); webp(C, OUT + '/rocks-2.webp', 66); webp(h(C), OUT + '/rocks-1.webp', 70); webp(h(N), OUT + '/rocks-n.webp', 46, 30)
    return meta
if __name__ == '__main__':
    raw = os.path.realpath(sys.argv[2]); os.makedirs(OUT, exist_ok=True); f = OUT + '/nature.json'; j = json.load(open(f)) if os.path.exists(f) else {}
    if sys.argv[1] == 'plants': bake(raw, sys.argv[3:] or PLANTS)
    if sys.argv[1] == 'atlas': j['plants'] = atlas(raw); json.dump(j, open(f, 'w'), separators=(',', ':'))
    j['licence'] = 'Baked from scans of polyhaven.com, all CC0 (public domain)'; j['sources'] = sorted({p['id'] for _, q in PLANTS.values() for p in q} | {r[0] for r in ROCKS.values()})
    if sys.argv[1] == 'rocks': j['rocks'] = rocks(raw); json.dump(j, open(f, 'w'), separators=(',', ':'))
