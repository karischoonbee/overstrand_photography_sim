// The birds of the coast: gannets, cormorants, oystercatchers, pelicans, flamingos, blue cranes, and kelp gulls everywhere.
// One loft for head, neck and body, wings of real feathers, all posed in the vertex shader and drawn from one pool per species.
// The way of building a bird from curves and separate vanes grew out of birdkit.js in Mabamba by soldierinwhite (GPL-3.0).
import * as THREE from 'three';
import { U, quality, rng as makeRng, clamp, lerp, smooth, damp, noise2, angleDelta } from '../shared.js';

const PI = Math.PI, TAU = PI * 2, G = 9.81;
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const lin = h => { const c = new THREE.Color(h); return [c.r, c.g, c.b]; }, srgb = h => { const n = parseInt(h.slice(1), 16); return [(n >> 16) / 255, (n >> 8 & 255) / 255, (n & 255) / 255]; };
const mix3 = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
// monotone cubic through [x, y] pairs: outlines never overshoot
function curve(pts) {
  const n = pts.length, X = pts.map(p => p[0]), Y = pts.map(p => p[1]), d = [], m = [];
  for (let i = 0; i < n - 1; i++) d[i] = (Y[i + 1] - Y[i]) / (X[i + 1] - X[i]);
  m[0] = d[0]; m[n - 1] = d[n - 2]; for (let i = 1; i < n - 1; i++) m[i] = d[i - 1] * d[i] <= 0 ? 0 : 2 * d[i - 1] * d[i] / (d[i - 1] + d[i]);
  return x => { if (x <= X[0]) return Y[0]; if (x >= X[n - 1]) return Y[n - 1]; let i = 0; while (x > X[i + 1]) i++; const h = X[i + 1] - X[i], t = (x - X[i]) / h, t2 = t * t, t3 = t2 * t; return Y[i] * (2 * t3 - 3 * t2 + 1) + m[i] * h * (t3 - 2 * t2 + t) + Y[i + 1] * (3 * t2 - 2 * t3) + m[i + 1] * h * (t3 - t2); };
}

// ------------------------------------------------------------------ species ------------------------------------------------------------------
// body stations: [a metres behind the bill tip, half width, height above axis, depth below axis, axis y]; head: a < aH, neck: aH..aN (posed as a Bezier), trunk behind.
// neck poses (fly, stand, feed): three control points [forward, up] from the neck base, then the angle of the head.
// wing: L metres from shoulder to tip, fw where the wrist is, le/te leading and trailing edge, cov: share of the chord under the coverts.
const W0 = [.93, .93, .91];
const SPECIES = {
  cape_gannet: {
    span: 1.78, glow: .06, aH: .20, aN: .34, a0: .42, hz: 3.6, seed: 11,
    body: [[0, .002, .002, .002, -.007], [.03, .007, .007, .008, -.003], [.07, .0105, .012, .0135, 0], [.10, .0145, .0175, .018, 0], [.117, .022, .0235, .0225, .001], [.145, .0315, .0315, .031, .003], [.175, .034, .0325, .034, .002], [.21, .034, .032, .035, 0], [.27, .044, .039, .046, -.002], [.34, .066, .053, .064, -.004], [.42, .083, .063, .08, -.006], [.50, .084, .061, .078, -.006], [.58, .068, .052, .062, -.003], [.66, .043, .036, .040, 0], [.73, .021, .018, .018, .003], [.78, .004, .004, .004, .004]],
    neck: [[[.047, .002], [.094, .004], [.14, .004], -.03], [[.06, .04], [.05, .12], [.085, .165], .02], [[.05, .002], [.10, -.005], [.13, -.035], -.75]],
    wing: { x: .052, y: .028, z: .035, L: .84, fw: .40, le: [[0, .055], [.2, .075], [.38, .098], [.5, .085], [.68, .028], [.85, -.062], [1, -.185]], te: [[0, -.125], [.2, -.108], [.4, -.098], [.6, -.122], [.8, -.165], [.93, -.198], [1, -.20]], cov: .52, sec: 16, prim: 10, pw: .034, sharp: .85 },
    wingCol(f, c) { const w = smooth(.50, .43, f - (1 - c) * .06); return [mix3([.012, .011, .012], W0, w), mix3([.016, .015, .015], W0, smooth(.54, .47, f))]; }, flightCol: () => [[.012, .011, .012], [.02, .018, .018]],
    tail: { n: 12, z: -.29, y: .003, len: .20, mid: .075, spread: .26, w: .034, sharp: 1, col: () => [.011, .011, .012] },
    legs: { x: .026, y: -.055, z: -.09, l1: .05, l2: .06, r: .006, web: .06, col: '#1d2422', tuck: 1 }, stand: .12, eye: { a: .137, h: .22, r: .0068, iris: '#d6e4e6', ring: '#5fa9cf', rw: 1.75 },
    paint(a, p, h, m) { // golden head, blue-grey bill ruled with black, bare black skin round it
      const white = [.965, .96, .945], gold = srgb('#e3ae52'), cream = srgb('#efd09a'), bill = srgb('#b4c5cf'), black = [.05, .05, .055];
      if (a < .104 - .012 * Math.max(0, h) * (1 - h)) { let c = mix3(bill, srgb('#8fa6b5'), smooth(.02, 0, a)); const gape = Math.abs(h + .12) < .05 + .02 * (a < .02) ? 1 : 0; c = mix3(c, black, gape * .9); c = mix3(c, black, smooth(.05, .02, Math.abs(h - .52)) * smooth(.02, .035, a) * .75); return mix3(c, black, smooth(.096, .102, a) * .95); }
      let c = mix3(gold, cream, smooth(.17, .25, a + (1 - h) * .012)); c = mix3(c, white, smooth(.215, .335, a + .03 * (m - .5) - h * .02));
      c = mix3(c, black, smooth(.115, .109, a) * smooth(-1, .1, h)); // lores
      c = mix3(c, black, smooth(-.955, -.975, h) * smooth(.25, .235, a)); return c;
    },
  },
  cape_cormorant: {
    span: 1.09, aH: .105, aN: .255, a0: .34, hz: 5.2, seed: 12, rough: .5,
    body: [[0, .0025, .004, .003, -.004], [.01, .004, .005, .004, 0], [.035, .0055, .006, .0065, 0], [.052, .009, .010, .012, 0], [.068, .0165, .0165, .017, .002], [.085, .018, .0165, .018, .001], [.105, .0165, .015, .0165, 0], [.16, .019, .018, .019, 0], [.215, .029, .027, .030, 0], [.255, .043, .036, .044, -.002], [.32, .058, .043, .058, -.005], [.40, .058, .043, .058, -.004], [.46, .044, .035, .044, 0], [.52, .022, .02, .021, .004], [.55, .004, .004, .004, .004]],
    neck: [[[.05, .0], [.10, .018], [.148, .026], -.02], [[.07, .02], [.02, .12], [.06, .165], .05], [[.05, .0], [.10, .015], [.14, .01], -.3]],
    wing: { x: .036, y: .02, z: .02, L: .51, fw: .42, le: [[0, .045], [.2, .06], [.40, .078], [.55, .068], [.75, .03], [.9, -.018], [1, -.075]], te: [[0, -.125], [.2, -.118], [.42, -.105], [.65, -.115], [.85, -.125], [.95, -.115], [1, -.09]], cov: .55, sec: 14, prim: 10, pw: .029, sharp: .5 },
    wingCol: (f, c) => [mix3([.017, .020, .020], [.030, .034, .030], c * .6), [.022, .021, .020]], flightCol: () => [[.014, .0145, .015], [.026, .025, .024]],
    tail: { n: 12, z: -.175, y: .004, len: .135, mid: .035, spread: .30, w: .024, sharp: .5, col: () => [.013, .013, .013] },
    legs: { x: .02, y: -.04, z: -.10, l1: .035, l2: .05, r: .005, web: .05, col: '#141414', tuck: 1 }, eye: { a: .064, h: .42, r: .0038, iris: '#3ec4b2', ring: '#1a2524', rw: 1.4 },
    paint(a, p, h, m) { const base = mix3(srgb('#20262a'), srgb('#2f4140'), clamp(m * 1.2 - .2)); if (a < .05) return mix3(srgb('#3a3c3c'), srgb('#191b1c'), smooth(.2, .6, h)); let c = mix3(base, srgb('#e39b2c'), smooth(.077, .068, a - h * .004) * smooth(.30, .05, h)); return mix3(c, srgb('#3a322c'), smooth(-.2, -.8, h) * smooth(.1, .16, a) * .4); },
  },
  kelp_gull: {
    span: 1.35, aH: .115, aN: .185, a0: .27, hz: 3.0, seed: 13, glow: .045,
    body: [[0, .0025, .003, .003, -.008], [.012, .0045, .007, .005, -.003], [.035, .006, .0085, .011, 0], [.052, .0095, .0125, .0125, .001], [.068, .0215, .0225, .021, .003], [.09, .0275, .0265, .0265, .003], [.115, .0285, .026, .029, .001], [.15, .039, .033, .041, -.002], [.185, .053, .042, .054, -.004], [.25, .069, .051, .069, -.007], [.32, .069, .049, .067, -.006], [.39, .051, .039, .049, -.002], [.45, .027, .023, .025, .003], [.49, .004, .004, .004, .004]],
    neck: [[[.024, .002], [.047, .006], [.07, .008], -.02], [[.03, .025], [.03, .055], [.05, .085], 0], [[.024, 0], [.045, -.004], [.064, -.018], -.6]],
    wing: { x: .044, y: .026, z: .03, L: .63, fw: .41, le: [[0, .045], [.2, .074], [.39, .105], [.52, .09], [.7, .035], [.86, -.04], [1, -.145]], te: [[0, -.115], [.2, -.098], [.41, -.078], [.6, -.098], [.8, -.135], [.93, -.158], [1, -.16]], cov: .56, sec: 14, prim: 10, pw: .029, sharp: .7 },
    wingCol: (f, c) => [mix3(mix3([.020, .021, .023], [.027, .029, .032], c), W0, 0), W0], flightCol(f, r, prim) { const tip = prim ? smooth(.93, .985, r) : smooth(.74, .80, r); return [mix3([.019, .020, .022], W0, tip), mix3(prim ? [.10, .105, .115] : [.40, .42, .44], W0, tip)]; },
    tail: { n: 12, z: -.175, y: .004, len: .13, mid: .006, spread: .36, w: .034, sharp: .25, col: () => W0 },
    legs: { x: .022, y: -.045, z: -.06, l1: .05, l2: .065, r: .0045, web: .042, col: '#b9ad62', tuck: 1 }, stand: .10, eye: { a: .074, h: .36, r: .0048, iris: '#d9cf9a', ring: '#c9502a', rw: 1.35 },
    paint(a, p, h, m) { const white = [.97, .97, .955]; if (a < .053 - .004 * h) { let c = mix3(srgb('#f1bd2e'), srgb('#f6d978'), smooth(.01, 0, a)); c = mix3(c, srgb('#d3341f'), smooth(.0075, .004, Math.hypot(a - .015, (h + .55) * .012))); return mix3(c, srgb('#7a5a20'), Math.abs(h + .18) < .05 ? .6 : 0); } const back = smooth(-.02, .10, h - .22 + .1 * (m - .5)) * smooth(.165, .195, a + (h < .5 ? -.01 : 0)) * smooth(.425, .395, a); return mix3(white, srgb('#24272a'), back); },
  },
  african_oystercatcher: {
    span: .84, aH: .115, aN: .165, a0: .225, hz: 6.6, seed: 14, rough: .62,
    body: [[0, .0022, .004, .004, -.001], [.02, .003, .0045, .0045, 0], [.055, .0045, .005, .0055, 0], [.068, .0085, .009, .009, 0], [.082, .0175, .0185, .017, .002], [.10, .0205, .0195, .020, .001], [.115, .0195, .018, .0195, 0], [.14, .025, .023, .027, -.001], [.165, .037, .031, .039, -.003], [.215, .050, .038, .052, -.006], [.275, .049, .037, .049, -.005], [.33, .032, .027, .032, 0], [.37, .013, .013, .013, .003], [.39, .003, .003, .003, .003]],
    neck: [[[.017, .001], [.034, .003], [.05, .004], -.05], [[.026, .02], [.012, .05], [.036, .072], -.22], [[.028, -.005], [.052, -.03], [.045, -.055], -1.15]],
    wing: { x: .034, y: .018, z: .022, L: .386, fw: .40, le: [[0, .032], [.2, .046], [.38, .062], [.52, .054], [.7, .022], [.86, -.024], [1, -.092]], te: [[0, -.088], [.2, -.076], [.4, -.062], [.6, -.074], [.8, -.092], [.93, -.102], [1, -.10]], cov: .55, sec: 13, prim: 10, pw: .021, sharp: .8 },
    wingCol: () => [[.016, .016, .017], [.022, .021, .020]], flightCol: () => [[.012, .012, .012], [.030, .028, .026]],
    tail: { n: 10, z: -.13, y: .003, len: .085, mid: .008, spread: .28, w: .019, sharp: .2, col: () => [.013, .013, .013] },
    legs: { x: .018, y: -.035, z: -.035, l1: .048, l2: .066, r: .0045, toes: .034, col: '#d8604f', trail: 1.72 }, stand: .06, eye: { a: .086, h: .30, r: .0042, iris: '#e8361c', ring: '#f0552e', rw: 1.55 },
    paint(a, p, h, m) { if (a < .070) return mix3(srgb('#ea4322'), srgb('#f3823c'), smooth(.02, 0, a) * .7 + smooth(.05, .066, a) * .15); return mix3(srgb('#17181a'), srgb('#26262a'), m * .7); },
  },
  great_white_pelican: {
    span: 2.95, glow: .07, aH: .50, aN: .95, a0: 1.17, hz: 1.9, seed: 15,
    body: [[0, .007, .005, .006, -.010], [.012, .012, .006, .009, -.003], [.05, .014, .0065, .013, 0], [.18, .018, .009, .032, 0], [.31, .024, .014, .052, .003], [.375, .032, .024, .052, .008], [.41, .043, .038, .050, .012], [.45, .048, .044, .046, .012], [.50, .044, .041, .045, .006], [.60, .044, .044, .044, 0], [.78, .058, .056, .058, 0], [.95, .112, .10, .12, 0], [1.10, .158, .122, .155, -.004], [1.28, .155, .118, .148, -.004], [1.44, .108, .086, .10, .004], [1.55, .056, .046, .05, .014], [1.63, .008, .008, .008, .018]],
    neck: [[[.40, -.13], [-.16, .13], [.13, .165], -.12], [[.38, -.02], [-.12, .22], [.10, .40], -.35], [[.3, -.1], [.1, .2], [.25, .25], -.6]],
    wing: { x: .10, y: .05, z: .05, L: 1.375, fw: .44, le: [[0, .10], [.2, .135], [.43, .185], [.55, .17], [.75, .10], [.9, .015], [1, -.09]], te: [[0, -.30], [.2, -.275], [.44, -.225], [.65, -.235], [.85, -.23], [.95, -.20], [1, -.13]], cov: .52, sec: 24, prim: 10, pw: .058, sharp: .45, finger: 1 },
    wingCol(f, c) { const w = smooth(.60, .50, f - (1 - c) * .05); return [mix3([.014, .013, .014], [.92, .89, .84], w), [.9, .87, .82]]; }, flightCol: () => [[.013, .012, .013], [.022, .02, .021]],
    tail: { n: 16, z: -.40, y: .018, len: .17, mid: .03, spread: .5, w: .045, sharp: .15, col: () => [.88, .85, .80] },
    legs: { x: .06, y: -.10, z: -.17, l1: .08, l2: .12, r: .012, web: .12, col: '#e5a08c', trail: 1.62, tuck: .5 }, eye: { a: .405, h: .30, r: .0078, iris: '#6b2016', ring: '#f3c3a0', rw: 2.1 },
    paint(a, p, h, m) { const white = mix3([.965, .945, .905], srgb('#f4d3bd'), clamp(.25 + (m - .5) * .5)); if (a < .39 - .012 * h) { const up = mix3(srgb('#8fa5b4'), srgb('#c9a79c'), smooth(.35, .8, h)); let c = mix3(srgb('#f1b63a'), srgb('#e59a35'), m * .6), k = smooth(.05, .16, h); c = mix3(c, up, k); return mix3(c, srgb('#d8602f'), smooth(.02, .008, a)); } let c = mix3(white, srgb('#f0b795'), smooth(.428, .41, a) * smooth(.75, .45, Math.abs(h - .25)) * .85); return mix3(c, srgb('#e8c272'), smooth(.10, 0, Math.abs(a - 1.0)) * smooth(.1, -.7, h) * .5); },
  },
  greater_flamingo: {
    span: 1.55, glow: .06, aH: .165, aN: .785, a0: .97, hz: 3.7, seed: 16,
    body: [[0, .003, .004, .004, -.060], [.025, .008, .011, .011, -.050], [.055, .012, .017, .015, -.026], [.085, .0135, .018, .016, -.008], [.11, .019, .021, .021, 0], [.135, .023, .0245, .025, 0], [.165, .0175, .019, .0205, -.004], [.24, .0148, .015, .0155, 0], [.5, .0158, .016, .0165, 0], [.67, .023, .022, .026, 0], [.785, .056, .05, .062, -.006], [.87, .098, .078, .105, -.014], [.97, .116, .09, .122, -.014], [1.08, .096, .078, .096, -.004], [1.18, .046, .04, .045, .01], [1.24, .006, .006, .006, .015]],
    neck: [[[.2, .015], [.42, .0], [.615, -.05], -.10], [[.34, -.06], [-.17, .40], [.10, .50], -.28], [[.34, .06], [.36, -.36], [.14, -.665], -2.65]],
    wing: { x: .072, y: .035, z: .03, L: .70, fw: .42, le: [[0, .06], [.2, .082], [.41, .108], [.55, .095], [.74, .04], [.88, -.025], [1, -.13]], te: [[0, -.185], [.2, -.170], [.42, -.142], [.62, -.158], [.82, -.175], [.94, -.175], [1, -.15]], cov: .60, sec: 18, prim: 10, pw: .038, sharp: .6 },
    wingCol(f, c) { const hand = smooth(.72, .84, f); return [mix3(mix3([.76, .19, .20], [.86, .47, .44], smooth(.35, 1, c) * .6 + smooth(.14, 0, f) * .9), [.013, .012, .013], hand), mix3([.74, .15, .19], [.02, .018, .02], hand)]; }, flightCol: () => [[.012, .011, .012], [.02, .017, .018]],
    tail: { n: 10, z: -.24, y: .014, len: .09, mid: .01, spread: .36, w: .026, sharp: .3, col: () => [.86, .62, .60] },
    legs: { x: .032, y: -.085, z: -.03, l1: .35, l2: .37, r: .0072, web: .055, col: '#e88797', trail: 1.60 }, eye: { a: .122, h: .30, r: .0042, iris: '#e9d77e', ring: '#eab3b3', rw: 1.4 },
    paint(a, p, h, m) { const body = mix3(srgb('#f8d9d0'), srgb('#f0b0aa'), clamp((m - .4) * 1.4)), neck = mix3(srgb('#f7cdc5'), srgb('#efa5a2'), clamp(m * .8)); if (a < .10) { const pk = mix3(srgb('#ef9ca6'), srgb('#f3c7c3'), smooth(.08, .1, a)); return mix3(pk, [.05, .045, .05], smooth(.047, .036, a)); } return mix3(neck, body, smooth(.7, .82, a)); },
  },
  blue_crane: {
    span: 1.95, glow: .04, aH: .15, aN: .52, a0: .70, hz: 2.9, seed: 17,
    body: [[0, .0025, .003, .003, -.003], [.03, .0055, .006, .006, 0], [.07, .009, .0095, .009, 0], [.085, .017, .0165, .0145, .002], [.108, .027, .0285, .023, .003], [.13, .028, .026, .024, .001], [.15, .0205, .018, .0195, -.003], [.21, .0165, .0165, .0165, 0], [.32, .019, .019, .019, 0], [.43, .029, .028, .031, 0], [.52, .062, .054, .068, -.006], [.60, .096, .076, .102, -.012], [.71, .108, .084, .112, -.012], [.82, .088, .07, .088, -.002], [.92, .045, .038, .044, .01], [.98, .006, .006, .006, .014]],
    neck: [[[.12, .008], [.25, .004], [.368, -.01], -.04], [[.15, .03], [.0, .22], [.05, .345], -.08], [[.18, .05], [.24, -.16], [.13, -.30], -1.55]],
    wing: { x: .066, y: .035, z: .035, L: .905, fw: .47, le: [[0, .07], [.2, .096], [.45, .13], [.58, .12], [.78, .07], [.92, .005], [1, -.07]], te: [[0, -.25], [.2, -.225], [.46, -.175], [.65, -.175], [.85, -.165], [.95, -.14], [1, -.10]], cov: .55, sec: 18, prim: 10, pw: .042, sharp: .4, finger: 1 },
    wingCol: (f, c) => [mix3([.315, .342, .362], [.40, .425, .440], c * .8), [.43, .455, .465]], flightCol(f, r, prim) { return prim ? [mix3([.10, .125, .145], [.035, .04, .047], r), [.13, .145, .16]] : [mix3([.265, .285, .30], [.026, .03, .036], smooth(.35, .8, r)), [.2, .225, .25]]; },
    tail: { n: 12, z: -.25, y: .014, len: .20, mid: .02, spread: .26, w: .042, sharp: .2, col: () => [.075, .09, .105] },
    legs: { x: .034, y: -.075, z: -.03, l1: .25, l2: .30, r: .0082, toes: .075, col: '#26272a', trail: 1.60 }, stand: .16, eye: { a: .10, h: .12, r: .0055, iris: '#3b1c10', ring: '#c9cdcc', rw: 1.3 }, plume: 1,
    paint(a, p, h, m) { const grey = mix3(srgb('#9aa3a9'), srgb('#b3babd'), m); if (a < .077) return mix3(srgb('#c2ad98'), srgb('#d9b9a8'), smooth(.06, .04, a)); let c = mix3(srgb('#f3f3ef'), srgb('#dfe5e7'), m * .5); c = mix3(c, srgb('#8f9ca6'), smooth(.125, .16, a + (h < 0 ? .0 : -.012)) * .8); return mix3(c, grey, smooth(.2, .32, a)); },
  },
};

