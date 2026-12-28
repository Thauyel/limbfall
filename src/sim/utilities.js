// The seven utilities, and everything that flies on its own: rockets, nails, grenades and hooks.
import { DT, ITEMS, CHILD, gravityAt, jumpSpeed } from './config.js';
import { R } from './physics.js';
import { hurt, blast, setHp, legsOk, armsOk, aimFrom, mid, isLimb, pierceTank, popJetpack } from './combat.js';
import { reclaim, unhang } from './drops.js';

const HOOK = 42, NAIL_LIFE = 8, MAX_NAILS = 40;
const TRAP = { arm: .5, reach: .32, linger: 3 };

const spend = f => { if (--f.utility.left <= 0) f.utility = null; };
const lost = f => ['legR', 'legL', 'armR', 'armL'].map(l => [l + '1', l + '2'].find(p => f.parts[p].state === 'gone')).filter(Boolean);
const worstBroken = f => Object.keys(f.parts).filter(p => f.parts[p].state === 'broken').sort((a, b) => (b.startsWith('leg') && !legsOk(f)) - (a.startsWith('leg') && !legsOk(f)))[0];

export function useUtility(sim, f, input, press) {
  const u = f.utility, body = sim.bodies[f.index];
  f.blocking = f.jetting = false;
  if (!u) return;
  const def = ITEMS[u.id];
  if (u.id === 'shield') f.blocking = !!input.utility;
  else if (u.id === 'jetpack') {
    if (!input.utility) return;
    f.jetting = true;
    u.left -= DT;
    if (f.onGround) body.push(0, 2.5);
    else if (f.vy < 8) body.push(0, (def.lift - 22 - gravityAt(sim.def, f.vy)) * DT); // the same climb on every map
    if (u.left <= 0) { f.utility = null; f.jetting = false; sim.emit('empty', { by: f.index, id: 'jetpack', x: f.x, y: f.y }); }
  } else if (press.utility) USE[u.id](sim, f, input, def);
}

const USE = {
  grenade(sim, f, input, def) {
    const g = aimFrom(f, input), v = Math.min(15, 4 + g.far * 1.6), s = { uid: sim.uid(), kind: 'grenade', x: f.x + Math.cos(g.a) * .3, y: f.y + .6, a: 0, vx: Math.cos(g.a) * v + f.vx * .4, vy: Math.sin(g.a) * v + 2 + f.vy * .3, by: f.index, fuse: def.fuse };
    sim.boxes.set(s.uid, sim.phys.box({ x: s.x, y: s.y, w: .2, h: .2, vx: s.vx, vy: s.vy, spin: -8 * f.dir, bounce: .5, uid: s.uid }));
    sim.shots.push(s);
    sim.bodies[f.index].act('throw', .3, g.a);
    sim.emit('throw', { by: f.index, id: 'grenade', uid: s.uid, x: s.x, y: s.y, a: g.a });
    spend(f);
  },
  grapple(sim, f, input, def) {
    const old = sim.shots.find(s => s.kind === 'hook' && s.by === f.index);
    if (old) { old.dead = true; if (old.stuck) return; } // a second press lets go
    const g = aimFrom(f, input);
    sim.shots.push({ uid: sim.uid(), kind: 'hook', x: g.x, y: g.y, a: g.a, vx: Math.cos(g.a) * HOOK, vy: Math.sin(g.a) * HOOK, by: f.index, fromX: g.x, fromY: g.y, left: def.range });
    sim.emit('shot', { by: f.index, item: 'grapple', x: g.x, y: g.y, a: g.a, ends: [] });
    spend(f);
  },
  trap(sim, f) {
    const floor = sim.phys.ray(f.x, f.y, -Math.PI / 2, 2.5, -1).find(h => h.solid);
    if (!floor) return;
    sim.traps.push({ uid: sim.uid(), x: f.x, y: floor.y, open: true, by: f.index, armedAt: sim.time + TRAP.arm });
    sim.emit('trap', { by: f.index, x: f.x, y: floor.y, set: true });
    spend(f);
  },
  patch(sim, f, input, def) {
    const t = f.parts.torso, bone = worstBroken(f);
    if (!f.bleeds.length && !bone && t.hp >= t.max) return; // nothing to mend: keep it
    f.bleeds = []; f.bleeding = 0;
    if (bone) setHp(sim, f, bone, f.parts[bone].max * ITEMS.spare.health);
    setHp(sim, f, 'torso', Math.min(t.max, t.hp + def.heal));
    sim.emit('heal', { fighter: f.index, id: 'patch', part: bone, x: f.x, y: f.y });
    spend(f);
  },
  spare(sim, f, input, def) {
    const gone = lost(f), part = gone.find(p => p.startsWith(armsOk(f) && !legsOk(f) ? 'leg' : 'arm')) ?? gone[0]; // legs first, unless there is no hand left
    if (!part) return;
    const root = f.parts[part].root, fresh = [root, CHILD[root]].filter(p => p && f.parts[p].state === 'gone');
    reclaim(sim, f, fresh);
    for (const p of fresh) Object.assign(f.parts[p], { state: 'ok', root: undefined, hp: f.parts[p].max });
    sim.bodies[f.index].attach(root);
    for (const p of fresh) setHp(sim, f, p, f.parts[p].max * def.health);
    f.bleeds = f.bleeds.filter(b => b.part.slice(0, 4) !== root.slice(0, 4));
    f.bleeding = f.bleeds.filter(b => b.stump).length;
    sim.emit('heal', { fighter: f.index, id: 'spare', part: root, x: f.parts[root].x, y: f.parts[root].y });
    spend(f);
  },
};

