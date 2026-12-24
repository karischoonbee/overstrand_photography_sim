// The scanned surfaces for things people built (roof tiles, slate, iron, thatch, plaster): loaded once, shared by the towns and the landmarks.
// Until the pictures are here, or if they never come, every surface is neutral and the shaders fall back on their own drawing.
import { createScans, SCAN_GLSL } from '../../world/scans.js';
import { quality } from '../../shared.js';
const NAMES = ['roofTile', 'roofGrey', 'roofSlate', 'thatch', 'iron', 'ironBox', 'plaster', 'plasterOld'];
export const skins = { uniforms: {}, glsl: `${SCAN_GLSL}\n${NAMES.map((k, i) => `#define B_${k} ${i}`).join('\n')}\nScan builtPlain(int i, vec2 p, vec2 dx, vec2 dy) { return Scan(vec3(1.), vec2(0.), 1.); }\n` };
let wait = null; // must have answered before the first material is made
export function loadSkins(renderer) { return wait ||= (renderer ? createScans(renderer, { set: 'built', quality: quality.level, layers: NAMES }).then(s => { skins.glsl = s.glsl; skins.uniforms = s.uniforms; skins.bytes = s.bytes; }).catch(e => console.warn('built surfaces', e.message)) : Promise.resolve()).then(() => skins); }
