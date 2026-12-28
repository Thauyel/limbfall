// The rivals. think() looks at the same state the screen shows, a reaction time late, and returns one input like the player's.
// A few times a second it scores its options and picks a goal; every step it moves, aims and reacts.
import { AI, DT, FIGHTERS, ITEMS, MOVE, ROUND, gravityAt, makeRng } from './config.js';
import { getNav, routes, firstEdge, segAt, segBelow, spot, steer, fly, clear, clamp, brink, burns } from './nav.js';
import { REACH, armsOk, canHold, mid, works } from './combat.js';

const NEUTRAL = { ranged: 1, melee: 1, keep: 4.5, retreat: 1, fetch: 1, wounded: 1, trap: 1 };
const WORTH = { pistol: .5, smg: .62, nailgun: .62, shotgun: .8, rifle: .85, railgun: .8, rocket: .75, katana: .78, axe: .75, chainsaw: .7, sledge: .65, bat: .58, limb: .25 };
const GADGET = { grenade: .6, shield: .5, grapple: .4, jetpack: .55, trap: .5 };
const HIP = { run: .845, hop: .845, crawl: .2 }, CHEST = .45, FISTS = .3;
const angDiff = (a, b) => Math.atan2(Math.sin(a - b), Math.cos(a - b));
const vital = f => Math.min(f.parts.torso.hp / f.parts.torso.max, f.parts.head.hp / f.parts.head.max);
const lost = f => Object.values(f.parts).filter(p => !works(p)).length;
const loaded = f => f.weapon && f.weapon.ammo > 0;
const full = id => ITEMS[id].ammo ?? ITEMS[id].uses ?? ITEMS[id].blocks ?? ITEMS[id].fuel ?? 1;

const LEGS = ['legR1', 'legR2', 'legL1', 'legL2'];
const tick = (c, n) => Math.round(c.t / DT) % n < n / 2; // held and let go in turn, for buttons that act on the press
export const idle = f => ({ move: 0, jump: false, down: false, aimX: f ? f.x + f.dir * 5 : 0, aimY: f ? f.y + .45 : 0, attack: false, throw: false, pickup: false, utility: false, kick: false });

export function think(sim, i, m, difficulty) {
  const me = sim.fighters[i], out = idle(me);
  if (!me.alive) return out;
  m.rng ??= makeRng(i + 1);
  if (!m.log) Object.assign(m, { log: [], next: 0, goal: null, flight: null, actAt: 0, strafe: 1, strafeAt: 0, fled: 0, wob: 0, wobTo: 0, wobAt: 0, climb: 0, foe: -1, seenShots: new Map(), spotted: new Map(), skip: new Map() });
  const ai = AI[difficulty], limping = me.mode !== 'crawl' && LEGS.some(p => me.parts[p].state === 'wounded'), legs = me.mode + (limping ? 'Slow' : ''), nav = getNav(sim.arena, legs), crane = sim.movers.crane;
  const shift = crane ? crane.x - nav.arena.movers[0].x : 0, feet = sim.bodies[i].feet.y;
  if (m.legs !== legs) Object.assign(m, { legs, goal: null, flight: null, perch: null, next: 0 }); // lost or regained a leg: other paths, so think again
  const c = { sim, me, m, ai, nav, shift, feet, out, t: sim.time, style: FIGHTERS[me.id].style ?? NEUTRAL, seg: me.onGround ? segAt(nav, me.x, feet, shift) : null };
  watch(c);
  if (!c.foes.length) { celebrate(c); return out; }
  const health = Object.values(me.parts).reduce((n, p) => n + p.hp, 0);
  if (health < (m.health ?? health) - 9) { m.shock = c.t + ai.react; m.next = Math.min(m.next, m.shock); if (m.goal) m.goal.until = 0; } // that hurt: think again
  m.health = health;
  if (c.t >= m.next) { m.next = c.t + (.8 + .4 * m.rng()) / ai.think; decide(c); }
  travel(c);
  fight(c);
  gadgets(c);
  m.held = out.jump;
  if (out.attack || out.kick || out.throw) m.actAt = c.t;
  return out;
}

// ---- seeing ----
/** Foes as they were a reaction time ago, carried forward in a straight line, but not far enough: runners and jumpers are hard to track. */
function watch(c) {
  const { sim, me, m, ai } = c;
  m.log.push(sim.fighters.map(f => ({ x: f.x, y: f.y, vx: f.vx, vy: f.vy })));
  if (m.log.length > Math.round(ai.react / DT) + 1) m.log.shift();
  const old = m.log[0], late = (m.log.length - 1) * DT * ai.track;
  c.gx = me.x; c.gy = me.y + .5; // where shots leave from
  c.foes = sim.fighters.filter(f => f.alive && f !== me).map(f => {
    const o = old[f.index], x = o.x + o.vx * late, y = o.y + (o.vy ? o.vy * late + gravity(c) * late * late / 2 : 0);
    const foe = { f, i: f.index, x, y, vx: o.vx, vy: o.vy, d: Math.hypot(x - me.x, y - me.y) };
    foe.open = [CHEST, .85, -.45].find(h => clear(c.nav, c.gx, c.gy, x, y + (f.mode === 'crawl' ? h * .3 : h), c.shift)); // the height at which it can be hit
    return foe;
  });
  c.near = c.foes.reduce((a, b) => a && a.d < b.d ? a : b, null);
}
const gravity = c => c.nav.arena.gravity;
/** Rivals already pointing at this foe. */
const others = (c, i) => c.m.all ? c.m.all.filter((o, k) => o !== c.m && o.foe === i && c.sim.fighters[k].alive).length : 0;
/** How much this foe is worth before anything else counts: less for each rival already on it. */
const worth = (c, i) => (1 - AI.crowd) ** others(c, i) * (i === c.m.all?.human && !opening(c) ? c.ai.eager : 1);
/** The player gets a moment to find a weapon, and never the whole pack at once, unless he hit this rival. */
const truce = c => c.t < ROUND.countdown + c.ai.truce, opening = c => c.t < ROUND.countdown + 2 * c.ai.truce;
const spared = (c, foe) => foe.i === c.m.all?.human && c.me.lastHitBy !== foe.i && (truce(c) || (c.foes.length > 1 && others(c, foe.i) >= (opening(c) ? 1 : c.ai.gang)));

