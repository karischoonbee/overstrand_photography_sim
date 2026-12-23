# Last step for the route: both ends lie exactly on the centreline of the real runway at Stellenbosch (OSM w111996490)
import json,sys,numpy as np
from pyproj import Transformer
F=sys.argv[1]; r=json.load(open(F)); P=np.array(r['p'],float); T=Transformer.from_crs(4326,32734,always_xy=True)
w=lambda a,o:(lambda e,n:np.array([e-360000,6190000-n]))(*T.transform(o,a))
A,B=w(-33.97697,18.82068),w(-33.98437,18.82356); d=(B-A)/np.linalg.norm(B-A); S=A+d*45
def bend(Q):  # from the northern threshold, straight, then a gentle curve onto the coast line
    k=60; roll=[S+d*100*i for i in range(16)]; a,b=roll[-1],Q[k,:2]; tb=Q[k+1,:2]-Q[k-1,:2]; tb/=np.linalg.norm(tb); L=np.linalg.norm(b-a); t=np.linspace(0,1,200)[1:,None]
    h=(2*t**3-3*t**2+1)*a+(t**3-2*t**2+t)*d*L+(-2*t**3+3*t**2)*b+(t**3-t**2)*tb*L; line=np.vstack([roll,h,Q[k+1:k+40,:2]]); s=np.r_[0,np.cumsum(np.hypot(*np.diff(line,axis=0).T))]; n=int(round(s[-1]/100)); q=np.linspace(0,s[-1],n+1)
    xy=np.c_[np.interp(q,s,line[:,0]),np.interp(q,s,line[:,1])]; z=np.interp(q/s[-1],np.linspace(0,1,k+40),Q[:k+40,2]); return np.vstack([np.c_[xy,z],Q[k+40:]])
n0=len(P); P=bend(P); m=len(P)-n0; P=bend(P[::-1])[::-1]; r['turn']=[t+m for t in r['turn']]; r['p']=[[round(float(v),1) for v in p] for p in P]
json.dump(r,open(F,'w'),separators=(',',':')); print(n0,len(P),r['turn'],P[0],P[-1])
