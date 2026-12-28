// Damage, severing, bleeding, guns and melee. Everything that hurts goes through hurt().
import { BOOT, DT, PARTS, CHILD, WOUNDED, BROKEN, DAMAGE, ITEMS } from './config.js';
import { dropHeld, throwHeld, limbItem, nudge } from './drops.js';

export const REACH = .5; // an arm's length in front of the shoulder, added to a weapon's own reach
const KICK = { reach: 1.3, half: .9, every: .5 };
const BLUNT = new Set(['blunt', 'fall']);
const LEN = { head: .5, torso: .6, arm1: .31, arm2: .34, leg1: .38, leg2: .5 }, RADIUS = { head: .22, torso: .17, arm1: .092, arm2: .078, leg1: .135, leg2: .1 }; // as in body.js
export const isLimb = p => p !== 'head' && p !== 'torso';
const limbOf = p => p.slice(0, 4);
export const works = p => p.state === 'ok' || p.state === 'wounded';
export const limbOk = (f, limb) => works(f.parts[limb + '1']) && works(f.parts[limb + '2']); // limb: 'armR', 'legL', ...
export const armsOk = f => limbOk(f, 'armR') + limbOk(f, 'armL');
export const legsOk = f => limbOk(f, 'legR') + limbOk(f, 'legL');
const NO_HANDS = new Set(['patch', 'spare', 'jetpack']); // a fighter without arms must still be able to use the help drop
export const canHold = (f, id) => armsOk(f) >= (ITEMS[id].hands ?? (NO_HANDS.has(id) ? 0 : 1));
export const usingArm = f => limbOk(f, 'armR') ? 'armR' : 'armL';
/** Middle of a part. Its x, y is the joint nearest the body; limbs hang down from it, torso and head stand up. */
export const mid = (f, part) => { const p = f.parts[part], n = LEN[part.replace(/[RL]/, '')] / (isLimb(part) ? -2 : 2); return [p.x - Math.sin(p.a) * n, p.y + Math.cos(p.a) * n]; };
export const tip = (f, part) => { const p = f.parts[part], n = LEN[part.replace(/[RL]/, '')]; return [p.x + Math.sin(p.a) * n, p.y - Math.cos(p.a) * n]; };
export const angleTo = (a, b) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));

export function setHp(sim, f, part, hp) {
  const p = f.parts[part], was = p.state, share = hp / p.max;
  p.hp = Math.max(0, hp);
  p.state = share < BROKEN && isLimb(part) ? 'broken' : share < WOUNDED ? 'wounded' : 'ok'; // a hurt head or torso never stops working
  if (p.state === 'broken' && was !== 'broken') { sim.bodies[f.index].limp(part, true); sim.emit('break', { fighter: f.index, part, x: p.x, y: p.y }); }
  if (was === 'broken' && p.state !== 'broken') sim.bodies[f.index].limp(part, false);
}

/** The shield faces where its owner aims. a = direction the harm travels in. */
export const blocks = (f, a) => f.blocking && Math.cos(a - f.aim) < -.25;

