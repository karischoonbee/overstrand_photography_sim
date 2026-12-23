import * as THREE from 'three';
import { quality, rng } from '../shared.js';
import { figureKit, Crowd, look, dogLook, horseLook, WEAR } from './people_kit.js';
export async function create(ctx) { return { items: [] }; }
export function buildModel(name, { fx, rng: r, quality }) {
  const kit = figureKit(quality.level); kit.work(1e4); const g = new THREE.Group(), c = new Crowd(kit.human, g, { local: true, max: 200 }), q = new Crowd(kit.dog, g, { local: true, max: 60 }), h = new Crowd(kit.horse, g, { local: true, max: 20 });
  const names = name === 'all' ? Object.keys(kit.human.clips) : name.split(','), kinds = ['man', 'woman', 'man', 'woman', 'runner', 'girl', 'boy', 'wetsuit', 'crew', 'yogi', 'paddler']; const L = names.map((n, i) => look(r, kinds[i % kinds.length])), W = 10, D = [0, 1, 2, 3, 4].map(() => dogLook(r)), H = horseLook();
  window.kit = kit; return { group: g, update(dt, t) { if (names[0] === 'dogs') { Object.keys(kit.dog.clips).forEach((n, i) => q.add(i * .9 - 2, 0, 0, .6, D[i], q.at(n, t / kit.dog.clips[n].T))); } else if (names[0] === 'horses') Object.keys(kit.horse.clips).forEach((n, i) => { h.add(i * 2.4 - 2, 0, 0, .8, H, h.at(n, t / kit.horse.clips[n].T)); });
    else names.forEach((n, i) => c.add((i % W - (Math.min(names.length, W) - 1) / 2) * 1.5, 0, (i / W | 0) * 2 - (names.length > W ? 4 : 0), 0, L[i], c.at(n, t / kit.human.clips[n].T))); c.flush(); q.flush(); h.flush(); } };
}
