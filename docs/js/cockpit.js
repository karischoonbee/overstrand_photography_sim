// The aeroplane, seen from the right-hand seat, and whole from outside for the title. Drawn as a second scene with the camera at the origin.
// One buffer, one material (surface kinds in the shader, after canoe.js in Mabamba by soldierinwhite, GPL-3.0), plus glass and propeller: three draw calls.
// There are no shadow maps in here: every fragment traces the sun through the real window openings, so the patches of light slide as she turns.
import * as THREE from 'three';
import { U, NOISE_GLSL, quality, clamp, damp, smooth, noise2, rng } from './shared.js';
import { Builder, setDetail, OPEN_GLSL, station } from './cockpit/shape.js';
import { drawAtlas, KNOTS, rad, R } from './cockpit/paint.js';
import { outside, inside, glass, struts, STRUT, WING, GROUND } from './cockpit/plane.js';
import { pilot } from './cockpit/pilot.js';
import { K, P } from './cockpit/kinds.js';

export const SEAT = .28, PROP = [0, -.57, -2.19];
const COAST = [[-34.075, 18.70], [-34.10, 18.81], [-34.16, 18.865], [-34.19, 18.83], [-34.25, 18.85], [-34.30, 18.82], [-34.385, 18.83], [-34.37, 18.92], [-34.345, 19.03], [-34.37, 19.10], [-34.39, 19.13], [-34.42, 19.18], [-34.425, 19.25], [-34.41, 19.31], [-34.47, 19.355], [-34.55, 19.36], [-34.585, 19.345], [-34.63, 19.30], [-34.625, 19.37], [-34.665, 19.50], [-34.72, 19.57], [-34.78, 19.64], [-34.765, 19.79], [-34.82, 19.93], [-34.833, 20.00], [-34.80, 20.06], [-34.72, 20.11], [-34.667, 20.235], [-34.58, 20.36], [-34.50, 20.46]];
const yA = station(1.8).yc - .055, yB = station(2.92).yc - .055, F = x => x.toFixed(5); // the registration on the flanks
const defs = Object.entries(K).map(([n, v]) => `#define K_${n} ${v}`).join('\n');

const SUN = `
uniform vec3 uSunL;
${OPEN_GLSL}
float ball(vec3 p,vec3 c,float r){vec3 o=c-p;float b=dot(o,uSunL);if(b<=0.)return 1.;float d=length(o-uSunL*b);return smoothstep(r-.004-b*.03,r+.004+b*.03,d);}
float sunIn(vec3 p,float self){ // how much of the sun reaches a point inside the cabin
  vec3 L=uSunL;float v=0.;vec3 iL=1./(L+vec3(equal(L,vec3(0.)))*1e-5);
  float tx=((L.x>0.?.545:-.545)-p.x)*iL.x,ny=.581*L.y-.814*L.z,tf=ny>1e-4?((-.24-p.y)*.581-(-1.12-p.z)*.814)/ny:1e5,tr=L.y>0.?max(0.,.445-p.y)*iL.y:1e5;
  if(tx<tf&&tx<tr){vec3 q=p+L*tx;float s=.0035+tx*.010,d=-min(doorD(q.z,q.y),quartD(q.z,q.y));v=smoothstep(-s,s,d);}
  else if(tf<tr){vec3 q=p+L*tf;float s=.0035+tf*.010;v=smoothstep(-s,s,-screenD(q.x,(q.y+.24)*1.2286))*.86;}
  if(v<.004)return 0.;
  if(L.y>.001){vec3 w=p+L*(.50-p.y)*iL.y;if(p.y<.5)v*=1.-(smoothstep(-.81,-.79,w.z)*(1.-smoothstep(.48,.50,w.z))*step(abs(w.x),4.7));}
  if(p.z>-.675&&L.z<0.){float t=(-.67-p.z)*iL.z;if(abs(p.x+L.x*t)<.54)v*=smoothstep(-.012-t*.01,.004+t*.01,p.y+L.y*t+.222);}
  v*=mix(1.,ball(p,vec3(-.28,.03,.02),.10)*ball(p,vec3(-.28,-.42,.09),.17),self);
  return v*mix(1.,ball(p,vec3(.28,-.44,.11),.16),.65);}
float sunOut(vec3 p){vec3 L=uSunL;float v=1.;if(L.y>.001&&p.y<.44){float t=(.50-p.y)/L.y;vec3 w=p+L*t;v*=1.-smoothstep(-.81,-.79,w.z)*(1.-smoothstep(.48,.50,w.z))*step(abs(w.x),4.7);}
  if(abs(p.x)>.6){float t=-p.x/L.x;if(t>0.){vec3 q=p+L*t;v*=1.-smoothstep(-1.02,-.98,q.y)*(1.-smoothstep(.42,.46,q.y+max(0.,-q.z-.9)*.6))*smoothstep(-2.1,-2.,q.z)*(1.-smoothstep(2.,3.,q.z));}}return v;}
float win(vec3 p,vec3 n,vec3 c,float a){vec3 d=c-p;float r=dot(d,d);return a*max(0.,dot(n,d)/sqrt(r)*.62+.38)/(r+.30);}
float openness(vec3 p,vec3 n){return win(p,n,vec3(.54,.02,-.2),.80)+win(p,n,vec3(-.54,.02,-.2),.80)+win(p,n,vec3(0.,.10,-.87),.62)+win(p,n,vec3(0.,.05,.8),.10);}
`;

