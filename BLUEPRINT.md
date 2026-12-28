# Limbfall: how the pieces fit

Read this, `src/sim/config.js` and `src/sim/arenas.js` first. The design (rules, look, tests) is in `plan/index.html`.

## Hard rules
- `src/sim/` never imports three.js, touches the DOM, reads the clock or calls `Math.random`. It runs in Node and gives the same result for the same seed and inputs.
- One `sim.step(inputs)` is always 1/60 s. Slow motion and fast-forward change how many steps run, never their size.
- Only the owner of a file edits it (table below). If you need a change in someone else's file, message them or write it in your report. `config.js`, `arenas.js` and this file belong to the lead.
- R and L are the fighter's own right and left, always.
- Red is only for blood.
- Plain ES modules, no new dependencies, no build step beyond Vite. Short code, comments only for the why.

## Graphics rules (all measured by the graphics review)
- Never add, remove or hide a light during play: a new light count recompiles every material and freezes the game for 4 to 6 seconds. Every map has the same fixed pool of lights; change only intensity, colour and position.
- Compile everything on the loading screen (`renderer.compileAsync` for all maps, items and wounds). Without it each map stalls 2 to 3.4 s the first time.
- Patterns, grime and blood are looked up by world position, so moving scenery (rollers, blade, crane beam, signal bar) needs its rest transform for those lookups.
- High quality on the RTX must stay under 8 ms a frame at 2560x1600 (165 Hz screen). Low quality aims for 30 frames a second at 720p on the Intel chip, with pre-drawn scenery.
- Tested savings: no multisampling on the post target, `resolveDepthBuffer = false`, opaque sort by depth, 80-triangle drops without shadows, a 2048 shadow map. Keep the number of buffer-swapping passes even.
- Benchmarks warm up for 60 frames and print the GPU name.

## Simulation
`import { createMatch } from './sim/match.js'`
- `const match = await createMatch({ seed, fighters: ['you','blue','green','pink'], difficulty: 'normal', human: 0 /* or -1 for AI only */, arenas?: ids })`
- `match.step(humanInput)` advances one step, asks the rivals for their input, handles rounds. `match.free()` releases physics.
- `match.wins[i]`, `match.round`, `match.phase` ('countdown' | 'fight' | 'over' | 'matchover'), `match.phaseTime`, `match.winner` (index or -1), `match.arena` (id), `match.sim` (the current round).
- `createSim({ seed, arena, fighters })` in `src/sim/sim.js` is one round: `sim.step(inputs[])`, `sim.free()`.

Input, one per fighter: `{ move: -1..1, jump, down, aimX, aimY, attack, throw, pickup, utility, kick }`. Buttons are held states; the simulation finds the press itself. aimX/aimY are world coordinates.

Readable state (plain values, refreshed every step):
```
sim.time, sim.arena, sim.rng
sim.fighters[i] = { id, index, alive, x, y /* hip */, vx, vy, dir: 1|-1, onGround, mode: 'run'|'hop'|'crawl', aim /* world radians */, runPhase,
  parts: { armR1: { x, y, a, vx, vy, hp, max, state: 'ok'|'wounded'|'broken'|'gone', root /* for gone parts: the part it was cut at */ }, ... },
  bleeding /* fresh stumps */, weapon: null | { id, ammo, max, uid, x, y, a, charge, cooldown }, utility: null | { id, left, max }, blocking, jetting, trapped, pinned, lastHitBy }
```
A part's x, y is its joint nearest the body (hip for the torso, neck for the head), a = 0 hangs straight down (torso and head: upright). Gone parts keep updating here as loose bodies, so the view always reads all ten parts.
```
sim.items[]  = { uid, id, x, y, a, state: 'warned'|'falling'|'resting'|'thrown', landX, landY, ttl, limb?: { fighter, part } }
sim.shots[]  = { uid, kind: 'rocket'|'nail'|'grenade'|'hook', x, y, a, vx, vy, by, fromX?, fromY?, stuck? }
sim.traps[]  = { uid, x, y, open }
sim.movers   = { crane: { x, y, a }, signal: { x, y, active, warn }, ... }
sim.events[] = this step's events, cleared at the next step
```
Events (all have `t`, most have `x, y`):
`shot {by,item,x,y,a, ends:[{x,y,hit}]}` one entry per pellet, `swing {by,item,a}`, `hit {fighter,part,x,y,a /* direction of travel */,dmg,by,kind:'bullet'|'blade'|'blunt'|'blast'|'saw'|'nail'|'fall'}`, `break {fighter,part}`, `sever {fighter,part,x,y,a,by}`, `death {fighter,by,cause}`, `blast {x,y,r}`, `spark {x,y,a}` bullet on scenery, `block {fighter,x,y}`, `warn {uid,id,x,y}`, `land {uid,id}`, `pickup {by,id}`, `throw`, `empty`, `jump`, `step`, `thud {fighter,v}`, `kick`, `heal {fighter,id}`, `signal`, `trap`, `charge`.

