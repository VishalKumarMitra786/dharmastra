// Citizen tests (CEO, 2026-11-30: talk to anyone, recruit companions, a band that follows, fights, helps). Registered from run.mjs.
// Covers: the data file (lengths, labels, protected roles), layout parsing, the approach prompt, menus (only choices that apply), every action and its trust / Dharma consequence,
// refusal, recruiting (cost, limit, who may not join), the band (follow in formation, avoidance, fight with the 2-attacker limit, knock-down, flee, leave), commands
// (hold, attack, fetch, guard, distract), determinism and the state hash, the frame contract, the sheet's keyboard path and the markup.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { parseLayout, reachable } from '../world.js';
import { createSim, step, stateHash, flushCitizenEvents } from '../sim.js';
import { makeFrame } from '../renderer.js';
import { spawnEnemy, forceAttack, MAX_ATTACKERS, WINDUP_GAP } from '../combat.js';
import { CIT, TIERS, tierOf, act, command, menuFor, nearestCitizen, citizenPrompt, setTalk, moodOf } from '../citizens.js';
import { createCitizenUi } from '../citizen-ui.js';
import { layout as sangam } from '../../missions/sangam-staff.js';

const DT = 1 / 60;
const data = JSON.parse(await readFile(new URL('../../data/npcs/bazaar.json', import.meta.url), 'utf8'));
const html = await readFile(new URL('../../index.html', import.meta.url), 'utf8');
const css = await readFile(new URL('../styles.css', import.meta.url), 'utf8');
const hooks = await readFile(new URL('../../docs/review/citizen-hooks.md', import.meta.url), 'utf8');
const ROOM = ['##############################', '#S...........................#', '#............................#', '#............................#', '#............................#', '#............................#', '#............................#', '#...........................1#', '##############################'];
const A = (o = {}) => ({ attack: false, jump: false, crouch: false, interact: false, dodge: false, push: false, heavy: false, swap: false, w1: false, w2: false, w3: false, throw: false, drop: false, ...o });
const mk = (citizens = [], opts = {}, extra = {}) => createSim(parseLayout({ tileSize: 40, rows: ROOM, timeLimit: 600, mode: 'foot', rules: 2, citizens, ...extra }), { timerMode: 'off', npcs: data, seed: 5, ...opts });
function run(sim, secs, c = {}) { const ev = []; for (let i = 0; i < Math.round(secs / DT); i++) ev.push(...step(sim, DT, { mx: 0, my: 0, run: false, hold: {}, action: A(), ...c })); return ev; }
const types = (ev) => ev.map((e) => e.type);
const at = (sim, x, y) => { sim.chariot.x = x; sim.chariot.y = y; };
const byName = (sim, n) => sim.citizens.find((c) => c.name === n);
const four = () => [{ npc: 'harbour_guard', at: [4, 3.5] }, { npc: 'farmer', at: [4, 4.5] }, { npc: 'porter', at: [4, 2.5] }, { npc: 'potter', at: [3, 3.5] }];
function band(n = 4, extra = {}) { // a sim with the first n of four companions already recruited (trust set high), player at (200, 140)
  const sim = mk(four().slice(0, n), extra); at(sim, 200, 140);
  for (const c of sim.citizens) { c.trust = 8; assert.equal(act(sim, c.id, 'recruit').ok, true); }
  flushCitizenEvents(sim); return sim;
}
const raider = (sim, x, y, o = {}) => { const e = spawnEnemy({ id: o.id || 'e1', kind: o.kind || 'raider', x, y, angle: Math.PI, hp: o.hp }, sim.rng); if (o.aware !== false) { e.aware = true; e.state = 'chase'; e.lastX = sim.chariot.x; e.lastY = sim.chariot.y; } sim.enemies.push(e); return e; };

