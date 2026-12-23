"""Raw scans for nature.py. python nature_fetch.py get RAW_DIR id.. : 1k glTF and alpha maps from Poly Haven; python nature_fetch.py serve RAW_DIR : files with ranges and CORS on 127.0.0.1:8791 for nature_bake.html."""
import http.server, json, os, sys, urllib.request
R = os.path.realpath(sys.argv[2]); UA = {'User-Agent': 'texture-browser'}
def get(u, f=None):
    b = urllib.request.urlopen(urllib.request.Request(u, headers=UA), timeout=120).read()
    if f is None: return b
    f = os.path.realpath(f); assert f.startswith(R + '/'); os.makedirs(os.path.dirname(f), exist_ok=True); open(f, 'wb').write(b)
if sys.argv[1] == 'get':
    for i in sys.argv[3:]:
        d = json.loads(get('https://api.polyhaven.com/files/' + i)); g = d['gltf']['1k']['gltf']; get(g['url'], f'{R}/{i}/{i}.gltf')
        for k, v in g['include'].items(): get(v['url'], f'{R}/{i}/{k}')
        for k in d:
            if 'alpha' in k.lower(): e = 'png' if 'png' in d[k]['1k'] else 'jpg'; get(d[k]['1k'][e]['url'], f'{R}/{i}/{k}.{e}')
        print(i)
class H(http.server.BaseHTTPRequestHandler):
    protocol_version='HTTP/1.1'
    def log_message(s,*a): pass
    def do_GET(s):
        p=os.path.realpath(R+'/'+s.path.split('?')[0].lstrip('/'))
        if not p.startswith(R+'/') or not os.path.isfile(p): s.send_response(404); s.send_header('Content-Length','0'); s.end_headers(); return
        n=os.path.getsize(p); a,b=0,n; r=s.headers.get('Range')
        if r: q=r.split('=')[1].split('-'); a=int(q[0]); b=int(q[1])+1 if q[1] else n
        s.send_response(206 if r else 200); s.send_header('Access-Control-Allow-Origin','*'); s.send_header('Content-Length',str(b-a))
        if r: s.send_header('Content-Range',f'bytes {a}-{b-1}/{n}')
        s.end_headers()
        with open(p,'rb') as f:
            f.seek(a); k=b-a
            while k>0: c=f.read(min(k,1<<20)); s.wfile.write(c); k-=len(c)
    def do_OPTIONS(s): s.send_response(204); s.send_header('Access-Control-Allow-Origin','*'); s.send_header('Access-Control-Allow-Headers','*'); s.send_header('Content-Length','0'); s.end_headers()
if sys.argv[1] == 'serve': http.server.ThreadingHTTPServer(('127.0.0.1',8791),H).serve_forever()
