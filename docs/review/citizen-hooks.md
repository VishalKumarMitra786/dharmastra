# Citizens and companions: frame contract for the 3D and 2D renderers and the HUD

Rules and numbers: `src/citizens.js`. People and lines: `data/npcs/bazaar.json` (all Invented, Legend; the file lists its History and Tradition notes). Menu and prompts: `src/citizen-ui.js`. Try it on The Pepper Road (`?mission=sangam-staff`): nine people stand along the road. Keys: N talks to the nearest person, O opens orders for the band.

Every item below is already in `frame` (built by `makeFrame`, documented in the `src/renderer.js` header) and in events. Plain data only. A level without citizens has `frame.citizens = []`, `frame.crew.count = 0`.

## How the player uses it
- Approach: within 84 units with a clear line, `frame.hud.citizenPrompt` reads "Talk: Kayal" (a button, 48 px, also key N). The prompt never shows for a companion, a scared person or while the sheet is open.
- Sheet (pauses the world and the level clock): Namaste, Talk, Ask, Trade, Help, Give, Take, Join me (only the ones that apply, never greyed). Number keys 1 to 9 pick, Esc closes, Tab stays in the sheet. Orders (O): Follow, Hold, Attack, Fetch, Guard, Distract, Release all.
- Consequences are visible: mood word and trust in the sheet header, the person turns away or runs, the Lamp of Dharma chip (`Lamp: Dim`, flame height and a dashed edge, never colour alone), prices change with the lamp, captions for every event.

## frame.citizens[] (one per person; companions included)
`id`, `npc` (archetype id), `name`, `role` (merchant, farmer, guard, priest, child, elder, porter, potter), `personality`, `look {age: child|adult|elder, build: slight|average|sturdy, skin 1..6, garment, headgear}`, `label` and `year` (Invented, Legend), `x`, `y`, `angle`, `facing` (same value), `state`, `speed` (units per second, drive the walk cycle), `mood` (calm, warm, wary, scared, angry), `trust` (-5..10), `companion`, `slot` (0..3 or -1), `command` (the band's order, only for a companion), `carry` (prop kind in hand or null), `hpFrac`, `said` (the current spoken line, '' when quiet) and `saying`, `greeting` (0..1 while the namaste pose plays, 0 otherwise), `talking` (the sheet is open for this person: face the player), `prompt` (the one the approach prompt names), `down`, `scared`, `protectedRole` (child, elder, priest), `attack`.

`state` is one of: `idle`, `walk`, `talk`, `refuse` (turned away), `flee`, `down` (knocked down, lies still), `follow`, `hold`, `guard`, `fetch`, `distract`, `dodge` (stepping out of a blow's sector), `fight` (closing on a target), and, during a companion's own blow, `windup`, `active`, `recover`.

`attack`: `null` or `{phase: windup|active|recover, phaseT 0..1, reach, halfArc, angle}`. A companion's blow is telegraphed exactly like an enemy's: draw a raised arm or tool and a ground wedge of `reach` and `halfArc` that fills during `windup`, and a clear swing during `active`. Nothing hurts by contact: only an enemy's active-phase sector or a companion's own active sector does anything.

## frame.crew, frame.dharma, frame.hud
- `frame.crew`: `{count, max (4), command: follow|hold|attack|fetch|guard|distract, order [ids in slot order], target (enemy id when command is attack, else null), guard {x, y} or null}`. Draw a dashed ring at `crew.guard` (radius 46) while the order is guard, and a marker on the enemy named by `crew.target`.
- `frame.dharma`: `{value -6..6, tier: Radiant|Bright|Steady|Dim|Shadowed, min, max}`.
- `frame.hud`: `citizenPrompt` (text or ''), `citizenId`, `crew` (companions now), `crewMax`, `dharmaValue`, `dharmaTier`.
- A carried prop is an ordinary entry in `frame.props` (`state: 'idle'`) that moves with its carrier; also `citizens[].carry` names its kind. Draw it in the carrier's hands when `carry` is set (the prop entry's x, y is a hand-height offset in front of the carrier).

## Events (all in `frame.events`, with `x`, `y`)
`citizen-say {id, speaker, text}` (a spoken line, 80 characters or fewer: show the bubble and read it), `citizen-greet {id, first}` (play the namaste pose: hands joined at the chest, a small bow; `first` means they greeted first), `citizen-refuse {id}` (turn away), `citizen-bark {id}`, `citizen-trade {id, item, price}`, `citizen-give {id, item}`, `citizen-take {id, item, theft}`, `citizen-help {id, item}`, `dharma {value, delta, tier, why}` (flare or dim the lamp chip), `ally-join {id, name, n}`, `ally-leave {id, name, reason: hurt|dharma|trust|sent}`, `ally-windup {id, dur}` (start the raised-arm pose, `dur` seconds), `ally-swing {id}`, `ally-hit {id, by, dmg}` (the enemy `id` was struck by companion `by`: same hit puff as `hit-enemy`), `ally-whiff {id}`, `ally-down {id, crew, hp, from, dir}` (knocked down by enemy `from`, fall away from `dir`), `ally-fetch {id, kind}` (picked up a prop or sack), `ally-drop {id, kind}`, `ally-distract {id, target}` (waving, drawing a guard's eye), `ally-spotted {id}` (the guard turned hunting: the helper runs), `ally-catchup {id}` (the band was too far behind and was moved to its slot: do not tween), `crew-command {verb, n, target}`, `crew-idle`, `crew-clear`. Companion kills raise the normal `enemy-down` event and companion-gathered sacks the normal `pickup` event (with `by`).

## Hooks left for src/renderer3d.js (not done here: another agent owns it and src/gfx/human/*)
1. Draw each `frame.citizens[]` entry with the human kit (`src/gfx/human/*`): `look.age` picks child, adult or elder proportions, `look.build` the build, `look.skin` one of six tones, `look.garment` and `look.headgear` the clothes. Skin tone, build and name are never tied to role. Companions get a visible band marker that is not colour alone (for example a cord on the arm) and the slot number when focused.
2. Walk cycle from `speed` (0 idle, up to 175 when following), turn toward `facing`. States `talk` and `talking` face the player. `refuse`: turn the back and fold the arms. `flee`: run pose. `down`: lie on the ground for the knock-down time (2.2 s), then get up. `distract`: wave an arm. `fetch` with `carry`: carry the prop in both hands or on the shoulder.
3. Companion blow poses from `attack`: raise on `windup` (phaseT), strike on `active`, recover. Use the unarmed or tool kit; companions carry no weapon in the frame.
4. Namaste pose when `greeting` is above 0: hands joined at the chest and a nod; the player's hero should play the same pose on `citizen-greet`.
5. Speech: show `said` in a bubble above the head while `saying` is true (80 characters or fewer); the HUD already puts the line in the caption area and the live region.
6. Ground wedge for `attack` during `windup` (dashed outline, fills as the blow gets closer); a dashed ring at `crew.guard`.
7. `reducedMotion`: no bobbing, no bubble animation; poses may still change.

`src/renderer2d.js` draws a minimal placeholder (round body, a head dot toward `facing`, a double gold ring and slot number for a companion, name and a word for the state, the wedge for a blow, the namaste mark) and `src/minimap.js` a teal diamond (larger with a gold ring for a companion).

## Not done
- Doors do not exist in the world model, so "hold a door" is not implemented; `hold` and `guard` keep a post instead.
- Enemies still go only for the player: a companion is hurt only as a bystander of a telegraphed blow aimed at the player, never targeted on purpose.
- Fruit has no healing effect yet; items are for trade, gifts and needs.
