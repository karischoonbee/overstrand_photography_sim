// Real recordings: where they are, how they are unpacked, and the reel that plays the long ones.
// A reel never loops. It plays a passage from somewhere in one recording, and well before that ends it lets another passage,
// from another place or another recording, rise underneath. The files stay packed in memory; only the passages in use are unpacked.
const { sin, exp, max, min, PI, random } = Math, R = (a, b) => a + (b - a) * random();
const HOME = new URL('../assets/sound/', import.meta.url);
const UP = Float32Array.from({ length: 65 }, (_, i) => sin(i / 64 * PI / 2)), DOWN = UP.slice().reverse();

export async function openRecordings(low) {
  const list = (await (await fetch(new URL('index.json', HOME))).json()).files, packed = new Map(), rates = low ? [22050, 32000, 44100] : [32000, 44100];
  const got = new Set(), have = f => got.has(f.file);
  const fetched = f => { if (!packed.has(f.file)) packed.set(f.file, fetch(new URL(f.file, HOME)).then(r => { if (!r.ok) throw new Error(f.file); got.add(f.file); return r.arrayBuffer(); }).catch(e => { packed.delete(f.file); throw e; })); return packed.get(f.file); };
  async function unpack(f) { const data = await fetched(f); for (const sr of rates) try { return await new OfflineAudioContext(1, 1, sr).decodeAudioData(data.slice(0)); } catch (e) { if (sr === rates.at(-1)) throw e; } } // some browsers refuse the lower rates
  // a stretch of a recording as a buffer of its own, so that the rest can be forgotten. Phones get one channel
  function cut(b, from, len) { const sr = b.sampleRate, i0 = min(b.length - 1, max(0, from * sr | 0)), n = max(1, min(b.length - i0, len * sr | 0)), c = low ? 1 : b.numberOfChannels, o = new AudioBuffer({ length: n, sampleRate: sr, numberOfChannels: c }); for (let k = 0; k < c; k++) { const d = b.getChannelData(k).subarray(i0, i0 + n); if (low && b.numberOfChannels > 1) { const e = b.getChannelData(1).subarray(i0, i0 + n), m = o.getChannelData(0); for (let i = 0; i < n; i++) m[i] = (d[i] + e[i]) * .6; } else o.copyToChannel(d, k); } return o; }
  const roles = {}; for (const f of list) (roles[f.role] ||= []).push(f);
  return { list, roles, fetched, have, unpack, cut, whole: async f => { const b = await unpack(f); return low && b.numberOfChannels > 1 ? cut(b, 0, b.duration) : b; } };
}

// role: which recordings. pass: length of a passage in seconds. fade: how long one takes over from the other
export function reel(ctx, lib, role, out, { pass = [20, 38], fade = 4, vary = .03 } = {}) {
  const files = lib.roles[role] || [], g = ctx.createGain(); g.gain.value = 0; g.connect(out);
  let now = null, last = null, plan = null, busy = false, retry = 0, idle = 0, want = 0, rate = 1, fails = 0, clock = ctx.currentTime; const heard = [];
  // of two dozen possible passages the one heard least, and longest ago
  function choose() {
    let best = null, low = 1e9; const ready = fails ? files.filter(f => lib.have(f)) : files, from = ready.length ? ready : files;
    for (let i = 0; i < 24; i++) { const f = from[random() * from.length | 0], len = min(R(...pass), f.seconds - .2), at = random() * max(0, f.seconds - .1 - len); let cost = random() * .5 + (f === last && files.length > 1 ? 3 : 0); for (const h of heard) if (h.f === f) cost += max(0, min(at + len, h.to) - max(at, h.at)) * exp((h.t - ctx.currentTime) / 150); if (cost < low) { low = cost; best = { f, at, len }; } }
    return best;
  }
  async function follow() {
    busy = true; try {
      const { f, at, len } = plan || choose(); plan = null; const b = lib.cut(await lib.unpack(f), at, len), t = ctx.currentTime + .03, s = ctx.createBufferSource(), e = ctx.createGain(), own = (f.rate ?? 1) * R(1 - vary, 1 + vary), x = min(fade, b.duration * .3), level = f.gain ?? 1, o = now;
      s.buffer = b; e.gain.value = 0; s.playbackRate.value = own * rate; s.connect(e); e.connect(g); e.gain.setValueCurveAtTime(UP.map(v => v * level), t, x); s.start(t); s.onended = () => { s.disconnect(); e.disconnect(); if (now?.s === s) now = null; };
      now = { s, e, own, level, x, file: f.file, left: b.duration, leaving: false }; if (o) { leave(o, t, x); try { o.s.stop(t + x + .05); } catch { /* it has ended already */ } }
      last = f; fails = 0; heard.push({ f, at, to: at + len, t }); if (heard.length > 12) heard.shift(); plan = choose(); lib.fetched(plan.f).catch(() => { plan = null; }); // on its way long before it is wanted
    } catch { plan = null; retry = ctx.currentTime + min(60, 3 * 2 ** fails++); } busy = false;
  }
  function leave(o, t, x) { if (o.leaving) return; o.leaving = true; o.e.gain.cancelScheduledValues(t); o.e.gain.setValueCurveAtTime(DOWN.map(v => v * o.level), t, x); }
  return { g, files, get playing() { return now && !now.leaving ? now.file : undefined; }, get failed() { return fails > 0 && !now; }, get want() { return want; },
    set(v, k = .6) { if (Math.abs(v - want) < 1e-3 * want + 1e-5) return; want = v; g.gain.setTargetAtTime(v, ctx.currentTime, k); },
    speed(r, k = .8) { if (Math.abs(r - rate) < 5e-4) return; rate = r; if (now) now.s.playbackRate.setTargetAtTime(r * now.own, ctx.currentTime, k); },
    tick() { const t = ctx.currentTime, dt = max(0, t - clock); clock = t; let rest = 0; if (now) { const v = now.own * rate; now.left -= dt * v; rest = now.left / v; if (!now.leaving && rest < now.x * .5 + .3 && rest > .15) leave(now, t + .01, rest - .1); } // what is left is counted in recording, not in minutes: the propeller speeds up on the way. And nothing ever stops while still loud
      if (!files.length || busy) return; idle = want > .002 ? 0 : idle + dt;
      if (idle > 12) { if (now) { try { now.s.stop(); } catch { /* ended */ } now = null; } } // silent for a while: give the memory back
      else if (idle === 0 && t >= retry && (!now || rest < now.x + 2.5)) lib.busy = follow(); } };
}
