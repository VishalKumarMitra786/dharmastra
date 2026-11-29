// Static scenery is merged into one mesh per material key (vertex colours carry the tint), so a whole city costs a handful of draw calls.
// Each merged mesh can also get an ink outline: an inverted hull pushed out along smoothed normals.
export function smoothHullNormals(geo) {
  const pos = geo.attributes.position; const nor = geo.attributes.normal; const n = pos.count;
  const acc = new Map(); const idx = new Int32Array(n);
  const h = (x, y, z) => ((Math.round(x * 10) * 73856093) ^ (Math.round(y * 10) * 19349663) ^ (Math.round(z * 10) * 83492791)) | 0;
  let m = 0; const sums = [];
  for (let i = 0; i < n; i++) {
    const k = h(pos.getX(i), pos.getY(i), pos.getZ(i));
    let j = acc.get(k); if (j === undefined) { j = m++; acc.set(k, j); sums.push(0, 0, 0); }
    idx[i] = j; sums[j * 3] += nor.getX(i); sums[j * 3 + 1] += nor.getY(i); sums[j * 3 + 2] += nor.getZ(i);
  }
  const out = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const j = idx[i] * 3; const x = sums[j]; const y = sums[j + 1]; const z = sums[j + 2]; const l = Math.hypot(x, y, z) || 1;
    out[i * 3] = x / l; out[i * 3 + 1] = y / l; out[i * 3 + 2] = z / l;
  }
  geo.setAttribute('hullN', new (nor.constructor)(out, 3));
  return geo;
}

// Vertex-clustering decimation for far LODs: snaps every vertex to a grid of `q` units, keeps the first vertex of each cell (with its normal, colour and uv),
// and drops triangles that collapse. The grid is global, so neighbouring chunks stay watertight. Input is non-indexed.
export function clusterLod(THREE, g, q) {
  const pos = g.attributes.position; const nor = g.attributes.normal; const col = g.attributes.color; const uv = g.attributes.uv; const n = pos.count;
  const key = new Array(n); const cellIdx = new Map(); const keep = [];
  for (let i = 0; i < n; i++) { const nx = nor.getX(i); const ny = nor.getY(i); const nz = nor.getZ(i); const ax = Math.abs(nx); const ay = Math.abs(ny); const az = Math.abs(nz); const face = ax > ay && ax > az ? (nx > 0 ? 0 : 1) : ay > az ? (ny > 0 ? 2 : 3) : (nz > 0 ? 4 : 5); // faces stay apart so uv islands do not smear
    const k = Math.round(pos.getX(i) / q) + ',' + Math.round(pos.getY(i) / q) + ',' + Math.round(pos.getZ(i) / q) + ',' + face; key[i] = k; if (!cellIdx.has(k)) { cellIdx.set(k, keep.length); keep.push(i); } }
  const idx = []; for (let t = 0; t < n; t += 3) { const a = cellIdx.get(key[t]); const b = cellIdx.get(key[t + 1]); const c = cellIdx.get(key[t + 2]); if (a !== b && b !== c && a !== c) idx.push(a, b, c); }
  if (!idx.length) return null;
  const m = keep.length; const P = new Float32Array(m * 3); const N = new Float32Array(m * 3); const C = new Float32Array(m * 3); const U = new Float32Array(m * 2);
  for (let j = 0; j < m; j++) { const i = keep[j]; P[j * 3] = Math.round(pos.getX(i) / q) * q; P[j * 3 + 1] = Math.round(pos.getY(i) / q) * q; P[j * 3 + 2] = Math.round(pos.getZ(i) / q) * q; N[j * 3] = nor.getX(i); N[j * 3 + 1] = nor.getY(i); N[j * 3 + 2] = nor.getZ(i); if (col) { C[j * 3] = col.getX(i); C[j * 3 + 1] = col.getY(i); C[j * 3 + 2] = col.getZ(i); } if (uv) { U[j * 2] = uv.getX(i); U[j * 2 + 1] = uv.getY(i); } }
  const o = new THREE.BufferGeometry(); o.setAttribute('position', new THREE.BufferAttribute(P, 3)); o.setAttribute('normal', new THREE.BufferAttribute(N, 3)); o.setAttribute('color', new THREE.BufferAttribute(C, 3)); o.setAttribute('uv', new THREE.BufferAttribute(U, 2)); o.setIndex(idx); o.computeBoundingSphere();
  return o;
}

