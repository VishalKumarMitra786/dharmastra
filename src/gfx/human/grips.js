// Hand poses and what each hand should be doing. Pure data and pure functions (no three.js), so Node tests can check them; hands.js applies them to the finger bones.
// A hand pose: m = knuckle curl of the four fingers (index, middle, ring, little), p = middle-joint curl, t = thumb [x, z] (the old thumb bone rotations),
// sp = splay (radians between neighbouring fingers, positive spreads), wr = wrist [flex, deviation] added when the hand is free (a held prop keeps the clip's wrist).
// Curl is about the true across-hand axis of each hand (see fingers.js), positive closes the hand. A relaxed hand is a cascade: the index curls least, the little most.
const casc = (a, b) => [0, 1, 2, 3].map((i) => a + (b - a) * (i / 3));
const P = (m, p, t, sp = 0.05, wr = [0, 0]) => ({ m, p, t, sp, wr });
export const GRIP_POSES = {
  relaxed: P(casc(0.34, 0.62), casc(0.5, 0.86), [0.1, 0.22], 0.07, [0.06, 0.06]),
  soft: P(casc(0.42, 0.7), casc(0.6, 0.95), [0.15, 0.2], 0.05, [0.08, 0.05]), // hands lightly together or at the belt
  run: P(casc(0.7, 0.95), casc(0.95, 1.2), [0.35, -0.05], 0.03, [0.05, 0.1]), // a loose running fist, thumb on top
  open: P(casc(0.06, 0.16), casc(0.06, 0.2), [-0.1, 0.45], 0.16, [0, 0]),
  flat: P([0.03, 0.03, 0.03, 0.03], [0.02, 0.02, 0.02, 0.02], [0.0, 0.12], 0.0, [0, 0]), // fingers together and straight: give, namaste, push
  prayer: P([0.02, 0.02, 0.03, 0.04], [0.02, 0.02, 0.02, 0.03], [0.05, 0.05], 0.0, [-0.25, 0]), // palms pressed, fingers up
  offer: P(casc(0.1, 0.22), casc(0.14, 0.3), [-0.05, 0.35], 0.06, [-0.1, 0]), // palm up, a little cupped
  point: P([0.05, 1.25, 1.3, 1.35], [0.05, 1.5, 1.55, 1.6], [0.5, -0.2], 0.0, [0.0, 0]),
  pinch: P([0.55, 0.45, 0.4, 0.45], [0.55, 0.5, 0.55, 0.65], [0.5, -0.05], 0.08, [0, 0]), // thumb and index close, the rest curled loosely: a precise talking gesture
  fist: P(casc(1.22, 1.34), casc(1.5, 1.6), [0.7, -0.35], 0.0, [0.1, 0]),
  fistLoose: P(casc(0.95, 1.1), casc(1.2, 1.35), [0.55, -0.2], 0.0, [0.08, 0]),
  grasp: P(casc(0.8, 0.95), casc(0.95, 1.15), [0.45, 0.05], 0.05, [0, 0]), // round grasp of a pot or a bundle
  limp: P(casc(0.45, 0.75), casc(0.6, 0.95), [0.1, 0.25], 0.1, [0.1, 0.1]),
  ledge: P(casc(0.95, 1.05), casc(0.5, 0.6), [0.2, 0.1], 0.02, [0, 0]), // fingertips hooked over an edge
  // held things
  staff: P(casc(1.0, 1.18), casc(1.3, 1.5), [0.55, -0.15], 0.0), spear: P(casc(1.0, 1.18), casc(1.3, 1.5), [0.55, -0.15], 0.0), stick: P(casc(1.0, 1.18), casc(1.3, 1.5), [0.55, -0.15], 0.0),
  club: P(casc(1.1, 1.25), casc(1.4, 1.55), [0.7, -0.3], 0.0), sword: P(casc(1.05, 1.2), casc(1.35, 1.5), [0.8, -0.35], 0.0),
  bow: P(casc(0.7, 0.9), casc(0.85, 1.05), [0.35, 0.0], 0.0), arrow: P([0.9, 0.95, 1.0, 1.05], [1.0, 1.05, 1.1, 1.15], [0.6, -0.1], 0.0),
  draw: P([1.0, 1.0, 1.05, 1.1], [1.25, 1.25, 1.3, 1.35], [0.75, -0.2], 0.0), // fingers hooked on the string
  lamp: P(casc(0.95, 1.1), casc(1.25, 1.4), [0.5, -0.1], 0.0), torch: P(casc(1.0, 1.15), casc(1.3, 1.45), [0.5, -0.1], 0.0),
  pot: P(casc(0.5, 0.65), casc(0.55, 0.7), [0.15, 0.35], 0.06), shield: P(casc(1.0, 1.15), casc(1.3, 1.45), [0.6, -0.2], 0.0),
};
const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);
const smooth = (x) => { x = clamp01(x); return x * x * (3 - 2 * x); };
const hash = (x) => { let h = Math.imul(Math.floor(x) ^ 0x9e3779b9, 0x85ebca6b); h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35); h ^= h >>> 16; return (h >>> 0) / 4294967296; };

