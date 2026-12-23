"""Frame cost with everything loaded: python3 tools/bench.py QUALITY KM [KM ...]   (one browser; a pixel is read back each frame so that the graphics card counts)"""
import subprocess,sys,os
J="""js:(()=>{const g=game.view.gl,b=new Uint8Array(4),T=[];game.step(3);for(let i=0;i<120;i++){const a=performance.now();game.frame(1/60);g.readPixels(0,0,1,1,g.RGBA,g.UNSIGNED_BYTE,b);T.push(performance.now()-a)}T.sort((a,b)=>a-b);const s=game.view.stats;return 'BENCH median '+T[60].toFixed(1)+' p95 '+T[114].toFixed(1)+' max '+T[119].toFixed(1)+' ms, calls '+s.calls+', tris '+Math.round(s.tris/1000)+'k'})()"""
q=sys.argv[1]; here=os.path.dirname(os.path.abspath(__file__))
for km in sys.argv[2:]:
    o=subprocess.run([sys.executable,here+'/shot.py',f'http://localhost:8777/docs/index.html?dev&q={q}&s={km}&look=-75,-14&wait=5000','--size','1920x1080','until:window.ready','wait:1.5',J],capture_output=True,text=True,timeout=80).stdout
    print(f'q{q} km {km}:',next((l for l in o.splitlines() if 'BENCH' in l),o[-600:]))
    for l in o.splitlines():
        if 'rror' in l or 'EXCEPTION' in l or 'stopped' in l: print('   ',l[:300])