// ------------------------------------------------------------------ geometry ------------------------------------------------------------------
// attributes: aB (part, coordinate along that part, side, -): 0 trunk and tail, 1 neck and head, 2 wing, 3 folded wing, 4 leg. aU: colour of the underside.
const AT = { w: 1024, h: 512 }, BODY = [6, 6, 250, 500], COV = [272, 6, 744, 244], FEA = [272, 262, 124, 244], FLAT = [440, 380]; // pixel rectangles in the atlas
const uvIn = (r, u, v) => [(r[0] + 1 + u * (r[2] - 2)) / AT.w, 1 - (r[1] + 1 + v * (r[3] - 2)) / AT.h], FLATUV = [(FLAT[0]) / AT.w, 1 - FLAT[1] / AT.h];
const alongV = (S, a) => { const e = S.body[S.body.length - 1][0]; return a < S.aH ? .5 * a / S.aH : .5 + .5 * (a - S.aH) / (e - S.aH); }, alongA = (S, v) => { const e = S.body[S.body.length - 1][0]; return v < .5 ? v * 2 * S.aH : S.aH + (v - .5) * 2 * (e - S.aH); };

class Build {
  constructor() { this.p = []; this.n = []; this.t = []; this.c = []; this.u = []; this.b = []; this.i = []; }
  vert(p, n, t, c, u, b) { this.p.push(p[0], p[1], p[2]); this.n.push(n[0], n[1], n[2]); this.t.push(t[0], t[1]); this.c.push(c[0], c[1], c[2]); this.u.push(u[0], u[1], u[2]); this.b.push(b[0], b[1], b[2], 0); return this.p.length / 3 - 1; }
  // rows x cols of { p, q?, t, c, u, b }: normals from q (or p) by differences. ring: columns close on themselves
  sheet(R, C, f, flip = false, ring = false) {
    const g = []; for (let i = 0; i <= R; i++) for (let j = 0; j <= C; j++) g.push(f(i / R, j / C, i, j)); const at = (i, j) => g[i * (C + 1) + j], base = this.p.length / 3;
    for (let i = 0; i <= R; i++) for (let j = 0; j <= C; j++) {
      const o = at(i, j), P = x => x.q || x.p, a = P(at(Math.max(0, i - 1), j)), b = P(at(Math.min(R, i + 1), j)), c = P(at(i, j > 0 ? j - 1 : ring ? C - 1 : 0)), d = P(at(i, j < C ? j + 1 : ring ? 1 : C));
      const e = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], h = [d[0] - c[0], d[1] - c[1], d[2] - c[2]]; let n = [h[1] * e[2] - h[2] * e[1], h[2] * e[0] - h[0] * e[2], h[0] * e[1] - h[1] * e[0]], l = Math.sqrt(n[0] * n[0] + n[1] * n[1] + n[2] * n[2]) || 1; if (flip) l = -l;
      this.vert(o.p, o.n || [n[0] / l, n[1] / l, n[2] / l], o.t, o.c, o.u || o.c, o.b);
    }
    for (let i = 0; i < R; i++) for (let j = 0; j < C; j++) { const a = base + i * (C + 1) + j, b = a + 1, c = a + C + 1, d = c + 1; if (flip) this.i.push(a, c, b, b, c, d); else this.i.push(a, b, c, b, d, c); }
  }
  done() {
    const g = new THREE.BufferGeometry(), u16 = a => { const o = new Uint16Array(a.length); for (let i = 0; i < a.length; i++) o[i] = clamp(a[i]) * 65535; return new THREE.BufferAttribute(o, 3, true); };
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(this.t, 2));
    g.setAttribute('color', u16(this.c)); g.setAttribute('aU', u16(this.u)); g.setAttribute('aB', new THREE.Float32BufferAttribute(this.b, 4)); g.setIndex(this.i); return g;
  }
}
const ONE = [1, 1, 1];
function profile(S) { const k = [1, 2, 3, 4].map(i => curve(S.body.map(s => [s[0], s[i]]))); return { w: k[0], u: k[1], d: k[2], y: k[3], end: S.body[S.body.length - 1][0] }; }
// a vane from base to tip in the wing plane. lift: which edge rides on its neighbour
function vane(B, a, b, wid, o) {
  const R = o.rows, dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2], L = Math.sqrt(dx * dx + dy * dy + dz * dz), sx = dz / L, sz = -dx / L, sh = o.sharp ?? .3, cols = o.cols ?? 2;
  B.sheet(R, cols, (r, c) => {
    r = 1 - Math.pow(1 - r, 1.9); const e = c * 2 - 1, body = Math.pow(clamp(r / .25), .5) * .3 + .7, end = Math.max((1 - sh) * .42, 1 - Math.pow(clamp((r - (.93 - sh * .55)) / (sh * .55 + .07)), 2.2)), w = wid * .5 * body * Math.max(.05, end) * (o.finger ? 1 - .38 * smooth(.45, .72, r) : 1), y = -e * o.tilt * wid + (o.curl || 0) * r * r * L - Math.abs(e) * wid * .05;
    const p = [a[0] + dx * r + sx * e * w, a[1] + dy * r + y, a[2] + dz * r + sz * e * w], [ct, cu] = o.col(r, e), k = e * (o.lee ?? 1);
    return { p, n: norm([-(o.tilt * 1.3 + e * .16) * sx * (o.ny || 1), 1, -(o.tilt * 1.3 + e * .16) * sz * (o.ny || 1)]), t: uvIn(FEA, k * .5 + .5, r), c: ct, u: cu || ct, b: o.b(p) };
  }, true);
}
const norm = v => { const l = Math.sqrt(v[0] * v[0] + v[1] * v[1] + v[2] * v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };

// lod 0 full, 1 middle, 2 a few dozen triangles
function* buildGeometry(S, lod) {
  const B = new Build(), F = profile(S), W = S.wing, LE = curve(W.le), TE = curve(W.te), r = makeRng(S.seed);
  // ---- head, neck and body ----
  const long = S.aN - S.aH > .3, hd = [12, 6, 2][lod], nk = [long ? 16 : 6, long ? 9 : 3, long ? 4 : 1][lod], tr = [13, 7, 4][lod], C = [16, 8, 4][lod], R = hd + nk + tr;
  B.sheet(R, C, (_, c, i) => {
    let a, s, part = 1, z; if (i <= hd) { const k = i / hd; a = S.aH * (lod < 2 ? lerp(k, k * k, .12) : k); s = 1; z = S.aH - a; } else if (i < hd + nk) { s = 1 - (i - hd) / nk; a = S.aH + (S.aN - S.aH) * (1 - s); z = 0; } else { s = 0; a = lerp(S.aN, F.end, (i - hd - nk) / tr); part = 0; z = S.a0 - a; }
    const t = c * TAU, fat = long && part ? 1 + [0, .55, 1.3][lod] * smooth(0, .3, s) * smooth(S.aH * .5, S.aH, a) : 1, x = F.w(a) * fat * Math.sin(t), co = Math.cos(t), y = F.y(a) + (co > 0 ? F.u(a) : F.d(a)) * fat * co, f = c < .5 ? c * 2 : 2 - c * 2;
    return { p: [x, y, z], q: [x, y, -a], t: uvIn(BODY, f, alongV(S, a)), c: ONE, b: [part, s, 0] };
  }, false, true);
  if (lod < 2) yield;
  // ---- wings ----
  const wx = f => W.x + f * W.L, chord = f => LE(f) - TE(f), arch = f => .018 * W.L * Math.sin(Math.min(1, f * 1.25) * PI * .62), CV = W.cov;
  for (const sd of [1, -1]) {
    const M = p => [p[0] * sd, p[1], p[2]], wb = p => [2, clamp((Math.abs(p[0]) - W.x) / W.L, 0, 1), sd];
    if (lod === 0) {
      const NF = 15, prof = [[1, 0], [.86, .60], [.62, 1], [.3, .8], [0, .22], [0, -.14], [.4, -.3], [.8, -.32], [1, 0]]; // section: forward..back over the top, then below
      B.sheet(NF, 8, (f0, _, i, j) => {
        const f = lerp(-.06, .975, f0), c = prof[j], ch = chord(f), root = smooth(.15, -.05, f), th = ch * .125 * (1 - f * .72) * smooth(1.02, .8, f) * (1 + root * (c[1] > 0 ? .75 : .4)), back = lerp(lerp(CV, .46 * CV, smooth(W.fw - .06, .70, f)) * lerp(1, .45, smooth(.68, 1, f)), .97, root * root) * ch, z = LE(f) - (1 - c[0]) * back, p = M([wx(f), W.y + arch(f) + c[1] * th, W.z + z]), [t, u] = S.wingCol(f, c[0]);
        return { p, t: uvIn(COV, f0, 1 - c[0]), c: j <= 5 ? t : u, u, b: wb(p) };
      }, sd > 0);
      const tone = () => .88 + .24 * r(), tint = (c, k) => [c[0] * k, c[1] * k, c[2] * k];
      for (let j = W.sec - 1; j >= 0; j--) { const k = (j + .5) / W.sec, f = k * (W.fw + .05), g = f + .012 * (1 - k), ch = chord(f), kk = tone(), a = M([wx(f), W.y + arch(f) + .002, W.z + LE(f) - ch * CV * .72]), b = M([wx(g), W.y + arch(f) - ch * .035, W.z + TE(f) + ch * .03 * (r() - .5)]); vane(B, a, b, W.L * (W.fw + .05) / W.sec * 1.9, { rows: 4, tilt: .03 * sd, sharp: .06, col: q => { const c = S.flightCol(f, q, false); return [tint(c[0], kk), c[1]]; }, b: wb, lee: sd }); }
      for (let j = 0; j < W.prim; j++) { // the hand: a fan from the wrist to the tip
        const k = j / (W.prim - 1), fb = lerp(W.fw - .01, W.fw + (1 - W.fw) * .62, k), ft = lerp(W.fw + .075, 1, Math.pow(k, .85)), kk = tone(), zb = LE(fb) - chord(fb) * lerp(CV * .62, .22, k), zt = lerp(TE(ft), LE(1), k ** 6), out = W.finger ? .02 * W.L * Math.sin(k * PI) : 0;
        const a = M([wx(fb), W.y + arch(fb) + .002 - k * .002, W.z + zb]), b = M([wx(ft) + out * .5, W.y + arch(ft) - .004 + .012 * k * W.L * (W.finger ? 1.6 : .5), W.z + zt - out]);
        vane(B, a, b, W.pw * lerp(1.45, 1.25, k), { rows: 6, tilt: .03 * sd, sharp: lerp(.35, W.sharp, k), finger: W.finger && k > .3, col: q => { const c = S.flightCol(ft, q, true); return [tint(c[0], kk), c[1]]; }, b: wb, lee: sd, curl: .01 });
      }
      yield;
    } else {
      const NF = lod === 1 ? 9 : 3, rows = lod === 1 ? [[1, 0, .05], [1 - CV * .5, 0, 1], [1 - CV, 0, .5], [1 - CV - .004, 1, .5], [.03, 1, -.15], [0, 1, -.2]] : [[1, 0, 0], [1 - CV * .98, 0, .6], [1 - CV - .01, 1, .6], [0, 1, 0]];
      B.sheet(NF, rows.length - 1, (f0, _, i, j) => { const f = f0, w = rows[j], ch = chord(f), p = M([wx(f), W.y + arch(f) + w[2] * ch * .045 * (1 - f * .8), W.z + TE(f) + w[0] * ch]), [t, u] = w[1] ? S.flightCol(f, w[0] < .02 ? 1 : .3, f > W.fw + .05) : S.wingCol(f, 1 - (1 - w[0]) / CV); return { p, t: FLATUV, c: t, u, b: wb(p) }; }, sd > 0);
    }
  }
  // ---- tail ----
  const T = S.tail;
  if (lod === 0) for (let j = 0; j < T.n; j++) { const o = (j + .5) / T.n * 2 - 1, k = Math.abs(o), an = o * T.spread, len = T.len + T.mid * (1 - k), y = T.y - k * .006 + .003, a = [o * .012, T.y, T.z + .02], b = [Math.sin(an) * len + o * .01, y - .004, T.z - Math.cos(an) * len]; vane(B, a, b, T.w, { rows: 4, tilt: .02 * Math.sign(o), sharp: T.sharp * .6, col: () => { const c = T.col(); return [c]; }, b: () => [0, 0, 0], curl: 0 }); }
  else B.sheet(1, lod === 1 ? 4 : 2, (q, c) => { const o = c * 2 - 1, an = o * T.spread * 1.05, len = (T.len + T.mid * (1 - Math.abs(o))) * q; return { p: [Math.sin(an) * len + o * .014, T.y + (1 - Math.abs(o)) * .004, T.z + .02 - Math.cos(an) * (len + .02 * q)], n: [0, 1, 0], t: FLATUV, c: T.col(), b: [0, 0, 0] }; }, false);
  // ---- folded wings, for a bird on its feet ----
  const za = S.aN + .015, zb = S.a0 - T.z + (T.len + T.mid) * (S.plume ? .3 : S.wing.sharp > .55 ? .92 : .62);
  for (const sd of [1, -1]) B.sheet([12, 7, 3][lod], [8, 5, 2][lod], (q, c) => {
    const a = lerp(za, zb, q), a1 = Math.min(a, F.end - .10), cap = Math.sin(clamp(q * 5, 0, 1) * PI / 2) * Math.pow(1 - q, .45), top = lerp(.10, .02, q), low = lerp(.66, .16, Math.pow(q, 1.6)), an = lerp(top, low, c) * PI, puff = (1 - Math.pow(Math.abs(c * 2 - 1), 3)) * .10 * F.w(S.a0) * cap + .004;
    const w = Math.max(F.w(a1), .02) * lerp(1, .55, q * q), up = Math.max(F.u(a1), .016), dn = F.d(a1), co = Math.cos(an), p = [sd * (Math.sin(an) * (w + puff) + .002), F.y(a1) + co * ((co > 0 ? up : dn) + puff), S.a0 - a], tip = smooth(.66, .82, q + (c - .5) * .12), col = mix3(S.wingCol(.15, 1 - c)[0], S.flightCol(.9, .5, true)[0], tip);
    const pale = S.plume || S.span === 1.55 ? mix3(S.wingCol(.15, 1 - c)[0], S.span === 1.55 ? [.86, .68, .66] : [.38, .46, .53], S.span === 1.55 ? .86 * smooth(1.05, .55, c) : .5) : null;
    return { p, t: uvIn(COV, q, c), c: pale ? mix3(pale, col, tip * (S.plume ? .3 : .8)) : col, b: [3, q, sd] };
  }, sd < 0);
  if (S.plume && lod < 2) for (let j = 0, n = lod ? 7 : 18; j < n; j++) { const o = j / (n - 1) * 2 - 1, L = .46 + .16 * r() - .08 * Math.abs(o), sd = Math.sign(o) || 1, a = [o * .066, .068 - Math.abs(o) * .035, -.04 - .05 * r()], b = [o * .085, .055 - .05 * r(), a[2] - L]; vane(B, a, b, .046, { rows: lod ? 4 : 7, cols: lod ? 1 : 2, tilt: .10 * sd, sharp: .8, curl: -.34 - .16 * r(), col: q => [mix3([.33, .41, .48], [.028, .034, .042], smooth(.18, .62, q))], b: () => [3, .5, 0] }); }
  // ---- legs ----
  const Q = S.legs, lc = lin(Q.col); if (lod < 2 || Q.l1 > .2) for (const sd of [1, -1]) {
    const nr = [7, 4, 2][lod], tot = Q.l1 + Q.l2, thigh = Q.r * 2.6;
    B.sheet(nr, [6, 4, 3][lod], (q, c, i) => { const l = q * tot, s = l / Q.l1 < 1 ? l / Q.l1 : 1 + (l - Q.l1) / Q.l2, t = c * TAU, kn = Math.exp(-(((l - Q.l1) / (Q.r * 2.2)) ** 2)), rad = [1, 1.5, 2][lod] * Q.r * (1 + kn * .55) + (thigh - Q.r) * smooth(.45, 0, s); return { p: [sd * Q.x + Math.sin(t) * rad, -l, Math.cos(t) * rad], t: FLATUV, c: S.wingCol && s < .3 && lod < 2 ? mix3(S.paint(F.end * .8, .8, -.7, .5).map(x => x ** 2.2), lc, smooth(.05, .3, s)) : lc, b: [4, s, sd] }; }, true, true);
    if (lod === 0) { const foot = Q.web || Q.toes, y = -tot; if (Q.web) B.sheet(2, 4, (q, c) => { const an = (c * 2 - 1) * .55; return { p: [sd * Q.x + Math.sin(an) * foot * q, y + .002, Math.cos(an) * foot * q * (1 - .12 * (((c * 4) | 0) % 2))], n: [0, 1, 0], t: FLATUV, c: lc, b: [4, 2, sd] }; }, true); else for (const an of [-.5, 0, .5, PI]) B.sheet(1, 2, (q, c) => { const e = (c * 2 - 1) * Q.r * .9 * (1 - q * .5), l = foot * q * (an > 2 ? .4 : 1); return { p: [sd * Q.x + Math.sin(an) * l + Math.cos(an) * e, y + .003 + (c === .5 ? Q.r * .8 : 0), Math.cos(an) * l - Math.sin(an) * e], n: [0, 1, 0], t: FLATUV, c: lc, b: [4, 2, sd] }; }, true); }
  }
  // ---- eyes ----
  if (lod === 0) { const E = S.eye, iris = lin(E.iris), ring = lin(E.ring); for (const sd of [1, -1]) { const h = E.h, sn = Math.sqrt(1 - h * h), w = F.w(E.a), u = F.u(E.a), n = norm([sd * sn / w, h / u, .1 / w]), c0 = [sd * w * sn, F.y(E.a) + u * h, S.aH - E.a], t1 = norm([-n[2], 0, n[0]]), t2 = [n[1] * t1[2] - n[2] * t1[1], n[2] * t1[0] - n[0] * t1[2], n[0] * t1[1] - n[1] * t1[0]];
    const RR = [[0, .52, .006], [.42, .48, .006], [.5, .44, 1], [.92, .22, 1], [1, .12, 2], [E.rw, -.12, 2]]; B.sheet(5, 10, (_, c, i) => { const k = RR[i], a = c * TAU, d = E.r * k[0], x = Math.cos(a) * d, y = Math.sin(a) * d, o = E.r * k[1]; return { p: [0, 1, 2].map(m => c0[m] + t1[m] * x + t2[m] * y + n[m] * o), n: norm([0, 1, 2].map(m => n[m] + (t1[m] * x + t2[m] * y) / E.r * .55)), t: FLATUV, c: k[2] === 1 ? iris : k[2] === 2 ? ring : [.006, .006, .006], b: [1, 1, sd] }; }, true, false); } }
  return B.done();
}

// ------------------------------------------------------------------ plumage atlas ------------------------------------------------------------------
let neutral = null; // the part every species shares: overlapping coverts, one flight feather, a plain patch
function neutralAtlas() {
  if (neutral) return neutral; const c = document.createElement('canvas'); c.width = AT.w; c.height = AT.h; const g = c.getContext('2d'), R = makeRng(4); g.fillStyle = '#fff'; g.fillRect(0, 0, AT.w, AT.h);
  g.save(); g.beginPath(); g.rect(COV[0], COV[1], COV[2], COV[3]); g.clip(); g.fillStyle = '#fbfbfb'; g.fillRect(COV[0], COV[1], COV[2], COV[3]);
  const rows = [30, 26, 22, 18, 16, 14, 13, 12, 11, 10, 10, 9, 9, 8]; let y = COV[1] + COV[3] - 34; rows.forEach((h, i) => { const w = [23, 20, 17, 15, 13, 12, 11, 10, 10, 9, 9, 8, 8, 8][i]; const y1 = y; for (let x0 = COV[0] - w * (i & 1 ? .5 : 0); x0 < COV[0] + COV[2] + w; x0 += w) { const x = x0 + (R() - .5) * w * .3; y = y1 + (R() - .5) * h * .45; const l = h * 2.1, v = 232 + R() * 23 | 0, q = g.createLinearGradient(0, y - l * .3, 0, y + h); q.addColorStop(0, `rgb(${v - 30},${v - 30},${v - 29})`); q.addColorStop(.7, `rgb(${v},${v},${v})`); q.addColorStop(1, '#fff'); g.fillStyle = q; g.beginPath(); g.moveTo(x, y - l); g.lineTo(x, y + h * .45); g.quadraticCurveTo(x, y + h, x + w / 2, y + h * 1.02); g.quadraticCurveTo(x + w, y + h, x + w, y + h * .45); g.lineTo(x + w, y - l); g.fill(); g.strokeStyle = 'rgba(50,50,56,.12)'; g.lineWidth = .8; g.stroke(); g.strokeStyle = 'rgba(60,60,60,.16)'; g.beginPath(); g.moveTo(x + w / 2, y - l * .3); g.lineTo(x + w / 2, y + h * .8); g.stroke(); } y = y1 - h * .86; });
  g.restore();
  { const [x, y0, w, h] = FEA, q = g.createLinearGradient(x, 0, x + w, 0); q.addColorStop(0, '#fff'); q.addColorStop(.08, '#dcdcdc'); q.addColorStop(.48, '#e8e8e8'); q.addColorStop(.56, '#c9c9c9'); q.addColorStop(.94, '#b4b4b4'); q.addColorStop(1, '#8a8a8a'); g.fillStyle = q; g.fillRect(x - 4, y0 - 4, w + 8, h + 8); g.lineWidth = .7; for (let i = -40; i < h; i += 2.4) { g.strokeStyle = `rgba(${R() < .5 ? '30,30,30' : '255,255,255'},${.05 + R() * .13})`; g.beginPath(); g.moveTo(x, y0 + i + 34); g.lineTo(x + w * .45, y0 + i); g.lineTo(x + w, y0 + i + 44); g.stroke(); } g.fillStyle = 'rgba(255,252,240,.8)'; g.beginPath(); g.moveTo(x + w * .43, y0); g.lineTo(x + w * .47, y0); g.lineTo(x + w * .455, y0 + h * .95); g.lineTo(x + w * .445, y0 + h * .95); g.fill(); g.fillStyle = 'rgba(20,20,20,.3)'; g.fillRect(x + w * .47, y0, 1.6, h * .9); }
  g.fillStyle = '#fff'; g.fillRect(404, 256, AT.w - 404, 256); return neutral = c;
}
function* buildAtlas(S) {
  const c = document.createElement('canvas'); c.width = AT.w; c.height = AT.h; const g = c.getContext('2d'); g.drawImage(neutralAtlas(), 0, 0); yield;
  const F = profile(S), [bx, by, bw, bh] = BODY, img = g.createImageData(bw + 12, bh + 12), d = img.data, w = img.width; let t0 = performance.now();
  for (let y = 0; y < img.height; y++) {
    const a = alongA(S, clamp((y - 6) / bh)), rad = (F.w(a) + F.u(a)) * .5, sc = a < S.aH ? .006 : a < S.aN ? .010 : .021;
    for (let x = 0; x < w; x++) {
      const p = clamp((x - 6) / bw), h = Math.cos(p * PI), arc = p * PI * rad, m = noise2(a * 26 + 3, arc * 30 + 7) * .6 + noise2(a * 90, arc * 90 + 31) * .4, o = S.paint(a, p, h, m); let k = 1;
      if (a > S.eye.a + .02) { const row = a / sc, i = Math.floor(row), q = arc / sc * .9 + (i & 1) * .5, f = q - Math.floor(q) - .5, e = row - i - (1 - f * f * 2) * .5; k = .955 + .06 * smooth(-.5, .4, e) - .07 * smooth(.12, 0, Math.abs(e - .42)) + .05 * (noise2(a * 420, arc * 90) - .5); }
      const n = (y * w + x) * 4; d[n] = o[0] * k * 255; d[n + 1] = o[1] * k * 255; d[n + 2] = o[2] * k * 255; d[n + 3] = 255;
    }
    if ((y & 7) === 7 && performance.now() - t0 > 5) { yield; t0 = performance.now(); }
  }
  g.putImageData(img, bx - 6, by - 6); yield;
  const t = new THREE.CanvasTexture(quality.level ? c : (() => { const s = document.createElement('canvas'); s.width = AT.w / 2; s.height = AT.h / 2; s.getContext('2d').drawImage(c, 0, 0, s.width, s.height); return s; })()); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = quality.level ? 8 : 2; return t;
}

// ------------------------------------------------------------------ material ------------------------------------------------------------------
// per bird: iA (wingbeat phase, its amplitude, how far the wings are drawn in for a dive, dihedral), iB (legs down, neck up, neck down, wings folded), iC (stride phase, stride, head turn, individual)
const POSE = /* glsl */`
attribute vec4 aB, iA, iB, iC; uniform vec4 uNk[6]; uniform vec4 uSh, uWr, uHip, uLg; uniform vec3 uN0;
void rz(inout vec3 v, float a){ float c=cos(a), s=sin(a); v.xy=vec2(v.x*c-v.y*s, v.x*s+v.y*c); }
void rx(inout vec3 v, float a){ float c=cos(a), s=sin(a); v.zy=vec2(v.z*c-v.y*s, v.z*s+v.y*c); }   // positive: front goes up
void sw(inout vec3 v, float a){ float c=cos(a), s=sin(a); v.xz=vec2(v.x*c+v.z*s, -v.x*s+v.z*c); }  // positive: a wing pointing out goes back
void birdPose(inout vec3 p, inout vec3 n){
  float part=aB.x, s=aB.y, sd=aB.z, ph=iA.x, amp=iA.y, T=iA.z, fo=iB.w; float tilt=uLg.w*iB.x;
  if (part<.5) { }
  else if (part<1.5) {
    vec4 A=mix(mix(uNk[0],uNk[2],iB.y),uNk[4],iB.z), Z=mix(mix(uNk[1],uNk[3],iB.y),uNk[5],iB.z); float w=1.-s; vec2 a=A.xy, b=A.zw, c=Z.xy;
    vec2 q=3.*w*w*s*a+3.*w*s*s*b+s*s*s*c, d=w*w*a+2.*w*s*(b-a)+s*s*(c-b); float th=atan(d.y,d.x); if(th>2.4) th-=6.2832; th=mix(th*smoothstep(0.,.3,s), Z.z, smoothstep(.72,1.,s));
    rx(p,th); rx(n,th); p.y+=q.y; p.z+=q.x; float yw=iC.z*smoothstep(.0,1.,s); sw(p,-yw); sw(n,-yw); p+=uN0;
  } else if (part<2.5) {
    p.x*=sd; n.x*=sd; p-=uSh.xyz; float f=s, h=smoothstep(uWr.x-.12,uWr.x+.12,f), up=max(0.,cos(ph)), dn=max(0.,-cos(ph));
    float arm=iA.w+amp*sin(ph)*.92, hand=amp*(.62*sin(ph-1.05)-.10)-iA.w*.75-T*.12, tw=amp*(.42*cos(ph))*f*(1.-T);
    p.z*=1.-.55*T; p.y+=amp*.05*uSh.w*f*f*(-sin(ph-1.6));
    rx(p,tw); rx(n,tw);
    vec3 W=vec3(uWr.x*uSh.w,0.,uWr.y); p-=W; float bh=(up*up*amp*.62+T*(1.45-1.2*T))*h; sw(p,bh); sw(n,bh); rz(p,hand*h); rz(n,hand*h); p+=W;
    float roll=-T*T*.95*smoothstep(0.,.25,f); rx(p,roll); rx(n,roll);
    float ba=T*T*1.18-up*amp*.10+fo*1.2; sw(p,ba); sw(n,ba); rz(p,arm*(1.-.8*T)-T*.10); rz(n,arm*(1.-.8*T)-T*.10);
    p*=1.-smoothstep(.55,1.,fo); p+=uSh.xyz; p.x*=sd; n.x*=sd;
  } else if (part<3.5) { float k=smoothstep(.45,1.,fo); p=mix(vec3(p.x*.35,p.y*.35,p.z*.55-.02),p,k); }
  else { float ph2=iC.x+(sd>0.?0.:3.1416), sx=sin(ph2)*iC.y, lift=max(0.,cos(ph2))*iC.y, lo=step(1.0001,s)*1.; vec3 K=vec3(0.,-uLg.x,0.);
    float down=smoothstep(0.,1.,iB.x), ka=mix(uHip.w,0.,down); if (s>1.) { p-=K; float kb=-lift*1.5-(1.-down)*down*2.2; rx(p,kb); rx(n,kb); p+=K; }
    float a=sx*.62+lift*.35-ka+(1.-down)*down*1.2; rx(p,a); rx(n,a); p.x=mix(p.x*.55,p.x,down); p*=mix(uLg.z,1.,down); p+=vec3(0.,uHip.y,uHip.z); tilt=0.; }
  if (tilt!=0.) { p.yz-=uHip.yz; rx(p,tilt); rx(n,tilt); p.yz+=uHip.yz; }
  p.y-=amp*sin(ph)*uSh.w*.055*(1.-iB.x);
}`;
// young birds: share of the flock, colour of their first plumage, how strongly it covers the adult one
const YOUNG = { cape_gannet: [.12, .085, .075, .066, .82], kelp_gull: [.30, .17, .14, .11, .80], great_white_pelican: [.16, .26, .22, .18, .55], greater_flamingo: [.20, .42, .39, .36, .70], blue_crane: [.15, .30, .29, .27, .35] };
function makeMaterials(S, map, name) {
  const yg = YOUNG[name] || [0, 0, 0, 0, 0];
  const N = S.neck, L = S.legs, W = S.wing, u = { uNk: { value: N.flatMap(q => [new THREE.Vector4(q[0][0], q[0][1], q[1][0], q[1][1]), new THREE.Vector4(q[2][0], q[2][1], q[3], 0)]) }, uSh: { value: new THREE.Vector4(W.x, W.y, W.z, W.L) }, uWr: { value: new THREE.Vector4(W.fw, curve(W.le)(W.fw) * .6, 0, 0) }, uHip: { value: new THREE.Vector4(0, L.y, L.z, L.trail || 1.62) }, uLg: { value: new THREE.Vector4(L.l1, L.l2, L.tuck === 1 ? 0 : 1, S.stand || 0) }, uN0: { value: V(0, 0, S.a0 - S.aN) }, uSunDirB: U.uSunDir, uSunColB: U.uSunColor, uGlowB: { value: S.glow ?? .022 }, uYg: { value: new THREE.Vector4(...yg) }, uYk: { value: yg[4] } };
  const m = new THREE.MeshStandardMaterial({ map, vertexColors: true, roughness: S.rough ?? .74, metalness: 0, side: THREE.DoubleSide });
  m.onBeforeCompile = s => {
    Object.assign(s.uniforms, u);
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\n' + POSE + '\nattribute vec3 aU; uniform vec4 uYg; uniform float uYk; varying vec3 vUnder; varying float vThin;').replace('#include <beginnormal_vertex>', 'vec3 objectNormal = vec3(normal), bP = vec3(position); birdPose(bP, objectNormal);').replace('#include <begin_vertex>', 'vec3 transformed = bP;')
      .replace('#include <color_vertex>', '#include <color_vertex>\n float own = .84 + .22 * fract(iC.w * 17.3); vColor *= own * mix(vec3(1.03, 1., .94), vec3(.98, 1., 1.02), fract(iC.w * 5.7)); vUnder = aU * own; { float ag = fract(iC.w * 7.13), mt = .6 + .8 * fract(sin(dot(floor(position * 26.), vec3(12.99, 78.23, 37.7))) * 4375.5); if (ag < uYg.x) { float k = uYk * (.55 + .45 * ag / uYg.x); vColor = mix(vColor, uYg.yzw * mt, k); vUnder = mix(vUnder, uYg.yzw * 1.35, k * .8); } } vThin = (aB.x > 1.5 && aB.x < 2.5) ? smoothstep(-.02, .06, abs(position.x) - uSh.x) : 0.;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vUnder; varying float vThin; uniform vec3 uSunDirB, uSunColB; uniform float uGlowB;').replace('#include <color_fragment>', 'diffuseColor.rgb *= gl_FrontFacing ? vColor : vUnder;')
      .replace('#include <opaque_fragment>', `{ vec3 lv = normalize((viewMatrix * vec4(uSunDirB, 0.)).xyz); float th = max(0., -dot(normal, lv)); outgoingLight += diffuseColor.rgb * mix(vec3(1.), diffuseColor.rgb, .4) * uSunColB * (th * .13 * vThin + uGlowB * (1. - .6 * dot(normal, lv))); }\n#include <opaque_fragment>`); // light through the vanes
  };
  m.customProgramCacheKey = () => 'bird2';
  const dm = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, side: THREE.DoubleSide }); dm.onBeforeCompile = s => { Object.assign(s.uniforms, u); s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\n' + POSE).replace('#include <begin_vertex>', 'vec3 transformed = vec3(position), bN = vec3(0., 1., 0.); birdPose(transformed, bN);'); }; dm.customProgramCacheKey = () => 'birdDepth1';
  return { m, dm };
}