function material(shared, own, cut, soft) { // soft: so close to the eye that it is never sharp; its edges melt away
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .8, metalness: 0, side: THREE.DoubleSide });
  if (soft) { m.transparent = true; m.side = THREE.FrontSide; } if (cut) m.defines.CUT = 1; if (quality.level < 2) m.defines.LEAN = 1;
  m.onBeforeCompile = s => {
    Object.assign(s.uniforms, shared, own);
    s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>
attribute vec4 aK;attribute vec3 aPiv;uniform mat4 uPart[${P.COUNT}];uniform float uCard;varying vec3 vP,vR,vNo;varying vec2 vT;flat varying float vK;varying float vAo;`)
      .replace('#include <beginnormal_vertex>', `vec3 objectNormal=normal;vec3 aq=position-aPiv;int ip=int(aK.y+.5);float aw=aK.z;
if(aw>1.){aq=mix(aq,mat3(uPart[${P.JAW}])*aq,aw-1.);aw=1.;}if(ip>0&&aw>0.){mat4 pm=uPart[ip];aq=mix(aq,(pm*vec4(aq,1.)).xyz,aw);objectNormal=normalize(mix(normal,mat3(pm)*normal,aw));}`)
      .replace('#include <begin_vertex>', `vec3 transformed=aPiv+aq;vP=transformed;vR=position-aPiv;vNo=objectNormal;vK=aK.x;vAo=aK.w;vT=uv;if(ip==${P.CARD})vT.x+=uCard;`);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
${defs}
uniform sampler2D uAtlas;uniform vec3 uCut;varying vec3 vP,vR,vNo;varying vec2 vT;flat varying float vK;varying float vAo;float sH,sR,sM,sF,gAo,gSun;vec3 gN;
${NOISE_GLSL}${SUN}
#ifdef LEAN
#define fbm3(p) vn3(p)
#endif
float ln(float d,float w){float f=fwidth(d)+1e-6;return (1.-smoothstep(w,w+f*1.2,abs(d)))*min(1.,w*2./f+.15);}
vec3 livery(vec3 c,vec3 p){ // coral and teal, sweeping up to the tail
  float z=p.z,m=-.60+.10*smoothstep(-1.9,.2,z)+.41*smoothstep(.45,2.3,z)-.12*smoothstep(2.3,4.2,z),w=.085*(1.-.5*smoothstep(.5,2.6,z)),f=fwidth(p.y)*.8+.0008,d=p.y-m;
  float a=smoothstep(-w-f,-w+f,d)*(1.-smoothstep(w-f,w+f,d)),d2=d+w*1.62,w2=w*.34,b=smoothstep(-w2-f,-w2+f,d2)*(1.-smoothstep(w2-f,w2+f,d2));
  c=mix(c,vec3(.74,.105,.062),a);return mix(c,vec3(.012,.20,.215),b);}
`)
      .replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
