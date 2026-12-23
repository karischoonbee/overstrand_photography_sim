from common import *
import rasterio, glob
from rasterio.enums import Resampling as RS
from rasterio.windows import from_bounds
_d={}
def _open(k,b):
    if (k,b) not in _d: _d[k,b]=rasterio.open(f'raw/s2/{k}_{b}.tif')
    return _d[k,b]
def s2(x0,z0,W,H,res,bands=('B04','B03','B02','B08')):
    """reflectance cube H x W x 4 at res metres; nan where no data"""
    out=np.full((H,W,len(bands)),np.nan,'f4'); L,T_,R,B=E0+x0,N0-z0,E0+x0+W*res,N0-z0-H*res
    for k in('BG','CG','DG','BH','CH','DH'):
        d=_open(k,bands[0]); b=d.bounds
        if b.right<=L or b.left>=R or b.top<=B or b.bottom>=T_: continue
        miss=np.isnan(out[...,0])
        if not miss.any(): break
        for i,n in enumerate(bands):
            d=_open(k,n); a=d.read(1,window=from_bounds(L,B,R,T_,d.transform),out_shape=(H,W),boundless=True,fill_value=0,resampling=RS.average if res>12 else RS.bilinear if res<4 else RS.cubic,masked=False).astype('f4')
            ok=miss&(a>1); o=out[...,i]; o[ok]=a[ok]*1e-4
    for i in range(1,out.shape[2]): out[...,i]=np.where(np.isnan(out[...,i]),out[...,0],out[...,i])
    return out
def lin2srgb(c): c=np.clip(c,0,1); return np.where(c<.0031308,c*12.92,1.055*c**(1/2.4)-.055)
def srgb2lin(c): return np.where(c<.04045,c/12.92,((c+.055)/1.055)**2.4)
GAIN=2.0
def look(r):   # reflectance -> picture value (linear): brighter than nature, bright sand keeps its texture
    c=r[...,:3]*GAIN*np.array([1.0,1.0,1.02],'f4'); l=c.mean(-1,keepdims=True); c=l+(c-l)*1.18; c=np.maximum(c,.002); return np.where(c>.5,.5+.42*(1-np.exp(-(c-.5)/.42)),c)
