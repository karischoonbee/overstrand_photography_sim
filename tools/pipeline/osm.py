# Pull what the game needs from the South Africa extract, projected to UTM 34S minus the game origin.
import osmium,pickle,sys
from pyproj import Transformer
T=Transformer.from_crs(4326,32734,always_xy=True); E0,N0=360000,6190000
B=(18.65,-34.92,20.42,-33.88)
KEEP_W=('coastline',)
out=dict(coast=[],build=[],water=[],road=[],land=[],pier=[],poi=[],park=[])
def xy(nodes):
    lo=[n.lon for n in nodes]; la=[n.lat for n in nodes]; X,Y=T.transform(lo,la); return [(round(a-E0,2),round(N0-b,2)) for a,b in zip(X,Y)]
def inb(n): return B[0]<n.lon<B[2] and B[1]<n.lat<B[3]
class H(osmium.SimpleHandler):
    def way(s,w):
        t=w.tags
        try:
            if not inb(w.nodes[0]) and not inb(w.nodes[-1]): return
            if t.get('natural')=='coastline': out['coast'].append(xy(w.nodes))
            elif 'highway' in t: out['road'].append((t['highway'],t.get('surface',''),t.get('name',''),t.get('bridge',''),xy(w.nodes)))
            elif t.get('man_made') in('pier','breakwater','groyne') : out['pier'].append((t['man_made'],xy(w.nodes)))
            elif 'aeroway' in t: out['pier'].append((t['aeroway'],xy(w.nodes)))
        except osmium.InvalidLocationError: pass
    def node(s,n):
        t=n.tags
        if len(t) and B[0]<n.location.lon<B[2] and B[1]<n.location.lat<B[3]:
            d=dict(t)
            if any(k in d for k in('name','natural','man_made','historic','tourism','seamark:type')):
                x,y=T.transform(n.location.lon,n.location.lat); out['poi'].append((round(x-E0,1),round(N0-y,1),d))
    def area(s,a):
        t=a.tags
        try:
            r=[xy(o) for o in a.outer_rings() if inb(o[0])]
            if not r: return
            holes=[xy(i) for o in a.outer_rings() for i in a.inner_rings(o)]
        except osmium.InvalidLocationError: return
        if 'building' in t: out['build'].append((t['building'],t.get('building:levels',''),t.get('height',''),t.get('name',''),r[0]))
        elif t.get('natural') in('water','wetland') or t.get('landuse')=='reservoir' or 'waterway' in t: out['water'].append((t.get('natural','')+'/'+t.get('water','')+'/'+t.get('waterway',''),t.get('name',''),r,holes))
        elif any(k in t for k in('natural','landuse','leisure')) : out['land'].append((t.get('natural') or t.get('landuse') or t.get('leisure'),t.get('name',''),r,holes))
        elif 'man_made' in t or 'aeroway' in t: out['land'].append((t.get('man_made') or t.get('aeroway'),t.get('name',''),r,holes))
H().apply_file(sys.argv[1],locations=True,idx='flex_mem')
pickle.dump(out,open('out/osm.pkl','wb')); print({k:len(v) for k,v in out.items()})
