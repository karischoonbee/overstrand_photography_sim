// The look of the morning: hand-tuned keyframes, interpolated by hour, under a sun that moves as it does over the Overstrand on 24 December.
// Method after palette.js in Mabamba (GPL-3.0). Colours are sRGB hex times a linear gain; scene values are pre-exposed (white is about 1).
import * as THREE from 'three';
const LAT = -34.5 * Math.PI / 180, DEC = -23.42 * Math.PI / 180, NOON = 12.72;   // solar noon in South African time at 19.3 E
//        zenith            mid sky           horizon haze      glow round sun    sun light         clouds lit        clouds shade      sea fog
const K = [
  { h: 5.4,  zen: ['#2f4f86', .28], mid: ['#7f86ac', .38], hor: ['#c79aa4', .46], glow: ['#ff9458', .95], sun: ['#ff8a55', .6],  lit: ['#f59a86', .85], shd: ['#5e6288', .34], mist: ['#9d9cb8', .42],
    env: .95, haze: 3.6e-5, md: 9e-4, mh: 32, bank: .9, mg: .42, cover: .34, ex: 1.62, sh: [.93, .97, 1.09], hi: [1.05, .99, .94], sat: 1.02 },
  { h: 5.8,  zen: ['#3a62a0', .36], mid: ['#a3a0b8', .48], hor: ['#dcb4a4', .56], glow: ['#ffa75e', 1.3], sun: ['#ffb07a', 2.7], lit: ['#ffb184', 1.1], shd: ['#7a76a0', .42], mist: ['#b8aebf', .50],
    env: .92, haze: 3.2e-5, md: 7e-4, mh: 30, bank: .9, mg: .5, cover: .34, ex: 1.46, sh: [.93, .98, 1.08], hi: [1.05, 1, .93], sat: 1.04 },
  { h: 6.4,  zen: ['#3f73b8', .46], mid: ['#9db4d6', .60], hor: ['#dccdc2', .66], glow: ['#ffc07a', 1.4], sun: ['#ffcfa0', 4.0], lit: ['#ffd2a0', 1.2], shd: ['#8b92b2', .52], mist: ['#c8c4c8', .56],
    env: .80, haze: 2.7e-5, md: 4e-4, mh: 28, bank: .8, mg: .45, cover: .33, ex: 1.24, sh: [.94, .99, 1.06], hi: [1.04, 1, .95], sat: 1.05 },
  { h: 7.2,  zen: ['#3a76c4', .54], mid: ['#84aede', .68], hor: ['#cfd8dc', .72], glow: ['#ffdca4', 1.2], sun: ['#ffe3c4', 4.7], lit: ['#ffeccc', 1.25], shd: ['#8c9fc0', .58], mist: ['#d2d6d4', .60],
    env: .68, haze: 2.2e-5, md: 1.2e-4, mh: 26, bank: .7, mg: .25, cover: .31, ex: 1.10, sh: [.95, 1, 1.05], hi: [1.03, 1, .96], sat: 1.06 },
  { h: 8.4,  zen: ['#2f6fc4', .56], mid: ['#78a8de', .70], hor: ['#c4d8e6', .74], glow: ['#fff0cc', 1.0], sun: ['#fff1dc', 5.0], lit: ['#fff8ea', 1.28], shd: ['#8ea4c4', .62], mist: ['#d6dedc', .60],
    env: .62, haze: 1.9e-5, md: 2e-5, mh: 25, bank: .6, mg: .12, cover: .31, ex: 1.02, sh: [.96, 1, 1.04], hi: [1.02, 1, .97], sat: 1.07 },
  { h: 10.5, zen: ['#2a68c0', .56], mid: ['#6c9fdc', .70], hor: ['#bcd2e2', .74], glow: ['#fffaec', .92], sun: ['#fff8ec', 5.1], lit: ['#ffffff', 1.28], shd: ['#8b9cb8', .62], mist: ['#ccd8d8', .58],
    env: .60, haze: 1.8e-5, md: 0, mh: 25, bank: .5, mg: .08, cover: .33, ex: .98, sh: [.96, 1, 1.04], hi: [1.02, 1, .97], sat: 1.07 },
];
const COL = ['zen', 'mid', 'hor', 'glow', 'sun', 'lit', 'shd', 'mist'], NUM = ['env', 'haze', 'md', 'mh', 'bank', 'mg', 'cover', 'ex', 'sat'];
for (const k of K) for (const c of COL) k[c] = new THREE.Color(k[c][0]).multiplyScalar(k[c][1]);
export const P = { sunDir: new THREE.Vector3(), moonDir: new THREE.Vector3(0, -1, 0), lightDir: new THREE.Vector3(), glowDir: new THREE.Vector3(), night: 0, moonUp: 0, elev: 0, sh: new THREE.Vector3(), hi: new THREE.Vector3() };
for (const c of COL) P[c] = new THREE.Color();
export function sunAt(hour, out) {          // x east, y up, z south
  const H = (hour - NOON) * Math.PI / 12, up = Math.sin(LAT) * Math.sin(DEC) + Math.cos(LAT) * Math.cos(DEC) * Math.cos(H);
  return out.set(-Math.cos(DEC) * Math.sin(H), up, -(Math.cos(LAT) * Math.sin(DEC) - Math.sin(LAT) * Math.cos(DEC) * Math.cos(H))).normalize();
}
export function palette(hour) {             // fills and returns P
  let i = 1; while (i < K.length - 1 && hour > K[i].h) i++;
  const a = K[i - 1], b = K[i], t = Math.min(1, Math.max(0, (hour - a.h) / (b.h - a.h)));
  for (const c of COL) P[c].lerpColors(a[c], b[c], t);
  for (const n of NUM) P[n] = a[n] + (b[n] - a[n]) * t;
  for (const n of ['sh', 'hi']) for (let j = 0; j < 3; j++) P[n].setComponent(j, a[n][j] + (b[n][j] - a[n][j]) * t);
  sunAt(hour, P.sunDir); P.elev = Math.asin(P.sunDir.y);
  P.lightDir.copy(P.sunDir); if (P.lightDir.y < .045) { const e = .045, k = Math.sqrt((1 - e * e) / (P.sunDir.x ** 2 + P.sunDir.z ** 2)); P.lightDir.set(P.sunDir.x * k, e, P.sunDir.z * k); }
  P.glowDir.copy(P.sunDir); P.glowDir.y = Math.max(0, P.glowDir.y); P.glowDir.normalize();
  return P;
}