/** One blow on one part. Returns 'block', 'gone' (nothing left to hurt) or 'hit'. */
export function hurt(sim, f, part, dmg, { kind, by = -1, a = 0, push = 0, x, y, item = null, bleeds = false }) {
  const p = f.parts[part], body = sim.bodies[f.index];
  if (x === undefined) [x, y] = mid(f, part);
  const vx = Math.cos(a) * push, vy = Math.sin(a) * push;
  if (p.state === 'gone') { body.fling(part, vx * 2, vy * 2 + 2, 12); return 'gone'; }
  if (f.alive && by >= 0 && by !== f.index) { f.lastHitBy = by; f.lastHitAt = sim.time; f.lastItem = item; }
  if (f.alive && blocks(f, a)) {
    f.utility.left -= ITEMS[item]?.splitsShield ? Infinity : dmg;
    sim.emit('block', { fighter: f.index, x, y, a, by, broken: f.utility.left <= 0 });
    if (f.utility.left <= 0) { f.utility = null; f.blocking = false; }
    body.push(vx * .5, vy * .5);
    return 'block';
  }
  if (part === 'head') dmg = Math.min(dmg, DAMAGE.headCap);
  sim.emit('hit', { fighter: f.index, part, x, y, a, dmg, by, kind, item });
  body.push(vx, vy, part);
  if (push >= 5) body.stagger(Math.min(.6, push * .035));
  const floor = BLUNT.has(kind) && isLimb(part) && p.state !== 'broken' ? p.max * DAMAGE.bluntFloor : 0;
  const hp = Math.max(p.hp - dmg, Math.min(floor, p.hp)), lost = p.hp - Math.max(0, hp);
  if (hp > 0 || part === 'torso') setHp(sim, f, part, hp); else sever(sim, f, part, { by, a, push, x, y });
  if (isLimb(part) && f.alive) f.parts.torso.hp -= lost * DAMAGE.limbToTorso; // of what the limb really lost, or one big hit on a forearm would kill
  if (isLimb(part)) checkHands(sim, f);
  if (!f.alive) return 'hit';
  if (part === 'head' && hp <= 0) kill(sim, f, { by, cause: kind, item });
  else if (f.parts.torso.hp <= 0) kill(sim, f, { by, cause: kind, item });
  else {
    setHp(sim, f, 'torso', f.parts.torso.hp);
    if (bleeds && p.state !== 'gone') f.bleeds.push({ part, left: DAMAGE.batBleedTime, by });
  }
  return 'hit';
}

export function sever(sim, f, part, { by = -1, a = 0, push = 0, x, y }) {
  const body = sim.bodies[f.index];
  const cut = [part, CHILD[part]].filter(q => q && f.parts[q].state !== 'gone');
  const gripped = f.weapon && cut.includes(f.weaponArm + '2');
  for (const q of cut) Object.assign(f.parts[q], { state: 'gone', hp: 0, root: part });
  body.sever(part, a, 5 + Math.min(push, 14) * .5); // the piece flies the way the shot went
  sim.emit('sever', { fighter: f.index, part, x: x ?? f.parts[part].x, y: y ?? f.parts[part].y, a, by });
  if (part === 'head') return;
  limbItem(sim, { fighter: f.index, part });
  if (!f.alive) return;
  f.bleeds = f.bleeds.filter(b => limbOf(b.part) !== limbOf(part));
  f.bleeds.push({ part, left: DAMAGE.bleedTime, by, stump: true });
  if (f.helpAt === null) f.helpAt = sim.time + DAMAGE.helpDelay;
  if (gripped) dropHeld(sim, f, 'weapon', { grip: { fighter: f.index, part: f.weaponArm + '2', until: sim.time + .6 } });
}

/** Broken or missing arms let go of what they can no longer carry. */
export function checkHands(sim, f) {
  if (f.weapon && (!limbOk(f, f.weaponArm) || !canHold(f, f.weapon.id))) dropHeld(sim, f, 'weapon');
  if (f.utility && !canHold(f, f.utility.id)) dropHeld(sim, f, 'utility');
}

export function kill(sim, f, { by = -1, cause, item = null }) {
  if (!f.alive) return;
  if (by < 0) by = f.lastHitBy; // knocked into a pit or a blade: whoever hit you last gets the kill
  if (by >= 0) item ??= f.lastItem;
  f.alive = false;
  f.parts.torso.hp = Math.max(0, f.parts.torso.hp);
  f.bleeds = []; f.bleeding = 0; f.swing = f.boot = null;
  Object.assign(f, { blocking: false, jetting: false, trapped: false, cutting: false });
  dropHeld(sim, f, 'weapon'); dropHeld(sim, f, 'utility');
  sim.bodies[f.index].die();
  sim.emit('death', { fighter: f.index, by, cause, item, x: f.x, y: f.y });
}

export function bleed(sim, f) {
  for (const b of f.bleeds) {
    b.left -= DT;
    f.parts.torso.hp -= DAMAGE.bleedRate * DT;
    if (f.parts.torso.hp <= 0) return kill(sim, f, { by: f.lastHitBy >= 0 ? f.lastHitBy : b.by, cause: 'bleed' });
  }
  f.bleeds = f.bleeds.filter(b => b.left > 0);
  f.bleeding = f.bleeds.filter(b => b.stump).length;
}

