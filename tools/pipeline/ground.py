# What people have drawn on the land: roads, tracks and gardens from OpenStreetMap as one 1024 px picture per 1024 m tile.
# R asphalt, G gravel and sand tracks, B gardens: 0 none, 32 hedge or wall between plots, 64..255 a random tone for each plot
import sys; sys.path.insert(0,'pipe'); from fine import *
from shapely.geometry import LineString
W_={'motorway':(0,12),'trunk':(0,11),'primary':(0,9.5),'secondary':(0,8.5),'tertiary':(0,7.5),'unclassified':(0,6.5),'residential':(0,6.5),'living_street':(0,5.5),'service':(0,4.2),'pedestrian':(0,4),'track':(1,3.2),'path':(1,1.5),'footway':(1,1.7),'cycleway':(0,2.4),'bridleway':(1,2)}
R_=[]
for k,surf,nm,_,p in [r[:5] for r in osm['road']]:
    k=k.replace('_link','')
    if k not in W_ or len(p)<2: continue
    c,w=W_[k]; surf=str(surf)
    if any(q in surf for q in('gravel','dirt','unpaved','ground','sand','earth','compacted','grass')): c=1
    elif k=='unclassified' and not surf: c=1
    R_.append((LineString(p).buffer(w/2,cap_style=2,quad_segs=3),c))
RT=STRtree([r[0] for r in R_])
from functools import lru_cache
@lru_cache(64)
def more(i,j): # the extra footprints of docs/data/m, same format as docs/data/o
    f=f'{OUT}/m/{i}_{j}.bin'
    if not os.path.exists(f): return []
    return [np.array(b[2:],float).reshape(-1,2)/10+[i*S1,j*S1] for b in json.loads(gzip.open(f).read())]
def ground(a):
    i,j=a; x0,z0=i*S1,j*S1; N=1024; b=box(x0-20,z0-20,x0+N+20,z0+N+20); out=np.zeros((N,N,3),'u1'); ss=2; T_=Affine(1/ss,0,x0,0,1/ss,z0)
    q=RT.query(b)
    for c in(0,1):
        g=[(R_[n][0],255) for n in q if R_[n][1]==c]
        if g: out[...,c]=rf.rasterize(g,out_shape=(N*ss,N*ss),transform=T_,dtype='uint8').reshape(N,ss,N,ss).mean((1,3))
    out[...,1]=np.where(out[...,0]>0,0,out[...,1]); P=48; g=[]
    for di in(-1,0,1):
        for dj in(-1,0,1):
            for n in BY.get((i+di,j+dj),[]):
                p=np.asarray(B[n][4],float)
                if len(p)>3 and p[:,0].max()>x0-P and p[:,0].min()<x0+N+P and p[:,1].max()>z0-P and p[:,1].min()<z0+N+P: g.append((Polygon(p).buffer(0),n%60000+1))
            g+=[(Polygon(p).buffer(0),((i+di)*7919+(j+dj)*131+n*37)%60000+1) for n,p in enumerate(more(i+di,j+dj)) if len(p)>3 and p[:,0].max()>x0-P and p[:,0].min()<x0+N+P and p[:,1].max()>z0-P and p[:,1].min()<z0+N+P]
    g=[t for t in g if not t[0].is_empty and t[0].area<1500]
    if g:
        M=N+2*P; ids=rf.rasterize(g,out_shape=(M,M),transform=Affine(1,0,x0-P,0,1,z0-P),dtype='uint16'); d,(iy,ix)=ni.distance_transform_edt(ids==0,return_indices=True); near=ids[iy,ix]; e=(near!=np.roll(near,1,0))|(near!=np.roll(near,1,1)); e=ni.maximum_filter(e,2)
        rt=RT.query(b); road=np.zeros((M,M),'u1'); gg=[(R_[n][0],1) for n in rt if R_[n][1]==0]; road=rf.rasterize(gg,out_shape=(M,M),transform=Affine(1,0,x0-P,0,1,z0-P),dtype='uint8') if gg else road
        tone=64+(near.astype('u8')*2654435761%4294967296>>24).astype('i4')*190//255//12*12; v=np.where(e,32,tone); v=np.where((d<15)&(road<1),v,0); out[...,2]=v[P:-P,P:-P]
    if not out.any(): return 0
    out[...,:2]=(out[...,:2].astype('i4')+8)//17*17; f=f'{OUT}/g/{i}_{j}.webp'; Image.fromarray(out).save(f,lossless=True,method=5); return os.path.getsize(f)
if __name__=='__main__':
    os.makedirs(OUT+'/g',exist_ok=True); F=fineset()
    with Pool(9) as p: r=p.map(ground,F,chunksize=4)
    print(len([x for x in r if x]),sum(r)/1e6,'MB max',max(r))
    I=json.load(open(OUT+'/index.json')); I['g']=sorted(f.split('.')[0] for f in os.listdir(OUT+'/g') if f[0]!='.'); json.dump(I,open(OUT+'/index.json','w'),separators=(',',':'))