/** Did this rival spot that trap or grenade? Decided once for each. */
const spots = (c, thing) => { const { m, ai, me } = c; if (!m.spotted.has(thing.uid)) m.spotted.set(thing.uid, thing.by === me.index || m.rng() < ai.notice); return m.spotted.get(thing.uid); };
/** Who is pointing a loaded gun at me? */
const gunman = c => c.foes.find(({ f, open, d }) => open !== undefined && loaded(f) && ITEMS[f.weapon.id].cls === 'ranged' && d < 16 && Math.abs(angDiff(f.aim, Math.atan2(c.me.y - f.y, c.me.x - f.x))) < .12 + .5 / d);

// ---- deciding ----
function decide(c) {
  const { m, me, nav, t } = c, from = c.seg ?? m.flight?.to ?? segBelow(nav, me.x, c.feet) ?? nav.segs[0];
  c.from = from;
  c.R = m.R = routes(nav, from, me.x, e => edgeCost(c, e));
  c.reach = (s, x) => Math.min(c.R[s.i].time + Math.abs(x - c.R[s.i].x) / nav.v, canJet(me) ? .5 + Math.hypot(x - me.x, s.y - c.feet) / 5.5 : Infinity);
  const list = [...fetches(c), ...attacks(c), backoff(c), patchup(c), layTrap(c), roam(c)].filter(o => o && o.score > 0);
  for (const o of list) o.score *= .95 + .1 * m.rng();
  let best = list.reduce((a, b) => a && a.score >= b.score ? a : b, null);
  const old = m.goal && list.find(o => o.kind === m.goal.kind && o.id === m.goal.id);
  if (old && best !== old && (t < m.goal.until || best.score < old.score * 1.15)) best = old;
  if (best) best.until = old === best ? m.goal.until : t + AI.commit;
  if (best?.kind === 'back') m.fled += t - (m.lastT ?? t); else m.fled = Math.max(0, m.fled - (t - (m.lastT ?? t)) * .6);
  m.lastT = t;
  if (!m.anchor || Math.hypot(me.x - m.anchor.x, me.y - m.anchor.y) > 1 || t < m.actAt + .5) m.anchor = { x: me.x, y: me.y, t };
  if (t - m.anchor.t > (me.mode === 'crawl' ? 3 : 1.8) && t > (m.restless ?? 0)) { m.restless = t + 2; m.perch = null; best = null; } // getting nowhere: go somewhere else for a while
  if (t < (m.restless ?? 0)) best = roam(c);
  m.goal = best;
  m.gun = gunman(c);
}
function edgeCost(c, e) {
  if (e.kind === 'climb' && !armsOk(c.me)) return Infinity;
  let cost = 0;
  for (const tr of c.sim.traps) if (tr.open !== false && spots(c, tr) && Math.abs(tr.y - e.to.y) < .6 && Math.abs(tr.x - spot(e.to, clamp(c.me.x, e.x0, e.x1))) < .8) cost += 1.5;
  if (c.sim.movers.signal && inSignal(c, e.to.y)) cost += 2;
  return cost;
}
const inSignal = (c, feet) => { const s = c.sim.movers.signal; return s && (s.warn || s.active) && feet < 4.9 && feet + c.nav.h > 3.7; };

const canJet = f => f.utility?.id === 'jetpack' && f.utility.left > 1.2;
const LAME = { run: { ranged: 1, melee: 1 }, hop: { ranged: 1, melee: .8 }, crawl: { ranged: 1.3, melee: .3 } }; // a blade is little use to someone who cannot chase
const weaponWorth = (c, id, ammo = 1) => WORTH[id] * c.style[ITEMS[id].cls] * LAME[c.me.mode][ITEMS[id].cls] * (.35 + .65 * ammo);
const power = c => { const w = c.me.weapon; return loaded(c.me) ? weaponWorth(c, w.id, Math.min(1, 2 * w.ammo / w.max)) : FISTS; };

function fetches(c) {
  const { sim, me, nav, style, m, t } = c, mine = loaded(me) ? weaponWorth(c, me.weapon.id, me.weapon.ammo / me.weapon.max) : 0;
  const list = sim.items.map(it => {
    if (it.state === 'thrown' || (it.id === 'limb' && mine) || it.left <= 0 || !canHold(me, it.id) || t < (m.skip.get(it.uid) ?? 0)) return null;
    const def = ITEMS[it.id], x = it.state === 'resting' ? it.x : it.landX, seg = segBelow(nav, x, it.state === 'resting' ? it.y : 13);
    if (!seg) return null;
    let gain;
    if (def.cls !== 'utility') gain = weaponWorth(c, it.id, it.left / full(it.id)) - mine * 1.1;
    else {
      const need = it.id === 'patch' ? (1 - vital(me)) * .9 + (me.bleeding ? .25 : 0) : it.id === 'spare' ? (Object.values(me.parts).some(p => p.state === 'gone') ? .8 : 0) : GADGET[it.id] * (it.id === 'shield' || it.id === 'grapple' ? style.melee ** 1.5 : 1); // what a charger needs to get close
      gain = (need - (me.utility ? (GADGET[me.utility.id] ?? .3) + .15 : 0)) * (mine ? 1 : .6);
    }
    if (gain <= .05) return null;
    const fall = it.state === 'warned' ? 2.4 : it.state === 'falling' ? .6 : 0, time = Math.max(c.reach(seg, x), fall);
    if (!isFinite(time) || (it.state === 'resting' && it.ttl < time)) return null;
    const rush = c.foes.some(f => Math.hypot(f.x - x, f.y - seg.y - 1) < time * MOVE.run * .5) ? .75 : 1; // somebody else gets there first
    return { kind: 'fetch', id: it.uid, seg, x, falling: it.state !== 'resting', time, what: it.id, score: gain * style.fetch * rush * (mine ? 1 : 1.8) * 1.5 / (1 + time * .45) };
  }).filter(Boolean);
  const better = list.some(o => o.what !== 'limb' && ITEMS[o.what].cls !== 'utility' && o.time < 4);
  return list.filter(o => o.what !== 'limb' || (!better && o.time < .6 && c.near.d < 3)); // somebody's leg is the last resort, for somebody right here
}

