# Satellite level: one 4096 m cell -> colour, aux, heights
import sys; sys.path.insert(0,'pipe'); from s2lib import *
from demlib import dem
from scipy import ndimage as ni
import rasterio.features as rf, gzip, json
from rasterio.transform import Affine
from shapely.strtree import STRtree
from shapely.geometry import Polygon,box
from PIL import Image
from multiprocessing import Pool
G=129
LAND=pickle.load(open('out/land.pkl','rb')); osm=pickle.load(open('out/osm.pkl','rb')); LT=STRtree(LAND)
def polys(L): return [Polygon(r[0]).buffer(0) for r in L if len(r[0])>3]
WAT=[Polygon(r,[h for h in hs if len(h)>3]).buffer(0) for k,n,rs,hs in osm['water'] if not k.startswith('wetland') for r in rs if len(r)>3]; WAT=[p for p in WAT if p.area>9000]; WT=STRtree(WAT)
URB=[Polygon(r).buffer(0) for k,n,rs,hs in osm['land'] if k in('residential','commercial','industrial','retail') for r in rs if len(r)>3]; UT=STRtree(URB)
BEA=[Polygon(r).buffer(0) for k,n,rs,hs in osm['land'] if k in('beach','sand','dune') for r in rs if len(r)>3]; BT=STRtree(BEA)
def ras(tree,geo,x0,z0,n,res,touch=False):
    b=box(x0,z0,x0+n*res,z0+n*res); s=[geo[i] for i in tree.query(b)]; s=[g for g in s if not g.is_empty]
    return rf.rasterize([(g,1) for g in s],out_shape=(n,n),transform=Affine(res,0,x0,0,res,z0),dtype='uint8',all_touched=touch) if s else np.zeros((n,n),'u1')
_LH={}
def lakeh(x0,z0,n,res): # one level for the whole of each lagoon and lake: water does not slope
    b=box(x0,z0,x0+n*res,z0+n*res); s=[]
    for i in WT.query(b):
        if i not in _LH:
            q=WAT[i]; a,c,d,e=q.bounds; r=np.random.default_rng(int(i)); px,pz=r.uniform(a,d,600),r.uniform(c,e,600); import shapely; m=shapely.contains_xy(q,px,pz); v=dem(px[m],pz[m]) if m.sum()>4 else np.array([dem([q.centroid.x],[q.centroid.y])[0]]); v=float(np.nanmedian(v)); _LH[i]=.6 if v<7 else round(v,1)
        s.append((WAT[i],_LH[i]))
    s=[g for g in s if not g[0].is_empty]; return rf.rasterize(sorted(s,key=lambda g:-g[1]),out_shape=(n,n),transform=Affine(res,0,x0-res/2,0,res,z0-res/2),fill=-1,dtype='float32') if s else np.full((n,n),-1,'f4')
def sm(a,b,x): t=np.clip((x-a)/(b-a),0,1); return t*t*(3-2*t)
def masks(x0,z0,n,res,pad):
    N=n+2*pad; X=x0-pad*res; Z=z0-pad*res; land=ras(LT,LAND,X,Z,N,res); lake=ras(WT,WAT,X,Z,N,res)&land; dry=land&(1-lake)
    sdf=(ni.distance_transform_edt(dry)-ni.distance_transform_edt(1-dry))*res
    sdf=np.where(dry>0,sdf-res/2,sdf+res/2); return land,lake,dry,sdf,X,Z,N