/** Nothing solid between two points. */
export function clearLine(sim, x, y, tx, ty) {
  const d = Math.hypot(tx - x, ty - y);
  return d < .05 || !sim.phys.ray(x, y, Math.atan2(ty - y, tx - x), d - .05, -1).some(h => h.solid);
}

/** Attached parts within r, nearest first. Corpses come apart too, but phys.near only knows the living. */
function around(sim, x, y, r) {
  const list = sim.phys.near(x, y, r);
  for (const f of sim.fighters) if (!f.alive) for (const part of PARTS) {
    if (f.parts[part].state === 'gone') continue;
    const [px, py] = mid(f, part), dist = Math.max(0, Math.hypot(px - x, py - y) - .15);
    if (dist < r) list.push({ fighter: f.index, part, dist });
  }
  return list.sort((a, b) => a.dist - b.dist);
}

export function blast(sim, x, y, { dmg, blast: r, push }, by, item) {
  sim.emit('blast', { x, y, r, by, item });
  const near = around(sim, x, y, r);
  for (const f of sim.fighters) {
    const whole = near.filter(n => n.fighter === f.index && clearLine(sim, x, y, ...mid(f, n.part)));
    const [mx, my] = mid(f, 'torso'), a = Math.atan2(my - y, mx - x);
    if (whole.length && f.alive) {
      const v = push * (1 - whole[0].dist / r);
      sim.bodies[f.index].push(Math.cos(a) * v, Math.sin(a) * v + v * .35);
      sim.bodies[f.index].stagger(Math.min(.6, v * .05));
    }
    for (const n of whole.slice(0, 3)) {
      if (f.parts[n.part].state === 'gone') continue; // its upper half went first
      const [px, py] = mid(f, n.part), k = 1 - n.dist / r;
      hurt(sim, f, n.part, dmg * k, { kind: 'blast', by, a: Math.atan2(py - y, px - x), item });
    }
  }
  nudge(sim, x, y, r, push, by);
}

/** From the shoulder, or from a height above the hip, to the crosshair. */
export const aimFrom = (f, input, up = .5) => { const [x, y] = [f.x, f.y + up]; return { x, y, a: Math.atan2(input.aimY - y, input.aimX - x), far: Math.hypot(input.aimX - x, input.aimY - y) }; };
export function wobble(sim, f) {
  const arm = f.weapon && f.weaponArm;
  if (!arm || (f.parts[arm + '1'].state === 'ok' && f.parts[arm + '2'].state === 'ok')) return 0;
  return (Math.sin(sim.time * 5.3 + f.index) + Math.sin(sim.time * 8.9 + f.index * 2)) * .5 * 3 * Math.PI / 180;
}

function trace(sim, f, x, y, a, def, item) {
  const met = {};
  for (const h of sim.phys.ray(x, y, a, def.range, f.index, true)) {
    if (h.solid) { sim.emit('spark', { x: h.x, y: h.y, a }); return { x: h.x, y: h.y, hit: 'solid' }; }
    if (h.item) { if (popJetpack(sim, h.item, f.index)) return { x: h.x, y: h.y, hit: 'item' }; continue; }
    if (h.fighter === undefined) continue;
    const t = sim.fighters[h.fighter], alive = t.alive;
    if ((met[t.index] ?? 0) >= (def.pierce ? 2 : 1)) continue;
    const got = hurt(sim, t, h.part, def.dmg, { kind: 'bullet', by: f.index, a, push: def.push, x: h.x, y: h.y, item });
    if (got === 'gone') continue; // loose limbs and corpses jump, but do not stop a bullet
    met[t.index] = (met[t.index] ?? 0) + 1;
    if (got === 'hit') pierceTank(sim, t, h.part, a, f.index);
    if (got === 'block' || (alive && !def.pierce)) return { x: h.x, y: h.y, hit: got === 'block' ? 'block' : 'part', fighter: t.index };
  }
  return { x: x + Math.cos(a) * def.range, y: y + Math.sin(a) * def.range, hit: '' };
}

