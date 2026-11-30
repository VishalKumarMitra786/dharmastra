// Citizens: the people of a bazaar, and the band that may follow the player. Pure rules, no DOM. Data: data/npcs/bazaar.json. Contract: docs/review/citizen-hooks.md.
//  - Every citizen has a role, a personality, a mood, trust toward the player (-5..10) and one small need. Actions (greet, talk, ask, trade, help, give, take, recruit) change trust
//    and the player's Dharma standing (-6..+6, the Lamp) and the citizen shows it: mood, a spoken line, turning away, running off.
//  - Up to four companions follow in formation, fight beside the player with combat v2 rules (telegraphed blows, never more than MAX_ATTACKERS of them swinging at once,
//    WINDUP_GAP between wind-ups), fetch, guard, distract guards, can be knocked down, flee when scared. Nothing ever hurts by contact: only a telegraphed blow's sector does.
//  - Deterministic: citizens use their own seeded stream (sim.crng), never sim.rng, so a level without citizens plays exactly as before.
import { resolveWalls } from './world.js';
import { MAX_ATTACKERS, MIN_WINDUP, WINDUP_GAP, applyHit, inSector, lineClear, attackClear } from './combat.js';
import { circleHitsRect } from './abilities.js';

export const CIT = {
  radius: 13, talkRange: 84, greetRange: 130, barkRange: 190, fearRange: 230, maxCrew: 4,
  walk: 38, flee: 135, follow: 175, catchup: 560, trustMin: -5, trustMax: 10, disliked: -2, freeAt: 5, wage: 3, greetEvery: 90, warmFor: 120,
  downTime: 2.2, fearTime: 3.5, engage: 170, guardEngage: 130, holdEngage: 80, recoverEvery: 180, barkGap: 4, healEvery: 20,
  ally: { windup: 0.6, active: 0.14, recover: 1.0, reach: 40, halfArc: 0.9, start: 34, stagger: 0.3, knock: 14 },
};
export const TIERS = [
  { min: 5, name: 'Radiant', buy: 0.85 }, { min: 3, name: 'Bright', buy: 0.9 }, { min: 0, name: 'Steady', buy: 1 }, { min: -3, name: 'Dim', buy: 1.15 }, { min: -6, name: 'Shadowed', buy: 1.3 },
];
export const tierOf = (v) => TIERS.find((t) => v >= t.min) || TIERS[TIERS.length - 1];
export const COMMANDS = ['follow', 'hold', 'attack', 'fetch', 'guard', 'distract'];
const PROTECTED = new Set(['child', 'elder', 'priest']);

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const angleDiff = (from, to) => { const tau = Math.PI * 2; let d = (to - from) % tau; if (d > Math.PI) d -= tau; if (d < -Math.PI) d += tau; return d; };
const turn = (c, ang, rate, dt) => { c.angle += clamp(angleDiff(c.angle, ang), -rate * dt, rate * dt); };

// ---------------------------------------------------------------- setup
export function initCitizens(sim, data, rng) {
  const world = sim.world; sim.npcData = data; sim.crng = rng; sim.citEvents = []; sim.citizens = []; sim.dharma = 0; sim.dharmaT = 0; sim.talkId = null; sim.lastBark = -9; sim.lastCWindup = -9;
  sim.pack = { coins: data.start?.coins ?? 8, items: {} };
  sim.crew = { max: CIT.maxCrew, order: [], command: 'follow', target: null, heading: 0, guard: null, ensure: null };
  for (const d of world.citizenDefs || []) {
    const n = data.npcs?.[d.npc]; if (!n) continue;
    const P = data.personalities?.[n.personality] || { trust: 2, brave: 0.4 };
    const hp = n.fight?.hp ?? 3;
    sim.citizens.push({
      id: d.id, npc: d.npc, name: n.name, role: n.role, personality: n.personality, look: n.look, label: n.label, year: n.year, x: d.x, y: d.y, angle: d.angle || 0, homeX: d.x, homeY: d.y,
      radius: CIT.radius, trust: P.trust, brave: P.brave, joins: !!n.joins, fight: n.fight || null, trustNeed: n.trustNeed ?? 3, goods: n.goods || [], need: n.need || null, needMet: false,
      stock: n.stock ? { ...n.stock } : null, state: 'idle', stateT: 0, speed: 0, hp, maxHp: hp, crew: false, fear: 0, warmT: 0, refuseT: 0, downT: 0, sayT: 0, said: '', greetT: 0, greetAt: -999,
      talked: false, asked: 0, gave: false, grudge: false, greeted: false, barkCd: 2 + sim.crng() * 4, wanderT: sim.crng() * 3, wx: d.x, wy: d.y, idx: {}, atk: null, cd: 0, job: null, hold: null,
      path: null, pathT: 0, healT: 0, carry: null, distractId: null, noted: false,
    });
  }
  return sim.citizens;
}

const byId = (sim, id) => sim.citizens?.find((c) => c.id === id) || null;
const U = (sim, k) => sim.npcData?.ui?.[k] ?? '';
const fill = (s, o) => String(s).replace(/\{(\w+)\}/g, (_, k) => (o[k] ?? `{${k}}`));
export const itemName = (sim, id) => sim.npcData?.items?.[id]?.name || id;
export const roleName = (sim, c) => sim.npcData?.roles?.[c.role] || c.role;
const addEvent = (sim, e) => { sim.citEvents.push(e); };

export function addTrust(c, n) { c.trust = clamp(c.trust + n, CIT.trustMin, CIT.trustMax); }
export function addDharma(sim, n, why) {
  const before = sim.dharma; sim.dharma = clamp(sim.dharma + n, -6, 6);
  if (sim.dharma !== before) addEvent(sim, { type: 'dharma', value: sim.dharma, delta: sim.dharma - before, why, tier: tierOf(sim.dharma).name });
}
export function moodOf(c) { return c.fear > 0 ? 'scared' : c.grudge ? 'angry' : c.trust <= 0 ? 'wary' : c.trust >= 4 || c.warmT > 0 ? 'warm' : 'calm'; }
export const disliked = (sim, c) => c.grudge || c.trust <= CIT.disliked || (sim.dharma <= -4 && c.trust < 3);
export const price = (sim, base) => Math.max(1, Math.round(base * tierOf(sim.dharma).buy));

