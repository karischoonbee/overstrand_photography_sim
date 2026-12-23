import numpy as np, pickle, math, os
from pyproj import Transformer
T=Transformer.from_crs(4326,32734,always_xy=True); TI=Transformer.from_crs(32734,4326,always_xy=True); E0,N0=360000,6190000
def w(lat,lon): X,Y=T.transform(lon,lat); return X-E0,N0-Y
OUT=os.path.abspath(os.path.join(os.path.dirname(__file__),'../../docs/data'))
S0=4096
