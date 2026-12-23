"""Bakes docs/assets/ground/: scanned surfaces from Poly Haven (CC0) as tiling detail layers. Read by docs/js/world/scans.js.
    python -I tools/pipeline/scans.py fetch RAW_DIR          # 2k jpg colour, normal and occlusion, about 220 MB
    python -I tools/pipeline/scans.py bake  RAW_DIR OUT_DIR [name ...]
A layer keeps only what is finer than `cut` x the tile: colour is divided by its own blurred colour, slopes lose their blurred part.
One grey WebP a layer and size N, N wide and 3.5 N + 64 high (a colour WebP would halve the resolution of colour). Four planes one above
the other, each with 8 rows of its own continuation above and below, so that the codec's smoothing of block edges leaves no seam:
    tone      N x N       sqrt(brightness ratio) = a + b t      (occlusion is multiplied in)
    slope x, slope z      N x N each, (t - 128/255) * 2 * gain
    tint      N/2 square, repeated to the right; (t - 128/255) * 2 * gain, along one colour axis of zero luminance
a, b, the gains and the axis are in scans.json."""
import sys, os, io, json, subprocess
import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter
Image.MAX_IMAGE_PIXELS = None
# name: (asset, cut, spin, set, what it is)
# spin: how far each patch may be turned, 1 = all round, 0 = never
L = {
 'sandDry':   ('aerial_beach_01',     .08, .06, 'ground', 'dry upper beach, wind ripples running along x'),
 'sandSmooth':('aerial_beach_02',     .05, .10, 'ground', 'wet, firm lower beach with a few drifts'),
 'sandTrod':  ('aerial_sand',         .05, .06, 'ground', 'beach walked and driven over, tracks along z'),
 'sandStony': ('coast_sand_01',       .07, 1.0, 'ground', 'sand with pebbles, wrack and shells; car parks, dune slacks'),
 'sandFine':  ('dense_sand',          .15, 1.0, 'ground', 'close-up partner of the sands'),
 'shingle':   ('low_tide_rocks',      .15, 1.0, 'ground', 'pebbles and shell grit'),
 'rockWorn':  ('coast_land_rocks_01', .10, 1.0, 'ground', 'low, worn shore rock breaking through soil'),
 'slabs':     ('rocky_terrain',       .14, .08, 'ground', 'sandstone ledges and blocks in vegetation, bedding along x'),
 'boulders':  ('aerial_rocks_01',     .12, 1.0, 'ground', 'boulders strewn over scrub'),
 'crags':     ('aerial_rocks_04',     .12, 1.0, 'ground', 'broken crags and heath on a mountainside'),
 'cliff':     ('marble_cliff_05',     .10, .15, 'ground', 'bare cracked rock face'),
 'rockFine':  ('rock_face_03',        .15, 1.0, 'ground', 'close-up partner of the rocks'),
 'scrub':     ('coast_sand_rocks_02', .10, 1.0, 'ground', 'low green clumps, stones and bare ground: fynbos floor'),
 'soil':      ('aerial_ground_rock',  .05, 1.0, 'ground', 'bare stony earth, gravel roads, firebreaks'),
 'stubble':   ('withered_grass',      .15, 1.0, 'ground', 'dry grass and stubble; close-up partner of scrub and soil'),
 'asphalt':   ('aerial_asphalt_01',   .07, .06, 'ground', 'old tar with cracks and tyre marks'),
 'roofTile':  ('roof_09',             .12, 0.0, 'built',  'profiled clay or concrete tiles, courses along x, +z is down the slope'),
 'roofGrey':  ('grey_roof_tiles',     .12, 0.0, 'built',  'grey concrete tiles with lichen'),
 'roofSlate': ('grey_roof_01',        .05, 0.0, 'built',  'small slates or shingles'),
 'thatch':    ('reed_roof_04',        .06, .03, 'built',  'Cape reed thatch, stalks along z'),
 'iron':      ('corrugated_iron_02',  .12, 0.0, 'built',  'corrugated iron, ribs along z'),
 'ironBox':   ('box_profile_metal_sheet', .12, 0.0, 'built', 'box-rib roof sheet with screws, ribs along z'),
 'plaster':   ('painted_plaster_wall',.10, 0.0, 'built',  'painted plaster, lightly stained'),
 'plasterOld':('plastered_wall_03',   .08, 0.0, 'built',  'patchy weathered plaster or raw screed'),
}
COLOUR = dict(slabs=.7, boulders=.55, crags=.4, scrub=.65, soil=.7, roofGrey=.4, cliff=.8)     # moss and lichen of the north are louder than ours
GRID = ('roofTile', 'roofGrey', 'roofSlate', 'iron', 'ironBox')                           # courses and ribs must meet: only for the plain sampler
CROP = {'reed_roof_04': (.02, .13, .98, .98)}          # leaves out the ridge; no longer tiles, so its edges are cross-faded
SIZES = {'ground': (1024, 512), 'built': (512, 256)}
BYTES = {'ground': (345e3, 100e3), 'built': (62e3, 22e3)}  # most a file may weigh; the WebP quality follows from it
SMALL = ('sandFine', 'shingle', 'rockFine', 'stubble')  # tiles of 2 m: the small size is sharp enough at every level (4-5 mm a pixel)
UA = 'texture-browser'