function attacks(c) {
  const { me, m, nav, style } = c, pw = power(c), gun = loaded(me) && ITEMS[me.weapon.id].cls === 'ranged' ? ITEMS[me.weapon.id] : null;
  return c.foes.map(foe => {
    if (spared(c, foe)) return null;
    const { f } = foe;
    let place = gun ? firingSpot(c, foe, gun) : closeSpot(c, foe);
    if (gun && !place?.sees) place = closeSpot(c, foe) ?? place; // dug in somewhere: go and get them
    if (!place) return null;
    const hurt = 1 + (1 - vital(f)) * .5 * style.wounded + lost(f) * .06 * style.wounded, grudge = me.lastHitBy === foe.i ? 1.2 : 1;
    return { kind: 'attack', id: foe.i, ...place, score: pw * hurt * grudge * (place.sees === false ? .5 : 1) * worth(c, foe.i) * (c.t > 70 ? 2 : 1.3) / (1 + place.time * .35 + foe.d * .03) };
  });
}
/** Where to stand to shoot this foe: a clear line, the distance this rival likes, a short way there. */
function firingSpot(c, foe, gun) {
  const { me, nav, style, shift, m } = c, keep = Math.min(style.keep * c.ai.far, (gun.range ?? 14) * .4) + (gun.blast ? 1.5 : 0);
  const armed = c.foes.filter(f => f !== foe && armedGun(f.f));
  let best = null;
  for (const s of nav.segs) {
    if (!isFinite(c.reach(s, s.x0))) continue;
    const n = Math.max(1, Math.ceil((s.x1 - s.x0) / 1.3));
    for (let k = 0; k <= n; k++) {
      const x = spot(s, s.x0 + (s.x1 - s.x0) * k / n, shift, .7), y = s.y + HIP[nav.mode] + (nav.mode === 'crawl' ? .15 : CHEST), d = Math.hypot(x - foe.x, y - foe.y), here = c.seg === s && Math.abs(x - me.x) < .9;
      if (d > (gun.range ?? 18) * .85 || (gun.blast && d < 4.2)) continue;
      const time = c.reach(s, x), sees = here ? foe.open !== undefined : clear(nav, x, y, foe.x, foe.y + (foe.f.mode === 'crawl' ? .1 : CHEST), shift);
      let cost = time + Math.abs(d - keep) * .22 + (sees ? 0 : 4) - clamp(s.y - foe.y, -1, 4) * (keep > 5 ? .14 : .06); // higher is better
      if (m.goal?.kind === 'attack' && m.goal.seg === s && Math.abs(m.goal.x - x) < .8) cost -= 1;
      cost += brink(s, x) * 1.6 + armed.filter(o => clear(nav, x, y, o.x, o.y + CHEST, shift)).length * .8; // not into a crossfire
      if (c.sim.movers.signal && inSignal(c, s.y)) cost += 3;
      if (!best || cost < best.cost) best = { seg: s, x, cost, time: time + (sees ? 0 : 1.5), sees };
    }
  }
  return best;
}
/** Where to stand to hit this foe by hand. */
function closeSpot(c, foe) {
  const { nav, me } = c, seg = segBelow(nav, foe.x + foe.vx * .25, foe.y);
  if (!seg || !isFinite(c.reach(seg, foe.x))) return null;
  const reach = loaded(me) ? ITEMS[me.weapon.id].reach + .3 : .8, x = spot(seg, foe.x + foe.vx * .15 + Math.sign(me.x - foe.x || 1) * reach * .6, c.shift, .25);
  return { seg, x, time: c.reach(seg, x) };
}
function backoff(c) {
  const { me, m, nav, style, near } = c, armed = loaded(me);
  const brawler = near && near.d < 3 && loaded(near.f) && ITEMS[near.f.weapon.id].cls === 'melee' && !(armed && ITEMS[me.weapon.id].cls === 'melee');
  const hurt = 1 - vital(me), hunted = m.gun || c.foes.some(f => loaded(f.f) && (f.d < 3.5 || (f.open !== undefined && armedGun(f.f)))), scared = hunted && (hurt > .6 || (hurt > .35 && !armed));
  if (c.t > 80 || me.mode === 'crawl' || (!brawler && !scared) || m.fled > AI.maxRetreat || near.d > 9) return null;
  let best = null;
  for (const s of nav.segs) for (const x of [spot(s, s.x0, c.shift, .8), spot(s, (s.x0 + s.x1) / 2, c.shift, .8), spot(s, s.x1, c.shift, .8)]) {
    const time = c.reach(s, x);
    if (time > 2.5) continue;
    const gap = Math.min(...c.foes.map(f => Math.hypot(f.x - x, f.y - s.y - 1))), past = Math.sign(near.x - me.x) === Math.sign(x - me.x) && Math.abs(x - me.x) > near.d ? 3 : 0;
    const v = Math.min(gap, 9) - time * 1.5 - past - brink(s, x) * 3 - c.foes.filter(f => clear(nav, x, s.y + 1.4, f.x, f.y + CHEST, c.shift)).length * .8;
    if (!best || v > best.v) best = { seg: s, x, v };
  }
  return best && { kind: 'back', id: 0, seg: best.seg, x: best.x, score: ((brawler ? .75 : .3 + hurt * .5) + (c.t < (m.shock ?? 0) + 1 ? .25 : 0)) * style.retreat };
}
function patchup(c) {
  const { me, near } = c, id = me.utility?.id;
  if ((id !== 'patch' && id !== 'spare') || (id === 'patch' ? me.parts.torso.hp > .8 * me.parts.torso.max && !me.bleeding && !Object.values(me.parts).some(p => p.state === 'broken') : !Object.values(me.parts).some(p => p.state === 'gone')) || near.d < 3) return null;
  return { kind: 'patch', id: 0, seg: c.from, x: me.x, score: 2 };
}
function layTrap(c) {
  const { me, m, nav, style, near } = c;
  if (me.utility?.id !== 'trap' || near.d < 2.5) return null;
  const taken = (s, x) => c.sim.traps.some(q => Math.abs(q.x - x) < 1.5 && Math.abs(q.y - s.y) < .6), at = [];
  for (const it of c.sim.items) if (it.state === 'warned' || it.state === 'falling') at.push({ s: segBelow(nav, it.landX, 13), x: it.landX, worth: 1.3 }); // somebody will come for this
  for (const s of nav.segs) if (s.x1 - s.x0 > 1 && s.x1 - s.x0 < 5.2) at.push({ s, x: (s.x0 + s.x1) / 2, worth: 1 });
  let best = null;
  for (const { s, x, worth } of at) {
    const time = s ? c.reach(s, x) : 9, v = worth / (1 + time * .4);
    if (time < 3 && !taken(s, x) && (!best || v > best.v)) best = { seg: s, x: spot(s, x, c.shift), v };
  }
  return best && { kind: 'trap', id: 0, seg: best.seg, x: best.x, score: .95 * style.trap ** .7 * best.v };
}
/** Nothing better to do: head for a perch in the middle, where the next drop is never far, and keep moving. */
function roam(c) {
  const { m, nav, t } = c;
  if (!m.perch || t > m.perchAt || (c.from === m.perch && Math.abs(c.me.x - spotOn(c, m)) < .5) || !isFinite(c.R[m.perch.i]?.time ?? Infinity) || !nav.segs.includes(m.perch)) {
    const ok = nav.segs.filter(s => c.R[s.i].time < 4 && s.x1 - s.x0 > 1);
    m.perch = ok.length ? m.rng.pick(ok) : c.from; m.perchAt = t + 1.6 + m.rng() * 1.6 + (nav.mode === 'crawl' ? 5 : 0); m.perchX = c.me.x > (m.perch.x0 + m.perch.x1) / 2 ? m.rng() * .3 : 1 - m.rng() * .3;
  }
  return { kind: 'roam', id: m.perch.i, seg: m.perch, x: spotOn(c, m), score: .12 };
}
const spotOn = (c, m) => spot(m.perch, m.perch.x0 + (m.perch.x1 - m.perch.x0) * m.perchX, c.shift, .4);