// Weighted mix of named poses: mix([['fist', 0.3], ['relaxed', 0.7]]) -> a pose; out is reused if given.
export function mixPoses(list, out) {
  const o = out || P([0, 0, 0, 0], [0, 0, 0, 0], [0, 0], 0, [0, 0]); let tot = 0; for (const [, w] of list) tot += w; if (tot <= 0) { list = [['relaxed', 1]]; tot = 1; }
  o.sp = 0; o.t[0] = o.t[1] = 0; o.wr[0] = o.wr[1] = 0; for (let i = 0; i < 4; i++) { o.m[i] = 0; o.p[i] = 0; }
  for (const [n, w0] of list) { const g = GRIP_POSES[n] || GRIP_POSES.relaxed; const w = w0 / tot; for (let i = 0; i < 4; i++) { o.m[i] += g.m[i] * w; o.p[i] += g.p[i] * w; } o.t[0] += g.t[0] * w; o.t[1] += g.t[1] * w; o.sp += g.sp * w; o.wr[0] += g.wr[0] * w; o.wr[1] += g.wr[1] * w; }
  return o;
}

// What is held in each hand. look: the person's look (L.right, L.left, L.carry); c: the update context. Returns {L, R}: a prop name or null.
export function heldProps(look, c = {}) {
  const w = c.weapon && c.weapon !== 'none' ? c.weapon : look.right; let R = w && w !== 'none' ? w : null; let Lh = null;
  if (look.left === 'lamp') Lh = 'lamp'; else if (look.left === 'shield') Lh = 'shield'; else if (look.left === 'torch') Lh = 'torch';
  if (look.right === 'bow' || look.left === 'bow' || R === 'bow') { Lh = 'bow'; R = null; }
  if (look.carry === 'pot' || look.carry === 'bundle') { Lh = 'pot'; R = 'pot'; }
  if (R === 'torch') R = 'torch';
  return { L: Lh, R };
}

const TALK = [['open', 0.3], ['pinch', 0.17], ['point', 0.1], ['offer', 0.2], ['relaxed', 0.12], ['flat', 0.11]];
const pickTalk = (k) => { let r = hash(k * 31 + 7); for (const [n, w] of TALK) { if (r < w) return n; r -= w; } return 'open'; };

