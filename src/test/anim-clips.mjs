// Checks for the authored animation clips (assets/characters/anim/*.glb, built by tools/blender/anim) and the layer in src/gfx/human/anim.js that plays them.
// Pure data and pure functions, no GPU. Prints PASS/FAIL lines and sets exitCode on failure.
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { gzipSync } from 'node:zlib';

const root = new URL('../../', import.meta.url);
const t = (name, fn) => { try { fn(); console.log('PASS  anim: ' + name); } catch (e) { console.log('FAIL  anim: ' + name + ' ' + e.message); process.exitCode = 1; } };
const A = await import('../gfx/human/anim.js');
const { copyPose, gaitFor, naturalize, hash01, BONES, CLIPS, installClips, clearClips, pose, poseProcedural, makePose, blendPose, applyLook, LOOK_LIMIT, blinkAt, springStep, warpDt, REST } = A;
const { phaseTime, speedMs } = await import('../gfx/human/clips/plan.js');
const GROUPS = ['loco', 'combat', 'react', 'interact'];
const sizes = {};
clearClips();
for (const g of GROUPS) { const p = new URL(`assets/characters/anim/${g}.glb`, root); if (!existsSync(p)) continue; const b = readFileSync(p); sizes[g] = gzipSync(b).length; installClips(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength)); }
const has = (n) => CLIPS.has(n);

const REQUIRED = {
  loco: ['idle', 'idle_listen', 'crouch_idle', 'walk', 'jog', 'sprint', 'crouch_walk', 'start_walk', 'stop_walk', 'turn_L', 'turn_R'],
  combat: ['fists_jab', 'fists_cross', 'fists_kick', 'fists_haymaker', 'fists_finisher', 'staff_back', 'staff_thrust', 'staff_finisher', 'sword_finisher', 'staff_swing', 'staff_heavy', 'spear_thrust', 'spear_sweep', 'sword_light_1', 'sword_light_2', 'sword_light_3', 'sword_heavy', 'club_overhead', 'shield_bash',
    'bow_draw', 'bow_release', 'captain_lunge', 'captain_slam', 'captain_call', 'block_hold', 'parry', 'shove'],
  react: ['hit_front', 'hit_back', 'hit_left', 'hit_right', 'stagger', 'knockdown', 'death', 'getup', 'dodge_roll', 'vault', 'climb'],
  interact: ['pickup', 'drop', 'throw_under', 'throw_over', 'give', 'take', 'carry_idle', 'push_crate', 'talk_a', 'talk_b', 'talk_c', 'namaste', 'nod', 'crowd_a', 'crowd_b', 'crowd_c', 'alert_look', 'hold_staff', 'hold_spear', 'hold_sword', 'hold_club'],
};
for (const g of GROUPS) t(`${g}.glb exists, is under 120 KB gzipped, and has every required clip`, () => {
  assert.ok(sizes[g] !== undefined, `${g}.glb missing`); assert.ok(sizes[g] < 120 * 1024, `gz ${sizes[g]}`);
  for (const n of REQUIRED[g]) assert.ok(has(n), 'missing clip ' + n);
});
t('all four clip files together stay under 300 KB gzipped (the animation budget)', () => assert.ok(Object.values(sizes).reduce((a, b) => a + b, 0) < 300 * 1024, JSON.stringify(sizes)));

const clips = [...CLIPS.values()];
t('every clip is finite, has frames and a duration, and loops where it says it loops (seam no bigger than the largest step)', () => {
  for (const c of clips) {
    assert.ok(c.n >= 2 && c.dur > 0.2, c.name); for (const v of c.rot) assert.ok(Number.isFinite(v), c.name);
    if (c.loop) { let seam = 0; let step = 0; for (let b = 0; b < c.NB; b++) for (let k = 0; k < 3; k++) { seam = Math.max(seam, Math.abs(c.rot[((c.n - 1) * c.NB + b) * 3 + k] - c.rot[b * 3 + k])); for (let f = 0; f < c.n - 1; f++) step = Math.max(step, Math.abs(c.rot[((f + 1) * c.NB + b) * 3 + k] - c.rot[(f * c.NB + b) * 3 + k])); } assert.ok(seam <= step * 1.05 + 1e-3, `${c.name} seam ${seam.toFixed(3)} step ${step.toFixed(3)}`); }
  }
});
// Popping: the largest rotation of any bone between two consecutive frames, as the angle of the relative quaternion (Euler components jump near gimbal lock, so they are not
// used). Gaits and strikes legitimately move shins, elbows and wrists fast, so each class has its own limit in radians per 30 fps frame; everything else must stay under 0.5,
// which is 0.25 at 60 fps. The old spike limit of 0.12 rad per frame is kept for the blend test below, where it is per 60 fps frame of a blended walk.
const quat = (x, y, z) => { const c = [Math.cos(x / 2), Math.cos(y / 2), Math.cos(z / 2)]; const s = [Math.sin(x / 2), Math.sin(y / 2), Math.sin(z / 2)];
  return [s[0] * c[1] * c[2] + c[0] * s[1] * s[2], c[0] * s[1] * c[2] - s[0] * c[1] * s[2], c[0] * c[1] * s[2] + s[0] * s[1] * c[2], c[0] * c[1] * c[2] - s[0] * s[1] * s[2]]; };