// ---- moving ----
/** Back on the ground, or never got off it. Without legs it takes a while to get over an edge. */
const landed = (f, me) => me.onGround && (f.up || f.n > (f.kind === 'fall' || f.kind === 'climb' ? 40 : 6));
function travel(c) {
  const { me, m, seg } = c;
  if (m.flight && landed(m.flight, me)) m.flight = null;
  if (m.flight || !me.onGround || !seg) return glide(c);
  if (flinch(c)) return;
  const g = m.goal;
  if (!g) return;
  if (g.seg === seg) return stand(c, g);
  if (canJet(me) && !m.held && (m.R[g.seg.i].time > .9 || g.kind === 'back')) { // fly there
    m.flight = { to: g.seg, kind: 'jet', n: 0, skip: -1, lx: spot(g.seg, g.x, c.shift) - (g.seg.mover ? c.shift : 0) };
    return glide(c);
  }
  if (m.R[g.seg.i].time === Infinity) return;
  let e = firstEdge(m.R, g.seg);
  if (!e || e.from !== seg) { m.R = routes(c.nav, seg, me.x, q => edgeCost(c, q)); e = firstEdge(m.R, g.seg); if (!e) return; }
  follow(c, e);
}
function follow(c, e) {
  const { me, nav, out, shift } = c, o = e.from.mover ? shift : 0, x0 = e.x0 + o, x1 = e.x1 + o, early = e.run ? .2 : 0, inside = me.x > x0 - .1 - (e.run > 0 ? early : 0) && me.x < x1 + .1 + (e.run < 0 ? early : 0);
  if (e.kind === 'fall' || e.kind === 'climb') { out.move = e.dir; if (inside) launch(c, e); return; }
  if (e.run) { // needs speed: step back first, then go
    const fast = me.vx * e.run > nav.v * .8;
    if (inside && fast) return launch(c, e);
    const start = spot(e.from, (e.run > 0 ? x0 : x1) - e.run * 1.6, shift, .15);
    if ((me.x - start) * e.run < .15) c.m.runUp = true; else if ((me.x - (e.run > 0 ? x1 : x0)) * e.run > 0) c.m.runUp = false;
    out.move = c.m.runUp ? e.run : -e.run;
    return;
  }
  if (inside) return launch(c, e);
  out.move = clamp((clamp(me.x, x0, x1) - me.x) * 4, -1, 1);
  if (Math.abs(out.move) < .3) out.move = Math.sign(out.move) * .3;
}
function launch(c, e) {
  const { me, m, nav, out, shift } = c;
  if (e.kind === 'jump' && m.held) { out.move = clamp(me.vx / nav.v, -1, 1); return; } // the button has to come up first
  m.flight = { to: e.to, kind: e.kind, dir: e.dir, edge: e.x0 + (e.from.mover ? shift : 0), hold: e.hold, n: 0, lx: spot(e.to, me.x, shift) - (e.to.mover ? shift : 0), skip: e.kind === 'drop' ? e.from.plat : -1 };
  glide(c);
}
/** In the air (or just leaving the ground): keep steering for the landing, and look for another one if it is no longer possible. */
function glide(c) {
  const { me, m, nav, out, shift, feet, sim } = c, st = { x: me.x, y: feet, vx: me.vx, vy: me.vy };
  let f = m.flight;
  if (f) { f.n++; f.up ||= !me.onGround; }
  if (!f || (!me.onGround && f.n % 5 === 0 && f.n > 4 && !stillGood(c, f, st))) f = m.flight = rescue(c, st, f);
  if (!f) return;
  if (f.n % 5 === 3 && f.to && f.to === m.goal?.seg && f.kind !== 'save' && !me.onGround) { // land right on the goal if the jump allows it
    const lx = spot(f.to, m.goal.x, shift, .25) - (f.to.mover ? shift : 0);
    if (Math.abs(lx - f.lx) > .2 && stillGood(c, { ...f, lx }, st)) f.lx = lx;
  }
  out.move = steer(nav, me.x, f.lx + (f.to?.mover ? shift : 0));
  if (f.kind === 'climb' || (f.kind === 'fall' && me.onGround)) out.move = f.dir;
  if (f.kind === 'jump') out.jump = f.n <= f.hold && (f.n < 4 || me.vy > 0);
  if (f.kind === 'drop') out.down = f.n < 4; // held any longer it would drop through the next platform too
  if (f.kind === 'jet') jet(c, f);
  if (f.kind === 'save') saveMe(c, f);
  if (me.burning) out.jump = tick(c, 6); // struggle out of the rollers
  if (landed(f, me)) m.flight = null;
}
/** Up first, over anything that cuts, then down onto the platform. */
function jet(c, f) {
  const { me, nav, out, feet, m } = c, lx = f.lx + (f.to.mover ? c.shift : 0), between = nav.arena.hazards.filter(h => (h.x + h.r + .6 - me.x) * (h.x - h.r - .6 - lx) < 0 || (h.x + h.r + .6 - lx) * (h.x - h.r - .6 - me.x) < 0);
  const high = Math.max(f.to.y + .4, ...between.map(h => h.y + h.r + .5)), over = me.x > f.to.x0 - .1 && me.x < f.to.x1 + .1;
  if (feet < high - .2 && between.some(h => Math.abs(me.x + me.vx * .2 - h.x) < h.r + 1)) out.move = -Math.sign(lx - me.x) * .3;
  out.jump = f.n < 14 && (f.n < 4 || me.vy > 0);
  out.utility = !(over && feet > f.to.y) && (feet < high ? me.vy < 5 : me.vy < -.5);
}
const stillGood = (c, f, st) => { if (f.kind === 'save') return false; if (f.kind === 'climb') return f.n < 120; if (f.kind === 'fall' && (c.me.x - f.edge) * f.dir < c.nav.hw) return true; // not clear of the edge yet
  if (f.kind === 'jet') return c.me.utility?.id === 'jetpack'; const hit = fly(c.nav, st, f.lx + (f.to.mover ? c.shift : 0), f.kind === 'jump' ? Math.max(0, f.hold - f.n) : 99, f.skip, c.shift); return hit?.seg === f.to; };