## Who owns what
| Builder | Files |
|---|---|
| Bodies | `src/sim/body.js`, `src/sim/physics.js`, `tests/bodies.test.mjs` |
| Combat | `src/sim/sim.js`, `src/sim/combat.js`, `src/sim/drops.js`, `src/sim/utilities.js`, `tests/combat.test.mjs` |
| Rivals | `src/sim/match.js`, `src/sim/ai.js`, `src/sim/nav.js`, `tests/match.test.mjs` |
| View | `src/gfx.js`, `src/maps.js`, `src/fighter.js`, `src/view/view.js`, `src/view/camera.js`, `src/view/scene*.js` |
| Effects | `src/items.js`, `src/view/effects.js`, `src/view/fx-*.js` |
| Interface | `index.html`, `src/main.js`, `src/hud.js`, `src/ui/*` except audio |
| Sound | `src/ui/audio.js`, `src/ui/audio-*.js`, `tools/listen.mjs` |

### Bodies → Combat
`createPhysics(arena)` in physics.js: Rapier world, platforms, one-way rule, movers, hazards' positions, ray and shape queries.
`createBody(phys, index, x, y)` in body.js, one per fighter:
`body.drive(input, sim)` movement and pose targets; `body.push(vx, vy, part?)` knockback; `body.stagger(seconds)`; `body.sever(part)`; `body.limp(part)`; `body.attach(part)` for a spare limb; `body.die()`; `body.hold(itemDef | null)`; `body.muzzle()` gives `{x, y, a}` of the held weapon's grip; `body.read(target)` writes the fighter fields above; `body.pin(part, seconds)`.
`phys.ray(x, y, a, range, ignoreIndex)` gives hits sorted by distance: `{ x, y, dist, fighter?, part?, solid?, item? }`. `phys.near(x, y, r)` gives `{ fighter, part, dist }[]`. `phys.box(...)` for free objects (items, grenades, loose limbs as clubs).

### View
`createView(canvas, { quality })` in `src/view/view.js` (async), the only thing `main.js` talks to:
- `await view.preload(onProgress)` compiles every map, item, fighter, wound and effect. `view.load(arenaId, fighterIds)` is then instant.
- `view.step(sim)` after every simulation step: stores the previous and current transforms and hands the events to the effects. `view.frame(dt, alpha)` once per drawn frame: interpolates, moves the camera, updates effects, draws.
- `view.screenToWorld(px, py)`, `view.worldToScreen(x, y)`, `view.setQuality('low'|'medium'|'high'|'auto')`, `view.settings({ gore: 0..2, shake: 0..1, flashes: 0..1 })`, `view.resize()`, `view.slowmo(k)`, `view.gpuName`, `view.stats` (ms, draws), `view.free()`.

`src/view/effects.js` is used by view.js: `createEffects(stage, items)` with `load(arenaId)`, `step(sim)`, `frame(dt, alpha, camera)`, `settings(s)`, `preload()`. It draws items, drop beams and class shapes, projectiles, flashes, blood, meat, sparks, smoke, blasts and debris. It asks the stage for light with `stage.flash(x, y, color, strength, seconds)`, which uses the fixed light pool, and shakes the camera with `stage.shake(amount)`.

### Interface
`main.js` owns the loop: fixed steps with interpolation, input, screens. `createHud(root)` in hud.js gives `hud.update(match, view, dt)` and `hud.step(sim)` for events.

### Sound
`createAudio()` in `src/ui/audio.js`: `await audio.unlock()` on the first click, `audio.step(sim, listenerX)` after every simulation step (reads events and state), `audio.frame(dt, { slow })`, `audio.load(arenaId)` for ambience, `audio.music('menu'|'fight'|'last'|'win'|'off')`, `audio.ui('hover'|'click'|'count'|'go'|'roundwin'|'roundlose'|'matchwin'|'matchlose')`, `audio.settings({ master, music, effects })`. Everything is synthesised with Web Audio, no files.

## Polish phase (current)
The building phase is over; the ownership table above no longer applies. Current owners:
| Polisher | Files |
|---|---|
| Feel | `src/sim/*`, `src/view/camera.js`, `tests/*`, `tools/sim-report.mjs` |
| Look | `src/gfx.js`, `src/maps.js`, `src/fighter.js`, `src/items.js`, `src/view/*` except camera.js, `src/shots.js` |
| Solid | `src/main.js`, `src/hud.js`, `src/ui/*`, `index.html`, `package.json`, `tools/play.mjs`, `tools/perf.mjs` |
Need a change in someone else's file: make it only if it is one line and obviously right, and say so in your report; otherwise report it.
Checks that must pass at the end: the three files in `tests/`, `node tools/play.mjs`, `npx vite build`. Always check the real exit code, never through a pipe.