const linesOf = (sim, c) => sim.npcData.npcs[c.npc].lines;
// A citizen speaks one line of `key`: lines cycle in order so nobody repeats until all are used.
function say(sim, c, key) {
  const v = linesOf(sim, c)[key];
  const list = Array.isArray(v) ? v : v ? [v] : [];
  if (!list.length) return '';
  const k = `i_${key}`; const i = (c.idx[k] || 0) % list.length; c.idx[k] = i + 1;
  const text = fill(list[i], { name: sim.playerName || 'traveller' });
  c.said = text; c.sayT = 3.5;
  addEvent(sim, { type: 'citizen-say', id: c.id, speaker: c.name, text, key, x: c.x, y: c.y });
  return text;
}
const crewList = (sim) => sim.crew.order.map((id) => byId(sim, id)).filter(Boolean);

// ---------------------------------------------------------------- the menu and the actions (called between ticks, so the world is paused while the sheet is open)
export function nearestCitizen(sim, range = CIT.talkRange, withCrew = false) {
  if (!sim.citizens?.length) return null;
  const p = sim.chariot; let best = null; let bd = range;
  for (const c of sim.citizens) {
    if (c.state === 'down' || c.fear > 0 || (c.crew && !withCrew)) continue;
    const d = dist(c, p); if (d <= bd && lineClear(sim.world, p.x, p.y, c.x, c.y)) { best = c; bd = d; }
  }
  return best;
}
export function citizenPrompt(sim) {
  if (!sim.citizens?.length || sim.talkId || sim.status !== 'playing') return null;
  const c = nearestCitizen(sim); if (!c) return null;
  return { id: c.id, text: fill(U(sim, 'prompt'), { who: c.name }) };
}

// Choices for a page: 'root', 'trade' or 'give'. Only choices that apply are listed (never a greyed one); every label is short.
export function menuFor(sim, id, page = 'root') {
  const c = byId(sim, id); if (!c) return null;
  const head = { id: c.id, name: c.name, role: roleName(sim, c), mood: moodOf(c), trust: c.trust, crew: c.crew, said: c.said, coins: sim.pack.coins, page };
  if (c.fear > 0 || c.state === 'down') return { ...head, choices: [], line: fill(U(sim, 'scared'), { who: c.name }) };
  const ch = []; const add = (verb, label, arg, aria) => ch.push({ verb, label, arg: arg ?? null, aria: aria || `${label}, ${c.name}` });
  if (page === 'trade') {
    for (const g of c.goods) add('buy', `${itemName(sim, g.id)} ${price(sim, g.price)}c`, g.id, `Buy ${itemName(sim, g.id)} for ${price(sim, g.price)} coins`);
    add('back', U(sim, 'back'), null, 'Back'); return { ...head, choices: ch };
  }
  if (page === 'give') {
    for (const [it, n] of Object.entries(sim.pack.items)) if (n > 0) add('give', `${itemName(sim, it)} x${n}`, it, `Give ${itemName(sim, it)} to ${c.name}`);
    add('back', U(sim, 'back'), null, 'Back'); return { ...head, choices: ch };
  }
  const bad = disliked(sim, c); const haveItems = Object.values(sim.pack.items).some((n) => n > 0);
  add('greet', U(sim, 'greet'), null, `Greet ${c.name} with namaste`);
  if (!bad) {
    add('talk', U(sim, 'talk'));
    if (c.trust >= 0 && (c.asked < 1 || (c.asked < 2 && moodOf(c) === 'warm'))) add('ask', U(sim, 'ask'));
    if (c.goods.length) add('trade', U(sim, 'trade'));
    if (!c.needMet && c.need) add('help', U(sim, 'help'), null, `Help ${c.name}: needs ${itemName(sim, c.need)}`);
    if ((c.stock && c.stock.n > 0) || (c.goods.length && !PROTECTED.has(c.role))) add('take', U(sim, 'take'));
  }
  if (haveItems) add('give', U(sim, 'give'));
  if (c.crew) add('dismiss', U(sim, 'dismiss'));
  else if (c.joins && !bad) add('recruit', U(sim, 'recruit'), null, `Ask ${c.name} to join you`);
  return { ...head, choices: ch };
}

const result = (sim, c, ok, text, extra = {}) => ({ ok, line: text || '', speaker: c?.name || '', ...extra });
function handOver(sim, c, item) {
  sim.pack.items[item] -= 1;
  if (c.need === item && !c.needMet) { c.needMet = true; addTrust(c, 2); addDharma(sim, 1, 'help'); c.gave = true; addEvent(sim, { type: 'citizen-help', id: c.id, item, x: c.x, y: c.y }); return say(sim, c, 'helped'); }
  addEvent(sim, { type: 'citizen-give', id: c.id, item, x: c.x, y: c.y });
  if (!c.gave) { c.gave = true; addTrust(c, 1); addDharma(sim, 1, 'gift'); }
  return say(sim, c, 'thanks');
}

