// node tests/combat.test.mjs [part]      The rules of a round on the real bodies. Parts: rules, items, contact, limbs, sever, drops, same, rounds (all by default).
import assert from 'node:assert/strict';
import { Worker, isMainThread, workerData, parentPort } from 'node:worker_threads';
import { ARENAS, ARENA_IDS } from '../src/sim/arenas.js';
import { CHILD, DAMAGE, DROPS, DT, HP, ITEMS, MOVE, PARTS, ROUND, makeRng } from '../src/sim/config.js';
import { createSim } from '../src/sim/sim.js';
import { hurt, kill, legsOk, armsOk, mid, blast } from '../src/sim/combat.js';

const LIMBS = PARTS.filter(p => p !== 'head' && p !== 'torso');
const near = (a, b, e, msg) => assert(Math.abs(a - b) <= e, `${msg ?? ''} expected ${b}, got ${a}`);

/** A round without random drops, everyone standing where the test puts them (x on the ground of the left floor). */
async function stage(places = [-10, -7, 6, 10], arena = 'locker', drops = false) {
  const sim = await createSim({ seed: 5, arena, fighters: ['you', 'blue', 'green', 'pink'].slice(0, places.length), spawns: places.map(x => [x, 0]) });
  if (!drops) sim.drops.update = () => {};
  const inputs = places.map(() => ({})), log = [];
  const s = {
    sim, inputs, log, f: sim.fighters,
    run(seconds, until) { for (let i = 0; i < Math.round(seconds / DT); i++) { sim.step(inputs); log.push(...sim.events); if (until?.()) return true; } return false; },
    put(i, x, y = 0) { const b = sim.bodies[i]; b.fx = x; b.fy = y; b.vx = b.vy = 0; },
    aim(i, at) { Object.assign(inputs[i], { aimX: at[0], aimY: at[1] }); },
    tap(i, button, seconds = .1) { inputs[i][button] = true; s.run(seconds); inputs[i][button] = false; s.run(DT); },
    of: (t, more = {}) => log.filter(e => e.t === t && Object.entries(more).every(([k, v]) => e[k] === v)),
  };
  s.run(.6); log.length = 0;
  return s;
}
const hit = (s, i, part, dmg, o = {}) => hurt(s.sim, s.f[i], part, dmg, { kind: 'bullet', by: 0, ...o });

