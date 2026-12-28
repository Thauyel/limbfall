// Everything that lies, falls or flies as an item: planning drops, landing, picking up, dropping and throwing.
import { DT, CHILD, DROPS, DAMAGE, ITEMS, ROUND } from './config.js';
import { hurt, canHold, usingArm, legsOk, tip, popJetpack, angleTo } from './combat.js';

const MAX_LIMBS = 24; // loose ones that still move and can be picked up
const GRAB = 1.5, HALF = .14; // how far a hand reaches from the hip; half the thickness of an item
const THROW = { speed: 16, spin: 14, push: 5 };
const byClass = Object.groupBy(Object.keys(ITEMS).filter(id => !ITEMS[id].neverDrops), id => ITEMS[id].cls);
const full = d => d.ammo ?? d.uses ?? d.blocks ?? d.fuel;
const slotOf = id => ITEMS[id].cls === 'utility' ? 'utility' : 'weapon';

/** Every place an item can land after a straight fall: the topmost surface at that x, clear of edges, hazards and pits. */
export function landingSpots(arena) {
  const out = [], sway = p => arena.movers.some(m => m.id === p.id) ? .8 : 0;
  for (let x = arena.view.x0; x <= arena.view.x1; x += .25) {
    const p = arena.plats.filter(q => Math.abs(x - q.x) <= q.w / 2 + .4 + sway(q)).sort((a, b) => b.top - a.top)[0];
    if (!p || Math.abs(x - p.x) > p.w / 2 - .5 - sway(p)) continue;
    if (arena.hazards.some(h => Math.abs(x - h.x) < h.r + .5 && p.top < h.y + h.r + .5)) continue;
    out.push({ x, y: p.top, plat: arena.plats.indexOf(p) });
  }
  return out;
}

export function createDrops(sim) {
  const arena = sim.def, spots = landingSpots(arena);
  let nextAt = -1, missed = false;
  const underFoot = f => arena.plats.filter(p => Math.abs(f.x - p.x) <= p.w / 2 + .4 && p.top <= f.y + .3).sort((a, b) => b.top - a.top)[0];
  const reach = f => { // a crawler gets its own platform, or whatever lies lower; everyone else can get anywhere
    if (legsOk(f)) return spots;
    const p = underFoot(f), own = spots.filter(s => arena.plats[s.plat] === p);
    return own.length ? own : spots.filter(s => p && s.y < p.top);
  };
  const near = (f, list) => {
    const close = list.filter(s => { const d = Math.abs(s.x - f.x); return d >= 1 && d <= DROPS.nearFirst && Math.abs(s.y - f.y) < 4; });
    return close.length ? close : [...list].sort((a, b) => Math.abs(a.x - f.x) - Math.abs(b.x - f.x)).slice(0, 4);
  };
  const health = f => Object.values(f.parts).reduce((s, p) => s + p.hp, 0);
  const worst = () => sim.fighters.filter(f => f.alive).sort((a, b) => legsOk(a) - legsOk(b) || health(a) - health(b))[0];
  const pick = weaponsOnly => {
    const { ranged, melee, utility } = DROPS.mix, r = sim.rng() * (ranged + melee + (weaponsOnly ? 0 : utility));
    const cls = r < ranged ? 'ranged' : r < ranged + melee ? 'melee' : 'utility';
    return sim.rng.pick(byClass[cls].filter(id => id !== 'patch' || sim.time < ROUND.bleedFrom));
  };
  const drop = (id, spot, wait = DROPS.warn) => {
    const it = { uid: sim.uid(), id, x: spot.x, y: DROPS.top, a: 0, state: 'warned', landX: spot.x, landY: spot.y, ttl: DROPS.life, wait, left: full(ITEMS[id]), met: [] };
    sim.items.push(it);
    sim.emit('warn', { uid: it.uid, id, x: spot.x, y: spot.y });
    return it;
  };
  /** One random drop. After one out of the worst-injured fighter's reach the next is always within it, so at least half are. */
  const plan = () => {
    const f = worst(), mine = f ? reach(f) : spots;
    const spot = sim.rng.pick(missed && mine.length ? mine : spots);
    missed = !mine.includes(spot);
    return { id: pick(false), spot };
  };
  const help = f => {
    const list = near(f, reach(f));
    if (list.length) drop(sim.time < ROUND.bleedFrom && sim.rng() < .5 ? 'patch' : 'spare', sim.rng.pick(list));
  };
  return {
    spots, drop, plan, reach,
    update() {
      if (nextAt < 0) {
        for (let i = 0; i < 4; i++) drop(pick(true), sim.rng.pick(near(sim.fighters[i % sim.fighters.length], spots)), DROPS.first);
        nextAt = DROPS.first + sim.rng.range(...DROPS.every);
      }
      if (sim.time >= nextAt) {
        nextAt = sim.time + sim.rng.range(...DROPS.every);
        if (sim.items.filter(i => !i.limb).length < DROPS.max) { const { id, spot } = plan(); drop(id, spot); }
      }
      for (const f of sim.fighters) if (f.alive && f.helpAt && sim.time >= f.helpAt) { f.helpAt = 0; help(f); }
    } };
}