def fetch(raw):
    os.makedirs(raw, exist_ok=True); lines = []
    size = json.loads(subprocess.check_output(['curl', '-s', '-A', UA, 'https://api.polyhaven.com/assets?t=textures']))
    json.dump({v[0]: [d / 1000 for d in size[v[0]]['dimensions']] for v in L.values()}, open(f'{raw}/sizes.json', 'w'))
    for v in L.values():
        f = json.loads(subprocess.check_output(['curl', '-s', '-A', UA, f'https://api.polyhaven.com/files/{v[0]}']))
        for k in ('Diffuse', 'nor_gl', 'AO'):
            if k in f and not os.path.exists(f'{raw}/{v[0]}.{k}.jpg'): lines += [f'url="{f[k]["2k"]["jpg"]["url"]}"', f'output="{raw}/{v[0]}.{k}.jpg"']
            elif k not in f: print('no', k, v[0])
    if lines: subprocess.run(['curl', '-s', '-f', '-A', UA, '-Z', '--parallel-max', '6', '-K', '-'], input='\n'.join(lines).encode(), check=True)

lin = lambda c: np.where(c <= .04045, c / 12.92, ((c + .055) / 1.055) ** 2.4)
srgb = lambda c: np.where(c <= .0031308, c * 12.92, 1.055 * np.maximum(c, 0) ** (1 / 2.4) - .055)
LUM = np.array([.2126, .7152, .0722])
blur = lambda a, s: np.stack([gaussian_filter(a[..., i], s, mode='wrap') for i in range(a.shape[2])], -1)
def shrink(a, n): k = a.shape[0] // n; return a.reshape(n, k, n, k, -1).mean((1, 3))
def heal(a, w):                                        # makes a crop tile: the last w pixels dissolve into what precedes the first
    for ax in (0, 1):
        a = np.moveaxis(a, ax, 0); n = a.shape[0] - w; t = np.linspace(0, 1, w)[:, None, None]; o = a[w:].copy(); m = np.sqrt(t * t + (1 - t) ** 2)
        mu = a.mean((0, 1)); o[-w:] = mu + ((a[n:] - mu) * (1 - t) + (a[:w] - mu) * t) / m; a = np.moveaxis(o, 0, ax)
    return a