/** A worn jetpack sits on the back: only a shot into the torso from behind reaches it. */
export function pierceTank(sim, f, part, a, by) {
  if (f.utility?.id !== 'jetpack' || part !== 'torso' || Math.sign(Math.cos(a)) !== f.dir) return;
  f.utility = null; f.jetting = false;
  blast(sim, f.x - f.dir * .3, f.y + .3, ITEMS.jetpack, by, 'jetpack');
}
export function popJetpack(sim, uid, by) {
  const it = sim.items.find(i => i.uid === uid && i.id === 'jetpack' && !i.dead);
  if (!it) return false;
  it.dead = true;
  blast(sim, it.x, it.y, ITEMS.jetpack, by, 'jetpack');
  return true;
}

export function attack(sim, f, input, press) {
  const w = f.weapon;
  f.kickCool = Math.max(0, f.kickCool - DT);
  f.cutting = false;
  if (press.attack) f.wantAt = sim.time;
  if (w) w.cooldown = Math.max(input.attack ? -DT : 0, w.cooldown - DT); // the part of a step left over counts towards the next shot, or 7 a second would become 6.7
  if (f.boot && (f.boot.t += DT) >= f.boot.end) f.boot = null;
  if (f.swing) return swing(sim, f, input);
  if (press.kick || (!w && press.attack)) kick(sim, f, input);
  if (!w || (f.blocking && ITEMS[w.id].hands === 2)) return;
  if (w.ammo <= 0) { if (press.attack) { sim.emit('empty', { by: f.index, id: w.id, x: w.x, y: w.y }); throwHeld(sim, f, input); } return; }
  const def = ITEMS[w.id], pulled = def.auto ? input.attack : sim.time - f.wantAt < .15; // a click just before the gun is ready still counts
  if (def.cls === 'ranged') gun(sim, f, w, def, input, pulled);
  else if (w.id === 'chainsaw') chainsaw(sim, f, w, def, input);
  else if (pulled && w.cooldown <= 0) {
    f.wantAt = -1; w.cooldown = 1 / def.rate;
    const { a } = aimFrom(f, input), end = Math.min(.55, .7 / def.rate), [wind, cut] = def.swing;
    f.boot = null;
    f.swing = { // the hand arrives up to three steps after the pose
      t: 0, wind, stop: cut + 3 * DT, end, aimX: input.aimX, aimY: input.aimY, reach: def.reach + REACH, half: 1, dmg: def.dmg, push: def.push, lift: def.blunt ? .4 : .2, kind: def.blunt ? 'blunt' : 'blade', item: w.id, bleeds: def.bleeds, seen: {}, left: {} };
    sim.bodies[f.index].act('swing', end);
    sim.emit('swing', { by: f.index, item: w.id, a, x: w.x, y: w.y });
  }
}

function gun(sim, f, w, def, input, pulled) {
  if (def.charge) {
    if (!input.attack || w.cooldown > 0) { w.charge = 0; return; }
    if (!w.charge) sim.emit('charge', { by: f.index, x: w.x, y: w.y });
    w.charge = Math.min(1, w.charge + DT / def.charge);
    if (w.charge < 1) return;
    w.charge = 0;
  } else if (!pulled || w.cooldown > 1e-6) return;
  f.wantAt = -1; w.cooldown += 1 / def.rate; w.ammo--;
  const body = sim.bodies[f.index], g = body.muzzle(), aim = g.a;
  if (!clearLine(sim, f.x, f.y + .5, g.x, g.y)) { g.x = f.x; g.y = f.y + .5; } // a hand that got through a thin floor does not shoot from there
  const ends = [], id = w.id, back = def.kick * (f.onGround ? .5 : 1);
  body.push(-Math.cos(aim) * back, -Math.sin(aim) * back);
  body.act('recoil', Math.min(1, .25 + def.kick * .13));
  for (let i = 0; i < (def.pellets ?? 1); i++) {
    const a = aim + sim.rng.range(-def.spread, def.spread);
    if (def.projectile) sim.shots.push({ uid: sim.uid(), kind: id === 'rocket' ? 'rocket' : 'nail', x: g.x, y: g.y, a, vx: Math.cos(a) * def.projectile, vy: Math.sin(a) * def.projectile, by: f.index });
    else ends.push(trace(sim, f, g.x, g.y, a, def, id));
  }
  for (const t of sim.fighters) if (ends.filter(e => e.hit === 'part' && e.fighter === t.index).length * def.push > 6) { sim.bodies[t.index].push(0, 4); sim.bodies[t.index].stagger(.4); } // a full load of shot lifts you off your feet
  sim.emit('shot', { by: f.index, item: id, x: g.x, y: g.y, a: aim, ends });
}

