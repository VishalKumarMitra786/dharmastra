// Citizens and companions in 3D (docs/review/citizen-hooks.md, docs/review/anim-hooks.md). Pure drawing: the sim owns every rule.
// One human-kit person per frame.citizens[] entry (look from data/npcs/bazaar.json), driven through H.update with the animator's states, plus:
//  - a name tag over each person nearby, a larger "Talk" marker over the one the prompt names (shape and words, not colour alone),
//  - a companion band: a double cord on the upper arm, a hexagon badge with the slot number, a double ground ring,
//  - the ground wedge of a companion's blow (dashed edge, fill grows through the wind-up), a dashed ring at crew.guard, a mark on crew.target,
//  - a speech bubble while a line is spoken, the carried prop in the hands.
// Everything about the people is Invented, Legend (data/npcs/bazaar.json). Garments follow the Sangam-age notes there: wraps, tunics, cloth head-wraps.
const TAU = Math.PI * 2;
const wrapPi = (a) => { a = (a + Math.PI) % TAU; if (a < 0) a += TAU; return a - Math.PI; };
const hashStr = (s) => { let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return h >>> 0; };
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

// The data has no body field, so the figure (not the skin, build or role) is chosen here by archetype id. Never tied to role: a guard, a porter and a farmer may be anyone.
const FEMALE = new Set(['lamp_seller', 'priest', 'child', 'potter']);
const BUILD = { slight: 0.93, average: 1.0, sturdy: 1.09 };
// Per archetype: tunic (a blouse or shirt), dhoti ('short' or 'long'), sash, hair, headgear colour, beard. Colours are natural dyes from the kit's CLOTH table.
const STYLE = {
  lamp_seller: { tunic: 'madder', dhoti: 'long', dhotiColor: 'turmeric', hair: 'bun', border: '#c9a23a' },
  fruit_seller: { tunic: 'green', dhoti: 'short', dhotiColor: 'cotton', head: 'saffron', beard: 'moustache', border: '#e2d6b9' },
  farmer: { tunic: null, dhoti: 'short', dhotiColor: 'ochre', sash: 'indigo', beard: 'stubble', hair: 'crop' },
  harbour_guard: { tunic: null, dhoti: 'short', dhotiColor: 'cotton', sash: 'madder', capColor: 'indigo', beard: 'moustache', hair: 'short' },
  priest: { tunic: 'white', dhoti: 'long', dhotiColor: 'white', hair: 'bun', border: '#c9a23a' },
  child: { tunic: 'sky', dhoti: 'short', dhotiColor: 'cotton', hair: 'braid', border: '#9c3a2c' },
  elder: { tunic: 'cotton', dhoti: 'long', dhotiColor: 'white', head: 'grey', beard: 'full' },
  porter: { tunic: null, dhoti: 'short', dhotiColor: 'grey', sash: 'turmeric', head: 'teal', beard: 'none', hair: 'crop' },
  potter: { tunic: 'teal', dhoti: 'long', dhotiColor: 'ochre', hair: 'braid', border: '#e2d6b9' },
};

export function citizenLook(lib, c) {
  const l = c.look || {}; const st = STYLE[c.npc] || {}; const seed = 100 + (hashStr(c.npc || c.id || 'x') % 900);
  const female = FEMALE.has(c.npc); const elder = l.age === 'elder';
  const L = lib.makeLook(elder ? 'elder' : 'townsperson', seed, { female, skin: lib.SKINS[clamp((l.skin || 3) - 1, 0, 5)] });
  const C = lib.CLOTH; const col = (k, d) => (k ? C[k] || k : d);
  L.carry = 'none'; L.right = 'none'; L.left = 'none'; L.shoes = true; L.sash = !!st.sash; L.dhoti = st.dhoti || (female ? 'long' : 'short');
  L.tunic = st.tunic !== null; if (female) L.tunic = true; // the kit has no bare-chested female body: a short blouse always
  if (L.tunic) { L.tunicColor = col(st.tunic, L.tunicColor); L.tunicPattern = st.tunic === 'white' || st.tunic === 'cotton' ? 'plain' : 'stripe'; if (st.border) L.border = st.border; }
  L.dhotiColor = col(st.dhotiColor, L.dhotiColor); L.dhotiPattern = 'plain'; if (st.sash) { L.sashColor = col(st.sash, L.sashColor); }
  if (st.hair) L.hair.style = st.hair; if (st.beard) L.beard = st.beard; else if (female) L.beard = 'none';
  const hg = l.headgear || 'none';
  L.headgear = hg === 'cloth' ? { type: 'turban', color: col(st.head, C.saffron), color2: '#d9b24a' } : hg === 'cord' ? { type: 'cap', color: col(st.capColor, C.indigo), color2: '#d9b24a' } : { type: 'none', color: C.cotton, color2: '#d9b24a' };
  if (hg === 'cloth' && female) L.headgear.type = 'none';
  // build and height: age first (a child is a small person, not a thin adult), then the data's build word
  const b = BUILD[l.build] || 1;
  if (l.age === 'child') { L.height = 0.64; L.build = 0.9; L.stoop = 0; L.beard = 'none'; }
  else if (elder) { L.height = Math.min(L.height, 0.96); L.build = b * 0.97; L.stoop = 0.22; if (!L.beard || L.beard === 'none') L.beard = female ? 'none' : 'full'; L.hair.color = '#b9b4aa'; }
  else { L.build = clamp(b * (0.98 + (hashStr(c.id || c.npc) % 5) * 0.012), 0.9, 1.12); L.height = clamp(L.height * (l.build === 'sturdy' ? 1.02 : l.build === 'slight' ? 0.98 : 1), 0.93, 1.07); L.stoop = 0; }
  L.speed = 1;
  return L;
}

