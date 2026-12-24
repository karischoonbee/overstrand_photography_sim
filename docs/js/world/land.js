// The ground as a photograph sees it. The satellite says roughly what colour and what kind of ground lies where; the relief made in bake.js says how it
// is cut; the scanned surfaces of scans.js say what it is made of. Used by surface.js, which adds the air and the sea.
export const LAYERS = [ // which scans each quality level loads
  ['sandDry', 'slabs', 'boulders', 'scrub', 'soil', 'rockWorn'],
  ['sandDry', 'sandSmooth', 'sandFine', 'slabs', 'boulders', 'crags', 'cliff', 'scrub', 'soil', 'stubble', 'rockWorn', 'rockFine', 'asphalt'],
  ['sandDry', 'sandSmooth', 'sandFine', 'slabs', 'boulders', 'crags', 'cliff', 'scrub', 'soil', 'stubble', 'rockWorn', 'rockFine', 'asphalt'],
];
export const LAND_GLSL = level => /* glsl */`
#define LEVEL ${level}
${level ? '' : '#define G_sandSmooth G_sandDry\n#define G_crags G_boulders\n#define G_asphalt G_soil\n#define G_cliff G_slabs'}
uniform sampler2D tRel; uniform float uSize; uniform vec4 uTR; uniform float uRel;
const vec3 LUMA = vec3(.25, .62, .13);
// what is painted on the plots: read from the four pixels round about, each by itself, so that no false tone appears between two of them
float plotTone(vec2 uv, out float share) { vec2 n = vec2(textureSize(tG, 0)), q = uv * n - .5, f = fract(q); ivec2 i = ivec2(floor(q)), m = ivec2(n) - 1; float t = 0., w = 0., W = 0.;
  for (int k = 0; k < 4; k++) { ivec2 o = ivec2(k & 1, k >> 1); float a = (o.x == 1 ? f.x : 1. - f.x) * (o.y == 1 ? f.y : 1. - f.y), v = texelFetch(tG, clamp(i + o, ivec2(0), m), 0).b; if (v > .2) { t += a * v; w += a; } if (v > .05) W += a; } share = W; return w > .01 ? t / w : .13; }
struct Land { vec3 al; vec3 n; float ao; float veg; float sand; float rock; };
Land landAt(vec3 sat, vec4 aux, float s, float px, float k0, float k1, vec4 g1, vec4 g2, vec4 g3, vec2 dY, vec2 dUx, vec2 dUy, float photo) {
  vec2 p = vP; vec3 N = normalize(vN); float bare = 0., cut = .5, own = 1. - photo;
  if (uRel > .5) { vec4 r = texture2D(tRel, vUv0 * uTR.xy + uTR.zw); vec2 h = r.xy * 2. - 1.; h *= abs(h); N = vec3(h.x, sqrt(max(1. - dot(h, h), .02)), h.y); bare = r.b; cut = r.a; }
  vec4 m1 = noise(p, 523.), m2 = noise(p + 40., 151.); float steep = smoothstep(.94, .74, N.y), rag = (g2.r - .5) * .5 + (g1.r - .5) * .7 + (m2.r - .5) * .4;
  // what kind of ground. The map of it has pixels of 8 m: read it a few metres off, now here, now there, so that no border runs in steps
  if (uOpen < .5) { vec4 a2 = textureGrad(tAux, (vUv0 + ((g1.ra - .5) * 16. + (g2.ra - .5) * 11.) / uSize) * uTX.xy + uTX.zw, dUx * uTX.xy, dUy * uTX.xy); aux.gb = mix(aux.gb, a2.gb, smoothstep(8., 16., s)); }
  float beach = 0.; if (s < 48. && uOpen < .5) for (int k = 0; k < 4; k++) { vec2 o = (k < 2 ? vec2(1., 0.) : vec2(0., 1.)) * ((k & 1) == 0 ? 30. : -30.); beach = max(beach, textureGrad(tAux, (vUv0 + o / uSize) * uTX.xy + uTX.zw, dUx * uTX.xy, dUy * uTX.xy).g); } // the map of the sand stops short of the water: look 30 m around
  float low = smoothstep(420., 160., s) * smoothstep(.89, .97, N.y), sand = smoothstep(.34, .62, aux.g * mix(.35, 1., low) + rag * .5), stone = aux.b, shore = smoothstep(70., 25., s);
  sand = max(sand, smoothstep(.25, .6, beach) * smoothstep(40., 14., s));
  float grey = smoothstep(.02, -.03, (sat.g - max(sat.r, sat.b)) - .01) * smoothstep(.05, .13, dot(sat, LUMA));
  float rock = clamp(stone * max(shore, steep), 0., 1.) * .55 + bare * (.55 + .5 * grey + .25 * stone) * (1. - sand);
  float soil = clamp(stone * (1. - steep) * (1. - shore) * 1.2 + aux.g * (1. - low) * .8 - bare, 0., 1.) * (1. - sand); soil = smoothstep(.25, .75, soil + rag * .5) * (1. - sand);
  rock += smoothstep(30., 9., s + rag * 16.) * (1. - sand) * smoothstep(.55, .2, beach) * (uOpen < .5 ? smoothstep(.04, .2, aux.a) : 0.) * .75;                 // where the swell comes in and leaves no sand, nothing grows
  rock = smoothstep(.36, .60, rock + rag * .34 + (m2.a - .45) * .35 - smoothstep(.46, .24, cut) * .42 * smoothstep(.40, .62, N.y)) * (1. - sand); soil *= 1. - rock; float veg = clamp(1. - sand - rock - soil, 0., 1.);
  N = normalize(mix(N, normalize(vN), sand * .35));
  // the picture gives a soft tint and light and dark, never a pure colour: no lime, no white, no orange
  float l = max(dot(sat, LUMA), .004); vec3 hue = clamp(sat / l, vec3(.3), vec3(2.2)); hue = pow(hue, vec3(.55)); float lv = .066 * pow(l / .085, .60), lb = .20 * pow(l / .17, .55);
  float dry = smoothstep(.36, .64, m1.r * .5 + m2.r * .3 + g1.b * .1 + g1.r * .2 + (l - .1) * 1.6 + (cut - .5) * .8);     // restios and burnt slopes among green proteas; kloofs stay green
  vec3 fyn = mix(vec3(.99, 1.02, .73), vec3(1.11, .99, .78), dry) * mix(.78, 1.36, dry), al;
  vec3 aV = clamp(lv, .040, .15) * mix(fyn, fyn * hue / dot(hue, LUMA), .35);
  vec3 aS = clamp(lb * 1.6, .27, .38) * vec3(1.09, .99, .82);
  vec3 aE = clamp(lb, .10, .27) * mix(vec3(1.22, .96, .70), hue / dot(hue, LUMA), .40);
  // sandstone: grey where the lichen sits, ochre where it broke off lately, in beds
  vec2 bu = vec2((vP.x - vP.y) / 760. + org(760.).x - org(760.).y, vY / 47. + k0 * .22); bu.y += (m2.r - .5) * .35; vec4 bed = textureGrad(tGrain, bu, vec2((dPx.x - dPx.y) / 760., dY.x / 47.), vec2((dPy.x - dPy.y) / 760., dY.y / 47.));
  vec3 aR = mix(vec3(.205, .195, .180), vec3(.262, .205, .145), smoothstep(.50, .74, bed.r * .7 + m2.g * .25 + g1.r * .2)) * mix(1., .62, smoothstep(.40, .30, bed.a)) * mix(.72, 1.2, smoothstep(.08, .3, lb)) * mix(.72, 1.22, clamp(cut * 1.3 - .15 + (g1.a - .45) * .5, 0., 1.)); aR = mix(aR, aR * vec3(1.04, .99, .90) * .85, shore);
  // scans. Far away they fade to nothing by themselves
  Scan S = Scan(vec3(1.), vec2(0.), 1.); float push = 0.;
  if (veg + soil * .5 > .03) { Scan a = Scan(vec3(1.), vec2(0.), 1.), b = ground(G_scrub, p, dPx, dPy); float stones = smoothstep(.985, .93, N.y + (m2.a - .45) * .12); if (stones > .02) a = scanFade(ground(G_boulders, p, dPx, dPy), stones);
    #if LEVEL > 0
    float w = smoothstep(.4, .6, m1.g * .4 + m2.a * .6) * steep; if (w > .02) a = scanMix(a, ground(G_crags, p, dPx, dPy), w);
    #endif
    S = scanAdd(a, b); float f2 = 1. - smoothstep(.4, 3., px), clump = (g2.r - .5) * 1.5 * f2 + (g3.r - .5) * .8 * (1. - smoothstep(.1, .8, px)) + (g1.r - .5) * .8; S.mul *= clamp(1. + clump * .7 * veg, .35, 1.7); S.mul *= mix(vec3(1.), vec3(1.10, 1.02, .84), smoothstep(.55, .75, g2.g) * .6 * f2); }
  if (soil > .03) { Scan a = ground(G_soil, p, dPx, dPy);
    #if LEVEL > 0
    if (px < .2) a = scanAdd(a, scanFade(ground(G_stubble, p, dPx, dPy), .7));
    #endif
    S = scanMix(S, scanFade(a, .8), clamp(soil / max(1. - sand - rock, .01), 0., 1.)); }
  al = (aV * veg + aE * soil) / max(veg + soil, .001);
  if (veg + soil > .05) { // single bushes and thickets, down to where the picture knows them: dark heads, a lit side and a shadow on the other, thick in one place and thin in the next
    float thick = m2.r * .5 + k1 * .25 + g1.r * .35, far_ = smoothstep(1.2, 4.5, px), wide_ = smoothstep(.50, .64, g1.r * .6 + m2.r * .4) * .45, b0 = wide_, sh = 0.;
    if (far_ < .98 && steep < .95) { float lo = .74 - thick * .42; vec2 to = normalize(uSunDir.xz) * (1.6 + px); b0 = smoothstep(lo, lo + .10, grain(p, 29., k1).r); if (LEVEL > 0) { float b1 = smoothstep(lo, lo + .10, grain(p + to, 29., k1).r); sh = (b1 - b0) * (1. - far_); } b0 = mix(b0, wide_, far_); }
    al = mix(al, min(al * .8, vec3(.060, .062, .036) * (.8 + .5 * m1.r)), b0 * (.65 - .3 * steep)); al *= clamp(1. - sh * .55, .5, 1.35); }
  if (rock > .02) { float wall = smoothstep(.80, .62, N.y); Scan a = Scan(vec3(1.), vec2(0.), 1.); if (wall < .98) a = ground(shore > .5 ? G_rockWorn : m1.g + m2.a * .6 > .58 ? G_crags : G_slabs, p, dPx, dPy);
    if (wall > .02) { bool east = abs(N.x) > abs(N.z); vec2 w = vec2(east ? p.y + uOrg.z : p.x + uOrg.x, vY); vec2 wx = vec2(east ? dPx.y : dPx.x, dY.x), wy = vec2(east ? dPy.y : dPy.x, dY.y), e = vec2(.8, 1.3); w.y += (m2.r - .5) * 14.; Scan c = groundWall(G_slabs, w * e, wx * e, wy * e); if (LEVEL > 0 && px < .6) c = scanAdd(c, scanFade(groundWall(G_cliff, w * .8, wx * .8, wy * .8), .55)); // beds lie level, seen from the side
      c.push = (east ? vec2(0., 1.) : vec2(1., 0.)) * c.push.x - normalize(N.xz + 1e-4) * c.push.y; a = scanMix(a, c, wall); }
    #if LEVEL > 0
    if (px < .16) a = scanAdd(a, scanFade(ground(G_rockFine, p, dPx, dPy), .6));
    #endif
    a.mul = mix(vec3(a.tone), a.mul, .45); float f = scanFill(a, S, 1. - rock); S = scanMix(a, S, f); al = mix(aR, al, f); rock *= 1. - f * .7; veg *= max(f, 1. - rock); }
  if (sand > .02) { float damp = smoothstep(.40, .62, m2.r * .5 + g1.r * .5 + (1. - smoothstep(10., 60., s)) * .25); Scan a = ground(G_sandDry, p, dPx, dPy);
    if (damp > .02) a = scanMix(a, ground(G_sandSmooth, p, dPx, dPy), damp);
    #if LEVEL > 0
    if (px < .08) a = scanAdd(a, scanFade(ground(G_sandFine, p, dPx, dPy), .5));
    #endif
    { float hollow = smoothstep(.52, .70, m2.g * .4 + m1.r * .35 + g1.b * .1 + g2.r * .25); a.mul *= mix(vec3(1.), vec3(.80, .79, .78), hollow * .8); } float f = scanFill(S, a, sand); S = scanMix(S, a, f); al = mix(al, aS * mix(1.05, .80, damp * .8) * mix(.90, 1.08, m1.r) * mix(vec3(1.), vec3(.97, 1., 1.05), damp), f); sand = mix(sand, f, .7); }
  float quiet = 1.;
  if (uPaint > .5) { // roads, tracks and gardens, where no photograph shows them. Their edges are frayed: nobody lays tar or lawn with a ruler
    vec2 uv = vUv0 * uTG.xy + uTG.zw, fray = (vec2(g2.r, g2.a) - .5) * 2.6 + (vec2(g3.r, g3.a) - .5) * 1.1; vec4 pt = textureGrad(tG, uv + fray * .5 / 1024., dUx * uTG.xy, dUy * uTG.xy); float R = pt.r * own, G = pt.g * own;
    float near_ = textureLod(tG, uv, 3.3).b, dense = smoothstep(.03, .30, textureLod(tG, uv, 5.).b), share, t = plotTone(uv + (fray * 1.5 + (g1.ra - .5) * 5.) / 1024., share), yard = smoothstep(.30, .62, min(near_ * 2.2, 1.) * .75 + share * .35 + (g2.r - .5) * .5 + (g1.a - .45) * .4) * own; yard = mix(yard, smoothstep(.02, .3, pt.b) * own, smoothstep(1.2, 4., px)) * mix(.35, 1., dense);
    if (yard > .01) { float mott = smoothstep(.38, .62, g2.r * .55 + g1.r * .25 + g3.r * .25), worn = smoothstep(.45, .62, g1.a * .5 + g2.a * .5); Scan q = ground(G_scrub, p * 1.7, dPx * 1.7, dPy * 1.7), e = ground(G_soil, p * 1.7, dPx * 1.7, dPy * 1.7);
      vec3 lawn = mix(vec3(.072, .080, .034), vec3(.155, .135, .070), clamp(g1.r * .9 + worn * .5 - .2, 0., 1.)), pave = mix(vec3(.185, .155, .112), vec3(.165, .150, .128), g1.b), bush = vec3(.045, .055, .026);
      vec3 gd = t < .45 ? mix(lawn, bush, mott * .55) : t < .72 ? mix(pave, lawn, mott * .8) : mix(bush, lawn, .35 + .4 * mott); gd = mix(gd, aE, worn * .3); yard *= .85; al = mix(al, gd * mix(1., .74, smoothstep(.12, .3, dot(gd, LUMA))), yard);
      S = scanMix(S, scanFade(scanMix(q, e, t > .45 && t < .72 ? .7 : .25), .75), yard); veg *= 1. - yard * .6; sand *= 1. - yard; rock *= 1. - yard; quiet = 1. - .6 * yard; }
    if (R + G > .01) { Scan q = ground(G_asphalt, p, dPx, dPy); vec3 tar = vec3(.088, .084, .080) * mix(.85, 1.25, g1.r), dust = mix(vec3(.27, .215, .15), al * 1.3, .5);
      float g = smoothstep(.25, .75, G + (g3.r - .5) * .35 + (g2.a - .45) * .3), verge = smoothstep(.04, .5, R + (g2.r - .5) * .4), r = smoothstep(.40, .62, R);
      al = mix(al, dust, max(g * .75, verge * .35)); al = mix(al, tar, r); S = scanMix(S, q, r); S = scanFade(S, 1. - .4 * g); float o = 1. - max(r, g); veg *= o; sand *= o; rock *= o; quiet *= o; N = normalize(mix(N, normalize(vN), max(r, g * .7))); } }
  Land L; L.veg = veg; L.sand = sand; L.rock = rock; S = scanFade(S, 1. - photo * .55); al = mix(al * .9, sat, photo * .75);
  float ao = mix(1., clamp(.55 + .9 * cut, .5, 1.15), (1. - sand) * steep); al *= mix(1., .82 + .36 * cut, veg * steep);
  L.al = min(al * S.mul, vec3(.62)); L.n = normalize(N + vec3(S.push.x, 0., S.push.y) * mix(.55, .9, rock) * (1. - .2 * sand)); L.ao = ao * mix(1., clamp(S.tone, .4, 1.15), .35); return L; }
`;