// verb: greet, talk, ask, trade, buy, help, give, take, recruit, dismiss, back. Returns {ok, line, speaker, page?}. Events go to sim.citEvents (flushed by step or flushEvents).
export function act(sim, id, verb, arg = null) {
  const c = byId(sim, id); if (!c) return { ok: false, line: '', speaker: '' };
  if (c.fear > 0 || c.state === 'down') return result(sim, c, false, fill(U(sim, 'scared'), { who: c.name }));
  const bad = disliked(sim, c);
  const refuse = () => { c.refuseT = 2.5; addEvent(sim, { type: 'citizen-refuse', id: c.id, x: c.x, y: c.y }); return result(sim, c, false, say(sim, c, bad && c.grudge ? 'cold' : 'refuse')); };
  c.faceT = 3;
  switch (verb) {
    case 'back': return result(sim, c, true, '', { page: 'root' });
    case 'greet': {
      const fresh = sim.clock - c.greetAt >= CIT.greetEvery; c.greetAt = sim.clock; c.greetT = 1.6; c.warmT = CIT.warmFor;
      addEvent(sim, { type: 'citizen-greet', id: c.id, x: c.x, y: c.y });
      if (bad) return result(sim, c, true, say(sim, c, 'cold'));
      if (fresh) addTrust(c, 1);
      return result(sim, c, true, say(sim, c, 'greet'));
    }
    case 'talk': { if (bad) return refuse(); if (!c.talked) { c.talked = true; addTrust(c, 1); } return result(sim, c, true, say(sim, c, 'talk')); }
    case 'ask': { if (bad || c.trust < 0) return refuse(); const first = c.asked === 0; c.asked += 1; return result(sim, c, true, say(sim, c, first ? 'ask' : 'ask2')); }
    case 'trade': { if (bad || !c.goods.length) return refuse(); return result(sim, c, true, '', { page: 'trade' }); }
    case 'buy': {
      const g = c.goods.find((x) => x.id === arg); if (bad || !g) return refuse();
      const p = price(sim, g.price);
      if (sim.pack.coins < p) return result(sim, c, false, say(sim, c, 'poor') || U(sim, 'poor'), { page: 'trade' });
      sim.pack.coins -= p; sim.pack.items[g.id] = (sim.pack.items[g.id] || 0) + 1;
      addEvent(sim, { type: 'citizen-trade', id: c.id, item: g.id, price: p, x: c.x, y: c.y });
      return result(sim, c, true, fill(U(sim, 'bought'), { item: itemName(sim, g.id).toLowerCase() }), { page: 'trade' });
    }
    case 'help': {
      if (bad) return refuse(); if (c.needMet) return result(sim, c, true, say(sim, c, 'thanks'));
      if ((sim.pack.items[c.need] || 0) > 0) return result(sim, c, true, handOver(sim, c, c.need));
      addEvent(sim, { type: 'citizen-need', id: c.id, item: c.need, x: c.x, y: c.y });
      return result(sim, c, true, say(sim, c, 'need'));
    }
    case 'give': {
      if (!arg) { if (!Object.values(sim.pack.items).some((n) => n > 0)) return result(sim, c, false, U(sim, 'noitems')); return result(sim, c, true, '', { page: 'give' }); }
      if ((sim.pack.items[arg] || 0) <= 0) return result(sim, c, false, U(sim, 'noitems'));
      if (bad) { // a gift mends a quarrel: the anger ends, the trust starts again from nothing
        sim.pack.items[arg] -= 1; c.grudge = false; c.trust = Math.max(c.trust, 0); addEvent(sim, { type: 'citizen-give', id: c.id, item: arg, x: c.x, y: c.y });
        return result(sim, c, true, say(sim, c, 'forgive'));
      }
      return result(sim, c, true, handOver(sim, c, arg), { page: 'root' });
    }
    case 'take': {
      if (c.stock && c.stock.n > 0 && c.trust >= 2 && !bad) { // offered freely
        c.stock.n -= 1; sim.pack.items[c.stock.item] = (sim.pack.items[c.stock.item] || 0) + 1; addEvent(sim, { type: 'citizen-take', id: c.id, item: c.stock.item, theft: false, x: c.x, y: c.y });
        return result(sim, c, true, say(sim, c, 'offer'));
      }
      if (PROTECTED.has(c.role) || !c.goods.length) return result(sim, c, false, say(sim, c, PROTECTED.has(c.role) ? 'theft' : 'nothing')); // respect: nothing is taken from a child, an elder or a priest
      const g = c.goods[0]; sim.pack.items[g.id] = (sim.pack.items[g.id] || 0) + 1; // taking without leave is theft: seen, so it costs standing and the owner's trust
      addTrust(c, -3); c.grudge = true; c.refuseT = 3; addDharma(sim, -3, 'theft');
      for (const o of sim.citizens) if (o !== c && o.state !== 'down' && dist(o, c) < 220 && lineClear(sim.world, o.x, o.y, c.x, c.y)) { addTrust(o, -1); o.warmT = 0; }
      addEvent(sim, { type: 'citizen-take', id: c.id, item: g.id, theft: true, x: c.x, y: c.y });
      return result(sim, c, true, say(sim, c, 'theft'));
    }
    case 'recruit': {
      if (!c.joins) return result(sim, c, false, say(sim, c, 'nojoin'));
      if (c.crew) return result(sim, c, true, say(sim, c, 'join'));
      if (bad) return refuse();
      if (sim.crew.order.length >= sim.crew.max) return result(sim, c, false, U(sim, 'full'));
      if (c.trust >= CIT.freeAt) addTrust(c, -1); // goodwill spent
      else if (c.trust >= c.trustNeed) { // a small favour instead: a day's wage
        if (sim.pack.coins < CIT.wage) return result(sim, c, false, say(sim, c, 'wage'));
        sim.pack.coins -= CIT.wage;
      } else return result(sim, c, false, say(sim, c, 'unsure'));
      joinCrew(sim, c); return result(sim, c, true, say(sim, c, 'join'), { joined: true });
    }
    case 'dismiss': { if (!c.crew) return result(sim, c, false, ''); leaveCrew(sim, c, 'sent'); return result(sim, c, true, say(sim, c, 'leave')); }
    default: return result(sim, c, false, '');
  }
}

function joinCrew(sim, c) {
  c.crew = true; c.state = 'follow'; c.stateT = 0; c.job = null; c.atk = null; c.hold = { x: c.x, y: c.y }; sim.crew.order.push(c.id);
  addEvent(sim, { type: 'ally-join', id: c.id, name: c.name, n: sim.crew.order.length, x: c.x, y: c.y });
}
function leaveCrew(sim, c, reason) {
  c.crew = false; c.atk = null; c.job = null; c.state = 'idle'; c.stateT = 0; c.homeX = c.x; c.homeY = c.y; c.wx = c.x; c.wy = c.y;
  if (c.carry) { const pr = sim.props.find((q) => q.id === c.carry); if (pr) pr.carrier = null; c.carry = null; }
  sim.crew.order = sim.crew.order.filter((i) => i !== c.id);
  if (reason === 'hurt') { c.hp = Math.max(1, Math.ceil(c.maxHp / 2)); c.state = 'down'; c.downT = CIT.downTime * 1.5; }
  addEvent(sim, { type: 'ally-leave', id: c.id, name: c.name, reason, n: sim.crew.order.length, x: c.x, y: c.y });
}

