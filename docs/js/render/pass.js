// Tiny helpers for full-screen passes.
import * as THREE from 'three';
const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1), scene = new THREE.Scene();
const tri = new THREE.BufferGeometry(); tri.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
const mesh = new THREE.Mesh(tri); mesh.frustumCulled = false; scene.add(mesh); scene.matrixWorldAutoUpdate = false;

const made = new Set();
export const pass = (fragmentShader, uniforms, extra) => { const m = new THREE.ShaderMaterial({ depthTest: false, depthWrite: false, toneMapped: false, blending: THREE.NoBlending,
  vertexShader: 'varying vec2 vUv; void main(){ vUv = position.xy * .5 + .5; gl_Position = vec4(position.xy, 0., 1.); }', fragmentShader: 'varying vec2 vUv;\n' + fragmentShader, uniforms, ...extra }); made.add(m); return m; };
// start compiling every pass made so far, in the background
export function warmPasses(renderer) { const out = [...made]; for (const m of out) { mesh.material = m; renderer.compile(scene, cam); } made.clear(); return out; }
export function draw(renderer, material, target) { mesh.material = material; renderer.setRenderTarget(target); renderer.render(scene, cam); }
export const target = (w, h, o) => new THREE.WebGLRenderTarget(Math.max(1, w | 0), Math.max(1, h | 0), { type: THREE.HalfFloatType, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: false, ...o });
export const v = value => ({ value });
