// Boots the game, owns the clock and the state, and wires the modules together. Structure after main.js in Mabamba by soldierinwhite (GPL-3.0).
import * as THREE from 'three';
import * as R from './render.js';
import { U, quality, rng, clamp } from './shared.js';
import { SUBJECTS, byId } from './subjects.js';
import { createTerrain } from './world/terrain.js';
import { createFlight } from './flight.js';
import { createFx } from './world/fx.js';
import { driftWaves } from './world/sea.js';
import { ll } from './geo.js';
const Q = new URLSearchParams(location.search), DEV = Q.has('dev'), only = Q.get('only')?.split(',');
const load = async (path, name) => { if (only && !only.includes(name)) return null; try { return await import(path); } catch (e) { (/Failed to fetch|404/.test(e.message) ? console.info : console.error)('module', name, e.stack || e.message); return null; } };
export const MODULES = [['life/whales', 'whales'], ['life/fish', 'fish'], ['life/shore', 'shore'], ['life/birds', 'birds'], ['scenery/landmarks', 'landmarks'], ['scenery/towns', 'towns'], ['scenery/people', 'people'], ['secrets', 'secrets']];
const canvas = document.getElementById('view'), scene = new THREE.Scene(), cabin = new THREE.Scene(), camera = new THREE.PerspectiveCamera(58, innerWidth / innerHeight, 5, 150000);
const game = window.game = { mode: 'dev', THREE, scene, cabin, camera, U, ll, items: [], settings: {} };
async function boot() {
  quality.level = Q.has('q') ? clamp(+Q.get('q') | 0, 0, 2) : R.guessQuality();
  const view = R.createView({ canvas, scene, camera, cabin }); game.view = view; const flight = game.flight = await createFlight();
  view.setHour(+Q.get('hour') || flight.hour); await view.open();
  const terrain = game.terrain = await createTerrain({ scene, camera, view }), fx = game.fx = createFx({ scene }), sound = game.sound = { play() {} };
  const ctx = { THREE, scene, cabin, camera, view, terrain, flight, fx, ll, U, quality, items: game.items, say: s => console.info('pilot:', s), sound: (n, p, v = 1) => sound.play(n, p, v), rng }; const updaters = [];
  for (const [path, name] of MODULES) { const m = await load(`./${path}.js`, name); if (!m) continue; const t0 = performance.now(), o = await m.create({ ...ctx, rng: rng(name.length * 977 + 5) }); if (o.items) game.items.push(...o.items); if (o.update) updaters.push(o); game[name] = o; console.info(name, 'created in', Math.round(performance.now() - t0), 'ms'); }
  const cockpit = await load('./cockpit.js', 'cockpit'); if (cockpit) { const o = game.cockpit = cockpit.createCockpit({ ...ctx }); updaters.push(o); } cabin.visible = !Q.has('cam');
  if (Q.has('s')) flight.set(+Q.get('s') * 1000);
  const cam = Q.get('cam')?.split(',').map(Number), look = Q.get('look')?.split(',').map(Number); let t = +Q.get('t') || 20; U.uTime.value = t; const eye = new THREE.Vector3(), env = { dt: 0, t, hour: 7, pos: flight.pos, raised: false, zoom: 1, aim: view.focusAt };
  function frame(dt) {
    t += dt; U.uTime.value = t; env.dt = dt; env.t = t; env.hour = Q.has('hour') ? +Q.get('hour') : flight.hour; if (!cam && !Q.has('still')) flight.update(dt, t, { slow: true });
    if (cam) { camera.position.set(cam[0], cam[1], cam[2]); camera.lookAt(cam[3], cam[4], cam[5]); view.focusAt.set(cam[3], cam[4], cam[5]); } else { camera.position.copy(flight.pos); const h = flight.heading + (look ? look[0] : -90) * Math.PI / 180, p = (look ? look[1] : -14) * Math.PI / 180; camera.quaternion.setFromEuler(new THREE.Euler(p, h, 0, 'YXZ')); view.focusAt.copy(camera.position).add(eye.set(-Math.sin(h), 0, -Math.cos(h)).multiplyScalar(Math.min(900, flight.pos.y / Math.tan(Math.max(.05, -p))))).setY(0); }
    camera.fov = +Q.get('fov') || 58; camera.updateProjectionMatrix(); camera.updateMatrixWorld(); env.zoom = 50 / camera.fov; U.uPlayer.value.copy(flight.pos); view.setHour(env.hour); driftWaves(t, camera); terrain.update(dt);
    for (const it of game.items) { const d = it.dist = it.center.distanceTo(camera.position), on = d < (it.reach ?? 3000); if (it.group) it.group.visible = on && it.visible !== 0; if (on) it.update?.(dt, t, env); }
    for (const o of updaters) o.update(dt, t, env); fx.update(); view.setLens(Q.has('focus') ? { focus: +Q.get('focus'), fov: camera.fov } : null); view.render(dt);
  }
  game.frame = frame; game.step = s => { for (let e = s; e > 0; e -= 1 / 30) frame(1 / 30); }; frame(0);
  window.settled = await terrain.settle(+Q.get('wait') || 12000); game.step(+Q.get('run') || 1); window.ready = true;
  if (Q.has('live')) { let last = performance.now(); view.renderer.setAnimationLoop(now => { frame(clamp((now - last) / 1000, .001, .05)); last = now; }); }
}
boot().catch(e => console.error(e.stack || e));