/** A corpse, or a limb the nail just took off, hangs on the wall for as long as the nail lasts. */
function hang(sim, s, f, part) {
  const body = sim.bodies[f.index].parts[part], c = body.worldCom();
  sim.nailed.set(s.uid, { fighter: f.index, part, joint: sim.phys.world.createImpulseJoint(R.JointData.revolute({ x: c.x, y: c.y }, body.localCom()), sim.phys.anchor, body, true) });
}

export function updateShots(sim) {
  for (const s of [...sim.shots]) MOVE[s.kind](sim, s);
  sim.shots = sim.shots.filter(s => { if (s.dead) { sim.boxes.get(s.uid)?.free(); sim.boxes.delete(s.uid); unhang(sim, s.uid); } return !s.dead; });
}

/** Moves a shot along its line and returns the first thing that stops it. */
function fly(sim, s) {
  const step = Math.hypot(s.vx, s.vy) * DT, { kill } = sim.def;
  s.a = Math.atan2(s.vy, s.vx);
  const h = sim.phys.ray(s.x, s.y, s.a, step, s.by).find(q => q.solid || (q.fighter !== undefined && sim.fighters[q.fighter].alive && sim.fighters[q.fighter].parts[q.part].state !== 'gone') || (q.item && s.kind !== 'hook' && sim.items.some(i => i.uid === q.item && i.id === 'jetpack')));
  s.x = h ? h.x : s.x + s.vx * DT; s.y = h ? h.y : s.y + s.vy * DT;
  if (s.x < kill.x0 || s.x > kill.x1 || s.y < kill.y0 || s.y > kill.y1) s.dead = true;
  return h;
}

