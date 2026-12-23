
from common import *
import rasterio
from scipy import ndimage as ni
_a=None
def _load():
    global _a
    if _a is None:
        _a=np.vstack([np.hstack([rasterio.open(f'raw/dem/{a}{o}.tif').read(1) for o in('E018','E019','E020')]) for a in('S34','S35')]).astype('f4')
    return _a
def dem(x,z,order=1):
    A=_load(); x=np.asarray(x,'f8');z=np.asarray(z,'f8'); lo,la=TI.transform(x.ravel()+E0,N0-z.ravel()); lo=np.array(lo);la=np.array(la)
    c=(lo-17.999861111)*3600-.5; r=(-32.999861111-la)*3600-.5
    return ni.map_coordinates(A,[r,c],order=order,mode='nearest',prefilter=False).reshape(x.shape)