// A command for the whole band. verb: follow, hold, attack, fetch, guard, distract, release. Returns {ok, line}.
export function command(sim, verb, arg = null) {
  const crew = crewList(sim); const C = sim.crew; const p = sim.chariot;
  if (!crew.length) return { ok: false, line: U(sim, 'nobody') };
  if (verb === 'release') { for (const c of crew) leaveCrew(sim, c, 'sent'); C.command = 'follow'; return { ok: true, line: U(sim, 'cmd_release') }; }
  if (!COMMANDS.includes(verb)) return { ok: false, line: '' };
  if (verb === 'attack') {
    let t = arg ? sim.enemies.find((e) => e.id === arg && e.state !== 'down') : null;
    if (!t) { let bd = 420; for (const e of sim.enemies) { if (e.state === 'down' || e.kind === 'sparrer') continue; const d = dist(e, p); if (d < bd) { bd = d; t = e; } } }
    if (!t) return { ok: false, line: U(sim, 'noTarget') };
    C.target = t.id;
  }
  if (verb === 'guard') C.guard = { x: p.x, y: p.y };
  if (verb === 'hold') for (const c of crew) c.hold = { x: c.x, y: c.y };
  if (verb === 'fetch' || verb === 'distract') for (const c of crew) { c.job = null; c.distractId = null; }
  C.command = verb;
  addEvent(sim, { type: 'crew-command', verb, n: crew.length, target: C.target, x: p.x, y: p.y });
  return { ok: true, line: U(sim, `cmd_${verb}`) };
}

// Events queued by act() or command() while the world was paused: drain them so the HUD and the renderers see them in order.
export function drainCitizenEvents(sim) { return sim.citEvents ? sim.citEvents.splice(0) : []; }

// ---------------------------------------------------------------- movement
function citNav(sim) { // open tiles for citizens: low walls and beams can be crossed (they hop or duck), ledges and pits and solid tiles cannot
  if (sim.citNav) return sim.citNav;
  const w = sim.world; const ts = w.tileSize; const ok = [];
  for (let r = 0; r < w.rows; r++) {
    ok.push([]);
    for (let c = 0; c < w.cols; c++) {
      let free = w.solid[r][c] === false;
      if (free) for (const o of w.obstacles) if ((o.kind === 'ledge' || o.kind === 'pit') && c * ts + 4 < o.x + o.w && c * ts + ts - 4 > o.x && r * ts + 4 < o.y + o.d && r * ts + ts - 4 > o.y) { free = false; break; }
      ok[r].push(free);
    }
  }
  sim.citNav = ok; return ok;
}
function nextPoint(sim, x, y, tx, ty) {
  const ok = citNav(sim); const ts = sim.world.tileSize; const cols = sim.world.cols;
  const sc = Math.floor(x / ts); const sr = Math.floor(y / ts); const gc = Math.floor(tx / ts); const gr = Math.floor(ty / ts);
  if (sc === gc && sr === gr) return { x: tx, y: ty };
  const prev = new Map([[sr * cols + sc, -1]]); const q = [[sc, sr]];
  for (let h = 0; h < q.length; h++) {
    const [c, r] = q[h]; if (c === gc && r === gr) break;
    for (const [dc, dr] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const nc = c + dc; const nr = r + dr; const k = nr * cols + nc; if (prev.has(k) || !ok[nr]?.[nc]) continue; prev.set(k, r * cols + c); q.push([nc, nr]); }
  }
  let k = gr * cols + gc; if (!prev.has(k)) return null;
  let steps = 0; while (prev.get(k) !== -1 && prev.get(prev.get(k)) !== -1 && steps++ < 400) k = prev.get(k);
  if (prev.get(k) === -1) return { x: tx, y: ty };
  return { x: (k % cols + 0.5) * ts, y: (Math.floor(k / cols) + 0.5) * ts };
}
// Walks toward a point, straight when the line is clear of walls, round corners by tile path when not. Returns the distance left.
function moveTo(sim, c, dt, tx, ty, speed, face = true) {
  let gx = tx; let gy = ty;
  if (!lineClear(sim.world, c.x, c.y, tx, ty)) {
    c.pathT -= dt;
    if (c.pathT <= 0 || !c.path || dist(c, c.path) < 8) { const n = nextPoint(sim, c.x, c.y, tx, ty); c.pathT = 0.35; c.path = n; }
    if (c.path) { gx = c.path.x; gy = c.path.y; }
  } else c.path = null;
  const dx = gx - c.x; const dy = gy - c.y; const d = Math.hypot(dx, dy);
  if (d < 1e-6) { c.speed = 0; return Math.hypot(tx - c.x, ty - c.y); }
  let ang = Math.atan2(dy, dx); // steer round the player and other people standing in the way
  for (const o of sim.citizens === undefined ? [] : [sim.chariot, ...sim.citizens]) {
    if (o === c || o.state === 'down') continue;
    const ox = o.x - c.x; const oy = o.y - c.y; const od = Math.hypot(ox, oy); if (od > 70 || od < 1 || od > d) continue;
    const rel = angleDiff(ang, Math.atan2(oy, ox)); if (Math.abs(rel) < 0.9) ang += (rel > 0 ? -1 : 1) * (1.0 - Math.abs(rel));
  }
  const s = Math.min(d, speed * dt); c.x += Math.cos(ang) * s; c.y += Math.sin(ang) * s; c.speed = s / dt;
  if (face) turn(c, ang, 10, dt);
  return Math.hypot(tx - c.x, ty - c.y);
}
function settle(sim, c) { // never inside the player, another citizen, an enemy or a wall
  const p = sim.chariot;
  const push = (o, min) => { const dx = c.x - o.x; const dy = c.y - o.y; const d = Math.hypot(dx, dy); if (d < min) { if (d < 0.01) { c.x += min; return; } const k = (min - d) / 2; c.x += (dx / d) * k * 1.6; c.y += (dy / d) * k * 1.6; } };
  push(p, p.radius + c.radius + 4);
  for (const o of sim.citizens) if (o !== c && o.state !== 'down') push(o, (c.radius + o.radius) * 0.95);
  for (const e of sim.enemies) if (e.state !== 'down') push(e, (c.radius + e.radius) * 0.95);
  resolveWalls(sim.world, c);
  for (const o of sim.world.obstacles) if ((o.kind === 'ledge' || o.kind === 'pit') && circleHitsRect(c.x, c.y, c.radius, o)) {
    const qx = clamp(c.x, o.x, o.x + o.w); const qy = clamp(c.y, o.y, o.y + o.d); let dx = c.x - qx; let dy = c.y - qy; const d = Math.hypot(dx, dy);
    if (d === 0) { dx = 0; dy = -1; } else { dx /= d; dy /= d; } c.x += dx * (c.radius - d); c.y += dy * (c.radius - d);
  }
}

