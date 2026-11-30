// The human pipeline: loads hero.glb once, then spawns any number of people from looks. A person is one skinned mesh (one draw call) built from the
// shells and body groups its look selects, plus run-time hair/headgear vertices, painted by its own albedo atlas and lit with the shared normal and
// roughness/metal maps. Cloth tails and long hair ride on short spring bone chains for secondary motion.
import { BONES, REST, pose, makePose, blendPose, copyPose, STRIDE_WALK, STRIDE_RUN, strideFor, gaitFor, hash01, CLIPS, attackPhase } from './anim.js';
import { shellsFor, geometryKey, lookKey } from './looks.js';
import { paintAtlas, paintFace, buildHeightRough, heightToNormal, NORMAL_STRENGTH, composeCloth } from './paint.js';
import { buildHeadgear, buildSashTail, EXTRA_BONES } from './headgear.js';
import { createProps, paintPropsAtlas, PROP_CELL } from './props.js';
import { rng } from './looks.js';
import { heldProps } from './grips.js';
import { planFingers } from './fingers.js';
import { createHands } from './hands.js';
import { loadHighPack, createHeadMaterials, buildHeadGeometry, createFace, pickIdentity, loadHairPack, buildHairGeometry, hairMaterial, hairNames } from './highpack.js';

export const UNITS_PER_M = 38.4;

// Hem bones: four single bones at the pelvis (front, back, left, right) that carry the lower part of the kurta and dhoti, driven by springs in H.update so the
// hem lags, flares and settles. Each skirt vertex gives up to HEM_MAX of its weight to the bone on its side, more toward the hem; the three strongest of its
// own bones are kept, so the stride still moves the cloth.
export const HEM_BONES = ['hem_F', 'hem_B', 'hem_L', 'hem_R']; const HEM_MAX = 0.5;
function hemWeights(jnt, wgt, pos, shellsInfo, picked, names, at) {
  const bi = HEM_BONES.map((n) => names.indexOf(n)); if (bi.some((i) => i < 0)) return; const done = new Set();
  for (const sn of ['tunic', 'dhoti', 'dhotiLong']) { if (!picked.includes(sn) || !shellsInfo[sn]) continue; const [v0, vc] = shellsInfo[sn].vertices;
    for (let i = v0; i < v0 + vc; i++) { if (done.has(i)) continue; done.add(i); const y = pos[i * 3 + 1]; let h = Math.max(0, Math.min(1, (at[1] + 0.03 - y) / 0.42)); h = h * h * (3 - 2 * h) * HEM_MAX; if (h < 0.02) continue;
      const dx = pos[i * 3] - at[0]; const dz = pos[i * 3 + 2] - at[2]; const k = Math.abs(dz) > Math.abs(dx) ? (dz > 0 ? 0 : 1) : (dx > 0 ? 2 : 3);
      const o = i * 4; const order = [0, 1, 2, 3].sort((a, b) => wgt[o + b] - wgt[o + a]); let sum = 0; for (let q = 0; q < 3; q++) sum += wgt[o + order[q]]; if (sum < 1e-4) continue;
      for (let q = 0; q < 3; q++) wgt[o + order[q]] *= (1 - h) / sum; jnt[o + order[3]] = bi[k]; wgt[o + order[3]] = h; } }
}
// Overlapping action: a joint that trails the motion of its parent and overshoots a little when the parent stops (follow-through). Underdamped spring (about 0.3).
function makeOverlap() { const j = () => ({ a: 0, v: 0 }); return { headY: j(), headX: j(), chestY: j(), foreL: j(), foreR: j(), handR: j() }; }
function overlapStep(j, drive, dt, k = 150, d = 8, lim = 0.25) { const h = Math.min(dt, 0.02); let n = Math.ceil(dt / h) || 1; const hh = dt / n; for (let i = 0; i < n; i++) { j.v += ((drive - j.a) * k - j.v * d) * hh; j.a += j.v * hh; } if (j.a > lim) { j.a = lim; j.v = 0; } else if (j.a < -lim) { j.a = -lim; j.v = 0; } return j.a; }
 // game units per metre: the hero is about 65 units tall
const CT = { 5120: Int8Array, 5121: Uint8Array, 5122: Int16Array, 5123: Uint16Array, 5126: Float32Array }; const NC = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 };
const DIV = { 5120: 127, 5121: 255, 5122: 32767, 5123: 65535 };

// Reads a GLB without a glTF loader (strided and normalised accessors included): the file is ours and tiny, so a 40-line reader is smaller than the loader.
export function parseGlb(buf) {
  const dv = new DataView(buf); if (dv.getUint32(0, true) !== 0x46546c67) throw new Error('not a GLB');
  const jl = dv.getUint32(12, true); const json = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 20, jl))); const bin = new DataView(buf, 20 + jl + 8);
  const acc = (i, asFloat = false) => {
    const a = json.accessors[i]; const v = json.bufferViews[a.bufferView]; const C = CT[a.componentType]; const n = NC[a.type]; const stride = v.byteStride || n * C.BYTES_PER_ELEMENT;
    const o = new (asFloat ? Float32Array : C)(a.count * n); const get = { 5120: 'getInt8', 5121: 'getUint8', 5122: 'getInt16', 5123: 'getUint16', 5126: 'getFloat32' }[a.componentType];
    for (let k = 0; k < a.count; k++) for (let c = 0; c < n; c++) { const x = bin[get](v.byteOffset + (a.byteOffset || 0) + k * stride + c * C.BYTES_PER_ELEMENT, true); o[k * n + c] = asFloat && a.normalized ? Math.max(-1, x / DIV[a.componentType]) : x; }
    return o;
  };
  return { json, acc, bin };
}

