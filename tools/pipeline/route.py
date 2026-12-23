import sys,json; sys.path.insert(0,'pipe'); from common import *
from scipy import ndimage as ni
from scipy.interpolate import splprep,splev
s=np.load('out/sdf32.npy'); X0,Z0,r=-81920,-65536,32
g=ni.gaussian_filter(s,10); gz,gx=np.gradient(g)
def S(p,a=g): return ni.map_coordinates(a,[(p[:,1]-Z0)/r-.5,(p[:,0]-X0)/r-.5],order=1,mode='nearest')
# lat, lon, pull towards the shoreline offset (0 = fly exactly here)
WP=[(-33.9806,18.8219,0),(-34.02,18.823,0),(-34.065,18.822,0),(-34.105,18.815,.3),(-34.135,18.835,1),(-34.160,18.853,1),(-34.180,18.832,1),(-34.205,18.822,1),(-34.243,18.846,1),(-34.275,18.830,1),(-34.300,18.808,1),(-34.330,18.805,1),(-34.349,18.815,1),(-34.372,18.805,1),(-34.391,18.822,1),(-34.383,18.86,1),(-34.378,18.893,1),(-34.366,18.93,1),(-34.350,18.99,1),(-34.345,19.03,1),(-34.360,19.08,1),(-34.372,19.105,1),(-34.392,19.114,1),(-34.415,19.14,1),(-34.424,19.18,1),(-34.437,19.222,1),(-34.424,19.246,1),(-34.413,19.275,1),(-34.425,19.32,1),(-34.47,19.352,1),(-34.52,19.365,1),(-34.558,19.350,1),(-34.585,19.338,1),(-34.605,19.31,1),(-34.632,19.285,1),(-34.645,19.31,.6),(-34.665,19.38,0),(-34.6775,19.418,0),(-34.678,19.45,0),(-34.670,19.50,1),(-34.70,19.55,1),(-34.735,19.60,1),(-34.785,19.63,1),(-34.79,19.68,1),(-34.765,19.78,1),(-34.80,19.90,1),(-34.822,19.955,1),(-34.832,19.985,1),(-34.836,20.005,1),(-34.825,20.04,1),(-34.80,20.055,1),(-34.76,20.075,1),(-34.72,20.12,1),(-34.69,20.19,1),(-34.672,20.236,1),(-34.650,20.255,.7)]
def path(off,wps,pins=()):
    pins=[(np.array(w(a_,b_)),r_) for a_,b_,r_ in pins]
    P=np.array([w(a,b) for a,b,_ in wps]); k=np.array([c for *_,c in wps]); t=np.r_[0,np.cumsum(np.hypot(*np.diff(P,axis=0).T))]
    tt=np.arange(0,t[-1],100.); p=np.stack([np.interp(tt,t,P[:,0]),np.interp(tt,t,P[:,1])],1); kk=np.interp(tt,t,k); 
    for it in range(260):
        d=S(p); G=np.stack([S(p,gx),S(p,gz)],1); G/=np.linalg.norm(G,axis=1)[:,None]+1e-6
        e=np.clip(off-d,-150,150); p=p+G*(e*kk*.25)[:,None]
        for q,r_ in pins:
            dd=np.hypot(*(p-q).T); wt=np.exp(-(dd/r_)**2); wt/=max(wt.max(),1e-6); near=p[dd.argmin()]; p=p+wt[:,None]*(q-near)*.5
        sg=2.2 if it<230 else 3.2; e0=p[0].copy();e1=p[-1].copy(); p=ni.gaussian_filter1d(p,sg,axis=0,mode='nearest'); p[0]=e0;p[-1]=e1
        l=np.r_[0,np.cumsum(np.hypot(*np.diff(p,axis=0).T))]; n=np.linspace(0,l[-1],int(round(l[-1]/100))+1); kk=np.interp(n,l,kk); p=np.stack([np.interp(n,l,p[:,0]),np.interp(n,l,p[:,1])],1)
    return p
