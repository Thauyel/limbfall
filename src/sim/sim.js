// One round: four fighters, one arena, fixed steps. Same seed and inputs, same result. The rules live in combat, drops and utilities.
//
// Additions to BLUEPRINT.md:
//   createSim is async (Rapier loads first). spawns = [[x, y], ...] places the fighters, otherwise they are shuffled over the arena's spawns.
//   sim.spawn(id, x, y)      an item lying free at a point.   sim.give(i, id)   puts an item in a fighter's hands.
//   fighter: weaponArm 'armR'|'armL', swing null|{ t, wind, end }, boot (the same for a kick or headbutt), cutting (chainsaw biting), canGrab (uid of the item E would take, 0 if none), burning (in a hazard)
//   weapon and utility: limb? { fighter, part } on a severed limb held as a club
//   item: left (shots, uses, fuel), by, grip? (still in a severed hand)
//   events: hit, death and blast carry item (for a pit or bleeding: what the killer last hit with); death also x, y; block has broken; kick has headbutt; trap has set or fighter
import { DT, PARTS, hpOf, ROUND, makeRng } from './config.js';
import { ARENAS } from './arenas.js';
import { createPhysics } from './physics.js';
import { createBody } from './body.js';
import { hurt, sever, kill, bleed, attack, land, wobble, isLimb, mid, usingArm } from './combat.js';
import { createDrops, freeItem, updateItems, pickup, throwHeld, give, reachable } from './drops.js';
import { useUtility, updateShots, updateTraps } from './utilities.js';

const CREDIT = 5; // seconds a hit counts as the cause of what happens next
const BUTTONS = ['attack', 'throw', 'pickup', 'utility', 'kick', 'jump'];
const SINK = 1.4; // rollers swallow you at this speed; jumping climbs back out

