// Air shared by every material, at the scale of a coastline: kilometres of haze, and sea fog lying in the bays at dawn.
// Importing this file patches three's fog chunks (do it before any material compiles). After fog.js in Mabamba (GPL-3.0).
// All values travel in one vec4 array inside the standard `fogDensity` uniform, so built-in materials need no onBeforeCompile.
import * as THREE from 'three';
import { U } from '../shared.js';
export const FOG = new Float32Array(24); U.uFog.value = FOG;  // 6 vec4, layout below
export const FOG_GLSL = /* glsl */`
// [0] glow direction xyz, time   [1] haze rgb, haze density      [2] glow rgb, 1/haze scale height
// [3] mist rgb, mist density     [4] 1/mist scale height, bank strength, - , mist glow   [5] bank drift xz, -, -
vec3 hazeColor(vec3 dir, vec4 F[6]) {
  float c = max(dot(dir, F[0].xyz), 0.), c2 = c * c, c8 = c2 * c2 * c2 * c2;
  return mix(F[1].rgb, F[2].rgb, c2 * .30 + c8 * .40 + c8 * c8 * c8 * .26);
}
float fogPath(float y0, float y1, float d, float k) { float dy = y1 - y0, a = exp(-k * max(y0, 0.)), b = exp(-k * max(y1, 0.)); return abs(dy) < .5 ? d * a : d * abs(a - b) / (k * abs(dy)); }
// colour in rgb and opacity in a. rel = vector from the camera to the point
vec4 atmosphere(vec3 cam, vec3 rel, vec4 F[6]) {
  float d = length(rel); vec3 dir = rel / max(d, 1e-3); float y1 = max(cam.y + rel.y, 0.);
  float haze = F[1].w * fogPath(cam.y, y1, d, F[2].w), mist = 0.; vec3 mcol = F[3].rgb;
  if (F[3].w > 1e-6) {
    vec2 p = (cam.xz + rel.xz * .92 - F[5].xy) * .001; float t = F[0].w * .004;
    float n = sin(p.x * .9 + 1.9 * sin(p.y * .61 + t)) * sin(p.y * 1.17 - t + 1.6 * sin(p.x * .53)) + .5 * sin(p.x * 3.1 + p.y * 2.3 + t * 2. + 1.3 * sin(p.y * 1.9));
    mist = F[3].w * max(0., .35 + F[4].y * n) * fogPath(cam.y, y1, d, F[4].x);
    float c = max(dot(dir, F[0].xyz), 0.); c *= c; mcol += F[2].rgb * F[4].w * (.25 * c + .75 * c * c * c * c);
  }
  float tau = haze + mist;
  return vec4(mix(hazeColor(dir, F), mcol, mist / max(tau, 1e-6)), 1. - exp(-tau));
}`;
const C = THREE.ShaderChunk;
C.fog_pars_vertex = `#ifdef USE_FOG
  varying vec3 vFogRel;
#endif`;
C.fog_vertex = `#ifdef USE_FOG
  vFogRel = mvPosition.xyz * mat3(viewMatrix);
#endif`;
C.fog_pars_fragment = `#ifdef USE_FOG
  uniform vec3 fogColor; varying vec3 vFogRel;
  #ifdef FOG_EXP2
    uniform vec4 fogDensity[6];
    ${FOG_GLSL}
  #endif
#endif`;
// additive materials should set defines:{FOG_ADDITIVE:1}: they are only dimmed, never tinted
C.fog_fragment = `#if defined(USE_FOG) && defined(FOG_EXP2)
  { vec4 fogA = atmosphere(cameraPosition, vFogRel, fogDensity);
  #ifdef FOG_ADDITIVE
    gl_FragColor.rgb *= 1. - fogA.a;
  #elif defined(PREMULTIPLIED_ALPHA)
    gl_FragColor.rgb = mix(gl_FragColor.rgb, fogA.rgb * gl_FragColor.a, fogA.a);
  #else
    gl_FragColor.rgb = mix(gl_FragColor.rgb, fogA.rgb, fogA.a);
  #endif
  }
#endif`;
// shadows fade out at the edge of the shadow box instead of ending in a line; the plain PCF type becomes a cheap 2x2 bilinear filter
C.shadowmap_pars_fragment = C.shadowmap_pars_fragment
  .replace('return mix( 1.0, shadow, shadowIntensity );', 'vec2 eg = abs( shadowCoord.xy - 0.5 ) * 2.0; return mix( 1.0, shadow, shadowIntensity * ( 1.0 - smoothstep( 0.82, 0.98, max( eg.x, eg.y ) ) ) );')
  .replace(/(#if defined\( SHADOWMAP_TYPE_PCF \))[\s\S]*?(#elif defined\( SHADOWMAP_TYPE_PCF_SOFT \))/, `$1
      vec2 texelSize = vec2( 1.0 ) / shadowMapSize, uv = shadowCoord.xy, f = fract( uv * shadowMapSize + 0.5 ); uv -= f * texelSize;
      shadow = mix( mix( texture2DCompare( shadowMap, uv, shadowCoord.z ), texture2DCompare( shadowMap, uv + vec2( texelSize.x, 0.0 ), shadowCoord.z ), f.x ),
        mix( texture2DCompare( shadowMap, uv + vec2( 0.0, texelSize.y ), shadowCoord.z ), texture2DCompare( shadowMap, uv + texelSize, shadowCoord.z ), f.x ), f.y );
    $2`);