// The pose mix for one hand this frame. info: {st, t (seconds in state), held (prop name or null), side, time, seed, sp (0..1 speed), atk: {phase, u} or null,
// clip: {w, a, dur} markers of the playing clip, unarmed (no weapon), draw (0..1), guard, hurt (0..1)}. Pure.
export function handMix(info) {
  const { st, t = 0, held, side, time = 0, seed = 0, sp = 0, atk, clip, draw = 0 } = info; const w = clip && clip.w !== undefined ? clip.w : 0.5; const a = clip && clip.a !== undefined ? clip.a : 0.7;
  if (info.override) return [[info.override, 1]];
  const R = side === 'R'; const idle = sp < 0.12 ? [['relaxed', 1]] : sp < 0.5 ? [['relaxed', 1 - sp], ['run', sp]] : [['relaxed', 0.35], ['run', 0.65]];
  const base = held ? [[held, 1]] : idle;
  switch (st) {
    case 'attack': case 'shove': case 'windup': case 'strike': case 'recover': {
      const ph = atk ? atk.phase : st === 'windup' ? 'windup' : st === 'strike' ? 'active' : st === 'recover' ? 'recover' : 'windup'; const u = atk ? atk.u : 0; const grab = ph === 'windup' ? smooth(u * 1.6) : ph === 'active' ? 1 : 1 - smooth(u) * 0.6;
      if (info.kind === 'shove' || st === 'shove') return held ? base : [['open', 1 - 0.3 * grab], ['flat', 0.3 * grab]];
      if (held) return [[held, 1], ['fist', 0.12 * (ph === 'active' ? 1 : 0)]];
      return [['relaxed', 1 - grab], ['fist', grab * 0.9], ['fistLoose', grab * 0.1]];
    }
    case 'block': case 'parry': return held ? [[held, 1]] : [['fistLoose', 1]];
    case 'dodge': return held ? [[held, 1]] : [['fistLoose', 1]];
    case 'hurt': case 'stagger': return held ? [[held, 0.85], ['open', 0.15]] : [['open', 0.75], ['relaxed', 0.25]];
    case 'down': case 'death': return held ? [[held, 0.6], ['limp', 0.4]] : [['limp', 1]];
    case 'knockdown': case 'getup': return held ? [[held, 0.7], ['limp', 0.3]] : [['open', 0.5], ['limp', 0.5]];
    case 'climb': return [['ledge', 1]];
    case 'vault': return [['open', 0.6], ['flat', 0.4]];
    case 'push': return [['flat', 0.7], ['open', 0.3]];
    case 'aim': return R ? [[draw > 0.1 ? 'draw' : 'arrow', 1]] : [['bow', 1]];
    case 'namaste': { const e = smooth(t / Math.max(0.5, w * 0.9)) * (1 - smooth((t - 2.3) / 0.6)); return [['relaxed', 1 - e], ['prayer', e]]; }
    case 'pickup': { if (held) return [[held, 1]]; const reach = smooth(t / Math.max(0.1, w * 0.8)); const close = smooth((t - w * 0.85) / Math.max(0.1, a - w * 0.85)); const rel = smooth((t - a - 0.25) / 0.35); const c = close * (1 - rel); return [['relaxed', (1 - reach) * (1 - c) + rel], ['open', reach * (1 - c)], ['grasp', c * (1 - rel)]]; }
    case 'throw': case 'drop': { if (!R && !held) return idle; const close = 1 - smooth((t - a) / 0.12); return st === 'throw' ? [['grasp', close], ['open', 1 - close]] : [['grasp', 1 - smooth((t - w) / 0.15)], ['open', smooth((t - w) / 0.15)]]; }
    case 'give': { if (!R) return idle; const e = smooth((t - w * 0.4) / 0.3) * (1 - smooth((t - a - 0.4) / 0.4)); return [['relaxed', 1 - e], ['offer', e]]; }
    case 'take': { if (!R) return idle; const open = smooth((t - w * 0.3) / 0.25); const close = smooth((t - a) / 0.2); return [['relaxed', Math.max(0, 1 - open) * (1 - close)], ['open', open * (1 - close)], ['grasp', close]]; }
    case 'talk': {
      if (held) return [[held, 1]]; const rate = 1.3 + hash(seed * 13) * 0.8; const k = Math.floor(time / rate + seed * 3 + (R ? 0 : 5)); const g = pickTalk(k); const e = smooth(((time / rate + seed * 3) % 1) * 3.5) * (1 - smooth(((time / rate + seed * 3) % 1 - 0.78) * 4.5));
      if (!R && hash(k * 3 + 1) > 0.35) return [['relaxed', 1]]; return [['relaxed', 1 - e], [g, e]];
    }
    case 'call': return R && !held ? [['fist', 1]] : base;
    default: return base;
  }
}