/** Everyone inside a slice of a circle: { fighter: parts, nearest to the crosshair first }. */
function within(sim, f, { x, y, a, far }, reach, half) {
  const found = {}, d = Math.min(far, reach * .8), cx = x + Math.cos(a) * d, cy = y + Math.sin(a) * d;
  for (const n of around(sim, x, y, reach)) {
    if (n.fighter === f.index) continue;
    const [px, py] = mid(sim.fighters[n.fighter], n.part);
    if ((angleTo(Math.atan2(py - y, px - x), a) > half && n.dist > .35) || !clearLine(sim, x, y, px, py)) continue;
    (found[n.fighter] ??= []).push({ part: n.part, x: px, y: py, miss: Math.hypot(px - cx, py - cy) });
  }
  for (const i in found) found[i].sort((p, q) => p.miss - q.miss);
  return found;
}

/** One blow on these parts in turn. A blade that cuts through a limb carries on with what is left of its force, which is returned: 0 when it is spent. */
function cutInto(sim, f, t, parts, left, a, { dmg, push, kind, item, bleeds, lift = 0 }) {
  for (const h of parts) {
    const p = t.parts[h.part], { hp } = p;
    if (p.state === 'gone') continue;
    const got = hurt(sim, t, h.part, left, { kind, by: f.index, a: Math.atan2(Math.sin(a) + lift, Math.cos(a)), push: left === dmg ? push : 0, x: h.x, y: h.y, item, bleeds });
    if (got === 'block' || p.state !== 'gone' || left - hp < 5 || kind === 'blunt') return 0;
    left -= hp;
  }
  return left;
}

/** What is drawn of a blow: from the shoulder to the grip and on along the weapon, or down the kicking leg, or up to the forehead. [x, y, joint x, joint y, angle, length] */
function drawn(f, s) {
  const w = f.weapon, { head } = f.parts, leg = limbOk(f, 'legR') ? 'legR' : 'legL', arm = f.parts[f.weaponArm + '1'], shin = f.parts[leg + '2'];
  if (s.item === 'headbutt') return [f.x, f.y, head.x, head.y, head.a + Math.PI / 2, LEN.head];
  if (s.item === 'kick') return [f.x, f.y, shin.x, shin.y, shin.a - Math.PI / 2, LEN.leg2 + .15];
  return [arm.x, arm.y, w.x, w.y, w.a, ITEMS[w.id].reach];
}
const toLine = (px, py, ax, ay, bx, by) => { const dx = bx - ax, dy = by - ay, k = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy || 1))); return Math.hypot(px - ax - dx * k, py - ay - dy * k); };
/** Did it pass over this part on its way from the last step's pose to this one? */
function passes(was, now, f, part) {
  const p = f.parts[part], [mx, my] = mid(f, part), ends = [[p.x, p.y], [mx, my], [2 * mx - p.x, 2 * my - p.y]], turn = Math.atan2(Math.sin(now[4] - was[4]), Math.cos(now[4] - was[4]));
  for (let k = 1; k <= 6; k++) {
    const [x, y, jx, jy] = now.map((v, i) => was[i] + (v - was[i]) * k / 6), a = was[4] + turn * k / 6, tx = jx + Math.cos(a) * now[5], ty = jy + Math.sin(a) * now[5];
    if (ends.some(([ex, ey]) => Math.min(toLine(ex, ey, x, y, jx, jy), toLine(ex, ey, jx, jy, tx, ty)) < RADIUS[part.replace(/[RL]/, '')] + .05)) return true;
  }
  return false;
}

