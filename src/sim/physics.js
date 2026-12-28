// The physics world of one round: platforms, movers, loose bodies and queries. Fighters move by their own rules in body.js.
// One round step:  bodies.forEach(b => b.drive(input, sim));  phys.step();  bodies.forEach(b => b.read(fighter)).
//
// Additions to BLUEPRINT.md:
//   phys.step()                    movers, fighters, one-way rules, then one Rapier step of 1/60 s. phys.time counts them.
//   phys.movers                    { crane: { x, y, a }, signal: { x, y, a, active, warn } }: use it as sim.movers. y of the signal is its centre.
//   phys.floor(x, y)               the first surface at or below a point: { y, oneWay, id } or null over a pit.
//   phys.burst(x, y, r, push)      throws every loose body (severed parts, corpses, boxes) away from a blast.
//   phys.ray(..., loose = false)   also returns severed parts and corpses, marked loose: true. Living parts, platforms and boxes always count.
//   phys.box({ x, y, w, h, a, vx, vy, spin, mass, bounce, gravity, round, ghost, uid }) returns
//     { uid, x, y, a, vx, vy, spin, body, set(x, y, a), vel(vx, vy, spin), touching(), free() }. The plain values refresh every step.
//     gravity scales gravity (0 = flies straight), round makes a ball of width w, ghost touches nothing. touching() = on scenery now.
import R from '@dimforge/rapier2d-compat';
import { DT } from './config.js';
import { ARENAS } from './arenas.js';

await R.init();
export { R };

const SOLID = 1, LOOSE = 2, HIT = 4, ASK = 8; // HIT: only queries (ASK) see it
const groups = (is, meets) => ((is << 16) | meets) >>> 0;
export const LIVE_PART = groups(HIT, ASK), LOOSE_PART = groups(LOOSE | HIT, SOLID | ASK);
const GHOST = groups(HIT, ASK), SCENERY = groups(SOLID | HIT, 0xffff), QUERY = groups(ASK, HIT);