// ---- small canvas plates (name tags, the talk marker, speech bubbles) ----
function plateTexture(THREE, w, h, draw) {
  const cv = document.createElement('canvas'); cv.width = w; cv.height = h; const g = cv.getContext('2d'); draw(g, w, h);
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
}
function rr(g, x, y, w, h, r) { g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); }
function hexagon(g, cx, cy, r) { g.beginPath(); for (let i = 0; i < 6; i++) { const a = Math.PI / 6 + i * Math.PI / 3; g.lineTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r); } g.closePath(); }
const FONT = 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
function fit(g, text, px, maxW, weight = 'bold') { let s = px; g.font = `${weight} ${s}px ${FONT}`; while (g.measureText(text).width > maxW && s > 14) { s -= 2; g.font = `${weight} ${s}px ${FONT}`; } return s; }

// kind 'tag': name only (small). 'talk': the nearest person you can talk to: bubble glyph, name, the word Talk, a pointer. 'band': badge with the slot number.
function drawPlate(g, w, h, o) {
  g.clearRect(0, 0, w, h); const pad = 4; const pointer = o.talk ? 22 : 0; const bh = h - pointer - pad * 2; const bw = w - pad * 2;
  const light = o.talk; // the Talk marker is gold with dark text; the others dark with light text
  g.fillStyle = light ? '#ffc247' : 'rgba(24,16,12,0.9)'; g.strokeStyle = light ? '#140b07' : '#fff4de'; g.lineWidth = o.talk ? 5 : 3.5;
  rr(g, pad, pad, bw, bh, bh * 0.28); g.fill(); g.stroke();
  if (o.talk) { g.fillStyle = '#ffc247'; g.beginPath(); g.moveTo(w / 2 - 18, pad + bh - 1); g.lineTo(w / 2, h - pad); g.lineTo(w / 2 + 18, pad + bh - 1); g.closePath(); g.fill(); g.strokeStyle = '#140b07'; g.beginPath(); g.moveTo(w / 2 - 18, pad + bh); g.lineTo(w / 2, h - pad); g.lineTo(w / 2 + 18, pad + bh); g.stroke(); g.fillStyle = '#ffc247'; g.fillRect(w / 2 - 15, pad + bh - 4, 30, 7); }
  let x0 = pad + bh * 0.3; const fg = light ? '#140b07' : '#fff4de';
  if (o.slot > 0) { // companion badge: a hexagon with the slot number (shape and a digit)
    const r = bh * 0.4; const cx = x0 + r; const cy = pad + bh / 2; g.fillStyle = '#ffc247'; hexagon(g, cx, cy, r); g.fill(); g.strokeStyle = '#140b07'; g.lineWidth = 3.5; g.stroke();
    g.fillStyle = '#140b07'; g.font = `bold ${Math.round(r * 1.25)}px ${FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(String(o.slot), cx, cy + 2); x0 += r * 2 + bh * 0.16;
  } else if (o.talk) { // speech-bubble glyph
    const r = bh * 0.3; const cx = x0 + r; const cy = pad + bh / 2 - 2; g.strokeStyle = '#140b07'; g.lineWidth = 4; g.fillStyle = '#fff4de'; g.beginPath(); g.ellipse(cx, cy, r * 1.15, r * 0.85, 0, 0, TAU); g.fill(); g.stroke();
    g.beginPath(); g.moveTo(cx - r * 0.5, cy + r * 0.7); g.lineTo(cx - r * 0.9, cy + r * 1.3); g.lineTo(cx, cy + r * 0.8); g.fill(); g.stroke(); g.fillStyle = '#140b07'; for (const k of [-0.5, 0, 0.5]) { g.beginPath(); g.arc(cx + k * r * 0.8, cy, r * 0.12, 0, TAU); g.fill(); } x0 += r * 2.5;
  }
  g.fillStyle = fg; g.textAlign = 'left'; g.textBaseline = 'alphabetic';
  const room = w - pad - bh * 0.3 - x0;
  if (o.talk) { const s = fit(g, o.name, bh * 0.44, room); g.font = `bold ${s}px ${FONT}`; g.fillText(o.name, x0, pad + bh * 0.5); g.font = `600 ${Math.round(bh * 0.3)}px ${FONT}`; g.fillText(o.sub || 'Talk', x0, pad + bh * 0.84); }
  else { const s = fit(g, o.name, bh * 0.52, room); g.font = `bold ${s}px ${FONT}`; g.textBaseline = 'middle'; g.fillText(o.name, x0, pad + bh / 2 + 2); }
}
function drawBubble(g, w, h, text) {
  g.clearRect(0, 0, w, h); const pad = 5; const bh = h - 26; g.fillStyle = 'rgba(255,248,232,0.97)'; g.strokeStyle = '#140b07'; g.lineWidth = 4; rr(g, pad, pad, w - pad * 2, bh, 22); g.fill(); g.stroke();
  g.beginPath(); g.moveTo(w / 2 - 14, pad + bh - 1); g.lineTo(w / 2, h - pad); g.lineTo(w / 2 + 14, pad + bh - 1); g.fillStyle = 'rgba(255,248,232,0.97)'; g.fill(); g.beginPath(); g.moveTo(w / 2 - 14, pad + bh); g.lineTo(w / 2, h - pad); g.lineTo(w / 2 + 14, pad + bh); g.stroke();
  g.fillStyle = '#140b07'; g.textAlign = 'center'; g.textBaseline = 'middle';
  let size = 34; let lines = [];
  for (; size >= 22; size -= 2) { g.font = `600 ${size}px ${FONT}`; lines = []; let cur = ''; for (const wd of String(text).split(/\s+/)) { const t = cur ? cur + ' ' + wd : wd; if (g.measureText(t).width > w - 56 && cur) { lines.push(cur); cur = wd; } else cur = t; } if (cur) lines.push(cur); if (lines.length * size * 1.18 <= bh - 14) break; }
  const lh = size * 1.18; const y0 = pad + bh / 2 - (lines.length - 1) * lh / 2; lines.forEach((ln, i) => g.fillText(ln, w / 2, y0 + i * lh));
}

// Dashed geometry in unit radius: a ring or a wedge outline made of short quads (a dashed edge is a shape cue, not a colour one).
function dashedGeo(THREE, half, w, n) {
  const pos = []; const quad = (ax, ay, bx, by, cx, cy, dx, dy) => pos.push(ax, ay, 0, bx, by, 0, cx, cy, 0, ax, ay, 0, cx, cy, 0, dx, dy, 0);
  const full = half >= Math.PI - 0.01; const span = full ? TAU : half * 2; const a0 = full ? 0 : -half; const k = Math.max(6, Math.round(n * span / TAU));
  for (let i = 0; i < k; i++) { const a = a0 + span * (i + 0.12) / k; const b = a0 + span * (i + 0.7) / k; const r1 = 1; const r0 = 1 - w; quad(Math.cos(a) * r0, Math.sin(a) * r0, Math.cos(a) * r1, Math.sin(a) * r1, Math.cos(b) * r1, Math.sin(b) * r1, Math.cos(b) * r0, Math.sin(b) * r0); }
  if (!full) for (const s of [-1, 1]) for (let i = 0; i < 4; i++) { const r0 = (i + 0.1) / 4; const r1 = (i + 0.7) / 4; const an = s * half; const nx = -Math.sin(an) * w * 0.5; const ny = Math.cos(an) * w * 0.5; quad(Math.cos(an) * r0 - nx, Math.sin(an) * r0 - ny, Math.cos(an) * r0 + nx, Math.sin(an) * r0 + ny, Math.cos(an) * r1 + nx, Math.sin(an) * r1 + ny, Math.cos(an) * r1 - nx, Math.sin(an) * r1 - ny); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); return g;
}

const BLOW_LABEL = { windup: 'windup', active: 'strike', recover: 'recover' };
export function createCitizens(env) {
  const { THREE } = env; const nodes = new Map(); let group = null; const carried = new Set(); let clock = 0;
  const texCache = new Map(); const mats = {};
  const mat = (k, f) => mats[k] || (mats[k] = f());
  const flat = (color, op = 1) => new THREE.MeshBasicMaterial({ color, transparent: op < 1, opacity: op, side: THREE.DoubleSide, depthWrite: false, fog: false, toneMapped: false });
  const geoC = new Map(); const geo = (k, f) => geoC.get(k) || (geoC.set(k, f()), geoC.get(k));
  const dashGeo = (half, w, n) => geo(`d${Math.round(half * 20)}_${w}_${n}`, () => dashedGeo(THREE, half, w, n));
  const slotsFor = () => { const lv = env.level(); return lv === 'high' ? 6 : lv === 'medium' ? 2 : 0; }; // citizens that may wear the heavy head at once (the talk target always may)
  const plate = (key, w, h, draw) => { if (!texCache.has(key)) texCache.set(key, plateTexture(THREE, w, h, draw)); return texCache.get(key); };
  const spriteOf = () => { const s = new THREE.Sprite(new THREE.SpriteMaterial({ transparent: true, depthTest: false, depthWrite: false, fog: false, toneMapped: false })); s.renderOrder = 999; s.center.set(0.5, 0); s.visible = false; return s; };

  function ensureGroup() { const p = env.parent(); if (!p) return null; if (!group || group.parent !== p) { group = new THREE.Group(); group.name = 'citizens'; p.add(group); } return group; }
  function disposeNode(n) { n.H?.dispose?.(); group?.remove(n.g); group?.remove(n.fx); for (const o of [n.tag, n.bubble]) { group?.remove(o); o?.material.dispose(); } }
  function reset() { for (const n of nodes.values()) disposeNode(n); nodes.clear(); carried.clear(); if (group) group.parent?.remove(group); group = null; env.guardRing = null; env.targetSprite = null; env.targetPos = null; }

  function spawn(c) {
    const kit = env.human(); if (!kit) return null; const gp = ensureGroup(); if (!gp) return null;
    const L = citizenLook(kit.lib, c); const g = env.wrapHuman(L); const H = g.userData.H; gp.add(g); env.shadowed(g);
    const fx = new THREE.Group(); gp.add(fx); // flat marks in world space (rings, wedge)
    const ring = new THREE.Mesh(geo('ringA', () => new THREE.RingGeometry(25, 29, 28)), flat(0xffc247, 0.95)); ring.rotation.x = -Math.PI / 2; ring.position.y = 1.2; ring.visible = false; fx.add(ring);
    const ring2 = new THREE.Mesh(geo('ringB', () => new THREE.RingGeometry(18.5, 21, 28)), flat(0xfff4de, 0.95)); ring2.rotation.x = -Math.PI / 2; ring2.position.y = 1.3; ring2.visible = false; fx.add(ring2);
    const wedgeLine = new THREE.Mesh(dashGeo(0.9, 0.05, 40), flat(0xfff4de, 0.95)); wedgeLine.rotation.x = -Math.PI / 2; wedgeLine.position.y = 2.1; wedgeLine.visible = false; fx.add(wedgeLine);
    const wedgeFill = new THREE.Mesh(env.wedgeGeo(0.9), flat(0xff7a1a, 0.5)); wedgeFill.rotation.x = -Math.PI / 2; wedgeFill.position.y = 2; wedgeFill.visible = false; fx.add(wedgeFill);
    const tag = spriteOf(); const bubble = spriteOf(); gp.add(tag); gp.add(bubble);
    const topY = 60 * L.height * (1 - L.stoop * 0.2) + 2; // above the head in world units (the human is about 66 units tall at height 1)
    const n = { id: c.id, c, L, g, H, fx, ring, ring2, wedgeLine, wedgeFill, tag, bubble, topY, ang: c.angle, turnRate: 0, downT: -1, ev: null, blow: 0, lastAtk: '', band: null, carry: null, carryKind: null, want: false, dist: 1e9, tagKey: '', bubKey: '', wantTag: false, wave: 0 };
    nodes.set(c.id, n); return n;
  }

  function attachBand(n) { // a double cord on the left upper arm: gold with a knot. A shape that reads from behind as well.
    const bone = n.H.bones?.upperarm_L; if (!bone) return null; const grp = new THREE.Group();
    const m = mat('band', () => new THREE.MeshStandardMaterial({ color: 0xd9a52a, roughness: 0.5, metalness: 0.2, emissive: 0x3a2808 }));
    const fb = n.H.bones.forearm_L; const dir = fb ? fb.position.clone() : new THREE.Vector3(0, -1, 0); const len = dir.length() || 0.28; dir.normalize(); // the limb axis in the bone's own space
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), dir); const perp = new THREE.Vector3(1, 0, 0).cross(dir).normalize();
    for (const k of [0.42, 0.58]) { const t = new THREE.Mesh(geo('bandT', () => new THREE.TorusGeometry(0.056, 0.0125, 6, 16)), m); t.quaternion.copy(q); t.position.copy(dir).multiplyScalar(len * k); grp.add(t); }
    const knot = new THREE.Mesh(geo('bandK', () => new THREE.BoxGeometry(0.03, 0.03, 0.07)), mat('bandKm', () => new THREE.MeshStandardMaterial({ color: 0xb8451f, roughness: 0.7 }))); knot.quaternion.copy(q); knot.position.copy(dir).multiplyScalar(len * 0.5).addScaledVector(perp, 0.058); grp.add(knot);
    bone.add(grp); return grp;
  }

  // The animation state for one person this frame. Returns the ctx for H.update.
  function drive(n, c, dt, gdt, calm, hero, frame) {
    const H = n.H; const ctx = { speed: c.speed || 0, time: clock, reduced: calm, moving: (c.speed || 0) > 8, snap: false, hitstop: 0, turnRate: n.turnRate };
    const stt = c.state; let ps = 'idle'; let stateT;
    // knock-down and get-up: the sim's `down` lasts 2.2 s (3.3 for a hurt companion); the fall clip is 1.2 s, the rise 1.8 s and starts while the person lies still
    if (stt === 'down' && n.downT < 0) n.downT = 0; if (n.downT >= 0) { n.downT += dt; if (n.downT > 3.5 || (stt !== 'down' && n.downT > 3.4)) n.downT = -1; }
    const atk = c.attack;
    if (n.downT >= 0) { ctx.speed = 0; ctx.moving = false; if (n.downT < 1.6) { ps = 'knockdown'; stateT = Math.min(n.downT, 1.19); } else { ps = 'getup'; stateT = Math.min(n.downT - 1.6, 1.79); } }
    else if (atk && (atk.phase === 'windup' || atk.phase === 'active' || atk.phase === 'recover')) {
      ctx.speed = 0; ctx.moving = false; ctx.weapon = 'none'; ctx.attackName = 'jab'; ctx.chain = n.blow;
      if (atk.phase === 'windup') { ps = 'windup'; ctx.windup = atk.phaseT || 0; } else if (atk.phase === 'active') { ps = 'strike'; ctx.u = atk.phaseT || 0; } else { ps = 'recover'; ctx.u = atk.phaseT || 0; }
    } else if (n.ev && clock - n.ev.t0 < n.ev.dur) { ps = n.ev.state; stateT = clock - n.ev.t0 + (n.ev.skip || 0); ctx.speed = (c.speed || 0) > 12 ? ctx.speed : 0; if (ps === 'pickup' || ps === 'drop' || ps === 'give' || ps === 'take') { ctx.speed = 0; ctx.moving = false; } }
    else if (c.greeting > 0) { ps = 'namaste'; stateT = c.greeting * 3; ctx.speed = 0; ctx.moving = false; }
    else if (stt === 'dodge') { ps = 'dodge'; ctx.dodgeDur = 0.36; stateT = clamp(n.dodgeT || 0, 0, 0.36); }
    else if (stt === 'distract' && (c.speed || 0) < 2) { ps = 'talk'; ctx.speed = 0; ctx.moving = false; } // the wave that draws a guard's eye: the raised talking arm
    else if (c.talking || stt === 'talk') { ps = c.saying ? 'talk' : 'idle'; ctx.listen = !c.saying; ctx.speed = 0; ctx.moving = false; }
    else if (stt === 'idle' || stt === 'hold' || stt === 'guard' || stt === 'refuse') { ps = 'idle'; ctx.speed = 0; ctx.moving = false; }
    else ps = 'idle'; // walk, follow, flee, fetch, fight: locomotion from the speed (the kit's cycle advances by distance, so feet do not slide)
    if (stt === 'dodge') n.dodgeT = (n.dodgeT || 0) + dt; else n.dodgeT = 0;
    ctx.state = ps; if (stateT !== undefined) ctx.stateT = stateT;
    // look at the player within about 3 m, and at the target of a fight; not while turned away, fleeing or lying down
    const away = stt === 'refuse' || stt === 'flee' || stt === 'down' || n.downT >= 0 || ps === 'windup' || ps === 'strike' || ps === 'recover';
    if (!away) { const dx = hero.x - c.x; const dy = hero.y - c.y; const d = Math.hypot(dx, dy); const reach = c.talking ? 400 : 120; if (d > 1 && d < reach) ctx.look = { yaw: wrapPi(Math.atan2(dy, dx) - c.angle), pitch: 0, amount: c.talking ? 0.9 : 0.6 }; }
    return ctx;
  }

  // frame.citizens -> people. `heroPos` {x,y}; gdt = warped dt for the animation; dt = wall dt.
  function update(frame, dt, gdt, calm, heroPos) {
    const list = frame.citizens || []; clock += dt; carried.clear();
    if (!list.length) { if (nodes.size) reset(); return; }
    const seen = new Set(); const enemiesById = new Map(); for (const e of frame.enemies || []) enemiesById.set(e.id, e);
    for (const c of list) {
      seen.add(c.id); let n = nodes.get(c.id); if (!n) n = spawn(c); if (!n) continue; n.c = c;
      const d = Math.hypot(c.x - heroPos.x, c.y - heroPos.y); n.dist = d;
      if (c.attack && c.attack.phase === 'windup' && n.lastAtk !== 'windup') n.blow++; n.lastAtk = c.attack ? c.attack.phase : '';
      n.turnRate = dt > 0 ? clamp(wrapPi(c.angle - n.ang) / dt, -12, 12) : 0; n.ang = c.angle;
      n.g.position.set(c.x, 0, c.y); n.g.rotation.y = -c.angle; n.g.visible = true;
      if (c.companion && !n.band) n.band = attachBand(n); if (n.band) n.band.visible = !!c.companion;
      // the carried prop: hidden on the ground, drawn in the hands
      if (c.carry) { if (n.carryKind !== c.carry) { if (n.carry) n.carry.parent?.remove(n.carry); n.carry = env.attachProp(n.H, c.carry); n.carryKind = c.carry; } let best = null; let bd = 70; for (const p of frame.props || []) { if (p.kind !== c.carry || p.state === 'held') continue; const dd = Math.hypot(p.x - c.x, p.y - c.y); if (dd < bd) { bd = dd; best = p; } } if (best) carried.add(best.id); }
      else if (n.carry) { n.carry.parent?.remove(n.carry); n.carry = null; n.carryKind = null; }
    }
    for (const [id, n] of nodes) if (!seen.has(id)) { disposeNode(n); nodes.delete(id); }
    // head and LOD policy: the nearest few within 300 units (and the talk and prompt targets) may wear the heavy head; everyone else uses the base head at LOD 2 so the slots are free
    const order = [...nodes.values()].sort((a, b) => (a.dist - (a.want ? 30 : 0) - (a.c.companion ? 120 : 0)) - (b.dist - (b.want ? 30 : 0) - (b.c.companion ? 120 : 0)));
    const slots = slotsFor(); let given = 0; const lowTier = env.level() === 'low';
    for (const n of order) {
      const c = n.c; const must = c.talking || c.prompt; const want = !lowTier && (must || (given < slots && n.dist < 300)); if (want && !must) given++; n.want = want;
      n.H.priority = must && !lowTier ? 1 : 0;
      const lod = lowTier ? (n.dist > 450 ? 2 : 1) : want ? (n.dist > 260 ? 1 : 0) : 2;
      if (n.H.lod !== lod || (want && !n.H.headOn)) n.H.setLod(lod);
      if (n.dist < 900 || !n.H.primed) { n.H.update(n.H.primed ? gdt : 1 / 60, drive(n, c, dt, gdt, calm, heroPos, frame)); n.H.primed = true; }
      // flat marks at the feet
      const talkMark = c.prompt && !c.talking; n.ring.visible = !!talkMark; n.ring2.visible = !!c.companion;
      if (talkMark) { const k = calm ? 1 : 1 + Math.sin(clock * 5) * 0.06; n.ring.position.set(c.x, 1.2, c.y); n.ring.scale.set(k, k, 1); }
      if (c.companion) n.ring2.position.set(c.x, 1.3, c.y);
      const a = c.attack; const showW = !!a && a.phase !== undefined && a.reach > 0;
      n.wedgeLine.visible = n.wedgeFill.visible = showW;
      if (showW) {
        const q = env.wedgeGeo(a.halfArc); if (n.wedgeFill.geometry !== q) n.wedgeFill.geometry = q; const dg = dashGeo(Math.min(Math.PI, a.halfArc), 0.05, 40); if (n.wedgeLine.geometry !== dg) n.wedgeLine.geometry = dg;
        const u = a.phase === 'windup' ? clamp(a.phaseT || 0, 0, 1) : 1; const rot = -(a.angle !== undefined ? a.angle : c.angle);
        n.wedgeLine.position.set(c.x, 2.1, c.y); n.wedgeLine.rotation.set(-Math.PI / 2, 0, rot, 'YXZ'); n.wedgeLine.scale.set(a.reach, a.reach, 1);
        const k = a.reach * (a.phase === 'windup' ? 0.25 + 0.75 * u : 1); n.wedgeFill.position.set(c.x, 2, c.y); n.wedgeFill.rotation.set(-Math.PI / 2, 0, rot, 'YXZ'); n.wedgeFill.scale.set(k, k, 1);
        n.wedgeFill.material.opacity = a.phase === 'windup' ? 0.22 + 0.4 * u : a.phase === 'active' ? 0.85 : 0.2; n.wedgeFill.material.color.setHex(a.phase === 'active' ? 0xfff4de : 0xff7a1a);
      }
    }
    // the band's guard post (dashed ring) and the mark on the enemy it will attack
    const cr = frame.crew; if (cr) {
      const gp = ensureGroup(); if (gp) {
        if (!env.guardRing) { env.guardRing = new THREE.Mesh(dashGeo(Math.PI, 0.09, 28), flat(0xffc247, 0.95)); env.guardRing.rotation.x = -Math.PI / 2; env.guardRing.position.y = 1.4; env.guardRing.scale.set(46, 46, 1); gp.add(env.guardRing); }
        if (env.guardRing.parent !== gp) gp.add(env.guardRing);
        env.guardRing.visible = !!(cr.guard && cr.command === 'guard' && cr.count > 0); if (env.guardRing.visible) env.guardRing.position.set(cr.guard.x, 1.4, cr.guard.y);
        const te = cr.target != null ? enemiesById.get(cr.target) : null; env.targetPos = te && te.state !== 'down' ? { x: te.x, y: te.y } : null;
      }
    } else env.targetPos = null;
  }

  // After the camera is placed: tags and markers at a constant size on the screen (so a name is readable at 390 px), and the speech bubble.
  function updateMarkers(camera, viewH, calm, hero, viewW = 0) {
    const fovK = 2 * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2) / Math.max(1, viewH); // world units per screen pixel per unit distance
    let marked = 0;
    const rgt = new THREE.Vector3(); const pr = new THREE.Vector3();
    const keepOnScreen = (sp, cam, vw, worldW, wpp) => { // nudge a plate sideways so it never runs off the screen edge
      if (!vw) return; pr.copy(sp.position).project(cam); const half = worldW / wpp / vw; const lim = 0.97; let dx = 0;
      if (pr.x + half > lim) dx = lim - half - pr.x; else if (pr.x - half < -lim) dx = -lim + half - pr.x;
      if (dx) { rgt.setFromMatrixColumn(cam.matrixWorld, 0); sp.position.addScaledVector(rgt, dx * vw / 2 * wpp); }
    };
    for (const n of nodes.values()) {
      const c = n.c; const tag = n.tag; const bub = n.bubble; const showName = !c.talking && n.dist < 300 && c.state !== 'down';
      const talkMark = c.prompt && !c.talking; const slot = c.companion ? (c.slot >= 0 ? c.slot + 1 : 1) : 0;
      const wantTag = showName || talkMark; const speaking = c.saying && c.said && n.dist < 420;
      if (!wantTag || speaking) tag.visible = false;
      else {
        const big = !!talkMark; const kind = big ? 'T' : slot ? 'B' : 'N'; const key = `${kind}|${c.name}|${slot}`;
        if (n.tagKey !== key) {
          n.tagKey = key; const m = document.createElement('canvas').getContext('2d'); m.font = `bold ${big ? 52 : 30}px ${FONT}`; const tw = Math.ceil(m.measureText(c.name).width); const w = Math.min(420, Math.max(big ? 250 : 120, tw + (big ? 120 : 52) + (slot ? 46 : 0))); const h = big ? 128 : 64;
          tag.material.map = plate(key, w, h, (g, W, Hh) => drawPlate(g, W, Hh, { name: c.name, sub: 'Talk', talk: big, slot })); tag.material.needsUpdate = true; n.tagAspect = w / h; n.tagPx = big ? 60 : slot ? 34 : 32;
        }
        const wp = n.topY + (slot && !big ? 4 : 2); tag.position.set(c.x, wp, c.y); const dd = camera.position.distanceTo(tag.position); const ph = n.tagPx * fovK * dd; tag.scale.set(ph * n.tagAspect, ph, 1); keepOnScreen(tag, camera, viewW, ph * n.tagAspect, fovK * dd);
        tag.material.opacity = big ? 1 : clamp((300 - n.dist) / 70, 0, 1); tag.visible = tag.material.opacity > 0.02; if (big) marked++;
      }
      // the line being said, above the head
      if (speaking && !c.talking) {
        const key = c.said; if (n.bubKey !== key) { n.bubKey = key; bub.material.map = plate('B|' + key, 512, 176, (g, W, Hh) => drawBubble(g, W, Hh, key)); bub.material.needsUpdate = true; }
        bub.position.set(c.x, n.topY + 2, c.y); const dd = camera.position.distanceTo(bub.position); const ph = 66 * fovK * dd; bub.scale.set(ph * 512 / 176, ph, 1); keepOnScreen(bub, camera, viewW, ph * 512 / 176, fovK * dd); bub.visible = true;
      } else bub.visible = false;
    }
    // the enemy the band will attack: a ring with four ticks and the word Target above its head (shape and text)
    const tp = env.targetPos; const gp = group;
    if (gp) {
      if (!env.targetSprite) { const sp = spriteOf(); sp.material.map = plate('target', 256, 96, (g, W, Hh) => { g.clearRect(0, 0, W, Hh); g.fillStyle = 'rgba(24,16,12,0.92)'; g.strokeStyle = '#ffc247'; g.lineWidth = 5; rr(g, 4, 4, W - 8, Hh - 8, 22); g.fill(); g.stroke(); g.strokeStyle = '#ffc247'; g.lineWidth = 6; g.beginPath(); g.arc(50, Hh / 2, 20, 0, TAU); g.stroke(); for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2; g.beginPath(); g.moveTo(50 + Math.cos(a) * 14, Hh / 2 + Math.sin(a) * 14); g.lineTo(50 + Math.cos(a) * 32, Hh / 2 + Math.sin(a) * 32); g.stroke(); } g.fillStyle = '#fff4de'; g.font = `bold 38px ${FONT}`; g.textAlign = 'left'; g.textBaseline = 'middle'; g.fillText('Target', 88, Hh / 2 + 2); }); sp.material.needsUpdate = true; gp.add(sp); env.targetSprite = sp; }
      const sp = env.targetSprite; if (sp.parent !== gp) gp.add(sp);
      sp.visible = !!tp; if (tp) { sp.position.set(tp.x, 96, tp.y); const dd = camera.position.distanceTo(sp.position); const ph = 34 * fovK * dd; sp.scale.set(ph * 256 / 96, ph, 1); }
    }
    return marked;
  }

  const find = (id) => nodes.get(id) || null;
  function event(e, hero) {
    const n = e.id !== undefined ? nodes.get(e.id) : null; const at = (state, dur, skip = 0) => { if (n) n.ev = { state, t0: clock, dur, skip }; };
    switch (e.type) {
      case 'citizen-give': case 'citizen-help': at('take', 1.3); hero?.('give', 1.3); break; // you give: they take
      case 'citizen-take': case 'citizen-trade': at('give', 1.3); hero?.('take', 1.3); break; // they hand over: you take
      case 'citizen-greet': hero?.('namaste', 1.9); break;
      case 'ally-fetch': at('pickup', 1.3); break;
      case 'ally-drop': at('drop', 1.1); break;
      case 'ally-down': if (n) { n.downT = 0; n.ev = null; } break;
      case 'ally-catchup': if (n) { n.ang = n.c.angle; } break;
      default: break;
    }
  }
  return { update, updateMarkers, event, reset, find, carried, get nodes() { return nodes; }, get targetPos() { return env.targetPos || null; }, get clock() { return clock; } };
}
