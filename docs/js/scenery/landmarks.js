// The places: Clarence Drive, the lighthouses, harbours, the wreck, Kassiesbaai, the cave, and the airfield where it all begins. Craft and manner after the scenery of Mabamba by soldierinwhite (GPL-3.0).
// Plan positions were measured on the 25 cm aerial photographs of NGI and in OpenStreetMap. Sites are built when the aeroplane comes near, a few milliseconds at a time.
import * as THREE from 'three';
import { Builder, mesh, instances, place, skyline } from './landmarks/kit.js';
import { loadSkins } from './landmarks/skins.js';
import { fleet } from './landmarks/fleet.js';
import { marina, geo as CRAFT } from './landmarks/craft.js';
import { planeGeo } from './landmarks/airfield.js';
import { loadNature } from './nature.js';
import { SITES, KEEP, RUNWAY, geo } from './landmarks/sites.js';
import * as Mo from './landmarks/models.js';
import { createRoad, at as roadAt } from './landmarks/road.js';
import { ll } from '../geo.js';
import { rng, quality } from '../shared.js';
export const KEEP_OUT = SITES.flatMap(s => { const p = ll(...s.at); return (KEEP[s.name] || []).map(([x, z, r]) => ({ x: p.x + x, z: p.z + z, r })); }).concat([{ ...ll(-34.787, 19.6668), r: 72 }]); // and Quoin Rock, which belongs to the seals
{ const p = ll(...SITES[0].at); RUNWAY.start = { x: p.x + RUNWAY.a[0], z: p.z + RUNWAY.a[1] }; RUNWAY.end = { x: p.x + RUNWAY.b[0], z: p.z + RUNWAY.b[1] }; } export { RUNWAY }; // true threshold ends and heading of runway 01/19
const V3 = THREE.Vector3;

// exact ground, whatever the terrain has streamed so far: the 8 m height tiles are read directly
function ground(terrain) { const T = new Map(), load = k => { if (!T.has(k)) { const e = { h: null, p: null }; T.set(k, e); e.p = terrain.has.f.has(k) ? terrain.bytes('f/' + k + '.bin').then(b => { const a = new Int16Array(b.buffer, 0, 129 * 129); let p = 0; for (let i = 0; i < a.length; i++) p = a[i] = (a[i] + p) << 16 >> 16; e.h = a; }).catch(() => {}) : Promise.resolve(); } return T.get(k).p; };
  const sky = (x, z) => { const k = Math.floor(x / 4096) + '_' + Math.floor(z / 4096), id = 's' + k; if (!T.has(id)) { const e = { h: null }; T.set(id, e); e.p = terrain.has.h.has(k) ? terrain.bytes('h/' + k + '.bin').then(b => { const n = 129 * 129, a = b.slice(n * 2, n * 5); for (let q = 0; q < 3; q++) { let p = 0; for (let i = 0; i < n; i++) p = a[q * n + i] = (a[q * n + i] + p) & 255; } e.h = a; }).catch(() => {}) : Promise.resolve(); } return T.get(id).p; };
  return { load: (x, z, r) => { const w = []; for (let j = Math.floor((z - r) / 1024); j <= Math.floor((z + r) / 1024); j++) for (let i = Math.floor((x - r) / 1024); i <= Math.floor((x + r) / 1024); i++) w.push(load(i + '_' + j)); w.push(sky(x, z)); return Promise.all(w); }, sky, skyAt(x, z) { const I = Math.floor(x / 4096), J = Math.floor(z / 4096), a = T.get('s' + I + '_' + J)?.h, o = new V3(); if (!a) return o; const i = Math.min(127, Math.round((x / 4096 - I) * 128)), j = Math.min(127, Math.round((z / 4096 - J) * 128)), k = j * 129 + i, n = 129 * 129; return o.set(a[k] / 255, a[n + k] / 255, a[n * 2 + k] / 255); }, drop() { T.clear(); },
    at(x, z) { const I = Math.floor(x / 1024), J = Math.floor(z / 1024), a = T.get(I + '_' + J)?.h; if (!a) return terrain.heightAt(x, z); const fx = (x / 1024 - I) * 128, fz = (z / 1024 - J) * 128, i = Math.min(127, fx | 0), j = Math.min(127, fz | 0), u = fx - i, v = fz - j, k = j * 129 + i; return ((a[k] * (1 - u) + a[k + 1] * u) * (1 - v) + (a[k + 129] * (1 - u) + a[k + 130] * u) * v) / 10; } }; }