export function createPhysics(arena) {
  const A = typeof arena === 'string' ? ARENAS[arena] : arena;
  const world = new R.World({ x: 0, y: A.gravity }); world.timestep = DT;
  const events = new R.EventQueue(true), anchor = world.createRigidBody(R.RigidBodyDesc.fixed());
  const tags = new Map(), oneWay = new Map(), owner = new Map(), clumps = new Set(), boxes = new Set(), fighters = [], movers = {};

  const plats = A.plats.map((p, i) => {
    const mover = A.movers.find(m => m.id && m.id === p.id), desc = mover ? R.RigidBodyDesc.kinematicPositionBased() : R.RigidBodyDesc.fixed();
    const body = world.createRigidBody(desc.setTranslation(p.x, p.top)), plat = { i, id: p.id, x: p.x, y: p.top, a: 0, w: p.w, h: p.h, oneWay: p.oneWay, body, was: null };
    plat.was = { x: p.x, y: p.top, a: 0 };
    const c = world.createCollider(R.ColliderDesc.cuboid(p.w / 2, p.h / 2).setTranslation(0, -p.h / 2).setFriction(A.friction).setFrictionCombineRule(R.CoefficientCombineRule.Multiply)
      .setCollisionGroups(SCENERY).setActiveHooks(p.oneWay ? R.ActiveHooks.FILTER_CONTACT_PAIRS : R.ActiveHooks.NONE), body);
    tags.set(c.handle, { solid: true, oneWay: p.oneWay, plat: i, id: p.id }); if (p.oneWay) oneWay.set(c.handle, i);
    return plat;
  });
  const topAt = (p, x) => p.y + (x - p.x) * Math.tan(p.a);

  function moveScenery(t) {
    for (const m of A.movers) {
      if (m.kind === 'swing') {
        const a = m.angle * Math.sin(2 * Math.PI * t / m.period), r = m.pivotY - m.y, at = movers[m.id] ??= {};
        at.x = m.x + Math.sin(a) * r; at.y = m.pivotY - Math.cos(a) * r; at.a = a;
        for (const p of plats) if (p.id === m.id) { p.was = { x: p.x, y: p.y, a: p.a }; p.x = at.x; p.y = at.y; p.a = a; p.body.setNextKinematicTranslation({ x: p.x, y: p.y }); p.body.setNextKinematicRotation(a); }
      } else {
        const since = t % m.every, x = m.fromX + Math.sign(m.toX - m.fromX) * m.speed * since, active = t >= m.every && since < Math.abs(m.toX - m.fromX) / m.speed;
        movers[m.id] = { x: active ? x : m.fromX, y: m.y, a: 0, active, warn: m.every - since <= m.warn };
      }
    }
  }
  moveScenery(0);

  // Rapier's contact filter may not read bodies, so who passes which platform is settled before the step.
  // A clump is everything still joined together: it lands or passes as one, or a corpse would hang half through a platform.
  function settle(c) {
    if (c.lead.isSleeping()) return;
    const o = c.lead.worldCom(), from = c.from ?? o; c.from = o;
    for (const p of plats) if (p.oneWay) {
      if (!c.pass.has(p.i)) {
        const over = topAt(p, o.x) - o.y; if (over < .1) continue;
        if (Math.abs(o.x - p.x) < p.w / 2 && Math.abs(from.x - p.x) < p.w / 2) for (const b of c.bodies) { // it went through and not round the edge, so it was too fast: put it back on top
          const t = b.translation(), v = b.linvel(); b.setTranslation({ x: t.x, y: t.y + over + .1 }, true); b.setLinvel({ x: v.x, y: Math.abs(v.y) * .15 }, true);
        } else c.pass.add(p.i);
      }
      else if (c.bodies.every(b => { const o = b.worldCom(); return o.y >= topAt(p, o.x); })) c.pass.delete(p.i);
    }
  }
  const hooks = {
    filterContactPair(a, b) { const p = oneWay.get(a) ?? oneWay.get(b), c = owner.get(a) ?? owner.get(b); return p !== undefined && c?.pass.has(p) ? null : R.SolverFlags.COMPUTE_IMPULSE; },
    filterIntersectionPair: () => true,
  };
  const eachCollider = (body, f) => { for (let i = 0; i < body.numColliders(); i++) f(body.collider(i)); };

  const phys = {
    arena: A, world, anchor, plats, movers, fighters, time: 0, topAt,
    tag(body, tag) { eachCollider(body, c => tags.set(c.handle, tag)); },
    /** Bodies that move freely together. The first one leads. */
    clump(bodies) { const c = { lead: bodies[0], bodies, pass: new Set(plats.filter(p => p.oneWay).map(p => p.i)) }; clumps.add(c); for (const b of bodies) eachCollider(b, k => owner.set(k.handle, c)); return c; },
    unclump(c) { clumps.delete(c); },

    step() {
      phys.time += DT; moveScenery(phys.time);
      for (const f of fighters) f.move();
      for (let i = 0; i < fighters.length; i++) for (let j = i + 1; j < fighters.length; j++) { // fighters press past each other instead of blocking
        const a = fighters[i], b = fighters[j]; if (a.dead || b.dead) continue;
        const dx = b.fx - a.fx, over = .5 - Math.abs(dx); if (over <= 0 || Math.abs(b.fy - a.fy) > 1.2) continue;
        const s = (dx || 1) > 0 ? 1 : -1; a.nudge(-s * over * .1); b.nudge(s * over * .1);
      }
      const { pull, kill } = A;
      for (const c of clumps) {
        settle(c); const at = c.lead.translation();
        if (at.x < kill.x0 - 4 || at.x > kill.x1 + 4 || at.y < kill.y0 - 4) { for (const b of c.bodies) b.setEnabled(false); clumps.delete(c); continue; } // out of the world for good
        if (pull && !c.lead.isSleeping()) for (const b of c.bodies) { const v = b.linvel(), [px, py] = phys.pull(b.translation()); b.setLinvel({ x: v.x + px * DT, y: v.y + py * DT }, false); }
      }
      world.step(events, hooks);
      for (const b of boxes) b.sync();
    },
    /** Orbit: acceleration towards the torn hull, and out through it. */
    pull({ x, y }) { const { pull } = A; if (!pull) return [0, 0]; if (x > pull.x - .5) return [pull.a * 4, 0]; const dx = pull.x - x, dy = pull.y - y, d = Math.hypot(dx, dy); return [dx / d * pull.a, dy / d * pull.a]; },

    ray(x, y, a, range, ignore = -1, loose = false) {
      const dx = Math.cos(a), dy = Math.sin(a), hits = new Map();
      world.intersectionsWithRay(new R.Ray({ x, y }, { x: dx, y: dy }), range, true, h => {
        const t = tags.get(h.collider.handle), dist = h.timeOfImpact;
        if (t && t.fighter !== ignore && (loose || !t.loose) && !(hits.get(t)?.dist <= dist)) hits.set(t, { x: x + dx * dist, y: y + dy * dist, dist, ...t });
        return true;
      }, undefined, QUERY);
      return [...hits.values()].sort((p, q) => p.dist - q.dist);
    },
    /** Living body parts within r of a point, nearest first. dist is to the skin, 0 inside. */
    near(x, y, r) {
      const at = { x, y }, hits = new Map();
      world.intersectionsWithShape(at, 0, new R.Ball(r), c => {
        const t = tags.get(c.handle); if (!t?.part || t.loose) return true;
        const { point } = c.projectPoint(at, true), dist = Math.hypot(point.x - x, point.y - y);
        if (!(hits.get(t)?.dist <= dist)) hits.set(t, { fighter: t.fighter, part: t.part, dist });
        return true;
      }, undefined, QUERY);
      return [...hits.values()].sort((p, q) => p.dist - q.dist);
    },
    floor(x, y) { let best = null; for (const p of plats) { const t = topAt(p, x); if (Math.abs(x - p.x) <= p.w / 2 && t <= y + .01 && !(best?.y >= t)) best = { y: t, oneWay: p.oneWay, id: p.id }; } return best; },
    burst(x, y, r, push) {
      for (const c of clumps) for (const b of c.bodies) {
        const o = b.worldCom(), dx = o.x - x, dy = o.y - y + .2, d = Math.hypot(dx, dy) || 1, k = push * (1 - d / r); if (k <= 0) continue;
        const v = b.linvel(); b.setLinvel({ x: v.x + dx / d * k, y: v.y + dy / d * k + k * .3 }, true); b.setAngvel(b.angvel() - dx / d * k, true);
      }
    },
    box({ x, y, w = .6, h = .16, a = 0, vx = 0, vy = 0, spin = 0, mass = 2, bounce = .2, gravity = 1, round = false, ghost = false, uid }) {
      const body = world.createRigidBody(R.RigidBodyDesc.dynamic().setTranslation(x, y).setRotation(a).setLinvel(vx, vy).setAngvel(spin).setGravityScale(gravity).setCcdEnabled(true).setAngularDamping(.6));
      world.createCollider((round ? R.ColliderDesc.ball(w / 2) : R.ColliderDesc.cuboid(w / 2, h / 2)).setMass(mass).setFriction(.9).setRestitution(bounce).setCollisionGroups(ghost ? GHOST : LOOSE_PART), body);
      phys.tag(body, { item: uid ?? true }); const c = phys.clump([body]);
      const box = {
        uid, body, x, y, a, vx, vy, spin,
        sync() { const p = body.translation(), v = body.linvel(); box.x = p.x; box.y = p.y; box.a = body.rotation(); box.vx = v.x; box.vy = v.y; box.spin = body.angvel(); },
        set(nx, ny, na = box.a) { body.setTranslation({ x: nx, y: ny }, true); body.setRotation(na, true); box.x = nx; box.y = ny; box.a = na; },
        vel(nx, ny, s = 0) { body.setLinvel({ x: nx, y: ny }, true); body.setAngvel(s, true); box.vx = nx; box.vy = ny; box.spin = s; },
        touching() { let hit = false; eachCollider(body, k => world.contactPairsWith(k, o => world.contactPair(k, o, m => { if (m.numContacts() > 0) hit = true; }))); return hit; },
        free() { if (!boxes.delete(box)) return; phys.unclump(c); eachCollider(body, k => { tags.delete(k.handle); owner.delete(k.handle); }); world.removeRigidBody(body); },
      };
      boxes.add(box); return box;
    },
    free() { events.free(); world.free(); },
  };
  return phys;
}