export class Batch {
  constructor(THREE, shadeFns = {}) { this.T = THREE; this.lists = new Map(); this.src = new Map(); this.o = new THREE.Object3D(); this.o.rotation.order = 'YXZ'; this.c = new THREE.Color(); this.shadeFns = shadeFns; }
  // Add a copy of `geometry` at (x,y,z) with scale, tint colour (hex) and rotation (radians). Returns this.
  add(key, geometry, x, y, z, sx = 1, sy = 1, sz = 1, color = 0xffffff, ry = 0, rx = 0, rz = 0) {
    let src = this.src.get(geometry); if (!src) { src = geometry.index ? geometry.toNonIndexed() : geometry; this.src.set(geometry, src); }
    const o = this.o; o.position.set(x, y, z); o.rotation.set(rx, ry, rz); o.scale.set(sx, sy, sz); o.updateMatrix();
    const g = src.clone(); g.applyMatrix4(o.matrix);
    const n = g.attributes.position.count; const col = new Float32Array(n * 3); this.c.setHex(color);
    const fn = this.shadeFns[key]; const p = g.attributes.position; const nr = g.attributes.normal;
    for (let i = 0; i < n; i++) { const k = fn ? fn(p.getY(i), nr.getY(i)) : 1; col[i * 3] = this.c.r * k; col[i * 3 + 1] = this.c.g * k; col[i * 3 + 2] = this.c.b * k; }
    g.setAttribute('color', new this.T.Float32BufferAttribute(col, 3));
    if (!g.attributes.uv) g.setAttribute('uv', new this.T.Float32BufferAttribute(new Float32Array(n * 2), 2));
    let list = this.lists.get(key); if (!list) this.lists.set(key, list = []);
    list.push(g); return this;
  }
  // Like add, but alternates two colours in stripes of `period` along the geometry's local X (chosen per triangle), for cloth awnings and banners.
  addStriped(key, geometry, x, y, z, sx, sy, sz, colA, colB, period, ry = 0, rx = 0, rz = 0) {
    this.add(key, geometry, x, y, z, sx, sy, sz, colA, ry, rx, rz);
    const list = this.lists.get(key); const g = list[list.length - 1]; const src = this.src.get(geometry); const sp = src.attributes.position; const col = g.attributes.color;
    const a = new this.T.Color(colA); const b = new this.T.Color(colB);
    for (let t = 0; t < sp.count; t += 3) { const cx = (sp.getX(t) + sp.getX(t + 1) + sp.getX(t + 2)) / 3; const c = Math.floor(cx / period + 1000) % 2 ? b : a; for (let k = 0; k < 3; k++) col.setXYZ(t + k, c.r, c.g, c.b); }
    return this;
  }
  has(key) { return (this.lists.get(key) || []).length > 0; }
  // Merge one key into a single BufferGeometry (or null when nothing was added), optionally with outline normals.
  merged(key, hull = false) {
    const list = this.lists.get(key); if (!list || !list.length) return null;
    const g = this.T.mergeGeometries(list); list.forEach((x) => x.dispose()); this.lists.set(key, []);
    if (hull) smoothHullNormals(g);
    return g;
  }
  // Round 8: like merged(), but split into square cells of `cell` units, so each piece can be frustum-culled, shadow-culled and distance-LODed on its
  // own (one city-wide mesh per key never culls). Returns [{ geometry, cx, cz, r }] (cell centre of the geometry's bounds, radius of its bounding sphere).
  mergedChunks(key, hull = false, cell = 420, lodQ = 0) {
    const list = this.lists.get(key); if (!list || !list.length) return [];
    const cells = new Map();
    for (const g of list) { g.computeBoundingBox(); const b = g.boundingBox; const k = Math.floor((b.min.x + b.max.x) / 2 / cell) + ',' + Math.floor((b.min.z + b.max.z) / 2 / cell); let a = cells.get(k); if (!a) cells.set(k, a = []); a.push(g); }
    const out = [];
    for (const a of cells.values()) {
      const g = this.T.mergeGeometries(a); a.forEach((x) => x.dispose()); if (hull) smoothHullNormals(g);
      g.computeBoundingSphere(); const c = g.boundingSphere.center; out.push({ geometry: g, cx: c.x, cz: c.z, r: g.boundingSphere.radius, lod: null, lod2: lodQ ? clusterLod(this.T, g, lodQ) : null });
    }
    this.lists.set(key, []); return out;
  }
  dispose() { this.src.forEach((g, k) => { if (g !== k) g.dispose(); }); this.src.clear(); this.lists.clear(); }
}
