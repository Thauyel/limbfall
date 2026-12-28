// One fighter: an upright mover that runs, jumps and stands by exact rules, and ten jointed parts that hang on it with motors.
// createBody(phys, index, x, y): x, y is where the feet go (a spawn point). Call drive(), then phys.step(), then read().
//
// Additions to BLUEPRINT.md:
//   body.act(kind, seconds)      animation: 'swing' (melee), 'throw', 'kick', 'headbutt', 'recoil' (seconds = strength 0..1). When a blow lands is in config.js: ITEMS.*.swing and BOOT
//   body.guard = true            holds the free arm up in front, for the shield
//   body.limp(part, false)       gives a healed part its strength back
//   body.sever(part, a, speed)   optional direction the piece flies (world radians)
//   body.place(part, x, y, a)    carries a severed part, for a limb used as a club. body.fling(part, vx, vy, spin) lets it go.
//   body.feet                    { x, y } between the soles. body.on is the index in arena.plats it stands on, or -1
//   body.parts, body.targets     the Rapier bodies, and the angles they are aiming for (facing right). For tests.
//   drive() adds { t: 'jump' }, { t: 'step' } and { t: 'thud', v } to sim.events, each with fighter, x, y. It reads wounded legs from sim.fighters.
//   read() also writes pinned, and the weapon's x, y, a. hp, state, root, alive and everything else belong to Combat.
import { BOOT, CHILD, DT, ITEMS, MOVE, PARTS as LIST, gravityAt, jumpSpeed, makeRng } from './config.js';
import { LIVE_PART, LOOSE_PART, R } from './physics.js';

// joint height on the parent, length, radius, mass
const SPEC = { torso: [0, .6, .17, 32], head: [.6, .5, .22, 5], arm1: [.5, .31, .092, 2.5], arm2: [-.31, .38, .078, 2], leg1: [0, .38, .135, 8], leg2: [-.38, .5, .1, 4.5] };
const PARTS = ['torso', ...LIST.filter(p => p !== 'torso')]; // parents before children
const UP = { torso: true, head: true }, HAND = .34;
const kindOf = p => p.replace(/[RL]/, ''), PARENT = Object.fromEntries(PARTS.map(p => [p, p === 'torso' ? null : p.endsWith('2') ? p.replace('2', '1') : 'torso']));
const LIMITS = { head: [-.7, .7], arm1: [-3, 3], arm2: [-.2, 2.5], leg1: [-1.1, 2], leg2: [-2.3, .15] }; // facing right, for limbs without strength
const LIVE = { head: [-.9, .9], leg1: [-1.3, 1.9], leg2: [-2.5, .3] }; // wide enough for every pose, narrow enough that a blast does not throw the feet over the head
const DEAD = { ...LIMITS, leg1: [-.5, .8] }, TIP = 1; // a corpse cannot fold in half, or it would stand on its feet and forehead. TIP: how far a living torso can be knocked over
const FORE = { smg: [.3, 0], shotgun: [.29, .02], rifle: [.29, .03], railgun: [.26, 0], rocket: [.3, -.06], axe: [.3, 0], chainsaw: [.1, .24], sledge: [.32, 0] }; // the second hand, from src/items.js
const BARREL = { pistol: .36, smg: .52, nailgun: .52, shotgun: .92, rifle: .96, railgun: 1.17, rocket: .87, chainsaw: .97 }; // from the grip to the far end, also from there
const SIZE = { run: [.3, 1.9], hop: [.3, 1.9], crawl: [.45, .6] }, FOOT = .2, STEP_UP = .3, WALL_SLIDE = 6;
const STAND = .845, LIE = .2;

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v)), lerp = (a, b, t) => a + (b - a) * t, ease = t => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };
const mix = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t)], wrap = a => Math.atan2(Math.sin(a), Math.cos(a)), turn = (a, [x, y]) => [Math.cos(a) * x - Math.sin(a) * y, Math.sin(a) * x + Math.cos(a) * y];
const approach = (v, to, step) => v < to ? Math.min(to, v + step) : Math.max(to, v - step);
/** Two bones to a point. Returns both world angles, 0 = straight down. bend 1 for elbows, -1 for knees. */
function reach([x, y], l1, l2, bend) {
  const D = clamp(Math.hypot(x, y), Math.abs(l1 - l2) + .01, l1 + l2 - .002), a = Math.atan2(x, -y) - bend * Math.acos(clamp((l1 * l1 + D * D - l2 * l2) / (2 * l1 * D), -1, 1));
  return [a, a + bend * (Math.PI - Math.acos(clamp((l1 * l1 + l2 * l2 - D * D) / (2 * l1 * l2), -1, 1)))];
}