function solidify(sim, it, vx = 0, vy = 0, spin = 0) {
  sim.boxes.set(it.uid, sim.phys.box({ x: it.x, y: it.y, w: .6, h: HALF * 2, a: it.a, vx, vy, spin, uid: it.uid }));
}
export function removeItem(sim, it) {
  sim.boxes.get(it.uid)?.free(); sim.boxes.delete(it.uid);
  sim.items = sim.items.filter(i => i !== it);
}
/** A free item that already exists in the world, such as one that was dropped. */
export function freeItem(sim, id, x, y, { vx = 0, vy = 0, spin = 0, a = 0, left = full(ITEMS[id]), state = 'resting', by = -1, grip } = {}) {
  const it = { uid: sim.uid(), id, x, y, a, state, landX: x, landY: y, ttl: left > 0 ? DROPS.life : 1.5, left, by, met: [], ...(grip && { grip }) };
  if (!grip) solidify(sim, it, vx, vy, spin);
  sim.items.push(it);
  return it;
}
/** Every severed limb can be picked up. While it lies loose the item simply follows the body part. */
export function limbItem(sim, limb, more) {
  const p = partOf(sim, limb), it = { uid: sim.uid(), id: 'limb', x: p.x, y: p.y, a: p.a, state: 'resting', landX: p.x, landY: p.y, ttl: Infinity, left: ITEMS.limb.ammo, by: -1, met: [], limb, ...more };
  sim.items.push(it);
  return it;
}
const partOf = (sim, limb) => sim.fighters[limb.fighter].parts[limb.part];
export function unhang(sim, uid) {
  const n = sim.nailed.get(uid);
  if (n?.joint.isValid()) sim.phys.world.removeImpulseJoint(n.joint, true);
  sim.nailed.delete(uid);
}
const takeDown = (sim, limb) => { for (const [uid, n] of sim.nailed) if (n.fighter === limb.fighter && (n.part === limb.part || n.part === CHILD[limb.part])) unhang(sim, uid); };
/** Past the limit the limbs that have lain longest stay where they are, out of the simulation and out of reach. */
function retire(sim) {
  const loose = sim.items.filter(i => i.limb && i.state === 'resting'), still = i => Math.hypot(i.vx ?? 9, i.vy ?? 9) < .3;
  for (const it of loose.filter(still).slice(0, Math.max(0, loose.length - MAX_LIMBS))) {
    const { fighter, part } = it.limb, { parts } = sim.bodies[fighter], low = sim.fighters[fighter].parts[CHILD[part]];
    takeDown(sim, it.limb);
    parts[part].setEnabled(false); if (low?.root === part) parts[CHILD[part]].setEnabled(false);
    removeItem(sim, it);
  }
}
/** A limb grows back: whoever holds the old one loses it. */
export function reclaim(sim, f, parts) {
  const mine = l => l && l.fighter === f.index && parts.includes(l.part);
  for (const part of parts) takeDown(sim, { fighter: f.index, part });
  for (const it of sim.items.filter(i => mine(i.limb))) removeItem(sim, it);
  for (const o of sim.fighters) if (mine(o.weapon?.limb)) { o.weapon = null; o.swing = null; sim.bodies[o.index].hold(null); }
}