def cell(a):
    i,j,near=a; x0,z0=i*S0,j*S0; P=96; land,lake,dry,sd4,X,Z,N=masks(x0,z0,1024,4,P)
    n=512; p8=P//2; M=n+2*p8; f=lambda m:ni.zoom(m,.5,order=1) if 0 else m.reshape(M,2,M,2).mean((1,3))
    r=s2(X,Z,M,M,8); bad=np.isnan(r[...,0]); 
    if bad.all(): return None
    r[bad]=np.nanmedian(r[~bad],0)
    sd=f(sd4.astype('f4')); Ld=f(dry.astype('f4')); nir=r[...,3]; ndvi=(nir-r[...,0])/(nir+r[...,0]+.02)
    sea=1-Ld; foam=sm(.075,.15,nir)*sm(-140,-60,sd)*(sea>.5)
    kelp=sm(.05,.09,nir)*sm(.0,.25,ndvi)*sm(-900,-700,sd)*sm(-10,-24,sd); kelp=ni.gaussian_filter(kelp*(sea>.5),1.2)
    lk=f((lake>0).astype('f4'))
    wtr=np.maximum(r[...,:3]-np.minimum(nir,.06)[...,None]*np.array([.93,.93,.90]),.0012)*np.array([4.6,4.8,5.0]); wtr=ni.gaussian_filter(wtr,(1.3,1.3,0)); wl=np.maximum(r[...,:3]*1.5,.004)
    wtr=np.where(lk[...,None]>.5,wl,wtr); wtr=wtr*(1-foam[...,None])+foam[...,None]*np.clip(r[...,:3]*2.6,0,.85)
    # keep land colour from bleeding into the water and back
    lc=look(r); t=np.clip(sm(-10,10,sd),0,1)[...,None]; col=lc*t+wtr*(1-t); img=(lin2srgb(col)*255+.5)[p8:-p8,p8:-p8].clip(0,255).astype('u1')
    br=r[...,0]; coast=sm(3500,1500,sd); beach=f(ras(BT,BEA,X,Z,N,4).astype('f4')); urb=f(ras(UT,URB,X,Z,N,4).astype('f4'))
    sand=np.clip(sm(.20,.30,br)*sm(.35,.2,ndvi)*coast+beach*sm(.13,.2,br),0,1)*(1-urb); rock=sm(.42,.22,ndvi)*sm(.05,.09,br)*(1-sand)*(1-urb)*np.where(sd<60,1,.6); sand=np.maximum(sand,.55*urb)
    op=ni.gaussian_filter((land.reshape(M,2,M,2).mean((1,3))<.5).astype('f4'),30); expo=np.clip(op*1.7-.45,0,1)*(1-lk)
    g=np.where(Ld>.5,sand,expo); b=np.where(Ld>.5,rock,kelp)
    aux=np.stack([np.clip(128+sd/2,0,255),g*255,b*255],-1)[p8:-p8,p8:-p8].round().clip(0,255).astype('u1')
    # quieten lossless size away from the coast
    q=(np.abs(sd[p8:-p8,p8:-p8])>300); aux[...,1:][q]=(aux[...,1:][q]//32)*32
    k=f'{i}_{j}'; I=Image.fromarray(img); s=512 if near else 256
    if s<512: I=I.resize((s,s),Image.LANCZOS)
    I.save(f'{OUT}/c/{k}.webp',quality=80,method=6); A=Image.fromarray(aux); A=A if near else A.resize((256,256),Image.BILINEAR); A.save(f'{OUT}/x/{k}.webp',lossless=True,method=6,quality=90)
    v=np.arange(G)*32.; gx,gz=np.meshgrid(x0+v,z0+v); h=dem(gx,gz); c4=((v/4)+P).astype(int); s4=sd4[np.ix_(np.minimum(c4,N-1),np.minimum(c4,N-1))]; Lnd=land[np.ix_(np.minimum(c4,N-1),np.minimum(c4,N-1))]
    h=np.where(Lnd>0,np.maximum(h,.4),0.); _ds=ni.distance_transform_edt(land)*4 if (land<1).any() else np.full(land.shape,9e3); _lh=lakeh(x0,z0,G,32.); h=np.where(_lh>=0,_lh,h); h=np.where((s4<0)&(Lnd>0),h,np.where(Lnd>0,h*sm(0,30,_ds[np.ix_(np.minimum(c4,N-1),np.minimum(c4,N-1))]+8),0))
    u,vv=(gx-HZ0[0])/64-.5,(gz-HZ0[1])/64-.5; hz=[np.clip(ni.map_coordinates(HZ[q],[vv,u],order=1,mode='nearest')*255,0,255).round().astype('u1') for q in range(3)]
    s8=np.clip(128+s4/8,0,255).round().astype('u1'); d16=np.diff(np.r_[0,(h*10).round().astype('i4').ravel()]).astype('i2').tobytes(); d8=lambda a:np.diff(np.r_[0,a.astype('i4').ravel()]).astype('u1').tobytes()
    open(f'{OUT}/h/{k}.bin','wb').write(gzip.compress(d16+b''.join(d8(q) for q in hz)+d8(s8),9)); return k
HZ0=(-112640,-86016)
HZ=np.load('out/hz64.npy',mmap_mode='r') if os.path.exists('out/hz64.npy') else None
def horizon():
    W,H=(106496+112640)//64,(57344+86016)//64; gx,gz=np.meshgrid(HZ0[0]+(np.arange(W)+.5)*64,HZ0[1]+(np.arange(H)+.5)*64); h=np.maximum(dem(gx,gz),0).astype('f4'); np.save('out/h64.npy',h); return h
def hzaz(az):
    h=np.load('out/h64.npy'); a=math.radians(az); dx,dz=math.sin(a),-math.cos(a); o=np.zeros_like(h); d=90.
    while d<26000:
        sx,sz=dx*d/64,dz*d/64; s=ni.shift(h,(-sz,-sx),order=1,mode='nearest',prefilter=False); o=np.maximum(o,(s-h-d*d/14.8e6)/d); d*=1.13
    return ni.gaussian_filter(o,.6)
def cellset():
    s=np.load('out/sdf32.npy'); L=np.load('out/loop.npy')[:,:2][::5]; out=[]
    for j in range(-21,14):
        for i in range(-20,21):
            x,z=i*S0,j*S0; c=np.array([x+S0/2,z+S0/2]); d=np.hypot(*(L-c).T).min(); a=s[max(0,(z+65536)//32):max(0,(z+65536)//32+128),(x+81920)//32:(x+81920)//32+128]
            if a.size==0: 
                continue
            mx=a.max()
            if mx<-1100 or d>19500: continue
            out.append((i,j,bool(d<9000)))
    return out
if __name__=='__main__':
    for q in 'cxh': os.makedirs(f'{OUT}/{q}',exist_ok=True)
    if HZ is None:
        horizon(); 
        with Pool(3) as p: np.save('out/hz64.npy',np.array(p.map(hzaz,[118,105,92]),'f4'))
        HZ=np.load('out/hz64.npy',mmap_mode='r')
    C=cellset(); print(len(C),sum(c[2] for c in C))
    if len(sys.argv)>1: C=[c for c in C if f'{c[0]}_{c[1]}' in sys.argv[1:]]
    with Pool(8) as p: R=[r for r in p.imap_unordered(cell,C) if r]
    print(len(R))