export function createBody(phys, index, x, y) {
  const { world, arena, plats, topAt } = phys, rng = makeRng(index * 7919 + 17);
  const b = {}, j = {}, tags = {}, clumps = {}, gone = new Set(), limp = new Set(), now = {}, was = {}, loose = {};
  let d = x > (arena.view.x0 + arena.view.x1) / 2 ? -1 : 1, aim = d > 0 ? 0 : Math.PI, mode = 'run', phase = 0, time = index * 1.7;
  let ground = null, coyote = 0, buffer = 0, wall = 0, wallTime = 0, rising = false, dropping = false, wasJump = false, wasDown = false;
  let knock = 0, stagger = 0, tumble = 0, tumbleDir = 1, squash = 0, stepOff = 0, hip = STAND, landed = 0, recoil = 0, action = null, held = null, weaponAngle = 0, tilt = 0, strength = .75, pin = null, input = {}, haul = null, hang = null, kicked = { x: 0, n: 0 };

  const mover = world.createRigidBody(R.RigidBodyDesc.kinematicPositionBased().setTranslation(x, y + STAND));
  const at = (p, l) => { const o = b[p].translation(), a = b[p].rotation(); return { x: o.x - Math.sin(a) * l, y: o.y + Math.cos(a) * l }; }; // l along the part, up from its joint
  const colliders = (p, f) => { for (let i = 0; i < b[p].numColliders(); i++) f(b[p].collider(i)); };
  const limbs = (p, set = gone) => [p, CHILD[p]].filter(q => q && !set.has(q));
  const working = limb => ['1', '2'].every(n => !gone.has(limb + n) && !limp.has(limb + n));
  const weak = p => limp.has(p) || limp.has(PARENT[p]), hasArm = () => working('armR') || working('armL');
  /** Free distance to scenery. Something you stand inside of, such as a thin platform you jump through, does not count. */
  const space = (x, y, a, far, thin = true) => phys.ray(x, y, a, far, index).find(h => h.solid && h.dist > .02 && (thin || !h.oneWay))?.dist ?? 9;

  function link(p) {
    const parent = PARENT[p], jt = world.createImpulseJoint(R.JointData.revolute({ x: 0, y: SPEC[kindOf(p)][0] }, { x: 0, y: 0 }), parent ? b[parent] : mover, b[p], true);
    jt.configureMotorModel(0); jt.setContactsEnabled(false); if (!parent) jt.setLimits(-TIP, TIP); j[p] = jt; was[p] = undefined; // a blast may bend you over, never spin you round
  }
  function limits(p) { const l = (body.dead ? DEAD : weak(p) || gone.has(p) ? LIMITS : LIVE)[kindOf(p)] ?? [-9, 9]; if (j[p] && p !== 'torso') d > 0 ? j[p].setLimits(l[0], l[1]) : j[p].setLimits(-l[1], -l[0]); }
  function slack(p) { if (!j[p]) return; j[p].configureMotor(0, 0, 0, 1.5); limits(p); }
  function cut(p) { if (!j[p]) return; world.removeImpulseJoint(j[p], true); j[p] = null; }

  for (const p of PARTS) {
    const [, len, r, m] = SPEC[kindOf(p)], up = UP[p], parent = PARENT[p], o = parent ? at(parent, SPEC[kindOf(p)][0]) : { x, y: y + STAND };
    b[p] = world.createRigidBody(R.RigidBodyDesc.dynamic().setTranslation(o.x, o.y).setLinearDamping(.05));
    world.createCollider(R.ColliderDesc.capsule(Math.max(.01, len / 2 - r), r).setTranslation(0, up ? len / 2 : -len / 2).setMass(m).setFriction(1).setRestitution(.1).setCollisionGroups(LIVE_PART), b[p]);
    if (/^leg.2$/.test(p)) world.createCollider(R.ColliderDesc.cuboid(.165, .065).setTranslation(.065 * d, -.435).setMass(.3).setFriction(1).setCollisionGroups(LIVE_PART), b[p]);
    phys.tag(b[p], tags[p] = { fighter: index, part: p, loose: false }); link(p);
  }

  const body = {
    index, dead: false, gone, parts: b, targets: now, fx: x, fy: y, vx: 0, vy: 0, guard: false,
    get feet() { return { x: body.fx, y: body.fy }; }, get mode() { return mode; }, get onGround() { return !!ground; }, get on() { return ground ? ground.i : -1; }, get dir() { return d; },

    drive(i, sim) {
      input = i ?? {}; if (body.dead) return;
      time += DT; for (const p of PARTS) if (!gone.has(p)) b[p].wakeUp();
      const legs = working('legR') + working('legL'), next = legs === 2 ? 'run' : legs ? 'hop' : 'crawl', say = (t, more) => sim?.events?.push({ t, fighter: index, x: body.fx, y: body.fy, ...more });
      if (next !== mode) { mode = next; haul = hang = null; squeeze(); }
      if (landed > 4) say('thud', { v: landed }); landed = 0;

      const parts = sim?.fighters?.[index]?.parts, hurt = parts && PARTS.some(p => p.startsWith('leg') && parts[p]?.state === 'wounded');
      const f = arena.friction, want = clamp(input.move || 0, -1, 1) * (mode === 'run' ? MOVE.run : mode === 'hop' ? MOVE.hopSpeed : MOVE.crawl) * (hurt && mode === 'run' ? MOVE.woundedLeg : 1); // a hop is slow enough already
      const push = Math.abs(want) > .01, control = (knock > 0 ? MOVE.shoved : 1) * (stagger > 0 ? .5 : 1);
      const grip = ground ? MOVE.accelGround * (push ? Math.sqrt(f) : f) : push ? MOVE.accelAir : MOVE.accelAir * (arena.gravity > -10 ? .06 : .35);
      if (!pin?.holds) body.vx = approach(body.vx, want, grip * control * DT);
      knock = Math.max(0, knock - DT); stagger = Math.max(0, stagger - DT); tumble = ground ? 0 : Math.max(0, tumble - DT);

      if (ground) kicked.n = -1;
      coyote = ground ? MOVE.coyote : Math.max(0, coyote - DT); wallTime = Math.max(0, wallTime - DT);
      buffer = input.jump && !wasJump ? MOVE.buffer : Math.max(0, buffer - DT); wasJump = !!input.jump;
      if (buffer > 0 && mode !== 'crawl' && !pin?.holds) {
        const leap = (h, vx) => { body.vy = jumpSpeed(arena, h); body.vx = vx; rising = true; ground = null; coyote = buffer = wallTime = 0; squash = -.06; say('jump'); };
        if (coyote > 0) leap(mode === 'hop' ? MOVE.hopJump : MOVE.jump, body.vx);
        else if (wallTime > 0) { kicked = { x: body.fx, n: Math.abs(body.fx - kicked.x) < .5 ? kicked.n + 1 : 0 }; leap(MOVE.wallKickJump * MOVE.wallTire ** kicked.n, -wall * MOVE.wallKickX); knock = .1; } // nobody climbs one wall for ever
      }
      if (rising && !input.jump && body.vy > 0) { body.vy *= MOVE.jumpCut; rising = false; }
      if (body.vy <= 0) rising = false;
      if (mode === 'crawl' && wallTime > 0 && !haul && want * wall > 0 && hasArm()) haul = ledge(wall);
      if (haul && (want * haul.side <= 0 || knock > 0 || !hasArm())) haul = null;
      if (input.down && !wasDown && ground?.oneWay) { dropping = true; ground = null; coyote = 0; body.vy = Math.min(body.vy, -1); }
      if (!input.down) dropping = false; wasDown = !!input.down;

      const sh = at('torso', .5), ax = (input.aimX ?? body.fx + d) - sh.x, ay = (input.aimY ?? sh.y) - sh.y;
      if (Math.abs(ax) > .12 && (ax > 0 ? 1 : -1) !== d) mirror();
      aim = Math.hypot(ax, ay) > .05 ? Math.atan2(ay, ax) : aim;

      const before = phase; phase += body.vx * d * DT / (mode === 'run' ? lerp(1.3, 2.5, Math.min(1, Math.abs(body.vx) / MOVE.run)) : mode === 'hop' ? 1.7 : .8);
      if (ground && mode !== 'crawl' && Math.floor(before * (mode === 'run' ? 2 : 1)) !== Math.floor(phase * (mode === 'run' ? 2 : 1))) say('step');
      squash *= .84; stepOff *= .72; recoil *= .8;
      if (action && (action.t += DT) >= action.T) action = null;
      Object.assign(now, pose());
    },

    /** Called by phys.step(): gravity, platforms, walls. Feet are a point with a box above it. */
    move() {
      if (pin && (pin.t -= DT) <= 0) unpin();
      if (body.dead) return;
      if (pin?.holds) { body.vx = body.vy = 0; if (ground) { body.fx += ground.x - ground.was.x; body.fy = topAt(ground, body.fx); } return carry(); }
      if (haul) return climb();
      const [hw, h] = SIZE[mode];
      if (ground) { body.fx += ground.x - ground.was.x; if (body.vy > -arena.gravity * DT * 1.2) ground = null; else body.vy = 0; } // more lift than weight takes off
      const v0 = body.vy, [px, py] = ground ? [0, 0] : phys.pull({ x: body.fx, y: body.fy + 1 });
      if (!ground) {
        body.vx += px * DT; body.vy = Math.max(v0 + (gravityAt(arena, v0) + py) * DT, -MOVE.maxFall);
        if (wallTime > MOVE.coyote - DT * 1.5 && (input.move || 0) * wall > .3 && mode !== 'crawl') body.vy = Math.max(body.vy, Math.min(v0, -WALL_SLIDE));
        if (hang) body.vy = Math.max(body.vy, -MOVE.haul);
      }
      slide(body.vx * DT, hw, h); if (hang) body.fx = hang.side > 0 ? Math.min(body.fx, hang.x + hw + .01) : Math.max(body.fx, hang.x - hw - .01);
      if (ground) {
        const under = p => Math.abs(body.fx - p.x) <= p.w / 2 + FOOT, drop = p => body.fy - topAt(p, body.fx);
        if (!under(ground)) { if (mode === 'crawl') hang = lower(ground, body.fx > ground.x ? 1 : -1); ground = plats.find(p => under(p) && drop(p) >= 0 && drop(p) <= STEP_UP) ?? null; if (ground) stepOff += drop(ground); } // walks down a low step without a hop
        if (ground) body.fy = topAt(ground, body.fx);
      } else {
        const from = body.fy, to = from + (v0 + body.vy) / 2 * DT; let best = null, top = to;
        for (const p of plats) {
          if (Math.abs(body.fx - p.x) > p.w / 2 + FOOT) continue;
          const t = topAt(p, body.fx), t0 = p.was.y + (body.fx - p.was.x) * Math.tan(p.was.a);
          if (body.vy <= 0 && from >= t0 - .02 && to <= t && t >= top && !(p.oneWay && dropping)) { best = p; top = t; }
          else if (!p.oneWay && body.vy > 0 && from + h <= p.y - p.h + .02 && to + h > p.y - p.h) { top = p.y - p.h - h; body.vy = 0; rising = false; }
        }
        body.fy = best || body.vy === 0 ? top : to;
        if (best) { ground = best; hang = null; landed = -body.vy; squash = clamp(landed * .02, .03, .34); body.vy = 0; knock *= .5; }
      }
      carry();
    },
    /** A sideways shove that respects walls. */
    nudge(dx) { if (!pin?.holds) { slide(dx, ...SIZE[mode]); mover.setNextKinematicTranslation({ x: body.fx, y: mover.nextTranslation().y }); } },

    push(vx, vy, part) {
      const v = Math.hypot(vx, vy);
      if (part && !gone.has(part)) { // the part that was hit swings around its joint
        const o = b[part].linvel(), [cx, cy] = turn(b[part].rotation(), [0, b[part].localCom().y]), kx = clamp(vx * 1.6, -9, 9), ky = clamp(vy * 1.6, -9, 9);
        b[part].setLinvel({ x: o.x + kx, y: o.y + ky }, true); b[part].setAngvel(b[part].angvel() + clamp((cx * ky - cy * kx) / (cx * cx + cy * cy), -30, 30), true); loose[part] = .2;
      }
      if (body.dead) { for (const p of PARTS) if (!gone.has(p)) { const o = b[p].linvel(); b[p].setLinvel({ x: o.x + vx * .6, y: o.y + vy * .6 }, true); } return; }
      if (pin?.holds) return;
      body.vx += vx; body.vy += vy; if (vy > 1.5) ground = null; if (v > 1.5) hang = null;
      if (v > 2) knock = Math.max(knock, Math.min(.55, (v - 2) * .035));
      if (v > 9) { tumble = .5; tumbleDir = vx < 0 ? -1 : 1; stagger = Math.max(stagger, .3); if (vy > 1.5) coyote = 0; }
    },
    stagger(seconds) { stagger = Math.max(stagger, seconds); },
    act(kind, seconds) {
      if (kind === 'recoil') recoil = Math.min(1.3, recoil + (seconds ?? .5));
      else { const T = seconds || { swing: .4, kick: BOOT.end, headbutt: BOOT.end }[kind] || .3; action = { kind, t: 0, T, wind: (held?.swing ?? [.05, .12])[0] / T, cut: (held?.swing ?? [.05, .12])[1] / T }; }
    },
    hold(def) { held = def ? { ...def, id: def.id ?? Object.keys(ITEMS).find(k => ITEMS[k] === def) } : null; if (action?.kind === 'swing') action = null; },
    muzzle() {
      const s = mainArm();
      if (!held || !s) return { ...at('torso', .5), a: aim };
      return { ...at(`arm${s}2`, -HAND), a: points() ? sight(at(`arm${s}2`, -HAND)) : d > 0 ? weaponAngle : Math.PI - weaponAngle };
    },

    limp(p, on = true) { if (p === 'torso' || p === 'head' || gone.has(p)) return; on ? limp.add(p) : limp.delete(p); for (const q of limbs(p)) if (j[q]) { limits(q); if (!on && !weak(q)) j[q].configureMotor(0, 0, 0, 0); } },
    sever(p, a, speed = 5) {
      if (p === 'torso' || !b[p] || gone.has(p)) return;
      const taken = limbs(p); if (taken.some(q => q === pin?.part)) unpin();
      cut(p); for (const q of taken) { gone.add(q); limp.delete(q); } clumps.body && (clumps.body.bodies = clumps.body.bodies.filter(o => !taken.some(q => b[q] === o)));
      release(taken); clumps[p] = phys.clump(taken.map(q => b[q]));
      const out = a ?? (p === 'head' ? Math.PI / 2 + rng.range(-.5, .5) : Math.PI / 2 - d * rng.range(-.9, .9)), kick = speed * rng.range(.7, 1.2), spin = rng.range(6, 14) * (rng() < .5 ? -1 : 1);
      for (const q of taken) { const v = b[q].linvel(); b[q].setLinvel({ x: clamp(v.x, -14, 14) + Math.cos(out) * kick, y: clamp(v.y, -10, 10) + Math.sin(out) * kick + 1.5 }, true); b[q].setAngvel(spin, true); }
    },
    attach(p) {
      if (body.dead || p === 'torso' || p === 'head' || !b[p]) return;
      if (gone.has(PARENT[p])) body.attach(PARENT[p]);
      for (const q of [p, CHILD[p]]) if (q) {
        limp.delete(q); if (!gone.has(q)) continue; if (pin?.part === q) unpin();
        for (const k in clumps) if (clumps[k]?.bodies.includes(b[q])) { phys.unclump(clumps[k]); clumps[k] = null; }
        cut(q); gone.delete(q); b[q].setEnabled(true); b[q].enableCcd(false); b[q].setAngularDamping(0); tags[q].loose = false; colliders(q, c => c.setCollisionGroups(LIVE_PART));
        const o = at(PARENT[q], SPEC[kindOf(q)][0]), v = b.torso.linvel(); b[q].setTranslation(o, true); b[q].setRotation(b[PARENT[q]].rotation(), true); b[q].setLinvel(v, true); b[q].setAngvel(0, true); link(q); limits(q);
      }
    },
    place(p, px, py, a) {
      if (!gone.has(p)) return; if (j[p]) p = PARENT[p]; // a forearm still on its severed arm
      let o = { x: px, y: py }; for (const q of [p, CHILD[p]]) if (q && gone.has(q) && (q === p || j[q])) { b[q].setEnabled(true); b[q].setTranslation(o, true); b[q].setRotation(a, true); b[q].setLinvel({ x: 0, y: 0 }, true); b[q].setAngvel(0, true); o = at(p, -.31 - (p.startsWith('leg') ? .07 : 0)); }
    },
    fling(p, vx, vy, spin = 0) { if (j[p] && gone.has(p)) p = PARENT[p]; if (gone.has(p)) for (const q of limbs(p, new Set())) if (q === p || j[q]) { b[q].setLinvel({ x: vx, y: vy }, true); b[q].setAngvel(spin, true); } },
    pin(p, seconds) {
      if (!b[p]?.isEnabled()) return; unpin(); b[p].wakeUp(); // Rapier crashes on a joint to a switched off body
      const holds = !gone.has(p) && !body.dead, to = holds && ground ? ground.body : phys.anchor, c = b[p].worldCom(), o = to.translation(), [ax, ay] = turn(-to.rotation(), [c.x - o.x, c.y - o.y]); // on the crane, it moves with the crane
      pin = { part: p, t: seconds, holds, joint: world.createImpulseJoint(R.JointData.revolute({ x: ax, y: ay }, b[p].localCom()), to, b[p], true) };
    },
    die() {
      if (body.dead) return;
      body.dead = true; unpin(); cut('torso'); world.removeRigidBody(mover); action = haul = null;
      for (const p of ['legR2', 'legL2']) if (!gone.has(p)) colliders(p, c => c.setFriction(.15)); // the feet slide away from under it
      const attached = PARTS.filter(p => !gone.has(p)); attached.sort((p, q) => (q === 'torso') - (p === 'torso'));
      release(attached); clumps.body = phys.clump(attached.map(p => b[p]));
    },

    read(t) {
      const o = b.torso.translation(), v = b.torso.linvel();
      t.x = o.x; t.y = o.y; t.vx = body.dead ? v.x : body.vx; t.vy = body.dead ? v.y : body.vy; t.dir = d; t.onGround = !!ground; t.mode = mode; t.aim = aim; t.runPhase = phase; t.pinned = !!pin; t.parts ??= {};
      for (const p of PARTS) { const q = t.parts[p] ??= {}, c = b[p].translation(), u = b[p].linvel(); q.x = c.x; q.y = c.y; q.a = b[p].rotation(); q.vx = u.x; q.vy = u.y; }
      if (t.weapon) { const m = body.muzzle(); t.weapon.x = m.x; t.weapon.y = m.y; t.weapon.a = m.a + (points() ? (recoil * .22 + tilt) * d : 0); }
      return t;
    },
  };

  const mainArm = () => working('armR') ? 'R' : working('armL') ? 'L' : null;
  const points = () => !held || held.cls !== 'melee' || !!held.dps;
  /** The shot goes through the crosshair, unless that is nearly touching the fighter. */
  function sight(from) { const x = input.aimX ?? body.fx + d, y = input.aimY ?? from.y; return Math.hypot(x - from.x, y - from.y) > 1.2 ? Math.atan2(y - from.y, x - from.x) : aim; }
  function unpin() { if (!pin) return; if (pin.joint.isValid()) world.removeImpulseJoint(pin.joint, true); pin = null; }

  function release(list) {
    // Hands may be inside a wall while alive. Take them out before they start to collide with it.
    let sx = 0, sy = 0; const c = b.torso.translation();
    for (const p of list) for (const l of UP[p] ? [.1, SPEC[kindOf(p)][1] - .1] : [-.05, .1 - SPEC[kindOf(p)][1]]) {
      const o = at(p, l), r = SPEC[kindOf(p)][2];
      for (const q of plats) if (!q.oneWay) {
        const left = q.x - q.w / 2, right = q.x + q.w / 2, low = q.y - q.h; if (o.x < left - r || o.x > right + r || o.y > q.y + r || o.y < low - r) continue;
        if (c.y >= q.y) sy = Math.max(sy, q.y + r - o.y); else if (c.x <= left) sx = Math.min(sx, left - r - o.x); else if (c.x >= right) sx = Math.max(sx, right + r - o.x);
      }
    }
    for (const p of list) {
      const o = b[p].translation(); b[p].setTranslation({ x: o.x + sx, y: o.y + sy }, true); b[p].enableCcd(true); b[p].setAngularDamping(p === 'head' ? 1.5 : .8);
      tags[p].loose = true; colliders(p, k => k.setCollisionGroups(LOOSE_PART)); if (j[p]) slack(p);
    }
  }

  /** Everything flips around the hip in one step, so turning never swings a limb. */
  function mirror() {
    d = -d; const hx = mover.translation().x;
    for (const p of PARTS) if (!gone.has(p)) {
      const o = b[p].translation(), v = b[p].linvel(); b[p].setTranslation({ x: 2 * hx - o.x, y: o.y }, true); b[p].setRotation(-b[p].rotation(), true); b[p].setLinvel({ x: 2 * body.vx - v.x, y: v.y }, true); b[p].setAngvel(-b[p].angvel(), true);
      if (was[p] !== undefined) was[p] = -was[p]; limits(p);
      if (/^leg.2$/.test(p)) b[p].collider(1).setTranslationWrtParent({ x: .065 * d, y: -.435 });
    }
  }

  function slide(dx, hw, h) {
    for (const p of plats) if (!p.oneWay) {
      const left = p.x - p.w / 2 - hw, right = p.x + p.w / 2 + hw, low = p.y - p.h; if (body.fy >= p.y - .001 || body.fy + h <= low + .02) continue;
      const to = body.fx + dx;
      if (p.y - body.fy <= STEP_UP) { // a low step is no wall: walk on, and rise once the feet are over its edge. Also catches a ledge just missed.
        if (body.vy <= 0 && Math.abs(to - p.x) <= p.w / 2 + FOOT) { stepOff -= p.y - body.fy; body.fy = p.y; body.vy = 0; ground = p; }
        continue;
      }
      const high = body.fy + .3 < p.y && body.fy + h > low + .3; let side = 0;
      if (body.fx <= left + .001 && to > left) side = 1; else if (body.fx >= right - .001 && to < right) side = -1;
      else if (body.fx > left && body.fx < right) { const l = body.fx - left, r = right - body.fx; side = l < r ? 1 : -1; if (Math.min(l, r) > .5) continue; } // edged in: ease out sideways
      if (!side) { if (high && (Math.abs(body.fx - left) < .04 || Math.abs(body.fx - right) < .04)) touch(body.fx <= left + .04 ? 1 : -1); continue; }
      body.fx = side > 0 ? left : right; dx = 0; if (body.vx * side > 0) body.vx = 0; if (high) touch(side);
    }
    body.fx += dx;
  }
  function touch(side) { wall = side; wallTime = MOVE.coyote; }
  /** The ledge a legless fighter can pull up on at this side, if there is room on top. */
  function ledge(side) {
    const x = body.fx + side * (SIZE.crawl[0] + .2), p = plats.find(q => !q.oneWay && Math.abs(q.x - side * (q.w / 2 + SIZE.crawl[0]) - body.fx) < .06 && q.y - body.fy > STEP_UP && q.y - body.fy <= MOVE.ledge);
    return p && !plats.some(q => !q.oneWay && q !== p && Math.abs(x - q.x) < q.w / 2 && q.y > p.y && q.y - q.h < p.y + SIZE.crawl[1]) ? { p, side } : null;
  }
  /** Over an edge with the floor as close as that, you let yourself down by the hands. Anywhere else you just drop. */
  function lower(p, side) { const x = p.x + side * p.w / 2, floor = phys.floor(x + side * SIZE.crawl[0], p.y - .1); return floor && p.y - floor.y <= MOVE.ledge && p.y - floor.y > STEP_UP ? { x, y: p.y, side } : null; }
  function climb() {
    const { p, side } = haul; ground = null; body.vx = 0; body.vy = MOVE.haul;
    if (body.fy < p.y) body.fy = Math.min(p.y, body.fy + MOVE.haul * DT);
    else { body.vy = 0; body.fx += side * MOVE.crawl * DT; if ((body.fx - p.x) * side > -p.w / 2 - FOOT + .02) { ground = p; haul = null; } }
    carry();
  }
  function squeeze() { slide(0, ...SIZE[mode]); } // the box changes size with the mode
  function carry() { mover.setNextKinematicTranslation({ x: body.fx, y: body.fy + hip + stepOff }); strain(); }

  /** Target angles for every part, facing right. */
  function pose() {
    const s = clamp(body.vx * d / MOVE.run, -1.2, 1.2), pace = ease(Math.abs(body.vx) / 2.2), air = !ground, crawl = mode === 'crawl', room = space(body.fx, body.fy + (crawl ? .35 : 1.1), d > 0 ? 0 : Math.PI, 1.4, false), T = {}, al = wrap(d > 0 ? aim : Math.PI - aim), breath = Math.sin(time * 2.1);
    const act = action?.kind, k = action ? action.t / action.T : 0, bump = act ? Math.sin(Math.PI * clamp((k - .15) / .7, 0, 1)) : 0, main = mainArm();
    let lean = crawl ? Math.min(haul || (hang && air) ? .4 : 1.22, Math.asin(clamp((room - .24) / .8, .1, .95))) : .05 + s * .17 + breath * .012 - al * .08 + Math.max(0, squash) * 1.1 - recoil * .1, goal = STAND + breath * .006;
    if (air && !crawl) lean += clamp(body.vy * .012, -.12, .12);
    if (stagger > 0 && !crawl) lean -= .28;
    if (tumble > 0 && !crawl) lean = lerp(lean, tumbleDir * d * -1.15, ease(tumble * 3));

    // Legs: the feet follow paths and the knees work themselves out, so soles don't slide.
    const steps = ground && !crawl ? pace : 0, duty = lerp(.6, mode === 'hop' ? .42 : .36, Math.abs(s)), stride = duty * (mode === 'hop' ? 1.7 : lerp(1.3, 2.5, Math.min(1, Math.abs(s))));
    if (steps) goal = lerp(goal, mode === 'hop' ? .8 + .11 * Math.cos(2 * Math.PI * (phase - duty / 2) + Math.PI) : .785 + .035 * Math.cos(4 * Math.PI * (phase - duty / 2) + Math.PI), steps);
    if (mode === 'hop' && !steps && !air) goal = .83;
    if (crawl) goal = LIE + .03 * Math.abs(Math.sin(phase * Math.PI)) * pace;
    if (air && !crawl) goal = .8;
    hip = lerp(hip, goal - squash, crawl ? .2 : .45);
    ['R', 'L'].forEach((side, n) => {
      const one = `leg${side}1`, two = `leg${side}2`, u = ((phase + (mode === 'run' ? n / 2 : 0)) % 1 + 1) % 1;
      let foot = [n ? -.2 : .17, -hip];
      if (mode === 'hop') foot = [.03, -hip];
      if (steps) {
        const w = (u - duty) / (1 - duty), path = u < duty ? [stride * (.5 - u / duty) + .03, -hip] : [lerp(-stride / 2, stride / 2, ease(w)) + .03, -hip + (mode === 'hop' ? .2 : .14 + .26 * Math.abs(s)) * Math.sin(Math.PI * Math.pow(w, .8))];
        foot = mix(foot, path, steps);
      }
      if (air) foot = mix(n ? [-.3, -.6] : [.2, -.68], n ? [-.2, -.76] : [.26, -.46], ease((body.vy + 5) / 9));
      if (act === 'kick' && side === kickLeg()) foot = k < .55 ? mix([.2, -.36], turn(clamp(al, -.5, .7), [.86, .05]), ease(k / .2)) : mix([.8, 0], foot, ease((k - .55) / .45)); // no wind-up: a kick is the quick answer
      let [a1, a2] = reach(foot, .38, .5, -1);
      if (crawl) { a1 = -1.5 + .06 * Math.sin(phase * 6.28 + n * 3); a2 = a1 - .06; }
      else if (!working(`leg${side}`)) { a1 = weak(one) || weak(two) ? -.42 : .3 + .25 * Math.sin(time * 5 + n) * pace; a2 = a1 + .4; }
      T[one] = a1; T[two] = a2;
    });
    const [back, into] = held?.hands === 2 ? [-.34, .48] : [-.16, .36], { wind, cut } = action ?? {};
    if (act === 'swing' && !crawl) lean += k < wind ? back * ease(k / wind) : lerp(back, into, ease((k - wind) / .14)) * (1 - ease((k - cut) / (1 - cut)));
    if (act === 'kick') lean -= bump * .38;
    if (act === 'headbutt') lean += (crawl ? -.5 : .75) * Math.sin(Math.PI * clamp(k / .5, 0, 1));
    T.torso = -lean; T.head = crawl ? -.25 + al * .3 : -lean * .35 + al * .38 - (act === 'headbutt' ? bump * .5 : 0);

    // Arms
    const free = n => {
      const swing = Math.sin(2 * Math.PI * (phase + n / 2 - duty / 2)) * -.8 * Math.min(1, Math.abs(s) * 1.3) * steps;
      if (crawl) { const w = 2 * Math.PI * (phase + n / 2), sh = hip + .5 * Math.cos(lean); return reach([.34 + .24 * Math.cos(w) * pace, .06 - sh + .12 * Math.max(0, Math.sin(w)) * pace], .31, HAND, 1); }
      if (air) { const up = ease((body.vy + 4) / 8); return n ? [lerp(-1.5, -.7, up), lerp(-.9, .2, up)] : [lerp(1.7, .5, up), lerp(2.3, 1.6, up)]; }
      const rest = n ? [.5 + breath * .03, 1.75] : [-.12 + breath * .04, 1.15], run = [swing, swing + 1.35];
      return mix(rest, run, steps).map((v, i) => v + squash * (i ? 1 : 2));
    };
    const arm = { R: free(0), L: free(1) }, sx = .5 * Math.sin(lean), sy = hip + .5 * Math.cos(lean), grip = !held || !main ? null : weapon(al, k, room - sx);
    const edge = haul ? [haul.p.x - haul.side * (haul.p.w / 2 - .1), haul.p.y] : hang && !ground ? [hang.x - hang.side * .1, hang.y] : null;
    for (const side of ['R', 'L']) {
      const [a1, a2] = arm[side];
      if (edge) arm[side] = reach([(edge[0] - body.fx) * d - sx, edge[1] + .04 - body.fy - sy], .31, HAND, (edge[0] - body.fx) * d < sx ? -1 : 1); // hands on the ledge
      else if (sx + Math.sin(a1) * .31 + Math.sin(a2) * HAND > room - .09) arm[side] = reach([room - .1 - sx, side === 'R' ? -.22 : -.02], .31, HAND, 1); // palms against the wall
    }
    if (grip) {
      arm[main] = reach(grip, .31, HAND, 1);
      const off = main === 'R' ? 'L' : 'R', fore = FORE[held.id] ?? (held.hands === 2 ? [.29, 0] : null);
      if (held.hands === 2 && fore && working(`arm${off}`)) { const f = turn(weaponAngle, fore); arm[off] = reach([grip[0] + f[0], grip[1] + f[1]], .31, HAND, 1); }
    } else if (act === 'throw' && main && k < .7) arm[main] = reach(turn(al, [.62, .05]), .31, HAND, 1); // it has left the hand already: follow through
    const off = main === 'R' ? 'L' : 'R'; if (body.guard && working(`arm${off}`)) arm[off] = reach(turn(clamp(al, -.8, .8), [clamp(room - sx - .1, .16, .42), -.04]), .31, HAND, 1);
    for (const side of ['R', 'L']) {
      if (!working(`arm${side}`)) { if (weak(`arm${side}1`)) arm[side] = crawl ? [-1.3, -1.4] : [-.12, -.5]; else arm[side] = [arm[side][0], crawl ? arm[side][0] : -.4]; }
      [T[`arm${side}1`], T[`arm${side}2`]] = arm[side];
    }
    return T;
  }
  const kickLeg = () => working('legR') ? 'R' : 'L';

  /** Where the main hand goes from the shoulder, facing right. Sets the weapon's angle. room: how far it is to a wall in front. */
  function weapon(al, k, room) {
    if (points()) { // in front of a wall the gun comes in to the chest, and if that is not enough it turns aside, to where there is room
      const hand = held.hands === 2 ? held.id === 'rocket' ? [.2, .05] : [.33, -.12] : [.57, -.02], len = BARREL[held.id] ?? .5, sh = at('torso', .5), far = space(sh.x, sh.y, aim, 1.9), full = Math.hypot(...hand), near = clamp(far - len - .04, .12, full) / full;
      let [x, y] = turn(held.hands === 2 ? al * .55 : al, hand.map(v => v * near)); x = Math.min(x, room - .1);
      let goal = 0; if (near * full + len > far) for (let n = 1, best = 9; n < 34; n++) { const t = (n >> 1) * .15 * (n % 2 ? 1 : -1), cost = Math.abs(t) * (t * tilt > 0 ? .7 : 1); if (cost < best && space(sh.x + x * d, sh.y + y, aim + t * d, len + .02) > len) { best = cost; goal = t; } }
      tilt += (goal - tilt) * .4; if (Math.abs(tilt) < .01) tilt = 0;
      weaponAngle = al + tilt;
      const shake = held.dps && input.attack ? .012 : 0;
      return [x - Math.cos(al) * recoil * .13 + Math.sin(time * 190) * shake, y - Math.sin(al) * recoil * .13 + Math.cos(time * 230) * shake];
    }
    const ready = [clamp(room - .12, .1, .33), -.18], rest = Math.max(al * .5 + .95, Math.acos(clamp((room - ready[0]) / held.reach, -.3, 1))); // the blade stands up in front of a wall
    if (action?.kind !== 'swing') { weaponAngle = lerp(weaponAngle, rest, .3); return ready; }
    const high = al + 2.3, low = al - 1, up = [-.04, .34];
    const { wind, cut } = action;
    if (k < wind) { const e = ease(k / wind); weaponAngle = lerp(rest, high, e); return mix(ready, up, e); }
    if (k < cut) { const e = (k - wind) / (cut - wind), q = e * (2 - e); weaponAngle = lerp(high, low, q); return mix(up, turn(clamp(weaponAngle, al - .7, al + 1.3), [.56, 0]), Math.min(1, q * 2.2)); }
    const e = ease((k - cut) / (1 - cut)); weaponAngle = lerp(low, rest, e); return mix(turn(al - .7, [.56, 0]), ready, e);
  }

  /**
   * The motors: every part gets the speed that takes it to its target angle, blended in by strength.
   * Rapier's own joint motors trailed a run by up to 2 rad. This stays close, and a hit only has to lower the strength.
   */
  function strain() {
    const m0 = mover.translation(), m1 = mover.nextTranslation(), speed = {}, fast = 16; strength = stagger > 0 ? .05 : Math.min(.75, strength + .07);
    for (const p of PARTS) if (!gone.has(p)) {
      const parent = PARENT[p], a = b[p].rotation(), goal = now[p] * d, h = SPEC[kindOf(p)][0], up = parent ? speed[parent] : { x: (m1.x - m0.x) / DT, y: (m1.y - m0.y) / DT, w: 0, a: 0 };
      const step = was[p] === undefined ? 0 : wrap(goal - was[p]); was[p] = goal;
      const w = clamp(((Math.abs(step) < .4 ? step : 0) + wrap(goal - a - (Math.abs(step) < .4 ? step : 0)) * .4) / DT, -45, 45);
      const x = up.x - Math.cos(up.a) * h * up.w, y = up.y - Math.sin(up.a) * h * up.w; // speed of the joint
      if (weak(p)) { j[p].configureMotor(wrap(goal - up.a), 0, 30, 3.5); if (mode !== 'crawl') { speed[p] = { x, y, w: b[p].angvel(), a }; continue; } }
      speed[p] = { x, y, w, a }; loose[p] = Math.max(0, (loose[p] ?? 0) - DT);
      const c = b[p].localCom(), cx = Math.cos(a) * c.x - Math.sin(a) * c.y, cy = Math.sin(a) * c.x + Math.cos(a) * c.y, v = b[p].linvel(), wild = fast / Math.max(fast, Math.hypot(v.x - up.x, v.y - up.y)), k = weak(p) ? .3 : strength * (1 - .95 * Math.min(1, loose[p] / .13)); // lying down, a limp leg must not sink through the floor
      if (wild < 1) { v.x = up.x + (v.x - up.x) * wild; v.y = up.y + (v.y - up.y) * wild; } // a hit limb whips round, it does not turn into a blur
      b[p].setLinvel({ x: lerp(v.x, x - w * cy, k), y: lerp(v.y, y + w * cx, k) }, true); b[p].setAngvel(lerp(b[p].angvel(), w, k), true);
    }
  }

  for (const p of PARTS) limits(p);
  phys.fighters.push(body);
  return body;
}
