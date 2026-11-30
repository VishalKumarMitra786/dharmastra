// Chooses which authored clips play for a pose request, and at what time. Pure: the only memory is the small object `o.mem` that anim.js keeps on the pose.
// A plan is a list of layers [{name, t, w}] blended in order (the first layer is the base, w is the lerp weight toward each later layer), or null to fall back
// to the procedural pose. Names are the clip names that tools/blender/anim writes. Combat clips carry markers in extras: w = end of the wind-up, a = end of the active phase.
const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);
const smooth = (x) => { x = clamp01(x); return x * x * (3 - 2 * x); };
export const speedMs = (sp) => (sp < 0.5 ? sp * 2.8 : 1.4 + (sp - 0.5) * 5.2); // inverse of the speed mapping in index.js (sp 0.5 = 1.4 m/s, 1 = 4 m/s)
const frac = (x) => x - Math.floor(x);

// Where in a clip is a sim phase? windup u in 0..1 maps onto [0, w], active onto [w, a], recover onto [a, dur] (the clip's own markers).
export function phaseTime(clip, phase, u) {
  const dur = clip.dur; const w = clip.extras.w ?? dur * 0.4; const a = clip.extras.a ?? dur * 0.6; u = clamp01(u);
  return phase === 'windup' ? u * w : phase === 'active' ? w + u * (a - w) : a + u * (dur - a);
}

const FIST = ['fists_jab', 'fists_cross', 'fists_kick'];
const SWORD = ['sword_light_1', 'sword_light_2', 'sword_light_3'];
const ARMS = /^(shoulder|upperarm|forearm|hand|thumb|fingers|fingers2)_/;
export { ARMS };


// The player's blows, by the sim's attack ids (src/combat.js): jab cross kick haymaker | sweep backsweep thrust overhead | cut1 cut2 cut3 heavy | finisher.
// The frame carries attack.id and attack.step, but drivePlayer in renderer3d.js passes only {kind, progress, hit}; with ctx.atk.id (or A.id) given the move is exact. Without it the
// id is inferred: every blow has its own hit fraction (hitAt / swing: jab .333, cross .3125, kick .327, haymaker .565, sweep .381, thrust .345, overhead .568, cut1 and cut2 .35, cut3 .333,
// heavy .575, finisher .5), and the two that share one (sweep and backsweep, cut1 and cut2) alternate on the chain counter.
export const MOVES = {
  none: { jab: 'fists_jab', cross: 'fists_cross', kick: 'fists_kick', haymaker: 'fists_haymaker', finisher: 'fists_finisher' },
  staff: { sweep: 'staff_swing', backsweep: 'staff_back', thrust: 'staff_thrust', overhead: 'staff_heavy', finisher: 'staff_finisher' },
  sword: { cut1: 'sword_light_1', cut2: 'sword_light_2', cut3: 'sword_light_3', heavy: 'sword_heavy', finisher: 'sword_finisher' },
  spear: { thrust: 'spear_thrust', sweep: 'spear_sweep' }, club: { cut1: 'club_overhead' },
};
const near = (a, b) => Math.abs(a - b) < 0.006;
export function moveId(w, A, chain, st) {
  if (A.id) return String(A.id).replace(/^(fists|staff|sword)\./, '');
  const h = A.hit; const heavy = A.kind === 'heavy'; const odd = (chain | 0) % 2 === 1;
  if (heavy && near(h, 0.5)) return 'finisher';
  if (w === 'none' || w === 'fists' || w === 'bow') { if (heavy) return 'haymaker'; if (near(h, 0.3125)) return 'cross'; if (near(h, 0.3269)) return 'kick'; if (near(h, 0.3333)) return chain === 1 ? 'cross' : chain === 2 ? 'kick' : 'jab'; return chain === 1 ? 'cross' : chain === 2 ? 'kick' : 'jab'; }
  if (w === 'staff' || w === 'stick') { if (heavy) return 'overhead'; if (near(h, 0.345)) return 'thrust'; return odd ? 'backsweep' : 'sweep'; }
  if (w === 'sword' || w === 'blade') { if (heavy) return 'heavy'; if (near(h, 0.3333)) return 'cut3'; return odd ? 'cut2' : 'cut1'; }
  return heavy ? 'heavy' : 'cut1';
}

