// Anim lab: a stepped, deterministic stage for the animator. window.__lab.step(n, ctx) advances n frames of 1/60 s; people walk along +z.
// ?looks=hero,soldier:3,townsperson:5&weapon=none   Used by animlab.mjs for contact sheets and foot-slide numbers. Not shipped.
import * as THREE from '../../src/vendor/three-lite.js';
import { createHumanKit, UNITS_PER_M } from '../../src/gfx/human/index.js';
import { makeLook, heroLook } from '../../src/gfx/human/looks.js';
import { CLIPS, loadClips } from '../../src/gfx/human/anim.js';
const q = new URLSearchParams(location.search);
const gl = new THREE.WebGLRenderer({ canvas: document.getElementById('c'), antialias: true }); gl.setPixelRatio(1);
gl.toneMapping = THREE.ACESFilmicToneMapping; gl.toneMappingExposure = 0.9; gl.shadowMap.enabled = false;
const scene = new THREE.Scene(); scene.background = new THREE.Color(0x9fb3c8);
scene.add(new THREE.HemisphereLight(0xffffff, 0x887766, 1.6)); const sun = new THREE.DirectionalLight(0xfff0d8, 2.2); sun.position.set(80, 140, 60); scene.add(sun);
const ground = new THREE.Mesh(new THREE.PlaneGeometry(4000, 4000), new THREE.MeshStandardMaterial({ color: 0x8d7a62, roughness: 0.95 })); ground.rotation.x = -Math.PI / 2; scene.add(ground);
// ground ticks every 0.5 m so sliding is visible in sheets
for (let i = -40; i < 400; i++) { const m = new THREE.Mesh(new THREE.BoxGeometry(60, 0.2, 0.5), new THREE.MeshBasicMaterial({ color: i % 2 ? 0x5a4a3a : 0xd8c8a8 })); m.position.set(0, 0.1, i * 0.5 * UNITS_PER_M); scene.add(m); }
await loadClips();
const kit = await createHumanKit(THREE, { atlas: 512, waitHigh: q.get('wait') !== '0', tier: q.get('tier') || 'medium' });
const lookOf = (r, i) => (r.startsWith('hero') ? heroLook({ body: 'm', skin: '#c68a5a', hair: '#1b1210', hairStyle: 'short', eyes: '#3a7bd8', outfitColor: '#ff8a1f', accent: '#e8432e' }, r.split(':')[1] || q.get('weapon') || 'none') : makeLook(r.split(':')[0], Number(r.split(':')[1] || i + 1)));
const roles = (q.get('looks') || 'hero').split(','); const people = roles.map((r, i) => { const L = lookOf(r, i); if (q.has('ov') && !r.startsWith('hero')) Object.assign(L, JSON.parse(q.get('ov'))); const H = kit.spawn(L); H.root.position.set((i - (roles.length - 1) / 2) * 40, 0, 0); scene.add(H.root); H.z0 = 0; H.z = 0; H.x0 = H.root.position.x; return H; });
const cam = new THREE.PerspectiveCamera(30, 1, 1, 6000);
const P = new THREE.Vector3(); const bonePos = (H, n) => { H.root.updateMatrixWorld(true); H.bones[n].getWorldPosition(P); return [P.x, P.y, P.z]; };
let time = 0; let frames = 0;
const lab = window.__lab = {
  CLIPS: () => [...CLIPS.keys()].length, people,
  step(n, ctx = {}, only) { for (let f = 0; f < n; f++) { people.forEach((H, i) => { if (only !== undefined && only !== i) return; const c = typeof ctx === 'function' ? ctx(i, time, H) : ctx; const dt = 1 / 60; if (c.gait) Object.assign(H.gait, c.gait); H.update(dt, { time, snap: false, ...c }); H.z += ((c.speed || 0) * dt) * (c.noMove ? 0 : 1); H.root.position.z = H.z; }); time += 1 / 60; frames++; } },
  feet(i = 0) { const H = people[i]; const o = {}; for (const n of ['foot_L', 'foot_R', 'toe_L', 'toe_R', 'hips_root', 'head', 'hand_L', 'hand_R']) o[n] = bonePos(H, n); return { ...o, scale: UNITS_PER_M * H.look.height }; },
  cam(i, view, dist = 120, hy = 34, az) { const H = people[i]; const a = ((az ?? { side: 90, front: 0, back: 180, three: 40, top: 0 }[view]) || 0) * Math.PI / 180; const x = H.root.position.x; const z = H.root.position.z;
    if (view === 'top') { cam.position.set(x, dist * 1.6, z + 0.01); cam.up.set(0, 0, 1); cam.lookAt(x, 0, z); } else { cam.up.set(0, 1, 0); cam.position.set(x + Math.sin(a) * dist, hy + 6, z + Math.cos(a) * dist); cam.lookAt(x, hy, z); } },
  camBone(i, bone, az = 0, el = 10, dist = 18) { const H = people[i]; const b = bonePos(H, bone); const a = az * Math.PI / 180; const e = el * Math.PI / 180; cam.up.set(0, 1, 0); cam.position.set(b[0] + Math.sin(a) * Math.cos(e) * dist, b[1] + Math.sin(e) * dist, b[2] + Math.cos(a) * Math.cos(e) * dist); cam.lookAt(b[0], b[1], b[2]); },
  // contact strip: spec {i, frames:[n..], ctx:'js expr of f (frame) and t (s)', views:[{view|bone,..}], tw, th}; returns a PNG data URL (rows = views, columns = frames)
  strip(spec) { const tw = spec.tw || 180; const th = spec.th || 240; const fr = spec.frames; const views = spec.views; const cv = document.createElement('canvas'); cv.width = tw * fr.length; cv.height = th * views.length; const g = cv.getContext('2d'); const fn = new Function('f', 't', 'return (' + spec.ctx + ');'); const i = spec.i || 0; const end = Math.max(...fr);
    for (let f = 0; f <= end; f++) { lab.step(1, fn(f, f / 60), i); const col = fr.indexOf(f); if (col < 0) continue;
      views.forEach((v, row) => { if (v.bone) lab.camBone(i, v.bone, v.az || 0, v.el ?? 10, v.dist || 18); else if (v.view === 'game') { const H = people[i]; const x = H.root.position.x; const z = H.root.position.z; cam.up.set(0, 1, 0); cam.position.set(x + (v.dx || 0), v.h || 110, z - (v.dist || 150)); cam.lookAt(x, v.hy || 30, z); } else lab.cam(i, v.view, v.dist || 130, v.hy ?? 34, v.az); lab.render(tw, th); g.drawImage(gl.domElement, col * tw, row * th); }); }
    g.fillStyle = '#fff'; g.font = '12px sans-serif'; fr.forEach((f, c) => g.fillText(spec.labels ? spec.labels[c] : (f / 60).toFixed(2) + 's', c * tw + 4, 14)); return cv.toDataURL('image/png'); },
  render(w, h) { gl.setSize(w, h, false); cam.aspect = w / h; cam.updateProjectionMatrix(); gl.render(scene, cam); },
};
window.__ready = true;