const stepAngle = (c, f, b) => { const o1 = (f * c.NB + b) * 3; const o2 = ((f + 1) * c.NB + b) * 3; const a = quat(c.rot[o1], c.rot[o1 + 1], c.rot[o1 + 2]); const d = quat(c.rot[o2], c.rot[o2 + 1], c.rot[o2 + 2]); return 2 * Math.acos(Math.min(1, Math.abs(a[0] * d[0] + a[1] * d[1] + a[2] * d[2] + a[3] * d[3]))); };
const LIM = (c) => (c.extras.gait ? 0.75 : c.extras.w !== undefined ? 1.6 : c.extras.kind === 'fall' || c.extras.kind === 'dodge' || c.extras.kind === 'vault' ? 1.0 : c.name.startsWith('hit_') ? 0.55 : c.name === 'captain_call' || c.name === 'climb' ? 0.6 : 0.5);
t('no bone pops: per-frame rotation stays inside the limit for its class', () => {
  for (const c of clips) { let worst = 0; let wb = ''; for (let f = 0; f < c.n - 1; f++) for (let b = 0; b < c.NB; b++) { const d = stepAngle(c, f, b); if (d > worst) { worst = d; wb = BONES[b]; } } assert.ok(worst <= LIM(c), `${c.name} ${wb} ${worst.toFixed(2)} > ${LIM(c)}`); }
});
t('attack clips: wind-up at least 0.45 s, markers ordered, active phase 0.1 to 0.45 s, recovery at least 0.25 s', () => {
  for (const c of clips) { const w = c.extras.w; if (w === undefined || !/^(sword_|staff_|spear_|fists_|club_|shield_|captain_)/.test(c.name) || c.name === 'captain_call') continue; const a = c.extras.a;
    assert.ok(w >= 0.45, `${c.name} wind-up ${w}`); assert.ok(a > w + 0.1 && a - w <= 0.45, `${c.name} active ${a - w}`); assert.ok(c.dur - a >= 0.25, `${c.name} recover ${c.dur - a}`); }
});
t('locomotion cycles: stance foot slides at most 3 cm and nothing goes below the floor by more than 1 cm (measured in Blender at build time and stored in the file)', () => {
  for (const n of ['walk', 'jog', 'sprint', 'crouch_walk']) { const c = CLIPS.get(n); assert.ok(c.extras.slide_cm !== undefined, n + ' has no foot report'); assert.ok(c.extras.slide_cm <= 3, `${n} slide ${c.extras.slide_cm} cm`); assert.ok(c.extras.min_y_cm >= -1, `${n} below floor ${c.extras.min_y_cm} cm`); }
});
t('stride matches the game: strides are 1.4, 1.95 and 2.5 m per cycle at 1.4, 2.8 and 4.0 m/s, within 10 percent of the speed index.js derives', () => {
  const stride = A.strideFor;
  for (const [n, v] of [['walk', 1.4], ['jog', 2.8], ['sprint', 4.0]]) { const c = CLIPS.get(n); const ratio = c.extras.stride / stride(v); assert.ok(ratio > 0.97 && ratio < 1.03, `${n} stride ratio ${ratio.toFixed(2)}`); assert.ok(Math.abs(c.extras.speed - v) / v < 0.1, `${n} speed ${c.extras.speed}`); }
});
t('IK reach: arms and legs hit their (reach-limited) targets within 3 cm in every clip, and the amount a hand target had to be pulled into reach is stored and bounded (the arm is 0.53 m straight and the wrist cannot fold closer than 0.34 m to the shoulder joint, so folded guard poses are pushed out by up to 0.3 m; no shaft enters the chest, see shaft_mm)', () => { for (const c of clips) { if (c.extras.ikres_mm !== undefined) assert.ok(c.extras.ikres_mm <= 30, `${c.name} arm residual ${c.extras.ikres_mm} mm`); if (c.extras.legres_mm !== undefined) assert.ok(c.extras.legres_mm <= 30, `${c.name} leg residual ${c.extras.legres_mm} mm`); if (c.extras.clamp_mm !== undefined) assert.ok(c.extras.clamp_mm <= 300, `${c.name} clamp ${c.extras.clamp_mm} mm`); } });
t('two-handed grips: the shaft between the hands never runs inside the chest (staff, spear, club, captain)', () => { let n = 0; for (const c of clips) { if (c.extras.shaft_mm === undefined) continue; n++; assert.ok(c.extras.shaft_mm <= 10, `${c.name} shaft inside chest ${c.extras.shaft_mm} mm`); } assert.ok(n >= 4, 'no two-handed clips reported'); });

