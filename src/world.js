// World: parses an ASCII layout into walls, checkpoints and guard paths, and resolves circle-vs-wall collisions.
import { PROPS } from './abilities.js';
const SOLID = new Set(['#', 'o']);

export function parseLayout(layout) {
  const { tileSize: ts, rows } = layout;
  const cols = rows[0].length;
  if (rows.some((r) => r.length !== cols)) throw new Error('Layout rows must all be the same length');
  const center = (c, r) => ({ x: (c + 0.5) * ts, y: (r + 0.5) * ts });
  const solid = rows.map((row) => [...row].map((ch) => SOLID.has(ch)));
  let start = null;
  const checkpoints = [];
  rows.forEach((row, r) => [...row].forEach((ch, c) => {
    if (ch === 'S') start = { ...center(c, r), angle: layout.startAngle || 0 };
    if (/[1-9]/.test(ch)) checkpoints[Number(ch) - 1] = { x: (c + 1) * ts, y: (r + 1) * ts, radius: ts * 0.85 }; // digit marks the top-left tile of a 2x2 spot
  }));
  if (!start) throw new Error('Layout has no start tile (S)');
  if (checkpoints.length === 0 || checkpoints.includes(undefined)) throw new Error('Checkpoints must be numbered 1..n without gaps');
  const guards = (layout.guards || []).map((g) => ({
    speed: g.speed, carry: g.carry, kind: typeof g.kind === 'string' ? g.kind : undefined, hp: Number.isFinite(g.hp) ? g.hp : undefined, // armed patrol: the sim turns it into an enemy of this kind
    path: g.path.map(([x, y]) => ({ x: x * ts, y: y * ts })),
  }));
  const extras = parseExtras(layout, rows, ts);
  const props = parseProps(layout, rows, ts);
  const citizenDefs = parseCitizens(layout, ts);
  return {
    ...extras, props, citizenDefs,
    rules: layout.rules === 2 ? 2 : 1, objectiveDefs: Array.isArray(layout.objectives) ? layout.objectives : null,
    tileSize: ts, cols, rows: rows.length, width: cols * ts, height: rows.length * ts,
    solid, walls: mergeWalls(solid, ts), start, checkpoints, guards, timeLimit: layout.timeLimit,
    rank: layout.rank && typeof layout.rank === 'object' ? layout.rank : null, flow: Array.isArray(layout.flow) ? layout.flow : null, // style-rank goals and the ordered stages of a fight-driven level
    mode: layout.mode || 'chariot', theme: layout.theme || 'default', rowsText: rows,
  };
}

// layout.citizens: [{npc: 'lamp_seller', at: [col, row], angle?}] in tile units (data/npcs/*.json holds the person). A bad entry is skipped, never thrown.
function parseCitizens(layout, ts) {
  const out = [];
  for (const d of Array.isArray(layout.citizens) ? layout.citizens : []) {
    if (!d || typeof d.npc !== 'string' || !/^[a-z][a-z0-9_]{0,31}$/.test(d.npc) || !Array.isArray(d.at) || d.at.length !== 2 || !d.at.every(Number.isFinite)) continue;
    out.push({ id: `c${out.length + 1}`, npc: d.npc, x: d.at[0] * ts, y: d.at[1] * ts, angle: Number.isFinite(d.angle) ? d.angle : 0 });
  }
  return out.slice(0, 16);
}

// Rules-2 tiles: = low wall (vault), ~ low beam (crouch), , tall grass (cover), H marked ledge (climb), _ pit or ditch (a shoved raider falls in; nobody walks in),
// k l m n p q pickup spots, a-h enemy spawns (kind in entities: raider, spearman, swordsman, shield, archer, captain, sparrer), t u training posts.
// They are never merged into `walls`; the sim decides when an obstacle is solid. Details live in layout.entities keyed by the letter.
const OBSTACLE_KINDS = { '=': 'lowwall', '~': 'beam', ',': 'grass', H: 'ledge', _: 'pit' };
const PICKUP_CHARS = 'klmnpq'; const ENEMY_CHARS = 'abcdefgh'; const TARGET_CHARS = 'tu';
const DEFAULT_ENTITIES = { k: { kind: 'staff' }, a: { kind: 'raider', hp: 3 } };
const safeKind = (v, d) => (typeof v === 'string' && /^[a-z][a-z0-9-]{0,23}$/.test(v) ? v : d);

function parseExtras(layout, rows, ts) {
  const obstacles = []; const pickups = []; const spawns = [];
  const ent = layout.entities || {};
  let nk = 0; let na = 0; let nt = 0;
  rows.forEach((row, r) => {
    for (let c = 0; c < row.length; c++) {
      const ch = row[c];
      const kind = OBSTACLE_KINDS[ch];
      if (kind) { // merge a horizontal run of the same kind into one rectangle
        const c0 = c;
        while (c + 1 < row.length && row[c + 1] === ch) c++;
        obstacles.push({ x: c0 * ts, y: r * ts, w: (c - c0 + 1) * ts, d: ts, kind });
      } else if (PICKUP_CHARS.includes(ch) || ENEMY_CHARS.includes(ch) || TARGET_CHARS.includes(ch)) {
        const def = { ...DEFAULT_ENTITIES[ch], ...(ent[ch] || {}) };
        const pos = { x: (c + 0.5) * ts, y: (r + 0.5) * ts };
        if (PICKUP_CHARS.includes(ch)) pickups.push({ ...pos, id: `k${++nk}`, kind: safeKind(def.kind, 'staff'), n: Number.isFinite(def.n) ? Math.max(1, Math.min(12, Math.floor(def.n))) : 1 });
        else if (TARGET_CHARS.includes(ch)) spawns.push({ ...pos, id: `t${++nt}`, kind: 'target', hp: 1, angle: 0, patrol: [] });
        else {
          const hp = Number.isFinite(def.hp) ? Math.max(1, Math.min(20, Math.floor(def.hp))) : 3;
          const patrol = Array.isArray(def.patrol) ? def.patrol.filter((q) => Array.isArray(q) && q.every(Number.isFinite)).map(([x, y]) => ({ x: x * ts, y: y * ts })) : [];
          const k = safeKind(def.kind, 'raider');
          spawns.push({ ...pos, id: `a${++na}`, kind: k, carry: def.carry === null || typeof def.carry === 'string' ? def.carry : undefined, hp: Number.isFinite(def.hp) ? hp : undefined, angle: Number.isFinite(def.angle) ? def.angle : 0, patrol });
        }
      }
    }
  });
  return { obstacles, pickups, spawns };
}