// ------------------------------------------------------------------ pools ------------------------------------------------------------------
// one set of draw calls per species for the whole coast. Every bird is culled and given its level of detail by its size in pixels.
const CAP = [[16, 90, 260], [30, 150, 300], [44, 240, 420]], NEEDS = [[110, 22], [70, 15], [52, 12]];
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(0, 0, 0, 'YXZ'), _p = V(), _s = V(), _v = V(), frustum = new THREE.Frustum(), _pv = new THREE.Matrix4(), _sph = new THREE.Sphere(), camPos = V();
let camera = null, root = null, fresh = false, prepare = null;
const bird = (o = {}) => ({ x: 0, y: 0, z: 0, h: 0, pi: 0, ro: 0, sc: 1, ph: 0, amp: 0, tuck: 0, dih: .05, legs: 0, up: 0, down: 0, fold: 0, walk: 0, stride: 0, yaw: 0, id: .5, hide: false, ...o });
class Pool {
  constructor(name) { this.name = name; this.S = SPECIES[name]; this.meshes = null; this.job = null; this.strict = 1; }
  *build() {
    const geo = []; for (let l = 0; l < 3; l++) { geo.push(yield* buildGeometry(this.S, l)); yield; } const map = yield* buildAtlas(this.S), { m, dm } = makeMaterials(this.S, map, this.name); this.group = new THREE.Group();
    this.meshes = geo.map((g, l) => { const cap = CAP[quality.level][l], k = new THREE.InstancedMesh(g, m, cap); k.customDepthMaterial = dm; k.frustumCulled = false; k.castShadow = k.receiveShadow = true; k.count = 0; k.visible = false; k.instanceMatrix.setUsage(THREE.DynamicDrawUsage); k.at = ['iA', 'iB', 'iC'].map(n => { const a = new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4); a.setUsage(THREE.DynamicDrawUsage); g.setAttribute(n, a); return a.array; }); this.group.add(k); return k; }); root.add(this.group);
  }
  ready() { if (this.meshes) return true; this.want = true; return false; }
  begin() { const o = this.group.position; o.set(Math.round(camPos.x), 0, Math.round(camPos.z)); for (const k of this.meshes) k.count = 0; }
  draw(b, shade = 3) {
    if (b.hide || !this.meshes) return; if (!fresh) prepare(); const dx = b.x - camPos.x, dy = b.y - camPos.y, dz = b.z - camPos.z, d = Math.sqrt(dx * dx + dy * dy + dz * dz), px = this.S.span * b.sc / (d * U.uPixel.value + 1e-6); b.px = px; if (px < .35) return;
    _sph.center.set(b.x, b.y, b.z); _sph.radius = this.S.span + shade; if (!frustum.intersectsSphere(_sph)) return;
    const T = NEEDS[quality.level]; let l = px > T[0] * this.strict ? 0 : px > T[1] ? 1 : 2; while (l < 2 && this.meshes[l].count >= CAP[quality.level][l]) l++; const k = this.meshes[l], i = k.count; if (i >= CAP[quality.level][l]) return; k.count++;
    // each its own build, and rocked by its own bit of wind
    const s = b.sc * (px < 6 ? Math.min(1.5, Math.sqrt(6 / px)) : 1), o = this.group.position; const h1 = b.id * 31.7 % 1, h2 = b.id * 57.3 % 1, gu = U.uTime.value * (.9 + h1) + h2 * 40, air = 1 - b.fold; _e.set(-b.pi - air * .05 * Math.sin(gu * 1.3), b.h, b.ro + air * (.09 * Math.sin(gu) + .05 * Math.sin(gu * 2.3 + 1))); _q.setFromEuler(_e); _m.compose(_p.set(b.x - o.x, b.y, b.z - o.z), _q, _s.set(s * (.955 + .09 * h1), s * (.94 + .13 * h2), s * (.96 + .08 * h2))); _m.toArray(k.instanceMatrix.array, i * 16);
    const j = i * 4, [A, B, C] = k.at; A[j] = b.ph; A[j + 1] = b.amp; A[j + 2] = b.tuck; A[j + 3] = b.dih; B[j] = b.legs; B[j + 1] = b.up; B[j + 2] = b.down; B[j + 3] = b.fold; C[j] = b.walk; C[j + 1] = b.stride; C[j + 2] = b.yaw; C[j + 3] = b.id;
  }
  end() { const full = this.meshes[0].count >= CAP[quality.level][0]; this.strict = clamp(this.strict * (full ? 1.04 : .995), 1, 4); for (const k of this.meshes) { const n = k.count; k.visible = n > 0; if (!n) continue; for (const a of [k.instanceMatrix, k.geometry.attributes.iA, k.geometry.attributes.iB, k.geometry.attributes.iC]) { a.clearUpdateRanges(); a.addUpdateRange(0, n * a.itemSize); a.needsUpdate = true; } } }
}
// where the parts of a posed bird are, for framing and focus
const LP = Array.from({ length: 6 }, () => V());
function birdPoints(b, S) {
  const N = S.neck, mixp = (i, c) => lerp(lerp(N[0][i][c], N[1][i][c], b.up), N[2][i][c], b.down), ha = lerp(lerp(N[0][3], N[1][3], b.up), N[2][3], b.down), z0 = S.a0 - S.aN, hl = S.aH * .4, arm = b.dih + b.amp * Math.sin(b.ph) * .9, w = S.wing, o = 1 - b.tuck * .85, open = b.fold < .5;
  LP[0].set(0, mixp(2, 1) + Math.sin(ha) * hl, z0 + mixp(2, 0) + Math.cos(ha) * hl); LP[1].set(0, .02, 0); LP[2].set(0, S.tail.y, S.tail.z - S.tail.len * .5);
  if (open) for (const sd of [1, -1]) LP[sd > 0 ? 3 : 4].set(sd * (w.x + Math.cos(arm) * w.L * .82 * o), w.y + Math.sin(arm) * w.L * .8, w.z - .1 * w.L - b.tuck * w.L * .7); else { LP[3].set(w.x, 0, -.05); LP[4].set(0, S.legs.y - S.legs.l1 * b.legs, S.legs.z); }
  LP[5].copy(LP[0]).lerp(LP[1], .5); _e.set(-b.pi, b.h, b.ro); _q.setFromEuler(_e); for (const p of LP) { p.multiplyScalar(b.sc).applyQuaternion(_q); p.x += b.x; p.y += b.y; p.z += b.z; } return LP;
}
const bankFor = (v, om) => -Math.atan(v * om / G);
// flapping with pauses: birds never beat like clockwork
function beat(b, S, dt, t, effort, amp = .5) { const k = clamp(effort); b.amp = damp(b.amp, k > .02 ? amp * (.35 + .65 * k) : .035, k > .02 ? 6 : 3.5, dt); b.ph += dt * TAU * S.hz * (.86 + .2 * k) * (b.rate || 1); if (b.ph > 6283) b.ph -= Math.floor(b.ph / TAU) * TAU; }
// steer round a place at a radius and a height; writes heading, bank, climb
function soar(b, S, dt, t, cx, cy, cz, R, v, o = {}) {
  const dx = b.x - cx, dz = b.z - cz, r = Math.sqrt(dx * dx + dz * dz) + .01, dir = b.dir, corr = clamp((r - R) / (R * .6 + 6), -1.1, 1.25), tan = Math.atan2(dx, dz) + dir * (PI / 2 + corr * .95), want = tan + (noise2(t * .21 + b.id * 91, b.id * 37) - .5) * (o.wander ?? .8);
  const om = clamp(angleDelta(b.h, want) * 1.6, -(o.turn ?? .8), o.turn ?? .8); b.om = damp(b.om || 0, om, 2.6, dt); b.h += b.om * dt; b.v = damp(b.v ?? v, v, .8, dt);
  const H = cy + (noise2(t * .13 + b.id * 53, 4.4) - .5) * (o.hv ?? 8), vy = clamp((H - b.y) * .4, -(o.sink ?? 3), o.climb ?? 2.6); b.vy = damp(b.vy || 0, vy, 1.4, dt); b.x += (Math.sin(b.h) * b.v + (o.wx || 0)) * dt; b.z += (Math.cos(b.h) * b.v + (o.wz || 0)) * dt; b.y += b.vy * dt;
  b.ro = damp(b.ro, clamp(bankFor(b.v, b.om), -1.1, 1.1), 4, dt); b.pi = damp(b.pi, Math.atan2(b.vy, b.v) * .8, 3, dt);
  const flap = b.vy > .7 ? .9 : smooth(.47, .58, noise2(t * .42 + b.id * 71, b.id * 13)); beat(b, S, dt, t, flap * (o.flap ?? 1), o.amp ?? .5); return b;
}