function rescue(c, st, was) {
  const { nav, shift, me, m } = c;
  let best = null;
  const left = m.held && me.vy > 0 && was ? was.kind === 'jump' ? Math.max(0, was.hold - was.n) : 99 : 0; // letting go of the button cuts the jump short
  for (const s of nav.segs) for (const hold of left ? [left, 0] : [0]) {
    const lx = spot(s, me.x, shift), hit = fly(nav, st, lx, left ? hold : 99, -1, shift);
    if (!hit) continue;
    const want = m.goal?.seg === hit.seg ? 0 : 1, v = hit.t + want * .4 + (hit.seg === s ? 0 : .5); // steering for one place to land on another is the last resort: without legs it means climbing back up the wall
    if (!best || v < best.v) best = { v, to: hit.seg, kind: hold ? 'jump' : 'land', hold, n: 4, skip: -1, lx: lx - (s.mover ? shift : 0) };
  }
  if (best) return best;
  // nothing is in reach: make for the nearest ledge and use whatever helps
  const s = nav.segs.reduce((a, b) => gap(b, me) < gap(a, me) ? b : a);
  return { to: s, kind: 'save', hold: 0, n: was?.kind === 'save' ? was.n : 0, skip: -1, lx: spot(s, me.x) };
}
const gap = (s, me) => Math.max(s.x0 - me.x, me.x - s.x1, 0) + Math.max(0, s.y - me.y) * 2;
function saveMe(c, f) {
  const { me, nav, out, m, feet, shift, t } = c, u = me.utility?.id;
  if (u === 'jetpack') out.utility = true;
  else if (u === 'grapple' && t > (m.hookAt ?? 0)) hook(c, hookPoint(c, me.x) ?? { x: f.to.x0 > me.x ? f.to.x0 : f.to.x1, y: f.to.y - .25 });
  const wall = nav.plats.some(p => !p.oneWay && feet < p.t && feet + nav.h > p.b && (Math.abs(me.x - nav.hw - p.r) < .2 || Math.abs(me.x + nav.hw - p.l) < .2));
  out.jump = m.held ? me.vy > 0 : wall; // kick off the wall of the pit, again and again
}
/** Underside of a platform overhead: the hook throws you up through it. */
function hookPoint(c, x) {
  const { nav, me, shift } = c;
  let best = null;
  for (const s of nav.segs) {
    const p = nav.plats[s.plat], px = spot(s, x, shift, .3), d = Math.hypot(px - me.x, p.b - me.y);
    if (!s.oneWay || p.b < me.y + 1 || d > 10 || !clear(nav, c.gx, c.gy, px, p.b - .05, shift)) continue;
    if (!best || d < best.d) best = { x: px, y: p.b, d, seg: s };
  }
  return best;
}
function hook(c, at) {
  if (!at) return;
  const { out, m, t } = c;
  out.aimX = at.x; out.aimY = at.y; out.utility = true; c.busy = true; m.hookAt = t + 1.6;
}
/** Already where we want to be: strafe, bob and weave instead of standing still. */
function stand(c, g) {
  const { me, m, seg, shift, out, t, nav, ai } = c;
  let x = g.x;
  if (g.kind === 'fetch' && g.falling) x += (me.x < g.x ? -1 : 1) * .9; // not under it
  const there = Math.abs(me.x - x) < (g.kind === 'attack' ? 1.4 : .5);
  if (there && (g.kind === 'attack' || (g.kind === 'fetch' && g.falling)) && !(g.kind === 'attack' && !armedGun(me))) {
    if (t > m.strafeAt) { m.strafe = -m.strafe; m.strafeAt = t + .25 + m.rng() * .7; if (m.rng() < .25 && hop(c, m.strafe * 2)) return; }
    x = me.x + m.strafe * 1.2;
    if (Math.abs(x - g.x) > 1.8 || brink(seg, x, 1.2) > brink(seg, me.x, 1.2)) { m.strafe = Math.sign(g.x - me.x); x = me.x + m.strafe * 1.2; }
  }
  walk(c, spot(seg, x, shift, .4));
}
const armedGun = f => loaded(f) && ITEMS[f.weapon.id].cls === 'ranged';
function walk(c, x) {
  const { me, out, seg, nav, shift } = c, brake = me.vx * Math.abs(me.vx) / (2 * MOVE.accelGround * Math.min(1, nav.arena.friction));
  out.move = clamp((x - me.x - brake) * 3, -1, 1);
  if (Math.abs(x - me.x) < .12) out.move = 0;
  // a bear trap in the way: hop over it
  const tr = c.sim.traps.find(q => q.open !== false && spots(c, q) && Math.abs(q.y - seg.y) < .6 && (q.x - me.x) * out.move > 0 && Math.abs(q.x - me.x) < 1.1);
  if (tr && nav.v0 && !hop(c, Math.sign(out.move) * 2.2)) out.move = 0; // without legs there is no way over it: better caught than stuck for good
}
/** A jump that lands back on this platform, dx away. Returns false when there is no safe one. */
function hop(c, dx, hold = 99) {
  const { me, m, nav, seg, shift, feet } = c;
  if (!nav.v0 || m.flight || m.held || c.t < (m.hopAt ?? 0)) return false;
  const lx = spot(seg, me.x + dx, shift), hit = fly(nav, { x: me.x, y: feet, vx: me.vx, vy: nav.v0 }, lx, hold, -1, shift);
  if (!hit) return false;
  m.flight = { to: hit.seg, kind: 'jump', hold, n: 0, skip: -1, lx: lx - (seg.mover ? shift : 0) };
  m.hopAt = c.t + .5;
  glide(c);
  return true;
}
/** Reflexes that come before any plan. Returns true when one took over. */
function flinch(c) {
  const { sim, me, m, ai, t, out, seg, nav, shift } = c;
  for (const s of sim.shots) { // blasts on their way
    if ((s.kind !== 'rocket' && s.kind !== 'grenade') || (s.by === me.index && s.kind === 'rocket')) continue;
    if (!m.seenShots.has(s.uid)) m.seenShots.set(s.uid, t);
    if (t - m.seenShots.get(s.uid) < ai.react || !spots(c, s)) continue;
    const dx = me.x - s.x, dy = me.y - s.y, d = Math.hypot(dx, dy);
    if (s.kind === 'grenade' ? d > 3.8 : d > 9 || dx * s.vx + dy * s.vy < 0 || Math.abs(dx * s.vy - dy * s.vx) / 17 > 2) continue;
    const away = s.kind === 'grenade' ? Math.sign(dx) || 1 : dy * Math.sign(s.vy || 1) > 0 ? Math.sign(s.vx) || 1 : -Math.sign(s.vx) || 1;
    const room = away > 0 ? seg.x1 - me.x : me.x - seg.x0;
    const way = room > 1 ? away : -away;
    if (hop(c, way * 4)) return true;
    walk(c, spot(seg, me.x + way * 4, shift));
    return true;
  }
  const sig = sim.movers.signal;
  if (sig && inSignal(c, seg.y)) { // duck through the floor, or jump the bar as it arrives
    const eta = sig.active ? (sig.x - me.x) / 26 : 9;
    if (seg.oneWay && (sig.warn || eta > .3)) { const e = seg.edges.find(q => q.kind === 'drop' && me.x > q.x0 && me.x < q.x1); if (e) { launch(c, e); return true; } }
    if (sig.active && eta > .1 && eta < .42 && hop(c, 0)) return true;
  }
  if (m.gun && t > (m.dodgeAt ?? 0)) {
    m.dodgeAt = t + ai.react + .25 + m.rng() * 1.1;
    if (m.goal?.kind !== 'patch' && m.rng() < .55 && hop(c, (m.rng() < .5 ? -1 : 1) * (1 + m.rng() * 2), m.rng() < .4 ? 9 : 99)) return true;
    m.strafe = -m.strafe; m.strafeAt = t + .4;
  }
  return false;
}

