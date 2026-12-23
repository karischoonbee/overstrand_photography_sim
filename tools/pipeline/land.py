import sys; sys.path.insert(0,'pipe'); from common import *
from shapely.geometry import LineString,Polygon,box,Point
from shapely.ops import unary_union,polygonize
import rasterio.features, rasterio.transform
from scipy import ndimage as ni
o=pickle.load(open('out/osm.pkl','rb'))
X0,Z0,X1,Z1=-81920,-65536,86016,57344
lines=[LineString(c) for c in o['coast'] if len(c)>1]
lines.append(LineString([(-76896.95,-37266.83),(X0-10,-37600)]))
dom=box(X0,Z0,X1,Z1); u=unary_union(lines+[dom.boundary])
polys=list(polygonize(u)); print(len(polys))
# coastline runs with land on its left; in our z-down frame that is the right-hand side. decide by majority of nearby segments
segs=np.array([(a[0],a[1],b[0],b[1]) for c in o['coast'] for a,b in zip(c,c[1:])])
mid=(segs[:,:2]+segs[:,2:])/2; d=segs[:,2:]-segs[:,:2]; L=np.hypot(*d.T)+1e-9; nL=np.stack([d[:,1],-d[:,0]],1)/L[:,None]  # left of travel with z down
land=[]
from shapely.prepared import prep
for p in polys:
    pr=prep(p); b=p.bounds; sel=(mid[:,0]>b[0]-2)&(mid[:,0]<b[2]+2)&(mid[:,1]>b[1]-2)&(mid[:,1]<b[3]+2)
    idx=np.where(sel)[0]; idx=idx[::max(1,len(idx)//300)]; v=0
    for i in idx:
        e=.3; 
        if pr.contains(Point(mid[i,0]+nL[i,0]*e,mid[i,1]+nL[i,1]*e)): v+=1
        elif pr.contains(Point(mid[i,0]-nL[i,0]*e,mid[i,1]-nL[i,1]*e)): v-=1
    if v>0: land.append(p)
    if p.area>1e7: print('big',p.area/1e6,v,p.representative_point().coords[0])
pickle.dump(land,open('out/land.pkl','wb')); print('land',len(land),sum(p.area for p in land)/1e6)
r=32; W=(X1-X0)//r;H=(Z1-Z0)//r
m=rasterio.features.rasterize([(p,1) for p in land],out_shape=(H,W),transform=rasterio.transform.Affine(r,0,X0,0,r,Z0),dtype='uint8')
s=ni.distance_transform_edt(m)*r-ni.distance_transform_edt(1-m)*r; np.save('out/sdf32.npy',s.astype('f4')); print(m.mean())
