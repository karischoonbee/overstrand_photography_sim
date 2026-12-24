// Boots the game, owns the clock and the state, and wires the modules together. Structure after main.js in Mabamba by soldierinwhite (GPL-3.0).
import * as THREE from 'three';
import * as R from './render.js';
import { U, quality, rng, clamp, lerp, smooth, LENS } from './shared.js';
import { SUBJECTS, LISTED, byId } from './subjects.js';
import { createTerrain } from './world/terrain.js';
import { createFlight } from './flight.js';
import { createFx } from './world/fx.js';
import { driftWaves } from './world/sea.js';
import { ll } from './geo.js';
import { store } from './store.js';
const Q = new URLSearchParams(location.search), DEV = Q.has('dev'), only = Q.get('only')?.split(','), tick = () => new Promise(r => setTimeout(r));
const BROKEN = /failed to fetch|importing a module|error loading dynamically|load failed|networkerror|404/i; // what the browsers say when the line drops
const load = async (path, name) => { if (only && !only.includes(name)) return null; try { return await import(path).catch(async e => { if (DEV || !BROKEN.test(e.message)) throw e; await new Promise(r => setTimeout(r, 1500)); return import(path + '?again'); }); } catch (e) { (/Failed to fetch|404/.test(e.message) ? console.info : console.error)('module', name, e.stack || e.message); return null; } };
export const MODULES = [['life/whales', 'whales'], ['life/fish', 'fish'], ['life/shore', 'shore'], ['life/birds', 'birds'], ['scenery/landmarks', 'landmarks'], ['scenery/towns', 'towns'], ['scenery/people', 'people'], ['secrets', 'secrets']];
const canvas = document.getElementById('view'), scene = new THREE.Scene(), cabin = new THREE.Scene(), camera = new THREE.PerspectiveCamera(58, innerWidth / innerHeight, 5, 150000);
const SETTINGS = { quality: 'auto', sound: true, pace: 'normal', speed: 1, calm: false };
const game = window.game = { mode: 'boot', THREE, scene, cabin, camera, U, ll, items: [], boats: [], settings: { ...SETTINGS }, photos: {}, heard: {}, shots: 0, time: 0, store, actions: {} };
const count = () => LISTED.filter(s => game.photos[s.id]).length;
addEventListener('gl-lost', () => { game.save?.(); if (!DEV) window.BOOT?.fail('The graphics card dropped us. Your notebook is safe. Reload to fly on.'); });