const MOVE = {
  rocket(sim, s) {
    const h = fly(sim, s);
    if (!h) return;
    s.dead = true;
    blast(sim, s.x - Math.cos(s.a) * .08, s.y - Math.sin(s.a) * .08, ITEMS.rocket, s.by, 'rocket');
  },
  nail(sim, s) {
    const def = ITEMS.nailgun;
    if (s.stuck) { if (sim.time > s.until) s.dead = true; return; }
    s.vy += sim.def.gravity * .15 * DT;
    const h = fly(sim, s);
    if (!h) return;
    const stick = () => {
      Object.assign(s, { stuck: true, vx: 0, vy: 0, until: sim.time + NAIL_LIFE });
      const nails = sim.shots.filter(q => q.kind === 'nail' && q.stuck);
      if (nails.length > MAX_NAILS) nails[0].dead = true;
    };
    if (h.solid) { sim.emit('spark', { x: s.x, y: s.y, a: s.a }); return stick(); }
    s.dead = true;
    if (h.item) return void popJetpack(sim, h.item, s.by);
    const f = sim.fighters[h.fighter];
    if (hurt(sim, f, h.part, def.dmg, { kind: 'nail', by: s.by, a: s.a, push: def.push, x: s.x, y: s.y, item: 'nailgun' }) !== 'hit') return;
    pierceTank(sim, f, h.part, s.a, s.by);
    const wall = sim.phys.ray(s.x, s.y, s.a, 1, f.index).find(q => q.solid), whole = f.alive && f.parts[h.part].state !== 'gone';
    if (!wall || !isLimb(h.part) || (whole && sim.time < f.pinnedUntil + def.pin)) return; // after a pin you get as long again to get away
    s.dead = false; stick();
    if (whole) { sim.bodies[f.index].pin(h.part, def.pin); f.pinnedUntil = sim.time + def.pin; } else hang(sim, s, f, h.part);
  },
  grenade(sim, s) {
    ({ x: s.x, y: s.y, a: s.a, vx: s.vx, vy: s.vy } = sim.boxes.get(s.uid));
    s.fuse -= DT;
    if (s.y < sim.def.kill.y0) s.dead = true;
    else if (s.fuse <= 0) { s.dead = true; blast(sim, s.x, s.y + .05, ITEMS.grenade, s.by, 'grenade'); }
  },
  hook(sim, s) {
    const f = sim.fighters[s.by], def = ITEMS.grapple;
    if (!f.alive || f.utility && f.utility.id !== 'grapple') { s.dead = true; return; }
    const m = sim.bodies[s.by].muzzle(); s.fromX = m.x; s.fromY = m.y;
    if (!s.stuck) {
      const h = fly(sim, s);
      s.left -= HOOK * DT;
      if (h) {
        Object.assign(s, { stuck: true, vx: 0, vy: 0, until: sim.time + 1.2 });
        if (h.fighter !== undefined) { s.on = h.fighter; s.part = h.part; const t = sim.fighters[s.on]; t.lastHitBy = s.by; t.lastHitAt = sim.time; sim.bodies[s.on].stagger(def.daze); }
        else sim.emit('spark', { x: s.x, y: s.y, a: s.a });
      } else if (s.left <= 0) s.dead = true;
      return;
    }
    const t = s.on === undefined ? null : sim.fighters[s.on];
    if (t) { if (t.parts[s.part].state === 'gone') { s.dead = true; return; } [s.x, s.y] = mid(t, s.part); }
    const dx = s.x - f.x, dy = s.y - f.y, d = Math.hypot(dx, dy), who = t ?? f, dir = t ? -1 : 1;
    if (sim.time > s.until || d < (t ? 1.3 : .9)) { // a last hop, so you clear the ledge you reached
      s.dead = true;
      if (t) sim.bodies[t.index].stagger(def.daze);
      if (!t) { const up = jumpSpeed(sim.def, 2.4); sim.bodies[f.index].push(0, Math.min(up, Math.max(f.vy, 6)) - f.vy); } // no higher, or you fly past it
      return;
    }
    const pull = (want, have) => Math.max(-3, Math.min(3, (want - have) * .4));
    sim.bodies[who.index].push(pull(dx / d * dir * def.pull, who.vx), pull(dy / d * dir * def.pull, who.vy) - gravityAt(sim.def, who.vy) * DT);
  },
};

export function updateTraps(sim) {
  for (const t of sim.traps) {
    const floor = sim.phys.ray(t.x, t.y + .4, -Math.PI / 2, 1.2, -1).find(h => h.solid); // rides the crane
    if (floor) { const p = sim.phys.plats[floor.plat]; t.y = floor.y; t.x += p.x - p.was.x; }
    if (!t.open || sim.time < t.armedAt) continue;
    const near = sim.phys.near(t.x, t.y + .1, TRAP.reach).filter(n => sim.fighters[n.fighter].alive && sim.fighters[n.fighter].parts[n.part].state !== 'gone');
    for (const f of sim.fighters) if (f.alive && f.onGround && Math.abs(f.x - t.x) < .3 && Math.abs(sim.bodies[f.index].feet.y - t.y) < .3) for (const part of ['legR2', 'legL2']) if (f.parts[part].state !== 'gone') near.push({ fighter: f.index, part }); // a runner's boots may both be off the ground as he passes
    t.left ||= Math.abs(sim.fighters[t.by].x - t.x) > .8; // it does not bite its owner before he has stepped off it
    const prey = near.filter(q => t.left || q.fighter !== t.by), n = prey.find(q => q.part.startsWith('leg') && q.part.endsWith('2')) ?? prey.find(q => isLimb(q.part)) ?? prey[0];
    if (!n) continue;
    const f = sim.fighters[n.fighter];
    t.open = false; t.gone = sim.time + TRAP.linger;
    sim.emit('trap', { by: t.by, fighter: f.index, part: n.part, x: t.x, y: t.y });
    hurt(sim, f, n.part, ITEMS.trap.dmg, { kind: 'blade', by: t.by, a: Math.PI / 2, x: t.x, y: t.y + .15, item: 'trap' });
    if (!f.alive || f.parts[n.part].state === 'gone') continue;
    f.trappedUntil = sim.time + ITEMS.trap.hold; f.trapX = t.x;
    sim.bodies[f.index].pin(n.part, ITEMS.trap.hold);
  }
  sim.traps = sim.traps.filter(t => t.open || sim.time < t.gone);
}