const tests = {
  async rules() {
    let s = await stage(), [a, b] = s.f;
    for (const p of PARTS) assert.equal(b.parts[p].hp, HP[p.replace(/[RL]/, '')]);

    hit(s, 1, 'head', 90); near(b.parts.head.hp, HP.head - 45, 1e-9, 'one hit takes at most 45 from the head'); assert.equal(b.parts.head.state, 'wounded');
    while (b.alive && s.sim.events.length < 9) hit(s, 1, 'head', 90); assert(!b.alive); assert.equal(b.parts.head.state, 'gone'); assert.equal(s.sim.events.find(e => e.t === 'death').by, 0);
    hit(s, 2, 'torso', HP.torso - 1); assert(s.f[2].alive && legsOk(s.f[2]) === 2, 'a hurt torso changes nothing'); hit(s, 2, 'torso', 1); assert(!s.f[2].alive);

    s = await stage(); [a, b] = s.f; // states, spread to the torso
    s.sim.give(1, 'pistol');
    hit(s, 1, 'armR1', 12); assert.equal(b.parts.armR1.state, 'ok'); hit(s, 1, 'armR1', 2); assert.equal(b.parts.armR1.state, 'wounded'); assert(b.weapon);
    near(b.parts.torso.hp, HP.torso - 14 * .3, 1e-9, '30% of limb damage reaches the torso');
    hit(s, 1, 'armR1', HP.arm1 * .78 - 14); assert.equal(b.parts.armR1.state, 'broken'); assert(!b.weapon, 'a broken weapon arm drops the weapon'); assert(s.sim.items.some(i => i.id === 'pistol'));
    s.run(.8); s.sim.items.find(i => i.id === 'pistol').ttl = 99; s.put(1, s.sim.items.find(i => i.id === 'pistol').x); s.run(.1); s.tap(1, 'pickup');
    assert.equal(b.weapon?.id, 'pistol', 'the other hand can take it'); assert.equal(b.weaponArm, 'armL');
    const rifle = s.sim.spawn('rifle', b.x, b.y); s.run(.2); s.tap(1, 'pickup'); assert.equal(b.weapon.id, 'pistol', 'one arm cannot take a rifle'); rifle.dead = true;
    hit(s, 1, 'armL2', HP.arm2); assert.equal(b.parts.armL2.state, 'gone'); assert.equal(armsOk(b), 0); assert(!b.weapon);
    const gun = s.sim.items.find(i => i.id === 'pistol'); assert(gun.grip && gun.state === 'thrown', 'the severed hand keeps its grip'); s.run(.7); assert(!gun.grip && gun.state === 'resting');
    s.run(.4); s.log.length = 0; s.aim(1, [b.x + 5, b.y]); s.tap(1, 'attack'); assert.equal(s.of('kick', { by: 1 }).length, 1, 'no arms: kicks');
    for (const l of ['legR1', 'legL1']) hit(s, 1, l, HP.leg1);
    s.run(.6); s.tap(1, 'attack'); assert(s.of('kick', { by: 1, headbutt: true }).length, 'no legs: headbutts'); assert.equal(b.mode, 'crawl'); assert(b.alive);

    s = await stage(); b = s.f[1]; // two hands needed
    s.sim.give(1, 'rifle'); hit(s, 1, 'armL2', HP.arm2 * .8); assert(!b.weapon, 'a two-handed weapon needs both arms');

    s = await stage(); b = s.f[1]; // blunt breaks first and tears off second, bullets go straight to zero
    for (const p of LIMBS.filter(q => q.endsWith('2'))) {
      hit(s, 1, p, HP.arm2 * .8, { kind: 'blunt' }); hit(s, 1, p, 50, { kind: 'blunt' });
      if (p === 'armR2') { assert.equal(b.parts[p].state, 'gone'); break; }
    }
    hit(s, 2, 'legR1', 500, { kind: 'blunt' }); near(s.f[2].parts.legR1.hp, HP.leg1 * .2, 1e-9, 'blunt floor'); assert.equal(s.f[2].parts.legR1.state, 'broken');
    hit(s, 3, 'legR1', HP.leg1); assert.equal(s.f[3].parts.legR1.state, 'gone'); assert.equal(s.f[3].parts.legR2.state, 'gone'); assert.equal(s.f[3].parts.legR2.root, 'legR1');
    const hop = s.f[3]; hop.parts.torso.hp = 100; s.run(DT); assert.equal(hop.bleeding, 1); s.run(11.9); near(hop.parts.torso.hp, 100 - 18, .5, 'one stump costs 18 health'); s.run(.3); assert.equal(hop.bleeding, 0, 'it clots'); assert.equal(hop.mode, 'hop');

    // speeds
    const speed = async (hurtLegs) => { const q = await stage([-11.5, 11]); hurtLegs?.(q); q.run(.1); q.inputs[0].move = 1; q.run(.7); return q.f[0].vx; };
    near(await speed(), 7, .05); near(await speed(q => hit(q, 0, 'legR2', HP.leg2 / 2)), 5.6, .05, 'wounded leg'); near(await speed(q => hit(q, 0, 'legR2', HP.leg2)), 4.2, .05, 'one leg'); near(await speed(q => { hit(q, 0, 'legR2', HP.leg2); hit(q, 0, 'legL2', HP.leg2 * .9); }), 1.8, .05, 'no legs');

    s = await stage(); b = s.f[1]; // blast: three nearest parts, full in the centre, nothing at 3 units, walls protect
    s.log.length = 0; blast(s.sim, b.x, b.y + .3, ITEMS.rocket, 0, 'rocket'); let hits = s.sim.events.filter(e => e.t === 'hit' && e.fighter === 1);
    assert(hits.length <= 3 && hits.length > 0); near(Math.max(...hits.map(h => h.dmg)), ITEMS.rocket.dmg, 1);
    s = await stage(); blast(s.sim, s.f[1].x, s.f[1].y + 3.95, ITEMS.rocket, 0); assert(!s.sim.events.some(e => e.t === 'hit' && e.fighter === 1), 'out of reach');
    s = await stage([-10, 5, -4]); s.put(1, 6.1, 6.1); s.run(.3); blast(s.sim, 6.1, 5.4, ITEMS.rocket, 0); assert(!s.sim.events.some(e => e.t === 'hit' && e.fighter === 1), 'a platform stops a blast');

    s = await stage(); b = s.f[1]; // help drop, once a round
    s.sim.drops.update = s.sim.drops.update; const real = await stage([-10, -7, 6, 10], 'locker', true), v = real.f[1]; hit(real, 1, 'armL1', HP.arm1); real.log.length = 0;
    const at = real.sim.time; let found = null;
    real.run(9.5, () => { found ??= real.sim.events.find(e => e.t === 'warn' && (e.id === 'patch' || e.id === 'spare') && Math.abs(real.sim.time - at - 8) < .05); return found; });
    assert(found, 'help falls after 8 seconds'); assert(Math.abs(found.x - v.x) <= 4.01, 'within 4 units'); assert.equal(v.helpAt, 0);

    s = await stage(); b = s.f[1]; // who gets the kill: the last hit within 5 s
    hit(s, 1, 'torso', 5); s.put(1, 0, -3.55); s.run(1); assert.deepEqual(s.of('death', { fighter: 1 }).map(e => [e.by, e.cause]), [[0, 'pit']]);
    hit(s, 2, 'torso', 5); s.run(5.2); s.put(2, 0, -3.55); s.run(1); assert.equal(s.of('death', { fighter: 2 })[0].by, -1);
    for (const [arena, x, y, cause] of [['locker', -1.2, -.3, /saw|pit|bleed/], ['sawmill', .35, 1.2, /saw|bleed/], ['train', 1, 2.5, /blunt/], ['roofs', -2.8, -3, /pit/], ['orbit', 1.8, -3, /pit/]]) for (const by of [2, -1]) { // every hazard and every pit
      const q = await createSim({ seed: 5, arena, fighters: ['you', 'blue', 'green'], spawns: [[x, y], ARENAS[arena].spawns[0], ARENAS[arena].spawns[3]] }), f = q.fighters[0]; q.drops.update = () => {}; let death = null;
      for (let i = 0; i < 60 * 14 && !death; i++) {
        const m = q.movers.signal, close = arena !== 'train' || (m.active && m.x < 6);
        if (arena === 'train') { if (close) for (const p of ['torso', 'head']) f.parts[p].hp = Math.min(f.parts[p].hp, 5); } else f.parts.torso.hp = Math.min(f.parts.torso.hp, 30);
        if (by >= 0 && close && i % 60 < 59) { f.lastHitBy = by; f.lastHitAt = q.time; }
        q.step([]); death = q.events.find(e => e.t === 'death' && e.fighter === 0);
      }
      assert(death, `${arena} kills`); assert(cause.test(death.cause), `${arena}: ${death.cause}`); assert.equal(death.by, by, `${arena}: ${death.cause} credited to ${death.by}`); q.free();
    }

    { // rollers grind 60 a second and take limbs, the blade takes what touches it, the signal hits once and knocks away
      const at = async (arena, places) => { const q = await createSim({ seed: 5, arena, fighters: ['you', 'blue'], spawns: places }); q.drops.update = () => {}; q.log = []; q.run = (n, until) => { for (let i = 0; i < n; i++) { q.step([]); q.log.push(...q.events.filter(e => e.fighter === 0)); if (until?.()) return; } }; return q; };
      let q = await at('locker', [[-1.2, -.35], [9, 0]]); q.run(40); const first = q.time; q.log.length = 0; q.run(30); const sum = q.log.filter(e => e.t === 'hit').reduce((t, e) => t + e.dmg, 0); near(sum / (q.time - first), 60, 12, 'grinding'); q.run(60); assert(LIMBS.some(p => q.fighters[0].parts[p].state === 'gone'), 'rollers sever');
      q = await at('sawmill', [[.35, 1.6], [9, 0]]); q.run(30, () => q.log.some(e => e.t === 'sever')); assert(q.log.some(e => e.t === 'sever') && q.fighters[0].alive, 'the blade takes one piece and throws you off');
      q = await at('train', [[7.8, 3.6], [-5, 0]]); q.run(60 * 13, () => q.log.some(e => e.t === 'hit')); near(q.time, 12.4, .3); q.run(60); const h = q.log.filter(e => e.t === 'hit'); assert.equal(h.length, 1); assert.equal(h[0].dmg, 40); assert(q.fighters[0].x < 5, `knocked to ${q.fighters[0].x}`);
    }

    s = await stage(); s.sim.time = ROUND.bleedFrom; s.run(10); for (const f of s.f) near(f.parts.torso.hp, HP.torso - 10 * ROUND.bleedRate, .5, 'everyone bleeds from 90 s'); s.run(HP.torso / ROUND.bleedRate - 9); assert(s.f.every(f => !f.alive));
  },

  async items() {
    const used = new Set();
    /** Two fighters face each other, the first picks the item up from the floor. */
    const duel = async (id, gap = 3, extra = [6, 10]) => {
      const s = await stage([-10, -10 + gap, ...extra]), it = s.sim.spawn(id, -10, .3);
      s.run(.2); s.aim(0, [s.f[1].x, s.f[1].y + .25]); s.tap(0, 'pickup');
      const held = ITEMS[id].cls === 'utility' ? s.f[0].utility : s.f[0].weapon;
      assert.equal(held?.id, id, `pick up ${id}`); assert(!s.sim.items.includes(it)); assert.equal(s.of('pickup', { id }).length, 1);
      s.run(.3); s.log.length = 0; used.add(id);
      return s;
    };
    
    for (const id of ['pistol', 'smg', 'shotgun', 'rifle']) {
      const s = await duel(id), def = ITEMS[id];
      s.tap(0, 'attack', def.auto ? .5 : .05); s.run(.1);
      const shots = s.of('shot', { by: 0 }), hits = s.of('hit', { fighter: 1, item: id });
      near(shots.length, def.auto ? .5 * def.rate + .5 : 1, .51, `${id} rate`); assert(hits.length, `${id} hits`); assert.equal(s.f[0].weapon.ammo, def.ammo - shots.length);
      assert.equal(shots[0].ends.length, def.pellets ?? 1); assert(hits.every(h => h.dmg === def.dmg && h.kind === 'bullet'));
      if (id === 'shotgun') { assert(hits.length >= 5); assert(s.f[1].vx > 1 || s.f[1].x > -6.5, 'a shotgun throws people back'); }
    }
    { // rate and empty gun: thrown at someone for 12
      const s = await duel('pistol'); s.f[0].weapon.ammo = 1; s.tap(0, 'attack', .05); s.run(.4); assert.equal(s.f[0].weapon.ammo, 0);
      s.log.length = 0; s.aim(0, [s.f[1].x, s.f[1].y + .3]); s.tap(0, 'attack', .05); s.run(.6);
      assert(s.of('empty', { by: 0 }).length && s.of('throw', { by: 0 }).length); assert.equal(s.f[0].weapon, null);
      const h = s.of('hit', { fighter: 1, item: 'pistol' }); assert.equal(h.length, 1); assert.equal(h[0].dmg, 12); assert.equal(h[0].kind, 'blunt');
      s.run(3); assert(!s.sim.items.some(i => i.id === 'pistol'), 'empty guns vanish');
    }
    { // railgun: charge, then through everyone
      const s = await duel('railgun', 3, [-4.5, 10]); s.tap(0, 'attack', .4); s.run(.2); assert.equal(s.of('shot').length, 0, 'letting go cancels'); assert.equal(s.of('charge').length, 1);
      s.tap(0, 'attack', .8); assert.equal(s.of('shot').length, 1); assert(s.of('hit', { fighter: 1 }).length && s.of('hit', { fighter: 2 }).length, 'pierces');
    }
    { // nails: a limb in front of a wall is pinned
      const s = await stage([9.5, 11.9]); used.add('nailgun'); s.sim.give(0, 'nailgun'); const leg = mid(s.f[1], 'legR1'); s.aim(0, leg);
      s.run(.2); s.log.length = 0; s.tap(0, 'attack', .1); s.run(.2); assert(s.of('hit', { fighter: 1, kind: 'nail' }).length, 'nail hits');
      assert(s.f[1].pinned, 'pinned to the wall'); const x = s.f[1].x; s.inputs[1].move = -1; s.run(1); near(s.f[1].x, x, .15, 'cannot leave'); s.run(1.6); assert(!s.f[1].pinned); assert(s.f[1].x < x - .5, 'free again');
      s.aim(0, [9.5, -5]); s.tap(0, 'attack', .1); s.run(.2); assert(s.sim.shots.some(n => n.kind === 'nail' && n.stuck), 'nails stay in scenery');
    }
    { const s = await duel('rocket', 5); s.tap(0, 'attack', .05); s.run(.8); assert.equal(s.of('blast').length, 1); const h = s.of('hit', { fighter: 1, kind: 'blast' }); assert(h.length && h.length <= 3); assert(h[0].dmg > 60); assert(s.of('sever', { fighter: 1 }).length || !s.f[1].alive); }
    { // your own rocket hurts you
      const s = await duel('rocket', 8); s.aim(0, [-10.2, -1]); s.run(.2); s.tap(0, 'attack', .05); s.run(.4); assert(s.of('hit', { fighter: 0, kind: 'blast', by: 0 }).length, 'self damage'); }

    const swings = { katana: 'blade', axe: 'blade', sledge: 'blunt', bat: 'blunt' };
    for (const [id, kind] of Object.entries(swings)) {
      const s = await duel(id, 1.2), def = ITEMS[id]; s.aim(0, mid(s.f[1], 'torso')); s.tap(0, 'attack', .05); s.run(.7);
      const h = s.of('hit', { fighter: 1, item: id }); assert(h.length, `${id} connects`); assert.equal(h[0].dmg, def.dmg); assert.equal(h[0].kind, kind); assert.equal(s.of('swing').length, 1); assert.equal(s.f[0].weapon.ammo, def.ammo - 1, 'wear');
      if (id === 'sledge') assert(s.f[1].x > -7.8, `the sledgehammer launches: ${s.f[1].x}`);
      if (id === 'bat') { assert(s.f[1].bleeds.length === 1 && !s.f[1].bleeding); const hp = s.f[1].parts.torso.hp; s.run(4.2); near(hp - s.f[1].parts.torso.hp, 4 * 1.5, 1.1, 'nail wounds bleed 4 s'); }
    }
    for (const [id, part] of [['katana', 'armL2'], ['katana', 'legR2'], ['axe', 'legR1'], ['axe', 'armR1']]) { // aimed at a limb, one blow takes it
      const s = await duel(id, 1.1); s.aim(0, mid(s.f[1], part)); s.run(.1); s.tap(0, 'attack', .05); s.run(.7);
      assert(s.of('sever', { fighter: 1 }).length, `${id} takes a limb when aimed at ${part}`);
    }
    { const s = await stage([-10, -8.9, -8.8, 10]); s.sim.give(0, 'sledge'); s.aim(0, mid(s.f[1], 'torso')); s.run(.2); s.tap(0, 'attack', .05); s.run(.6); assert(s.of('hit', { fighter: 1 }).length && s.of('hit', { fighter: 2 }).length, 'a swing hits several fighters'); }
    { // chainsaw
      const s = await duel('chainsaw', 1.2); s.aim(0, mid(s.f[1], 'torso')); s.tap(0, 'attack', 1); near(s.f[0].weapon.ammo, 4, .05, 'fuel');
      const sum = s.of('hit', { fighter: 1, kind: 'saw' }).reduce((t, h) => t + h.dmg, 0); assert(sum > ITEMS.chainsaw.dps * .65 && sum < ITEMS.chainsaw.dps * 1.1, `${ITEMS.chainsaw.dps} a second, got ${sum}`); s.tap(0, 'attack', 4.2); assert(!(s.f[0].weapon?.ammo > 0)); }
    { // a severed limb as a club, then the throw
      const s = await stage([-10, -8.9, 6, 10]); hit(s, 2, 'armR1', HP.arm1); s.run(1); const it = s.sim.items.find(i => i.id === 'limb'); assert(it); near(it.x, s.f[2].parts.armR1.x, .01);
      s.put(3, it.x); s.run(.1); s.tap(3, 'pickup'); assert.deepEqual(s.f[3].weapon?.limb, { fighter: 2, part: 'armR1' }); used.add('limb');
      s.run(.3); near(s.f[2].parts.armR1.x, s.f[3].weapon.x, .3, 'the limb is in the hand'); s.put(3, s.f[2].x + 1.1); s.run(.3); s.aim(3, mid(s.f[2], 'torso')); s.log.length = 0; s.tap(3, 'attack', .05); s.run(.6);
      assert.equal(s.of('hit', { fighter: 2, by: 3 })[0]?.dmg, 15, 'hit with an arm'); s.aim(3, [s.f[2].x, s.f[2].y + .3]); s.log.length = 0; s.tap(3, 'throw'); s.run(1); assert(s.of('hit', { fighter: 2, item: 'limb', dmg: 12 }).length); assert(s.sim.items.some(i => i.id === 'limb' && i.state === 'resting'));
      for (const swinging of [false, true]) { // thrown on its last hit, also in the middle of the swing that wore it out
        const q = await stage([-10, -8.9, 6]); hit(q, 1, 'armR1', HP.arm1); q.run(.2); const club = q.sim.items.find(i => i.id === 'limb'); club.left = 1; q.sim.items = q.sim.items.filter(i => i !== club);
        q.sim.give(0, 'limb', 1); q.f[0].weapon.limb = club.limb; q.aim(0, mid(q.f[1], 'torso')); q.run(.2); q.log.length = 0;
        if (swinging) { q.inputs[0].attack = true; q.run(1, () => q.f[0].weapon?.ammo === 0); assert(q.f[0].swing); q.inputs[0].attack = false; } else q.f[0].weapon.ammo = 0;
        q.tap(0, 'throw'); assert.equal(q.of('throw', { id: 'limb' }).length, 1); assert.equal(q.f[0].weapon, null); q.run(3); assert(!q.sim.items.some(i => i.id === 'limb'), 'too worn to use again'); assert.equal(q.f[1].parts.armR1.state, 'gone');
      }
    }

    { const s = await duel('grenade', 4); s.aim(0, [-7, 1.5]); s.tap(0, 'utility'); assert.equal(s.f[0].utility.left, 1); const g = s.sim.shots[0]; assert.equal(g.kind, 'grenade'); s.run(ITEMS.grenade.fuse - .3); assert(!s.of('blast').length, 'still fizzing'); s.run(.3); assert.equal(s.of('blast').length, 1); s.tap(0, 'utility'); assert.equal(s.f[0].utility, null); }
    { // shield
      const s = await duel('shield', 3); s.sim.give(1, 'pistol'); s.inputs[0].utility = true; s.aim(1, [s.f[0].x, s.f[0].y + .3]); s.run(.4); assert(s.f[0].blocking); s.tap(1, 'attack', .05); s.run(.1);
      assert.equal(s.of('block', { fighter: 0 }).length, 1); assert.equal(s.f[0].utility.left, ITEMS.shield.blocks - 18); assert.equal(s.f[0].parts.torso.hp, HP.torso);
      s.aim(0, [-20, 1]); s.run(.2); s.tap(1, 'attack', .05); assert(s.of('hit', { fighter: 0 }).length, 'nothing covers the back');
      s.aim(0, [0, 1]); s.put(1, s.f[0].x + 1.2); s.sim.give(1, 'axe'); s.run(.3); s.aim(1, mid(s.f[0], 'torso')); const hp = s.f[0].parts.torso.hp; s.tap(1, 'attack', .05); s.run(.6); assert.equal(s.f[0].utility, null, 'the axe splits it'); assert.equal(s.f[0].parts.torso.hp, hp); }
    { // grapple to a platform, then a rival
      let s = await duel('grapple', 3); s.put(0, -4.6); s.run(.2); s.aim(0, [-4.6, 6.2]); s.tap(0, 'utility', .05); assert.equal(s.f[0].utility.left, 5); s.run(.9); assert(s.log.some(e => e.item === 'grapple')); assert(s.f[0].y > 4.2, `pulled up to ${s.f[0].y}`);
      s = await duel('grapple', 6); const x = s.f[1].x; s.tap(0, 'utility', .05); s.run(.6); assert(s.f[1].x < x - 2.5, `pulled closer: ${x} to ${s.f[1].x}`); assert.equal(s.f[1].lastHitBy, 0); }
    { // jetpack
      let s = await duel('jetpack', 4); s.inputs[0].utility = true; s.run(1); assert(s.f[0].jetting && s.f[0].y > 3, `flies: ${s.f[0].y}`); near(s.f[0].utility.left, 4, .1); s.inputs[0].utility = false; s.run(1.5);
      s = await duel('jetpack', 4); s.sim.give(1, 'pistol'); s.aim(0, [-20, 1]); s.aim(1, [s.f[0].x, s.f[0].y + .25]); s.run(.3); for (let i = 0; i < 4 && !s.of('blast').length; i++) { s.tap(1, 'attack', .05); s.run(.3); } assert.equal(s.of('blast', { by: 1 }).length, 1, 'explodes when shot from behind'); assert.equal(s.f[0].utility, null); }
    { // bear trap
      const s = await duel('trap', 5); s.tap(0, 'utility'); assert.equal(s.f[0].utility.left, 1); const [t] = s.sim.traps; assert(t.open); near(t.y, 0, .05); s.run(1); assert(!s.f[0].trapped, 'not its owner'); s.put(0, -11.9); s.run(.2); s.put(1, t.x); s.run(.1); assert(s.f[1].trapped); assert(!t.open);
      const leg = Object.entries(s.f[1].parts).find(([, p]) => p.state === 'broken'); assert(leg && leg[0].startsWith('leg') && leg[0].endsWith('2'), 'breaks the shin'); s.inputs[1].move = 1; const x = s.f[1].x; s.run(1.7); near(s.f[1].x, x, .15); s.run(1); assert(s.f[1].x > x + .5, 'let go after 2 s');
      for (let k = 0; k < 8; k++) { const q = await stage([-11.5, -4 - k * .13]); q.sim.traps.push({ uid: 99, x: -8, y: 0, open: true, by: 0, armedAt: 0 }); q.inputs[1].move = -1; q.run(1); assert(q.f[1].trapped, `ran over it from ${-4 - k * .13}`); q.sim.free(); } }
    { // patch kit
      const s = await duel('patch', 5), f = s.f[0]; s.tap(0, 'utility'); assert(f.utility, 'not wasted on the healthy'); hit(s, 0, 'legR1', HP.leg1 * .85, { by: 1 }); hit(s, 0, 'armL2', HP.arm2, { by: 1 }); hit(s, 0, 'torso', 90, { by: 1 }); s.run(.1); assert.equal(f.mode, 'hop'); assert.equal(f.bleeding, 1); const hp = f.parts.torso.hp;
      s.tap(0, 'utility'); s.run(.1); assert.equal(f.utility, null); assert.equal(f.bleeding, 0); near(f.parts.torso.hp, hp + ITEMS.patch.heal, .5); assert(f.parts.legR1.state !== 'broken'); assert.equal(f.mode, 'run'); assert.equal(f.parts.armL2.state, 'gone'); }
    { // spare limb
      const s = await duel('spare', 5), f = s.f[0]; hit(s, 0, 'armR1', HP.arm1, { by: 1 }); hit(s, 0, 'armL1', HP.arm1, { by: 1 }); s.run(.5); assert.equal(f.utility?.id, 'spare', 'usable without hands'); assert.equal(f.bleeding, 2); s.tap(0, 'utility'); s.run(.3);
      assert.equal(f.utility, null); assert.equal(armsOk(f), 1); near(f.parts.armR1.hp, HP.arm1 * .6, .01); near(f.parts.armR2.hp, HP.arm2 * .6, .01); assert.equal(f.bleeding, 1); assert.equal(s.sim.items.filter(i => i.id === 'limb').length, 1, 'the old arm is gone from the floor'); s.sim.give(0, 'pistol'); s.run(.2); s.tap(0, 'attack', .05); assert(s.of('shot', { by: 0 }).length); }
    assert.deepEqual([...used].sort(), Object.keys(ITEMS).sort(), 'every item was used');

    { // kick, throw of a full weapon, a falling item on the head
      const s = await stage([-10, -9, 3.9, 10]); s.aim(0, mid(s.f[1], 'torso')); s.tap(0, 'kick', .05); assert.equal(s.of('kick').length, 1); assert(!s.of('hit').length, 'the boot is still on its way'); s.run(.25); const [k] = s.of('hit', { fighter: 1 }); assert.equal(k.dmg, DAMAGE.kick); s.run(.3); assert(s.f[1].x > -8.6, 'kicks push');
      s.sim.drops.drop('sledge', { x: s.f[2].x, y: 0 }, .1); s.log.length = 0; s.run(2.2); const [d] = s.of('hit', { fighter: 2, kind: 'fall' }); assert.equal(d?.dmg, 8); assert.equal(s.of('land').length, 1); assert(!s.of('hit', { fighter: 2 })[1], 'once'); }
    return `${used.size} items`;
  },

  /** A blow lands on the step the drawn weapon arrives at the part, never before. */
  async contact() {
    const said = [];
    for (const id of ['katana', 'axe', 'sledge', 'bat', 'limb']) for (const [x, part] of [[-9.1, 'torso'], [-8.7, 'torso'], [-9, 'head'], [-8.9, 'legR1'], [-10.9, 'torso']]) {
      const s = await stage([-10, x]), [f, t] = s.f; s.aim(0, mid(t, part)); s.run(.2); s.sim.give(0, id); s.run(.3); s.log.length = 0; s.inputs[0].attack = true;
      const pose = () => { const w = f.weapon, arm = f.parts.armR1; return [arm.x, arm.y, w.x, w.y, w.a]; }; let was = pose(), n = 0, blow = null;
      const closest = (a, b, i) => { let d = 9; const [mx, my] = mid(t, i); for (let k = 0; k <= 12; k++) { const q = a.map((v, j) => v + (j === 4 ? Math.atan2(Math.sin(b[4] - v), Math.cos(b[4] - v)) : b[j] - v) * k / 12); for (let l = 0; l <= 12; l++) { const u = l / 12, reach = ITEMS[id].reach * u; d = Math.min(d, Math.hypot(q[2] + Math.cos(q[4]) * reach - mx, q[3] + Math.sin(q[4]) * reach - my), Math.hypot(q[0] + (q[2] - q[0]) * u - mx, q[1] + (q[3] - q[1]) * u - my)); } } return d; };
      s.run(.7, () => { n++; s.inputs[0].attack = false; if (n === 1) assert(f.swing && s.sim.events.some(e => e.t === 'swing'), 'starts on the press'); const now = f.weapon ? pose() : was; blow = s.sim.events.find(e => e.t === 'hit' && e.fighter === 1); if (!blow) was = now; else { const d = closest(was, now, blow.part); assert(d < .62, `${id} on ${blow.part}: the weapon is still ${d.toFixed(2)} away`); assert(Math.abs(now[4] - was[4]) > .1, 'it is moving'); } return blow; });
      assert(blow, `${id} misses the ${part} at ${x}`); if (part !== 'legR1' || id !== 'limb') said.push(n);
    }
    return `hits ${Math.min(...said)} to ${Math.max(...said)} steps after the press`;
  },

  /** At most 24 loose limbs move; the oldest are left where they lie. A nailed limb comes off the wall. */
  async limbs() {
    const s = await stage([-10, -6, 6, 10]), { sim } = s, order = [];
    for (const f of s.f) for (const l of ['armR', 'armL', 'legR', 'legL']) for (const n of ['2', '1']) { hurt(sim, f, l + n, 60, { kind: 'bullet', a: 1.6 }); f.parts.torso.hp = HP.torso; f.bleeds = []; order.push([f, l + n]); s.run(.1); }
    s.run(6); const items = sim.items.filter(i => i.limb); assert.equal(items.length, 24, `${items.length} loose limbs`);
    const kept = ([f, p]) => items.some(i => i.limb.fighter === f.index && i.limb.part === p), [f0, p0] = order[0]; assert(!kept(order[0]) && kept(order.at(-1)), 'the oldest go');
    const at = [f0.parts[p0].x, f0.parts[p0].y]; assert(at.every(Number.isFinite)); blast(sim, ...at, ITEMS.rocket, 1); s.run(.5); assert.deepEqual([f0.parts[p0].x, f0.parts[p0].y], at, 'it lies still');
    if (f0.alive) { sim.give(0, 'spare'); for (const o of order) if (o[0] === f0) assert.equal(o[0].parts[o[1]].state, 'gone'); s.tap(0, 'utility'); s.run(.3); assert.equal(legsOk(f0) + armsOk(f0), 1, 'a spare limb still replaces one'); }

    for (const dies of [true, false]) {
      const q = await stage([9.5, 11.9]), t = q.f[1]; q.sim.give(0, 'nailgun'); q.aim(0, mid(t, 'legL1')); q.run(.3); if (dies) t.parts.torso.hp = 1; else for (const p of LIMBS) { t.parts[p].hp = 1; }
      q.tap(0, 'attack', .05); q.run(.15); assert.equal(t.alive, !dies); assert.equal(q.sim.nailed.size, 1, dies ? 'the corpse hangs' : 'the leg hangs'); assert(!t.pinned, 'its owner is free');
      const part = q.of('hit')[0].part, y = t.parts[part].y; q.run(3); near(t.parts[part].y, y, .5, 'still up'); q.run(6); assert.equal(q.sim.nailed.size, 0); if (dies) { const { x } = t; hit(q, 1, 'torso', 1, { a: Math.PI, push: 9 }); q.run(.5); assert(t.x < x - .5, 'the corpse can move again'); } else assert(t.parts[part].y < .5, `came down to ${t.parts[part].y}`);
    }
    { const q = await stage([9.5, 11.9]), t = q.f[1]; hit(q, 1, 'torso', 1); q.sim.bodies[1].pin('legL2', 2); t.trappedUntil = q.sim.time + 2; q.run(.1); assert(t.trapped); hit(q, 1, 'legL2', 40); q.run(.1); assert(!t.trapped && !t.pinned, 'losing the caught leg frees you'); }
  },

  /** Parts lost in random orders, by random means, alive and dead: nothing breaks and nothing comes back by itself. */
  async sever() {
    const rng = makeRng(77), kinds = ['bullet', 'blade', 'blunt', 'blast', 'saw', 'nail'];
    let cuts = 0;
    for (let n = 0; n < 60; n++) {
      const s = await stage([-10, -6, 6, 10], ARENA_IDS[n % 5] === 'locker' ? 'locker' : 'sawmill'), f = s.f[1], gone = new Set();
      s.sim.give(1, rng.pick(['pistol', 'rifle', 'katana', 'axe'])); s.sim.give(1, rng.pick(['shield', 'jetpack', 'grenade', 'spare']));
      const order = [...LIMBS].sort(() => rng() - .5); if (n % 3 === 0) order.splice(4, 0, 'head');
      for (const p of order) {
        if (gone.has(p)) { assert.equal(hit(s, 1, p, 99), 'gone'); continue; }
        const kind = rng.pick(kinds);
        hurt(s.sim, f, p, 90, { kind, by: 0, a: rng() * 6.28, push: 4 }); if (kind === 'blunt' && p !== 'head') { assert.equal(f.parts[p].state, 'broken'); hurt(s.sim, f, p, 90, { kind, by: 0 }); }
        while (p === 'head' && f.parts.head.state !== 'gone') hit(s, 1, 'head', 90);
        for (const q of [p, CHILD[p]]) if (q) gone.add(q);
        cuts++; s.run(.05 + rng() * .3);
        if (!f.alive) continue; assert.equal(f.mode, ['crawl', 'hop', 'run'][legsOk(f)]);
        if (f.weapon) assert(armsOk(f) >= ITEMS[f.weapon.id].hands, 'holds a weapon it cannot hold');
        if (n % 2) f.parts.torso.hp = HP.torso; // half of them stay alive to the last limb
      }
      s.run(.5);
      for (const p of PARTS) { assert.equal(f.parts[p].state === 'gone', gone.has(p) || (p === 'head' && gone.has('head')), p); assert(['x', 'y', 'a'].every(k => Number.isFinite(f.parts[p][k]))); }
      s.sim.free();
    }
    return `${cuts} cuts in 60 orders`;
  },

  /** 2,000 planned drops an arena, over changing fighters, really dropped: each comes to rest on a platform. */
  async drops() {
    const said = [];
    for (const arena of ARENA_IDS) {
      const s = await stage([[0], [0], [0], [0]].map((_, i) => ARENAS[arena].spawns[i][0]), arena), { sim } = s, def = ARENAS[arena], rng = makeRng(9), mix = {};
      ARENAS[arena].spawns.forEach(([x, y], i) => s.put(i, x, y)); s.run(.3);
      let crawling = 0, theirs = 0, landed = 0;
      for (const f of s.f) f.parts.torso.hp = 1e9;
      for (let n = 0; n < 2000; n += 50) {
        if (n === 1000) for (const l of ['legR1', 'legL1']) if (s.f[1].alive) hurt(sim, s.f[1], l, 60, { kind: 'bullet' });
        const mine = s.f[1].alive ? sim.drops.reach(s.f[1]) : [], now = [];
        for (let k = 0; k < 50; k++) {
          const { id, spot } = sim.drops.plan(); mix[ITEMS[id].cls] = (mix[ITEMS[id].cls] ?? 0) + 1;
          if (n >= 1000 && s.f[1].alive) { crawling++; if (mine.includes(spot)) theirs++; }
          const it = sim.drops.drop(id, spot, rng() * .3); it.met.push(0, 1, 2, 3); now.push(it.uid);
        }
        s.log.length = 0; s.run(3.4);
        for (const f of s.f) f.parts.torso.hp = 1e9;
        const down = s.of('land').filter(e => now.includes(e.uid)); landed += down.length;
        for (const uid of now) { const it = sim.items.find(i => i.uid === uid); assert(it?.state === 'resting', `${arena}: drop at ${down.find(e => e.uid === uid)?.x} was lost`); assert(!def.hazards.some(h => Math.hypot(it.x - h.x, it.y - h.y) < h.r), `${arena}: in a hazard`); it.dead = true; }
        s.run(DT);
      }
      assert.equal(landed, 2000); if (crawling) assert(theirs >= crawling * .5 - 1, `${arena}: only ${theirs} of ${crawling} within a crawler's reach`);
      near(mix.ranged / 2000, .45, .04); near(mix.melee / 2000, .3, .04); near(mix.utility / 2000, .25, .04);
      said.push(`${arena} ${crawling ? Math.round(theirs / crawling * 100) + '% for the crawler' : 'no crawler'}`); sim.free();
    }
    for (let seed = 1; seed <= 40; seed++) { // the opening: four weapons, one near each fighter
      const sim = await createSim({ seed, arena: ARENA_IDS[seed % 5] }); const first = [], at = sim.fighters.map(f => f.x);
      for (let i = 0; i < 90; i++) { sim.step([]); first.push(...sim.events.filter(e => e.t === 'warn')); }
      assert.equal(first.length, 4); assert(first.every(e => ITEMS[e.id].cls !== 'utility')); first.forEach((e, i) => assert(Math.abs(e.x - at[i]) <= 4.3, `first drop ${e.x} for a fighter at ${at[i]} in ${sim.arena}`)); sim.free();
    }
    return said.join(', ');
  },

  async same() {
    for (const arena of ARENA_IDS) { const a = await brawl(41, arena), b = await brawl(41, arena), c = await brawl(42, arena); assert.equal(a.end, b.end, arena); assert.notEqual(a.end, c.end); }
    return 'identical end states on all five arenas';
  },

  async rounds() {
    const n = 200, workers = 6, jobs = Array.from({ length: n }, (_, i) => i), all = [];
    await Promise.all(Array.from({ length: workers }, () => new Promise((ok, no) => {
      const w = new Worker(new URL(import.meta.url), { workerData: 'brawl' }), next = () => { const j = jobs.shift(); if (j === undefined) { w.terminate(); ok(); } else w.postMessage(j); };
      w.on('message', r => { all.push(r); next(); }); w.on('error', no); next();
    })));
    const causes = {}, count = {}; let slow = 0;
    for (const r of all) { assert(r.left <= 1 && r.time < 165, `round ${r.seed} never ended`); slow = Math.max(slow, r.ms); for (const d of r.deaths) causes[d] = (causes[d] ?? 0) + 1; for (const [k, v] of Object.entries(r.count)) count[k] = (count[k] ?? 0) + v; }
    assert.equal(all.length, n); const t = all.map(r => r.time).sort((a, b) => a - b);
    return `${n} rounds, ${t[0].toFixed(0)} to ${t.at(-1).toFixed(0)} s, median ${t[n / 2].toFixed(0)} s, ${all.filter(r => !r.left).length} draws, deaths ${JSON.stringify(causes)}, events ${JSON.stringify(count)}, slowest step average ${slow.toFixed(3)} ms`;
  },
};