export function dropHeld(sim, f, slot, { grip, vx = f.vx * .5, vy = 3, by = -1, state = 'resting', x, y, spin = 3 } = {}) {
  const h = f[slot];
  if (!h) return null;
  f[slot] = null;
  if (slot === 'weapon') { f.swing = null; f.cutting = false; sim.bodies[f.index].hold(null); } else { f.blocking = f.jetting = false; }
  if (h.limb) { // a worn-out limb is just meat again, unless it is being thrown
    sim.bodies[h.limb.fighter].fling(h.limb.part, vx, vy, spin);
    return h.ammo > 0 || state === 'thrown' ? limbItem(sim, h.limb, { left: h.ammo, by, state, ttl: h.ammo > 0 ? Infinity : 1.5 }) : null;
  }
  return freeItem(sim, h.id, x ?? h.x ?? f.x, y ?? h.y ?? f.y + .3, { vx, vy, spin, a: h.a ?? 0, left: h.ammo ?? h.left, by, state: grip ? 'thrown' : state, grip });
}
export function throwHeld(sim, f, input) {
  const slot = f.weapon ? 'weapon' : f.utility ? 'utility' : null;
  if (!slot) return;
  const x = f.x, y = f.y + .55, a = Math.atan2(input.aimY - y, input.aimX - x), dir = Math.cos(a) < 0 ? -1 : 1;
  const it = dropHeld(sim, f, slot, { x, y, vx: Math.cos(a) * THROW.speed + f.vx * .4, vy: Math.sin(a) * THROW.speed + 1.5, spin: -dir * THROW.spin, by: f.index, state: 'thrown' });
  it.met.push(f.index);
  sim.bodies[f.index].act('throw', .3, a);
  sim.emit('throw', { by: f.index, id: it.id, uid: it.uid, x, y, a });
}

/** What E would pick up right now. Limbs only when nothing better is as close. */
export function reachable(sim, f) {
  let best = null, top = GRAB;
  for (const it of sim.items) {
    if (it.state === 'warned' || it.state === 'thrown' || it.left <= 0 || !canHold(f, it.id)) continue;
    const d = Math.hypot(it.x - f.x, (it.y - f.y) * .8) + (it.id === 'limb' ? .4 : 0) - (f[slotOf(it.id)] ? 0 : .6); // an empty slot comes first
    if (d < top) { best = it; top = d; }
  }
  return best;
}
export function pickup(sim, f) {
  const it = reachable(sim, f);
  if (!it) return;
  const slot = slotOf(it.id);
  if (it.limb) takeDown(sim, it.limb);
  removeItem(sim, it);
  dropHeld(sim, f, slot, { vx: -f.dir * 2, vy: 4 });
  give(sim, f, it.id, it.left, it.limb, it.uid);
  sim.emit('pickup', { by: f.index, id: it.id, uid: it.uid, x: it.x, y: it.y });
}
export function give(sim, f, id, left = full(ITEMS[id]), limb, uid = sim.uid()) {
  const def = ITEMS[id];
  if (def.cls === 'utility') { f.utility = { id, left, max: full(def), uid }; return; }
  f.weapon = { id, ammo: left, max: full(def), uid, x: f.x, y: f.y, a: f.aim, charge: 0, cooldown: .15, ...(limb && { limb }) };
  f.weaponArm = usingArm(f);
  sim.bodies[f.index].hold(def);
}

