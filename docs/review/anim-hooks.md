# Animation hooks: what the animator needs from the sim and the renderer
Owner of this file: animator. Code: `src/gfx/human/anim.js`, `src/gfx/human/clips/plan.js`, the pose part of `src/gfx/human/index.js` (`H.update`). Nothing here is needed for the game to run; each item makes a motion better.

## ctx fields `H.update(dt, ctx)` already reads (renderer3d.js sends the first group today)
`state, speed (game units/s), time, weapon, reduced, moving, guard, hitstop, look {yaw,pitch,amount}, listen, windup, u, attackName, chain, draw, atk, stateT, hitDir, turnRate (rad/s), dodgeDur`.

## Wanted from `src/renderer3d.js` (not edited by the animator)
1. **Hero hit direction.** `drivePlayer` never sets `ctx.hitDir`, so every hero hit plays `hit_front`. Pass `hitDir` (radians the blow came from, 0 = front, pi/2 = from the left, pi = behind) for the hero as `en.hitDir` is done for enemies.
2. **Knockdown and get-up.** Send `state: 'knockdown'` (stateT = seconds since the fall began, clip is 1.2 s) and then `'getup'` (1.8 s) for a hero or enemy that is thrown down and rises again. `'down'` still plays the 1.7 s `death` clip. Needs a sim flag such as `player.knocked` / `enemy.state === 'knocked'`.
3. **Pick-up, throw, drop, give, take.** Send `state: 'pickup' | 'throw' | 'drop' | 'give' | 'take'` with `stateT` from the event time (`prop-pickup`, `prop-throw`, `prop-drop`). For `throw` add `underhand: true` for light props (pot, stone, lamp) and false for long ones. The clips carry markers (`w`, `a`) and last 1.1 to 1.5 s; the release frame is at 0.5 to 0.64 s, so the sim should spawn the thrown prop then (or the renderer can read `CLIPS.get('throw_over').extras.a`).
4. **Greeting and push.** `state: 'namaste'` (3 s), `'nod'` (1 s), `'push'` while moving a crate. Citizens now pick these themselves when standing (see 7), but a scripted greeting from a mission should send them.
5. **Citizens.** In the crowd loop (`n.H.update(...)`) please also pass:
   - `turnRate` (heading change in rad/s, same as the enemies) so walkers lean into corners;
   - `look` toward the player when within about 3 m (`lookAt(...)` as for enemies), `amount` 0.6;
   - a per-citizen `speed` that differs by person (for example `n.speed * (0.8 + 0.4 * hash(id))`). The animation now matches stride to speed for any value, so different speeds look different instead of sliding. Today all citizens on a street walk at one speed.
   - `listen: true` for the citizen being talked to.
6. **Equipment.** The pose layer now decides which hand is busy from the look (`L.left` and `L.right`); no ctx needed.
7. Standing citizens (roles townsperson, keeper, elder) choose their own idle: talk, listen, nod, namaste, crowd_a/b/c, every 4.5 to 9 s, per person. They only do this when `state` is `idle` or `talk`, speed is 0 and `reduced` is false.

## Cost notes
Hem and hair springs run only at `lod 0` (hem) and `lod < 2` (hair); `setLod` by distance as now. Weapon inertia and overlap springs run at `lod < 2`. Nothing runs for far people.