// Merge solid tiles into few rectangles: horizontal runs first, then stack identical runs vertically.
// Fewer, larger rectangles avoid false "corner" collisions where tiles meet.
function mergeWalls(solid, ts) {
  const open = new Map();
  const done = [];
  solid.forEach((row, r) => {
    const runs = [];
    for (let c = 0; c < row.length; c++) {
      if (!row[c]) continue;
      const c0 = c;
      while (c + 1 < row.length && row[c + 1]) c++;
      runs.push([c0, c]);
    }
    const next = new Map();
    for (const [c0, c1] of runs) {
      const key = `${c0}-${c1}`;
      const rect = open.get(key);
      if (rect) { rect.r1 = r; next.set(key, rect); open.delete(key); } else next.set(key, { c0, c1, r0: r, r1: r });
    }
    done.push(...open.values());
    open.clear();
    next.forEach((v, k) => open.set(k, v));
  });
  done.push(...open.values());
  return done.map((w) => ({ x: w.c0 * ts, y: w.r0 * ts, w: (w.c1 - w.c0 + 1) * ts, h: (w.r1 - w.r0 + 1) * ts }));
}

// Pushes circle `c` ({x, y, radius}) out of every wall. Returns the unit normals it was pushed along.
export function resolveWalls(world, c) {
  const normals = [];
  for (let pass = 0; pass < 3; pass++) {
    let moved = false;
    for (const w of world.walls) {
      if (c.x + c.radius < w.x || c.x - c.radius > w.x + w.w || c.y + c.radius < w.y || c.y - c.radius > w.y + w.h) continue;
      const hit = pushOut(c, w);
      if (hit) { normals.push(hit); moved = true; }
    }
    if (!moved) break;
  }
  return normals;
}

function pushOut(c, w) {
  const qx = Math.max(w.x, Math.min(c.x, w.x + w.w));
  const qy = Math.max(w.y, Math.min(c.y, w.y + w.h));
  let dx = c.x - qx;
  let dy = c.y - qy;
  const d2 = dx * dx + dy * dy;
  if (d2 >= c.radius * c.radius) return null;
  let push;
  if (d2 > 0) {
    const d = Math.sqrt(d2);
    dx /= d; dy /= d; push = c.radius - d;
  } else { // centre inside the rectangle: leave by the nearest side
    const exits = [
      [c.x - w.x, -1, 0], [w.x + w.w - c.x, 1, 0], [c.y - w.y, 0, -1], [w.y + w.h - c.y, 0, 1],
    ].sort((a, b) => a[0] - b[0])[0];
    push = exits[0] + c.radius; dx = exits[1]; dy = exits[2];
  }
  c.x += dx * push;
  c.y += dy * push;
  return { nx: dx, ny: dy };
}

// Breadth-first reachability over road tiles; used by tests to prove checkpoints can be reached.
export function reachable(world, from, to) {
  const ts = world.tileSize;
  const key = (c, r) => r * world.cols + c;
  const s = [Math.floor(from.x / ts), Math.floor(from.y / ts)];
  const t = [Math.floor(to.x / ts), Math.floor(to.y / ts)];
  const seen = new Set([key(...s)]);
  const queue = [[...s, 0]];
  while (queue.length) {
    const [c, r, d] = queue.shift();
    if (c === t[0] && r === t[1]) return d;
    for (const [dc, dr] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nc = c + dc; const nr = r + dr;
      if (seen.has(key(nc, nr)) || world.solid[nr]?.[nc] !== false) continue;
      seen.add(key(nc, nr));
      queue.push([nc, nr, d + 1]);
    }
  }
  return -1;
}

// layout.props: [{ kind, at: [col, row] }] in tile units (fractions allowed), kinds from abilities.js PROPS. Mistakes throw, so a typo in a mission cannot ship: unknown kind, outside the map, or inside a wall.
function parseProps(layout, rows, ts) {
  const out = []; const list = layout.props ?? [];
  if (!Array.isArray(list)) throw new Error('layout.props must be an array');
  list.forEach((q, i) => {
    if (!q || !PROPS[q.kind]) throw new Error(`props[${i}] has an unknown kind "${q?.kind}"`);
    if (!Array.isArray(q.at) || q.at.length !== 2 || !q.at.every(Number.isFinite)) throw new Error(`props[${i}] needs at:[col,row]`);
    const [c, r] = q.at;
    if (c < 0 || r < 0 || c >= rows[0].length || r >= rows.length) throw new Error(`props[${i}] (${q.kind}) is outside the map`);
    if (SOLID.has(rows[Math.floor(r)][Math.floor(c)])) throw new Error(`props[${i}] (${q.kind}) is inside a wall`);
    out.push({ id: `pr${i + 1}`, kind: q.kind, x: c * ts, y: r * ts, angle: Number.isFinite(q.angle) ? q.angle : 0 });
  });
  return out;
}