/** A round of button mashing: walks, turns back at edges now and then, aims roughly at someone, presses everything. */
async function brawl(seed, arena = ARENA_IDS[seed % 5]) {
  const sim = await createSim({ seed, arena }), rng = makeRng(seed * 31 + 7), inputs = sim.fighters.map(() => ({})), deaths = [], count = {}, t0 = performance.now();
  let steps = 0;
  while (sim.fighters.filter(f => f.alive).length > 1 && sim.time < 170) {
    if (steps++ % 6 === 0) sim.fighters.forEach((f, i) => {
      const foe = rng.pick(sim.fighters.filter(o => o !== f && o.alive)), safe = sim.phys.floor(f.x + (inputs[i].move ?? 0) * 1.5, f.y);
      Object.assign(inputs[i], { attack: rng() < .5, throw: rng() < .01, pickup: rng() < .4, utility: rng() < .15, kick: rng() < .1, jump: rng() < .2, down: rng() < .05 });
      if (foe) Object.assign(inputs[i], { aimX: foe.x + rng.range(-1, 1), aimY: foe.y + rng.range(-1, 1) });
      if (!safe && rng() < .9) inputs[i].move = -inputs[i].move; else if (rng() < .15) inputs[i].move = rng.range(-1, 1);
    });
    sim.step(inputs);
    for (const e of sim.events) { count[e.t] = (count[e.t] ?? 0) + 1; if (e.t === 'death') deaths.push(e.cause); }
    for (const f of sim.fighters) if (!Number.isFinite(f.x + f.y + f.parts.torso.hp + f.parts.head.x)) throw new Error(`round ${seed}: not a number at ${sim.time}`);
  }
  const end = JSON.stringify([sim.time, sim.fighters.map(({ id, alive, x, y, parts, weapon, utility }) => [id, alive, x, y, parts, weapon, utility]), sim.items, sim.shots, sim.traps]);
  const r = { seed, arena, time: sim.time, left: sim.fighters.filter(f => f.alive).length, deaths, count, ms: (performance.now() - t0) / steps, end };
  sim.free();
  return r;
}
if (!isMainThread && workerData === 'brawl') parentPort.on('message', async seed => { const { end, ...r } = await brawl(seed); parentPort.postMessage(r); });

const wanted = process.argv[2];
if (isMainThread) for (const [name, test] of Object.entries(tests)) {
  if (wanted && wanted !== name) continue;
  const t0 = Date.now(), said = await test();
  console.log(`ok  ${name}${said ? ': ' + said : ''}  (${((Date.now() - t0) / 1000).toFixed(1)} s)`);
}