// ---- fighting ----
function fight(c) {
  const { me, m, ai, t, out, foes, sim } = c;
  if (c.busy) return;
  const w = me.weapon, def = w && ITEMS[w.id], gun = def?.cls === 'ranged' && w.ammo > 0;
  const g = m.goal, item = g?.kind === 'fetch' && sim.items.find(q => q.uid === g.id);
  if (item && item.state !== 'warned' && Math.hypot(item.x - me.x, item.y - me.y) < 1.2) {
    out.pickup = me.canGrab === item.uid && tick(c, 6);
    if (t > (m.grabBy ??= t + 1)) { m.skip.set(item.uid, t + 5); m.grabBy = undefined; } // something else lies on top of it
  } else m.grabBy = undefined;
  let foe = pickFoe(c, gun);
  if (!foe) { m.foe = -1; lookAhead(c); return; }
  if (foe.i !== m.foe) { m.foe = foe.i; m.wobAt = 0; }
  const [gx, gy] = [c.gx, c.gy], d = Math.max(.3, foe.d), at = aimAt(c, foe, gun ? def : null);
  // the hand settles on a target it has watched for a while
  const shaken = !me.onGround || Math.abs(me.vx) > 5 || Math.sign(foe.vx) !== Math.sign(m.foeVx ?? 0);
  m.foeVx = foe.vx;
  m.calm = clamp((foe.i === m.calmOn ? m.calm : 0) + (shaken ? -DT : DT / 1.8), 0, 1); m.calmOn = foe.i;
  const sigma = (ai.wobble[0] + (ai.wobble[1] - ai.wobble[0]) * m.calm + (me.parts.head.state === 'wounded' ? 2 : 0)) * (me.onGround ? 1 : 1.4); // jumping spoils the aim
  if (w && w.uid === m.gripped && w.ammo < m.rounds && gun) m.climb = Math.min(14, m.climb + ai.drift * Math.min(2, def.kick)); // every shot throws the barrel up
  m.climb *= .955; m.gripped = w?.uid; m.rounds = w?.ammo;
  if (t > m.wobAt) { m.wobAt = t + .12 + m.rng() * .2; m.wobTo = (m.rng() + m.rng() + m.rng() - 1.5) * 2 * sigma * Math.PI / 180; }
  m.wob += (m.wobTo - m.wob) * .2;
  const a = Math.atan2(at.y - gy, at.x - gx), meant = a + m.wob + m.climb * Math.PI / 180 * (Math.cos(a) < 0 ? -1 : 1), turn = angDiff(meant, m.look ?? me.aim); // arms swing round, they do not snap
  m.look = (m.look ?? me.aim) + clamp(turn * .35, -.22, .22);
  const reachOut = Math.max(2.5, d);
  out.aimX = gx + Math.cos(m.look) * reachOut; out.aimY = gy + Math.sin(m.look) * reachOut;
  const calm = foes.length === 1 && foe.i === m.all?.human ? .4 : 1; // the last one standing against the player gives him no rest
  const touch = reachTo(me, foe.f, CHEST) - Math.max(0, (me.vx - foe.f.vx) * Math.sign(foe.f.x - me.x)) * .1; // a swing takes a moment, so start it on the way in
  const boot = t > (m.bootAt ?? 0) && reachTo(me, foe.f, 0) < 1.15, press = m.trigger = !m.trigger; // single shots need the button let go in between
  if (gun) {
    if (!m.seesAt || foe.open === undefined) m.seesAt = t;
    const off = Math.abs(angDiff(m.look, meant)), free = n => clear(c.nav, gx, gy, gx + Math.cos(m.look) * n, gy + Math.sin(m.look) * n, c.shift); // off: from where I believe I should point
    const player = truce(c) && foes.find(f => f !== foe && f.i === m.all?.human), astray = player && (Math.abs(angDiff(Math.atan2(player.y - gy, player.x - gx), m.look)) < .15 + .8 / player.d || (def.blast && Math.hypot(player.x - foe.x, player.y - foe.y) < def.blast + 1.5)); // nobody is to die by accident in the first seconds
    const safe = !astray && (!def.blast || (d > def.blast + .8 && free(def.blast + .9)));
    if (foe.open !== undefined && t - m.seesAt > ai.react * .6 && off < .06 + .3 / d && d < (def.range ?? 20) * .9 && safe) {
      if (def.charge) out.attack = true;
      else {
        if (t > (m.burstEnd ?? 0)) { const pause = (ai.rest[0] + m.rng() * (ai.rest[1] - ai.rest[0])) * calm; m.burstAt = t + (m.burstEnd ? pause : 0); m.burstEnd = m.burstAt + .3 + m.rng() * .5; }
        out.attack = t >= m.burstAt && (def.auto || press);
      }
    } else if (def.charge && w.charge > 0) out.attack = true;
    if (boot && !out.attack && d < 1) out.kick = press;
  } else if (w && w.ammo > 0) {
    if (touch < def.reach + REACH - .15 && (def.auto || (t > (m.swingAt ?? 0) && w.cooldown <= 0))) {
      out.attack = def.auto || press;
      if (out.attack && !def.auto) m.swingAt = t + 1 / def.rate + (ai.rest[0] + m.rng() * ai.rest[1]) * calm; // step in, strike, wait for the next opening
    }
    else if (boot) out.kick = press;
    else if (me.mode === 'crawl' && foe.open !== undefined && d > 2 && d < 9 && g?.kind !== 'attack') out.throw = press; // nobody will come close enough to be hit with it
  } else if (w) { // empty: throw it at someone, or just away
    if ((foe.open !== undefined && d < 9) || t > (m.emptyAt ??= t + 1.5)) { out.throw = press; }
  }
  if (!w || w.ammo > 0) m.emptyAt = undefined;
  if ((!w || w.ammo <= 0) && boot) out.kick = press;
  if (me.mode === 'crawl' && me.onGround && !(c.seg?.x1 - c.seg?.x0 > 1) && t > (m.bootAt ?? 0)) out.kick = true; // stuck in a corner without legs: thrash about
  if (out.kick) m.bootAt = t + 1.5 + ai.react * (1 + m.rng() * 4);
}
/** Distance from my shoulder (or hip, for kicks) to the nearest part still on this foe. */
const reachTo = (me, f, up) => Math.min(...Object.keys(f.parts).filter(k => f.parts[k].state !== 'gone').map(k => { const [x, y] = mid(f, k); return Math.hypot(x - me.x, y - me.y - up); }));
/** The foe to point at: the goal if it is in sight, otherwise whoever is easiest to hit right now. */
function pickFoe(c, gun) {
  const { foes, m } = c;
  let best = null, top = -1;
  for (const f of foes) {
    if (spared(c, f)) continue;
    const v = worth(c, f.i) * (f.open !== undefined ? 1 : .15) / (1 + f.d * .15) * (m.goal?.kind === 'attack' && m.goal.id === f.i ? 1.6 : 1) * (m.foe === f.i ? 1.25 : 1) * (1 + (1 - vital(f.f)) * .4) * (!gun && f.d < 2 ? 2 : 1) * (c.me.utility?.id === 'shield' && m.gun?.i === f.i ? 1.8 : 1);
    if (v > top) { top = v; best = f; }
  }
  return best;
}
/** Legs of a runner, weapon arm of a shooter, if they look wider than my wobble; otherwise the torso. Leads what flies slowly. */
function aimAt(c, foe, gun) {
  const { f } = foe, t = gun?.projectile ? foe.d / gun.projectile : 0, low = f.mode === 'crawl' ? .3 : 1;
  let h = (foe.open ?? CHEST) * low, dx = 0;
  if (gun?.blast) h = -.5 * low;
  else if (gun && foe.open === CHEST && Math.atan(.28 / foe.d) * 180 / Math.PI > c.ai.wobble[1] + (c.ai.wobble[0] - c.ai.wobble[1]) * (1 - (c.m.calm ?? 0))) {
    const part = armedGun(f) ? f.weaponArm + '2' : Math.abs(foe.vx) > 3 ? LEGS.find(p => works(f.parts[p])) : null;
    if (part && works(f.parts[part])) { const [px, py] = mid(f, part); dx = px - f.x; h = py - f.y; }
  }
  return { x: foe.x + dx + foe.vx * t, y: foe.y + h + (f.onGround ? 0 : foe.vy * t + gravityAt(c.nav.arena, foe.vy) * t * t / 2) };
}
function lookAhead(c) { const { me, out } = c, dir = Math.sign(out.move) || me.dir; out.aimX = me.x + dir * 5; out.aimY = me.y + CHEST; }