int k=int(vK+.5);
// a long lens held in an open window: what comes between it and the picture is out of the way, and only leaves a soft dark edge in the corners
if(uCut.z>.001){vec2 q=vViewPosition.xy/max(vViewPosition.z,.001)/uCut.xy;q*=q;if(dot(q,q)<uCut.z)discard;}
#ifdef CUT
{vec3 q=vP;if(abs(q.x)>.40&&min(doorD(q.z,q.y),quartD(q.z,q.y))<0.)discard;float s=(q.z+1.12)*1.72;if(q.y>-.23&&s>0.&&s<.86&&screenD(q.x,s)<0.)discard;}
#endif`)
      .replace('#include <color_fragment>', `#include <color_fragment>
sH=0.;sR=.8;sM=0.;sF=1.;vec3 al=diffuseColor.rgb;float fw=length(fwidth(vR)),fine=1.-smoothstep(.0004,.0018,fw),mid=1.-smoothstep(.003,.012,fw);
if(k==K_PAINT||k==K_HULL||k==K_WING||k==K_TAIL||k==K_REG){ sR=.23;vec3 q=vP;float g=0.;
  if(k==K_HULL){al=livery(al,q);{float u=(q.z-1.8)/1.12,v=(q.y-mix(${F(yA)},${F(yB)},u))/.33+.5;vec2 t=vec2(mix(${F(R.reg[0])},${F(R.reg[2])},q.x<0.?u:1.-u),mix(${F(R.reg[1])},${F(R.reg[3])},v));float a=texture2D(uAtlas,t).g;if(u>0.&&u<1.&&v>0.&&v<1.)al=mix(vec3(.012,.055,.075),al,smoothstep(.05,.9,a));}g=ln(q.z+1.14,.0016)+ln(q.z+1.98,.0012)+ln(q.z-1.42,.0011)+ln(q.z-3.05,.0011);if(abs(q.x)>.3){float d=doorD(q.z,q.y+.0),e=max(d-.055,-(q.y+.92));g+=(q.y>-.92&&q.y<.36?ln(d-.055,.0018)*step(q.y,.30):0.);if(q.y<-.30&&q.y>-.92)g+=ln(q.z+.83-(q.y+.30)*-.12,.0018)*step(-.92,q.y);}
    float rv=length(vec2(fract(q.y*22.)-.5,(abs(q.z-1.42)-.012)*22.));g+=(1.-smoothstep(.06,.10,rv))*mid*.5;float oil=vn3(vec3(q.x*30.,q.y*3.,q.z*2.));if(q.y<-.86)al*=1.-.28*oil*smoothstep(-1.4,-.4,q.z);
    if(q.z<-1.97){vec2 i=vec2((abs(q.x)-.185)/.075,(q.y+.50)/.052);if(dot(i,i)<1.&&q.y>-.6){al=vec3(.012);sR=.9;}}}
  if(k==K_WING){float x=abs(q.x),te=q.z-.215;g=x>.62&&x<4.35?ln(te,.0022):0.;if(te>0.)g+=ln(x-2.55,.0025)+ln(x-4.35,.002)+ln(x-.62,.002);g+=ln(q.z+.42,.0009)*.35*step(x,4.4);float rb=fract(x/.42)-.5;g+=ln(rb*.42,.0007)*.22;
    float rv=length(vec2(fract(x*26.)-.5,(q.z+.40)*26.))-.0;float rw=length(vec2((fract(x/.42)-.5)*.42*26.+.35,fract(q.z*26.)-.5));g+=(1.-smoothstep(.055,.10,min(rv,rw)))*mid*.45*step(x,4.4);
    float e=fwidth(x)+.0005;al=mix(al,vec3(.74,.105,.062),smoothstep(4.33-e,4.33+e,x));al=mix(al,vec3(.012,.20,.215),smoothstep(4.24-e,4.24+e,x)*(1.-smoothstep(4.30-e,4.30+e,x)));if(x<4.0)al*=1.-.06*vn3(vec3(q.x*5.,q.z*1.4,4.))-.05*vn3(vec3(q.x*37.,q.z*2.,1.));}
  if(k==K_TAIL){if(abs(q.x)<.06&&q.y>-.05){float d=q.z-3.05-q.y*.62;al=mix(al,vec3(.012,.20,.215),smoothstep(.86,.862,d));al=mix(al,vec3(.86,.85,.82),smoothstep(.80,.802,d)*(1.-smoothstep(.86,.862,d)));g=ln(d-.80,.0016);}else g=ln(q.z-4.0,.002);}
  if(k==K_REG){float t=texture2D(uAtlas,vT).g;al=mix(vec3(.012,.055,.075),al,smoothstep(.05,.9,t));}
  g=min(g,1.);al*=1.-g*.62;sR=mix(sR,.7,g*.7);al*=.965+.05*vn3(vP*9.);sR+=.10*vn3(vP*vec3(14.,14.,5.));}
else if(k==K_VINYL){float a=vn3(vR*900.),b2=vn3(vR*vec3(320.));sH=(a*.00016+b2*.00022)*fine;al*=.86+.22*fbm3(vP*7.);sR=.60+.18*vn3(vP*40.);float du=smoothstep(.45,.8,vn3(vP*vec3(16.,9.,16.)));al=mix(al,vec3(.33,.29,.24),.055*du*max(vNo.y,0.));}
else if(k==K_CLOTH){vec3 q=vR*2300.;float w=(sin(q.x)*sin(q.y+q.z)*.5+.5);fine=1.-smoothstep(.0004,.0011,fw);sH=w*.00010*fine+vn3(vR*60.)*.0010;float wear=fbm3(vR*vec3(6.,9.,6.)+3.);al*=mix(.86,.66+.42*w,fine)*(.72+.52*wear);al=mix(al,vec3(dot(al,vec3(.33)))*1.35,smoothstep(.52,.75,wear)*.35);sR=.93;}
else if(k==K_DENIM){float d=(vR.x*.7+vR.y+vR.z*.55)*4600.,tf=1.-smoothstep(.00010,.00042,fw),t=mix(.5,.5+.5*sin(d),tf),y=vn3(vR*vec3(900.,300.,900.));sH=t*.00005*tf+vn3(vR*90.)*.0004;float w=fbm3(vR*vec3(11.,7.,11.)),sl=vn3(vec3(vR.x*420.,vR.y*60.,vR.z*420.));al*=mix(.9,.68+.34*t+.12*y,fine)*(.74+.42*w)*(.9+.2*sl*mid);al=mix(al,vec3(.36,.42,.46),smoothstep(.50,.85,w)*.14);sR=.90;}
else if(k==K_METAL){sM=1.;sR=.30+.22*vn3(vR*vec3(60.,60.,22.));al*=.82+.25*vn3(vR*31.);}
else if(k==K_RUBBER){sR=.80;al*=.8+.4*fbm3(vP*22.);sH=vn3(vR*260.)*.0002*fine;}
else if(k==K_SKIN){float hr=smoothstep(.42,.24,abs(al.r-al.b)/max(al.r,.01));
  float n=vn3(vR*vec3(520.,980.,520.)),w=1.-abs(vn3(vec3(vR.x*150.,vR.y*420.,vR.z*150.)+fbm3(vR*90.)*1.6)*2.-1.),p=vn3(vR*1500.);vec3 sk=al*(.90+.17*fbm3(vR*55.))*(1.-.05*smoothstep(.6,1.,w)*fine);sk*=mix(vec3(1.),vec3(1.05,.95,.92),vn3(vR*38.));
  {vec3 f=vR+vec3(0.,-.101,.033);float ax=abs(f.x),e=.0009+fw*.6; // mouth and brows are painted here, finer than the mesh
    if(f.z<-.070&&ax<.05){float a=ax/.0245,mo=-.0552+.0022*a*a,up=mo+.0068*(1.-a*a)*(1.-.22*exp(-ax*ax*60000.)),lo=mo-.0076*sqrt(max(0.,1.-a*a)),lip=smoothstep(-e,e,up-f.y)*smoothstep(-e,e,f.y-lo)*(1.-smoothstep(.92,1.,a));
      sk=mix(sk,vec3(.40,.115,.090)*(.8+.35*vn3(vec3(f.x*900.,f.y*160.,1.))),lip*.80);sk*=1.-.72*(1.-smoothstep(.0004,.0012+fw*.5,abs(f.y-mo)))*(1.-smoothstep(1.,1.12,a));
      float bx=(ax-.029)/.0205,by=.0325+.0050*(1.-bx*bx),br=(1.-smoothstep(.0014,.0030,abs(f.y-by)*(1.+max(0.,bx)*.7)))*(1.-smoothstep(.82,1.,abs(bx)));sk=mix(sk,vec3(.30,.28,.25)*(.6+.7*vn3(vec3(ax*900.,f.y*1500.,2.))),br*.72);n=mix(n,.1,lip);
      float cr=f.y>-.058&&f.y<-.026?1.-smoothstep(.0012,.0040,abs(ax-(.0180+.0155*smoothstep(-.026,-.058,f.y)))):0.;sk*=1.-.26*cr*smoothstep(-.026,-.032,f.y);
      sk=mix(sk,sk*vec3(1.08,.86,.84),.8*exp(-dot(vec2((ax-.040)/.016,(f.y+.024)/.014),vec2((ax-.040)/.016,(f.y+.024)/.014))));}}
  float u=atan(vR.x,vR.y-.12)*.09,s1=vn3(vec3(u*2600.,vR.z*26.,vR.y*18.)),s2=vn3(vec3(u*900.,vR.z*12.,2.));vec3 ha=al*(.50+.55*s1*fine+.62*s2);
  al=mix(sk,ha,hr);sH=mix((n*.00007+p*.00003-smoothstep(.55,1.,w)*.00007)*fine,(s1*.00007+s2*.00035)*fine,hr);sR=mix(.50+.12*n,.46,hr);sF=mix(1.35,1.,hr);}
else if(k==K_HAIR){float s1=vn3(vec3((vR.x+vR.z)*1900.,vR.y*90.,vR.z*700.)),s2=vn3(vec3((vR.x-vR.z)*620.,vR.y*60.,3.));al*=.46+.62*s1*fine+.55*s2;sH=(s1*.00005+s2*.0003)*fine;sR=.50;}
else if(k==K_PRINT||k==K_DIAL){al=texture2D(uAtlas,vT).rgb;sR=k==K_DIAL?.13:.60;if(k==K_PRINT)sH=vn3(vR*420.)*.00012*fine;}
else if(k==K_LINER){float d=smoothstep(-.375,-.365,vP.y);vec3 hi=vec3(.42,.41,.38),lo=vec3(.150,.147,.140);if(vP.y>.30)hi*=.96+.12*step(.5,fract(vP.z*140.))*fine;al=mix(lo,hi,d)*(.84+.26*fbm3(vP*5.));float g=ln(vP.y+.37,.002)+(abs(vP.x)>.4?ln(doorD(vP.z,vP.y)-.050,.0016)*step(-.9,vP.y):0.);al*=1.-min(g,1.)*.6;sH=(vn3(vR*760.)*.0002+vn3(vR*240.)*.00025)*fine;sR=.72;float sc=smoothstep(.80,.93,vn3(vec3(vP.y*38.,vP.z*9.,5.)))*step(vP.y,-.4);al=mix(al,al*1.7,sc*.35);}
else if(k==K_GLITTER){vec3 c=floor(vR*1500.);float h=h31(c);float bd=smoothstep(.0050,.0046,abs(vR.y+.115))*1.;float zz=abs(fract(atan(vR.x,vR.z)*1.9099)-.5)*2.;float gd=ln(vR.y+.115-(zz-.5)*.006,.0007);al=mix(al,vec3(.86,.60,.20),max(gd,step(abs(abs(vR.y+.115)-.0062),.0006)));sM=.92;sR=.13+.05*h;sH=(h-.5)*.00001;}
else if(k==K_CARPET){float n=vn3(vP*420.);al*=.6+.7*n*mid+.2*fbm3(vP*8.);sH=n*.001*fine;sR=1.;}
else if(k==K_LENS){sR=.05;sM=al.g>al.r||al.r>.2?.0:.35;if(vP.z<1.&&abs(vP.x)<1.)al=mix(vec3(.030,.020,.010),vec3(.10,.062,.030),smoothstep(.02,-.03,vP.y-.012));}
else if(k==K_WEB){float r2=sin(vR.y*2600.+vR.x*900.);al*=.75+.35*r2*fine;sR=.72;sH=r2*.0001*fine;}
else if(k==K_CORD){al*=.7+.4*sin(vR.y*3000.);sR=.8;}
diffuseColor.rgb=al;gN=normalize(gl_FrontFacing?vNo:vNo);`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor=clamp(sR,.04,1.);').replace('#include <metalnessmap_fragment>', 'float metalnessFactor=sM;')
      .replace('#include <normal_fragment_begin>', `vec3 normal=normalize(vNormal);vec3 vd=normalize(vViewPosition);if(dot(normal,vd)<-.12&&k!=K_SKIN&&k!=K_HAIR&&k!=K_DENIM){normal=-normal;gN=-gN;}vec3 nonPerturbedNormal=normal;
{vec3 dx=dFdx(vViewPosition),dy=dFdy(vViewPosition);vec2 dh=vec2(dFdx(sH),dFdy(sH));vec3 r1=cross(dy,normal),r2=cross(normal,dx);float dt=dot(dx,r1);vec3 gr=sign(dt)*(dh.x*r1+dh.y*r2);normal=normalize(abs(dt)*normal-gr);}`).replace('#include <normal_fragment_maps>', '')
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
{ if(vAo>=0.){float o=openness(vP,gN);gAo=vAo*clamp(o*.30,.02,1.);float self=1.-smoothstep(.19,.21,length((vP-vec3(-.28,-.35,.05))*vec3(1.,.42,.55)));gSun=sunIn(vP+gN*.004,self);
    if(k==K_GLITTER||k==K_LENS)gAo=max(gAo,.45);}
  else{gAo=vP.y>.35&&gN.y<-.3&&abs(vP.x)<4.?.80:1.;gSun=sunOut(vP+gN*.01);}
  reflectedLight.directDiffuse*=gSun;reflectedLight.directSpecular*=gSun;
  vec3 warm=vAo>=0.?directionalLights[0].color*diffuseColor.rgb*vAo*(.010+.030*max(0.,dot(gN,vec3(0.,-.5,.5)))*.8):vec3(0.);
  if(k==K_SKIN){float hk=al.r-al.b>al.r*.3?1.:.0;float wr=max(0.,(dot(normal,directionalLights[0].direction)+.35)/1.35)-max(0.,dot(normal,directionalLights[0].direction));reflectedLight.directDiffuse+=directionalLights[0].color*al*mix(vec3(.5),vec3(1.,.62,.50),hk)*wr*gSun*.20;}
  if(k==K_CLOTH||k==K_DENIM||k==K_WEB||k==K_CARPET||k==K_CORD){reflectedLight.directSpecular*=.22;reflectedLight.indirectSpecular*=.3;}else if(k==K_VINYL||k==K_LINER||k==K_RUBBER)reflectedLight.directSpecular*=.6;
  reflectedLight.indirectDiffuse*=gAo;reflectedLight.indirectDiffuse+=warm;reflectedLight.indirectSpecular*=vAo>=0.?(sR<.2||sM>.5?min(1.,gAo*1.5):gAo*gAo*1.4):1.;}`);
  };
  m.customProgramCacheKey = () => 'cockpit' + (cut ? 1 : 0) + quality.level;
  if (soft) { const f = m.onBeforeCompile; m.onBeforeCompile = s => { f(s); s.fragmentShader = s.fragmentShader.replace('#include <opaque_fragment>', '#include <opaque_fragment>\ngl_FragColor.a=smoothstep(.0,.85,abs(dot(normalize(vNormal),normalize(vViewPosition))))*.94;'); }; m.customProgramCacheKey = () => 'strut'; }
  return m;
}

function glassMaterial(own, uFade) { // faint: a veil towards the sun, the glareshield's ghost, the morning's insects
  return new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, premultipliedAlpha: true, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, fog: false,
    uniforms: { ...own, uFade, uCam: { value: new THREE.Vector3() }, uSunColor: U.uSunColor, uMid: U.uMid, uZen: U.uZen },
    vertexShader: `attribute vec4 aK;varying vec3 vP,vN;varying vec2 vT;flat varying float vK;void main(){vP=position;vN=normal;vT=uv;vK=aK.x;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
    fragmentShader: `uniform float uFade;uniform vec3 uSunL,uCam,uSunColor,uMid,uZen;varying vec3 vP,vN;varying vec2 vT;flat varying float vK;${NOISE_GLSL}${OPEN_GLSL}
    void main(){vec3 v=normalize(vP-uCam),n=normalize(vN);if(dot(n,v)>0.)n=-n;float c=-dot(n,v),F=.04+.96*pow(1.-c,5.);vec3 r=reflect(v,n),col=vec3(0.);float a=0.,to=max(0.,dot(v,uSunL)),in_=smoothstep(.6,.0,length(uCam-vec3(.28,0.,0.)));
      vec3 sky=mix(uMid,uZen,clamp(r.y,0.,1.));if(vK<.5){if(screenD(vT.x,vT.y)>.012)discard;
        // what the inside of the glass mirrors: the top of the glareshield with the chart on it
        vec3 ref=vec3(.02);if(r.y<-.01){float t=(-.22-vP.y)/r.y;vec2 q=(vP+r*t).xz;float mp=smoothstep(.16,.15,abs(q.x-.175))*smoothstep(.15,.14,abs(q.y+.835)),fl=smoothstep(.14,.12,abs(q.x+.115))*smoothstep(.04,.03,abs(q.y+.80));ref+=vec3(.55,.50,.40)*mp*.55+vec3(.30,.05,.04)*fl;}
        col+=mix(sky,ref*(.5+uSunColor*.22),in_)*F*1.25;
        float sm=vn3(vec3(vT*vec2(9.,5.),1.)),arcs=vn3(vec3(length(vT-vec2(.3,-.2))*420.,atan(vT.y+.2,vT.x-.3)*5.,2.))*vn3(vec3(vT*60.,3.));float glow=pow(to,7.)*.030+pow(to,60.)*.10;col+=uSunColor*glow*(.25+.8*sm+arcs*.45);a+=.02;
        for(int i=0;i<16;i++){float f=float(i);vec2 b=vec2(h31(vec3(f,3.,1.))-.5,h31(vec3(f,7.,2.)))*vec2(.90,.76)+vec2(0.,.05);float R=.0016+.0030*pow(h31(vec3(f,1.,9.)),3.);vec2 d=vT-b;d.y*=d.y>0.?.42:1.;float l=length(d)/R,e=fwidth(vT.x)/R,ang=atan(d.y,d.x),s=1.-smoothstep(.75-e,.95+e,l*(1.-.35*vn3(vec3(ang*2.2+f*5.,f,l*.4))));
          vec3 bc=mix(vec3(.20,.17,.07),vec3(.05,.035,.025),smoothstep(.55,.2,l));float ha=(1.-smoothstep(.9,2.6,l))*.16;col=mix(col,bc*(.35+to*.6),s*.85);a=max(a,s*.8);col+=vec3(.5,.45,.32)*ha*.25;a=max(a,ha);}}
      else{col+=sky*F*(1.-in_*.35)*1.1;col+=uSunColor*pow(max(0.,dot(r,uSunL)),900.)*3.;a+=.035;col+=uSunColor*pow(to,30.)*.04*vn3(vec3(vP.xz*40.,1.));}
      gl_FragColor=vec4(max(col,0.),min(1.,a+F*.6))*uFade;}` });
}
function propMaterial(own) {
  return new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, premultipliedAlpha: true, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, fog: false, uniforms: { ...own, uSunColor: U.uSunColor, uMid: U.uMid, uTime: U.uTime, uSlow: { value: 0 } },
    vertexShader: `varying vec2 vQ;void main(){vQ=position.xy;gl_Position=projectionMatrix*modelViewMatrix*vec4(position.xy,0.,1.);}`,
    fragmentShader: `uniform vec3 uSunL,uSunColor,uMid;uniform float uTime,uSlow;varying vec2 vQ;float blade(float a,float w){float d=abs(sin(a));return exp(-d*d/(w*w));}
    void main(){float r=length(vQ);if(r>.86)discard;float a=atan(vQ.y,vQ.x),R=.85,e=fwidth(r)+.004,edge=1.-smoothstep(R-.012-e,R,r),in_=smoothstep(.12,.20,r);
      float chord=.115*(1.-.45*smoothstep(.3,.85,r))*smoothstep(.10,.25,r),cov=clamp(chord*2./(6.2832*max(r,.1))*4.2,0.,.5)*edge*in_;
      float g1=blade(a-uTime*2.1,.24),g2=blade(a+uTime*.9+1.,.35);cov*=.42+1.05*g1+.45*g2;cov+=uSlow*edge*in_*(.30*blade(a-uTime*17.,.42)+.06);                                       // the slow ghosts an eye or a shutter makes of it
      vec3 c=mix(vec3(.030),uMid*.10,.5);float tip=smoothstep(R-.095,R-.085,r)*(1.-smoothstep(R-.05,R-.04,r));c=mix(c,vec3(.62,.52,.40),tip*.8);
      float s0=atan(uSunL.y,uSunL.x),face=max(0.,-uSunL.z)*.5+.35,gl=blade(a-s0-1.5708,.13)+.35*blade(a-s0-1.5708,.42);vec3 sh=uSunColor*gl*face*.075*smoothstep(.15,.4,r)*edge;
      gl_FragColor=vec4(c*cov+sh*cov*2.6,cov*.72);}` });
}