export async function create(ctx) {
  await loadSkins(ctx.view?.renderer); const { scene, camera, terrain, flight, fx, sound } = ctx, G = ground(terrain), items = [], sites = []; let job = null, buildMs = 0;
  for (const def of SITES) { const p = ll(...def.at), group = new THREE.Group(); group.name = def.name; group.position.set(p.x, 0, p.z); group.visible = false; scene.add(group); const S = { def, x: p.x, z: p.z, group, fx, r: rng(def.name.length * 131 + def.name.charCodeAt(0)), state: 0, fleets: [], parts: [], H: (x, z) => G.at(p.x + x, p.z + z),
      add(m, far = 1e9) { group.add(m); S.parts.push([m, far, 0]); return m; },
      lod(m, from, far) { group.add(m); S.parts.push([m, far, from]); return m; }, // drawn only between two distances
      boats(g, list, far, sway) { for (const o of list) { o.y ??= 0; o.p = S.r() * 9; o.ry0 = o.ry || 0; } const m = instances(g, list); S.add(m, far); S.fleets.push({ m, list, sway }); return m; },
      fleet(list, o, far, sway) { for (const [g, l] of fleet(list, o)) sway ? S.boats(g, l, far, sway) : S.add(instances(g, l), far); }, // moored if they sway, else drawn up on land
      marina(list, o, far, sway) { for (const [g, l] of marina(list, o)) S.boats(g, l, far, sway); },
      cars(list, far) { let last = -1; const by = [0, 1, 2, 3, 4, 5].map(() => []), col = ['#b9bab7', '#a7abad', '#d3d1c9', '#34383c', '#6e2a28', '#33496a', '#80858a', '#cfccc2', '#8a7f6a', '#4a5a52', '#d8d6ce']; list.forEach(o => { let k; do k = [0, 1, 3, 4, 5, 0, 5, 3, 2, 4][S.r() * 10 | 0]; while (k === last); last = k; by[k].push({ y: S.H(o.x, o.z), a: col[S.r() * col.length | 0], ...o, s: .96 + S.r() * .08 }); }); by.forEach((l, k) => l.length && S.add(instances(geo['car' + k](), quality.level ? l : l.filter((_, i) => i % 2 < 1)), far)); },
      plants(list) { // [[kind, x, z, { width, height, tint, y }], ...]: scanned plants, set when their pictures have come
        if (list.length) loadNature({ renderer: ctx.view.renderer }).then(N => { const p = N.plants(list.length); for (const [k, x, z, o = {}] of list) p.add(k, x, (o.y ?? S.H(x, z)) - .05, z, o); p.commit(); S.parts.push([p.group, S.def.far, 0]); group.add(p.group); p.group.traverse(q => { q.updateMatrixWorld(); }); }).catch(e => console.warn('plants', e.message)); } }; sites.push(S);
    if (def.id) { const c = new V3(p.x, 6, p.z); let pts = null; const it = { id: def.id, group: null, center: c, reach: def.reach, size: def.size, visible: 1, points: () => pts || (S.state === 2 ? (pts = def.points(S).map(q => new V3(p.x + q[0], q[1], p.z + q[2])), c.copy(pts[0]).lerp(pts[pts.length - 1], .35), pts) : [c]) }; if (def.facing) { const f = new V3(...def.facing).normalize(); it.facing = out => out ? out.copy(f) : f; } items.push(it); } }
  // The drive: stretches where the road stands well clear of the line of flight, so that slope, road, cliff and sea fit in one picture.
  // Points: the road itself first (`home`: straight under the aeroplane on the way out, so a subject only on the way back), a little of the mountain above it and the white water at the foot of the cliff.
  const road = createRoad({ scene, r: rng(99), G }); for (const [f, title, home] of [[150, "Clarence Drive leaving Gordon's Bay"], [694, 'Clarence Drive before the Steenbras mouth'], [1046, 'Clarence Drive below Steenbras Peak', 1], [1172, 'Clarence Drive towards Kogel Bay', 1], [2102, 'Clarence Drive high above False Bay'], [2408, 'Clarence Drive coming down to Rooiels']]) {
    const pts = Array.from({ length: 9 }, () => new V3()), o = {}; let fixed = false, seen = -9;
    const lay = () => { let foot = 30; for (let d = 12; d < 170; d += 6) { roadAt(f, d, o); if (terrain.shoreAt(o.x, o.z) < 2) { foot = d; break; } foot = Math.min(110, d); } [[0, 0, 1], [-3, 0, 1], [3, 0, 1], [-6, 0, 1], [6, 0, 1], [-2.5, -26, 0], [3, -26, 0], [-3, foot, 0], [3, foot, 0]].forEach(([d, off, on], i) => { roadAt(f + d, off, o); pts[i].set(o.x, on ? o.y + 1 : Math.max(.5, terrain.heightAt(o.x, o.z) + 1), o.z); }); };
    lay(); const c = pts[0].clone(); items.push({ id: 'clarence_drive', title, group: null, center: c, reach: 2600, size: 120, visible: 1, points() { return pts; }, update(dt, t) { this.visible = home && flight.outward ? 0 : 1; if (fixed || t < seen + 1) return; seen = t; lay(); fixed = !!terrain.tileAt?.(c.x, c.z) && this.dist < 1500; } }); }

  function* work(S) { S.b = new Builder(S.def.name.length + 3); S.g = new Builder(S.def.name.length + 9); S.g.bias = .35; const t = S.def.build(S); while (!t.next().done) yield; if (S.b.n) { yield; S.group.add(mesh(S.b, { receive: !S.def.flat })); } if (S.g.n) { yield; S.group.add(mesh(S.g, { ground: true })); } S.b = S.g = null; S.state = 2; const hz = G.skyAt(S.x, S.z); if (S.def.flat) hz.multiplyScalar(.8); S.group.traverse(o => { if (o.isMesh) skyline(o, hz); }); S.group.traverse(o => { o.updateMatrixWorld(); if (o.isInstancedMesh || o === S.group) o.matrixAutoUpdate = false; }); }
  function update(dt, t, env) {
    const cam = camera.position; road.update(dt, cam);
    for (const S of sites) { const d = Math.hypot(S.x - cam.x, S.z - cam.z), far = S.def.far * [.7, .9, 1][quality.level]; S.d = d; if (d < far + 800 && S.state === 0) { S.state = 1; G.load(S.x, S.z, S.def.r).then(() => { S.gen = work(S); }); } const on = S.state === 2 && d < far; S.group.visible = on; if (!on) continue; const zoom = Math.max(1, Math.min(6, 38 / camera.fov)) ; const zk = Math.max(.45, zoom * .4); for (const [m, f, near] of S.parts) m.visible = d < f * zk && d >= near * zk;
      if (d < 3000) { for (const f of S.fleets) if (f.m.visible) { f.list.forEach((o, i) => { const k = f.sway, q = o.p; o.y = .05 * k * Math.sin(t * .9 + q); o.rz = .045 * k * Math.sin(t * 1.15 + q * 1.7); o.rx = .022 * k * Math.sin(t * .8 + q * 2.3); o.ry = o.ry0 + .05 * k * Math.sin(t * .13 + q); place(f.m, i, o); }); f.m.instanceMatrix.needsUpdate = true; } if (d < 1800) S.def.update?.(dt, t, S); } }
    // one site at a time, at most a few milliseconds of building per frame
    if (!job) { let b = null; for (const S of sites) if (S.gen && (!b || S.d < b.d)) b = S; if (b) { job = b.gen; b.gen = null; } }
    if (job) { const t0 = performance.now(); do { const s0 = performance.now(); if (job.next().done) { job = null; break; } buildMs = Math.max(buildMs, performance.now() - s0); } while (performance.now() - t0 < 4); }
  }
  return { items, update, sites, road, RUNWAY, KEEP_OUT, get stats() { return { longest: Math.round(buildMs), built: sites.filter(s => s.state === 2).map(s => { let n = 0, d = 0; s.group.traverse(o => { if (o.isMesh) { d++; n += o.geometry.index.count / 3 * (o.count ?? 1); } }); return `${s.def.name} ${Math.round(n)} tris ${d} calls`; }) }; } };
}
function marinaModel(name) { const g = CRAFT[name]?.() || planeGeo[name]?.(); return g && instances(g, [{ x: 0, y: 0, z: 0, a: '#33507a', b: '#7d2a28' }]); }
export function buildModel(name) {
  const group = new THREE.Group(), T = { chukkie: ['#1f5fa8', '#e8c22a'], old: ['#e8e6da', '#2a6a4a'], skiff: ['#e2601a', '#d8d8d4'], yacht: ['#1c3f78', '#fff'], cat: ['#f2f2ee', '#1c5f98'], cessna: ['#b01c1c', '#1c3a78'], low: ['#1c4f98', '#d8a81c'], bi: ['#d8a010', '#fff'], car0: ['#c8ccd0'], car1: ['#f0f0ec'], car2: ['#d3d1c9'], car3: ['#33496a'], car4: ['#80858a'], car5: ['#d3d1c9'], bike: ['#d8342a', '#f0f0f0'], tree0: [], tree1: [] };
  const def = SITES.find(s => s.name === name), craft = marinaModel(name); if (!def && craft) { group.add(craft); return { group, update() {}, setAction() {} }; } if (!def) { const [a, b] = T[name]; group.add(instances(geo[name](), [{ x: 0, y: 0, z: 0, a, b }])); return { group, update() {}, setAction() {} }; }
  const S = { def, group, r: rng(5), b: new Builder(4), g: new Builder(5), plants() {}, fleet(l, o) { for (const [g, q] of fleet(l, o)) group.add(instances(g, q)); }, marina(l, o) { for (const [g, q] of marina(l, o)) group.add(instances(g, q)); }, H: () => 2, add: m => group.add(m), cars() {}, lod: (m, a) => { if (!a) group.add(m); return m; }, boats: (g, l) => { const m = instances(g, l); group.add(m); return m; }, fx: null }; for (const _ of def.build(S)); if (S.b.n) group.add(mesh(S.b)); if (S.g.n) group.add(mesh(S.g, { ground: true })); return { group, update() {}, setAction() {} };
}