// ---------------------------------------------------------------- the band
const isThreat = (e) => e.state !== 'down' && e.kind !== 'sparrer' && (e.atk || e.state === 'chase' || e.state === 'circle' || e.state === 'attack');
const hostile = (e) => e.state !== 'down' && e.kind !== 'sparrer' && e.aware && e.state !== 'patrol';
const allyAttackers = (sim) => sim.citizens.reduce((n, c) => n + (c.atk ? 1 : 0), 0);

function slotPos(sim, i, n) {
  const p = sim.chariot; const h = sim.crew.heading + Math.PI;
  const off = [-0.55, 0.55, -1.0, 1.0][i % 4]; const ring = i < 2 ? 58 : 88;
  let x = p.x + Math.cos(h + off) * ring; let y = p.y + Math.sin(h + off) * ring;
  if (!lineClear(sim.world, p.x, p.y, x, y)) { x = p.x + Math.cos(h) * 30; y = p.y + Math.sin(h) * 30; } // a wall behind: stand close instead
  return { x, y };
}
function guardPos(sim, i, n) { const g = sim.crew.guard || sim.chariot; const a = (i / Math.max(1, n)) * Math.PI * 2 + 0.6; return { x: g.x + Math.cos(a) * 46, y: g.y + Math.sin(a) * 46 }; }

function pickTarget(sim, c, cx, cy, radius) {
  let best = null; let bs = Infinity;
  for (const e of sim.enemies) {
    if (!hostile(e) || Math.hypot(e.x - cx, e.y - cy) > radius) continue;
    const taken = sim.citizens.reduce((n, o) => n + (o !== c && o.crew && o.target === e.id ? 1 : 0), 0);
    const s = dist(e, c) + taken * 40; if (s < bs || (s === bs && best && e.id < best.id)) { bs = s; best = e; }
  }
  return best;
}

function sidestep(sim, c, dt) { // a telegraphed blow is coming at this spot: step out of its sector
  for (const e of sim.enemies) {
    const a = e.atk; if (!a || e.state === 'down' || (a.phase !== 'windup' && a.phase !== 'active')) continue;
    if (!inSector(e.x, e.y, a.angle, a.def.reach + 16, a.def.halfArc + 0.2, c.x, c.y, c.radius)) continue;
    const side = angleDiff(a.angle, Math.atan2(c.y - e.y, c.x - e.x)) >= 0 ? 1 : -1; const away = a.angle + side * Math.PI / 2;
    c.x += Math.cos(away) * 175 * dt; c.y += Math.sin(away) * 175 * dt; c.speed = 175; c.dodgeT = 0.3; return true;
  }
  return false;
}

function stepAlly(sim, c, dt, events) {
  const R = CIT.ally; const t = sim.enemies.find((e) => e.id === c.target && e.state !== 'down');
  const a = c.atk;
  if (a.phase === 'windup') {
    a.t += dt; if (t && a.t < a.windup * 0.6) a.angle += clamp(angleDiff(a.angle, Math.atan2(t.y - c.y, t.x - c.x)), -4 * dt, 4 * dt);
    c.angle = a.angle;
    if (a.t >= a.windup) { a.phase = 'active'; a.t = 0; a.hit = false; events.push({ type: 'ally-swing', id: c.id, x: c.x, y: c.y }); }
  } else if (a.phase === 'active') {
    a.t += dt;
    if (!a.hit) {
      for (const e of sim.enemies) {
        if (e.state === 'down' || e.kind === 'sparrer' || !inSector(c.x, c.y, a.angle, R.reach, R.halfArc, e.x, e.y, e.radius) || !attackClear(sim.world, c.x, c.y, e.x, e.y)) continue;
        a.hit = true; const hs = sim.hitstop; const sl = sim.slow.left; const ss = sim.slow.scale; const evs = [];
        applyHit(sim, e, { damage: c.fight.damage, stagger: R.stagger, knock: R.knock, via: 'ally' }, a.angle, evs);
        sim.hitstop = hs; sim.slow.left = sl; sim.slow.scale = ss; // a companion's blow never freezes the world
        for (const ev of evs) events.push(ev.type === 'hit-enemy' ? { ...ev, type: 'ally-hit', by: c.id } : ev);
        break;
      }
    }
    if (a.t >= R.active) { if (!a.hit) events.push({ type: 'ally-whiff', id: c.id, x: c.x, y: c.y }); a.phase = 'recover'; a.t = 0; }
  } else { a.t += dt; if (a.t >= R.recover) { c.atk = null; c.cd = 0.5; } }
}

function runAttack(sim, c, dt, events) { stepAlly(sim, c, dt, events); c.speed = 0; c.state = c.atk ? (c.atk.phase === 'windup' ? 'windup' : c.atk.phase) : 'fight'; }

// Walk to the target and swing. Returns true while engaged.
function fight(sim, c, dt, e, events) {
  const R = CIT.ally; c.target = e.id;
  if (c.atk) { runAttack(sim, c, dt, events); return true; }
  const d = dist(c, e); const bearing = Math.atan2(e.y - c.y, e.x - c.x);
  if (d > R.start - 4) moveTo(sim, c, dt, e.x, e.y, c.fight.speed); else { turn(c, bearing, 9, dt); c.speed = 0; }
  const ready = c.cd <= 0 && d <= R.start + 6 && Math.abs(angleDiff(c.angle, bearing)) < 0.6 && attackClear(sim.world, c.x, c.y, e.x, e.y)
    && allyAttackers(sim) < MAX_ATTACKERS && sim.clock - sim.lastCWindup >= WINDUP_GAP;
  if (ready) {
    const windup = Math.max(MIN_WINDUP, R.windup); c.atk = { phase: 'windup', t: 0, windup, angle: bearing, hit: false }; sim.lastCWindup = sim.clock;
    events.push({ type: 'ally-windup', id: c.id, x: c.x, y: c.y, dur: windup });
  }
  return true;
}

