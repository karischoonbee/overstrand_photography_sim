"""Headless Chrome driver (stdlib only).
python tools/shot.py URL [--size 1280x720] [--gpu|--soft] step step ...
steps:  wait:SECONDS | js:EXPR (awaited, result printed) | until:EXPR (poll truthy, max 30s; stops at once after an uncaught exception) | shot:FILE.png
Console errors/exceptions are printed. Each run uses its own private browser + port."""
import sys,subprocess,tempfile,socket,json,base64,os,time,struct,urllib.request,shutil
if hasattr(sys.stdout,'reconfigure'): sys.stdout.reconfigure(encoding='utf-8',errors='replace')
C=os.environ.get("BROWSER_BIN") or next(p for p in ["/Applications/Google Chrome.app/Contents/MacOS/Google Chrome","/Applications/Brave Browser.app/Contents/MacOS/Brave Browser","/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge"] if os.path.exists(p))
a=sys.argv[1:]; size='1280x720'; LOW='--low' in a   # --low: integrated GPU
if LOW: a.remove('--low')
if '--size' in a: i=a.index('--size'); size=a[i+1]; del a[i:i+2]
DPR=1
if '--dpr' in a: i=a.index('--dpr'); DPR=float(a[i+1]); del a[i:i+2]
TOUCH='--touch' in a   # --touch: a touch screen with an Android user agent
if TOUCH: a.remove('--touch')
url=a.pop(0); W,H=map(int,size.split('x'))
s=socket.socket(); s.bind(('127.0.0.1',0)); port=s.getsockname()[1]; s.close()
prof=tempfile.mkdtemp(prefix='shot')
p=subprocess.Popen([C,'--headless=new',f'--remote-debugging-port={port}',f'--user-data-dir={prof}','--no-first-run','--mute-audio','--hide-scrollbars','--autoplay-policy=no-user-gesture-required','--ignore-gpu-blocklist','--use-angle=metal','--force_low_power_gpu' if LOW else '--force_high_performance_gpu',f'--window-size={W},{H}','about:blank'],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
class WS:
    def __init__(s,u):
        h,path=u[5:].split('/',1); host,pt=h.split(':'); s.s=socket.create_connection((host,int(pt)),timeout=120)
        s.s.sendall(f'GET /{path} HTTP/1.1\r\nHost: {h}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: {base64.b64encode(os.urandom(16)).decode()}\r\nSec-WebSocket-Version: 13\r\n\r\n'.encode())
        b=b''
        while b'\r\n\r\n' not in b: b+=s.s.recv(1)
        s.id=0
    def rd(s,n):
        b=bytearray()
        while len(b)<n:
            c=s.s.recv(min(1<<20,n-len(b)))
            if not c: raise EOFError
            b+=c
        return bytes(b)
    def recv(s):
        o=b''
        while 1:
            h=s.rd(2); n=h[1]&127
            if n==126:n=struct.unpack('>H',s.rd(2))[0]
            elif n==127:n=struct.unpack('>Q',s.rd(8))[0]
            d=s.rd(n)
            if h[0]&15 in(0,1): o+=d
            if h[0]&128 and h[0]&15 in(0,1): return json.loads(o)
    def send(s,m):
        d=json.dumps(m).encode(); n=len(d); k=os.urandom(4)
        h=b'\x81'+(bytes([128|n]) if n<126 else bytes([254])+struct.pack('>H',n) if n<65536 else bytes([255])+struct.pack('>Q',n))
        s.s.sendall(h+k+bytes(c^k[i&3] for i,c in enumerate(d)))
    def call(s,m,**pr):
        s.id+=1; i=s.id; s.send({'id':i,'method':m,'params':pr})
        while 1:
            r=s.recv()
            if r.get('id')==i: return r.get('result',r)
            ev(r)
FAIL=[]
def ev(r):
    m=r.get('method'); q=r.get('params',{})
    if m=='Runtime.exceptionThrown':
        e=q['exceptionDetails']; FAIL.append(1); print('EXCEPTION',(e.get('exception',{}).get('description') or e['text'])[:1500],e.get('url'),e.get('lineNumber'))
    if m=='Runtime.consoleAPICalled': print('console.'+q['type'],' '.join(str(x.get('value',x.get('description')))for x in q['args'])[:1500])
    if m=='Log.entryAdded' and 'favicon' not in str(q['entry'].get('url')) and q['entry']['level']=='error': print('LOG',q['entry']['text'][:300],q['entry'].get('url'))
try:
    for _ in range(100):
        try: t=[x for x in json.load(urllib.request.urlopen(f'http://127.0.0.1:{port}/json')) if x['type']=='page']; break
        except Exception: time.sleep(.15)
    w=WS(t[0]['webSocketDebuggerUrl'])
    w.call('Runtime.enable');w.call('Log.enable');w.call('Page.enable')
    w.call('Emulation.setDeviceMetricsOverride',width=W,height=H,deviceScaleFactor=DPR,mobile=TOUCH)
    if TOUCH: w.call('Emulation.setTouchEmulationEnabled',enabled=True,maxTouchPoints=5); w.call('Emulation.setEmitTouchEventsForMouse',enabled=False); w.call('Emulation.setUserAgentOverride',userAgent='Mozilla/5.0 (Linux; Android 14; SM-X710) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',platform='Linux armv8l')
    w.call('Page.navigate',url=url); time.sleep(.4)
    def js(e):
        r=w.call('Runtime.evaluate',expression=e,awaitPromise=True,returnByValue=True,replMode=True)
        if 'exceptionDetails' in r: x=r['exceptionDetails']; return 'ERR '+str(x.get('exception',{}).get('description',x['text']))[:800]
        return r.get('result',{}).get('value')
    for st in a:
        k,_,v=st.partition(':')
        if k=='wait':
            e=time.time()+float(v)
            while time.time()<e: w.call('Runtime.evaluate',expression='1'); time.sleep(.1)
        elif k=='js': print('=>',json.dumps(js(v),ensure_ascii=False))
        elif k=='prof':   # prof:EXPR  runs it under the CPU profiler, prints self time by function
            w.call('Profiler.enable'); w.call('Profiler.setSamplingInterval',interval=500); w.call('Profiler.start'); print('=>',js(v)); pr=w.call('Profiler.stop')['profile']
            n={x['id']:x for x in pr['nodes']}; T={}
            for i,dt in zip(pr['samples'],pr['timeDeltas']):
                f=n[i]['callFrame']; key=f"{f['functionName'] or '(anon)'} {f['url'].split('/')[-1]}:{f['lineNumber']+1}"; T[key]=T.get(key,0)+dt
            for a_,b_ in sorted(T.items(),key=lambda x:-x[1])[:14]: print(f'{b_/1000:8.0f} ms  {a_}')
        elif k=='until':
            for _ in range(150):
                r=js(v)
                if r and not str(r).startswith('ERR'): break
                if FAIL: print('STOPPED: page threw'); sys.exit(1)
                time.sleep(.2)
            else: print('TIMEOUT',v,r)
        elif k=='sh': subprocess.run(v,shell=True)
        elif k=='save': f,_,e=v.partition('|'); d=js(e); open(f,'wb').write(base64.b64decode(d.split(',',1)[1])); print('saved',f)
        elif k in('tap','drag'):   # tap:X,Y  |  drag:X0,Y0,X1,Y1,HOLD_SECONDS   real touch events
            q=[float(x) for x in v.split(',')]; P=lambda x,y:[{'x':x,'y':y,'id':1}]
            w.call('Input.dispatchTouchEvent',type='touchStart',touchPoints=P(q[0],q[1]))
            if k=='drag':
                for i in range(1,9): w.call('Input.dispatchTouchEvent',type='touchMove',touchPoints=P(q[0]+(q[2]-q[0])*i/8,q[1]+(q[3]-q[1])*i/8)); time.sleep(.02)
                time.sleep(q[4])
            w.call('Input.dispatchTouchEvent',type='touchEnd',touchPoints=[])
        elif k=='shot':
            r=w.call('Page.captureScreenshot',format='png'); open(v,'wb').write(base64.b64decode(r['data'])); print('saved',v)
        else: print('bad step',st)
finally:
    p.kill(); p.wait(); time.sleep(.3); shutil.rmtree(prof,ignore_errors=True)
