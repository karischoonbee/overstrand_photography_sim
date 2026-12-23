// Life on the rocks and at the water's edge (work in progress shell)
import * as THREE from 'three';
import { species } from './shoremodels.js';
import { Crowd } from './shorekit.js';
import { wet } from '../world/fx.js';
// studio: model=horse species[@clip,clip,...][.lod][.wet][.rate]
export function buildModel(name, { rng }) {
  const [sp, ...o] = name.split('.'), [spec, list] = sp.split('@'), g = species(spec); let r; do r = g.next(); while (!r.done); const S = r.value, group = new THREE.Group(), lod = +(o[0] || 0), names = Object.keys(S.rows), acts = list ? (list === 'all' ? names : list.split(',')) : ['x'];
  const c = new Crowd({ parent: group, n: acts.length, tiers: [{ ...S.tiers[Math.min(lod, S.tiers.length - 1)], px: 0 }], mats: o[1] === 'wet' ? S.wetMats(m => wet(m)) : S.mats, depth: S.depth, fine: lod < 2 ? 1 : 0, size: S.length }), w = Math.ceil(Math.sqrt(acts.length * 1.6));
  acts.forEach((a, i) => c.put(i, ((i % w) - (w - 1) / 2) * S.length * .95, 0, ((i / w | 0) - (Math.ceil(acts.length / w) - 1) / 2) * S.length * 1.25)); const cam = new THREE.PerspectiveCamera(100); cam.position.set(0, 20, 0); cam.lookAt(0, 0, .01); cam.updateMatrixWorld(); cam.updateProjectionMatrix();
  return { group, S, crowd: c, setAction(a) { if (acts.length === 1) acts[0] = S.rows[a] ? a : names[0]; }, update(dt, t) { acts.forEach((a, i) => { c.clip(i, S.rows[a], +(o[2] || .15), 0); c.X[i * 2 + 1] = o[1] === 'wet' ? .9 : 0; }); group.updateMatrixWorld(); c.sort(cam); } };
}
export async function create() { return { items: [] }; }