export function createCockpit(ctx) {
  const t0 = performance.now(), { flight, cabin, camera } = ctx, level = quality.level, rnd = rng(41);
  const parts = Array.from({ length: P.COUNT }, () => new THREE.Matrix4()), shared = { uPart: { value: parts }, uAtlas: { value: drawAtlas(level, COAST) }, uCard: { value: 0 } };
  setDetail([.55, .68, .8][level]); const b = new Builder(), marks = [['atlas', performance.now() - t0]]; pilot(b, rnd, level); marks.push(['pilot', performance.now() - t0]); inside(b, rnd, level); outside(b); marks.push(['plane', performance.now() - t0]); // near things first: less is drawn twice
  const g = b.build(k => k === K.HULL || k === K.LINER), gb = new Builder(), sb = new Builder(); glass(gb); struts(sb); const gg = gb.build(), sg = sb.build(), pg = new THREE.RingGeometry(.09, .86, 64, 1);
  function craft(soft) { // the model once more with its own sun; geometry and textures are shared
    const own = { uSunL: { value: new THREE.Vector3(0, 1, 0) }, uCut: { value: new THREE.Vector3(1, 1, 0) } }, fade = { value: 1 }, mat = [material(shared, own, false), material(shared, own, true)], root = new THREE.Group(), body = new THREE.Mesh(g, mat), bars = new THREE.Mesh(sg, material(shared, own, false, soft)), pane = new THREE.Mesh(gg, glassMaterial(own, fade)), prop = new THREE.Mesh(pg, propMaterial(own)), q = new THREE.Quaternion(), inv = new THREE.Matrix4();
    prop.position.set(...PROP); pane.renderOrder = 2; prop.renderOrder = 1; bars.renderOrder = 3; for (const m of [body, bars, pane, prop]) m.frustumCulled = false; root.add(body, bars, prop, pane);
    const aim = cam => { root.getWorldQuaternion(q).invert(); own.uSunL.value.copy(U.uSunDir.value).applyQuaternion(q); pane.material.uniforms.uCam.value.setFromMatrixPosition(cam.matrixWorld).applyMatrix4(inv.copy(root.matrixWorld).invert()); };
    return { root, body, bars, pane, prop, aim, cut: own.uCut.value, fade };
  }
  const C = craft(true), rig = new THREE.Group(); rig.add(C.root); cabin.add(rig); C.root.position.set(-SEAT, 0, 0);

  // ---- state ----
  const E = new THREE.Euler(0, 0, 0, 'YXZ'), Q0 = new THREE.Quaternion(), Q1 = new THREE.Quaternion(), v = new THREE.Vector3(), w = new THREE.Vector3(), lean = new THREE.Vector3(), want = new THREE.Vector3(), dir = new THREE.Vector3(), vel = new THREE.Vector3(), was = new THREE.Vector3(), acc = new THREE.Vector3(), DOWN = new THREE.Vector3(0, -1, 0), ONE = new THREE.Vector3(1, 1, 1);
  const bob = { p: new THREE.Vector3(.004, -.115, .002), v: new THREE.Vector3(), spin: .4, sv: .5 }, S = { talk: 0, yaw: 0, pitch: 0, roll: 0, jaw: 0, ty: 0, tp: 0, next: 2, vsi: 0, asi: 0, alt: 0, card: 0, dodge: 1, raised: 0, yb: 0, yp: 0, first: true };
  const spin = (i, a) => parts[i].makeRotationZ(a), A = new THREE.Vector3(...STRUT.a), D = new THREE.Vector3(...STRUT.b).sub(A).normalize();
  
  function update(dt, t, env) {
    const h = flight.heading, raised = !!env.raised; if (!cabin.visible) return;
    // instruments
    const kn = clamp(flight.speed * 1.944, 0, 95), ft = flight.pos.y * 3.2808, deg = ((-h * 180 / Math.PI) % 360 + 360) % 360, hr = env.hour, k = S.first ? 1 : 1 - Math.exp(-dt * 4); S.first = false;
    S.asi += (kn + (noise2(t * 1.3, 4) - .5) * 1.6 * Math.min(1, kn / 30) - S.asi) * k; S.alt += (ft - S.alt) * k; const climb = clamp(flight.vel.y * 196.85, -1900, 1900); S.vsi += (climb - S.vsi) * Math.min(1, dt * .8);
    spin(P.ASI, -rad(S.asi * KNOTS)); spin(P.ALT1, -rad(S.alt * .36)); spin(P.ALT2, -rad(S.alt * .036)); spin(P.HOUR, -rad(hr * 30)); spin(P.MIN, -rad((hr % 1) * 360)); spin(P.SEC, -rad(Math.floor(t % 60) * 6)); spin(P.VSI, -S.vsi / 2000 * rad(160));
    spin(P.TACH, rad(130 - (kn < 3 ? 9 : 22.4 + Math.min(1.6, kn / 60) + (noise2(t * 2.1, 8) - .5) * .25) / 30 * 260)); spin(P.DG, rad(deg)); spin(P.TURN, clamp(flight.bank * -1 * -1.1, -.6, .6)); shared.uCard.value = .5 - deg / 360;
    parts[P.BALL].makeRotationZ(-flight.bank).setPosition(0, clamp(-flight.pitch * .05, -.006, .006), 0);
    // controls follow with a little life of their own
    S.yb = damp(S.yb, clamp(flight.bank * .55 + (noise2(t * .8, 2) - .5) * .10, -.4, .4), 3, dt); S.yp = damp(S.yp, clamp(flight.pitch * .25 + (noise2(t * .6, 5) - .5) * .014, -.03, .03), 3, dt);
    for (const i of [P.YOKEL, P.YOKER]) parts[i].makeRotationZ(S.yb).setPosition(0, 0, S.yp);
    parts[P.FLUTTER].makeRotationX(-.05 - .10 * noise2(t * 5.5, 1) * (.4 + .6 * Math.min(1, kn / 60)) - .02 * Math.sin(t * 31));
    // the aeroplane round the eye; the photographer leans to the open window, and round the strut when it would cross the picture
    const right = dir.set(0, 0, -1).applyQuaternion(camera.quaternion).applyQuaternion(Q0.copy(flight.quat).invert()), yaw = Math.atan2(-right.x, -right.z), side = smooth(-.25, -1.1, yaw), down = smooth(-.12, -.75, right.y); S.raised = damp(S.raised, raised ? 1 : 0, 5, dt);
    want.set(side * (.09 + .12 * down) * (1 - S.raised) + S.raised * smooth(-.15, -.45, yaw) * .245, -S.raised * side * .07, -.05 * side * down);
    if (S.raised > .2 && right.x > .15) { // distance between the line of sight and the strut, seen from where the eye would be
      w.crossVectors(right, D).normalize(); v.copy(A).setX(A.x - SEAT).sub(want); const half = Math.tan(camera.fov * Math.PI / 360) * 1.35 * 1.25 + .055, m = Math.min(half, .20), s = v.dot(w); if (Math.abs(s) < m + .05 && Math.abs(s) > .02) S.dodge = Math.sign(s); if (Math.abs(s) < m) want.addScaledVector(w, (s - S.dodge * m) * S.raised); }
    { const f = Math.tan(camera.fov * Math.PI / 360), a = Math.min(camera.aspect, 1.5); C.cut.set(f * a, f * a / 1.5, Math.pow(smooth(.08, .6, S.raised) * (level ? 1.155 : 1.25), 4)); C.fade.value = 1 - .92 * S.raised; }
    lean.lerp(want, 1 - Math.exp(-dt * (S.raised > .5 ? 7 : 3)));
    const air = flight.airborne ? 1 : .35, vib = (1 - S.raised * .6) * (.35 + .65 * Math.min(1, kn / 40)), a1 = Math.sin(t * 151) * .00022 + (noise2(t * 17, 3) - .5) * .0006, a2 = Math.sin(t * 173 + 1) * .00018 + (noise2(t * 15, 7) - .5) * .0006;
    rig.quaternion.copy(flight.quat); rig.position.copy(lean).negate().add(v.set(a1, a2, a1 * .5).multiplyScalar(vib * air)).applyQuaternion(rig.quaternion); C.root.rotation.set(a2 * .5 * vib, a1 * .4 * vib, a1 * .8 * vib);
    // the bauble: a real pendulum in the accelerating cabin
    if (dt > 0) { vel.copy(flight.vel); if (vel.length() > 60) vel.setLength(60); acc.lerp(v.copy(vel).sub(was).divideScalar(dt).clampLength(0, 5), 1 - Math.exp(-dt * 3)); was.copy(vel);
      v.set(-acc.x, -9.81 - acc.y, -acc.z).applyQuaternion(Q0); v.x += (noise2(t * 3.1, 12) - .5) * 1.5 * air + Math.sin(t * 9.3) * .12; v.z += (noise2(t * 2.7, 15) - .5) * 1.5 * air; const n = Math.max(1, Math.ceil(dt * 120)), q = dt / n; for (let i = 0; i < n; i++) { bob.v.addScaledVector(v, q).multiplyScalar(1 - q * .32); bob.p.addScaledVector(bob.v, q); bob.p.setLength(.115); w.copy(bob.p).normalize(); bob.v.addScaledVector(w, -bob.v.dot(w)); } bob.sv += ((noise2(t * .4, 20) - .5) * 3 - Math.sin(bob.spin) * .7 - bob.sv * .25) * dt; bob.spin += bob.sv * dt;
      w.copy(bob.p).normalize(); Q1.setFromUnitVectors(DOWN, w); Q1.multiply(Q0.setFromAxisAngle(DOWN, bob.spin)); parts[P.BAUBLE].compose(v.set(0, 0, 0), Q1, ONE); }
    pilotLife(dt, t); C.aim(CAM0);
  }
  const CAM0 = new THREE.Object3D(); // the cabin is always seen from the origin
  function pilotLife(dt, t) {
    if (S.talk > 0) S.talk -= dt; const talk = S.talk > 0; if (t > S.next) { S.next = t + (talk ? .9 + rnd() * 1.6 : 2 + rnd() * 4.5); const r = rnd(); if (talk) { S.ty = r < .72 ? -1.12 - rnd() * .22 : -.25; S.tp = -.02 + rnd() * .08; } else if (r < .4) { S.ty = (rnd() - .5) * .3; S.tp = 0; } else if (r < .62) { S.ty = -.12; S.tp = -.38; } else if (r < .85) { S.ty = .5 + rnd() * .5; S.tp = -.12; } else { S.ty = -.85; S.tp = -.10; } }
    S.yaw = damp(S.yaw, S.ty, talk ? 5 : 3.2, dt); S.pitch = damp(S.pitch, S.tp + (talk ? Math.sin(t * 5.1) * .035 * noise2(t, 6) : 0), 4, dt); S.roll = damp(S.roll, S.yaw * -.10 + flight.bank * -.25, 3, dt);
    const syl = talk ? Math.max(0, Math.sin(t * 17 + Math.sin(t * 5.3) * 2)) * (.35 + .65 * noise2(t * 3.3, 9)) * smooth(0, .25, S.talk) : 0; S.jaw = damp(S.jaw, syl, 26, dt);
    parts[P.JAW].makeRotationX(-S.jaw * .17); E.set(S.pitch + (noise2(t * 6, 30) - .5) * .008, S.yaw, S.roll); parts[P.HEAD].makeRotationFromEuler(E);
  }
  // ---- from outside, for the title: on its wheels, facing +z ----
  let shown = null;
  function exterior() {
    if (shown) return shown; const X = craft(), o = shown = new THREE.Group(), lift = new THREE.Group(); lift.rotation.y = Math.PI; lift.position.y = -GROUND; lift.add(X.root); o.add(lift); X.prop.material.uniforms.uSlow.value = 1; X.body.castShadow = X.body.receiveShadow = X.bars.castShadow = true; let last = -1;
    X.body.onBeforeRender = (r, s, cam) => { X.aim(cam); if (U.uTime.value !== last) { if (!cabin.visible) { const dt = clamp(U.uTime.value - last, 0, .05); pilotLife(dt, U.uTime.value); } last = U.uTime.value; } }; o.userData.eye = new THREE.Vector3(-SEAT, -GROUND, 0); return o;
  }
  const api = { update, seat: new THREE.Vector3(SEAT, 0, 0), exterior, speak(s = 2) { S.talk = Math.max(S.talk, s); S.next = 0; }, stats: { tris: g.index.count / 3 + gg.index.count / 3 + sg.index.count / 3 + 128, ms: 0, marks } };
  api.stats.ms = performance.now() - t0; console.info('cockpit', Math.round(api.stats.ms), 'ms', api.stats.tris, 'triangles', marks.map(m => m[0] + ' ' + Math.round(m[1])).join(', ')); return api;
}