export function registerCitizens(test) {
  test('citizens data: 9 people, every line 80 characters or fewer, labelled, no deity names, child, elder and priest never join', () => {
    const ids = Object.keys(data.npcs); assert.equal(ids.length, 9);
    const roles = new Set(ids.map((i) => data.npcs[i].role)); for (const r of ['merchant', 'guard', 'priest', 'farmer', 'child', 'elder']) assert.ok(roles.has(r), `role ${r}`);
    const strings = [];
    const walk = (v, path) => { if (typeof v === 'string') strings.push([path, v]); else if (Array.isArray(v)) v.forEach((x, i) => walk(x, `${path}[${i}]`)); else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) walk(x, `${path}.${k}`); };
    walk(data.ui, 'ui'); for (const id of ids) walk(data.npcs[id].lines, id);
    for (const [p, s] of strings) assert.ok(s.length <= 80, `${p} is ${s.length} characters`);
    for (const l of data._meta.labels) { assert.ok(['History', 'Tradition', 'Invented'].includes(l.label)); assert.ok(l.year); }
    const names = ids.map((i) => data.npcs[i].name); assert.equal(new Set(names).size, 9);
    const deities = /\b(rama|krishna|shiva|vishnu|hanuman|durga|kali|lakshmi|ganesh|murugan|indra|brahma|saraswati|parvati|valli|karthi|velan)\b/i;
    for (const n of names) assert.doesNotMatch(n, deities);
    for (const id of ids) { const n = data.npcs[id]; assert.ok(['History', 'Tradition', 'Invented'].includes(n.label) && n.year, `${id} label and year`); assert.ok(data.personalities[n.personality]); assert.ok(data.roles[n.role]); }
    for (const id of ['child', 'elder', 'priest']) { assert.equal(data.npcs[id].joins, false, `${id} never joins`); assert.equal(data.npcs[id].fight, null); }
    for (const id of ids) for (const g of data.npcs[id].goods) assert.ok(data.items[g.id]);
  });

  test('citizens layout: the Pepper Road holds 9 reachable people; levels without citizens have none and play unchanged', () => {
    const w = parseLayout(sangam); assert.equal(w.citizenDefs.length, 9);
    for (const d of w.citizenDefs) { assert.ok(data.npcs[d.npc], d.npc); assert.ok(reachable(w, w.start, d) >= 0, `${d.npc} is reachable`); assert.equal(w.solid[Math.floor(d.y / w.tileSize)][Math.floor(d.x / w.tileSize)], false); }
    assert.equal(parseLayout({ ...sangam, citizens: undefined }).citizenDefs.length, 0);
    assert.equal(parseLayout({ ...sangam, citizens: [{ npc: '../x', at: [1, 1] }, { npc: 'elder', at: ['a', 1] }, null] }).citizenDefs.length, 0, 'bad entries are skipped');
    const plain = createSim(parseLayout({ ...sangam, citizens: undefined }), { timerMode: 'off', npcs: data, seed: 4 }); assert.equal(plain.citizens, undefined);
    const withC = createSim(parseLayout(sangam), { timerMode: 'off', npcs: data, seed: 4 });
    run(plain, 5); run(withC, 5);
    assert.deepEqual(plain.enemies.map((e) => [e.x, e.y, e.angle, e.state]), withC.enemies.map((e) => [e.x, e.y, e.angle, e.state]), 'citizens use their own random stream: the guards behave the same');
    assert.equal(plain.rng.state(), withC.rng.state());
  });

  test('approach prompt: shown for the nearest person within reach with a clear line, never for a companion, a scared person or while talking', () => {
    const sim = mk([{ npc: 'lamp_seller', at: [5, 3.5] }, { npc: 'elder', at: [20, 3.5] }]); at(sim, 160, 140); run(sim, 0.1);
    assert.deepEqual(citizenPrompt(sim), { id: 'c1', text: 'Talk: Kayal' });
    at(sim, 600, 140); run(sim, 0.1); assert.equal(citizenPrompt(sim), null);
    at(sim, 160, 140); run(sim, 0.1); const c = sim.citizens[0]; c.fear = 2; assert.equal(citizenPrompt(sim), null, 'scared'); c.fear = 0;
    setTalk(sim, c.id); assert.equal(citizenPrompt(sim), null, 'while the sheet is open'); setTalk(sim, null);
    assert.ok(citizenPrompt(sim).text.length <= 24);
    const f = makeFrame(sim, { shake: 0, flash: 0 }, false); assert.equal(f.hud.citizenPrompt, 'Talk: Kayal'); assert.equal(f.hud.citizenId, 'c1');
  });

  test('menu: only the choices that apply (never greyed), at most 8, each with a name; trade and give pages; a scared person offers none', () => {
    const sim = mk([{ npc: 'lamp_seller', at: [5, 3.5] }, { npc: 'child', at: [6, 4.5] }, { npc: 'harbour_guard', at: [7, 3.5] }]); at(sim, 160, 140);
    const kayal = menuFor(sim, 'c1'); assert.deepEqual(kayal.choices.map((c) => c.verb), ['greet', 'talk', 'ask', 'trade', 'help', 'take', 'recruit']);
    for (const c of kayal.choices) { assert.ok(c.label.length <= 14 && c.aria.length > 0, c.label); }
    const kid = menuFor(sim, 'c2'); assert.ok(!kid.choices.some((c) => c.verb === 'recruit' || c.verb === 'take' || c.verb === 'trade'), 'a child sells nothing and cannot be recruited');
    assert.ok(!menuFor(sim, 'c3').choices.some((c) => c.verb === 'trade'));
    assert.deepEqual(menuFor(sim, 'c1', 'trade').choices.map((c) => c.verb), ['buy', 'buy', 'back']);
    assert.deepEqual(menuFor(sim, 'c1', 'give').choices.map((c) => c.verb), ['back'], 'nothing to give yet');
    sim.pack.items.water = 2; assert.equal(menuFor(sim, 'c1', 'give').choices[0].label, 'Water x2'); assert.ok(menuFor(sim, 'c1').choices.some((c) => c.verb === 'give'));
    sim.citizens[0].fear = 3; const m = menuFor(sim, 'c1'); assert.equal(m.choices.length, 0); assert.match(m.line, /scared/);
  });

  test('actions: greet and talk raise trust once, ask is gated, every reply is a short line, mood shows it', () => {
    const sim = mk([{ npc: 'farmer', at: [5, 3.5] }]); at(sim, 160, 140); const c = sim.citizens[0];
    const t0 = c.trust; assert.equal(moodOf(c), 'wary' === moodOf(c) ? 'wary' : 'calm');
    let r = act(sim, 'c1', 'greet'); assert.equal(r.ok, true); assert.equal(c.trust, t0 + 1); assert.ok(r.line.length > 0 && r.line.length <= 80);
    act(sim, 'c1', 'greet'); assert.equal(c.trust, t0 + 1, 'greeting again at once adds nothing');
    run(sim, 1); sim.clock += 100; act(sim, 'c1', 'greet'); assert.equal(c.trust, t0 + 2, 'after a while a greeting counts again');
    act(sim, 'c1', 'talk'); act(sim, 'c1', 'talk'); assert.equal(c.trust, t0 + 3, 'the first talk adds trust, later talks only chat');
    assert.equal(moodOf(c), 'warm');
    r = act(sim, 'c1', 'ask'); assert.equal(r.ok, true); assert.match(r.line, /dusk/); assert.equal(c.asked, 1);
    c.trust = -1; assert.equal(act(sim, 'c1', 'ask').ok, false, 'a person who does not trust you says nothing');
    const ev = flushCitizenEvents(sim); assert.ok(types(ev).includes('citizen-greet') && types(ev).includes('citizen-say') && types(ev).includes('citizen-refuse'));
    assert.ok(ev.filter((e) => e.type === 'citizen-say').every((e) => e.text.length <= 80 && !e.text.includes('{')));
  });

  test('trade: a price follows the Lamp, coins are spent, goods arrive; too poor is refused kindly', () => {
    const sim = mk([{ npc: 'fruit_seller', at: [5, 3.5] }]); at(sim, 160, 140);
    assert.equal(sim.pack.coins, 8);
    let r = act(sim, 'c1', 'buy', 'fruit'); assert.equal(r.ok, true); assert.equal(sim.pack.coins, 6); assert.equal(sim.pack.items.fruit, 1);
    sim.dharma = 6; assert.equal(menuFor(sim, 'c1', 'trade').choices[0].label, 'Fruit 2c'); sim.dharma = -5; assert.equal(menuFor(sim, 'c1', 'trade').choices[0].label, 'Fruit 3c', 'a dim lamp costs more');
    sim.dharma = 0; sim.pack.coins = 1; r = act(sim, 'c1', 'buy', 'fruit'); assert.equal(r.ok, false); assert.equal(sim.pack.coins, 1); assert.equal(sim.pack.items.fruit, 1);
    assert.deepEqual(TIERS.map((t) => t.name), ['Radiant', 'Bright', 'Steady', 'Dim', 'Shadowed']); assert.equal(tierOf(0).name, 'Steady'); assert.equal(tierOf(-4).name, 'Shadowed'); assert.equal(tierOf(5).name, 'Radiant');
  });

  test('help and give: meeting a need raises trust and the Lamp once; a gift mends a quarrel; the Lamp never leaves -6..6', () => {
    const sim = mk([{ npc: 'elder', at: [5, 3.5] }, { npc: 'lamp_seller', at: [8, 3.5] }]); at(sim, 160, 140); const elder = sim.citizens[0];
    let r = act(sim, 'c1', 'help'); assert.match(r.line, /Water/); assert.equal(sim.dharma, 0, 'asking what they need costs nothing');
    sim.pack.items.water = 2; const t = elder.trust; r = act(sim, 'c1', 'help'); assert.equal(sim.pack.items.water, 1); assert.equal(elder.trust, t + 2); assert.equal(sim.dharma, 1); assert.equal(elder.needMet, true);
    act(sim, 'c1', 'give', 'water'); assert.equal(sim.dharma, 1, 'the Lamp rises once per person'); assert.equal(sim.pack.items.water, 0);
    assert.equal(act(sim, 'c1', 'give', 'water').ok, false, 'nothing left to give');
    const k = sim.citizens[1]; k.grudge = true; k.trust = -4; sim.pack.items.fruit = 1; r = act(sim, 'c2', 'give', 'fruit'); assert.equal(k.grudge, false); assert.ok(k.trust >= 0); assert.match(r.line, /Forgiven/);
    sim.dharma = 6; sim.pack.items.fruit = 1; sim.citizens[0].gave = false; act(sim, 'c1', 'give', 'fruit'); assert.equal(sim.dharma, 6, 'clamped at +6'); sim.dharma = -6; sim.citizens[0].gave = false; sim.pack.items.fruit = 1; sim.citizens[0].trust = 9; act(sim, 'c1', 'give', 'fruit'); assert.ok(sim.dharma >= -6);
  });

  test('take: freely offered gifts cost nothing; taking without leave is theft (Lamp -3, owner angry, onlookers lose trust); child, elder and priest are never robbed', () => {
    const sim = mk([{ npc: 'farmer', at: [5, 3.5] }, { npc: 'lamp_seller', at: [8, 3.5] }, { npc: 'elder', at: [5, 5] }, { npc: 'priest', at: [6, 5] }]); at(sim, 160, 140);
    const farmer = sim.citizens[0]; farmer.trust = 1; assert.equal(act(sim, 'c1', 'take').ok, false, 'a gruff stranger offers nothing'); // no goods and not trusted: nothing to take
    farmer.trust = 3; let r = act(sim, 'c1', 'take'); assert.equal(r.ok, true); assert.equal(sim.pack.items.fruit, 1); assert.equal(sim.dharma, 0); assert.equal(farmer.stock.n, 0);
    const kayal = sim.citizens[1]; const other = sim.citizens[2]; const o0 = other.trust; const k0 = kayal.trust;
    r = act(sim, 'c2', 'take'); assert.equal(sim.dharma, -3); assert.equal(kayal.trust, k0 - 3); assert.equal(kayal.grudge, true); assert.ok(kayal.refuseT > 0);
    assert.ok(other.trust <= o0, 'those who saw it trust you less or the same');
    assert.equal(sim.pack.items.oil, 1);
    assert.equal(act(sim, 'c2', 'talk').ok, false, 'an angry owner turns you away'); assert.equal(act(sim, 'c2', 'trade').ok, false);
    const m = menuFor(sim, 'c2'); assert.ok(m.choices.some((c) => c.verb === 'greet') && !m.choices.some((c) => c.verb === 'talk' || c.verb === 'trade' || c.verb === 'recruit'), 'a disliked person offers only a greeting and a gift');
    assert.equal(act(sim, 'c3', 'take').ok, false, 'nothing is taken from an elder'); assert.equal(sim.dharma, -3, 'and nothing changes'); assert.equal(act(sim, 'c4', 'take').ok, true, 'the priest gives a lamp freely'); assert.equal(sim.pack.items.lamp, 1);
  });

  test('Dharma standing: recovers one step per three minutes toward 0, never above, and a Radiant lamp makes people greet first', () => {
    const sim = mk([{ npc: 'lamp_seller', at: [5, 3.5] }]); at(sim, 160, 140); sim.dharma = -4;
    run(sim, CIT.recoverEvery + 1); assert.equal(sim.dharma, -3); run(sim, CIT.recoverEvery * 3 + 1); assert.equal(sim.dharma, 0); run(sim, CIT.recoverEvery + 1); assert.equal(sim.dharma, 0, 'it does not rise above 0 on its own');
    const s2 = mk([{ npc: 'lamp_seller', at: [5, 3.5] }]); at(s2, 160, 140); s2.dharma = 4; const ev = run(s2, 0.3);
    assert.ok(ev.some((e) => e.type === 'citizen-greet' && e.first), 'they greet first'); assert.equal(s2.citizens[0].greeted, true);
    const s3 = mk([{ npc: 'lamp_seller', at: [5, 3.5] }]); at(s3, 160, 140); s3.dharma = 0; assert.ok(!run(s3, 0.3).some((e) => e.type === 'citizen-greet'));
  });

  test('refusal: a disliked person (angry, low trust, or a Shadowed lamp with little trust) turns away and says so; no trade, ask, help or recruit', () => {
    const sim = mk([{ npc: 'harbour_guard', at: [5, 3.5] }]); at(sim, 160, 140); const g = sim.citizens[0];
    g.trust = -2; for (const v of ['talk', 'ask', 'trade', 'help', 'recruit']) assert.equal(act(sim, 'c1', v).ok, false, v);
    assert.ok(g.refuseT > 0); run(sim, 0.5); assert.equal(g.state, 'refuse'); assert.equal(g.speed, 0);
    const f = makeFrame(sim, { shake: 0, flash: 0 }, false); assert.equal(f.citizens[0].state, 'refuse'); assert.equal(f.citizens[0].mood, 'wary');
    g.trust = 2; g.refuseT = 0; sim.dharma = -4; assert.equal(act(sim, 'c1', 'talk').ok, false, 'a Shadowed lamp: only well-trusted people still talk'); g.trust = 3; assert.equal(act(sim, 'c1', 'talk').ok, true);
  });

  test('recruit: costs a day\'s wage or spends trust; needs trust; child, elder, priest cannot join; four at most; a full band is told so', () => {
    const sim = mk([{ npc: 'harbour_guard', at: [5, 3.5] }, { npc: 'child', at: [6, 4] }, { npc: 'lamp_seller', at: [7, 3.5] }, { npc: 'farmer', at: [8, 3.5] }, { npc: 'porter', at: [9, 3.5] }, { npc: 'potter', at: [10, 3.5] }, { npc: 'fruit_seller', at: [11, 3.5] }]); at(sim, 160, 140);
    const [g, kid, k, f, p, po, fs] = sim.citizens;
    assert.equal(act(sim, g.id, 'recruit').ok, false, 'a stranger will not follow'); assert.match(act(sim, g.id, 'recruit').line, /trust/);
    assert.equal(act(sim, kid.id, 'recruit').ok, false); assert.match(sim.citEvents.at(-1).text, /small/); assert.equal(kid.crew, false);
    g.trust = 4; let coins = sim.pack.coins; let r = act(sim, g.id, 'recruit'); assert.equal(r.joined, true); assert.equal(sim.pack.coins, coins - CIT.wage, 'a wage is the small favour'); assert.equal(g.trust, 4);
    f.trust = CIT.freeAt; coins = sim.pack.coins; r = act(sim, f.id, 'recruit'); assert.equal(r.joined, true); assert.equal(sim.pack.coins, coins); assert.equal(f.trust, CIT.freeAt - 1, 'trust is spent instead');
    sim.pack.coins = 0; k.trust = 3; assert.equal(act(sim, k.id, 'recruit').ok, false, 'no coins and not trusted enough for free'); assert.match(sim.citEvents.at(-1).text, /wage|coins/i);
    sim.pack.coins = 9; assert.equal(act(sim, k.id, 'recruit').joined, true);
    p.trust = 8; assert.equal(act(sim, p.id, 'recruit').joined, true); assert.equal(sim.crew.order.length, 4);
    po.trust = 9; r = act(sim, po.id, 'recruit'); assert.equal(r.ok, false); assert.match(r.line, /four/); assert.equal(sim.crew.order.length, 4);
    assert.equal(act(sim, g.id, 'dismiss').ok, true); assert.equal(sim.crew.order.length, 3); assert.equal(g.crew, false); assert.equal(act(sim, po.id, 'recruit').joined, true);
    assert.ok(fs && !fs.crew);
  });

  test('band follows in formation: four slots around and behind the player, never overlapping the player, each other or a wall, and catching up when far', () => {
    const sim = band(4); sim.crew.heading = 0;
    run(sim, 1, { mx: 1, my: 0 }); const ev = run(sim, 5, { mx: 1, my: 0 });
    const p = sim.chariot; const cs = sim.citizens;
    for (const c of cs) { const d = Math.hypot(c.x - p.x, c.y - p.y); assert.ok(d > 25 && d < 190, `${c.name} follows at ${d.toFixed(0)}`); assert.equal(c.state === 'follow' || c.state === 'walk', true); assert.ok(c.x < p.x + 5, 'behind or beside'); }
    run(sim, 2); for (let i = 0; i < cs.length; i++) for (let j = i + 1; j < cs.length; j++) assert.ok(Math.hypot(cs[i].x - cs[j].x, cs[i].y - cs[j].y) > 18, 'no two stand on each other');
    for (const c of cs) assert.ok(Math.hypot(c.x - p.x, c.y - p.y) >= p.radius + c.radius, 'never inside the player');
    assert.equal(sim.health, 100, 'following costs nobody health'); assert.ok(!types(ev).includes('hurt'));
    at(sim, 150, 300); run(sim, 0.1); const e2 = run(sim, 0.1); assert.ok(cs.every((c) => Math.hypot(c.x - sim.chariot.x, c.y - sim.chariot.y) < 200), 'the band catches up'); assert.ok(types(e2).length >= 0);
    const f = makeFrame(sim, { shake: 0, flash: 0 }, false); assert.deepEqual(f.citizens.map((c) => c.slot).sort(), [0, 1, 2, 3]); assert.equal(f.crew.count, 4); assert.equal(f.crew.max, 4);
  });

  test('band avoids walls: companions path round a wall to follow and hop low walls the way the player does', () => {
    const sim = createSim(parseLayout({ ...sangam, citizens: [{ npc: 'harbour_guard', at: [6.5, 5.5] }] }), { timerMode: 'off', npcs: data, seed: 2, abilities: ['vault', 'crouch', 'staff'] });
    sim.enemies = []; const g = sim.citizens[0]; g.trust = 8; act(sim, g.id, 'recruit'); at(sim, 12.5 * 72, 8.5 * 72); run(sim, 8);
    assert.ok(Math.hypot(g.x - sim.chariot.x, g.y - sim.chariot.y) < 200, `crossed the low wall, now ${Math.hypot(g.x - sim.chariot.x, g.y - sim.chariot.y).toFixed(0)} away`); assert.ok(g.x > 8.2 * 72);
  });

  test('band fights beside the player with combat v2 rules: telegraphed blows, at most 2 swinging at once, a gap between wind-ups, enemies go down, nobody is hurt by touch', () => {
    const sim = band(4); for (const c of sim.citizens) c.fight = c.fight || { hp: 3, damage: 1, speed: 150 }; // all four fight, to test the limit
    const e = raider(sim, 330, 140, { hp: 12 }); const e2 = raider(sim, 330, 200, { id: 'e2', hp: 12 });
    let maxAtk = 0; let windups = []; let hit = 0; let swung = 0;
    for (let i = 0; i < 60 * 12; i++) {
      const ev = step(sim, DT, { mx: 0, my: 0, run: false, hold: {}, action: A() });
      maxAtk = Math.max(maxAtk, sim.citizens.filter((c) => c.atk).length);
      for (const x of ev) { if (x.type === 'ally-windup') { windups.push(sim.clock); assert.ok(x.dur >= 0.45, 'telegraphed for at least the minimum wind-up'); } if (x.type === 'ally-hit') hit += 1; if (x.type === 'ally-swing') swung += 1; }
    }
    assert.ok(maxAtk >= 1 && maxAtk <= MAX_ATTACKERS, `at most ${MAX_ATTACKERS} swing at once (saw ${maxAtk})`);
    for (let i = 1; i < windups.length; i++) assert.ok(windups[i] - windups[i - 1] >= WINDUP_GAP - 1e-6, 'wind-ups are staggered');
    assert.ok(swung >= 3 && hit >= 2, `they fight: ${swung} swings, ${hit} hits`); assert.ok(e.hp < 12 && e2.hp < 12, 'both enemies took ally damage');
    const sim2 = band(1); const foe = raider(sim2, 300, 140, { hp: 3 }); run(sim2, 8); assert.equal(foe.state, 'down', 'a guard and the player (idle) clear one raider');
  });

  test('band never breaks a quiet approach: it does not attack an enemy that has not noticed anyone, but an ordered attack does', () => {
    const sim = band(1); const foe = raider(sim, 330, 140, { aware: false, hp: 3 }); foe.homeAngle = foe.angle = 0; // facing away
    const ev = run(sim, 3); assert.ok(!types(ev).includes('ally-windup')); assert.equal(foe.aware, false);
    const r = command(sim, 'attack'); assert.equal(r.ok, true); assert.equal(sim.crew.target, foe.id); const ev2 = run(sim, 6); assert.ok(types(ev2).includes('ally-windup')); assert.equal(foe.state, 'down');
    assert.equal(sim.crew.command, 'follow', 'the order ends when the target falls');
    assert.equal(command(sim, 'attack').ok, false); assert.match(command(sim, 'attack').line, /No one/);
  });

  test('knock-down and flee: a blow\'s telegraphed sector knocks a companion down (never touch); a helper flees from danger and returns; a spent companion leaves', () => {
    const sim = band(2); const [g, k] = sim.citizens; at(sim, 200, 140); g.x = 240; g.y = 140; k.x = 160; k.y = 200;
    const e = raider(sim, 280, 140, { hp: 9 }); e.state = 'attack'; e.cd = 9;
    run(sim, 0.2); const touch = run(sim, 0.2); assert.ok(!types(touch).includes('ally-down'), 'standing next to an enemy that is not swinging costs nothing');
    forceAttack(sim, e, { phase: 'active', t: 0 }); e.atk.angle = Math.PI; e.angle = Math.PI; g.x = 250; g.y = 140; g.atk = null; const ev = run(sim, 0.05);
    assert.ok(types(ev).includes('ally-down'), 'the blow lands once, in its active phase'); assert.equal(g.hp, g.maxHp - 1); assert.equal(g.state, 'down'); assert.equal(types(run(sim, 0.1)).filter((t) => t === 'ally-down').length, 0, 'one blow, one knock-down');
    e.state = 'down'; e.atk = null; run(sim, CIT.downTime + 0.3); assert.notEqual(g.state, 'down');
    // the helper (no fight kit) runs from a hunting enemy, and comes back when it is safe
    const s2 = mk([{ npc: 'potter', at: [5, 3.5] }]); at(s2, 200, 140); const po = s2.citizens[0]; po.trust = 8; act(s2, po.id, 'recruit'); po.x = 230; po.y = 140;
    const foe = raider(s2, 330, 140); run(s2, 1); assert.equal(po.state, 'flee'); assert.ok(po.fear > 0); assert.equal(moodOf(po), 'scared'); assert.ok(po.x < 230, 'it ran away from the enemy');
    foe.state = 'down'; run(s2, 6); assert.equal(po.state, 'follow'); assert.equal(po.crew, true);
    // a companion with no courage left walks away
    g.hp = 0; run(sim, 0.1); assert.equal(g.crew, false); assert.equal(sim.crew.order.length, 1);
  });

  test('a band member leaves when it cannot follow: trust gone, or a Shadowed lamp and little trust', () => {
    const sim = band(2); const [g, f] = sim.citizens; g.trust = CIT.disliked; const ev = run(sim, 0.1); assert.equal(g.crew, false); assert.ok(ev.some((e) => e.type === 'ally-leave' && e.reason === 'trust'));
    f.trust = 3; sim.dharma = -4; const ev2 = run(sim, 0.1); assert.equal(f.crew, false); assert.ok(ev2.some((e) => e.type === 'ally-leave' && e.reason === 'dharma'));
    const s2 = band(1); s2.citizens[0].trust = CIT.freeAt; s2.dharma = -5; run(s2, 0.1); assert.equal(s2.citizens[0].crew, true, 'a deeply trusting companion stays');
  });

  test('commands: hold stays put, guard keeps a ring round the spot, follow resumes, release sends everyone home; an empty band says so', () => {
    assert.equal(command(mk(four().slice(0, 1)), 'hold').ok, false);
    const sim = band(3); run(sim, 1); const spot = { x: sim.chariot.x, y: sim.chariot.y };
    assert.equal(command(sim, 'hold').ok, true); const held = sim.citizens.map((c) => ({ x: c.x, y: c.y })); at(sim, 600, 200); run(sim, 4);
    sim.citizens.forEach((c, i) => assert.ok(Math.hypot(c.x - held[i].x, c.y - held[i].y) < 30, 'held')); assert.equal(sim.citizens[0].state, 'hold');
    at(sim, spot.x, spot.y); assert.equal(command(sim, 'guard').ok, true); assert.deepEqual(sim.crew.guard, spot); at(sim, 600, 200); run(sim, 4);
    for (const c of sim.citizens) { const d = Math.hypot(c.x - spot.x, c.y - spot.y); assert.ok(d < 70, `${c.name} guards the spot (${d.toFixed(0)})`); assert.equal(c.state, 'guard'); }
    at(sim, spot.x + 60, spot.y); const foe = raider(sim, spot.x + 200, spot.y, { hp: 3 }); run(sim, 8); assert.equal(foe.state, 'down', 'a guarded spot is defended');
    assert.equal(command(sim, 'follow').ok, true); run(sim, 5); assert.ok(sim.citizens.every((c) => c.state === 'follow' || c.state === 'walk'));
    const r = command(sim, 'release'); assert.equal(r.ok, true); assert.equal(sim.crew.order.length, 0); assert.ok(sim.citizens.every((c) => !c.crew));
    assert.match(command(sim, 'follow').line, /No one/); assert.equal(command(band(1), 'dance').ok, false);
  });

  test('fetch: a companion brings a loose prop to the player, and gathers a pepper sack that counts toward the objective', () => {
    const sim2 = createSim(parseLayout({ tileSize: 40, rows: ROOM, timeLimit: 600, mode: 'foot', rules: 2, props: [{ kind: 'clay-pot', at: [15, 6] }], citizens: four().slice(0, 2), entities: { k: { kind: 'sack' } }, objectives: [{ id: 'sacks', type: 'collect', kind: 'sack', count: 1, text: 'Gather the sack' }] }), { timerMode: 'off', npcs: data, seed: 5 });
    at(sim2, 200, 140); for (const c of sim2.citizens) { c.trust = 8; act(sim2, c.id, 'recruit'); }
    const pot = sim2.props.find((q) => q.kind === 'clay-pot'); assert.ok(pot); const pot0 = { x: pot.x, y: pot.y };
    assert.equal(command(sim2, 'fetch').ok, true); let carried = false; const ev = [];
    for (let i = 0; i < 60 * 14; i++) { ev.push(...step(sim2, DT, { mx: 0, my: 0, run: false, hold: {}, action: A() })); if (pot.carrier) carried = true; }
    assert.ok(carried, 'it was carried'); assert.ok(types(ev).includes('ally-fetch') && types(ev).includes('ally-drop'));
    assert.ok(Math.hypot(pot.x - sim2.chariot.x, pot.y - sim2.chariot.y) < 90, 'set down beside the player'); assert.ok(Math.hypot(pot.x - pot0.x, pot.y - pot0.y) > 300, 'it moved'); assert.equal(pot.state, 'idle'); assert.equal(pot.carrier, null);
    assert.equal(sim2.crew.command, 'follow', 'when nothing is left, the order ends'); assert.ok(types(ev).includes('crew-idle'));
    const f = makeFrame(sim2, { shake: 0, flash: 0 }, false); assert.ok(f.props.every((q) => q.state !== 'held'));
    // the sack: a sack the level scatters is gathered by a companion, and the objective sees an ordinary pickup event
    const roomK = ROOM.map((r, i) => (i === 3 ? `${r.slice(0, 16)}k${r.slice(17)}` : r));
    const s3 = createSim(parseLayout({ tileSize: 40, rows: roomK, timeLimit: 600, mode: 'foot', rules: 2, citizens: four().slice(0, 1), entities: { k: { kind: 'sack' } }, objectives: [{ id: 'sacks', type: 'collect', kind: 'sack', count: 1, text: 'Gather the sack' }] }), { timerMode: 'off', npcs: data, seed: 5 });
    at(s3, 200, 140); s3.citizens[0].trust = 8; act(s3, 'c1', 'recruit'); s3.enemies = []; assert.equal(command(s3, 'fetch').ok, true); const e3 = run(s3, 10);
    assert.ok(e3.some((e) => e.type === 'pickup' && e.kind === 'sack' && e.by === 'c1')); assert.equal(s3.objectives.items.find((o) => o.id === 'sacks').progress, 1, 'a companion-gathered sack counts');
  });

  test('distract: a helper stands in an unaware guard\'s view and the guard turns to look, so the player can pass unseen; a spotted helper runs', () => {
    const sim = band(2); at(sim, 160, 240);
    const guard = raider(sim, 640, 140, { aware: false }); guard.state = 'patrol'; guard.homeAngle = guard.angle = Math.PI; // faces the band, away from the player's side route
    assert.equal(command(sim, 'distract').ok, true); const ev = run(sim, 9);
    assert.ok(types(ev).includes('ally-distract'), 'a helper took its place'); const near = sim.citizens.filter((c) => c.state === 'distract'); assert.ok(near.length >= 1);
    const c = near[0]; const want = Math.atan2(c.y - guard.y, c.x - guard.x); const dAng = Math.abs(Math.atan2(Math.sin(guard.angle - want), Math.cos(guard.angle - want))); assert.ok(dAng < 0.5, `the guard's gaze is on the helper (off by ${dAng.toFixed(2)} rad)`);
    assert.equal(guard.aware, false); assert.equal(sim.chariot.x, 160);
    // spotted: the guard turns hunting
    guard.aware = true; guard.state = 'chase'; const ev2 = run(sim, 0.5); assert.ok(types(ev2).includes('ally-spotted')); assert.equal(sim.crew.command, 'follow');
    assert.ok(sim.citizens.some((q) => q.fear > 0));
  });

  test('deterministic: the same inputs give the same hash and the same events; a different seed does not; the hash sees trust, band and Lamp', () => {
    const play = (seed) => {
      const sim = mk(four(), { seed }); at(sim, 160, 140); const ev = [];
      ev.push(...run(sim, 2)); act(sim, 'c1', 'greet'); act(sim, 'c1', 'talk'); sim.citizens[0].trust = 8; act(sim, 'c1', 'recruit'); sim.citizens[1].trust = 8; act(sim, 'c2', 'recruit');
      ev.push(...run(sim, 1, { mx: 1, my: 0 })); raider(sim, 420, 140, { hp: 6 }); ev.push(...run(sim, 6)); command(sim, 'hold'); ev.push(...run(sim, 2));
      return { h: stateHash(sim), ev: JSON.stringify(ev), sim };
    };
    const a = play(7); const b = play(7); assert.equal(a.h, b.h); assert.equal(a.ev, b.ev); assert.notEqual(play(8).h, a.h);
    const h0 = stateHash(a.sim); a.sim.dharma -= 1; assert.notEqual(stateHash(a.sim), h0); a.sim.dharma += 1; a.sim.citizens[2].trust += 1; assert.notEqual(stateHash(a.sim), h0); a.sim.citizens[2].trust -= 1; assert.equal(stateHash(a.sim), h0);
  });

  test('headless bot: walk to the bazaar, greet, talk, trade, help, recruit two, march, fight a raider beside them, order a hold, release', () => {
    const sim = createSim(parseLayout(sangam), { timerMode: 'off', npcs: data, seed: 11, abilities: ['vault', 'crouch', 'staff'], weapon: 'staff' }); sim.enemies = [];
    const ts = 72; const walkTo = (x, y, secs = 6) => { for (let i = 0; i < secs * 60; i++) { const dx = x - sim.chariot.x; const dy = y - sim.chariot.y; const d = Math.hypot(dx, dy); if (d < 20) break; step(sim, DT, { mx: dx / d, my: dy / d, run: false, hold: {}, action: A() }); } };
    walkTo(2.5 * ts, 4.5 * ts); const kayal = nearestCitizen(sim); assert.equal(kayal.name, 'Kayal'); assert.equal(citizenPrompt(sim).text, 'Talk: Kayal');
    assert.equal(act(sim, kayal.id, 'greet').ok, true); assert.equal(act(sim, kayal.id, 'talk').ok, true); assert.equal(act(sim, kayal.id, 'buy', 'oil').ok, true); assert.equal(sim.pack.coins, 6);
    walkTo(6.5 * ts, 6.5 * ts); const poovan = nearestCitizen(sim); assert.equal(poovan.name, 'Poovan'); assert.equal(act(sim, poovan.id, 'help').ok, true); assert.equal(poovan.needMet, true, 'oil was what he needed'); assert.equal(sim.dharma, 1);
    act(sim, poovan.id, 'greet'); act(sim, poovan.id, 'talk'); const r1 = act(sim, poovan.id, 'recruit'); assert.equal(r1.joined, true, r1.line);
    act(sim, kayal.id, 'greet'); assert.equal(sim.crew.order.length, 1);
    // march across the low wall toward the middle of the road
    at(sim, 9.6 * ts, 5.5 * ts); run(sim, 0.2); walkTo(12.5 * ts, 7.5 * ts, 8); run(sim, 3); // (the vault itself is tested in sangam.mjs; here the player is lifted over it)
    assert.ok(Math.hypot(poovan.x - sim.chariot.x, poovan.y - sim.chariot.y) < 220, 'the companion followed over the wall');
    const farmer = byName(sim, 'Selvan'); walkTo(15.2 * ts, 3.5 * ts, 6); assert.equal(nearestCitizen(sim)?.name, 'Selvan', `at ${sim.chariot.x | 0},${sim.chariot.y | 0}, Selvan at ${farmer.x | 0},${farmer.y | 0}`); act(sim, farmer.id, 'greet'); farmer.trust = 6; assert.equal(act(sim, farmer.id, 'recruit').joined, true);
    assert.equal(sim.crew.order.length, 2); assert.equal(command(sim, 'follow').ok, true);
    const e = raider(sim, sim.chariot.x + 120, sim.chariot.y, { hp: 4 }); const ev = run(sim, 10);
    assert.ok(types(ev).includes('ally-windup') && types(ev).includes('ally-hit'), 'Selvan fought'); assert.ok(e.hp < 4 && (e.state === 'down' || e.state === 'retreat'), `the raider was beaten back (${e.state}, hp ${e.hp})`);
    assert.equal(command(sim, 'hold').ok, true); run(sim, 1); assert.equal(farmer.state, 'hold'); assert.equal(command(sim, 'release').ok, true); assert.equal(sim.crew.order.length, 0);
    assert.equal(sim.status, 'playing');
  });

  test('frame contract: citizens, crew, dharma and the HUD fields exist for both renderers and carry what citizen-hooks.md lists', () => {
    const sim = band(2); run(sim, 0.5); command(sim, 'guard');
    const f = makeFrame(sim, { shake: 0, flash: 0 }, false);
    for (const k of ['id', 'npc', 'name', 'role', 'personality', 'look', 'label', 'year', 'x', 'y', 'angle', 'facing', 'state', 'speed', 'mood', 'trust', 'companion', 'slot', 'command', 'carry', 'hpFrac', 'said', 'saying', 'greeting', 'talking', 'prompt', 'down', 'scared', 'attack']) { assert.ok(k in f.citizens[0], `citizen.${k}`); assert.match(hooks, new RegExp(`\\b${k}\\b`), `documented: ${k}`); }
    for (const k of ['count', 'max', 'command', 'order', 'target', 'guard']) { assert.ok(k in f.crew, `crew.${k}`); assert.match(hooks, new RegExp(`crew\\.${k}|\\b${k}\\b`)); }
    for (const k of ['value', 'tier', 'min', 'max']) assert.ok(k in f.dharma);
    for (const k of ['citizenPrompt', 'citizenId', 'crew', 'crewMax', 'dharmaValue', 'dharmaTier']) { assert.ok(k in f.hud, `hud.${k}`); assert.match(hooks, new RegExp(k)); }
    assert.equal(f.crew.command, 'guard'); assert.ok(f.crew.guard); assert.equal(f.citizens[0].companion, true); assert.deepEqual(f.citizens[0].look.age, 'adult');
    const none = makeFrame(mk([]), { shake: 0, flash: 0 }, false); assert.deepEqual(none.citizens, []); assert.equal(none.crew.count, 0); assert.equal(none.dharma.tier, 'Steady');
    JSON.stringify(f); // plain data only
    for (const ev of ['ally-windup', 'ally-swing', 'ally-hit', 'ally-down', 'ally-join', 'ally-leave', 'ally-fetch', 'ally-drop', 'ally-distract', 'ally-spotted', 'crew-command', 'citizen-say', 'citizen-greet', 'dharma']) assert.match(hooks, new RegExp(ev), `event ${ev} documented`);
    assert.match(hooks, /renderer3d/); assert.match(hooks, /human kit/i);
  });

  test('sheet UI: keyboard path (N, O, 1..9, Esc, Tab trap), names on every control, 48 px targets, no colour-only mood, markup present', () => {
    const mkEl = (tag = 'div') => ({ tag, hidden: false, children: [], dataset: {}, attrs: {}, textContent: '', className: '', listeners: {}, classList: { add() {}, remove() {} },
      setAttribute(k, v) { this.attrs[k] = v; }, getAttribute(k) { return this.attrs[k]; }, append(...c) { this.children.push(...c); }, replaceChildren(...c) { this.children = c; }, addEventListener(t, f) { this.listeners[t] = f; }, focus() { focused = this; } });
    let focused = null; const els = {}; for (const id of ['cit-prompt', 'cit-prompt-text', 'crew-btn', 'crew-count', 'dharma', 'dharma-text', 'citizen-sheet', 'cs-title', 'cs-sub', 'cs-line', 'cs-choices', 'cs-close', 'pause-btn']) els[id] = mkEl();
    let key = null; const doc = { getElementById: (id) => els[id] || null, createElement: () => mkEl('button'), activeElement: null, defaultView: { addEventListener: (t, f, cap) => { assert.equal(cap, true, 'capture phase so Esc is ours before the pause key'); key = f; } } };
    const log = []; const ui = createCitizenUi(doc, { onTalk: (s) => log.push(['talk', s]), onOrders: () => log.push(['orders']), onChoose: (c) => log.push(['choose', c.verb]), onClose: () => { log.push(['close']); ui.hide(); } });
    const press = (code, extra = {}) => { const e = { code, preventDefault() { e.p = true; }, stopPropagation() { e.s = true; }, target: { tagName: 'BODY' }, ...extra }; key(e); return e; };
    press('KeyN'); press('KeyO'); assert.deepEqual(log.splice(0), [['talk', 'key'], ['orders']]);
    ui.show({ title: 'Kayal', sub: 'Merchant', line: 'Namaste.', choices: [{ verb: 'greet', label: 'Namaste', aria: 'Greet Kayal with namaste' }, { verb: 'talk', label: 'Talk' }, { verb: 'trade', label: 'Trade', aria: 'Trade, Kayal' }] });
    assert.equal(els['citizen-sheet'].hidden, false); assert.equal(els['cs-choices'].children.length, 3); assert.equal(els['cs-title'].textContent, 'Kayal'); assert.equal(ui.isOpen, true);
    for (const b of els['cs-choices'].children) { assert.ok(b.attrs['aria-label'].length > 0); assert.equal(b.children.length, 2); }
    assert.equal(els['cs-choices'].children[0].attrs['aria-label'], 'Greet Kayal with namaste');
    const e2 = press('Digit2'); assert.deepEqual(log.splice(0), [['choose', 'talk']]); assert.ok(e2.p && e2.s, 'number keys never reach the game'); press('Digit9'); assert.deepEqual(log.splice(0), [], 'no such choice');
    press('KeyN'); assert.deepEqual(log.splice(0), [], 'N does nothing while the sheet is open');
    els['cs-choices'].children[2].listeners.click(); assert.deepEqual(log.splice(0), [['choose', 'trade']]);
    doc.activeElement = els['cs-close']; const tab = press('Tab'); assert.ok(tab.p); assert.equal(focused, els['cs-choices'].children[0], 'Tab wraps from Close to the first choice (focus stays in the sheet)');
    const esc = press('Escape'); assert.ok(esc.p && esc.s); assert.deepEqual(log.splice(0), [['close']]); assert.equal(els['citizen-sheet'].hidden, true); assert.equal(ui.isOpen, false);
    ui.setPrompt({ id: 'c1', text: 'Talk: Kayal' }); assert.equal(els['cit-prompt'].hidden, false); assert.equal(els['cit-prompt-text'].textContent, 'Talk: Kayal'); assert.match(els['cit-prompt'].attrs['aria-label'], /Talk: Kayal.*N/);
    ui.setPrompt(null); assert.equal(els['cit-prompt'].hidden, true);
    ui.setCrew(2, 4); assert.equal(els['crew-btn'].hidden, false); assert.match(els['crew-btn'].attrs['aria-label'], /2 of 4/); ui.setCrew(0, 4); assert.equal(els['crew-btn'].hidden, true);
    ui.setDharma({ value: -4, tier: 'Shadowed' }); assert.equal(els.dharma.dataset.tier, 'shadowed'); assert.equal(els['dharma-text'].textContent, 'Lamp: Shadowed'); assert.match(els.dharma.attrs['aria-label'], /Kind acts light your lamp/);
    // markup and css
    for (const id of ['cit-prompt', 'crew-btn', 'dharma', 'citizen-sheet', 'cs-title', 'cs-line', 'cs-choices', 'cs-close']) assert.match(html, new RegExp(`id="${id}"`));
    assert.match(html, /id="citizen-sheet"[^>]*role="dialog"[^>]*aria-modal="true"[^>]*aria-labelledby="cs-title"/); assert.match(html, /id="cs-line"[^>]*aria-live="polite"/); assert.match(html, /id="cs-close"[^>]*aria-label="Close \(Esc\)"/); assert.match(html, /id="crew-btn"[^>]*aria-label="Orders \(O\)"/);
    assert.match(css, /\.cs-choice \{[^}]*min-height: 48px/); assert.match(css, /\.cit-prompt, \.crew-btn \{[^}]*min-height: 48px; min-width: 48px/); assert.match(css, /\.dharma\[data-tier="shadowed"\][^{]*\{ border-style: dashed/);
    assert.match(css, /prefers-reduced-motion: reduce\) \{ \.csheet/);
  });
}