export function planClips(o, c, has, CL) {
  const mem = o.mem || (o.mem = { chain: 0, prev: '', last: 0, mode: 'idle', mt: 0, endT: -9 });
  const st = c.state || 'idle'; const time = c.time || 0; const dt = mem.t0 === undefined ? 0 : Math.max(0, Math.min(0.1, time - mem.t0)); mem.t0 = time;
  const t = c.t || 0; const w = c.weapon || 'none'; const sp = clamp01(c.speed || 0); const v = speedMs(sp);
  const entering = st !== mem.prev; const was = mem.prev; mem.prev = st;
  const L = (name, tt, ww = 1) => ({ name, t: tt, w: ww });
  const ok = (n) => has(n);
  if (st !== 'hurt' && !['idle', 'alert', 'search', 'crouch'].includes(st)) mem.hitName = null; // any other action ends the tail of a hit reaction
  // ---- combat and reactions (each returns null when its clip is missing, so the procedural pose plays) ----
  const one = (name, tt) => (ok(name) ? { layers: [L(name, tt)], full: true } : null);
  if (st === 'attack' || st === 'shove') {
    const A = c.atk || { kind: st === 'shove' ? 'shove' : 'staff', progress: clamp01(t / 0.45), hit: 0.4 };
    if (entering) { mem.chain = time - mem.endT < 1.1 ? (mem.chain + 1) % 3 : 0; }
    mem.endT = time;
    const h = A.hit > 0 ? A.hit : 0.4; const p = clamp01(A.progress); const ae = Math.min(1, h + (1 - h) * 0.3);
    const ph = p < h ? ['windup', p / h] : p < ae ? ['active', (p - h) / Math.max(1e-3, ae - h)] : ['recover', (p - ae) / Math.max(1e-3, 1 - ae)];
    const k = A.kind; const chain = A.chain ?? mem.chain;
    const id = moveId(w, A, chain, st); // which authored move: see moveId (the frame's attack.id when the renderer passes it, else inferred from the hit fraction)
    let name = MOVES[w === 'stick' ? 'staff' : w === 'blade' ? 'sword' : w === 'fists' ? 'none' : w]?.[id];
    if (st === 'shove' || k === 'shove') name = c.shield && ok('shield_bash') ? 'shield_bash' : 'shove';
    else if (!name) name = w === 'club' ? 'club_overhead' : w === 'spear' ? (k === 'heavy' ? 'spear_sweep' : 'spear_thrust') : (k === 'heavy' ? 'staff_heavy' : 'staff_swing');
    if (!ok(name)) return null; const cl = CL.get(name); return { layers: [L(name, phaseTime(cl, ph[0], ph[1]))], full: true, snap: 30 };
  }
  if (st === 'windup' || st === 'strike' || st === 'recover') { // enemy attacks
    const kind = c.attackName || ''; const chain = c.chain || 0; let name;
    if (kind === 'slam') name = 'captain_slam'; else if (kind === 'lunge') name = 'captain_lunge'; else if (kind === 'thrust' || w === 'spear') name = 'spear_thrust'; else if (kind === 'bash') name = 'shield_bash';
    else if (w === 'sword' || w === 'blade' || kind === 'slash' && w !== 'club') name = SWORD[chain % 3]; else if (w === 'club' || w === 'stick') name = 'club_overhead'; else name = FIST[chain % 2];
    if (!ok(name)) return null; const cl = CL.get(name);
    const ph = st === 'windup' ? 'windup' : st === 'strike' ? 'active' : 'recover'; const u = st === 'windup' ? (c.windup ?? clamp01(t / 0.5)) : (c.u ?? clamp01(t / 0.3));
    return { layers: [L(name, phaseTime(cl, ph, u))], full: true, snap: 30 };
  }
  if (st === 'aim') { // the bow: the draw fraction drives the clip (the draw is 0..1 in the sim); at the release the release clip plays
    if (!ok('bow_draw')) return null; const cl = CL.get('bow_draw'); return { layers: [L('bow_draw', clamp01(c.draw || 0) * (cl.extras.a ?? cl.dur))], full: true };
  }
  if (st === 'block') return one('block_hold', t);
  if (st === 'parry') return one('parry', t);
  if (st === 'dodge') { if (!ok('dodge_roll')) return null; const cl = CL.get('dodge_roll'); return { layers: [L('dodge_roll', clamp01(t / (c.dodgeDur || 0.36)) * cl.dur)], full: true, snap: 30 }; }
  if (st === 'hurt' || st === 'stagger') {
    if (st === 'stagger') return one('stagger', t);
    const d = c.hitDir || 0; const a = ((d % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI); // radians the blow came from, relative to facing: 0 = front
    const name = a < Math.PI / 4 || a >= 7 * Math.PI / 4 ? 'hit_front' : a < 3 * Math.PI / 4 ? 'hit_left' : a < 5 * Math.PI / 4 ? 'hit_back' : 'hit_right';
    mem.hitName = name; mem.hitT = t; mem.hitAt = time; // remembered: the sim's hurt state is shorter than the reaction, so the rest of it plays on over locomotion (see the tail below)
    return one(name, t);
  }
  if (st === 'down' || st === 'death') return one('death', t);
  if (st === 'knockdown') return one('knockdown', t);
  if (st === 'getup') return one('getup', t);
  if (st === 'vault') return one('vault', t);
  if (st === 'climb') return one('climb', t);
  if (st === 'call') return one('captain_call', t);
  if (['pickup', 'throw', 'drop', 'give', 'take', 'namaste', 'nod', 'turnL', 'turnR'].includes(st)) { const nm = { turnL: 'turn_L', turnR: 'turn_R', throw: c.underhand ? 'throw_under' : 'throw_over' }[st] || st; return one(nm, t); }
  if (st === 'push') return one('push_crate', t * 0.9 + (c.cycle || 0) * 0);
  if (st === 'crowd') { const pick = ['crowd_a', 'crowd_b', 'crowd_c'][Math.floor((c.variant ?? c.seed ?? 0) * 7) % 3]; return ok(pick) ? { layers: [L(pick, t + (c.seed || 0) * 3)], full: true } : null; }
  if (st === 'talk') { const pick = ['talk_a', 'talk_b', 'talk_c'][Math.floor((c.seed || 0) * 7) % 3]; return ok(pick) ? { layers: [L(pick, time + (c.seed || 0) * 3)], full: true } : null; }
  // ---- locomotion ----
  if (!['idle', 'crouch', 'alert', 'search'].includes(st)) return null;
  if (!ok('idle') || !ok('walk')) return null;
  const crouch = c.crouch > 0.5 || st === 'crouch'; const ph = (n) => frac(c.cycle || 0) * CL.get(n).dur;
  const baseIdle = crouch ? 'crouch_idle' : (c.listen && ok('idle_listen') ? 'idle_listen' : 'idle');
  const layers = [L(baseIdle, time)];
  if (crouch) { if (ok('crouch_walk')) layers.push(L('crouch_walk', ph('crouch_walk'), smooth(sp / 0.3))); return { layers, loco: true }; }
  const wW = smooth((v - 0.05) / 0.35); if (wW > 0) layers.push(L('walk', ph('walk'), wW));
  if (v > 1.9 && ok('jog')) layers.push(L('jog', ph('jog'), smooth((v - 1.9) / 0.5)));
  if (v > 3.4 && ok('sprint')) layers.push(L('sprint', ph('sprint'), smooth((v - 3.4) / 0.5)));
  // start and stop: a short transition clip on top of the base blend
  if (ok('start_walk') && ok('stop_walk')) {
    if (mem.mode === 'idle' && sp > 0.12 && v < 2.0) { mem.mode = 'start'; mem.mt = 0; }
    else if (mem.mode === 'loco' && sp < 0.05 && mem.pv > 1.0) { mem.mode = 'stop'; mem.mt = 0; }
    else if (mem.mode === 'stop' && sp > 0.12) { mem.mode = 'loco'; } else if (mem.mode === 'loco' && sp < 0.05) mem.mode = 'idle'; else if (mem.mode === 'idle' && sp > 0.4) mem.mode = 'loco';
    mem.pv = v; mem.mt += dt;
    if (mem.mode === 'start') { const cl = CL.get('start_walk'); if (mem.mt > cl.dur || sp < 0.05) mem.mode = sp < 0.05 ? 'idle' : 'loco'; else layers.push(L('start_walk', mem.mt, smooth(mem.mt / 0.15) * (1 - smooth((mem.mt - cl.dur * 0.7) / (cl.dur * 0.3))))); }
    if (mem.mode === 'stop') { const cl = CL.get('stop_walk'); if (mem.mt > cl.dur) mem.mode = 'idle'; else layers.push(L('stop_walk', mem.mt, smooth(mem.mt / 0.15) * (1 - smooth((mem.mt - cl.dur * 0.75) / (cl.dur * 0.25))))); }
  }
  // turning on the spot: the feet step round (turn_L / turn_R, 0.75 s) when the heading changes fast while standing
  if (ok('turn_L') && ok('turn_R')) {
    if (mem.turn === undefined) { mem.turn = null; mem.tt = 0; }
    const tr = c.turnRate || 0;
    if (!mem.turn && v < 0.25 && Math.abs(tr) > 1.6 && mem.mode === 'idle') { mem.turn = tr > 0 ? 'turn_L' : 'turn_R'; mem.tt = 0; }
    if (mem.turn) { const cl = CL.get(mem.turn); mem.tt += dt; if (mem.tt > cl.dur || v > 0.5) mem.turn = null; else layers.push(L(mem.turn, mem.tt, smooth(mem.tt / 0.12) * (1 - smooth((mem.tt - cl.dur * 0.75) / (cl.dur * 0.25))))); }
  }
  if (mem.hitName && ok(mem.hitName)) { // the tail of a hit reaction: the recoil settles over the legs' normal pose instead of snapping off when the sim's hurt state ends
    const hc = CL.get(mem.hitName); const tt = mem.hitT + (time - mem.hitAt); const rem = hc.dur - mem.hitT;
    if (tt < hc.dur) { const f = 1 - smooth((tt - mem.hitT) / Math.max(0.05, rem) * 1.1 - 0.15); layers.push(L(mem.hitName, tt, f)); } else mem.hitName = null;
  }
  return { layers, loco: true, carryArms: true };
}