function crewStep(sim, c, i, n, dt, events) {
  const p = sim.chariot; const C = sim.crew; const cmd = C.command; const fighter = !!c.fight;
  c.target = null;
  if (c.atk) { runAttack(sim, c, dt, events); return; }
  if (sidestep(sim, c, dt)) { c.state = 'dodge'; return; }
  const far = dist(c, p) > CIT.catchup && cmd !== 'hold' && cmd !== 'guard'; // a held or guarding companion stays where it was told
  if (far) { const s = slotPos(sim, i, n); c.x = s.x; c.y = s.y; c.path = null; events.push({ type: 'ally-catchup', id: c.id, x: c.x, y: c.y }); }
  const slot = cmd === 'guard' ? guardPos(sim, i, n) : cmd === 'hold' ? c.hold : slotPos(sim, i, n);
  const goSlot = () => {
    const d = dist(c, slot); const sp = clamp(30 + d * 3, 0, CIT.follow);
    if (d > 7) { moveTo(sim, c, dt, slot.x, slot.y, sp); c.state = cmd === 'hold' ? 'hold' : cmd === 'guard' ? 'guard' : 'follow'; }
    else { c.speed = 0; c.state = cmd === 'hold' ? 'hold' : cmd === 'guard' ? 'guard' : 'follow'; if (cmd === 'follow' || cmd === 'guard') turn(c, Math.atan2(p.y - c.y, p.x - c.x) + (cmd === 'guard' ? Math.PI : 0), 3, dt); }
  };
  // fighters engage: an ordered target first, else whoever is hunting nearby (never an enemy that has not noticed anyone: a band does not break a quiet approach)
  if (fighter && cmd === 'attack') {
    const t = sim.enemies.find((e) => e.id === C.target && e.state !== 'down');
    if (t) { c.state = 'fight'; fight(sim, c, dt, t, events); return; }
    if (i === 0) { C.command = 'follow'; C.target = null; events.push({ type: 'crew-clear', x: p.x, y: p.y }); }
  }
  if (fighter && cmd !== 'fetch' && cmd !== 'distract') {
    const [cx, cy, r] = cmd === 'guard' ? [(C.guard || p).x, (C.guard || p).y, CIT.guardEngage] : cmd === 'hold' ? [c.x, c.y, CIT.holdEngage] : [p.x, p.y, CIT.engage];
    const t = pickTarget(sim, c, cx, cy, r);
    if (t) { c.state = 'fight'; fight(sim, c, dt, t, events); return; }
  }
  if (cmd === 'fetch') { fetchStep(sim, c, dt, events, i, n); return; }
  if (cmd === 'distract') { distractStep(sim, c, dt, events, i); return; }
  goSlot();
}

function fetchStep(sim, c, dt, events, i, n) {
  const p = sim.chariot;
  if (!c.job) {
    const claimed = new Set(sim.citizens.filter((o) => o !== c && o.job).map((o) => `${o.job.kind}:${o.job.id}`));
    let best = null; let bd = Infinity;
    for (const k of sim.pickups) if (k.kind === 'sack' && !k.taken && !claimed.has(`pickup:${k.id}`) && dist(k, p) < 700) { const d = dist(k, c); if (d < bd) { bd = d; best = { kind: 'pickup', id: k.id }; } }
    if (!best) for (const q of sim.props) if (q.state === 'idle' && !q.carrier && !claimed.has(`prop:${q.id}`) && dist(q, p) < 450 && dist(q, p) > 70) { const d = dist(q, c); if (d < bd) { bd = d; best = { kind: 'prop', id: q.id }; } }
    if (!best) { c.state = 'follow'; if (!sim.citizens.some((o) => o.crew && o.job)) { sim.crew.command = 'follow'; events.push({ type: 'crew-idle', x: p.x, y: p.y }); } return; }
    c.job = { ...best, phase: 'go' };
  }
  const j = c.job; c.state = 'fetch';
  if (j.phase === 'go') {
    const tgt = j.kind === 'pickup' ? sim.pickups.find((k) => k.id === j.id) : sim.props.find((q) => q.id === j.id);
    if (!tgt || tgt.taken || (j.kind === 'prop' && (tgt.state !== 'idle' || tgt.carrier))) { c.job = null; return; }
    if (moveTo(sim, c, dt, tgt.x, tgt.y, CIT.follow) < 20) {
      if (j.kind === 'pickup') { tgt.taken = true; events.push({ type: 'pickup', id: tgt.id, kind: tgt.kind, x: tgt.x, y: tgt.y, by: c.id }); events.push({ type: 'ally-fetch', id: c.id, kind: tgt.kind, x: tgt.x, y: tgt.y }); c.job = null; }
      else { tgt.carrier = c.id; c.carry = tgt.id; j.phase = 'back'; events.push({ type: 'ally-fetch', id: c.id, kind: tgt.kind, x: tgt.x, y: tgt.y }); }
    }
  } else {
    const pr = sim.props.find((q) => q.id === j.id);
    if (!pr || pr.state !== 'idle') { c.job = null; c.carry = null; return; }
    const front = { x: p.x + Math.cos(sim.crew.heading) * 46 + (i - (n - 1) / 2) * 18, y: p.y + Math.sin(sim.crew.heading) * 46 };
    const tx = lineClear(sim.world, p.x, p.y, front.x, front.y) ? front.x : p.x; const ty = lineClear(sim.world, p.x, p.y, front.x, front.y) ? front.y : p.y;
    const left = moveTo(sim, c, dt, tx, ty, CIT.follow);
    pr.x = c.x + Math.cos(c.angle) * 14; pr.y = c.y + Math.sin(c.angle) * 14;
    if (left < 16 || dist(c, p) < 62) { pr.carrier = null; pr.x = c.x + Math.cos(c.angle) * 24; pr.y = c.y + Math.sin(c.angle) * 24; c.carry = null; c.job = null; events.push({ type: 'ally-drop', id: c.id, kind: pr.kind, x: pr.x, y: pr.y }); }
  }
}

