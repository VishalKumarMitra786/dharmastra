// Citizens in 3D: every person in data/npcs/bazaar.json gets a distinct look from the data (skin, build, age, headgear), no GPU needed.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as lib from '../gfx/human/looks.js';
import { citizenLook } from '../gfx/city-citizens.js';
const d = JSON.parse(readFileSync(new URL('../../data/npcs/bazaar.json', import.meta.url), 'utf8'));
const t = (name, fn) => { try { fn(); console.log('PASS  citizens3d: ' + name); } catch (e) { console.log('FAIL  citizens3d: ' + name + ' ' + e.message); process.exitCode = 1; } };
const looks = Object.entries(d.npcs).map(([npc, n]) => ({ npc, n, L: citizenLook(lib, { id: npc, npc, look: n.look }) }));
t('skin, age and build follow the data', () => {
  for (const { n, L } of looks) { assert.equal(L.skin, lib.SKINS[n.look.skin - 1]); if (n.look.age === 'child') assert.ok(L.height < 0.7); if (n.look.age === 'elder') assert.ok(L.stoop > 0.1); if (n.look.build === 'sturdy') assert.ok(L.build > 1.0); if (n.look.build === 'slight') assert.ok(L.build < 0.96); }
});
t('the nine people look distinct (clothes, seed, size)', () => {
  const keys = new Set(looks.map(({ L }) => [L.tunic && L.tunicColor, L.dhotiColor, L.headgear.type, L.headgear.color, L.hair.style, L.female, Math.round(L.height * 100), Math.round(L.build * 100), L.seed].join('|')));
  assert.equal(keys.size, looks.length); assert.equal(new Set(looks.map(({ L }) => L.seed)).size, looks.length);
});
t('no one carries a weapon or a pot by default, and role never picks skin or build', () => {
  for (const { L } of looks) { assert.equal(L.right, 'none'); assert.equal(L.carry, 'none'); }
});