// ---- gadgets ----
function gadgets(c) {
  const { me, m, out, near, t, seg, nav } = c, u = me.utility, g = m.goal;
  if (!u || c.busy) return;
  const def = loaded(me) && ITEMS[me.weapon.id], brawl = !def || def.cls === 'melee';
  if (u.id === 'patch' || u.id === 'spare') out.utility = g?.kind === 'patch' && tick(c, 8);
  else if (u.id === 'trap') { // on the chosen spot, or right behind me when somebody gives chase
    const chased = g?.kind === 'back' && seg && near.d > 1.6 && near.d < 5 && Math.abs(near.y - me.y) < 1;
    out.utility = (chased || (g?.kind === 'trap' && g.seg === seg && Math.abs(me.x - g.x) < .5)) && tick(c, 8);
  } else if (u.id === 'shield') { // covers the side you aim at; nothing with two hands works behind it
    const watched = c.foes.some(f => armedGun(f.f) && f.open !== undefined), closing = brawl && near.d < 6;
    out.utility = (watched || closing) && !(def?.hands === 2 && (out.attack || (def.cls === 'melee' && near.d < 2.4)));
  } else if (u.id === 'grenade' && t > (m.lobAt ?? 0) && me.onGround) {
    m.lobAt = t + .3;
    const at = lob(c);
    if (at) { out.aimX = me.x + Math.cos(at.a) * at.far; out.aimY = me.y + .5 + Math.sin(at.a) * at.far; out.utility = true; out.attack = false; m.lobAt = t + 2; }
  } else if (u.id === 'grapple' && t > (m.hookAt ?? 0) && m.rng() < c.ai.think * DT) {
    const prey = c.foes.filter(f => f.d > 2.8 && f.d < 9.5 && f.open !== undefined && Math.abs(f.vx) < 5).find(f => overPit(nav, me.x, f.x) || (g?.kind === 'attack' && g.id === f.i && (brawl || def.id === 'shotgun')));
    if (prey) { hook(c, { x: prey.x + prey.vx * prey.d / 42, y: prey.y + .3 }); m.bootAt = 0; } // reel them in, or off their ledge
    else if (g && seg && g.seg.y > seg.y + 1.5) { const at = hookPoint(c, g.x); if (at && at.seg.y >= seg.y + 1.5 && at.seg.y <= g.seg.y + .1) hook(c, at); }
  }
}
/** Is there a deadly gap between these two? */
const overPit = (nav, x0, x1) => { for (let k = 1; k < 6; k++) { const x = x0 + (x1 - x0) * k / 6, s = segBelow(nav, x, 1.5); if (!s || burns(nav, x, s.y)) return true; } return false; };
/** The best throw for a grenade, or null: near several foes, near somebody behind cover or on the ground, never near me. Same throw as in utilities.js. */
function lob(c) {
  const { me, nav, shift, foes } = c, G = gravity(c), side = c.near.x > me.x ? 1 : -1;
  let best = null, top = .5;
  for (const dir of [side, -side]) for (const v of [8, 11, 15]) for (let k = 0; k < 9; k++) {
    const e = -.4 + k * .2, a = dir > 0 ? e : Math.PI - e;
    let x = me.x + Math.cos(a) * .3, y = me.y + .6, vx = Math.cos(a) * v + me.vx * .4, vy = Math.sin(a) * v + 2, n = 0;
    for (; n < 24; n++) {
      const nx = x + vx * .09, ny = y + vy * .09; vy += G * .09;
      if (!clear(nav, x, y, nx, ny, shift)) break;
      x = nx; y = ny;
    }
    if (y < nav.arena.kill.y0 || Math.hypot(x - me.x, y - me.y) < 3.6) continue;
    let sum = 0;
    for (const f of foes) {
      const d = Math.hypot(f.x + f.vx * .3 - x, f.y - y - .3);
      if (d < 2.6 && clear(nav, x, y + .1, f.x, f.y, shift)) sum += (1 - d / 3) * (f.f.mode === 'run' && !f.f.trapped ? 1 : 1.6) * (f.open === undefined ? 1.4 : 1);
    }
    if (sum > top) { top = sum; best = { a, far: (v - 4) / 1.6 }; }
  }
  return best;
}
function celebrate(c) {
  const { me, m, out, seg, t } = c;
  if (m.flight || !me.onGround || !seg) { glide(c); }
  else if (t > (m.cheerAt ??= t + .5)) { if (hop(c, 0, 9)) m.cheerAt = t + .3; }
  out.aimX = me.x + me.dir; out.aimY = me.y + 6;
}