export async function createSim({ seed = 1, arena = 'locker', fighters = ['you', 'blue', 'green', 'pink'], spawns }) {
  const def = ARENAS[arena], rng = makeRng(seed), phys = createPhysics(def);
  let uid = 0;
  if (!spawns) {
    spawns = [...def.spawns];
    for (let i = spawns.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [spawns[i], spawns[j]] = [spawns[j], spawns[i]]; }
  }

  const sim = {
    arena, def, rng, phys, time: 0, events: [], items: [], shots: [], traps: [], movers: phys.movers, boxes: new Map(), nailed: new Map(), fighters: [], bodies: [],
    uid: () => ++uid,
    emit(t, data) { sim.events.push({ t, ...data }); },
    spawn: (id, x, y, more) => freeItem(sim, id, x, y, more),
    give: (i, id, left) => give(sim, sim.fighters[i], id, left),
    step, free: () => phys.free(),
  };
  fighters.forEach((id, index) => {
    const [x, y] = spawns[index], body = createBody(phys, index, x, y);
    const f = {
      id, index, alive: true, x, y: y + .85, vx: 0, vy: 0, dir: x > 0 ? -1 : 1, onGround: true, mode: 'run', aim: x > 0 ? Math.PI : 0, runPhase: 0,
      parts: Object.fromEntries(PARTS.map(p => [p, { x, y: y + 1, a: 0, vx: 0, vy: 0, hp: hpOf(p), max: hpOf(p), state: 'ok', root: undefined }])),
      bleeding: 0, bleeds: [], weapon: null, weaponArm: 'armR', utility: null, blocking: false, jetting: false, cutting: false, trapped: false, pinned: false, burning: false, canGrab: 0,
      swing: null, boot: null, lastHitBy: -1, lastHitAt: -99, lastItem: null, helpAt: null, kickCool: 0, cutAt: -1, wantAt: -1, trappedUntil: 0, pinnedUntil: -99, hazardAt: 0, struggleAt: 0, held: {},
    };
    sim.bodies.push(body); sim.fighters.push(f);
    body.read(f);
  });
  sim.drops = createDrops(sim);
  const swept = new Set();
  let whistled = false;
  return sim;

  function step(inputs = []) {
    sim.events.length = 0;
    sim.time += DT;
    for (const f of sim.fighters) if (f.alive) act(f, inputs[f.index]);
    phys.step();
    for (const f of sim.fighters) {
      sim.bodies[f.index].read(f);
      f.trapped = f.pinned && sim.time < f.trappedUntil; f.pinned &&= !f.trapped; // the body knows one kind of pin, and lets go when the caught leg comes off
    }
    for (const f of sim.fighters) { land(sim, f, f.swing); land(sim, f, f.boot); }
    for (const f of sim.fighters) if (f.weapon?.limb) carry(f.weapon);
    updateShots(sim); updateItems(sim); updateTraps(sim);
    hazards(); signal();
    for (const f of sim.fighters) if (f.alive) suffer(f);
    sim.drops.update();
  }

  function act(f, raw) {
    const input = { move: 0, aimX: f.x + f.dir * 5, aimY: f.y + .5, ...raw }, press = {};
    for (const b of BUTTONS) { press[b] = !!input[b] && !f.held[b]; f.held[b] = !!input[b]; }
    if (sim.time - f.lastHitAt > CREDIT) f.lastHitBy = -1;
    if (f.burning && press.jump && sim.time > f.struggleAt) { f.struggleAt = sim.time + .45; sim.bodies[f.index].push(0, 10); }
    if (press.pickup) pickup(sim, f);
    if (press.throw) throwHeld(sim, f, input);
    f.weaponArm = usingArm(f);
    useUtility(sim, f, input, press);
    const body = sim.bodies[f.index];
    body.guard = f.blocking;
    body.drive(posed(f, f.trapped ? { ...input, move: 0, jump: false } : input), sim);
    attack(sim, f, input, press);
    f.canGrab = f.alive ? reachable(sim, f)?.uid ?? 0 : 0;
  }

  /** The arms follow the aim point, so a trembling hand is an aim point that moves. It stays on the side you face. */
  function posed(f, input) {
    const off = wobble(sim, f);
    if (!off) return input;
    const y0 = f.y + .45, dx = input.aimX - f.x, dy = input.aimY - y0, a = Math.atan2(dy, dx) + off, d = Math.max(1, Math.hypot(dx, dy)), side = dx < 0 ? -1 : 1;
    return { ...input, aimX: f.x + side * Math.max(.05, Math.cos(a) * d * side), aimY: y0 + Math.sin(a) * d };
  }

  function carry({ limb, x, y, a }) {
    const owner = sim.bodies[limb.fighter];
    owner.place(limb.part, x, y, a + Math.PI / 2);
    owner.read(sim.fighters[limb.fighter]);
  }

  /** Once a round is decided, nothing on the map takes the winner's moment away. */
  function decided() { return sim.fighters.length > 1 && sim.fighters.filter(f => f.alive).length < 2; }

  function hazards() {
    for (const f of sim.fighters) f.burning = false;
    if (decided()) return;
    for (const h of def.hazards) for (const f of sim.fighters) {
      if (!f.alive) continue;
      const touch = phys.near(h.x, h.y, h.r).filter(n => n.fighter === f.index);
      if (!touch.length) continue;
      const body = sim.bodies[f.index], { part } = touch[0], [x, y] = mid(f, part), out = Math.atan2(y - h.y, x - h.x), along = out + Math.PI / 2 * Math.sign(h.spin);
      if (h.dps) {
        f.burning = true;
        if (f.vy < -SINK) body.push(0, Math.min(3, -SINK - f.vy));
        if (sim.time < f.hazardAt) continue;
        f.hazardAt = sim.time + 5 * DT;
        hurt(sim, f, part, h.dps * 5 * DT, { kind: 'saw', a: along, x, y, item: h.id });
      } else {
        if (sim.time < f.hazardAt) continue;
        f.hazardAt = sim.time + .12;
        const limb = touch.find(n => isLimb(n.part)), p = limb?.part ?? part;
        body.push(Math.sign(x - h.x) * 5 - f.vx, 9.5 - f.vy); // the teeth throw you off, minus a piece, just far enough to reach a ledge
        if (p === 'head') { sever(sim, f, p, { a: along, push: 8, x, y }); kill(sim, f, { cause: 'saw', item: h.id }); }
        else hurt(sim, f, p, limb ? f.parts[p].max : 40, { kind: 'saw', a: along, push: 0, x, y, item: h.id });
      }
    }
  }

  function signal() {
    const d = def.movers.find(m => m.kind === 'sweep'), m = d && sim.movers[d.id];
    if (!m) return;
    if (m.warn && !whistled) sim.emit('signal', { x: d.fromX, y: d.y });
    whistled = m.warn;
    if (!m.active) return swept.clear();
    if (decided()) return;
    const dir = Math.sign(d.toX - d.fromX);
    for (const n of phys.near(m.x, m.y, d.h / 2 + .1)) {
      const f = sim.fighters[n.fighter];
      if (swept.has(f.index) || !f.alive) continue;
      swept.add(f.index);
      const [, y] = mid(f, n.part);
      hurt(sim, f, n.part, d.dmg, { kind: 'blunt', a: dir > 0 ? .3 : Math.PI - .3, push: d.push, x: m.x, y, item: 'signal' });
    }
  }

  function suffer(f) {
    const { kill: k } = def;
    if (f.y < k.y0 || f.y > k.y1 || f.x < k.x0 || f.x > k.x1) return kill(sim, f, { cause: 'pit' });
    bleed(sim, f);
    if (!f.alive || sim.time < ROUND.bleedFrom) return;
    f.parts.torso.hp -= ROUND.bleedRate * DT;
    if (f.parts.torso.hp <= 0) kill(sim, f, { cause: 'bleed', item: 'time' });
  }
}