async function boot() {
  const saved = DEV ? {} : await store.load(); for (const k of ['photos', 'heard', 'shots', 'found']) if (saved[k]) game[k] = saved[k]; Object.assign(game.settings, saved.settings);
  const LV = { low: 0, medium: 1, high: 2 }; quality.level = Q.has('q') ? clamp(+Q.get('q') | 0, 0, 2) : LV[game.settings.quality] ?? R.guessQuality();
  let ui = null; if (!DEV) { ui = (await import('./ui.js')).createUI({ root: document.getElementById('ui'), game }); ui.mode('title'); ui.loading(.04, 'Checking the oil'); await tick(); } window.BOOT?.done();
  let hush = false; const step = async (p, label) => { ui?.loading(p, label); await tick(); };
  const view = R.createView({ canvas, scene, camera, cabin }); game.view = view; const flight = game.flight = await createFlight(); ui?.route(flight.route);
  if (saved.s > 1500 && saved.s < flight.LEN - 3000) flight.set(saved.s);
  view.setHour(+Q.get('hour') || flight.hour); await view.open(); await step(.2, 'Unfolding the map');
  const terrain = game.terrain = await createTerrain({ scene, camera, view }), fx = game.fx = createFx({ scene }); flight.ground = terrain.heightAt; const sound = game.sound = { play() {}, ui() {}, shutter() {}, update() {}, start() {}, setMuted() {} };
  if (!DEV || Q.has('sound')) { const m = await load('./audio.js', 'audio'); if (m) Object.assign(game, { sound: m.createAudio() }); }
  const ctx = { THREE, scene, cabin, camera, view, terrain, flight, fx, ll, U, quality, items: game.items, boats: game.boats, say: (s, o) => hush ? 0 : game.pilot ? game.pilot.say(s, o) : console.info('pilot:', s), sound: (n, p, v = 1) => hush ? 0 : game.sound.play(n, p, v), rng }; const updaters = [];
  for (const [i, [path, name]] of MODULES.entries()) { const m = await load(`./${path}.js`, name); if (!m) continue; const t0 = performance.now(); try { const o = await m.create({ ...ctx, rng: rng(name.length * 977 + 5) }); if (o.items) game.items.push(...o.items); if (o.update) updaters.push(o); game[name] = o; } catch (e) { console.error('create', name, e.stack || e); } console.info(name, 'created in', Math.round(performance.now() - t0), 'ms'); await step(.3 + i * .04, ['Waking the whales', 'Counting sharks', 'Counting penguins', 'Listening for gulls', 'Lighting the lighthouses', 'Whitewashing the cottages', 'Waxing the surfboards', 'Packing the rusks'][i]); }
  const cm = await load('./cockpit.js', 'cockpit'); if (cm) try { const o = game.cockpit = cm.createCockpit({ ...ctx }); updaters.push(o); } catch (e) { console.error('cockpit', e.stack || e); } cabin.visible = !Q.has('cam');
  if (Q.has('s')) flight.set(+Q.get('s') * 1000);

  // ---- one frame of the world, the same for tests and for the game ----
  let t = +Q.get('t') || 20; U.uTime.value = t; const env = game.env = { dt: 0, t, hour: 7, pos: flight.pos, raised: false, zoom: 1, aim: view.focusAt, speed: 0, warp: 0, height: 150, shore: 0, yaw: 0, climb: 0, terrain, mode: 'dev' }, broken = new Set();
  const run = (o, dt) => { if (broken.has(o)) return; try { o.update?.(dt, t, env); } catch (e) { broken.add(o); if (o.group) o.group.visible = false; console.error('stopped', o.id || '', e.stack || e); } };
  function world(dt) {
    env.dt = dt; env.t = t; env.zoom = 50 / camera.fov; env.speed = flight.speed; env.warp = flight.warp; env.climb = flight.vel.y; env.mode = game.mode; env.height = flight.pos.y - terrain.heightAt(flight.pos.x, flight.pos.z); env.shore = terrain.shoreAt(flight.pos.x, flight.pos.z);
    U.uPlayer.value.copy(flight.pos); view.setHour(env.hour); driftWaves(t, camera); terrain.update(dt);
    for (const it of game.items) { const d = it.dist = it.center.distanceTo(camera.position), on = d < (it.reach ?? 3000); if (it.group) it.group.visible = on && it.visible !== 0 && !broken.has(it); if (on) run(it, dt); }
    for (const o of updaters) run(o, dt); fx.update();
  }
  if (DEV) return dev(); await play();

  // ---- tests: fixed cameras, time driven by hand ----
  async function dev() {
    game.mode = 'dev'; const cam = Q.get('cam')?.split(',').map(Number), look = Q.get('look')?.split(',').map(Number), eye = new THREE.Vector3();
    function frame(dt) {
      t += dt; game.time += dt; U.uTime.value = t; env.hour = Q.has('hour') ? +Q.get('hour') : flight.hour; if (!cam && !Q.has('still')) flight.update(dt, t, { slow: true });
      if (cam) { camera.position.set(cam[0], cam[1], cam[2]); camera.lookAt(cam[3], cam[4], cam[5]); view.focusAt.set(cam[3], cam[4], cam[5]); } else { camera.position.copy(flight.pos); const h = flight.heading + (look ? look[0] : -90) * Math.PI / 180, p = (look ? look[1] : -14) * Math.PI / 180; env.yaw = (look ? look[0] : -90) * Math.PI / 180; camera.quaternion.setFromEuler(new THREE.Euler(p, h, 0, 'YXZ')); view.focusAt.copy(camera.position).add(eye.set(-Math.sin(h), 0, -Math.cos(h)).multiplyScalar(Math.min(900, flight.pos.y / Math.tan(Math.max(.05, -p))))).setY(0); }
      camera.fov = +Q.get('fov') || 58; camera.updateProjectionMatrix(); camera.updateMatrixWorld(); world(dt); view.setLens(Q.has('focus') ? { focus: +Q.get('focus'), fov: camera.fov } : null); view.render(dt);
    }
    game.frame = frame; game.step = s => { for (let e = s; e > 0; e -= 1 / 30) frame(1 / 30); }; frame(0);
    window.settled = await terrain.settle(+Q.get('wait') || 12000); game.step(+Q.get('run') || 1); window.ready = true;
    if (Q.has('live')) { let last = performance.now(); view.renderer.setAnimationLoop(now => { frame(clamp((now - last) / 1000, .001, .05)); last = now; }); }
  }

  // ---- the game ----
  async function play() {
    const { createPlayer, mmOf } = await import('./player.js'), { createPhotographer } = await import('./photo.js'), { createPilot } = await import('./pilot.js'), { createApp } = await import('./app.js');
    fetch(new URL('../data/facts.json', import.meta.url)).then(r => r.json()).then(f => { game.facts = f; }).catch(() => {});
    const S = game.settings, A = game.actions, snd = () => game.sound, player = game.player = createPlayer({ camera, canvas, view, flight, terrain, ui, settings: S }), photo = game.photo = createPhotographer({ camera, view, items: game.items, terrain }), pilot = game.pilot = createPilot({ flight, ui, cockpit: game.cockpit, items: game.items, game });
    const app = createApp({ touch: () => document.documentElement.classList.contains('touch'), playing: () => game.mode === 'fly', back: () => { if (ui.reading) { ui.book(false); return true; } if (player.raised) { player.raise(false); return true; } return false; } });
    const setMode = m => { game.mode = m; ui.mode(m); player.setEnabled(m === 'fly'); };
    const save = async () => store.save({ photos: game.photos, heard: game.heard, shots: game.shots, settings: S, s: flight.s });
    game.save = save; const outside = game.cockpit?.exterior?.(); if (outside) { scene.add(outside); outside.visible = false; }
    function park() { const p = flight.path(0), h = flight.headingAt(120); if (outside) { outside.position.set(p.x, terrain.heightAt(p.x, p.z), p.z); outside.rotation.y = h + Math.PI; } return [p, h]; }

    // -- pictures --
    async function blur(url, dx, dy) { const i = new Image(); i.src = url; await i.decode(); const c = document.createElement('canvas'); c.width = i.width; c.height = i.height; const g = c.getContext('2d'), n = 9; for (let k = 0; k < n; k++) { g.globalAlpha = 1 / (k + 1); const q = k / (n - 1) - .5, m = 1 + Math.max(Math.abs(dx) / c.width, Math.abs(dy) / c.height); g.drawImage(i, dx * q - c.width * (m - 1) / 2, dy * q - c.height * (m - 1) / 2, c.width * m, c.height * m); } return c.toDataURL('image/jpeg', .86); }
    let shooting = false;
    async function shutter(again) {
      if (shooting || game.mode !== 'fly' || !player.raised) return; shooting = true;
      try {
        game.shots++; snd().shutter?.(again); ui.blink(); const move = photo.shake * 9, { x, y } = photo.smear, mm = mmOf(camera.fov); let url = view.capture(1080, 720); const r = await photo.judge(); if (move > 6) url = await blur(url, x * Math.min(move, 36), y * Math.min(move, 36));
        const s = r.id && byId[r.id], title = r.title || s?.name, place = pilot.place; store.add({ id: Date.now(), url, name: r.ok ? title : '', hour: flight.hour, place, mm });
        if (r.ok) {
          const old = game.photos[r.id], isNew = !old, extra = s.kind === 'extra', best = isNew || r.score > old.score; if (best) game.photos[r.id] = { url, title: r.title, score: r.score, stars: r.stars, special: r.special || !!old?.special, hour: flight.hour, place }; else if (r.special) old.special = true;
          ui.print({ url, name: title, stars: r.stars, text: (extra ? ['Not one for the notebook', ...r.notes] : r.notes).slice(0, 3).join('. ') + '.', isNew: isNew && !extra, secret: s.kind === 'secret' }); snd().ui?.(isNew && !extra ? (s.kind === 'secret' ? 'secret' : 'new') : best ? 'better' : 'tick'); if (r.stars === 5 && r.special && s.kind !== 'secret') snd().ui?.('great');
          if (isNew && s.kind === 'secret') pilot.say(SECRET[r.id], { urgent: true }); else if (isNew && !extra && count() === 1) pilot.say('First one in the book. That is how it starts.'); else if (isNew && !extra && count() === LISTED.length) pilot.say('That is all of them. Every single one. I have never had anyone do that.', { urgent: true }); else if (r.stars === 5 && !again) pilot.say(FIVE[game.shots % FIVE.length]);
        } else if (!again) ui.print({ url, text: r.why === 'far' ? `${s.name}, too small to count. Zoom in or wait until we are closer.` : r.why === 'hidden' ? 'Something is in the way.' : 'A picture for the camera roll.' }); save();
      } catch (e) { console.error(e.stack || e); } setTimeout(() => { shooting = false; }, again ? 40 : 160);
    }
    const FIVE = ['Now that one I would hang on my wall.', 'Lovely. My late husband would have stolen that one.', 'Oh, that is a good one.', 'You did that through an open window. Not bad.'], SECRET = { port_starboard: 'Port and Starboard. The two that emptied Shark Alley. People wait years for that, and you had the lens up.', gripen: 'From Overberg. He has eight tonnes of thrust and still he comes to look at my little aeroplane.', flying_dutchman: 'I did not see anything. You did not see anything. Keep the picture.', santa: 'It is the twenty-fourth. Even he gets a morning off.', proposal: 'Ag no, now I have something in my eye. Send them that picture.' };

    // -- what the player can ask for --
    // behind the veil: wait for the land below, and for the rest of the rehearsal; never longer than a few seconds
    async function arrive(most = 6000) { jumping = true; const t1 = performance.now(), since = () => performance.now() - t1; while (since() < most && (terrain.busy > 2 || since() < 900 || !game.rehearsed)) await new Promise(r => setTimeout(r, 100)); jumping = false; }
    Object.assign(A, {
      start() { if (game.mode !== 'title') return; snd().start?.(); snd().setMuted?.(!S.sound); snd().ui?.('click'); app.start(); ui.veil(true); setTimeout(async () => { ui.title(false); cabin.visible = true; if (outside) outside.visible = false; const air = flight.s > 1500; if (!air) flight.takeoff(); pilot.jumped(); player.rest(); setMode('fly'); player.lock(); await arrive(air ? 6000 : 3000); ui.veil(false); ui.teach('eye'); if (!air) pilot.say('Morning. Belts on, window open. You see to the pictures and I will see to the flying.', { urgent: true, hold: 13.5 }); else pilot.say('Where were we? Ah yes.', { urgent: true }); }, 520); },
      hint: () => pilot.hint(), hurry: on => { player.hurryTouch = on; }, press: on => player.press(on), raise: () => player.raise(!player.raised), zoomTo: mm => { if (player.raised) player.want = clamp(mm, LENS.min, LENS.max); },
      circle() { // round what is in the viewfinder, else what she last called, else what we are looking at
        const s = game.spotted, live = player.raised ? photo.subject?.a.center : s && s.center.distanceTo(flight.pos) < 1900 ? s.center : null, at = look.copy(live || (player.raised ? player.aim : view.focusAt)), d = at.sub(flight.pos).setY(0).length(); if (d > 1100) at.multiplyScalar(1100 / d); at.add(flight.pos);
        const left = pilot.where(at).h > 6 && pilot.where(at).h < 12, r = flight.circle(at.x, at.z, live); pilot.say(r === 'yes' ? left ? 'My side. I will bring her round so that you have it in your own window.' : ['Going round. Take your time.', 'Round we go.', 'One circle, on the house.'][game.shots % 3] : r === 'high' ? 'Not here, my dear. There is a mountain in the way.' : flight.orbit ? 'We are already in a turn, my dear.' : flight.s > 5000 ? 'Not now, we are coming in to land.' : 'Let me get her off the ground first.', { urgent: true }); },
      book: on => { if (game.mode === 'fly' || game.mode === 'title') ui.book(on); }, booked(on) { snd().ui?.('page'); player.setEnabled(!on && game.mode === 'fly'); if (on) { app.arm(); save(); } else if (game.mode === 'fly') player.lock(); else if (game.mode === 'landed' && !jumping) ui.again(); },
      jump(s) { jumping = true; ui.veil(true); setTimeout(async () => { player.raise(false); flight.set(Math.max(1600, s - 1500)); pilot.jumped(); player.rest(); if (game.mode === 'title') { snd().start?.(); snd().setMuted?.(!S.sound); ui.title(false); cabin.visible = true; if (outside) outside.visible = false; setMode('fly'); ui.teach('eye'); } else if (game.mode === 'landed') { game.landed = false; setMode('fly'); } await arrive(); ui.veil(false); save(); }, 520); },
      setting(k, v) { S[k] = v; if (k === 'sound') snd().setMuted?.(!v); save(); }, async wipe() { leaving = true; await store.clear(); location.reload(); },
      restart() { ui.veil(true); leaving = true; setTimeout(async () => { player.raise(false); flight.set(0); flight.takeoff(); game.heard = {}; pilot.reset(); game.landed = false; await save(); location.reload(); }, 500); },
    }); let jumping = false, leaving = false;
    player.onShutter = shutter; player.onRaise = up => { ui.camera(up); if (up && player.yaw > .35 && player.yaw < 2.6) pilot.say('I will lean back, shoot past me. Or ask me to circle, and it comes round to your own window.', { key: 'across' }); snd().ui?.(up ? 'raise' : 'lower'); if (up) app.arm(); };
    player.onKey = (k, rep) => { if (rep) return false; if (ui.reading) return false; if (k === 'KeyJ' || k === 'KeyN') { A.book(true); return true; } if (game.mode !== 'fly') return false; if (k === 'KeyC') A.circle(); else if (k === 'KeyH') A.hint(); else return false; return true; };
    addEventListener('resize', () => { camera.aspect = innerWidth / innerHeight; view.resize(); }); document.addEventListener('visibilitychange', () => { if (document.hidden && !leaving) save(); snd().pause?.(document.hidden); });

    // -- dress rehearsal: every kind of subject is built, compiled and drawn once, unseen, while the title is up or she taxis out, so that nothing stumbles
    // when it first comes by. Each visit draws the subject and then the real picture again within one task: only the second reaches the screen. --
    const DEAR = ['ocean_sunfish', 'short_tail_stingray', 'bronze_whaler', 'chacma_baboon', 'blue_crane']; // the drivers need longest for these: first, while the title still covers it
    async function rehearse(all = false) {
      const seen = new Set(), eye = new THREE.Vector3(), at = new THREE.Vector3(), nap = ms => new Promise(r => setTimeout(r, ms)), calm = () => game.mode === 'title' || jumping || flight.s < 1900 && flight.speed < 90 && !player.raised, log = game.rehearsal = [];
      const L = game.items.filter(it => byId[it.id] && !seen.has(it.id) && seen.add(it.id)).map(it => [it, flight.nearest(it.center.x, it.center.z, 0, flight.LEN).s]).sort((a, b) => a[1] - b[1]).map(a => a[0]).sort((a, b) => DEAR.includes(b.id) - DEAR.includes(a.id)), others = updaters.filter(o => o !== game.towns && o !== game.cockpit);
      // graphics drivers finish a material only when it is first drawn: whatever has a material not drawn yet is shown for this one picture, wherever it is
      const drawn = new Set(), land = new Set([terrain.group, game.towns?.group]), expose = () => { const undo = [], show = o => { for (let p = o; p && p !== scene; p = p.parent) if (!p.visible) { p.visible = true; undo.push(() => { p.visible = false; }); } if (o.frustumCulled) { o.frustumCulled = false; undo.push(() => { o.frustumCulled = true; }); } if (o.isInstancedMesh && !o.count) { o.count = 1; undo.push(() => { o.count = 0; }); } };
        const walk = o => { if (land.has(o)) return; if (o.material && o.geometry) for (const m of Array.isArray(o.material) ? o.material : [o.material]) { const k = m.uuid + !!o.isInstancedMesh + o.castShadow + !!o.instanceColor; if (!drawn.has(k)) { drawn.add(k); show(o); break; } } for (const c of o.children) walk(c); }; walk(scene); return () => { for (const f of undo.reverse()) f(); }; };
      const visit = (it, draw) => { const t0 = performance.now(); hush = true; const fov = camera.fov; eye.copy(flight.pos); try { at.copy(it.center); if (at.y < -100) return; flight.pos.set(at.x + 210, at.y + 130, at.z + 210); camera.position.copy(flight.pos); camera.lookAt(at); camera.fov = 12; camera.updateProjectionMatrix(); camera.updateMatrixWorld(); it.dist = 320; if (it.group) it.group.visible = true; U.uPlayer.value.copy(flight.pos); driftWaves(t, camera); env.dt = 1 / 60; for (let i = 0; i < 4; i++) { run(it, 1 / 60); for (const o of others) run(o, 1 / 60); } if (it.group) it.group.visible = it.visible !== 0;
        if (draw) { cabin.visible = false; view.focusAt.copy(at); view.setLens(null); const back = expose(); view.render(0); view.render(0); back(); } else view.warm(scene); } finally { flight.pos.copy(eye); hush = false; camera.fov = fov; cabin.visible = game.mode === 'fly'; frame(0); log.push([it.id, draw, Math.round(performance.now() - t0)]); } };
      // what stands on beaches and rocks is only placed once the land below it has arrived, so its materials are shown here on loose models
      const attic = new THREE.Group(), opts = { rng: rng(3), fx, quality }, show = async (path, f) => { try { const g = f(await import(path)); if (g) attic.add(g); } catch (e) { console.info('rehearsal without', path, e.message); } attic.updateMatrixWorld(true); await nap(30); }; attic.position.set(0, -400, 0); scene.add(attic);
      for (let i = 0; i < 60 && game.people && !game.people.kit?.ready; i++) await nap(50); const things = game.people?.crowds?.props; if (things) for (const k of ['surfboard', 'ball']) things.add(k, new THREE.Matrix4(), 0, -500, 0, new THREE.Color(1, 1, 1));
      if (game.people) await show('./scenery/people.js', m => m.buildModel('camp', opts).group);
      if (game.shore) { await show('./life/shorekit.js', m => { const o = new THREE.Mesh(new THREE.BoxGeometry(), m.rockMaterial()); o.castShadow = o.receiveShadow = true; return o; }); for (const n of ['cape_fur_seal', 'african_penguin', 'botriver_horse', 'chacma_baboon']) for (const lod of [0, 2]) await show('./life/shore.js', m => { const o = m.buildModel(n + '@all.' + lod, opts); o.update(0, 0); return o.group; }); }
      for (const it of L) { while (!all && !calm()) await nap(400); if (broken.has(it)) continue; visit(it, false); await nap(30); await view.warmed(); if (!all && !calm()) continue; visit(it, true); await nap(30); }
      attic.removeFromParent(); game.rehearsed = true;
    }

    // -- worth slowing down for: something ahead or beside us that is not yet well photographed --
    const nose = new THREE.Vector3(), rel = new THREE.Vector3(), CRUISE = { easy: 170, normal: 330, quick: 560 };
    function worth() { nose.set(-Math.sin(flight.heading), 0, -Math.cos(flight.heading)); for (const it of game.items) { const s = byId[it.id]; if (!s || !(it.dist < 1700)) continue; const p = game.photos[it.id]; if (p && S.pace !== 'easy' && (S.pace === 'quick' || p.stars > 3 && (!s.special || p.special))) continue; const a = rel.copy(it.center).sub(flight.pos).dot(nose); if (a > -420 && a < 1500) return true; } return false; }
    let hud = 0, keep = 0, lag = 0; const look = new THREE.Vector3();
    function frame(dt) {
      t += dt; U.uTime.value = t; const busy = ui.reading || jumping; if (!busy) game.time += dt;
      const near = game.mode === 'title' ? 2 : .8 + 4.2 * clamp(((env.height ?? 100) - 12) / 50) * (player.raised ? clamp(player.mm / 300, 1, 3) : 1); /* nothing stands that close to a long lens, and depth is finer for it */ if (Math.abs(camera.near - near) > .02) camera.near = near; // close to the runway the ground is nearer than five metres
      if (game.mode === 'title') { const [p, h] = park(), a = h - 2.45 + Math.sin(t * .045) * .22, r = 10.5, y = outside ? outside.position.y : p.y; camera.position.set(p.x - Math.sin(a) * r, y + 1.75, p.z - Math.cos(a) * r); const q = clamp((camera.aspect - 1.1) * 1.7, 0, 2.2); camera.lookAt(look.set(p.x + Math.sin(h) * 1.2 + Math.cos(a) * q, y + 2.35, p.z + Math.cos(h) * 1.2 - Math.sin(a) * q)); camera.fov = camera.aspect < 1 ? 74 : 46; camera.updateProjectionMatrix(); camera.updateMatrixWorld(); view.focusAt.set(p.x, y, p.z); cabin.visible = false; if (outside) { outside.visible = true; const prop = outside.userData.spin; prop?.(dt, t); } env.hour = 6.35; env.raised = false; }
      else { const slow = player.raised || !player.hurry && worth(); lag = terrain.busy > 8 ? lag + dt : 0; if (lag > 10) pilot.say('The coast is slow to unfold today. I will hold her back a little.', { key: 'net' }); // a slow connection
        if (!busy) flight.update(dt, t, { slow, raised: player.raised, hurry: player.hurry && !player.raised && lag < 5, cruise: lag > 5 ? 110 : CRUISE[S.pace] }); player.update(dt, t); env.hour = flight.hour; env.raised = player.raised; env.yaw = player.lookYaw; }
      env.vel = flight.vel; const was = photo.state; photo.update(dt, player.raised && game.mode === 'fly', player.aim); if (photo.state === 'locked' && was !== 'locked') snd().ui?.('focus'); player.target = photo.state === 'locked' && photo.subject && byId[photo.subject.id].kind !== 'places' && photo.kept > .45 ? photo.subject.a : null; player.slide = photo.takeSlide() || player.slide;
      world(dt); view.setLens(player.raised && game.mode === 'fly' ? { focus: photo.focus, fov: camera.fov } : null); snd().update?.(dt, camera, env);
      if (game.mode === 'fly') { if (!busy) pilot.update(dt); if ((hud -= dt) < 0 || player.raised) { hud = .1; const s = photo.subject; ui.hud({ hour: flight.hour, place: flight.airborne ? pilot.place : 'Stellenbosch Airfield', count: count(), pos: flight.pos, s: flight.s, warp: flight.warp, up: player.raised, frame: photo.frame(), mm: mmOf(camera.fov), shots: game.shots, state: photo.state, subject: s && s.clear > .3 && s.size > .015 ? { name: s.a.title || byId[s.id].name, x: s.cx, y: s.cy, w: s.w, h: s.h } : null }); } if ((keep += dt) > 20) { keep = 0; save(); } if (flight.done() && !game.landed) { game.landed = true; player.raise(false); setMode('landed'); snd().ui?.('finale'); ui.finale({ count: count(), shots: game.shots, stars: Object.values(game.photos).reduce((n, p) => n + p.stars, 0) }); flight.set(0); flight.speed = 0; store.save({ photos: game.photos, heard: {}, shots: game.shots, settings: S, s: 0 }); } }
      view.render(dt);
    }
    // Ease quality down if the machine struggles. A step that buys no speed (a display held at 30 frames, a busy processor) is taken back.
    let slowMs = 0, frames = 0, before = 0, stuck = false, steady = 0;
    function pace(ms) { if (stuck || S.quality !== 'auto' || Q.has('q') || document.hidden || ms > 250 || game.mode !== 'fly') return; if (++frames < 90) return; slowMs = lerp(slowMs || ms, ms, .02); if (frames < 330) return; frames = 90; const change = d => { view.adapt(d); frames = 0; slowMs = 0; steady = 0; }; if (before) { const gain = 1 - slowMs / before; before = 0; if (gain < .08 && slowMs > 24) { stuck = true; return change(1); } } if (slowMs > 24) { before = slowMs; return change(-1); } steady = slowMs < 17.6 ? steady + 1 : 0; if (slowMs < 13 || steady > 14) { steady = 0; if (view.adapt(1)) { frames = 0; slowMs = 0; } } }
    game.frame = frame; game.step = s => { for (let e = s; e > 0; e -= 1 / 30) frame(1 / 30); };
    const cont = flight.s > 1500; game.mode = 'title'; if (cont) { const keepS = flight.s; flight.set(0); frame(0); await terrain.settle(9000, p => ui.loading(.64 + p * .2, 'Waiting for first light')); flight.set(keepS); } else { frame(0); await terrain.settle(9000, p => ui.loading(.64 + p * .2, 'Waiting for first light')); }
    view.warm(scene); if (cabin) view.warm(cabin, cabin); await view.warmed(p => ui.loading(.84 + p * .14, 'Waiting for first light')); frame(1 / 60); view.setLens({ focus: 300, fov: 5 }); view.render(0); view.capture(1080, 720); view.probe([new THREE.Vector3(0, 1, 90)]); view.setLens(null); frame(1 / 60);
    ui.title(true, cont); ui.loading(1); window.ready = true; app.loaded(); if (Q.has('still')) return;
    rehearse();
    let last = performance.now(); view.renderer.setAnimationLoop(now => { const ms = now - last; last = now; pace(ms); frame(clamp(ms / 1000, .001, .05)); });
  }
}
if (!window.NOGO) boot().catch(e => { console.error(e.stack || e); if (DEV) return; if (BROKEN.test(e.message)) window.BOOT?.lost(); else window.BOOT?.fail(/webgl/i.test(e.message) ? 'This game needs WebGL 2. Turn on hardware acceleration in your browser, or try another browser.' : 'Something went wrong while loading. Reload the page to try again.'); });