function distractStep(sim, c, dt, events, i) {
  const p = sim.chariot;
  let e = c.distractId ? sim.enemies.find((q) => q.id === c.distractId) : null;
  if (e && (e.state === 'down' || e.aware || e.state === 'chase')) { // spotted: the helper runs and the order ends
    c.fear = CIT.fearTime; c.distractId = null; events.push({ type: 'ally-spotted', id: c.id, x: c.x, y: c.y }); if (i === 0) sim.crew.command = 'follow'; return;
  }
  if (!e) {
    const taken = new Set(sim.citizens.filter((o) => o !== c && o.distractId).map((o) => o.distractId)); let bd = 520;
    for (const q of sim.enemies) if (q.state !== 'down' && !q.aware && (q.state === 'patrol' || q.state === 'alert') && q.kind !== 'sparrer' && !taken.has(q.id) && dist(q, p) < bd) { bd = dist(q, p); e = q; }
    if (!e) { c.state = 'follow'; const s = slotPos(sim, i, sim.crew.order.length); moveTo(sim, c, dt, s.x, s.y, CIT.follow); if (!sim.citizens.some((o) => o.crew && o.distractId)) { sim.crew.command = 'follow'; events.push({ type: 'crew-idle', x: p.x, y: p.y }); } return; }
    c.distractId = e.id;
  }
  const spotA = e.angle; let sx = e.x + Math.cos(spotA) * 105; let sy = e.y + Math.sin(spotA) * 105;
  if (!lineClear(sim.world, e.x, e.y, sx, sy)) { sx = e.x + Math.cos(spotA) * 70; sy = e.y + Math.sin(spotA) * 70; }
  const left = moveTo(sim, c, dt, sx, sy, CIT.follow);
  c.state = 'distract';
  if (left < 14) { c.speed = 0; turn(c, Math.atan2(e.y - c.y, e.x - c.x), 8, dt); c.waveT = (c.waveT || 0) + dt; if (!c.noted) { c.noted = true; events.push({ type: 'ally-distract', id: c.id, target: e.id, x: c.x, y: c.y }); } }
}

// A guard's gaze follows a distracting helper. Runs after the enemies have moved, so their next sight check uses the new heading.
function lookAtDistraction(sim, dt) {
  for (const c of sim.citizens) {
    if (!c.crew || c.state !== 'distract' || !c.distractId || !c.noted || (c.speed || 0) > 1) continue;
    const e = sim.enemies.find((q) => q.id === c.distractId); if (!e || e.state === 'down' || e.aware) continue;
    e.angle += clamp(angleDiff(e.angle, Math.atan2(c.y - e.y, c.x - e.x)), -2.6 * dt, 2.6 * dt);
  }
}

// ---------------------------------------------------------------- bystanders
function civilianStep(sim, c, dt, events) {
  const p = sim.chariot; const d = dist(c, p);
  if (c.refuseT > 0) { c.state = 'refuse'; c.speed = 0; turn(c, Math.atan2(c.y - p.y, c.x - p.x), 6, dt); return; }
  if (!c.greeted && sim.dharma >= 3 && d < CIT.greetRange && lineClear(sim.world, c.x, c.y, p.x, p.y)) { c.greeted = true; c.greetT = 1.6; c.warmT = CIT.warmFor; say(sim, c, 'greet'); events.push({ type: 'citizen-greet', id: c.id, first: true, x: c.x, y: c.y }); } // a bright lamp: they greet first
  if (c.barkCd <= 0 && d < CIT.barkRange && sim.clock - sim.lastBark >= CIT.barkGap && lineClear(sim.world, c.x, c.y, p.x, p.y)) {
    const m = moodOf(c); say(sim, c, m === 'warm' && linesOf(sim, c).barkWarm ? 'barkWarm' : m === 'wary' || m === 'angry' ? 'barkCold' : 'bark');
    c.barkCd = 8 + sim.crng() * 6; sim.lastBark = sim.clock; events.push({ type: 'citizen-bark', id: c.id, x: c.x, y: c.y });
  }
  if (c.faceT > 0 || d < 100) { turn(c, Math.atan2(p.y - c.y, p.x - c.x), 5, dt); }
  c.wanderT -= dt;
  if (c.wanderT <= 0) {
    const go = sim.crng() < 0.5; const ox = (sim.crng() * 2 - 1) * 60; const oy = (sim.crng() * 2 - 1) * 60; c.wanderT = 2 + sim.crng() * 3;
    if (go && lineClear(sim.world, c.homeX, c.homeY, c.homeX + ox, c.homeY + oy)) { c.wx = c.homeX + ox; c.wy = c.homeY + oy; } else { c.wx = c.x; c.wy = c.y; }
  }
  if (dist(c, { x: c.wx, y: c.wy }) > 5 && c.faceT <= 0 && d >= 100) { moveTo(sim, c, dt, c.wx, c.wy, CIT.walk); c.state = 'walk'; }
  else if (dist(c, { x: c.wx, y: c.wy }) > 5) { moveTo(sim, c, dt, c.wx, c.wy, CIT.walk, false); c.state = 'walk'; }
  else { c.speed = 0; c.state = 'idle'; }
}

function fleeStep(sim, c, dt) {
  let t = null; let bd = Infinity;
  for (const e of sim.enemies) if (isThreat(e)) { const d = dist(e, c); if (d < bd) { bd = d; t = e; } }
  if (t) { const a = Math.atan2(c.y - t.y, c.x - t.x); moveTo(sim, c, dt, c.x + Math.cos(a) * 80, c.y + Math.sin(a) * 80, CIT.flee); }
  else moveTo(sim, c, dt, c.homeX, c.homeY, CIT.flee * 0.7);
  c.state = 'flee';
}

// Blows land on whoever stands in the sector of a telegraphed attack in its active phase (once per swing): a companion is knocked down and loses a heart of courage, a bystander is knocked down and runs.
function collateral(sim, events) {
  for (const e of sim.enemies) {
    const a = e.atk; if (!a || a.phase !== 'active' || e.state === 'down' || a.def.damage <= 0 || a.def.ranged) continue;
    a.cHit = a.cHit || {};
    for (const c of sim.citizens) {
      if (c.state === 'down' || a.cHit[c.id] || !inSector(e.x, e.y, a.angle, a.def.reach, a.def.halfArc, c.x, c.y, c.radius) || !attackClear(sim.world, e.x, e.y, c.x, c.y)) continue;
      a.cHit[c.id] = true; c.atk = null; c.state = 'down'; c.downT = CIT.downTime; c.speed = 0; c.job = null;
      if (c.carry) { const pr = sim.props.find((q) => q.id === c.carry); if (pr) pr.carrier = null; c.carry = null; }
      const dir = a.angle; c.x += Math.cos(dir) * 16; c.y += Math.sin(dir) * 16;
      if (c.crew) c.hp = Math.max(0, c.hp - 1); else c.fear = CIT.fearTime;
      events.push({ type: 'ally-down', id: c.id, crew: c.crew, hp: c.hp, x: c.x, y: c.y, from: e.id, dir });
    }
  }
}