/** Runs after the bodies have moved, so a blow lands on the very step the drawn weapon, boot or forehead arrives. */
export function land(sim, f, s) {
  if (!f.alive || !s || (s === f.swing && !f.weapon)) return;
  const now = drawn(f, s), was = s.dir === f.dir ? s.was : now;
  s.was = now; s.dir = f.dir;
  if (s.t < s.wind || s.t > s.stop) return;
  const last = s.t + DT > s.stop, aim = aimFrom(f, s, s.up);
  for (const [i, parts] of Object.entries(within(sim, f, aim, s.reach, s.half))) {
    const t = sim.fighters[i], { alive } = t, touched = h => (s.seen[i + h.part] ||= passes(was, now, t, h.part));
    if (s.left[i] === 0) continue;
    const hits = parts.map(touched), far = hits.indexOf(false), ready = last ? parts.filter((h, n) => hits[n] || s.sure) : far < 0 ? parts : parts.slice(0, far); // the crosshair picks the part; at the end of the arc it is whatever was touched
    if (!ready.length) continue;
    s.left[i] = cutInto(sim, f, t, ready, s.left[i] ?? s.dmg, aim.a, s);
    if (alive && !s.landed) { s.landed = true; if (s === f.swing) f.weapon.ammo--; } // a corpse does not wear the blade
    if (!f.alive || (s === f.swing && !f.weapon)) return;
  }
  if (s.kind === 'blunt') { nudge(sim, aim.x, aim.y, s.reach, s.push * (s.sure ? 1.4 : 1), f.index, aim.a, s.sure && !s.nudged); s.nudged = true; } // boots move what lies around, bats only a grenade
}

function wornOut(sim, f) {
  const w = f.weapon;
  sim.emit('empty', { by: f.index, id: w.id, x: w.x, y: w.y });
  if (w.limb) return dropHeld(sim, f, 'weapon');
  f.weapon = null; sim.bodies[f.index].hold(null);
}

function swing(sim, f, input) {
  const s = f.swing;
  Object.assign(s, { t: s.t + DT, aimX: input.aimX, aimY: input.aimY });
  if (f.weapon && s.t < s.end) return;
  f.swing = null;
  if (f.weapon?.ammo <= 0) wornOut(sim, f);
}

function chainsaw(sim, f, w, def, input) {
  if (!input.attack) { f.cutAt = -1; return; }
  f.cutting = true;
  const aim = aimFrom(f, input), dmg = def.dps * 4 * DT;
  if (f.cutAt < 0) { f.cutAt = 0; sim.emit('swing', { by: f.index, item: w.id, a: aim.a, x: w.x, y: w.y }); }
  w.ammo = Math.max(0, w.ammo - DT);
  f.cutAt += DT;
  if (f.cutAt < 4 * DT) return; // bites 15 times a second, so events stay few
  f.cutAt -= 4 * DT;
  for (const [i, parts] of Object.entries(within(sim, f, aim, def.reach + REACH, .7))) {
    sim.bodies[i].stagger(.25); // the teeth hold on and pull
    cutInto(sim, f, sim.fighters[i], parts, dmg, aim.a, { dmg, push: -2, kind: 'saw', item: w.id });
  }
}

function kick(sim, f, input) {
  if (f.kickCool > 0) return;
  f.kickCool = KICK.every;
  const head = !legsOk(f), up = head ? .4 : 0, { x, y, a } = aimFrom(f, input, up);
  f.boot = { t: 0, wind: BOOT.out, stop: BOOT.stop, end: BOOT.end, aimX: input.aimX, aimY: input.aimY, up, lift: .3, reach: head ? 1 : KICK.reach, half: KICK.half, dmg: head ? DAMAGE.headbutt : DAMAGE.kick, push: head ? DAMAGE.headbuttPush : DAMAGE.kickPush, kind: 'blunt', item: head ? 'headbutt' : 'kick', sure: true, seen: {}, left: {} };
  sim.bodies[f.index].act(f.boot.item, BOOT.end);
  if (!head && f.onGround) sim.bodies[f.index].push(Math.cos(a) * 1.8, 0); // steps into it
  sim.emit('kick', { by: f.index, x, y, a, headbutt: head });
}