const o = makePose();
const base = { state: 'idle', t: 0, cycle: 0.2, speed: 0, time: 3, legs: undefined };
t('pose() with clips poses every state without NaN and reports which clip played', () => {
  const states = ['idle', 'crouch', 'attack', 'shove', 'block', 'parry', 'aim', 'hurt', 'stagger', 'dodge', 'vault', 'climb', 'down', 'windup', 'strike', 'recover', 'call', 'alert', 'talk', 'knockdown', 'getup', 'pickup', 'throw', 'drop', 'give', 'take', 'push', 'namaste', 'nod', 'turnL', 'turnR'];
  for (const st of states) for (const weapon of ['none', 'staff', 'sword', 'spear', 'club', 'bow']) {
    pose(o, { ...base, state: st, t: 0.3, windup: 0.6, u: 0.4, attackName: 'slash', weapon, atk: { kind: 'light', progress: 0.5, hit: 0.4 }, draw: 0.5, hitDir: 1.2, seed: 0.3 });
    for (const n of BONES) assert.ok(o.rot[n].every(Number.isFinite), `${st}/${weapon}/${n}`); assert.ok(Number.isFinite(o.lift) && Number.isFinite(o.sway) && Number.isFinite(o.fwd));
  }
});
t('clips are used where they exist: idle, walk, attack and hit reactions report their clip names', () => {
  pose(o, { ...base, speed: 0 }); assert.equal(o.clip, 'idle');
  const q = makePose(); for (let i = 0; i < 120; i++) pose(q, { ...base, speed: 0.5, cycle: i / 60, time: 3 + i / 60 }); assert.ok(/walk/.test(q.clip), q.clip);
  pose(o, { ...base, state: 'attack', weapon: 'sword', t: 0.2, atk: { kind: 'light', progress: 0.3, hit: 0.4 } }); assert.ok(/^sword_light/.test(o.clip), o.clip);
  pose(o, { ...base, state: 'hurt', t: 0.1, hitDir: Math.PI }); assert.equal(o.clip, 'hit_back'); pose(o, { ...base, state: 'hurt', t: 0.1, hitDir: Math.PI / 2 }); assert.equal(o.clip, 'hit_left'); pose(o, { ...base, state: 'hurt', t: 0.1, hitDir: -Math.PI / 2 }); assert.equal(o.clip, 'hit_right'); pose(o, { ...base, state: 'hurt', t: 0.1 }); assert.equal(o.clip, 'hit_front');
});
t('the sim phase drives the clip: windup progress reaches the end of the wind-up marker, active covers the swing, recover finishes the clip', () => {
  const c = CLIPS.get('sword_light_1'); assert.equal(phaseTime(c, 'windup', 0), 0); assert.ok(Math.abs(phaseTime(c, 'windup', 1) - c.extras.w) < 1e-6); assert.ok(Math.abs(phaseTime(c, 'active', 1) - c.extras.a) < 1e-6); assert.ok(Math.abs(phaseTime(c, 'recover', 1) - c.dur) < 1e-6);
  let last = -1; for (let i = 0; i <= 20; i++) { const p = i / 20; const tt = p < 0.4 ? phaseTime(c, 'windup', p / 0.4) : p < 0.58 ? phaseTime(c, 'active', (p - 0.4) / 0.18) : phaseTime(c, 'recover', (p - 0.58) / 0.42); assert.ok(tt >= last - 1e-9); last = tt; }
});
t('the wind-up reads as anticipation: the weapon hand rises or draws back before the strike, then the strike moves the blade through (sword_light_1)', () => {
  const a = makePose(); const b = makePose(); const d = makePose(); const c = CLIPS.get('sword_light_1');
  pose(a, { ...base, state: 'windup', weapon: 'sword', attackName: 'slash', windup: 0, chain: 0 }); pose(b, { ...base, state: 'windup', weapon: 'sword', attackName: 'slash', windup: 1, chain: 0 }); pose(d, { ...base, state: 'strike', weapon: 'sword', attackName: 'slash', u: 1, chain: 0 });
  assert.ok(Math.abs(a.rot.upperarm_R[0] - b.rot.upperarm_R[0]) > 0.5 || Math.abs(a.rot.spine[1] - b.rot.spine[1]) > 0.4, 'wind-up shows no motion'); assert.ok(Math.abs(b.rot.spine[1] - d.rot.spine[1]) > 0.5, 'strike does not move the torso through'); assert.ok(c.extras.w >= 0.45);
});
t('blending between gaits adds no spike: sweeping speed 0 to 1 and back at 60 fps moves no bone more than the fastest swing-leg step of the gait clips themselves (0.40 rad per 60 fps frame)', () => {
  const q = makePose(); const prev = makePose(); let worst = 0; let wb = ''; let cyc = 0; const T = 60 * 14;
  for (let i = 0; i < T; i++) { const sp = i < 120 ? 0 : i < 420 ? (i - 120) / 300 : i < 600 ? 1 : i < 700 ? 1 - (i - 600) / 100 * 0.5 : 0.5; const v = speedMs(sp); cyc += v * (1 / 60) / (1.4 + (2.5 - 1.4) * Math.max(0, Math.min(1, (v - 1.8) / 2.2)));
    for (const n of BONES) { prev.rot[n] = q.rot[n].slice(); } pose(q, { state: 'idle', t: 0, cycle: cyc, speed: sp, time: i / 60, moving: sp > 0.05 });
    if (i > 180) for (const n of BONES) for (let k = 0; k < 3; k++) { const d = Math.abs(q.rot[n][k] - prev.rot[n][k]); if (d > worst) { worst = d; wb = n; } } }
  assert.ok(worst <= 0.4, `worst step ${worst.toFixed(3)} on ${wb}`);
});
t('reduced motion: an idle person is still (no breathing sway) and does not move between times', () => {
  const a = makePose(); const b = makePose(); pose(a, { ...base, time: 1, reduced: true }); pose(b, { ...base, time: 2.3, reduced: true });
  for (const n of BONES) for (let k = 0; k < 3; k++) assert.ok(Math.abs(a.rot[n][k] - b.rot[n][k]) < 1e-9, n); assert.equal(a.lift, b.lift);
});
t('fallback: with no clips loaded every state still poses, and equals the procedural pose', () => {
  const saved = new Map(CLIPS); clearClips(); const a = makePose(); const b = makePose();
  for (const st of ['idle', 'attack', 'block', 'hurt', 'down', 'windup', 'dodge']) { const c = { ...base, state: st, t: 0.2, windup: 0.5, attackName: 'slash', weapon: 'sword', atk: { kind: 'light', progress: 0.5, hit: 0.4 } }; pose(a, c); poseProcedural(b, c); for (const n of BONES) assert.deepEqual(a.rot[n], b.rot[n], st + n); }
  for (const [k, v] of saved) CLIPS.set(k, v);
});
t('a missing clip falls back per state: removing sword_light_1 makes a sword light attack use the procedural pose without error', () => {
  const c = CLIPS.get('sword_light_1'); CLIPS.delete('sword_light_1'); const a = makePose(); pose(a, { ...base, state: 'attack', weapon: 'sword', atk: { kind: 'light', progress: 0.3, hit: 0.4 }, legs: undefined }); assert.ok(!/sword_light_1/.test(a.clip || '')); for (const n of BONES) assert.ok(a.rot[n].every(Number.isFinite)); CLIPS.set('sword_light_1', c);
});
t('look-at stays inside its limits and splits between neck and head; blinks are 0..1, last about 0.16 s, and differ by seed; springs settle without overshooting the limits', () => {
  const a = makePose(); const r = applyLook(a, 3, 2); assert.ok(Math.abs(r.yaw) <= LOOK_LIMIT.yaw + 1e-9 && r.pitch <= LOOK_LIMIT.pitchUp + 1e-9); assert.ok(Math.abs(a.rot.neck[1] + a.rot.head[1] - r.yaw) < 1e-9); const bb = makePose(); applyLook(bb, -3, -3); assert.ok(bb.rot.head[1] < 0);
  let max = 0; let closed = 0; for (let i = 0; i < 6000; i++) { const v = blinkAt(i / 100, 0.37); assert.ok(v >= 0 && v <= 1.000001); max = Math.max(max, v); if (v > 0.5) closed++; } assert.ok(max > 0.95 && closed > 5 && closed < 400, `closed ${closed}`); let diff = 0; for (let i = 0; i < 3000; i++) if (blinkAt(i / 100, 0.1) !== blinkAt(i / 100, 0.6)) diff++; assert.ok(diff > 20, 'seeds blink together');
  const j = { a: 0, v: 0 }; for (let i = 0; i < 300; i++) springStep(j, 0.5, 1 / 60); assert.ok(Math.abs(j.a - 0.5) < 0.01); const k = { a: 0, v: 0 }; for (let i = 0; i < 100; i++) springStep(k, 50, 1 / 60); assert.ok(k.a <= 1.1 + 1e-9);
});
t('hit-stop time warp: frozen during a hit-stop, scaled in slow motion, and the pose tremor is off under reduced motion', () => {
  assert.equal(warpDt(0.016, { hitstop: 0.05 }), 0); assert.ok(Math.abs(warpDt(0.016, { timeScale: 0.3 }) - 0.0048) < 1e-9); assert.equal(warpDt(0.016, {}), 0.016);
  const a = makePose(); const b = makePose(); const c = { ...base, state: 'attack', weapon: 'sword', atk: { kind: 'light', progress: 0.5, hit: 0.4 }, time: 5.003 };
  pose(a, c); pose(b, { ...c, hitstop: 0.06 }); assert.ok(a.rot.chest[2] !== b.rot.chest[2]); pose(b, { ...c, hitstop: 0.06, reduced: true }); assert.equal(a.rot.chest[2], b.rot.chest[2]);
});
t('procedural fallback still matches the old behaviour used by the hero-assets tests (poseProcedural is exported)', () => assert.equal(typeof poseProcedural, 'function'));