// ---------------------------------------------------------------- one tick
export function stepCitizens(sim, dt, events) {
  if (!sim.citizens?.length) return;
  events.push(...drainCitizenEvents(sim));
  const list = sim.citizens; const C = sim.crew;
  sim.dharmaT += dt;
  if (sim.dharma < 0) { if (sim.dharmaT >= CIT.recoverEvery) { sim.dharmaT = 0; addDharma(sim, 1, 'time'); events.push(...drainCitizenEvents(sim)); } } else sim.dharmaT = 0;
  const pc = sim.chariot; if (pc.speed > 15) C.heading += clamp(angleDiff(C.heading, pc.moveAngle ?? pc.angle ?? 0), -2.2 * dt, 2.2 * dt);
  for (const c of list) {
    c.stateT += dt; c.cd = Math.max(0, c.cd - dt); c.sayT = Math.max(0, c.sayT - dt); c.warmT = Math.max(0, c.warmT - dt); c.refuseT = Math.max(0, c.refuseT - dt); c.greetT = Math.max(0, c.greetT - dt);
    c.faceT = Math.max(0, (c.faceT || 0) - dt); c.barkCd = Math.max(0, c.barkCd - dt); c.dodgeT = Math.max(0, (c.dodgeT || 0) - dt);
    if (c.sayT === 0) c.said = '';
    const threat = sim.enemies.some((e) => isThreat(e) && dist(e, c) < CIT.fearRange);
    if (threat && !(c.crew && c.fight && c.hp > 1 && c.brave >= 0.5)) c.fear = Math.max(c.fear, CIT.fearTime); else c.fear = Math.max(0, c.fear - dt);
    if (c.crew && c.hp < c.maxHp && !threat) { c.healT += dt; if (c.healT >= CIT.healEvery) { c.healT = 0; c.hp += 1; } } else if (!c.crew && c.hp < c.maxHp) c.hp = c.maxHp;
    if (c.crew) { // a companion leaves when it is spent, or when it can no longer follow you
      if (c.hp <= 0 && c.state !== 'down') { leaveCrew(sim, c, 'hurt'); }
      else if (sim.dharma <= -4 && c.trust < CIT.freeAt) leaveCrew(sim, c, 'dharma');
      else if (c.trust <= CIT.disliked) leaveCrew(sim, c, 'trust');
    }
  }
  const crew = crewList(sim); const n = crew.length;
  for (const c of list) {
    if (c.state === 'down') { c.downT -= dt; c.speed = 0; if (c.downT <= 0) { c.state = c.crew ? 'follow' : 'idle'; c.stateT = 0; } }
    else if (sim.talkId === c.id) { c.state = 'talk'; c.speed = 0; turn(c, Math.atan2(pc.y - c.y, pc.x - c.x), 6, dt); }
    else if (c.fear > 0) { if (c.atk) c.atk = null; fleeStep(sim, c, dt); }
    else if (c.crew) crewStep(sim, c, crew.indexOf(c), n, dt, events);
    else { civilianStep(sim, c, dt, events); }
    settle(sim, c);
  }
  collateral(sim, events);
  lookAtDistraction(sim, dt);
  events.push(...drainCitizenEvents(sim));
}

// The sheet is open for this citizen (or null): the world is paused by the game, and this citizen turns to the player.
export function setTalk(sim, id) { sim.talkId = id || null; }

// ---------------------------------------------------------------- the frame (docs/review/citizen-hooks.md)
export function citizensFrame(sim) {
  if (!sim.citizens?.length) return { citizens: [], crew: { count: 0, max: CIT.maxCrew, command: 'follow', order: [], target: null, guard: null }, dharma: { value: 0, tier: 'Steady', min: -6, max: 6 } };
  const prompt = citizenPrompt(sim); const R = CIT.ally;
  return {
    citizens: sim.citizens.map((c) => {
      const a = c.atk; const pr = c.carry ? sim.props.find((q) => q.id === c.carry) : null;
      return {
        id: c.id, npc: c.npc, name: c.name, role: c.role, personality: c.personality, look: c.look, label: c.label, year: c.year, x: c.x, y: c.y, angle: c.angle, facing: c.angle,
        state: c.state, speed: c.speed || 0, mood: moodOf(c), trust: c.trust, companion: c.crew, slot: c.crew ? sim.crew.order.indexOf(c.id) : -1, command: c.crew ? sim.crew.command : null,
        carry: pr ? pr.kind : null, hpFrac: c.maxHp ? c.hp / c.maxHp : 1, said: c.said, saying: c.sayT > 0, greeting: c.greetT > 0 ? 1 - c.greetT / 1.6 : 0, talking: sim.talkId === c.id, prompt: prompt?.id === c.id,
        down: c.state === 'down', scared: c.fear > 0, protectedRole: PROTECTED.has(c.role),
        attack: a ? { phase: a.phase, phaseT: Math.min(1, a.t / (a.phase === 'windup' ? a.windup : a.phase === 'active' ? R.active : R.recover)), reach: R.reach, halfArc: R.halfArc, angle: a.angle } : null,
      };
    }),
    crew: { count: sim.crew.order.length, max: CIT.maxCrew, command: sim.crew.command, order: [...sim.crew.order], target: sim.crew.target, guard: sim.crew.guard ? { ...sim.crew.guard } : null },
    dharma: { value: sim.dharma, tier: tierOf(sim.dharma).name, min: -6, max: 6 },
    promptText: prompt ? prompt.text : '', promptId: prompt ? prompt.id : null,
  };
}

// For stateHash: everything a citizen can change.
export function citizenHashParts(sim) {
  if (!sim.citizens?.length) return [];
  const f = (v) => v.toFixed(3); const out = [sim.dharma, f(sim.dharmaT), sim.pack.coins, JSON.stringify(sim.pack.items), sim.crng.state(), sim.crew.command, sim.crew.order.join(','), sim.crew.target ?? '-', f(sim.crew.heading), sim.talkId ?? '-'];
  for (const c of sim.citizens) out.push(c.id, f(c.x), f(c.y), f(c.angle), c.state, c.trust, c.hp, c.fear > 0 ? 1 : 0, c.needMet ? 1 : 0, c.grudge ? 1 : 0, c.crew ? 1 : 0, c.atk ? `${c.atk.phase}${f(c.atk.t)}` : '-', c.carry ?? '-', c.job ? `${c.job.kind}${c.job.id}${c.job.phase}` : '-', c.stock ? c.stock.n : '-');
  return out;
}
