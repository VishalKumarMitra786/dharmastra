// Runtime hand layer: turns the hand mix (grips.js) into finger, thumb and wrist rotations, with
//  - smooth opening and closing (closing a little faster than opening),
//  - fingers that follow the arm swing with a lag: a damped spring on the forearm's angular speed, the middle joints lagging more than the knuckles,
//  - a tiny, per-person, per-finger life (breath and pulse) so an idle hand is never frozen.
// Finger bones (fingers.js) rotate about the true across-hand axis (curl) and the palm normal (splay), so a curled hand closes straight instead of sliding sideways.
import { mixPoses, handMix } from './grips.js';

const lagStep = (j, drive, dt, k = 120, d = 9, lim = 0.4) => { const h = Math.min(dt, 0.02); const n = Math.max(1, Math.ceil(dt / h)); const hh = dt / n; for (let i = 0; i < n; i++) { j.v += ((drive - j.a) * k - j.v * d) * hh; j.a += j.v * hh; } if (j.a > lim) { j.a = lim; j.v = 0; } else if (j.a < -lim) { j.a = -lim; j.v = 0; } return j.a; };

export function createHands(THREE, bmap, chains, axes) {
  const fing = { L: [], R: [] };
  for (const ch of chains) if (ch.kind === 'finger') { const m = /^fa_([LR])(\d)$/.exec(ch.name); if (m) fing[m[1]][Number(m[2])] = { a: ch[0].bone, b: ch[1].bone }; }
  if (!fing.L.length || !fing.R.length || !axes || !axes.L || !axes.R) return null;
  const V = (v) => new THREE.Vector3(v[0], v[1], v[2]).normalize();
  const ax = { L: { curl: V(axes.L.curl), nrm: V(axes.L.normal) }, R: { curl: V(axes.R.curl), nrm: V(axes.R.normal) } };
  const mk = () => ({ pose: mixPoses([['relaxed', 1]]), tgt: mixPoses([['relaxed', 1]]), lagP: { a: 0, v: 0 }, lagD: { a: 0, v: 0 }, lagW: { a: 0, v: 0 }, prev: 0, init: false });
  const S = { L: mk(), R: mk() }; const q1 = new THREE.Quaternion(); const q2 = new THREE.Quaternion(); const qw = new THREE.Quaternion();
  const hand = { L: bmap.hand_L, R: bmap.hand_R }; const thumb = { L: bmap.thumb_L, R: bmap.thumb_R };
  const api = {
    S,
    // info per side {L: {...handMix info}, R: {...}}; arm: {L: forearm+upperarm x angle sum, R}; held: {L: bool, R: bool} (the wrist belongs to the clip when something is held)
    update(dt, info, arm, held, { time = 0, seed = 0, reduced = false, lod = 0 } = {}) {
      if (lod >= 2) return;
      for (const s of ['L', 'R']) {
        const st = S[s]; const mix = handMix(info[s]); mixPoses(mix, st.tgt); const T = st.tgt; const P = st.pose;
        // open/close: first order, a little quicker to close than to open; snap on the first frame
        let closing = 0; for (let i = 0; i < 4; i++) closing += T.p[i] - P.p[i]; const rate = dt > 0.2 || !st.init ? 1 : 1 - Math.exp(-(closing > 0 ? 22 : 14) * dt); st.init = true;
        for (let i = 0; i < 4; i++) { P.m[i] += (T.m[i] - P.m[i]) * rate; P.p[i] += (T.p[i] - P.p[i]) * rate; } P.t[0] += (T.t[0] - P.t[0]) * rate; P.t[1] += (T.t[1] - P.t[1]) * rate; P.sp += (T.sp - P.sp) * rate; P.wr[0] += (T.wr[0] - P.wr[0]) * rate; P.wr[1] += (T.wr[1] - P.wr[1]) * rate;
        // follow the arm swing: angular speed of the forearm (rad/s) drives the lags; fingers trail (open a little going forward), middle joints trail more
        let om = 0; if (dt > 0 && dt < 0.2 && st.prev !== undefined && st.hasPrev) om = Math.max(-14, Math.min(14, (arm[s] - st.prev) / dt)); st.prev = arm[s]; st.hasPrev = true;
        const lagP = reduced ? 0 : lagStep(st.lagP, om * 0.022, dt, 110, 8.5, 0.3); const lagD = reduced ? 0 : lagStep(st.lagD, om * 0.034, dt, 80, 7, 0.45); const lagW = reduced ? 0 : lagStep(st.lagW, om * 0.03, dt, 95, 8, 0.4);
        const sgn = s === 'L' ? 1 : -1; const sd = seed + (s === 'R' ? 1.7 : 0);
        const wf = held[s] ? 0.25 : 1; // a held prop: the clip owns the wrist, only a little give
        for (let i = 0; i < 4; i++) {
          const life = reduced ? 0 : 0.03 * Math.sin(time * 0.9 + i * 1.7 + sd * 2.3) + 0.015 * Math.sin(time * 2.3 + i * 0.6 + sd);
          const cm = Math.max(-0.1, P.m[i] + lagP * (held[s] ? 0.3 : 1) * (0.7 + 0.1 * i) + life); const cp = Math.max(-0.1, P.p[i] + lagD * (held[s] ? 0.3 : 1) + life * 1.3);
          const sp = P.sp * (1.5 - i); const f = fing[s][i];
              q2.setFromAxisAngle(ax[s].curl, cm); f.a.quaternion.copy(q1.setFromAxisAngle(ax[s].nrm, sp)).multiply(q2);
          f.b.quaternion.setFromAxisAngle(ax[s].curl, cp);
        }
        // the thumb keeps its own bone rotations (x curl, z swing)
        const th = thumb[s]; if (th) { th.rotation.x = P.t[0] + lagP * 0.6; th.rotation.z = sgn * P.t[1]; }
        // wrist: a free hand is never dead straight (a little flex and deviation), and trails the swing
        const wr = hand[s]; if (wr) { qw.setFromAxisAngle(ax[s].curl, (P.wr[0] * wf) - lagW * 0.8); wr.quaternion.multiply(qw); if (P.wr[1] * wf !== 0) { q1.setFromAxisAngle(ax[s].nrm, P.wr[1] * wf * sgn); wr.quaternion.multiply(q1); } }
      }
    },
  };
  return api;
}