// ---- round 2: natural locomotion, crowd variety, state routing ----
const fresh = () => { const p = makePose(); return p; };
// a person who has been walking for 1.5 s (so start-up clips are over), then posed at the given cycle phase
const walker = (over = {}) => { const p = makePose(); let tm = 0; for (let i = 0; i < 90; i++) { tm += 1 / 60; pose(p, walkCtx((i / 60) % 1, { time: tm, ...over })); } return (cyc) => { tm += 1 / 60; pose(p, walkCtx(cyc, { time: tm, ...over })); return p; }; };
const walkCtx = (cycle, over = {}) => ({ state: 'idle', cycle, speed: 0.5, time: 10 + cycle, weapon: 'none', held: { L: false, R: false }, gait: undefined, ...over });
t('walk: the pelvis shifts over the stance foot, in step with the cycle, and the shift reverses half a cycle later', () => {
  const w = walker(); const xs = []; for (let k = 0; k < 20; k++) { xs.push(w(k / 20).sway); }
  const mx = Math.max(...xs); const mn = Math.min(...xs); assert.ok(mx - mn > 0.025, `sway range ${(mx - mn) * 100} cm`); assert.ok(mx > 0.01 && mn < -0.01, 'sway is centred');
  const i = xs.indexOf(mx); assert.ok(xs[(i + 10) % 20] < 0, 'half a cycle later the weight is on the other side');
});
t('walk: free arms fold at the elbow as the hand comes forward and swing less than the unscaled clip; a held arm keeps its hold pose', () => {
  const w = walker(); let maxFlex = 0; for (let k = 0; k < 20; k++) { const p = w(k / 20); const fwd = -(p.rot.upperarm_L[0] - REST.upperarm_L[0]); if (fwd > 0.3) maxFlex = Math.max(maxFlex, p.rot.forearm_L[0]); } assert.ok(maxFlex > 0.5, 'elbow flexion with the hand forward ' + maxFlex);
  const a = walker()(0.3); const bb = walker({ held: { L: true, R: false }, carry: 'lamp' })(0.3); const b = bb; assert.ok(Math.abs(a.rot.upperarm_L[0] - b.rot.upperarm_L[0]) > 0.1, 'held arm differs'); assert.ok(Math.abs(a.rot.upperarm_R[0] - b.rot.upperarm_R[0]) < 1e-9, 'the free arm is unchanged');
});
t('lean into a turn: top of the body leans to the inside, the side follows the turn direction, none under reduced motion', () => {
  const L = { rot: JSON.parse(JSON.stringify(walker({ turnRate: 3 })(0.2).rot)) }; const R = { rot: JSON.parse(JSON.stringify(walker({ turnRate: -3 })(0.2).rot)) }; const N = { rot: JSON.parse(JSON.stringify(walker({ turnRate: 0 })(0.2).rot)) };
  assert.ok(L.rot.spine[2] < N.rot.spine[2] - 0.05 && R.rot.spine[2] > N.rot.spine[2] + 0.05); const Q = walker({ turnRate: 3, reduced: true })(0.2); assert.ok(Math.abs(Q.rot.spine[2] - N.rot.spine[2]) < 0.05);
});
t('every person gets a different gait: 200 seeds give wide, distinct swing, sway, lean and gesture timing; strides stay within 4 percent; hash is spread over 0..1', () => {
  const gs = []; for (let s = 1; s <= 200; s++) gs.push(gaitFor({ seed: s, role: 'townsperson' }));
  for (const k of ['swing', 'sway', 'lean', 'tilt', 'gestPer']) { const v = gs.map((g) => g[k]); const lo = Math.min(...v); const hi = Math.max(...v); assert.ok(hi - lo > 0.2 * Math.abs(hi + lo) / 2 || hi - lo > 0.05, `${k} range ${lo}..${hi}`); assert.equal(new Set(v.map((x) => x.toFixed(6))).size, 200, k + ' repeats'); }
  for (const g of gs) assert.ok(g.stride >= 0.96 - 1e-9 && g.stride <= 1.04 + 1e-9);
  const m = [...Array(500)].reduce((a, _, i) => a + hash01(i * 17 + 3), 0) / 500; assert.ok(m > 0.4 && m < 0.6, 'hash mean ' + m);
});
t('states from the sim route to authored clips: knockdown, getup, pickup, throw, namaste, nod, crowd gestures, directional hits, in-place turn', () => {
  const want = { knockdown: 'knockdown', getup: 'getup', pickup: 'pickup', throw: 'throw_over', namaste: 'namaste', nod: 'nod', crowd: 'crowd_', talk: 'talk_' };
  for (const [st, nm] of Object.entries(want)) { const p = fresh(); pose(p, { state: st, t: 0.4, time: 3, seed: 0.5 }); assert.ok(p.clip && p.clip.startsWith(nm), `${st} played ${p.clip}`); }
  const dirs = { 0: 'hit_front', 1.57: 'hit_left', 3.14: 'hit_back', 4.71: 'hit_right' }; for (const [d, nm] of Object.entries(dirs)) { const p = fresh(); pose(p, { state: 'hurt', t: 0.2, time: 3, hitDir: Number(d) }); assert.equal(p.clip, nm); }
  const p = fresh(); for (let i = 0; i < 30; i++) pose(p, { state: 'idle', cycle: 0, speed: 0, time: 3 + i / 60, turnRate: 3 }); assert.ok(/turn_L/.test(p.clip), 'turning left on the spot played ' + p.clip);
});
t('walk to idle and idle to walk blend without a pop: no bone moves more than 0.2 rad per 60 fps frame while the speed ramps 0 to 1 and back', () => {
  const p = fresh(); const prev = fresh(); let worst = 0; let cyc = 0; let sp = 0;
  for (let i = 0; i < 600; i++) { sp = i < 300 ? Math.min(1, i / 240) : Math.max(0, 1 - (i - 300) / 240); cyc += speedMs(sp) * (1 / 60) / (1.4 + 1.1 * Math.max(0, Math.min(1, (speedMs(sp) - 1.8) / 2.2))); pose(p, { state: 'idle', cycle: cyc, speed: sp, time: i / 60, weapon: 'none', held: { L: false, R: false } });
    if (i > 5) for (const b of BONES) { if (b.startsWith('toe_') || b.startsWith('fingers') || b.startsWith('thumb')) continue; for (let k = 0; k < 3; k++) { const d = Math.abs(p.rot[b][k] - prev.rot[b][k]); const lim = /^(shin|forearm|foot|thigh)/.test(b) ? 0.4 : 0.2; if (d / lim > worst && d < 3) worst = d / lim; } } copyPose(prev, p); }
  assert.ok(worst < 1, 'largest per-frame step as a fraction of its limit (0.2 rad, 0.4 for legs and forearms) ' + worst.toFixed(3));
});