// ------------------------------------------------------------------ the module ------------------------------------------------------------------
export async function create(ctx) {
  const { scene, terrain, flight, fx, ll, view, rng } = ctx; camera = ctx.camera; root = new THREE.Group(); scene.add(root);
  const pools = Object.fromEntries(Object.keys(SPECIES).map(k => [k, new Pool(k)])), items = [], r = rng, Qn = [.45, .75, 1][quality.level];
  const wind = () => U.uWind.value, camD = (x, z) => Math.hypot(x - camPos.x, z - camPos.z), sun = U.uSunDir.value;
  const say = (n, p, v) => ctx.sound(n, p, v), sp = V();
  function voice(it, name, x, y, z, vol, every) { if (it.quiet > 0) return; it.quiet = every * (.7 + .6 * Math.random()); say(name, sp.set(x, y, z), vol); }
  // ---- item: a flock with a list of birds; the best bird is the one nearest the middle of the picture ----
  function flock(id, x, z, o) {
    const S = SPECIES[id], group = new THREE.Group(); group.position.set(x, 0, z); scene.add(group);
    const it = { id, group, center: V(x, o.y ?? 5, z), reach: 3200, size: S.span, special: false, visible: 1, count: 0, birds: null, quiet: 2, best: null, ...o,
      choose() { const f = _v.set(0, 0, -1).applyQuaternion(camera.quaternion); let bs = -1e9, best = null; if (it.birds) for (const b of it.birds) { if (b.hide) continue; const dx = b.x - camera.position.x, dy = b.y - camera.position.y, dz = b.z - camera.position.z, d = Math.sqrt(dx * dx + dy * dy + dz * dz), c = (dx * f.x + dy * f.y + dz * f.z) / d, s = -Math.acos(clamp(c, -1, 1)) * 60 - d * .004 + (b === it.best ? .12 : 0) + (b.star || 0); if (s > bs) { bs = s; best = b; } } return it.best = best; },
      points() { const b = it.choose(); if (!b) { for (const p of LP) p.copy(it.center); return LP; } return birdPoints(b, S); },
      facing(out = V()) { const b = it.best || it.birds?.[0]; return b ? out.set(Math.sin(b.h), 0, Math.cos(b.h)) : out.set(0, 0, 1); },
      update(dt, t, env) { const P = pools[id]; if (it.quiet > 0) it.quiet -= dt; if (!P.ready()) return; if (!it.birds) { if (it.shy && Math.abs(terrain.shoreAt(x, z)) === 1000) return; /* shy: at the water's edge, which is only known once the ground there has loaded */ it.birds = []; it.start(t, env); if (!it.birds.length) { it.birds = null; return; } it.count = it.birds.length; } it.run(dt, t, env); for (const b of it.birds) P.draw(b, it.shade ?? 3); } };
    items.push(it); return it;
  }
  const middle = it => { let x = 0, y = 0, z = 0, n = 0; for (const b of it.birds) if (!b.hide) { x += b.x; y += b.y; z += b.z; n++; } if (n) it.center.set(x / n, y / n, z / n); };

  // ================= Cape gannets =================
  // a tall, thin, white spout where the bird went in
  function plunge(x, z, vol) {
    const n = [12, 22, 34][quality.level], hi = 2.1 + 1.2 * Math.random(), lx = (Math.random() - .5) * .5, lz = (Math.random() - .5) * .5; for (let i = 0; i < n; i++) { const k = i / n, v = Math.sqrt(19.6 * hi) * (.10 + .90 * k * (.9 + .2 * Math.random())), a = Math.random() * TAU, o = .14 + .30 * (1 - k); fx.drop(x + Math.cos(a) * .1, 0, z + Math.sin(a) * .1, Math.cos(a) * o + lx * k, v, Math.sin(a) * o + lz * k, .34 + v * .19, .30 - .12 * k, .66 - .26 * k, .40, 9.8, Math.random() * .07); }
    for (let i = 0; i < 7; i++) { const a = Math.random() * TAU; fx.drop(x, .05, z, Math.cos(a) * 1.7, 1.5 + Math.random() * 1.3, Math.sin(a) * 1.7, .6, .12, .4, .5, 9.8); } for (let i = 0; i < 3; i++) fx.drop(x, .3, z, 0, 1.2 + i * .9, 0, 1.6, .3, 1.1, .16, 1.6, .2); fx.mark('foam', x, z, .42, .42, 8, { grow: 2.4, opacity: .42 });
  }
  function gannets(place, n, host = null) {
    const it = flock('cape_gannet', place.x, place.z, { y: 14, n: Math.round(n * Qn), reach: 3600, home: { ...place }, host, wave: 6, waveOn: 0, last: 0, snd: 0,
      start(t) { for (let i = 0; i < it.n; i++) { const a = r() * TAU, R = 9 + 46 * Math.pow(r(), .9), dir = r() < .82 ? 1 : -1; it.birds.push(bird({ id: r(), R, H: 13 + r() * 17, dir, st: r() < .12 ? 4 : 0, tm: 2 + r() * 8, x: it.home.x + Math.sin(a) * R, z: it.home.z + Math.cos(a) * R, y: 13 + r() * 17, h: a + dir * PI / 2, v: 14, ph: r() * 9, rate: .93 + r() * .14, sc: .96 + r() * .08, down: .5, nx: 0 })); } it.birds.forEach((b, i) => { if (i % 9 === 4) { b.scout = 1; b.st = 0; b.dir = i & 1 ? 1 : -1; b.R = 26 + 30 * r(); } }); it.gate(true); },
      gate(jump) { const o = it.leg = flight.outward ? 1 : 0, q = flight.nearest(it.home.x, it.home.z, o ? 0 : flight.TURN, o ? flight.TURN : flight.LEN), p = flight.path(q.s, V()), k = Math.min(.45, 105 / Math.max(q.d, 1)); it.lane = { x: lerp(p.x, it.home.x, k), y: Math.max(28, p.y - 52), z: lerp(p.z, it.home.z, k) }; if (jump) for (const b of it.birds) if (b.scout) { const a = r() * TAU; b.x = it.lane.x + Math.sin(a) * b.R * 1.5; b.z = it.lane.z + Math.cos(a) * b.R * 1.5; b.y = it.lane.y; b.h = a; } },
      run(dt, t) {
        const hx = it.host ? it.host.center.x : it.home.x, hz = it.host ? it.host.center.z : it.home.z; it.cx = damp(it.cx ?? hx, hx, .12, dt); it.cz = damp(it.cz ?? hz, hz, .12, dt);
        const S = SPECIES.cape_gannet, near0 = camD(it.cx, it.cz); it.wave -= dt; it.waveOn -= dt; let diving = 0; const feast = it.host?.special && it.waveOn < -6; if (it.wave < 0 || feast) { it.wave = 19 + 9 * Math.random(); it.waveOn = 5.5; for (const b of it.birds) if (b.st === 0) b.nx = Math.random() < .62 ? .1 + 4.6 * Math.random() : 0; }
        it.last -= dt; if (it.last < 0) { it.last = .5 + 1.3 * Math.random(); const b = it.birds[Math.random() * it.birds.length | 0]; if (b.st === 0 && !b.nx) b.nx = .05; }
        if (it.leg !== (flight.outward ? 1 : 0)) it.gate(near0 > 1800); it.snd -= dt; const near = camD(it.cx, it.cz);
        for (const b of it.birds) {
          b.tm -= dt; b.star = b.st === 2 ? .25 : 0;
          if (b.scout) { const L = it.lane; soar(b, S, dt, t, L.x, L.y + (b.id - .5) * 26, L.z, b.R, 14.5, { turn: .6, hv: 10, climb: 3.2, wander: 1.5, flap: .8 }); b.tuck = damp(b.tuck, .08, 4, dt); b.down = damp(b.down, .3, 2, dt); b.yaw = (noise2(t * .35, b.id * 60) - .5) * .9; continue; } // a few come out to look at the aeroplane
          if (b.st === 0) { soar(b, S, dt, t, it.cx, b.H, it.cz, b.R, 14.5, { turn: .75, hv: 7, climb: 3.2, wander: 1.1 }); b.tuck = damp(b.tuck, .10, 4, dt); b.fold = damp(b.fold, 0, 8, dt); b.up = damp(b.up, 0, 4, dt); b.legs = 0; b.down = damp(b.down, .55, 2, dt); if (b.nx > 0 && (b.nx -= dt) <= 0) { b.nx = 0; if (b.y > 9) { b.st = 1; b.tm = .42 + .12 * Math.random(); b.spin = (Math.random() < .5 ? -1 : 1) * (.7 + .9 * Math.random()); b.om = 0; } } }
          else if (b.st === 1) { // folds over on one wing
            const k = 1 - clamp(b.tm / .5); b.v = damp(b.v, 5.5, 2.6, dt); b.vy = damp(b.vy, -7, 3, dt); b.ro = damp(b.ro, b.spin, 7, dt); b.h += b.spin * -1.2 * dt; b.tuck = lerp(b.tuck, .5, k * .3); b.amp = damp(b.amp, .05, 8, dt); b.pi = damp(b.pi, -1.05, 5, dt); b.down = damp(b.down, 0, 6, dt); move(b, dt); if (b.tm <= 0) { b.st = 2; } diving++; }
          else if (b.st === 2) { b.vy = Math.max(-26, b.vy - 12.5 * dt); b.v = damp(b.v, 3.6, 1, dt); b.pi = damp(b.pi, Math.atan2(b.vy, b.v), 7, dt); b.ro = damp(b.ro, b.spin * .2, 2.2, dt); b.h += b.spin * -.5 * dt; b.tuck = damp(b.tuck, b.y < 6.5 ? 1 : .62 + .1 * Math.sin(t * 7 + b.id * 40), b.y < 6.5 ? 12 : 5, dt); b.amp = 0; b.dih = damp(b.dih, .02, 5, dt); move(b, dt); diving++;
            if (b.y < .1) { b.st = 3; b.tm = 2.4 + 3.5 * Math.random(); b.hide = true; plunge(b.x, b.z); if (it.snd < 0 && near < 1500) { it.snd = .22 + .25 * Math.random(); say('splash', sp.set(b.x, 1, b.z), .35 + .25 * Math.random()); } } }
          else if (b.st === 3) { if (b.tm <= 0) { b.st = 4; b.tm = 3 + 7 * Math.random(); b.hide = false; Object.assign(b, { y: .0, pi: 0, ro: 0, tuck: 0, fold: 1, up: 1, down: 0, amp: 0, v: .3, vy: 0, dih: .05 }); fx.mark('ring', b.x, b.z, .5, .5, 2.4, { grow: 1.6, opacity: .4 }); } }
          else if (b.st === 4) { b.y = .035 + .06 * Math.sin(t * 1.3 + b.id * 40); b.pi = .05 * Math.sin(t * 1.1 + b.id * 20); b.yaw = (noise2(t * .5, b.id * 60) - .5) * 1.6; b.fold = 1; b.up = 1; b.down = 0; if (b.tm <= 0) { b.st = 5; b.tm = 3.2; b.t0 = 0; b.h = Math.atan2(-wind().x, -wind().y) + (Math.random() - .5) * .6; b.v = 1; } }
          else { b.t0 += dt; const k = clamp(b.t0 / 2.6); b.fold = damp(b.fold, 0, 7, dt); b.up = damp(b.up, .2, 2, dt); b.yaw = damp(b.yaw, 0, 4, dt); b.v = damp(b.v, 13, .75, dt); b.vy = k > .55 ? 1.8 : .12; b.y = Math.max(b.y, .12); b.amp = damp(b.amp, .85, 5, dt); b.ph += dt * TAU * 4.6; b.pi = .22; move(b, dt); b.kick = (b.kick || 0) - dt; if (k < .6 && b.kick < 0) { b.kick = .19; for (let i = 0; i < 3; i++) fx.drop(b.x + (Math.random() - .5) * .3, 0, b.z + (Math.random() - .5) * .3, (Math.random() - .5), 1.2 + Math.random(), (Math.random() - .5), .5, .10, .32, .55); fx.mark('foam', b.x, b.z, .2, .2, 2.2, { grow: 1.8, opacity: .4 }); } if (b.tm <= 0) b.st = 0; }
        }
        it.special = it.waveOn > -.5 && diving >= Math.min(3, it.n * .1); it.center.set(it.cx, 9, it.cz); if (near < 1200) voice(it, 'gull', it.cx, 15, it.cz, .25, 5);
      } }); return it;
  }
  const move = (b, dt) => { b.x += Math.sin(b.h) * b.v * dt; b.z += Math.cos(b.h) * b.v * dt; b.y += b.vy * dt; };

  // ================= Cape cormorants =================
  // knots along the coast, measured seaward from the line the aeroplane flies
  function coastLine(s0, len, off) {
    const home = s0 > flight.TURN, p = V(), K = []; for (let d = -900; d <= len; d += 30) { const s = clamp(s0 + d, home ? flight.TURN + 100 : 100, home ? flight.LEN - 100 : flight.TURN - 100), h = flight.headingAt(s, 200); flight.path(s, p); K.push([p.x + Math.cos(h) * off, p.z - Math.sin(h) * off]); }
    for (let k = 0; k < 40; k++) for (let i = 1; i < K.length - 1; i++) { K[i][0] += ((K[i - 1][0] + K[i + 1][0]) / 2 - K[i][0]) * .6; K[i][1] += ((K[i - 1][1] + K[i + 1][1]) / 2 - K[i][1]) * .6; }
    const out = [[K[0][0], K[0][1], 0]]; for (let i = 1; i < K.length; i++) { const a = out[out.length - 1], l = Math.hypot(K[i][0] - a[0], K[i][1] - a[1]); if (l > 2) out.push([K[i][0], K[i][1], a[2] + l]); } return out;
  }
  // keep the part of the line still ahead of the birds well outside the rocks (the shore is only known near the aeroplane)
  function seaward(K, from) {
    let i0 = 1; while (i0 < K.length - 2 && K[i0][2] < from) i0++; let moved = false; const push = new Float32Array(K.length);
    for (let i = i0; i < K.length - 1; i++) { const a = K[i - 1], b = K[i + 1], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, nx = -(b[1] - a[1]) / l * K.side, nz = (b[0] - a[0]) / l * K.side; let p = 0; while (p < 1600 && terrain.shoreAt(K[i][0] + nx * p, K[i][1] + nz * p) > -85) p += 40; if (p) moved = true; push[i] = p; K[i][3] = nx; K[i][4] = nz; }
    if (!moved) return; for (let k = 0; k < 14; k++) { for (let i = i0; i < K.length - 1; i++) push[i] = Math.max(push[i], (push[i - 1] + push[i + 1]) / 2 - .5); } for (let k = 0; k < 6; k++) for (let i = i0 + 1; i < K.length - 1; i++) push[i] = (push[i - 1] + push[i] * 2 + push[i + 1]) / 4;
    for (let i = i0; i < K.length - 1; i++) { K[i][0] += K[i][3] * push[i]; K[i][1] += K[i][4] * push[i]; } for (let k = 0; k < 10; k++) for (let i = i0 + 1; i < K.length - 1; i++) for (const c of [0, 1]) K[i][c] = (K[i - 1][c] + K[i][c] * 2 + K[i + 1][c]) / 4; for (let i = i0; i < K.length; i++) K[i][2] = K[i - 1][2] + Math.hypot(K[i][0] - K[i - 1][0], K[i][1] - K[i - 1][1]);
  }
  const lk = [0, 0, 0]; let ki = 0;
  function onLine(K, s) { while (ki > 0 && K[ki][2] > s) ki--; while (ki < K.length - 2 && K[ki + 1][2] < s) ki++; const a = K[ki], b = K[ki + 1], t = (s - a[2]) / (b[2] - a[2]); lk[0] = lerp(a[0], b[0], t); lk[1] = lerp(a[1], b[1], t); lk[2] = Math.atan2(b[0] - a[0], b[1] - a[1]); return lk; }
  function cormorants(sKm, n, off = 215) {
    const p0 = coastLine(sKm * 1000, 100, off), m = p0[Math.min(p0.length - 1, 30)];
    const it = flock('cape_cormorant', m[0], m[1], { y: 2, n: Math.round(n * Math.max(.6, Qn)), reach: 3400, hs: sKm * 1000, awake: -9,
      start() { for (let i = 0, d = 0; i < it.n; i++) { d += (1.25 + .9 * r()) * (r() < .035 ? 7 : 1); it.birds.push(bird({ id: r(), d, jl: (r() - .5) * 1.1, jy: (r() - .5) * .5, ph: r() * 9, rate: .95 + .1 * r(), sc: .95 + .1 * r(), amp: .5 })); } it.long = it.birds[it.n - 1].d; },
      run(dt, t) {
        if (t - it.awake > 20 || !it.K) { const o = flight.outward, q = flight.nearest(m[0], m[1], o ? 0 : flight.TURN, o ? flight.TURN : flight.LEN); it.K = coastLine(q.s, 7000, o ? off : 190); it.K.side = o ? 1 : -1; seaward(it.K, 0); it.fix = 1; it.s = clamp(900 + flight.s - q.s + clamp(q.s - flight.s, 380, 1300) + it.long * .4, 60 + it.long, it.K[it.K.length - 1][2] - 2500); it.seed = r() * 50; } it.awake = t; it.s += 16.2 * dt; if ((it.fix -= dt) < 0) { it.fix = 1.5; seaward(it.K, it.s + 90); } if (it.s > it.K[it.K.length - 1][2] - 60) it.s = 60 + it.long;
        const S = SPECIES.cape_cormorant, sd = it.seed; ki = 1e9; ki = it.K.length - 2; let mx = 0, mz = 0;
        for (const b of it.birds) {
          const s = Math.max(1, it.s - b.d), q = onLine(it.K, s), h0 = q[2], lat = (noise2(b.d * .012 + sd, t * .06) - .5) * 26 + (noise2(b.d * .07 + sd, 5 + t * .11) - .5) * 5 + b.jl, cx = Math.cos(h0), cz = -Math.sin(h0), x = q[0] + cx * lat, z = q[1] + cz * lat;
          const y = 1.9 + 1.5 * Math.sin(b.d * .075 + t * .55 + sd) * noise2(b.d * .02, t * .1) + 2.2 * Math.max(0, noise2(b.d * .035 + sd - t * .12, 8) - .45) * 2 + b.jy; const vx = dt > 0 ? (x - b.x) / dt : 0, vz = dt > 0 ? (z - b.z) / dt : 0, sp2 = vx * vx + vz * vz; if (b.on && sp2 > 60 && sp2 < 700) { const h = Math.atan2(vx, vz), om = angleDelta(b.h, h) / dt; b.h = b.h + angleDelta(b.h, h) * Math.min(1, dt * 5); b.ro = damp(b.ro, clamp(bankFor(16, om) * .4, -.5, .5), 3, dt); b.pi = damp(b.pi, clamp((y - b.y) / dt / 16, -.3, .3), 4, dt); } else b.h = h0; b.on = 1; b.x = x; b.z = z; b.y = Math.max(.55, y);
          const rip = noise2(b.d * .05 + t * .8, sd + 3); beat(b, S, dt, t, rip > .70 ? 0 : 1, .52); mx += x; mz += z;
        }
        const c = it.birds[it.n >> 1]; it.center.set(c.x, 2, c.z); it.group.position.copy(it.center);
        const b = it.best || c, dx = b.x - camPos.x, dz = b.z - camPos.z, l = Math.hypot(dx, dz) || 1, sl = Math.hypot(sun.x, sun.z) || 1; it.special = (dx * sun.x + dz * sun.z) / (l * sl) > .72; if (l < 700) voice(it, 'cormorant', b.x, 2, b.z, .3, 9);
      } }); return it;
  }

  // ================= African black oystercatchers =================
  function waterline(p, want = 3) { for (let k = 0; k < 9; k++) { const d = terrain.shoreAt(p.x, p.z), gx = terrain.shoreAt(p.x + 24, p.z) - terrain.shoreAt(p.x - 24, p.z), gz = terrain.shoreAt(p.x, p.z + 24) - terrain.shoreAt(p.x, p.z - 24), g = Math.hypot(gx, gz); if (g < .5) break; p.gx = gx / g; p.gz = gz / g; p.x -= p.gx * (d - want) * .8; p.z -= p.gz * (d - want) * .8; if (Math.abs(d - want) < .6) break; } p.gx ??= 0; p.gz ??= -1; return p; } // gx, gz points inland
  const ground = (x, z) => Math.max(0, terrain.heightAt(x, z));
  function oystercatchers(place, inland = 3) {
    const S = SPECIES.african_oystercatcher, leg = S.legs.l1 + S.legs.l2 - S.legs.y - .004;
    const it = flock('african_oystercatcher', place.x, place.z, { y: 1, reach: 2600, shy: 1, shade: 5, air: -1, next: 5, side: 1,
      start() { it.home = waterline({ x: place.x, z: place.z }, inland); it.spot = { ...it.home }; for (let i = 0; i < 2; i++) it.birds.push(bird({ id: r(), k: i, x: it.home.x + i * 1.6, z: it.home.z + (r() - .5) * 2, h: r() * TAU, legs: 1, up: 1, fold: 1, sc: i ? 1.04 : .98, tx: 0, tz: 0, tm: 0, rest: 0 })); },
      run(dt, t) {
        const near = camD(it.spot.x, it.spot.z); it.next -= dt; if (it.air < 0 && it.next < 0 && near < 1250) { // away low over the wash, a long curve, and down again further on
          it.air = 0; const far = 75 + 50 * Math.random(); it.side *= -1; const e = waterline({ x: it.spot.x - it.spot.gz * far * it.side, z: it.spot.z + it.spot.gx * far * it.side }, inland), a = it.spot, L = Math.hypot(e.x - a.x, e.z - a.z); it.leg = { a, e, c: { x: (a.x + e.x) / 2 - (a.gx + e.gx) * .5 * 62, z: (a.z + e.z) / 2 - (a.gz + e.gz) * .5 * 62 }, T: Math.max(5.5, (L + 60) / 12.5) + 1.5 }; for (const b of it.birds) { b.sx = b.x; b.sz = b.z; } say('oystercatcher', sp.set(a.x, 2, a.z), .8); }
        if (it.air >= 0) { it.air += dt; let done = 0; for (const b of it.birds) {
          const q = it.leg, u0 = clamp((it.air - b.k * .3) / q.T), u = u0 < .5 ? .5 * Math.pow(2 * u0, 1.35) : 1 - .5 * Math.pow(2 - 2 * u0, 1.5), w = 1 - u, ox = b.k * 1.5, ex = q.e.x + ox, ez = q.e.z + b.k * .8, x = w * w * b.sx + 2 * w * u * (q.c.x + ox) + u * u * ex, z = w * w * b.sz + 2 * w * u * (q.c.z + b.k * 1.8) + u * u * ez, g = ground(x, z), y = Math.max(g, lerp(ground(b.sx, b.sz), ground(ex, ez), u)) + leg + (2.1 + b.k * .5) * smooth(0, .16, u) * smooth(1, .80, u) + .25 * Math.sin(t * 1.7 + b.k); 
          if (u0 > 0 && u0 < 1) { const vx = (x - b.x) / dt, vz = (z - b.z) / dt, h = Math.atan2(vx, vz), om = angleDelta(b.h, h) / dt; b.h += angleDelta(b.h, h) * Math.min(1, dt * 7); b.ro = damp(b.ro, clamp(bankFor(12, clamp(om, -1.5, 1.5)), -.7, .7), 5, dt); b.pi = damp(b.pi, u > .88 ? .5 : clamp((y - b.y) / dt / 12, -.35, .5), 5, dt); b.fold = damp(b.fold, 0, 11, dt); b.legs = damp(b.legs, u < .07 || u > .90 ? 1 : 0, 8, dt); b.up = damp(b.up, 0, 6, dt); b.down = 0; b.stride = 0; b.yaw = 0; b.amp = damp(b.amp, u > .86 ? .75 : .46, 6, dt); b.ph += dt * TAU * S.hz; b.dih = .04; b.x = x; b.z = z; b.y = y; }
          else if (u0 >= 1) { done++; settle(b, dt); }
        } if (done === 2) { it.air = -1; it.next = 15 + 11 * Math.random(); it.spot = it.leg.e; for (const b of it.birds) b.tm = 1 + Math.random(); } }
        else for (const b of it.birds) { // walk a little, probe a little
          b.tm -= dt; if (b.tm < 0) { b.tm = 1.6 + 3 * Math.random(); b.rest = Math.random() < .55 ? 1 : 0; if (!b.rest) { const al = (Math.random() - .5) * 9 + b.k * 2, ac = (Math.random() - .5) * 2.4; b.tx = it.spot.x - it.spot.gz * al + it.spot.gx * ac; b.tz = it.spot.z + it.spot.gx * al + it.spot.gz * ac; } }
          let v = 0; if (!b.rest) { const dx = b.tx - b.x, dz = b.tz - b.z, d = Math.hypot(dx, dz); if (d > .25) { v = Math.min(.75, d); b.h += angleDelta(b.h, Math.atan2(dx, dz)) * Math.min(1, dt * 5); b.x += Math.sin(b.h) * v * dt; b.z += Math.cos(b.h) * v * dt; } else b.rest = 1; }
          b.stride = damp(b.stride, v > .1 ? .9 : 0, 8, dt); b.walk += v * dt * 24; const probe = b.rest ? smooth(.42, .6, noise2(t * 1.1, b.id * 80)) * (.86 + .14 * Math.sin(t * 13 + b.id * 9)) : .12; b.down = damp(b.down, probe, 9, dt); b.yaw = damp(b.yaw, b.down > .4 ? 0 : (noise2(t * .7, b.id * 33) - .5) * 1.5, 5, dt); settle(b, dt); }
        it.special = it.air > .5 && it.air < (it.leg?.T ?? 0); middle(it); if (near < 700) voice(it, 'oystercatcher', it.center.x, 1, it.center.z, .4, it.air > 0 ? 2.2 : 14);
        function settle(b, dt) { b.fold = damp(b.fold, 1, 7, dt); b.legs = damp(b.legs, 1, 9, dt); b.up = damp(b.up, 1, 5, dt); b.amp = damp(b.amp, 0, 7, dt); b.ro = damp(b.ro, 0, 6, dt); b.pi = damp(b.pi, 0, 6, dt); b.y = ground(b.x, b.z) + leg; }
      } }); return it;
  }

  // ================= great white pelicans =================
  function pelicans(place, n, o = {}) {
    const S = SPECIES.great_white_pelican, it = flock('great_white_pelican', place.x, place.z, { y: o.y ?? 165, n: Math.max(7, Math.round(n * Qn)), reach: 4200, th: r() * TAU, dir: o.dir ?? 1, clock: 4,
      start() { for (let i = 0; i < it.n; i++) { const arm = i ? (i & 1 ? 1 : -1) : 0, k = (i + 1) >> 1; it.birds.push(bird({ id: r(), k, arm, back: k * 2.9 + (r() - .5) * .8, lat: arm * k * (arm > 0 ? 2.0 : 1.7) + (r() - .5) * .5, jy: (r() - .5) * .8 - k * .12, ph: 0, sc: .93 + r() * .11, dih: .07 })); } },
      run(dt, t) {
        it.clock += dt; const c = it.clock % 26, R0 = 62 + 12 * Math.sin(t * .05), v = 13.6; it.th += it.dir * v / R0 * dt; const drift = t * .021 + it.home, cx = place.x + Math.sin(drift) * (o.ax ?? 90), cz = place.z + Math.cos(drift * .83) * (o.az ?? 60), y0 = it.y0 + 16 * Math.sin(t * .045 + 1); let flapping = 0;
        for (const b of it.birds) { const a = it.th - it.dir * b.back / R0, R = R0 + b.lat, w = noise2(t * .17 + b.id * 40, b.k) - .5; b.x = cx + Math.sin(a) * R + w * 1.4; b.z = cz + Math.cos(a) * R + w; b.y = y0 + b.jy + w * 1.6 + 1.5 * Math.sin(a + 1); b.h = a + it.dir * PI / 2 + w * .05; b.ro = -it.dir * (Math.atan(v * v / (R * G)) + w * .12); b.pi = .03 + w * .06; const fl = c - b.k * .45, on = fl > 0 && fl < 7.5; flapping += on ? 1 : 0; b.dih = damp(b.dih, on ? .05 : .085, 2, dt); b.amp = damp(b.amp, on ? .42 : .012, on ? 3 : 2.2, dt); b.ph = (b.amp > .02 || on ? b.ph + dt * TAU * S.hz : b.ph); }
        it.special = flapping < it.n * .25; it.center.set(cx, y0, cz); if (camD(cx, cz) < 700) voice(it, 'pelican', cx, y0, cz, .25, 16);
      } }); it.y0 = o.y ?? 165; it.home = r() * 9; return it;
  }

  // ================= greater flamingos =================
  function flamingos(place, n, o = {}) {
    const S = SPECIES.greater_flamingo, leg = S.legs.l1 + S.legs.l2 - S.legs.y, T = 44, rx = o.rx ?? 34, rz = o.rz ?? 20, la = o.la ?? 175, lb = o.lb ?? 80, turn = o.turn ?? 0, ct = Math.cos(turn), st = Math.sin(turn);
    const loop = (tau, out) => { // out and round over the water and back to the same place, starting and ending at a run
      const a = tau < 3 ? tau * tau / 6 : tau > T - 3 ? T - 3 - (T - tau) * (T - tau) / 6 : tau - 1.5, u = clamp(a / (T - 3)), th = u * TAU, x = Math.sin(th) * lb, z = (1 - Math.cos(th)) * la; out[0] = x * ct + z * st; out[1] = z * ct - x * st; out[2] = u; return out; }, L = [0, 0, 0];
    const it = flock('greater_flamingo', place.x, place.z, { y: 1, n: Math.round(n * Qn), reach: 3800, shy: 1, shade: 9, lift: -1, next: 5,
      start() { const m = 5; const hubs = Array.from({ length: m }, () => [(r() + r() - 1) * rx, (r() + r() - 1) * rz, 5 + r() * 9]); let tries = 0; for (let i = 0; i < it.n && tries < 6000; tries++) { const q = hubs[r() * m | 0], a = r() * TAU, k = Math.sqrt(r()) * q[2] * 1.5, X = q[0] + Math.cos(a) * k * 1.5, Z = q[1] + Math.sin(a) * k, x = X * ct + Z * st, z = Z * ct - X * st; if (terrain.shoreAt(place.x + x, place.z + z) > -8 || it.birds.some(b => (b.ox - x) ** 2 + (b.oz - z) ** 2 < .75)) continue; it.birds.push(bird({ id: r(), ox: x, oz: z, wait: smooth(-rx * 1.3, rx * 1.3, X) * 3.2 + r() * 1.1, jy: r() * 9, jl: (r() - .5) * 8, h: r() * TAU, ph: r() * 9, rate: .94 + .12 * r(), legs: 1, fold: 1, sc: .9 + .17 * r(), tm: r() * 6, mode: r() < .7 ? 0 : 1, wade: .12 + .1 * r(), g: ground(place.x + x, place.z + z) })); i++; } },
      run(dt, t) {
        const near = camD(place.x, place.z); it.next -= dt; if (it.lift < 0 && (it.feet = (it.feet || 0) - dt) < 0) { it.feet = 2; it.base = ground(place.x, place.z); for (const b of it.birds) b.g = ground(place.x + b.ox, place.z + b.oz); } if (it.lift < 0 && it.next < 0 && near < (o.near ?? 560)) { it.lift = 0; say('flamingo', sp.set(place.x, 2, place.z), 1); } let up = 0; if (it.lift >= 0) { it.lift += dt; if (it.lift > T + 6) { it.lift = -1; it.next = 15 + 9 * Math.random(); } }
        for (const b of it.birds) {
          const tau = it.lift - b.wait * (1), fly = it.lift >= 0 && tau > 0 && tau < T;
          if (fly) { up++; loop(tau, L); const k = smooth(0, .16, L[2]) * smooth(1, .84, L[2]), x = place.x + b.ox * (1 - .42 * k) + L[0] + b.jl * k, z = place.z + b.oz * (1 - .3 * k) + L[1], alt = (19 + b.jy) * smooth(.02, .22, L[2]) * smooth(.985, .78, L[2]) + (noise2(t * .3, b.id * 50) - .5) * 1.6 * k, y = b.g + alt + leg - b.wade * (1 - smooth(0, .03, L[2])), vx = (x - b.x) / dt, vz = (z - b.z) / dt, v = Math.hypot(vx, vz), h = Math.atan2(vx, vz); if (dt > 0 && v > .3) { const om = clamp(angleDelta(b.h, h) / dt, -2, 2); b.h += angleDelta(b.h, h) * Math.min(1, dt * 5); b.ro = damp(b.ro, clamp(bankFor(v, om * .8), -.6, .6), 3, dt); }
            b.pi = damp(b.pi, clamp((y - b.y) / Math.max(dt, .001) / 13, -.25, .4), 3, dt); b.x = x; b.z = z; b.y = y; const run = alt < .35 && tau < 6, land = tau > T - 5.5; b.fold = damp(b.fold, 0, 8, dt); b.amp = damp(b.amp, run ? .72 : land ? .5 : .40, 5, dt); b.ph += dt * TAU * S.hz * b.rate; b.legs = damp(b.legs, run || land && alt < 6 ? 1 : 0, run ? 6 : 2.4, dt); b.up = damp(b.up, land ? .25 : 0, 3, dt); b.down = damp(b.down, 0, 7, dt); b.yaw = damp(b.yaw, 0, 5, dt); b.stride = run ? 1.1 : damp(b.stride, 0, 5, dt); b.walk += dt * 14; b.dih = .03;
            if ((run || land && alt < .3) && near < 1500 && (b.kick = (b.kick || 0) - dt) < 0) { b.kick = .26; for (let i = 0; i < 2; i++) fx.drop(b.x + (Math.random() - .5) * .3, b.g, b.z + (Math.random() - .5) * .3, Math.random() - .5, 1 + Math.random(), Math.random() - .5, .45, .08, .26, .4); if (b.id > .6 && b.g < .1) fx.mark('ring', b.x, b.z, .3, .3, 2, { grow: 1.5, opacity: .35 }); } }
          else { // wading, heads down, sweeping from side to side; a few stand and look
            b.tm -= dt; if (b.tm < 0) { b.tm = 4 + 9 * Math.random(); b.mode = Math.random() < .68 ? 0 : 1; b.th = b.h + (Math.random() - .5) * 1.6; } const alarm = it.lift >= 0 && tau <= 0 || it.next < 1.6 && near < 850 && it.lift < 0; const feed = b.mode === 0 && !alarm ? 1 : 0; if (it.lift >= 0 && tau >= T || !b.on) { b.x = place.x + b.ox; b.z = place.z + b.oz; b.on = 1; }
            const v = feed ? .10 : 0; b.ox += Math.sin(b.h) * v * dt * (b.back || 1); b.oz += Math.cos(b.h) * v * dt * (b.back || 1); b.x = place.x + b.ox; b.z = place.z + b.oz; b.h += clamp(angleDelta(b.h, b.th ?? b.h), -1, 1) * dt * .35; b.walk += dt * (feed ? 1.5 : 0); b.stride = damp(b.stride, feed ? .30 : 0, 3, dt); b.down = damp(b.down, feed, 2.2, dt); b.up = damp(b.up, 1, 3, dt); b.yaw = damp(b.yaw, feed ? Math.sin(t * 1.5 + b.id * 60) * .5 : (noise2(t * .3, b.id * 90) - .5) * 1.6, 3, dt); b.fold = damp(b.fold, 1, 3.5, dt); b.legs = damp(b.legs, 1, 6, dt); b.amp = damp(b.amp, 0, 5, dt); b.ro = damp(b.ro, 0, 5, dt); b.pi = damp(b.pi, 0, 5, dt); b.y = b.g + leg - b.wade; }
        }
        it.special = it.lift > .6 && it.lift < 16; if (up > it.n * .6) middle(it); else it.center.set(place.x, 1.2 + (it.base || 0), place.z); if (near < 1400) voice(it, 'flamingo', it.center.x, 2, it.center.z, up ? .7 : .35, up ? 3.5 : 8);
      } }); return it;
  }

  // ================= blue cranes =================
  function cranes(place, n) {
    const S = SPECIES.blue_crane, leg = S.legs.l1 + S.legs.l2 - S.legs.y; const it = flock('blue_crane', place.x, place.z, { y: 3, n, reach: 3000, shade: 9, dance: -1, next: 4,
      start() { for (let i = 0; i < n; i++) { const pair = i >> 1, a = pair * 2.4 + .6 + (pair ? r() * 1.4 : 0), k = pair ? 5 + pair * 3.2 + r() * 5 : 0, gap = pair ? .6 + 1.8 * r() : 1; it.birds.push(bird({ id: r(), k: i, x: place.x + Math.sin(a) * k + (i & 1) * 1.9 * gap, z: place.z + Math.cos(a) * k + (i & 1) * .8 * gap * (r() < .5 ? 1 : -1), h: r() * TAU, legs: 1, up: 1, fold: 1, sc: (i & 1 ? .93 : 1.02) + (r() - .5) * .06, tm: r() * 4, mode: i & 1, off: (i & 1) * .75, vy: 0 })); } },
      run(dt, t) {
        const near = camD(place.x, place.z); it.next -= dt; if (it.dance < 0 && it.next < 0 && near < 1300) { it.dance = 0; it.pair = Math.random() * (n >> 1) | 0; say('crane', sp.set(place.x, 3, place.z), 1); } if (it.dance >= 0 && (it.dance += dt) > 11.5) { it.dance = -1; it.next = 13 + 12 * Math.random(); }
        for (const b of it.birds) {
          let g = ground(b.x, b.z), hop = 0; const D = it.dance >= 0 && (b.k >> 1) === it.pair ? it.dance - b.off : -1; b.star = D > 0 ? .4 : 0;
          if (D > 0 && D < 10.5) { // bow, spring up with open wings, turn, run round each other
            const u = D % 2.1 / 2.1, j = clamp((u - .30) / .36), leap = D % 6.3 < 4.3 ? 1 : .35; hop = 4 * j * (1 - j) * (1.25 + .5 * b.id) * leap; b.h += dt * (1.1 * (b.k & 1 ? 1 : -1) + (j > 0 && j < 1 ? 1.4 : 0)); const v = j > 0 && j < 1 ? .9 : u > .7 ? 1.5 : .2; b.x += Math.sin(b.h) * v * dt; b.z += Math.cos(b.h) * v * dt; const open = u > .16 && u < .88 ? 0 : .3; b.fold = damp(b.fold, open, 9, dt); b.amp = damp(b.amp, u > .2 && u < .75 ? .78 : .12, 8, dt); b.dih = damp(b.dih, .42, 5, dt); b.ph += dt * TAU * 2.1; b.down = damp(b.down, u < .2 ? .75 : 0, 9, dt); b.pi = damp(b.pi, j > 0 && j < 1 ? .30 : u < .2 ? -.22 : .06, 7, dt); b.legs = damp(b.legs, j > .1 && j < .9 ? .82 : 1, 9, dt); b.stride = damp(b.stride, v > 1 ? 1 : .15, 8, dt); b.walk += dt * v * 7; b.yaw = 0; }
          else { b.tm -= dt; if (b.tm < 0) { b.tm = 3 + 6 * Math.random(); b.mode = Math.random() < .6 ? 0 : 1; const hx = place.x - b.x, hz = place.z - b.z; b.th = Math.hypot(hx, hz) > 16 ? Math.atan2(hx, hz) : b.h + (Math.random() - .5) * 2; } const v = b.mode ? .0 : .45; b.h += clamp(angleDelta(b.h, b.th ?? b.h), -1, 1) * dt * .8; b.x += Math.sin(b.h) * v * dt; b.z += Math.cos(b.h) * v * dt; b.walk += v * dt * 6.5; b.stride = damp(b.stride, v ? .62 : 0, 5, dt); b.down = damp(b.down, b.mode ? 0 : .55 + .55 * smooth(.45, .6, noise2(t * .9, b.id * 70)), 3, dt); b.yaw = damp(b.yaw, b.mode ? (noise2(t * .4, b.id * 90) - .5) * 1.8 : 0, 3, dt); b.fold = damp(b.fold, 1, 4, dt); b.amp = damp(b.amp, 0, 5, dt); b.dih = damp(b.dih, .05, 3, dt); b.pi = damp(b.pi, 0, 5, dt); b.legs = damp(b.legs, 1, 6, dt); }
          b.up = 1; b.y = g + leg * b.sc + hop - .01; }
        it.special = it.dance > .8 && it.dance < 10.5; middle(it); it.center.y += .1; if (near < 1100) voice(it, 'crane', place.x, 3, place.z, .55, 11);
      } }); return it;
  }

  // ================= flights on the move =================
  // Small parties going the same way as the aeroplane, a little below it and off to one side. They are slower, so we draw level, look, and leave them behind.
  const TRAVEL = { // v m/s, spacing behind and beside the next bird, share of birds on the long arm, flap: strength; glide: how much they coast
    cape_gannet: { v: 17, back: 2.7, lat: 1.1, long: .8, amp: .5, coast: .52, cry: 'gull' }, cape_cormorant: { v: 16.5, back: 1.35, lat: .75, long: .72, amp: .52, coast: .74, cry: 'cormorant' }, great_white_pelican: { v: 15, back: 2.6, lat: 1.9, long: .5, amp: .42, cry: 'pelican' },
    greater_flamingo: { v: 16.5, back: 1.75, lat: 1.0, long: .7, amp: .42, coast: .8, cry: 'flamingo' }, blue_crane: { v: 16, back: 2.9, lat: 2.0, long: .6, amp: .40, coast: .7, cry: 'crane' } };
  const HN = 128, lane = { x: 0, y: 0, z: 0, h: 0 }, hs = [0, 0, 0, 0, 0];
  function passing(id, [km, off, below, n]) {
    const S = SPECIES[id], T = TRAVEL[id], s0 = km * 1000, home = s0 > flight.TURN, lo = home ? flight.TURN + 200 : 200, hi = home ? flight.LEN - 200 : flight.TURN - 200, p = V();
    const onLane = s => { s = clamp(s, lo, hi); const h = flight.headingAt(s, 150); flight.path(s, p); lane.x = p.x + Math.cos(h) * off; lane.z = p.z - Math.sin(h) * off; lane.y = p.y - below; lane.h = h + PI; return lane; }; onLane(s0); const c = { ...lane };
    const it = flock(id, c.x, c.z, { y: c.y, n: Math.max(3, Math.round(n * (.5 + .5 * Qn))), reach: 2600, shade: 4, seen: -99, fs: 0, clock: r() * 20,
      start() { let a = 0, b = 0; for (let i = 0; i < it.n; i++) { const arm = !i ? 0 : r() < T.long ? 1 : -1, k = arm > 0 ? ++a : arm < 0 ? ++b : 0; it.birds.push(bird({ id: r(), k, back: k * T.back * (.88 + .16 * r()) + (r() - .5) * T.back * .7, lat: arm * k * T.lat + (r() - .5) * T.lat * .8, jy: (r() - .5) * 1.5, ph: r() * 9, rate: .90 + .2 * r(), sc: .92 + .14 * r() })); }
        it.H = Array.from({ length: 5 }, () => new Float64Array(HN)); },
      put() { it.x = c.x; it.z = c.z; it.ly = c.y; it.lh = c.h; it.om = 0; it.u = s0; it.v = T.v; it.head = 0; it.run1 = 0; const [X, Y, Z, H, O] = it.H; for (let i = 0; i < HN; i++) { const d = (HN - i) % HN; X[i] = c.x - Math.sin(c.h) * d; Z[i] = c.z - Math.cos(c.h) * d; Y[i] = c.y; H[i] = c.h; O[i] = 0; } },
      run(dt, t) {
        if (t - it.seen > 8 || Math.abs(flight.s - it.fs) > 300) it.put(); it.seen = t; it.fs = flight.s; const orb = flight.orbit, go = !orb && flight.outward !== home && flight.s > s0 - 760 && flight.s < s0 + 2600; let want, y;
        if (go) { if (!it.going) it.u = flight.nearest(it.x, it.z, Math.max(lo, s0 - 1500), Math.min(hi, s0 + 4000)).s; for (let i = 0; i < 2; i++) { onLane(it.u); it.u = clamp(it.u + (it.x - lane.x) * Math.sin(lane.h) + (it.z - lane.z) * Math.cos(lane.h), lo, hi); } y = onLane(it.u + 55).y; const w = (noise2(t * .05, s0) - .5) * 24; want = Math.atan2(lane.x + Math.cos(lane.h) * w - it.x, lane.z - Math.sin(lane.h) * w - it.z); }
        else { if (it.going !== false) { it.ox = orb ? orb.x : c.x; it.oz = orb ? orb.z : c.z; } y = it.ly; const dx = it.x - it.ox, dz = it.z - it.oz, d = Math.hypot(dx, dz); want = Math.atan2(dx, dz) + PI / 2 + clamp((d - 80) / 60, -1.2, 1.3); } // going round with us, or waiting for us
        it.going = go; it.om = damp(it.om, clamp(angleDelta(it.lh, want) * .8, -.26, .26), 1.6, dt); it.lh += it.om * dt; y = Math.max(y, ground(it.x, it.z) + 16); it.ly += clamp((y - it.ly) * .2, -1.6, 1.6) * dt; const v = it.v = damp(it.v, go && camD(it.x, it.z) < 420 && (it.x - flight.pos.x) * Math.sin(it.lh) + (it.z - flight.pos.z) * Math.cos(it.lh) < 120 ? T.v + 7 : T.v, .5, dt); it.x += Math.sin(it.lh) * v * dt; it.z += Math.cos(it.lh) * v * dt; it.run1 += v * dt; // a tail wind while we are beside them
        const [X, Y, Z, H, O] = it.H; while (it.run1 >= 1) { it.run1 -= 1; it.head = (it.head + 1) % HN; X[it.head] = it.x - Math.sin(it.lh) * it.run1; Z[it.head] = it.z - Math.cos(it.lh) * it.run1; Y[it.head] = it.ly; H[it.head] = it.lh; O[it.head] = it.om; }
        it.clock += dt; const beatT = it.clock % 17; let flapping = 0;
        for (const b of it.birds) {
          const w = noise2(t * .16 + b.id * 40, b.k) - .5, w2 = noise2(t * .19 + b.id * 70, 7) - .5, back = b.back + 1.2 + w2 * 1.6, f = clamp(back - it.run1, 0, HN - 2), i = f | 0, k = f - i, i0 = (it.head - i + HN) % HN, i1 = (i0 - 1 + HN) % HN; for (let j = 0; j < 5; j++) hs[j] = lerp(it.H[j][i0], it.H[j][i1], k);
          const lat = b.lat + w * 1.5; b.x = hs[0] - Math.cos(hs[3]) * lat; b.z = hs[2] + Math.sin(hs[3]) * lat; b.y = hs[1] + b.jy + w2 * 1.8; b.h = hs[3] + w * .05; b.ro = bankFor(T.v, hs[4]) + w * .16; b.pi = .02 + w2 * .05;
          if (id === 'great_white_pelican') { const fl = beatT - b.k * .5, on = fl > 0 && fl < 5.5; flapping += on ? 1 : 0; b.dih = damp(b.dih, on ? .05 : .085, 2, dt); b.amp = damp(b.amp, on ? T.amp : .012, on ? 3 : 2.2, dt); b.ph += dt * TAU * S.hz * b.rate; }
          else beat(b, S, dt, t, noise2(t * .45 + b.id * 63, b.k * .3) > T.coast ? 0 : 1, T.amp);
          if (id === 'cape_gannet') { b.down = damp(b.down, .3, 2, dt); b.tuck = .06; } }
        middle(it); if (id === 'great_white_pelican') it.special = flapping < it.n * .25; else if (id === 'cape_cormorant') { const dx = it.center.x - camPos.x, dz = it.center.z - camPos.z; it.special = (dx * sun.x + dz * sun.z) / ((Math.hypot(dx, dz) || 1) * (Math.hypot(sun.x, sun.z) || 1)) > .72; }
        if (camD(it.center.x, it.center.z) < 600) voice(it, T.cry, it.center.x, it.center.y, it.center.z, .35, 7);
      } }); return it;
  }

  // ================= kelp gulls: ambient, not in the notebook =================
  const gullS = SPECIES.kelp_gull, gulls = [], newGull = (o) => { const b = bird({ id: r(), ph: r() * 9, rate: .92 + .16 * r(), sc: .93 + .13 * r(), dir: r() < .5 ? 1 : -1, v: 11.5, ...o }); gulls.push(b); return b; };
  // places where they always hang about
  const haunts = [[-34.1641, 18.8590, 14], [-34.3743, 18.8948, 18], [-34.3456, 19.0137, 9], [-34.4336, 19.2252, 18], [-34.4205, 19.2440, 9], [-34.5869, 19.3430, 20], [-34.6162, 19.3555, 10], [-34.6829, 19.4170, 26], [-34.7806, 19.6396, 8], [-34.8003, 20.0580, 20], [-34.6663, 20.2322, 12]].map(([a, o, n]) => ({ ...ll(a, o), n: Math.round(n * Math.max(.5, Qn)), birds: null, quiet: 3 }));
  const FISHING = new Set(['skiboat', 'chukkie', 'cageboat']), boats = new Map(), strays = [], escort = { next: 22, on: 0, birds: [], quiet: 0 }, far = V(), fwd = V(), right = V(); let scan = 0, strayT = 0;
  function runGulls(dt, t, env) {
    const P = pools.kelp_gull; if (!P.ready()) return; const fly = flight.airborne !== false && flight.s > 14000 && flight.s < flight.LEN - 14000;
    for (const h of haunts) { const d = camD(h.x, h.z); if (d > 2600) continue; h.birds ??= Array.from({ length: h.n }, () => { const R = 18 + 70 * r(), a = r() * TAU; return bird({ id: r(), ph: r() * 9, rate: .92 + .16 * r(), sc: .93 + .13 * r(), dir: r() < .5 ? 1 : -1, v: 11, R, H: 7 + 34 * r() * r(), x: h.x + Math.sin(a) * R, z: h.z + Math.cos(a) * R, y: 20 }); }); if ((h.quiet -= dt) < 0 && d < 900) { h.quiet = 4 + 7 * Math.random(); say('gull', sp.set(h.x, 10, h.z), .5); } for (const b of h.birds) { soar(b, gullS, dt, t, h.x, b.H, h.z, b.R, 10.5, { wander: 1.5, turn: .8, hv: 9 }); P.draw(b); } }
    // behind the fishing boats: a loose, swirling cloud that keeps up with the stern
    if ((scan -= dt) < 0) { scan = 1; for (const o of ctx.boats || []) if (!boats.has(o) && o.item && FISHING.has(o.kind)) boats.set(o, { o: o.item, rec: o, birds: null, last: V().copy(o.item.center), v: V(), quiet: 1 }); }
    for (const g of boats.values()) {
      const c = g.o.center, d = camD(c.x, c.z); if (d > 2400) { g.rec.gulls = 0; g.last.copy(c); continue; } const jx = c.x - g.last.x, jz = c.z - g.last.z; if (jx * jx + jz * jz > 400) { g.last.copy(c); if (g.birds) for (const b of g.birds) { b.x += jx; b.z += jz; } } /* a boat is put on its course when first seen: the gulls go with it */ if (dt > 0) { g.v.x = damp(g.v.x, clamp((c.x - g.last.x) / dt, -15, 15), 1, dt); g.v.z = damp(g.v.z, clamp((c.z - g.last.z) / dt, -15, 15), 1, dt); g.last.copy(c); } const sp0 = Math.hypot(g.v.x, g.v.z), hx = sp0 > .4 ? g.v.x / sp0 : Math.sin(g.rec.yaw || 0), hz = sp0 > .4 ? g.v.z / sp0 : Math.cos(g.rec.yaw || 0);
      g.birds ??= Array.from({ length: Math.round((14 + 16 * r()) * Math.max(.6, Qn)) }, (_, i) => bird({ id: r(), k: i, ph: r() * 9, rate: .95 + .2 * r(), sc: .93 + .13 * r(), dir: r() < .5 ? 1 : -1, v: 11, R: 5 + 17 * r(), H: 2 + 11 * r() * r() + 1, back: 8 + 26 * r(), x: c.x + (r() - .5) * 40, z: c.z + (r() - .5) * 40, y: 6 }));
      if ((g.quiet -= dt) < 0 && d < 1000) { g.quiet = 2.5 + 4 * Math.random(); say('gull', sp.set(c.x, 6, c.z), .55); }
      g.rec.gulls = sp0 > .6 ? g.birds.length : 5; // people.js reads this: gulls behind the boat are its special moment
      for (const b of g.birds) { soar(b, gullS, dt, t, c.x - hx * b.back, b.H, c.z - hz * b.back, b.R, 10, { wander: 1.6, turn: 1.5, hv: 5, climb: 3.5, amp: .58, wx: g.v.x * .8, wz: g.v.z * .8 }); if (b.k < (sp0 > .6 ? 99 : 5)) P.draw(b); }
    }
    // strays along the surf line, met again and again
    if (fly && (strayT -= dt) < 0) { strayT = .8; const want = Math.round(16 * Qn); for (let i = strays.length - 1; i >= 0; i--) { const b = strays[i]; if (camD(b.x, b.z) > 1700) strays.splice(i, 1); } if (strays.length < want) { const s = flight.s + 350 + 1100 * Math.random(), h = flight.headingAt(clamp(s, 0, flight.LEN)); flight.path(clamp(s, 0, flight.LEN), far); const off = flight.outward ? 90 + 330 * Math.random() : 330 + 420 * Math.random(), x = far.x + Math.cos(h) * off, z = far.z - Math.sin(h) * off, n = Math.random() < .3 ? 3 : 1; const a = Math.random() * TAU; for (let i = 0; i < n; i++) strays.push(bird({ id: Math.random(), ph: r() * 9, rate: 1, dir: 1, sc: .95 + .1 * r(), v: 11, h: a, y: 14 + 30 * Math.random(), cx: x, cz: z, x: x + i * 5, z: z + i * 4, H: 9 + 34 * Math.random(), gx: Math.sin(h) * 5 * (Math.random() < .5 ? 1 : -1), gz: Math.cos(h) * 5 * (Math.random() < .5 ? 1 : -1) })); } }
    for (const b of strays) { b.cx += b.gx * dt; b.cz += b.gz * dt; soar(b, gullS, dt, t, b.cx, b.H, b.cz, 45, 11.5, { wander: 1.8, turn: .6 }); P.draw(b); }
    escorts(dt, t, P, fly);
  }
  // now and then one or two come and hang beside the window, look in, and peel away
  function escorts(dt, t, P, fly) {
    const E = escort, h = flight.heading; if (!E.on) { E.next -= dt; if (E.next < 0 && fly && flight.speed < 60) { E.on = 1; E.t = 0; E.T = 17 + 8 * Math.random(); E.side = Math.random() < .8 ? 1 : -1; E.birds = Array.from({ length: 1 + (Math.random() * 2.6 | 0) }, (_, i) => bird({ id: Math.random(), ph: Math.random() * 9, rate: 1.02 + .1 * Math.random(), sc: .95 + .1 * Math.random(), o: [17 + i * 5 + 5 * Math.random(), -2.4 - 3 * Math.random() - i, i * 5.5 * (Math.random() < .5 ? -1 : 1)], lag: i * .8 })); } return; }
    E.t += dt; E.quiet -= dt; right.set(Math.cos(h), 0, -Math.sin(h)); fwd.set(-Math.sin(h), 0, -Math.cos(h)); if (E.quiet < 0) { E.quiet = 3 + 4 * Math.random(); const b = E.birds[0]; say('gull', sp.set(b.x, b.y, b.z), .4); }
    for (const b of E.birds) { const u = clamp((E.t - b.lag) / (E.T - 3)), a = 1 - smooth(0, .24, u), z = smooth(.78, 1, u), n1 = noise2(t * .33 + b.id * 50, 3) - .5, n2 = noise2(t * .4 + b.id * 50, 9) - .5, n3 = noise2(t * .27 + b.id * 50, 21) - .5; const R = E.side * (b.o[0] + a * 45 + z * z * 90 + n1 * 5), F = b.o[2] + a * 75 - z * 60 + n3 * 9 + 4 - u * 5, Y = b.o[1] - a * 14 + z * z * 16 + n2 * 3.2;
      b.x = flight.pos.x + right.x * R + fwd.x * F; b.z = flight.pos.z + right.z * R + fwd.z * F; b.y = flight.pos.y + Y; b.h = h + PI - E.side * (z * .9 - a * .35) + n1 * .12; b.ro = damp(b.ro, clamp(E.side * (z * 1.1 - a * .35) + n1 * .5, -1, 1), 3, dt); b.pi = .05 + n2 * .16; b.yaw = -E.side * (.35 + n3 * .9) * (1 - z) * -1; beat(b, gullS, dt, t, a > .1 || z > .1 ? .9 : smooth(.44, .56, noise2(t * .5 + b.id * 71, 2)), .5); P.draw(b); }
    if (E.t > E.T + 1.5) { E.on = 0; E.next = 65 + 75 * Math.random(); }
  }

  // ================= where they are =================
  const whales = ctx.items.filter(o => o.id === 'brydes_whale' && o.center).filter(o => !SITES.gannets.some(g => Math.hypot(g[0] - o.center.x, g[1] - o.center.z) < 1500));
  const spot = (km, off) => { const p = flight.path(km * 1000, V()), h = flight.headingAt(km * 1000, 100); return { x: p.x + Math.cos(h) * off, z: p.z - Math.sin(h) * off, h }; };
  for (const [x, z, n] of SITES.gannets) gannets({ x, z }, n); for (const [km, off, n] of SITES.plunges) gannets(spot(km, off), n); for (const o of whales) gannets({ x: o.center.x, z: o.center.z }, 45, o);
  for (const [x, z, n] of SITES.cormorants) cormorants(flight.nearest(x, z, 0, flight.TURN).s / 1000, n); for (const [km, n] of SITES.skeins) cormorants(km, n);
  for (const [km, off] of SITES.oystercatchers) oystercatchers(spot(km, off));
  for (const [km, off, n, o] of SITES.pelicans) pelicans(spot(km, off), n, o);
  for (const [km, off, n, o] of SITES.flamingos) { const q = spot(km, off); flamingos(q, n, { turn: Math.atan2(-Math.cos(q.h), Math.sin(q.h)), ...o }); }
  cranes({ x: -60830, z: -41950 }, [5, 7, 9][quality.level]); for (const [km, off, n] of SITES.cranes) cranes(spot(km, off), n);
  for (const id in SITES.passing) for (const f of SITES.passing[id]) passing(id, f);

  // one species is built at a time, a few milliseconds per frame
  let job = null, warmed = 0; const queue = () => Object.values(pools).find(p => p.want && !p.meshes);
  function update(dt, t, env) {
    if (!job) { const p = queue(); if (p) job = { p, g: p.build() }; }
    if (job) { const t0 = performance.now(); let d; do d = job.g.next().done; while (!d && performance.now() - t0 < 3.5); const e = performance.now() - t0; stats.worst = Math.max(stats.worst, e); stats.total += e; if (d) { if (!warmed++) view?.warm?.(job.p.group); job = null; } }
    if (!fresh) prepare(); runGulls(dt, t, env); for (const k in pools) if (pools[k].meshes) pools[k].end();
    fresh = false;
  }
  prepare = () => { fresh = true; camPos.copy(camera.position); _pv.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse); frustum.setFromProjectionMatrix(_pv); for (const k in pools) if (pools[k].meshes) pools[k].begin(); };
  const stats = { worst: 0, total: 0 }; prepare();
  return { items, update, pools, stats, escort, strays, haunts, boats };
}