/** Blasts, kicks and heavy swings also move whatever lies around. a = direction, or none for a blast (which pushes outwards and sets things off). */
export function nudge(sim, x, y, r, push, by, a, items = true) {
  const hit = o => { const d = Math.hypot(o.x - x, o.y - y); return d < r && (a === undefined || d < .4 || angleTo(a, Math.atan2(o.y - y, o.x - x)) < 1); };
  if (a === undefined) sim.phys.burst(x, y, r, push);
  if (items) for (const it of sim.items) {
    if (it.state === 'warned' || it.state === 'falling' || !hit(it)) continue;
    if (a === undefined) { if (it.id === 'jetpack') it.popAt ??= sim.time + .1; }
    else if (it.limb) sim.bodies[it.limb.fighter].fling(it.limb.part, Math.cos(a) * push, Math.sin(a) * push + 2, -9);
    else sim.boxes.get(it.uid)?.vel(Math.cos(a) * push, Math.sin(a) * push + 2, -6);
  }
  for (const s of sim.shots) {
    if (s.kind !== 'grenade' || s.dead || !hit(s)) continue;
    if (a === undefined) s.fuse = Math.min(s.fuse, .1);
    else { sim.boxes.get(s.uid).vel(Math.cos(a) * push * 1.6, Math.sin(a) * push * 1.6 + 2, -8); s.by = by; }
  }
}

function strike(sim, it, radius, dmg, kind, push, a) {
  for (const n of sim.phys.near(it.x, it.y, radius)) {
    const f = sim.fighters[n.fighter];
    if (!f.alive || it.met.includes(f.index) || f.parts[n.part].state === 'gone') continue;
    it.met.push(f.index);
    hurt(sim, f, n.part, dmg, { kind, by: it.by ?? -1, a, push, x: it.x, y: it.y, item: it.id });
    return true;
  }
  return false;
}

export function updateItems(sim) {
  const { kill } = sim.def;
  retire(sim);
  for (const it of [...sim.items]) {
    const box = sim.boxes.get(it.uid);
    if (it.state === 'warned') { it.wait -= DT; if (it.wait <= 0) it.state = 'falling'; continue; }
    if (it.state === 'falling') {
      const step = DROPS.fallSpeed * DT, floor = sim.phys.ray(it.x, it.y, -Math.PI / 2, step + HALF, -1).find(h => h.solid);
      it.y = floor ? floor.y + HALF : it.y - step;
      it.landY = floor ? floor.y : it.landY;
      strike(sim, it, .3, DAMAGE.drop, 'fall', 2, -Math.PI / 2);
      if (floor) { it.state = 'resting'; solidify(sim, it); sim.emit('land', { uid: it.uid, id: it.id, x: it.x, y: it.y }); }
    } else if (it.grip) {
      const holder = sim.fighters[it.grip.fighter];
      [it.x, it.y] = tip(holder, it.grip.part); it.a = holder.parts[it.grip.part].a - Math.PI / 2;
      if (sim.time >= it.grip.until) { const p = holder.parts[it.grip.part]; delete it.grip; it.state = 'resting'; solidify(sim, it, p.vx, p.vy, 2); }
    } else {
      const { x, y, a, vx, vy } = box ?? partOf(sim, it.limb);
      Object.assign(it, { x, y, a, vx, vy });
      if (it.state === 'thrown') {
        const v = Math.hypot(it.vx, it.vy);
        if (v > 5 && strike(sim, it, .4, DAMAGE.thrown, ITEMS[it.id].blade ? 'blade' : 'blunt', THROW.push, Math.atan2(it.vy, it.vx))) { box ? box.vel(-it.vx * .2, 3, 5) : sim.bodies[it.limb.fighter].fling(it.limb.part, -it.vx * .2, 3, 5); it.state = 'resting'; }
        else if (v < 3) it.state = 'resting';
      }
      if (it.state === 'resting') it.ttl -= DT;
    }
    if (it.popAt && sim.time >= it.popAt) popJetpack(sim, it.uid, it.by ?? -1);
    if (it.dead || it.ttl <= 0 || it.y < kill.y0 || it.x < kill.x0 || it.x > kill.x1) removeItem(sim, it);
  }
}
