# Last step for the route: both ends lie exactly on the centreline of the real runway at Stellenbosch (OSM w111996490)
import json,sys,os,gzip,numpy as np
from pyproj import Transformer
F=sys.argv[1]; r=json.load(open(F)); P=np.array(r['p'],float); T=Transformer.from_crs(4326,32734,always_xy=True)
w=lambda a,o:(lambda e,n:np.array([e-360000,6190000-n]))(*T.transform(o,a))
A,B=w(-33.97697,18.82068),w(-33.98437,18.82356); d=(B-A)/np.linalg.norm(B-A); S=A+d*45
def bend(Q):  # from the northern threshold, straight, then a gentle curve onto the coast line
    k=60; roll=[S+d*100*i for i in range(16)]; a,b=roll[-1],Q[k,:2]; tb=Q[k+1,:2]-Q[k-1,:2]; tb/=np.linalg.norm(tb); L=np.linalg.norm(b-a); t=np.linspace(0,1,200)[1:,None]
    h=(2*t**3-3*t**2+1)*a+(t**3-2*t**2+t)*d*L+(-2*t**3+3*t**2)*b+(t**3-t**2)*tb*L; line=np.vstack([roll,h,Q[k+1:k+40,:2]]); s=np.r_[0,np.cumsum(np.hypot(*np.diff(line,axis=0).T))]; n=int(round(s[-1]/100)); q=np.linspace(0,s[-1],n+1)
    xy=np.c_[np.interp(q,s,line[:,0]),np.interp(q,s,line[:,1])]; z=np.interp(q/s[-1],np.linspace(0,1,k+40),Q[:k+40,2]); return np.vstack([np.c_[xy,z],Q[k+40:]])
D=os.path.join(os.path.dirname(os.path.abspath(F)),'f') if len(sys.argv)<3 else sys.argv[2]; H={}
def ground(x,z): # the same 8 m heights the game draws
    i,j=int(x//1024),int(z//1024); k=(i,j)
    if k not in H: H[k]=np.cumsum(np.frombuffer(gzip.open(f'{D}/{i}_{j}.bin').read(),'<i2').astype('i4')).reshape(129,129)/10
    u,v=(x-i*1024)/8,(z-j*1024)/8; a,b=int(u),int(v); u-=a; v-=b; h=H[k]; return (h[b,a]*(1-u)+h[b,a+1]*u)*(1-v)+(h[b+1,a]*(1-u)+h[b+1,a+1]*u)*v
def lift(Q): # wheels on the strip for 600 m, then a climb of seven in a hundred until the planned line is reached
    n=36; g=np.array([ground(*q[:2]) for q in Q[:n]]); s=np.arange(n)*100.; y=g+1.8; k=6; c=np.minimum(y[k]+np.maximum(0,s-600)*.07,Q[n,2]); Q=Q.copy(); Q[:n,2]=np.where(s<=600,y,np.maximum(np.maximum(c,g+1.8+np.minimum((s-600)*.05,60)),np.where(s>1500,np.minimum(Q[:n,2],Q[n,2]),0))); print(np.round(np.c_[s,g,Q[:n,2]][:20],1).tolist()); return Q
n0=len(P); P=bend(P); m=len(P)-n0; P=bend(P[::-1])[::-1]; P=lift(P); P=lift(P[::-1])[::-1]; 
from scipy.ndimage import gaussian_filter1d
y=P[:,2].copy(); q=gaussian_filter1d(y,3.); a=np.clip((np.arange(len(y))-7)/5,0,1); a=np.minimum(a,a[::-1])*(np.minimum(np.arange(len(y)),np.arange(len(y))[::-1])<70); P[:,2]=y*(1-a)+q*a; r['turn']=[t+m for t in r['turn']]; r['p']=[[round(float(v),1) for v in p] for p in P]
json.dump(r,open(F,'w'),separators=(',',':')); print(n0,len(P),r['turn'],P[0],P[-1])