// ------------------------------------------------------------------ places ------------------------------------------------------------------
// world metres. The gannets hunt over the shoals of life/fish.js (BAITBALLS) and wherever life/whales.js has put a Bryde's whale.
const SITES = {
  gannets: [[-60400, -8260, 60], [-12510, 18410, 110], [26980, 38200, 60], [44180, 43660, 90]],
  cormorants: [[-58199, -19736, 60], [-28620, 808, 80], [-5015, 29024, 190], [66000, 29700, 60]],
  skeins: [[61, 90], [89, 70], [111, 80], [149, 90], [183, 90], [206, 110]], // [km, number]
  // the rest is measured from the line of flight, because what counts is how near we pass: [km along the route (over 238: on the way home), metres to the right of it (- left), number]
  plunges: [[186, 260, 45], [312, 210, 55], [352, 200, 45], [424, 210, 60]],
  // Hangklip, Klein River mouth, the lagoon shore, Pearly Beach, Suiderstrand
  oystercatchers: [[53.2, 55], [98, -70], [100, -130], [147, -115], [204.1, 129]],
  // Bot River lagoon, Klein River lagoon, De Mond
  pelicans: [[75.4, -240, 22, { y: 118, ax: 45, az: 35 }], [100.2, -270, 15, { y: 105, dir: -1, ax: 45, az: 35 }], [223.4, -240, 15, { y: 88, dir: -1, ax: 45, az: 35 }]],
  flamingos: [[74.9, -205, 170, { rx: 46, rz: 24, la: 85, lb: 110 }], [99.9, -290, 80, { rx: 34, rz: 20, la: 80, lb: 105 }], [223, -125, 55, { rx: 30, rz: 14, la: 60, lb: 110 }]],
  // the farm below the Helderberg, the Struisbaai plain, the flats at De Mond
  cranes: [[219, -165, 9], [223, -238, 14]],
  passing: { // [km, metres right, metres below us, number]
    cape_gannet: [[112, 92, 42, 9], [176, 88, 42, 11], [330, 85, 38, 13], [440, 90, 38, 11]],
    cape_cormorant: [[62, 82, 54, 24], [192, 80, 56, 26], [335, 78, 50, 30], [418, 80, 54, 26]],
    great_white_pelican: [[74.8, -150, 40, 11], [99.6, -150, 36, 9], [394, 135, 42, 13]],
    greater_flamingo: [[73.6, -130, 52, 15], [222.2, -120, 44, 11], [259, 115, 46, 13]],
    blue_crane: [[215.5, -115, 46, 4], [226.5, -115, 44, 5]],
  },
};