// tier: 'low' keeps the 1,500-triangle head of hero.glb; 'medium' and 'high' lazily load the Blender head pack (assets/characters/high) after the kit exists and swap
// every live human's head when it arrives (high uses the larger skin maps). waitHigh: resolve only after the pack is loaded (studio shots, tests).
export async function createHumanKit(THREE, { url = new URL('../../../assets/characters/hero.glb', import.meta.url).href, atlas = 512, anisotropy = 4, buffer, tier, highBase = new URL('../../../assets/characters/high/', import.meta.url).href, clothUrl = new URL('../../../assets/characters/cloth_normal.webp', import.meta.url).href, waitHigh = false, maxHigh } = {}) {
  if (!tier) tier = typeof navigator !== 'undefined' && /Mobi|Android/i.test(navigator.userAgent || '') ? 'medium' : 'high';
  const buf = buffer || await (await fetch(url)).arrayBuffer(); const { json, acc } = parseGlb(buf); const ex = json.asset.extras;
  const prim = json.meshes[0].primitives[0]; const nv = json.accessors[prim.attributes.POSITION].count;
  const base = { pos: acc(prim.attributes.POSITION), nor: acc(prim.attributes.NORMAL, true), uv: acc(prim.attributes.TEXCOORD_0, true), paint: acc(prim.attributes._PAINT, true), jnt: acc(prim.attributes.JOINTS_0), wgt: acc(prim.attributes.WEIGHTS_0, true), idx: acc(prim.indices) };
  const skin = json.skins[0]; const names = skin.joints.map((j) => json.nodes[j].name); const parentOf = new Array(names.length).fill(-1);
  skin.joints.forEach((j, i) => (json.nodes[j].children || []).forEach((c) => { const k = skin.joints.indexOf(c); if (k >= 0) parentOf[k] = i; }));
  const local = skin.joints.map((j) => json.nodes[j].translation); const world = names.map((_, i) => { let p = [0, 0, 0]; for (let k = i; k >= 0; k = parentOf[k]) p = p.map((v, c) => v + local[k][c]); return p; });
  const W = (n) => world[names.indexOf(n)];
  const legs = { l1: W('thigh_L')[1] - W('shin_L')[1], l2: W('shin_L')[1] - W('foot_L')[1] + 0.07 };
  const head = ex.head; const hipsY = W('hips_root')[1];
  const fingerPlan = planFingers(names, (n) => W(n), base.pos, base.jnt, base.wgt); // four finger bones pairs per hand (see fingers.js)
  // ---- shared textures ----
  const lin = (data, S) => { const t = new THREE.DataTexture(data, S, S, THREE.RGBAFormat); t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; t.anisotropy = anisotropy; t.flipY = false; t.needsUpdate = true; return t; };
  const hr = buildHeightRough(atlas); let nrm = heightToNormal(hr.h, atlas, (k) => NORMAL_STRENGTH[k] * (atlas / 512)); let nrmSize = atlas;
  // fold normals baked in Blender for the cloth cells (optional: without them the procedural folds stay)
  if (clothUrl && typeof createImageBitmap === 'function' && typeof document !== 'undefined') {
    try { const CS = tier === 'high' ? 1024 : 512; const bmp = await createImageBitmap(await (await fetch(clothUrl)).blob()); const cv = Object.assign(document.createElement('canvas'), { width: CS, height: CS }); const cg = cv.getContext('2d', { willReadFrequently: true }); cg.drawImage(bmp, 0, 0, CS, CS);
      const c = composeCloth(nrm, atlas, cg.getImageData(0, 0, CS, CS).data, CS); nrm = c.data; nrmSize = c.size; } catch (e) { console.warn('cloth fold normals unavailable, keeping the procedural folds', e); }
  }
  const normalTex = lin(nrm, nrmSize); const ormTex = lin(hr.orm, atlas);
  const propsCanvas = Object.assign(document.createElement('canvas'), { width: 256, height: 256 }); paintPropsAtlas(propsCanvas.getContext('2d'), 256);
  const propsMap = new THREE.CanvasTexture(propsCanvas); propsMap.flipY = false; propsMap.colorSpace = THREE.SRGBColorSpace; propsMap.anisotropy = 2;
  const propsOrm = (() => { const d = new Uint8Array(4 * 4 * 4); const set = (cell, rough, metal) => { const [cx, cy] = PROP_CELL[cell]; const o = (cy * 4 + cx) * 4; d[o] = 255; d[o + 1] = Math.round(rough * 255); d[o + 2] = Math.round(metal * 255); d[o + 3] = 255; }; for (const c of Object.keys(PROP_CELL)) set(c, 0.8, 0); set('steel', 0.34, 1); set('brass', 0.3, 1); set('leather', 0.6, 0); set('wood', 0.7, 0); const t = new THREE.DataTexture(d, 4, 4, THREE.RGBAFormat); t.magFilter = t.minFilter = THREE.NearestFilter; t.flipY = false; t.needsUpdate = true; return t; })();
  const propMat = new THREE.MeshStandardMaterial({ map: propsMap, roughnessMap: propsOrm, metalnessMap: propsOrm, roughness: 1, metalness: 1 });
  const props = createProps(THREE);
  const lampMat = new THREE.MeshBasicMaterial({ color: 0xffd49a });

  const geoCache = new Map(); const matCache = new Map(); const atlasCache = new Map();
  // ---- the lazily loaded head pack ----
  // how many humans may wear the heavy head at once (about 9k to 20k triangles and 4 draw calls each): the hero and bosses always do, the rest by free slot, far ones fall back to the cheap head
  const cap = maxHigh ?? (tier === 'high' ? 8 : tier === 'medium' ? 3 : 0); let active = 0;
  let high = null; const humans = new Set(); const headCache = new Map();
  const highReady = tier === 'low' ? Promise.resolve(null) : Promise.all([loadHighPack(THREE, { parse: parseGlb, base: highBase, size: 1024, anisotropy }), loadHairPack(THREE, { parse: parseGlb, base: highBase, anisotropy })]).then(([pack, hairPack]) => { high = { pack, hairPack, mats: createHeadMaterials(THREE, pack), hairMats: new Map() }; for (const h of [...humans].sort((a, b) => b.priority - a.priority)) h.upgradeHead?.(); return high; }).catch((e) => { console.warn('high head pack unavailable, keeping the base heads', e); return null; });
  if (waitHigh) await highReady;
  const patchMaterial = (m) => {
    m.onBeforeCompile = (sh) => {
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute vec2 paint;\nvarying float vCav;').replace('#include <begin_vertex>', '#include <begin_vertex>\n vCav = paint.y;');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vCav;').replace('#include <map_fragment>', '#include <map_fragment>\n diffuseColor.rgb *= mix(0.55, 1.0, vCav);')
        .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        { float skinM = ( ( vMapUv.x < 0.5 && vMapUv.y < 0.5 ) || ( vMapUv.x > 0.5 && vMapUv.x < 0.75 && vMapUv.y < 0.25 ) ) ? 1.0 : 0.0;
          float rim = pow( 1.0 - saturate( dot( normalize( vViewPosition ), normal ) ), 2.0 );
          totalEmissiveRadiance += diffuseColor.rgb * vec3( 1.0, 0.36, 0.24 ) * skinM * ( 0.035 + 0.2 * rim ); } // cheap subsurface glow: warm light that stays in thin skin`);
    };
    m.customProgramCacheKey = () => 'human-pbr';
  };
  function atlasFor(L) {
    const key = lookKey(L) + '#' + L.seed; let a = atlasCache.get(key); if (a) return a;
    const canvas = Object.assign(document.createElement('canvas'), { width: atlas, height: atlas }); const g = canvas.getContext('2d'); paintAtlas(g, atlas, L, 0);
    const tex = new THREE.CanvasTexture(canvas); tex.flipY = false; tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = anisotropy; tex.generateMipmaps = true; tex.minFilter = THREE.LinearMipmapLinearFilter;
    const mat = new THREE.MeshStandardMaterial({ map: tex, normalMap: normalTex, roughnessMap: ormTex, metalnessMap: ormTex, aoMap: ormTex, roughness: 1, metalness: 1, alphaTest: 0.4, alphaToCoverage: true, aoMapIntensity: 0.9, normalScale: new THREE.Vector2(0.8, 0.8), envMapIntensity: 1 });
    patchMaterial(mat); a = { canvas, tex, mat }; atlasCache.set(key, a); return a;
  }
  const extraBoneNames = (list) => list.flatMap((e) => e.names);
  function geometryFor(L, hp = !!high) {
    const key = geometryKey(L) + (hp ? '#hp' : ''); let G = geoCache.get(key); if (G) return G;
    const sel = shellsFor(L); if (hp) sel.groups = sel.groups.filter((g) => g !== 'head'); const ranges = [];
    for (const g of sel.groups) if (ex.groups[g]) ranges.push([ex.groups[g].first, ex.groups[g].count]);
    for (const s of sel.shells) if (s !== 'body' && ex.shells[s]) ranges.push([ex.shells[s].first, ex.shells[s].count]);
    if (!L.female) { // a male chest: the garment shells over the chest are flattened a little (the base mesh is neutral)
      for (const sname of ['tunic', 'cuirass', 'sash']) { const sv = ex.shells[sname]; if (!sv) continue; for (let i = sv.vertices[0]; i < sv.vertices[0] + sv.vertices[1]; i++) { const y = base.pos[i * 3 + 1]; if (y > 1.05 && y < 1.34 && Math.abs(base.pos[i * 3]) < 0.19 && base.pos[i * 3 + 2] > 0.14) { /* applied to the copy below */ } } }
    }
    const hg = buildHeadgear(head, { hair: hp ? 'none' : L.hair.style, headgear: L.headgear.type, carry: L.carry, wrap: !ex.shells[L.headgear.type] });
    if (hp && hairNames(L).some((n) => /long|braid/.test(n))) hg.extra.push({ names: EXTRA_BONES.hair, parent: 'head', at: [0, hg.E.cy - hg.E.ry * 0.5, hg.E.cz - hg.E.rz * 0.8], step: -0.11 });
    const parts = [hg]; if (L.sash && L.role !== 'hero' && L.sash === 'tail') parts.push(buildSashTail(W('hips')[1] + 0.02));
    const extra = parts.flatMap((p) => p.extra); const hemAt = [0, W('hips')[1] - 0.02, W('hips')[2]]; for (const nm of HEM_BONES) extra.push({ names: [nm], parent: 'hips', at: hemAt, step: 0, kind: 'hem' }); if (fingerPlan) extra.push(...fingerPlan.entries); const boneNamesAll = [...names, ...extraBoneNames(extra)];
    const extraV = parts.reduce((a, p) => a + p.pos.length / 3, 0); const total = nv + extraV;
    const pos = new Float32Array(total * 3); const nor = new Float32Array(total * 3); const uv = new Float32Array(total * 2); const paint = new Float32Array(total * 2); const jnt = new Uint16Array(total * 4); const wgt = new Float32Array(total * 4);
    pos.set(base.pos);
    if (!L.female) { // a male frame: broader shoulders and chest, a fuller waist, hips unchanged (the base mesh is neutral). One map of position, so skin and every garment stay in register.
      const K = [[1.46, 0], [1.40, 0.07], [1.31, 0.15], [1.21, 0.12], [1.10, 0.06], [1.0, 0.02], [0.92, 0]];
      for (let i = 0; i < nv; i++) { const y = pos[i * 3 + 1]; if (y < 0.92 || y > 1.46) continue; let k = 0; for (let j = 0; j < K.length - 1; j++) if (y <= K[j][0] && y >= K[j + 1][0]) { const t = (K[j][0] - y) / (K[j][0] - K[j + 1][0]); k = K[j][1] + (K[j + 1][1] - K[j][1]) * t; break; }
        const ax = Math.abs(pos[i * 3]); const w = ax < 0.2 ? 1 : ax > 0.34 ? 0 : 1 - (ax - 0.2) / 0.14; pos[i * 3] *= 1 + k * w; }
    }
    if (!L.female) for (const sname of ['tunic', 'cuirass', 'sash']) { const sv = ex.shells[sname]; for (let i = sv.vertices[0]; i < sv.vertices[0] + sv.vertices[1]; i++) { const y = pos[i * 3 + 1]; if (y > 1.05 && y < 1.34 && Math.abs(pos[i * 3]) < 0.19 && pos[i * 3 + 2] > 0.14) pos[i * 3 + 2] = 0.14 + (pos[i * 3 + 2] - 0.14) * 0.25; } }
    nor.set(base.nor); if (!L.female) for (const sname of ['tunic', 'cuirass', 'sash']) { const sv = ex.shells[sname]; for (let i = sv.vertices[0]; i < sv.vertices[0] + sv.vertices[1]; i++) { const y = pos[i * 3 + 1]; if (y > 1.02 && y < 1.37 && Math.abs(pos[i * 3]) < 0.21 && pos[i * 3 + 2] > 0.1) { const m = 0.8; const nx = nor[i * 3] * (1 - m); const ny = nor[i * 3 + 1] * (1 - m); const nz = nor[i * 3 + 2] * (1 - m) + m; const l = Math.hypot(nx, ny, nz); nor[i * 3] = nx / l; nor[i * 3 + 1] = ny / l; nor[i * 3 + 2] = nz / l; } } } uv.set(base.uv); paint.set(base.paint); jnt.set(base.jnt); wgt.set(base.wgt); hemWeights(jnt, wgt, pos, ex.shells, sel.shells, boneNamesAll, hemAt); if (fingerPlan) fingerPlan.remap(jnt, wgt, (n) => boneNamesAll.indexOf(n));
    let vo = nv; const idx = []; for (const [f, c] of ranges) for (let i = 0; i < c; i++) idx.push(base.idx[f + i]);
    for (const p of parts) {
      const n = p.pos.length / 3; pos.set(p.pos, vo * 3); nor.set(p.nor, vo * 3); uv.set(p.uv, vo * 2);
      for (let k = 0; k < n; k++) { paint[(vo + k) * 2] = 1; paint[(vo + k) * 2 + 1] = 1; const w = p.weights[k]; for (let c = 0; c < 4; c++) { if (c < w.length) { jnt[(vo + k) * 4 + c] = boneNamesAll.indexOf(w[c][0]); wgt[(vo + k) * 4 + c] = w[c][1]; } } }
      for (const i of p.idx) idx.push(i + vo); vo += n;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3)); geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3)); geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); geo.setAttribute('paint', new THREE.BufferAttribute(paint, 2));
    geo.setAttribute('skinIndex', new THREE.BufferAttribute(jnt, 4)); geo.setAttribute('skinWeight', new THREE.BufferAttribute(wgt, 4)); geo.setIndex(new THREE.BufferAttribute(Uint16Array.from(idx), 1));
    geo.boundingSphere = { center: new THREE.Vector3(0, 0.85, 0.05), radius: 1.45, copy() { return this; } }; // generous: poses move limbs outside the rest bounds
    G = { geo, extra, boneNamesAll, tris: idx.length / 3, headTris: parts.reduce((a, p) => a + p.tris, 0), sel }; geoCache.set(key, G); return G;
  }

  function spawn(L, { lod = 0 } = {}) {
    const G = geometryFor(L, false); const A = atlasFor(L);
    const root = new THREE.Group(); root.name = 'human';
    const bones = names.map((n, i) => { const b = new THREE.Bone(); b.name = n; b.position.set(...local[i]); return b; });
    names.forEach((_, i) => { if (parentOf[i] >= 0) bones[parentOf[i]].add(bones[i]); }); root.add(bones[0]);
    const all = bones.slice(); const inv = world.map((w) => new THREE.Matrix4().makeTranslation(-w[0], -w[1], -w[2]));
    const chains = [];
    for (const e of G.extra) {
      const par = bones[names.indexOf(e.parent)]; const parW = W(e.parent); let prev = par; let prevW = parW;
      const chain = [];
      e.names.forEach((nm, k) => { const wp = e.pts ? e.pts[k] : k === 0 ? e.at : [e.at[0], e.at[1] + e.step * k, e.at[2]]; const b = new THREE.Bone(); b.name = nm; b.position.set(wp[0] - prevW[0], wp[1] - prevW[1], wp[2] - prevW[2]); prev.add(b); all.push(b); inv.push(new THREE.Matrix4().makeTranslation(-wp[0], -wp[1], -wp[2])); prev = b; prevW = wp; chain.push({ bone: b, a: [0, 0], v: [0, 0] }); });
      chain.kind = e.kind; chain.name = e.names[0]; chains.push(chain);
    }
    const skel = new THREE.Skeleton(all, inv); const mesh = new THREE.SkinnedMesh(G.geo, A.mat); mesh.add(root.children[0]); mesh.bind(skel, new THREE.Matrix4()); mesh.frustumCulled = true; mesh.name = 'human-mesh'; root.add(mesh);
    const bmap = {}; for (const n of BONES) bmap[n] = bones[names.indexOf(n)];
    const lampQ = new THREE.Quaternion(); const lampH = new THREE.Quaternion(); const lampE = new THREE.Euler(); const lamp = { x: 0, z: 0, vx: 0, vz: 0 }; let lampPrev = null; let lampOm = 0;
    const hands = fingerPlan ? createHands(THREE, bmap, chains, fingerPlan.axes) : null;
    const hips0 = bmap.hips_root.position.clone();
    // ---- held props ----
    const attached = {};
    const hold = (name, bone, pos, rot, scale = 1) => { const m = new THREE.Mesh(props.get(name), name === 'lamp' ? propMat : propMat); const palm = /^hand_/.test(bone.name) ? [(bone.name.endsWith('_L') ? 1 : -1) * 0.016, -0.03, 0.04] : [0, 0, 0]; /* the palm centre lies about half-way to the knuckles, not at the wrist */ m.position.set(pos[0] + palm[0], pos[1] + palm[1], pos[2] + palm[2]); m.rotation.set(...rot); m.scale.setScalar(scale); bone.add(m); m.castShadow = true; attached[name] = m; return m; };
    if (L.right && L.right !== 'none' && L.right !== 'bow') hold(L.right, bmap.hand_R, GRIPS[L.right]?.pos || [0, 0, 0], GRIPS[L.right]?.rot || [0, 0, 0]);
    if (L.right === 'bow' || L.left === 'bow') hold('bow', bmap.hand_L, GRIPS.bow.pos, GRIPS.bow.rot);
    if (L.left === 'shield') hold('shield', bmap.forearm_L, GRIPS.shield.pos, GRIPS.shield.rot);
    if (L.left === 'lamp') { const m = hold('lamp', bmap.hand_L, GRIPS.lamp.pos, GRIPS.lamp.rot); const flame = new THREE.Mesh(props.flame, lampMat); flame.position.set(0, -0.15, 0); m.add(flame); attached.flame = flame; }
    if (L.role === 'hero') { const m = hold('arrow', bmap.hand_R, GRIPS.arrow.pos, GRIPS.arrow.rot); m.visible = false; }
    // ---- state ----
    let face = null; let headMeshes = [];
    const H = { look: L, root, mesh, bones: bmap, attached, cycle: ((L.seed * 0.37) % 1), lod, tris: G.tris, atlas: A, weaponShown: null, blink: 0, blinkAt: 2 + (L.seed % 5), blinkT: -1, t: 0 };
    const cur = makePose(); const tgt = makePose(); const rngS = rng(L.seed * 3 + 1); const seed = hash01(L.seed * 7 + 3) * 6; void rngS; let lastState = ''; let stateT = 0; let lastSpeed = 0; const fall = { yaw: 0 };
    const gait = gaitFor(L); const crowd = L.role === 'townsperson' || L.role === 'keeper' || L.role === 'elder'; const gesture = { name: '', n: -1, t0: 0 }; let turnLP = 0; const ov = makeOverlap(); const wag = { x: { a: 0, v: 0 }, z: { a: 0, v: 0 } }; const prevRot = { sy: 0, ux: 0, hy: 0, sx: 0 };
    H.gait = gait; H.gesture = gesture; H.hands = hands;
    const wantMouth = L.role === 'hero' || L.role === 'boss';
    H.priority = wantMouth ? 1 : 0; H.headOn = false;
    const slotFree = () => H.priority > 0 || active < cap;
    H.upgradeHead = () => { // swap the base head for the High pack head: the body loses its head triangles, the pack's meshes share the skeleton
      if (!high || H.headOn || !slotFree()) return;
      const G2 = geometryFor(L, true); mesh.geometry = G2.geo; H.tris = G2.tris; H.headOn = true; active++;
      if (headMeshes.length) { for (const m of headMeshes) m.visible = true; H.setLod(H.lod); return; }
      const bi = {}; G2.boneNamesAll.forEach((n, i) => { bi[n] = i; });
      const ck = pickIdentity(L).map(([k, w]) => k + w).join('+'); let parts = headCache.get(ck); if (!parts) { parts = buildHeadGeometry(THREE, high.pack, L, bi); headCache.set(ck, parts); }
      const mats = { skin: high.mats.skinMaterial(L), eyes: high.mats.eyeMaterial(L), cards: high.mats.cardMaterial(L), mouth: high.mats.mouthMaterial() }; const fm = [];
      for (const p of parts) { if (p.name === 'mouth' && !wantMouth) continue; const sm = new THREE.SkinnedMesh(p.geo, mats[p.name]); sm.bind(skel, new THREE.Matrix4()); sm.name = 'head-' + p.name; if (p.name === 'skin') sm.onBeforeRender = (r, sc, cam) => high.mats.feedSun(mats.skin, sc, cam); sm.castShadow = p.name === 'skin'; sm.receiveShadow = p.name === 'skin'; sm.frustumCulled = true; sm.updateMorphTargets?.(); root.add(sm); headMeshes.push(sm); fm.push({ mesh: sm, keys: p.keys }); }
      const hn = hairNames(L); if (hn.length) { const hk = hn.join('+') + '|' + ck + '|' + G2.boneNamesAll.length; let hp = headCache.get(hk); if (!hp) { hp = buildHairGeometry(THREE, high.pack, high.hairPack, hn, L, bi); headCache.set(hk, hp ? [hp] : []); hp = hp ? [hp] : []; } for (const q of hp) { const sm = new THREE.SkinnedMesh(q.geo, hairMaterial(THREE, high.hairPack, L, high.hairMats)); sm.bind(skel, new THREE.Matrix4()); sm.name = 'head-hair'; sm.frustumCulled = true; sm.castShadow = false; root.add(sm); headMeshes.push(sm); fm.push({ mesh: sm, keys: q.keys }); } }
      face = createFace(fm, L.seed); H.face = face; H.headMeshes = headMeshes; H.setLod(H.lod);
    };
    H.downgradeHead = () => { // back to the 1,500-triangle head of hero.glb (same skeleton, so the swap is only a geometry and visibility change)
      if (!H.headOn) return; const G0 = geometryFor(L, false), G1 = geometryFor(L, true); if (G0.boneNamesAll.join() !== G1.boneNamesAll.join()) return;
      mesh.geometry = G0.geo; H.tris = G0.tris; for (const m of headMeshes) m.visible = false; H.headOn = false; active--;
    };
    H.setExpression = (n, w = 1) => face?.set(n, w); H.clearExpression = () => face?.clear();
    H.setScale = () => { root.scale.set(UNITS_PER_M * L.height * L.build, UNITS_PER_M * L.height, UNITS_PER_M * L.height * L.build); }; H.setScale();
    // ctx: state, stateT?, speed (game units / s), dt, time, weapon, crouch, atk, windup, draw, reduced
    H.update = (dt, c) => {
      let st = c.state || 'idle'; if (st !== lastState) { stateT = 0; lastState = st; } else stateT += dt; if (c.stateT !== undefined) stateT = c.stateT;
      let st2 = st; let tState = stateT; const still = (c.speed || 0) < 1 && !c.moving;
      if (crowd && still && (st === 'talk' || st === 'idle') && !c.reduced) { // a citizen standing about: a different small gesture every few seconds
        const tm = (c.time || 0) + seed * 3.7; const per = gait.gestPer; const n = Math.floor(tm / per); if (n !== gesture.n) { gesture.n = n; gesture.t0 = n * per; const r = hash01(L.seed * 131 + n * 17 + 5); const talking = st === 'talk';
          gesture.name = talking ? (r < 0.5 ? 'talk' : r < 0.7 ? 'listen' : r < 0.82 ? 'nod' : r < 0.9 ? 'namaste' : 'crowd') : (r < 0.3 ? 'idle' : r < 0.45 ? 'listen' : r < 0.6 ? 'nod' : r < 0.66 ? 'namaste' : r < 0.83 ? 'crowd' : 'talk'); gesture.variant = ((r * 977) % 1); }
        st2 = gesture.name === 'listen' ? 'idle' : gesture.name || st; if (gesture.name === 'listen') c = { ...c, listen: true }; if (st2 === 'nod' || st2 === 'namaste') tState = Math.max(0, tm - gesture.t0 - 0.4); if (st2 === 'talk' || st2 === 'crowd') c = { ...c, variant: gesture.variant };
      } else gesture.n = -1;
      st = st2;
      // the model is scaled by height * build along the walking direction, so the cycle must be too
      const v = (c.speed || 0) / UNITS_PER_M / (L.height * L.build); const sp = v < 0.15 ? 0 : v < 1.4 ? (v / 1.4) * 0.5 : Math.min(1, 0.5 + ((v - 1.4) / 2.6) * 0.5);
      const rr = Math.max(0, Math.min(1, (v - 1.8) / 2.2)); const stride = strideFor(v) * gait.stride; void rr; void STRIDE_RUN;
      if (!c.reduced || c.moving) H.cycle += (v * dt) / stride; // the cycle advances by distance: steps match the ground speed
      const accel = (c.speed - lastSpeed) / Math.max(dt, 1e-3) / UNITS_PER_M; lastSpeed = c.speed || 0;
      turnLP += ((c.turnRate || 0) - turnLP) * (1 - Math.exp(-8 * Math.min(dt, 0.1)));
      const heldSides = { L: !!(L.left && L.left !== 'none') || L.carry === 'pot' || L.carry === 'bundle' || L.right === 'bow', R: (L.right && L.right !== 'none' && L.right !== 'bow') || L.carry === 'pot' || L.carry === 'bundle' };
      pose(tgt, { state: st, t: tState, gait, held: heldSides, variant: c.variant, turnRate: c.reduced ? 0 : turnLP, cycle: H.cycle, speed: sp, time: (c.time || 0) + seed, weapon: c.weapon || L.right, crouch: c.crouch ? 1 : 0, atk: c.atk, windup: c.windup, draw: c.draw, carry: L.carry === 'none' && L.left === 'lamp' ? 'lamp' : L.carry, stoop: L.stoop, legs, seed, hitDir: c.hitDir, shield: L.left === 'shield', look: c.look, hitstop: c.hitstop,  listen: c.listen, dodgeDur: c.dodgeDur, chain: c.atk && c.atk.chain });
      const k = dt > 0.2 || c.snap ? 1 : 1 - Math.exp(-(tgt.loco ? 70 : st === 'attack' || st === 'hurt' || st === 'dodge' || st === 'shove' || st === 'parry' || st === 'strike' ? 30 : st === 'down' ? 18 : 14) * dt);
      blendPose(cur, tgt, k);
      const adds = { hy: 0, hx: 0, cy: 0, fr: 0 };
      if (!c.reduced && dt > 0 && dt < 0.2 && lod < 2) { // follow-through: head, chest and the hand trail the body's turns and settle with a small overshoot
        const R = cur.rot; const sy = R.spine[1] + R.chest[1] + R.hips_root[1]; const sx = R.spine[0] + R.hips_root[0]; const ux = R.upperarm_R[0] + R.forearm_R[0]; const inv = 1 / dt;
        const wy = Math.max(-12, Math.min(12, (sy - prevRot.sy) * inv)); const wx = Math.max(-12, Math.min(12, (sx - prevRot.sx) * inv)); const wu = Math.max(-25, Math.min(25, (ux - prevRot.ux) * inv));
        prevRot.sy = sy; prevRot.sx = sx; prevRot.ux = ux;
        const fast = st === 'attack' || st === 'strike' || st === 'windup' || st === 'recover' || st === 'hurt' || st === 'shove' || st === 'dodge' ? 1.5 : 1;
        adds.hy = overlapStep(ov.headY, -wy * 0.035 * fast, dt); adds.hx = overlapStep(ov.headX, -wx * 0.03 * fast, dt, 150, 9, 0.2); adds.cy = overlapStep(ov.chestY, -wy * 0.018 * fast, dt, 130, 8, 0.15);
        if (!(heldSides.R)) adds.fr = overlapStep(ov.foreR, -wu * 0.012, dt, 120, 7, 0.3);
        // weapon inertia: the blade lags the hand and whips back when the hand stops
        const lagX = overlapStep(wag.x, -wu * 0.022 * fast, dt, 90, 6, 0.4); const lagZ = overlapStep(wag.z, wy * 0.03 * fast, dt, 90, 6, 0.4);
        for (const nm of ['staff', 'sword', 'club', 'spear', 'stick']) { const m = attached[nm]; if (!m) continue; const g0 = GRIPS[nm]; m.rotation.set(g0.rot[0] + lagX, g0.rot[1], g0.rot[2] + lagZ); }
      }
      for (const n of BONES) { const r = cur.rot[n]; bmap[n].rotation.set(r[0], r[1], r[2]); }
      bmap.head.rotation.y += adds.hy; bmap.head.rotation.x += adds.hx; bmap.chest.rotation.y += adds.cy; bmap.forearm_R.rotation.x += adds.fr;
      if (hands && lod < 2) { // fingers, thumb and wrists: grips per prop, open and close for pickup, give, take, namaste and talk, lag behind the arm swing
        const hp = heldProps(L, c); const ck = tgt.clip && !tgt.clip.includes('+') ? CLIPS.get(tgt.clip) : null; const mk = ck ? { w: ck.extras.w, a: ck.extras.a, dur: ck.dur } : null;
        let atk = null; if (st === 'attack' || st === 'shove') { if (c.atk) atk = attackPhase(c.atk.progress, c.atk.hit); } else if (st === 'windup') atk = { phase: 'windup', u: c.windup ?? 0 }; else if (st === 'strike') atk = { phase: 'active', u: c.u ?? 0 }; else if (st === 'recover') atk = { phase: 'recover', u: c.u ?? 0 };
        const base = { st, t: tState, time: (c.time || 0) + seed, seed, sp, atk, clip: mk, draw: c.draw || 0, kind: c.atk && c.atk.kind };
        hands.update(dt, { L: { ...base, side: 'L', held: hp.L, override: c.handPose && c.handPose.L }, R: { ...base, side: 'R', held: hp.R, override: c.handPose && c.handPose.R } }, { L: cur.rot.upperarm_L[0] + cur.rot.forearm_L[0], R: cur.rot.upperarm_R[0] + cur.rot.forearm_R[0] }, { L: !!hp.L, R: !!hp.R }, { time: (c.time || 0) + seed, seed, reduced: !!c.reduced, lod });
      }
      bmap.hips_root.position.set(hips0.x + cur.sway, hips0.y + cur.lift, hips0.z + cur.fwd);
      // blink (the player's face is repainted; the crowd keeps open eyes)
      if (face) face.update(dt, { state: st, reduced: c.reduced, expression: c.expression });
      else if (L.role === 'hero' && !c.reduced) { H.t += dt; if (H.blinkT < 0 && H.t > H.blinkAt) { H.blinkT = 0; } if (H.blinkT >= 0) { H.blinkT += dt; const b = Math.sin(Math.min(1, H.blinkT / 0.16) * Math.PI); const q = Math.round(b * 4) / 4; if (q !== H.blink) { H.blink = q; paintFace(A.canvas.getContext('2d'), atlas, L, q, rng(L.seed * 31 + 7)); A.tex.needsUpdate = true; } if (H.blinkT > 0.16) { H.blinkT = -1; H.t = 0; H.blinkAt = 2.5 + Math.random() * 3.5; } } }
      // props that depend on the pose
      if (attached.arrow) attached.arrow.visible = st === 'aim';
      // secondary motion: hair, braid and cloth tails as damped springs driven by speed and acceleration
      if (lod < 1 && !c.reduced) { // kurta and dhoti hem: springs driven by speed, acceleration, the legs' swing, turning and a faint breeze
        const kk = Math.min(dt, 0.05); const tl = cur.rot.thigh_L[0]; const tr = cur.rot.thigh_R[0]; const fwdLeg = Math.max(0, -Math.min(tl, tr)); const backLeg = Math.max(0, Math.max(tl, tr)); const spd = Math.min(1, v / 3);
        const acc = Math.max(-8, Math.min(8, accel)); const brz = 0.025 * Math.sin((c.time || 0) * 1.3 + seed) + 0.015 * Math.sin((c.time || 0) * 2.9 + seed * 2);
        const tgt4 = { hem_F: [0.1 * spd + 0.012 * acc - 0.3 * fwdLeg + brz, 0], hem_B: [0.12 * spd + 0.012 * acc + 0.3 * backLeg + brz, 0], hem_L: [0, -turnLP * 0.02 + 0.5 * cur.sway - 0.4 * fwdLeg * 0 + brz * 0.5], hem_R: [0, -turnLP * 0.02 + 0.5 * cur.sway + brz * 0.5] };
        for (const ch of chains) { if (ch.kind !== 'hem') continue; const j = ch[0]; const T = tgt4[ch.name]; for (let a = 0; a < 2; a++) { j.v[a] += ((T[a] - j.a[a]) * 70 - j.v[a] * 6.5) * kk; j.a[a] += j.v[a] * kk; j.a[a] = Math.max(-0.35, Math.min(0.35, j.a[a])); } j.bone.rotation.set(j.a[0], 0, j.a[1]); }
      }
      if (lod < 2) for (const ch of chains) { if (ch.kind === 'hem' || ch.kind === 'finger') continue; const kk = Math.min(dt, 0.05); ch.forEach((j, n) => {
        const lean = c.reduced ? 0 : 0.28 * sp * (n + 1) / ch.length + 0.012 * Math.max(-10, Math.min(10, accel)) * (n + 1) + (st === 'down' ? 0 : 0);
        const side = c.reduced ? 0 : 0.2 * Math.sin((c.time || 0) * 3 + n * 0.9 + seed) * sp * 0.6 + turnLP * 0.05 * (n + 1);
        const K = 90; const D = 9; j.v[0] += ((lean - j.a[0]) * K - j.v[0] * D) * kk; j.a[0] += j.v[0] * kk; j.v[1] += ((side - j.a[1]) * K - j.v[1] * D) * kk; j.a[1] += j.v[1] * kk;
        j.bone.rotation.set(Math.max(-0.7, Math.min(1.1, j.a[0])), 0, Math.max(-0.6, Math.min(0.6, j.a[1]))); }); }
      if (attached.lamp && lod < 2) { // the lamp hangs from the fingers like a pendulum: it stays upright whatever the wrist does and swings with the arm, a little behind it
        const hq = lampQ.identity(); for (let b = bmap.hand_L; b && b !== bmap.hips_root.parent; b = b.parent) hq.premultiply(b.quaternion);
        const om = dt > 0 && dt < 0.2 && lampPrev !== null ? (cur.rot.upperarm_L[0] + cur.rot.forearm_L[0] - lampPrev) / dt : 0; lampPrev = cur.rot.upperarm_L[0] + cur.rot.forearm_L[0]; const dom = dt > 0 ? (om - lampOm) / dt : 0; lampOm = om;
        const dr = c.reduced ? 0 : Math.max(-60, Math.min(60, dom)); const k = Math.min(dt, 0.02); const nst = Math.max(1, Math.ceil(dt / k)); const hh = Math.min(dt, 0.1) / nst;
        for (let i = 0; i < nst; i++) { lamp.vx += (-dr * 0.09 - lamp.x * 46 - lamp.vx * 4.2) * hh; lamp.x += lamp.vx * hh; lamp.vz += (-turnLP * 0.15 + cur.sway * 0 - lamp.z * 46 - lamp.vz * 4.2) * hh; lamp.z += lamp.vz * hh; }
        lamp.x = Math.max(-0.7, Math.min(0.7, lamp.x)); lamp.z = Math.max(-0.5, Math.min(0.5, lamp.z));
        lampE.set(lamp.x, 0, lamp.z); lampH.setFromEuler(lampE); attached.lamp.quaternion.copy(hq.invert()).multiply(lampH);
      }
      if (lod >= 2) { for (const n of ['lamp', 'flame']) if (attached[n]) attached[n].visible = false; }
    };
    H.setLod = (l) => { H.lod = l; mesh.castShadow = l < 2; if (high) { if (l >= 2 && H.priority === 0) H.downgradeHead(); else if (l < 2) H.upgradeHead(); } if (!H.headOn) return; for (const m of headMeshes) { const n = m.name; m.visible = n === 'head-skin' || (n === 'head-eyes' && l < 3) || ((n === 'head-cards' || n === 'head-hair') && l < 3) || (n === 'head-mouth' && l < 1); } };
    H.dispose = () => { humans.delete(H); if (H.headOn) { H.headOn = false; active--; } mesh.skeleton.dispose?.(); };
    mesh.castShadow = true; mesh.receiveShadow = true;
    humans.add(H); if (high) H.upgradeHead();
    return H;
  }
  const flameGeo = (T) => { const g = new T.SphereGeometry(0.018, 6, 4); g.scale(1, 1.8, 1); return g; };
  props.flame = flameGeo(THREE);
  return { spawn, geometryFor, parse: { json, acc }, extras: ex, legs, names, world, head, atlasSize: atlas, normalTex, ormTex, propMat,
    tier, highReady, get high() { return !!high; },
    stats() { return { geometries: geoCache.size, atlases: atlasCache.size, heads: headCache.size, high: !!high, highHeads: active, highCap: cap }; },
    dispose() { headCache.forEach((ps) => ps.forEach((p) => p.geo.dispose())); headCache.clear(); high?.mats.dispose(); atlasCache.forEach((a) => { a.tex.dispose(); a.mat.dispose(); }); atlasCache.clear(); geoCache.forEach((g) => g.geo.dispose()); geoCache.clear(); normalTex.dispose(); ormTex.dispose(); propsMap.dispose(); propsOrm.dispose(); propMat.dispose(); props.dispose(); } };
}

// Where each prop sits in the hand or on the forearm: [x, y, z] metres and Euler rotation, in the bone's frame. Tuned against renders (see prototypes/gfx-shots).
export const GRIPS = {
  staff: { pos: [0.0, 0.0, 0.0], rot: [0, 0, Math.PI / 2] }, stick: { pos: [0, 0, 0], rot: [0, 0, Math.PI / 2] }, club: { pos: [0, 0, 0], rot: [0, 0, Math.PI / 2] }, sword: { pos: [0, 0, 0], rot: [0, 0, Math.PI / 2] }, spear: { pos: [0, 0, 0], rot: [0, 0, Math.PI / 2] },
  shield: { pos: [0.04, -0.12, 0.0], rot: [0, Math.PI / 2, 0] }, bow: { pos: [0, 0, 0], rot: [0, 0, Math.PI / 2] }, lamp: { pos: [0.0, 0.0, 0.0], rot: [0, 0, 0] }, arrow: { pos: [0, 0, 0], rot: [0, 0, Math.PI / 2] },
};