a=path(130,WP,[(-34.6345,19.2945,1500),(-34.6785,19.4165,2200)]); wb=[(la,lo,c) for la,lo,c in WP]; b=path(-720,wb,[(-34.6405,19.2885,1500),(-34.6950,19.4090,2600)])
def info(p,n):
    h=np.unwrap(np.arctan2(*np.diff(p,axis=0).T)); c=np.abs(ni.gaussian_filter1d(np.diff(h),2))/100; print(n,len(p)/10,'km  min radius',1/c.max(),'offshore pct',np.percentile(S(p,s),[5,25,50,75,95]).round())
info(a,'out');info(b,'back'); np.save('out/routeA.npy',a);np.save('out/routeB.npy',b)

sys.path.insert(0,'pipe'); from demlib import dem
# one closed loop: out, a wide right-hand turn over the Arniston dunes and the bay, and home further from the shore
def bez(p0,d0,p1,d1,k):
    a=p0+d0*k; b_=p1-d1*k; t=np.linspace(0,1,60)[:,None]; return (1-t)**3*p0+3*(1-t)**2*t*a+3*(1-t)*t*t*b_+t**3*p1
rb=b[::-1]; d0=a[-1]-a[-6]; d0/=np.linalg.norm(d0); d1=rb[25]-rb[20]; d1/=np.linalg.norm(d1); rb=rb[22:]
R=np.array([-d0[1],d0[0]]); q=a[-1]; rb=rb[8:]  # R: right of travel (z runs south)
from scipy.interpolate import CubicSpline
pts=np.array([a[-12],a[-6],q,q+d0*900-R*330,q+d0*1900-R*250,q+d0*2700+R*450,q+d0*2600+R*1450,q+d0*1700+R*2000,q+d0*700+R*1750,rb[0],rb[6],rb[12]]); tl=np.r_[0,np.cumsum(np.hypot(*np.diff(pts,axis=0).T))]
turn=CubicSpline(tl,pts)(np.linspace(tl[2],tl[9],100)); turn=turn; L=np.concatenate([a,turn[1:-1],rb]); l=np.r_[0,np.cumsum(np.hypot(*np.diff(L,axis=0).T))]; n=np.linspace(0,l[-1],int(l[-1]//100)+1); L=np.stack([np.interp(n,l,L[:,0]),np.interp(n,l,L[:,1])],1)
iA=int(l[len(a)-1]//100); iB=int(l[len(a)+97]//100); info(L,'loop'); 
k=np.arange(len(L)); D=dem(L[:,0],L[:,1]); hi=np.max([dem(L[:,0]+math.cos(q)*r_,L[:,1]+math.sin(q)*r_) for q in np.linspace(0,6.283,13)[:-1] for r_ in(120,260,420)],axis=0)
base=165+45*np.sin(k/61.)+25*np.sin(k/23.+1); hi=np.minimum(hi,D+260); alt=np.maximum(base,np.minimum(np.maximum(hi+60,D+130),hi+90)); alt=ni.maximum_filter1d(alt,9); alt=ni.gaussian_filter1d(alt,14)
rw=[D[0],D[-1]]; up=np.interp(k,[0,6,14,40,70],[0,0,18,110,190]); down=np.interp(len(L)-1-k,[0,6,20,60,90],[0,0,22,110,190]); alt=np.minimum(alt,np.minimum(np.where(k<90,D[0]+up,9e9),np.where(k>len(L)-110,D[-1]+down,9e9))); alt=np.maximum(ni.gaussian_filter1d(alt,3),0); alt[:6]=D[0];alt[-6:]=D[-1]
print('clear min',(alt-D)[40:-60].min(),'alt',np.percentile(alt,[5,50,95]),'len',len(L)/10,'turn',iA,iB)
np.save('out/loop.npy',np.c_[L,alt]); json.dump(dict(step=100,turn=[iA,iB],p=[[round(float(x),1),round(float(z),1),round(float(h),1)] for (x,z),h in zip(L,alt)]),open(OUT+'/route.json','w'),separators=(',',':'))
from PIL import Image,ImageDraw
im=Image.fromarray(np.where(s>0,np.clip(150+s/80,150,230),np.clip(90+s/200,30,90)).astype('u1')[::2,::2]).convert('RGB'); DR=ImageDraw.Draw(im); f=lambda p:[((x-X0)/64,(z-Z0)/64) for x,z in p]
DR.line(f(L),fill=(255,60,0),width=2); im=im.resize((1312,960)); im.save('shots/route.png'); print(im.size)