def bake(raw, out, names):
    os.makedirs(out, exist_ok=True); sizes = json.load(open(f'{raw}/sizes.json')); path = f'{out}/scans.json'
    meta = json.load(open(path)) if os.path.exists(path) else {'layers': {}}
    for name in names or L:
        asset, cut, spin, group, what = L[name]; metres = sizes[asset][0]
        img = lambda k: np.asarray(Image.open(f'{raw}/{asset}.{k}.jpg').convert('RGB'), np.float32) / 255
        col = lin(img('Diffuse')); n = img('nor_gl') * 2 - 1; ao = img('AO')[..., :1] if os.path.exists(f'{raw}/{asset}.AO.jpg') else np.ones_like(col[..., :1])
        nz = np.maximum(n[..., 2:], .25); slope = np.concatenate([n[..., :1] / nz, -n[..., 1:2] / nz], -1)      # push of the normal along +x and +z (down the picture)
        a = np.concatenate([col, slope, ao], -1).astype(np.float32)
        if asset in CROP:
            x0, y0, x1, y1 = CROP[asset]; S = a.shape[0]; side = int(min(x1 - x0, y1 - y0) * S); a = a[int(y0 * S):int(y0 * S) + side, int(x0 * S):int(x0 * S) + side]; w = side // 8; a = heal(a, w); metres *= a.shape[0] / S
            a = np.stack([np.asarray(Image.fromarray(a[..., i]).resize((2048, 2048), Image.LANCZOS)) for i in range(a.shape[2])], -1)
        big = SIZES[group][0]; a = shrink(a, big); col, slope, ao = a[..., :3], a[..., 3:5], a[..., 5:]
        mean = col.mean((0, 1)); r = np.maximum(col, 0) / np.maximum(blur(col, cut * big), 1e-3); slope = slope - blur(slope, cut * big)
        tone = r @ LUM; tint = r / np.maximum(tone, .02)[..., None] - 1; tint -= tint.mean((0, 1)); tint = np.clip(tint, -1, 1.5) * COLOUR.get(name, 1)
        w = np.minimum(tone, 1.5)[..., None]; C = np.einsum('ijk,ijl->kl', tint * w, tint * w); ev, vec = np.linalg.eigh(C); axis = vec[:, -1]; axis = axis - axis @ LUM / LUM.sum(); axis /= np.abs(axis).max(); share = ev[-1] / ev.sum()
        c = tint @ axis / (axis @ axis); ao = np.maximum(ao[..., 0], .15) ** .7; tone = tone * ao; tone /= tone.mean()
        hi = lambda v, p=99.8: float(np.percentile(np.abs(v), p)); gs, gt = max(hi(slope), .3), max(hi(c), .15)
        s = np.sqrt(tone); lo, up = float(np.percentile(s, .05)), float(np.percentile(s, 99.95)); 
        e = dict(asset=asset, set=group, what=what, metres=round(metres, 3), spin=spin, grid=name in GRID, a=round(lo, 4), b=round(up - lo, 4), slope=round(gs, 4), tint=round(gt, 4), axis=[round(float(x), 4) for x in axis],
                 mean=[round(float(x), 4) for x in mean], hex='#%02x%02x%02x' % tuple(int(round(x * 255)) for x in srgb(mean)), bytes={})
        for most, N in zip(BYTES[group], SIZES[group]):
            if name in SMALL and N == big: continue
            f = lambda v: shrink(v[..., None], N)[..., 0]; h = N // 2
            tile = lambda v: 128 / 255 + v / 2; pad = lambda v, w: np.pad(v, ((8, 8), (0, w)), mode='wrap')
            P = np.concatenate([pad((np.sqrt(f(tone)) - lo) / (up - lo), 0), pad(tile(f(slope[..., 0]) / gs), 0), pad(tile(f(slope[..., 1]) / gs), 0), pad(tile(shrink(c[..., None], h)[..., 0] / gt), h)])
            p = f'{out}/{name}_{N}.webp'; im = Image.fromarray((np.clip(P, 0, 1) * 255 + .5).astype(np.uint8)).convert('RGB'); q0, q1 = 12, 88
            while q1 - q0 > 2:
                q = (q0 + q1) // 2; b = io.BytesIO(); im.save(b, 'WEBP', quality=q, method=4); q0, q1 = (q, q1) if b.tell() <= most else (q0, q)
            im.save(p, quality=q0, method=6); e['bytes'][str(N)] = os.path.getsize(p); e.setdefault('q', []).append(q0)
        meta['layers'][name] = e; print(f"{name:11s} {metres:5.1f} m  tone {lo**2:.2f}..{up**2:.2f} sd {tone.std():.3f}  slope {gs:.2f} rms {slope.std():.3f}  tint {gt:.2f} one axis holds {share:.0%}  {e['hex']}  {e['bytes']} q{e['q']}", flush=True)
    meta['layers'] = {k: meta['layers'][k] for k in L if k in meta['layers']}; meta['sizes'] = SIZES; meta['licence'] = 'CC0 1.0, scans by Poly Haven (polyhaven.com)'
    json.dump(meta, open(path, 'w'), indent=1); print('total', sum(os.path.getsize(f'{out}/{f}') for f in os.listdir(out)))

if __name__ == '__main__':
    fetch(sys.argv[2]) if sys.argv[1] == 'fetch' else bake(sys.argv[2], sys.argv[3], sys.argv[4:])
