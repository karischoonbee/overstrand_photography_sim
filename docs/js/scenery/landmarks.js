import { K } from './landmarks/kit.js';
import * as Kit from './landmarks/kit.js';
import * as Mo from './landmarks/models.js';
import * as THREE from 'three';
export async function create(ctx) { return { items: [] }; }
export function buildModel(name) {
  const group = new THREE.Group(), T = { chukkie: ['#1f5fa8', '#e8c22a'], oldBoat: ['#e8e6da', '#2a6a4a'], skiff: ['#e2601a', '#d8d8d4'], yacht: ['#1c3f78', '#fff'], catamaran: ['#f2f2ee', '#1c5f98'], cessna: ['#b01c1c', '#1c3a78'], lowwing: ['#1c4f98', '#d8a81c'], biplane: ['#d8a010', '#fff'], car0: ['#c8ccd0', '#fff'], car1: ['#f0f0ec', '#fff'], car2: ['#f4f4f0', '#fff'], cyclist: ['#d8342a', '#f0f0f0'], tree0: [], tree1: [], tree2: [] };
  const [a, b] = T[name], g = name === 'lowwing' ? Mo.cessna(true) : name.startsWith('car') ? Mo.car(+name[3]) : name.startsWith('tree') ? Mo.tree(+name[4], 3) : Mo[name]();
  group.add(Kit.instances(g, [{ x: 0, y: 0, z: 0, a, b }])); return { group, update() {}, setAction() {} };
}
