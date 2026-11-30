// Per-finger bones. hero.glb has one bone for the knuckles and one for the middle joints of all four fingers (fingers_X, fingers2_X), so the four fingers can only
// curl together. At load this module finds the four fingers in the mesh (a 1-D clustering of the finger vertices across the hand), adds two bones per finger
// (fa_X0..3 proximal, fb_X0..3 middle, parented hand -> fa -> fb) and moves each finger vertex's weight from the shared bones to its own finger's bones.
// Finger 0 is the index (thumb side), 3 the little finger. Pure functions over plain arrays, so a Node test can run it on the GLB.
const SIDES = ['L', 'R'];
export const FINGER_N = 4;
export const fingerNames = (s, i) => [`fa_${s}${i}`, `fb_${s}${i}`];

function power(cov) { let v = [1, 0.3, 0.2]; for (let it = 0; it < 60; it++) { const w = [0, 1, 2].map((i) => cov[i][0] * v[0] + cov[i][1] * v[1] + cov[i][2] * v[2]); const n = Math.hypot(...w) || 1; v = w.map((x) => x / n); } return v; }

// names: joint names; world(n) -> [x,y,z] bind position; pos/jnt/wgt: the base mesh arrays (nv vertices). Returns {entries, remap(jnt, wgt, nameIndex)} or null.
export function planFingers(names, world, pos, jnt, wgt) {
  const entries = []; const jobs = []; const axes = {};
  for (const s of SIDES) {
    const bi = (n) => names.indexOf(n + '_' + s); const F1 = bi('fingers'); const F2 = bi('fingers2'); const TH = bi('thumb'); if (F1 < 0 || F2 < 0) continue;
    const idx = []; const nv = pos.length / 3;
    for (let v = 0; v < nv; v++) for (let k = 0; k < 4; k++) if (wgt[v * 4 + k] > 0.001 && (jnt[v * 4 + k] === F1 || jnt[v * 4 + k] === F2)) { idx.push(v); break; }
    if (idx.length < 40) continue;
    const w1 = world(names[F1]); const w2 = world(names[F2]); const ax = [w2[0] - w1[0], w2[1] - w1[1], w2[2] - w1[2]]; const al = Math.hypot(...ax) || 1; const A = ax.map((x) => x / al);
    const mean = [0, 1, 2].map((c) => idx.reduce((a, v) => a + pos[v * 3 + c], 0) / idx.length);
    const R = idx.map((v) => { const d = [0, 1, 2].map((c) => pos[v * 3 + c] - mean[c]); const t = d[0] * A[0] + d[1] * A[1] + d[2] * A[2]; return d.map((x, c) => x - t * A[c]); });
    const cov = [[0, 0, 0], [0, 0, 0], [0, 0, 0]]; for (const r of R) for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) cov[i][j] += r[i] * r[j] / R.length;
    let lat = power(cov); const th = TH >= 0 ? world(names[TH]) : null; if (th && (th[0] - mean[0]) * lat[0] + (th[1] - mean[1]) * lat[1] + (th[2] - mean[2]) * lat[2] < 0) lat = lat.map((x) => -x); // + toward the thumb
    const L = R.map((r) => r[0] * lat[0] + r[1] * lat[1] + r[2] * lat[2]); const sorted = L.slice().sort((a, b) => a - b);
    let c = [0.12, 0.37, 0.63, 0.88].map((q) => sorted[Math.floor(q * (sorted.length - 1))]).reverse(); // index first (largest lateral = thumb side)
    for (let it = 0; it < 30; it++) { const sum = [0, 0, 0, 0]; const n = [0, 0, 0, 0]; for (const l of L) { let b = 0; for (let i = 1; i < 4; i++) if (Math.abs(l - c[i]) < Math.abs(l - c[b])) b = i; sum[b] += l; n[b]++; } c = c.map((x, i) => (n[i] ? sum[i] / n[i] : x)); }
    // the middle of the proximal and distal segments, to place the joints of each finger
    const prox = idx.filter((v) => { for (let k = 0; k < 4; k++) if (jnt[v * 4 + k] === F1 && wgt[v * 4 + k] > 0.5) return true; return false; }); const lmean = (list) => list.reduce((a, v, i) => a + L[idx.indexOf(v)], 0) / Math.max(1, list.length); void lmean;
    const mL = L.reduce((a, b) => a + b, 0) / L.length;
    for (let i = 0; i < FINGER_N; i++) { const off = c[i] - mL; const P1 = w1.map((x, k) => x + lat[k] * off); const P2 = w2.map((x, k) => x + lat[k] * off); entries.push({ names: fingerNames(s, i), parent: 'hand_' + s, at: P1, pts: [P1, P2], step: 0, kind: 'finger' }); }
    // the true joint axes of this hand in the bind frame (bone frames equal the bind frame): curl about the across-hand axis (sign chosen so a positive curl closes the hand,
    // as the old rotation about x did), splay about the palm normal (positive spreads the index toward the thumb)
    const sx = 1; const curl = lat[0] * sx >= 0 ? lat : lat.map((x) => -x); const nrm = [A[1] * lat[2] - A[2] * lat[1], A[2] * lat[0] - A[0] * lat[2], A[0] * lat[1] - A[1] * lat[0]];
    axes[s] = { curl, normal: nrm, finger: A, lat };
    jobs.push({ s, F1, F2, idx, L, c, prox: prox.length });
  }
  const remap = (jntA, wgtA, nameIndex) => { // in place on the geometry's arrays (nv base vertices); nameIndex(name) -> joint index in the final skeleton
    for (const j of jobs) { const a = [0, 1, 2, 3].map((i) => nameIndex(fingerNames(j.s, i)[0])); const b = [0, 1, 2, 3].map((i) => nameIndex(fingerNames(j.s, i)[1]));
      j.idx.forEach((v, n) => { const l = j.L[n]; let f = 0; for (let i = 1; i < 4; i++) if (Math.abs(l - j.c[i]) < Math.abs(l - j.c[f])) f = i;
        for (let k = 0; k < 4; k++) { const q = v * 4 + k; if (wgtA[q] <= 0) continue; if (jntA[q] === j.F1) jntA[q] = a[f]; else if (jntA[q] === j.F2) jntA[q] = b[f]; } }); }
  };
  return { entries, remap, jobs, axes };
}