// ------------------------------------------------------------------ for the studio ------------------------------------------------------------------
// studio.html?m=life/birds&model=cape_gannet&act=fly|glide|dive|float|stand|feed|walk|dance|poses|mid|lo
export function buildModel(name, { rng }) {
  const S = SPECIES[name], group = new THREE.Group(), gs = [0, 1, 2].map(l => { const g = buildGeometry(S, l); let q; do q = g.next(); while (!q.done); return q.value; }), it = buildAtlas(S); let q; do q = it.next(); while (!q.done); const { m, dm } = makeMaterials(S, q.value), leg = S.legs.l1 + S.legs.l2 - S.legs.y, B = [], meshes = []; let act = 'fly';
  const mk = (g, n) => { const k = new THREE.InstancedMesh(g, m, n); k.customDepthMaterial = dm; k.frustumCulled = false; k.at = ['iA', 'iB', 'iC'].map(a => { const x = new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4); g.setAttribute(a, x); return x; }); group.add(k); meshes.push(k); return k; };
  function show(k, list) { list.forEach((b, i) => { _e.set(-b.pi, b.h, b.ro); _q.setFromEuler(_e); _m.compose(_p.set(b.x, b.y, b.z), _q, _s.set(1, 1, 1)); k.setMatrixAt(i, _m); [[b.ph, b.amp, b.tuck, b.dih], [b.legs, b.up, b.down, b.fold], [b.walk, b.stride, b.yaw, b.id]].forEach((v, j) => k.at[j].array.set(v, i * 4)); }); k.count = list.length; k.instanceMatrix.needsUpdate = true; for (const a of k.at) a.needsUpdate = true; }
  const stand = o => bird({ legs: 1, up: 1, fold: 1, y: leg, ...o });
  return { group, S, setAction(a) { act = a; B.length = 0; const P = { fly: [bird({ amp: .5 })], glide: [bird({ dih: .07, amp: .03 })], dive: [bird({ tuck: 1, pi: -1.3 }), bird({ tuck: .55, x: S.span, pi: -.8 }), bird({ tuck: .3, x: -S.span })], float: [bird({ fold: 1, up: 1 })], stand: [stand({})], feed: [stand({ down: 1 })], walk: [stand({ stride: .8, down: .3 })],
      poses: [0, 1, 2, 3, 4, 5].map(i => bird({ amp: .5, ph: i * TAU / 6, x: (i % 3 - 1) * S.span * 1.15, z: (i / 3 | 0) * S.span * .7 })), group: [stand({ x: 0 }), stand({ x: .8, z: .5, h: 1.2, down: 1 }), stand({ x: -.9, z: -.3, h: -.8, stride: .7, walk: 1 }), stand({ x: .3, z: -1.2, h: 2.4, up: .8, fold: 0, amp: .6, ph: 1.4, dih: .35 })] }[act] || [bird({ amp: .5 })]; if (!/float|stand|feed|walk|group/.test(a)) for (const b of P) b.y += 2; B.push(...P); mk(gs[act === 'mid' ? 1 : act === 'lo' ? 2 : 0], B.length); },
    update(dt) { for (const b of B) { if (act !== 'poses') b.ph += dt * TAU * S.hz; b.walk += dt * 5; } if (meshes[0]) show(meshes[0], B); } };
}
