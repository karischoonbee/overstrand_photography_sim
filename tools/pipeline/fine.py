# 8 m heights and objects for each 1024 m tile near the coast; the far sheet; the index
import sys; sys.path.insert(0,'pipe'); import cells as C; from cells import *
S1=1024
B=osm['build']; BC=np.array([np.mean(b[4],0) for b in B]); 
from collections import defaultdict
BY=defaultdict(list)
for n,(x,z) in enumerate(BC): BY[int(x//S1),int(z//S1)].append(n)
RD=[r for r in osm['road'] if r[0] in('motorway','trunk','primary','secondary','tertiary','unclassified','residential','service','track','living_street')]
def rect(p):
    q=Polygon(p)
    if not q.is_valid or q.area<12: return None
    r=q.minimum_rotated_rectangle; c=list(r.exterior.coords)[:4]; return q,r,c
def fine(a):
    i,j=a; x0,z0=i*S1,j*S1; P=64; land,lake,dry,sd,X,Z,N=masks(x0,z0,512,2,P); v=np.arange(129)*8.; gx,gz=np.meshgrid(x0+v,z0+v); h=dem(gx,gz)
    c=((v/2)+P).astype(int); s=sd[np.ix_(c,c)]; ds=(ni.distance_transform_edt(land)*2 if (land<1).any() else np.full(land.shape,9e3))[np.ix_(c,c)]; s0=s; s=np.where(ds<400,np.where(land[np.ix_(c,c)]>0,ds,s),900.); L=land[np.ix_(c,c)]; K=lake[np.ix_(c,c)]
    from PIL import Image as I
    A=I.open(f'{OUT}/x/{x0//S0}_{z0//S0}.webp').convert('RGB') if os.path.exists(f'{OUT}/x/{x0//S0}_{z0//S0}.webp') else None
    if A is not None:
        q=np.asarray(A).astype('f4'); f=q.shape[0]/S0; u=np.clip(((x0+v)-(x0//S0)*S0)*f-.5,0,q.shape[1]-1); w_=np.clip(((z0+v)-(z0//S0)*S0)*f-.5,0,q.shape[0]-1); uu,ww=np.meshgrid(u,w_); sand=ni.map_coordinates(q[...,1],[ww,uu],order=1)/255; rock=ni.map_coordinates(q[...,2],[ww,uu],order=1)/255
    else: sand=rock=np.zeros_like(h)
    r=np.random.default_rng((i+500)*7919+j+500); rough=ni.gaussian_filter(r.normal(size=h.shape),.7)*2.2+ni.gaussian_filter(r.normal(size=h.shape),2)*5
    cliff=np.maximum(h,1.2+2.2*sm(0,30,s))*sm(-2,16,s)+rough*rock*sm(0,14,s)*sm(90,40,s)*.8; beach=np.minimum(np.maximum(h,.4),.25+s*.055); b=sand*sm(130,70,s)
    h=np.where(L>0,np.maximum(cliff*(1-b)+beach*b,.25),0); _lh=lakeh(x0,z0,129,8.); h=np.where((K>0)&(L>0),np.where(_lh>=0,_lh,dem(gx,gz).clip(0)),h); q_=ni.maximum_filter(_lh,5); h=np.where((K<1)&(L>0)&(q_>=0)&(q_<7),np.maximum(h,q_+.15),h)
    open(f'{OUT}/f/{i}_{j}.bin','wb').write(gzip.compress(np.diff(np.r_[0,(h*10).round().astype('i4').ravel()]).astype('i2').tobytes(),9))
    out=[]
    for n in BY.get((i,j),[]):
        k,lv,ht,nm,p=B[n]; q=rect(p)
        if not q: continue
        q,rr,c=q
        try: l=float(lv)
        except: l=0
        try: H=float(str(ht).replace('m',''))
        except: H=0
        simple=q.area/rr.area>.78; pts=c if simple else [tuple(t) for t in q.simplify(.7).exterior.coords[:-1]]
        if len(pts)>24: pts=[tuple(t) for t in q.simplify(2).exterior.coords[:-1]][:40]
        hh=H or (l*3 if l else (3 if q.area<170 else 4.2 if q.area<420 else 6)); code={'church':3,'hotel':2,'apartments':2,'industrial':1,'warehouse':1,'retail':1,'commercial':1}.get(k,0)
        out.append([code,round(hh*10)]+[round(t*10) for a_ in pts for t in(a_[0]-x0,a_[1]-z0)])
    if out: open(f'{OUT}/o/{i}_{j}.bin','wb').write(gzip.compress(json.dumps(out,separators=(',',':')).encode(),9))
    return f'{i}_{j}',len(out)
def fineset():
    s=np.load('out/sdf32.npy'); L=np.load('out/loop.npy')[:,:2][::3]; o=[]
    for j in range(-64,56):
        for i in range(-80,84):
            x,z=i*S1,j*S1; a=s[(z+65536)//32:(z+65536)//32+32,(x+81920)//32:(x+81920)//32+32]; d=np.hypot(*(L-[x+512,z+512]).T).min()
            if a.size and d<2600 and a.max()>-60 and a.min()<900: o.append((i,j))
            elif a.size and d<1500 and z<-32000: o.append((i,j))
    return o
def far():
    st=512; x0,z0=HZ0; wN,hN=429,281; gx,gz=np.meshgrid(x0+np.arange(wN)*st,z0+np.arange(hN)*st); land=rf.rasterize([(p,1) for p in LAND],out_shape=(2240,3424),transform=Affine(64,0,x0,0,64,z0),dtype='uint8')
    D=np.load('out/h64.npy'); land[:, :(-81920-x0)//64]=(D[:, :(-81920-x0)//64]>1.5); land[2240-3:]=0; land[:(-65536-z0)//64]=1; land[:(-65536-z0)//64,:(-81920-x0)//64]=(D[:(-65536-z0)//64,:(-81920-x0)//64]>1.5); 
    h=ni.gaussian_filter(D,1.2)*0+D; h=ni.maximum_filter(h,3)*.5+h*.5; ii=np.minimum((gz-z0)//64,2239).astype(int),np.minimum((gx-x0)//64,3423).astype(int); h=np.where(land[ii]>0,np.maximum(h[ii],1),0); HZl=np.load('out/hz64.npy',mmap_mode='r'); hz=[np.clip(HZl[q][ii]*255,0,255).round().astype('i4') for q in range(3)]
    d8=lambda a:np.diff(np.r_[0,a.ravel()]).astype('u1').tobytes(); open(OUT+'/far.bin','wb').write(gzip.compress(np.diff(np.r_[0,(h*10).round().astype('i4').ravel()]).astype('i2').tobytes()+b''.join(d8(q) for q in hz),9))
    W,H=3424,2240; r=np.concatenate([s2(x0,z0+k*64,W,320,64) for k in range(0,H,320)]); bad=np.isnan(r[...,0]); fill=np.where(land[...,None]>0,np.nanmedian(r[(land>0)&~bad],0),np.nanmedian(r[(land<1)&~bad],0)); r=np.where(bad[...,None],fill,r); nir=r[...,3]
    wt=np.maximum(r[...,:3]-np.minimum(nir,.06)[...,None]*np.array([.93,.93,.90]),.0012)*np.array([4.6,4.8,5.0]); wt=np.minimum(ni.gaussian_filter(wt,(2,2,0)),.45); c=np.where(land[...,None]>0,look(r),wt); Image.fromarray((lin2srgb(c)*255+.5).clip(0,255).astype('u1')).save(OUT+'/far.webp',quality=78,method=6)
    sd=(ni.distance_transform_edt(land)-ni.distance_transform_edt(1-land))*64; a=np.stack([np.clip(128+sd/2,0,255),np.where(land>0,60,255),np.where(land>0,40,0)],-1).astype('u1'); Image.fromarray(a).save(OUT+'/farx.webp',lossless=True,method=6)
    return dict(w=wN,h=hN,step=st,x0=x0,z0=z0)
if __name__=='__main__':
    for q in 'fo': os.makedirs(f'{OUT}/{q}',exist_ok=True)
    F=fineset(); print('fine',len(F)); dem([0],[0])
    with Pool(9) as p: fr=p.apply_async(far); R=p.map(fine,F,chunksize=8); FI=fr.get()
    ls=lambda q:sorted(f.split('.')[0] for f in os.listdir(f'{OUT}/{q}') if f[0]!='.')
    json.dump(dict(origin=[E0,N0],far=FI,c=ls('c'),h=ls('h'),f=ls('f'),o=ls('o'),g=ls('g'),b=[]),open(OUT+'/index.json','w'),separators=(',',':')); print('buildings',sum(r[1] for r in R))
