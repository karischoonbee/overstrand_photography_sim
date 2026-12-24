"""An automatic photographer: python3 tools/tour.py OUTDIR QUALITY LEG ID[,ID...]   LEG: out | back. Flies past each subject in the real game, frames it with the long lens and takes pictures."""
import subprocess,sys,os,json,base64,time
J=r"""js:await (async()=>{const G=game,F=G.flight,P=G.player,out={},ids=IDS,back=BACK,nap=ms=>new Promise(r=>setTimeout(r,ms));G.actions.start();await nap(900);P.setEnabled(true);
for(const id of ids){try{const L=G.items.filter(i=>i.id===id);if(!L.length){out[id]={err:'no item'};continue}
 const c=L.map(i=>{const p=i.center,f=F.nearest(p.x,p.z,back?F.TURN+3000:1500,back?F.LEN-1500:F.TURN);return[i,f]}).sort((a,b)=>a[1].d-b[1].d);let best=null,tries=0;
 for(const[it,f]of c.slice(0,3)){if(best&&best.stars>=3)break;const s0=id==='gripen'?F.TURN+16300:f.s-420;F.set(Math.max(s0,1300));G.pilot.jumped();P.raise(false);G.step(.3);await G.terrain.settle(3500);for(let k=0;k<5;k++){G.step(.7);await nap(90)}
  const T0=performance.now();for(let k=0;k<44&&performance.now()-T0<11000;k++){if(!P.raised&&it.dist<2600){P.raise(true,it.center)}
   if(P.raised){const q=it.points(),a=q[0];let x=0,y=0,z=0;for(const p of q){x+=p.x;y+=p.y;z+=p.z}P.aim.set(x/q.length,y/q.length,z/q.length);P.want=Math.max(150,Math.min(1200,.5*24*it.dist/Math.max(.4,IDZ(it))))}
   G.step(.5);await nap(25);const u=G.photo.subject;if(P.raised&&u&&u.id===id&&(it.visible??1)>.3&&(it.special||k>26||!S(id))&&k%2===0&&tries<9){tries++;const o=G.photos[id]?.score||0;delete G.photos[id];await P.onShutter(false);await nap(230);const r=G.photos[id];if(r&&(!best||r.score>best.score))best={...r,url:G.view.capture(960,640),title:it.title,d:Math.round(it.dist),mm:Math.round(P.mm),k};if(best&&best.stars>=4)break}
  }if(!best)best=null;if(!best)out[id]={err:'no picture',d:Math.round(it.dist),vis:it.visible,sub:G.photo.subject?.id,state:G.photo.state,url:G.view.capture(960,640)}}
 if(best)out[id]=best}catch(e){out[id]={err:String(e.stack||e).slice(0,300)}}}return JSON.stringify(out)})()"""
od,q,leg,ids=sys.argv[1:5]; ids=ids.split(','); here=os.path.dirname(os.path.abspath(__file__)); os.makedirs(od,exist_ok=True)
sub=open(here+'/../docs/js/subjects.js').read(); import re
size={m[0]:float(m[1]) for m in re.findall(r"id: '(\w+)'.*?size: ([\d.]+)",sub)}; spec=[m for m in re.findall(r"id: '(\w+)'.*special:",sub)]
j=J.replace('IDS',json.dumps(ids)).replace('BACK','true' if leg=='back' else 'false').replace('IDZ(it)','('+json.dumps(size)+'[it.id]||it.size)').replace('S(id)',json.dumps(spec)+'.includes(id)')
o=subprocess.run([sys.executable,here+'/shot.py',f'http://localhost:8777/docs/index.html?still&q={q}','--size','1200x800','until:window.ready',j],capture_output=True,text=True,timeout=280).stdout
for l in o.splitlines():
    if not l.startswith('console.info') and ('rror' in l or 'EXC' in l or 'stopped' in l) and '404' not in l and not l.startswith('=>'): print('  !',l[:260])
L=[l for l in o.splitlines() if l.startswith('=>') and len(l)>50]
if not L: print(o[-1500:]); sys.exit(1)
r=json.loads(L[-1][3:]); r=json.loads(r) if isinstance(r,str) else r
for k,v in r.items():
    u=v.pop('url',None)
    if u: open(f'{od}/{k}.jpg','wb').write(base64.b64decode(u.split(',')[1]))
    print(k,{a:b for a,b in v.items() if a not in('hour','place')})