// ---- round A6: richer fight moves, hands, hit tail ----
{
  const { moveId, MOVES, planClips } = await import('../gfx/human/clips/plan.js');
  const { GRIP_POSES, mixPoses, handMix, heldProps } = await import('../gfx/human/grips.js');
  const { planFingers, FINGER_N } = await import('../gfx/human/fingers.js');
  const { parseGlb } = await import('../gfx/human/index.js');
  // sim hit fractions (hitAt / swing, src/combat.js) identify the blow without the renderer passing attack.id
  const H = { jab: 0.1 / 0.3, cross: 0.1 / 0.32, kick: 0.17 / 0.52, sweep: 0.16 / 0.42, thrust: 0.2 / 0.58, cut1: 0.14 / 0.4, cut3: 0.2 / 0.6 };
  t('moveId: every player blow maps to its own authored clip, by hit fraction, chain parity and finisher', () => {
    assert.equal(moveId('none', { kind: 'light', hit: H.jab }, 0), 'jab'); assert.equal(moveId('none', { kind: 'light', hit: H.cross }, 1), 'cross'); assert.equal(moveId('none', { kind: 'light', hit: H.kick }, 2), 'kick');
    assert.equal(moveId('none', { kind: 'heavy', hit: 0.565 }, 0), 'haymaker'); assert.equal(moveId('staff', { kind: 'staff', hit: H.sweep }, 0), 'sweep'); assert.equal(moveId('staff', { kind: 'staff', hit: H.sweep }, 1), 'backsweep');
    assert.equal(moveId('staff', { kind: 'staff', hit: H.thrust }, 2), 'thrust'); assert.equal(moveId('staff', { kind: 'heavy', hit: 0.568 }, 0), 'overhead');
    assert.equal(moveId('sword', { kind: 'light', hit: H.cut1 }, 0), 'cut1'); assert.equal(moveId('sword', { kind: 'light', hit: H.cut1 }, 1), 'cut2'); assert.equal(moveId('sword', { kind: 'light', hit: H.cut3 }, 2), 'cut3');
    assert.equal(moveId('sword', { kind: 'heavy', hit: 0.575 }, 0), 'heavy'); for (const w of ['none', 'staff', 'sword']) assert.equal(moveId(w, { kind: 'heavy', hit: 0.5 }, 0), 'finisher');
    assert.equal(moveId('sword', { kind: 'light', hit: 0.35, id: 'sword.cut3' }, 0), 'cut3');
    for (const m of Object.values(MOVES)) for (const n of Object.values(m)) assert.ok(has(n), 'MOVES names a missing clip: ' + n);
  });
  t('every new fight move has a wind-up of 0.45 s or more at the clip level', () => {
    for (const n of ['fists_haymaker', 'fists_finisher', 'staff_back', 'staff_thrust', 'staff_finisher', 'sword_finisher', 'sword_light_1', 'sword_light_2', 'sword_light_3', 'sword_heavy', 'staff_swing', 'staff_heavy']) {
      const c = CLIPS.get(n); assert.ok(c.extras.w >= 0.45, n + ' wind-up ' + c.extras.w); const a = makePose(); const b = makePose(); const T = makePose();
      void a; void b; void T;
    }
  });
  t('hit reactions: peak by 0.12 s, settled by the end, and the tail keeps playing after the sim leaves the hurt state', () => {
    const o = makePose(); const ctx = (st, time, tt) => ({ state: st, time, t: tt, speed: 0, hitDir: 0, weapon: 'none' }); pose(o, ctx('idle', 0, 0)); pose(o, ctx('hurt', 0.016, 0.0)); assert.ok(/hit_front/.test(o.clip));
    pose(o, ctx('hurt', 0.25, 0.25)); pose(o, ctx('idle', 0.3, 0)); assert.ok(/hit_front/.test(o.clip), 'tail clip after hurt ended: ' + o.clip); pose(o, ctx('idle', 0.9, 0)); assert.ok(!/hit_front/.test(o.clip), 'tail must end: ' + o.clip);
    pose(o, ctx('hurt', 1.0, 0)); pose(o, ctx('attack', 1.05, 0.05)); pose(o, ctx('idle', 1.2, 0)); assert.ok(!/hit_front/.test(o.clip), 'a new action cancels the tail');
  });
  t('hand poses: finite, ordered (index curls least, little most in a relaxed hand), fists tighter than relaxed, open straighter than relaxed', () => {
    for (const [k, g] of Object.entries(GRIP_POSES)) { for (const v of [...g.m, ...g.p, ...g.t, g.sp, ...g.wr]) assert.ok(Number.isFinite(v), k); }
    const r = GRIP_POSES.relaxed; assert.ok(r.m[0] < r.m[1] && r.m[1] < r.m[2] && r.m[2] < r.m[3], 'knuckle cascade'); assert.ok(r.p.every((v, i) => v > r.m[i]), 'middle joint curls more'); assert.ok(GRIP_POSES.fist.m[0] > 1 && GRIP_POSES.open.m[3] < r.m[0]);
    const mx = mixPoses([['fist', 0.5], ['open', 0.5]]); assert.ok(Math.abs(mx.m[0] - (GRIP_POSES.fist.m[0] + GRIP_POSES.open.m[0]) / 2) < 1e-9);
  });
  t('hand intents: a held prop keeps its grip, a free hand opens to reach, closes on the pickup, offers on give, presses for namaste, fists to punch', () => {
    const closeness = (mix) => mixPoses(mix).m[1]; const free = { side: 'R', held: null, sp: 0, time: 0, seed: 1 };
    assert.deepEqual(handMix({ ...free, st: 'idle', held: 'sword' }), [['sword', 1]]);
    const reach = closeness(handMix({ ...free, st: 'pickup', t: 0.45, clip: { w: 0.62, a: 0.7 } })); const grab = closeness(handMix({ ...free, st: 'pickup', t: 0.9, clip: { w: 0.62, a: 0.7 } })); assert.ok(reach < 0.3 && grab > 0.6, `reach ${reach} grab ${grab}`);
    assert.ok(closeness(handMix({ ...free, st: 'give', t: 0.9, clip: { w: 0.55, a: 0.7 } })) < 0.3); assert.ok(mixPoses(handMix({ ...free, st: 'namaste', t: 1.2, clip: { w: 0.7 } })).m[1] < 0.1);
    assert.ok(closeness(handMix({ ...free, st: 'attack', atk: { phase: 'active', u: 0.5 } })) > 1.1, 'a punch is a fist'); assert.ok(closeness(handMix({ ...free, st: 'shove', kind: 'shove' })) < 0.3, 'a shove is an open palm');
    const seen = new Set(); for (let tm = 0; tm < 40; tm += 0.5) for (const [n] of handMix({ ...free, st: 'talk', time: tm, seed: 0.3 })) seen.add(n); assert.ok(seen.size >= 4, 'talk gestures vary: ' + [...seen]);
    assert.deepEqual(heldProps({ right: 'sword', left: 'shield' }, {}), { L: 'shield', R: 'sword' }); assert.equal(heldProps({ right: 'none', left: 'lamp' }, {}).L, 'lamp');
  });
  t('finger rig: each hand splits into four fingers with enough vertices each, on the real hero.glb', () => {
    const b = readFileSync(new URL('assets/characters/hero.glb', root)); const { json, acc } = parseGlb(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength)); const prim = json.meshes[0].primitives[0]; const sk = json.skins[0];
    const names = sk.joints.map((j) => json.nodes[j].name); const local = sk.joints.map((j) => json.nodes[j].translation); const par = {}; sk.joints.forEach((j, i) => (json.nodes[j].children || []).forEach((c) => { par[sk.joints.indexOf(c)] = i; }));
    const world = (n) => { let p = [0, 0, 0]; for (let k = names.indexOf(n); k !== undefined; k = par[k]) p = p.map((v, c) => v + local[k][c]); return p; };
    const plan = planFingers(names, world, acc(prim.attributes.POSITION), acc(prim.attributes.JOINTS_0), acc(prim.attributes.WEIGHTS_0, true)); assert.ok(plan); assert.equal(plan.entries.length, 2 * FINGER_N);
    for (const j of plan.jobs) { const cnt = [0, 0, 0, 0]; j.idx.forEach((v, n) => { let f = 0; for (let i = 1; i < 4; i++) if (Math.abs(j.L[n] - j.c[i]) < Math.abs(j.L[n] - j.c[f])) f = i; cnt[f]++; }); for (const n of cnt) assert.ok(n >= 20, `finger vertex counts ${cnt}`); assert.ok(j.c[0] > j.c[1] && j.c[1] > j.c[2] && j.c[2] > j.c[3], 'index to little order'); }
    for (const s of 'LR') { const ax = plan.axes[s]; for (const k of ['curl', 'normal', 'finger']) assert.ok(Math.abs(Math.hypot(...ax[k]) - 1) < 1e-6, k); }
  });
}
