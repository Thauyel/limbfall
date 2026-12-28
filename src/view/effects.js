// Everything that flies, bursts, bleeds, burns or falls from the sky. Reads the simulation, draws with fixed pools, asks the stage for light and shake.
//   load(arenaId)      clears everything for a new round
//   step(sim)          after every simulation step
//   frame(dt, alpha)   once a picture. Time comes from the steps and alpha, so slow motion and pause need nothing extra.
//   settings({ gore: 0..2, flashes: 0..1 })   shake is scaled by the stage
//   preload()          shows one of everything until the next load(), so the view's warm-up pictures compile and upload it all
//   dress(group, f)    each frame, for models of makeItem() that the view shows on fighter f: chain, heat, blood, cracks, engine shake
//   { drawHeld: true } effects draw held and worn models themselves (test page only)
// Uses from the stage when present: flash, shake, blood.put, blood.rest, fighters[i].root.position.z (depth lane), q.particles.
import * as THREE from 'three';
import { DT, ITEMS as RULES } from '../sim/config.js';
import { World } from './fx-world.js';
import { Quads, Sparks, K } from './fx-quads.js';
import { Blood } from './fx-blood.js';
import { Bits } from './fx-bits.js';
import { Guns } from './fx-guns.js';
import { Items, PITCH, lerp, turn, clamp, CLASS_RGB } from './fx-items.js';

const LEN = { torso: .6, arm1: .31, leg1: .38 }, UP = Math.PI / 2, isArm = p => p[0] === 'a', LIMBCLUB = [[.15, 0], [.62, 0]];
const HARD = { blade: [.75, .95, 1.1], blunt: [.62, .6, .55], saw: [.8, .75, .6] };

export function createEffects(stage, _items, { drawHeld = true } = {}) {
  const world = new World(), quads = new Quads(), sparks = new Sparks(quads, world), blood = new Blood(world, stage, sparks), bits = new Bits(world, blood), R = world.rnd;
  const fx = { stage, world, quads, sparks, blood, bits, drawHeld, group: new THREE.Group(), flashes: 1, stats: { ms: 0, drops: 0, quads: 0 } };
  fx.flash = (x, y, color, k, t, o) => stage.flash?.(x, y, color, k, t, o); fx.shake = k => stage.shake?.(k);
  const guns = fx.guns = new Guns(fx), items = fx.items = new Items(fx); fx.group.add(items.root, blood.mesh, ...bits.meshes, guns.trails.mesh, quads.mesh);
  const tracks = Array.from({ length: 4 }, () => ({})), wounds = []; let steps = 0, seen = 0, shown = 0, now = 0; // now = the simulation clock at the moment being drawn

  fx.load = id => { hideAll(); world.load(id); for (const o of [blood, bits, sparks, guns, items]) o.clear(); wounds.length = 0; for (const t of tracks) for (const k in t) delete t[k]; now = seen = shown = steps = 0; if (fx.group.parent !== stage.scene) stage.scene.add(fx.group); };
  fx.settings = s => { if (s.gore !== undefined) blood.level = s.gore; if (s.flashes !== undefined) fx.flashes = s.flashes; };
  /** Depth lane of a fighter, so blood and flashes start where the body is drawn. */
  const lane = fx.lane = i => stage.fighters?.[i]?.root?.position.z ?? 0;
  fx.preload = () => { if (fx.group.parent !== stage.scene) stage.scene.add(fx.group); fx.group.traverse(o => { o.visible = true; }); blood.mesh.count = items.nails.count = 1; quads.begin(0); quads.put(0, 0, 0, -50, .01, .01, 0, 0, 0, 0, .01); quads.end(); quads.mesh.visible = true; };
  const hideAll = () => { for (const g of items.root.children) g.visible = false; for (const m of bits.meshes) m.visible = false; blood.mesh.count = items.nails.count = 0; guns.trails.mesh.visible = quads.mesh.visible = false; };

  /** Moves everything loose up to the given step. */
  function advance(to) { const run = Math.max(0, Math.min(.1, (to - seen) * DT)); seen = Math.max(seen, to); for (let left = run; left > 1e-6;) { const h = Math.min(left, .021); left -= h; blood.step(h); bits.step(h); sparks.step(h); guns.step(h); } } // several short steps when time runs fast

  // ---- one simulation step
  fx.step = sim => {
    advance(steps++); // first, or drops born in two steps of one picture would move in pairs and a jet of blood would look like a zigzag
    blood.fog = 0; fx.density = sparks.density = blood.density = stage.q?.particles ?? 1; world.step(sim); for (const e of sim.events) if (e.t === 'pickup') items.taken(e.uid); // before the item disappears from the list
    items.step(sim);
    for (const f of sim.fighters) follow(f);
    for (const e of sim.events) ON[e.t]?.(e, sim);
    pump(sim); bodies(sim);
  };
  function follow(f) {
    const k = tracks[f.index], w = f.weapon, first = !k.f; k.f = f; k.time = (k.time ?? R() * 3) + DT;
    if (w) { const same = k.id === w.id && !first; k.pwx = same ? k.wx : w.x; k.pwy = same ? k.wy : w.y; k.pwa = same ? k.wa : w.a; k.wx = w.x; k.wy = w.y; k.wa = w.a; if (!same) { k.id = w.id; k.gore = 0; k.chain = 0; } const def = RULES[w.id];
      const edge = w.id === 'limb' ? LIMBCLUB : edgeOf(w.id); if (edge && w.id !== 'chainsaw') guns.trails.add(f.index, w.x, w.y, w.a, f.dir, edge, def.blade ? HARD.blade : HARD.blunt, f.alive && !!f.swing && f.swing.t > f.swing.wind && f.swing.t < f.swing.wind + .15, steps * DT, lane(f.index));
      if (!f.swing || f.swing.t < f.swing.wind) k.struck = false; else if (edge && w.id !== 'chainsaw' && !k.struck && f.alive && f.swing.t < f.swing.wind + .15) { const [x, y] = onWeapon(f, edge[1]), i = world.inside(x, y); if (i >= 0) { k.struck = true; const [px, py] = onWeapon(f, edge[1], k.pwx, k.pwy, k.pwa), a = Math.atan2(y - py, x - px); guns.strike(i, x - Math.cos(a) * .1, y - Math.sin(a) * .1, a, !!def.blade, w.id === 'sledge' ? 1.2 : .8); } }
      if (w.id === 'chainsaw' && f.alive) saw(f, k, w); } else { k.id = null; guns.trails.f[f.index].last = null; }
    if (f.jetting) jet(f, k);
  }
  const about = Object.fromEntries(Object.entries(items.pool).map(([id, [g]]) => [id, g.userData])), edgeOf = id => about[id].edge;
  /** World position of a point on the held weapon. */
  const onWeapon = (f, [mx, my], x = f.weapon.x, y = f.weapon.y, a = f.weapon.a) => { const c = Math.cos(a), s = Math.sin(a); my *= f.dir; return [x + c * mx - s * my, y + s * mx + c * my]; };
  const muzzleOf = id => about[id].muzzle;
  function saw(f, k, w) {
    const on = f.cutting; k.run = lerp(k.run ?? 0, on ? 1 : .12, .2); k.puff = (k.puff ?? 0) - DT; if (k.puff > 0) return; k.puff = on ? .045 : .2; const [x, y] = onWeapon(f, [.2, -.08]);
    sparks.puff(x, y, .3 + lane(f.index), -f.dir * (.6 + R()), .5 + R() * .5, .07, .24 + R() * .2, .6 + R() * .5, .55, .57, .62, on ? .42 : .26, { drag: 2, rise: 1.1 });
    if (on) { const [tx, ty] = onWeapon(f, [.98, .0]); if (world.inside(tx, ty) >= 0) guns.impact(tx, ty, w.a, .5); }
  }
  function jet(f, k) { for (const s of [-1, 1]) { const [x, y, a] = nozzle(f, s); if (R() < .75) sparks.puff(x + Math.cos(a) * .45, y + Math.sin(a) * .45, lane(f.index) - .05, Math.cos(a) * 4 + (R() - .5), Math.sin(a) * 4, .09, .3 + R() * .25, .5 + R() * .5, .85, .82, .8, .3, { heat: .6, burn: .08, drag: 3 }); if (R() < .3) sparks.spark(x, y, lane(f.index), Math.cos(a) * 7 + (R() - .5) * 3, Math.sin(a) * 7, .22, 3, 1.6, .5, .01, .3, 2); } const [x, y] = nozzle(f, 0); fx.flash(x, y - .3, 0xffa84a, 9, .12, { id: 'jet' + f.index }); }
  const nozzle = (f, s) => { const t = f.parts.torso, ux = -Math.sin(t.a), uy = Math.cos(t.a); return [t.x + ux * .1 - f.dir * .3 * uy + s * .05, t.y + uy * .1 + f.dir * .3 * ux, t.a - UP + s * .06]; };

  // ---- blood
  const puffs = (x, y, a, n) => { for (let i = 0; i < n; i++) { const b = a + (R() - .5) * 1.6, v = 2 + R() * 4; sparks.puff(x, y, .3, Math.cos(b) * v, Math.sin(b) * v, .08, .3 + R() * .2, .3 + R() * .3, .8, .78, .74, .5, { drag: 5 }); if (i % 2) sparks.spark(x, y, .3, Math.cos(b) * v * 2.4, Math.sin(b) * v * 2.4, .2 + R() * .2, 2.6, 2, 1, .011); } };
  const HIT = {
    bullet(e, z) { const d = e.dmg; blood.spray(e.x, e.y, z, e.a, 7.5 + d * .05, 13 + d, { spread: .3, size: .055 + d * .0004, back: .38, strands: 1 + d * .06 }); blood.spray(e.x, e.y, z, e.a + Math.PI, 4, 5 + d * .1, { spread: .7, size: .035, strands: d > 12 ? 1 : 0, back: .1 }); blood.mist(e.x, e.y, z, e.a, .42 + d * .004, .6 + d * .02); if (d > 60) bits.meat(e.x, e.y, e.a, 8, 5, 1, .5); },
    nail(e, z) { blood.spray(e.x, e.y, z, e.a + Math.PI, 4.5, 14, { spread: .5, size: .04, strands: 2 }); blood.mist(e.x, e.y, z, e.a + Math.PI, .3, .4); },
    blade(e, z) { blood.spray(e.x, e.y, z, e.a + .25, 8.5, 46 + e.dmg * .9, { spread: .5, size: .066, back: .32, strands: 13 }); blood.mist(e.x, e.y, z, e.a, .55, 1); const s = e.a + (R() - .5) * .5, c = Math.cos(s), n = Math.sin(s); guns.show(.1, (t, q) => { const L = .4 + t * .9; q.line(K.streak, e.x - c * L, e.y - n * L, e.x + c * L, e.y + n * L, .5, .09 * (1 - t), 2.4, 2.7, 3, 1 - t); }); },
    blunt(e, z) { const p = clamp(e.dmg / 40, .25, 1); blood.spray(e.x, e.y, z, e.a, 5.5, 8 + e.dmg * .35, { spread: .8, size: .045, strands: 2 }); guns.star(e.x, e.y, .55, .3 + .4 * p, 8, [1, .97, .88], 2, .08); guns.ring(e.x, e.y, .5, .15, .4 + .55 * p, [1, .95, .85], .75, .16, .09); for (let i = 0; i < 5 * p; i++) { const a = R() * 6.28; sparks.puff(e.x, e.y, .3, Math.cos(a) * 3, Math.sin(a) * 3, .08, .28, .35, .9, .88, .84, .35, { drag: 6 }); } fx.shake(.16 * p); },
    saw(e, z) { blood.spray(e.x, e.y, z, e.a, 9, 26, { spread: .5, size: .055, back: .4, strands: 4 }); blood.mist(e.x, e.y, z, e.a, .5, .8); if (R() < .55) bits.meat(e.x, e.y, e.a, 7, 1 + R() * 2 | 0, R() < .15 ? 1 : 0, .7); fx.shake(.05); const h = world.def.hazards.find(q => q.id === e.item); blood.spray(e.x, e.y, z, UP, h ? 10 : 6, h ? 34 : 10, { spread: h ? .45 : .9, size: h ? .062 : .05, strands: h ? 5 : 1 }); if (h) stain(h, e.x, e.y, 9); },
    blast(e, z) { blood.spray(e.x, e.y, z, e.a, 10, 34 + e.dmg * .5, { spread: .8, size: .06, back: .35, strands: 7 }); blood.mist(e.x, e.y, z, e.a, .6, 1); bits.meat(e.x, e.y, e.a, 9, 2 + e.dmg / 18 | 0, e.dmg > 45 ? 1 : 0, .8); },
    fall(e) { guns.dust(e.x, e.y - .1, 5, 2.4, .26); blood.spray(e.x, e.y, 0, UP, 3, 4, { spread: 1, size: .035, strands: 0 }); },
  };
  function stain(h, x, y, n) { for (let i = 0; i < n; i++) { const a = Math.atan2(y - h.y, x - h.x) + (R() - .5) * 1.5, r = h.r * Math.sqrt(.25 + R() * .75); blood.splat(h.x + Math.cos(a) * r, h.y + Math.sin(a) * r, .1 + R() * .2, .05 + R() * .08, a + 1.4, 1.2, -1, h); } }
  /** Where a stump is, which way it points and how fast it moves: [x, y, angle, vx, vy, z]. */
  function stumpAt(f, part, loose) {
    const p = f.parts, front = part.includes('R') === f.dir > 0 ? 1 : -1, Z = lane(f.index);
    if (loose) { const q = p[part]; return [q.x, q.y, part === 'head' ? q.a - UP : q.a + UP, q.vx ?? 0, q.vy ?? 0, Z + .25]; }
    const t = p.torso, ux = -Math.sin(t.a), uy = Math.cos(t.a), v = [t.vx ?? f.vx, t.vy ?? f.vy];
    if (part === 'head') return [t.x + ux * .62, t.y + uy * .62, t.a + UP, ...v, Z];
    if (part.endsWith('1')) return isArm(part) ? [t.x + ux * .5 + front * f.dir * .1, t.y + uy * .5, t.a + (f.dir * front > 0 ? .5 : Math.PI - .5), ...v, Z + front * .28] : [t.x, t.y - .06, t.a - UP + f.dir * front * .45, ...v, Z + front * .14];
    const u = p[part.replace('2', '1')], l = LEN[isArm(part) ? 'arm1' : 'leg1']; return [u.x + Math.sin(u.a) * l, u.y - Math.cos(u.a) * l, u.a - UP, u.vx ?? v[0], u.vy ?? v[1], Z + front * (isArm(part) ? .28 : .14)];
  }
  function pump(sim) {
    let n = 0;
    for (const s of wounds) {
      const f = sim.fighters[s.f]; s.t += DT; if (!f.alive && !s.dead) { s.dead = true; s.life = Math.min(s.life, s.t + (s.part === 'head' ? 5 : 3)); }
      if (s.t > s.life || f.parts[s.part].state !== 'gone' || (!s.loose && f.alive && s.t > 1 && f.bleeding === 0) || !blood.level) continue; wounds[n++] = s;
      const [x, y, a, vx, vy, z] = stumpAt(f, s.part, s.loose), k = (1 - s.t / s.life) ** .8, neck = s.part === 'head' && !s.loose, base = neck ? 8.6 : s.loose ? 2.6 : 5.4, size = (neck ? .07 : s.loose ? .035 : .052) * (.6 + .4 * k), jets = neck ? 4 : s.loose ? 1 : 2; let beat, push;
      for (let j = 0; j < jets; j++) { // each vessel beats a little out of step and wanders, and the flow never quite stops
        beat = .16 + .84 * Math.max(0, Math.sin(s.t * 12.4 + 1 - j * .55)) ** 1.6; push = (.28 + .72 * beat) * Math.sqrt(k) * (1 - j * .13);
        if (beat * k < .12 || R() < .06) { s.last[j] = -1; continue; }
        const b = a + Math.sin(s.t * (5 + j * 1.7) + j * 2) * .16 + Math.sin(s.t * 23 + j) * .04 + (j ? (j % 2 ? 1 : -1) * .13 * (j + 1 >> 1) : 0), v = base * push, i = blood.drop(x, y, z + (j - 1) * .03, Math.cos(b) * v + vx * .8, Math.sin(b) * v + vy * .8, Math.sin(s.t * 9 + j) * .6 + (z > 0 ? .4 : -.3), size * (.35 + .55 * beat) * (1 - j * .17) * (.92 + R() * .16));
        if (s.last[j] >= 0 && blood.gen[s.last[j]] === s.gen[j] && (world.float || v < s.v[j] + .04)) blood.tie(i, s.last[j]); s.v[j] = v; // while the beat rises, new blood overtakes the old: joined, the rope would fold
        s.last[j] = i; s.gen[j] = blood.gen[i];
      }
      if (blood.level > 1 && R() < (.25 + beat) * k) blood.spray(x, y, z, a, base * push * 1.05, neck ? 7 : 3, { spread: .34, size: size * .8, strands: 0, back: .3, bvx: vx * .7, bvy: vy * .7 });
      if (R() < .1) blood.drop(x, y, z, vx * .5, vy * .5, 0, .018 + R() * .012);
    }
    wounds.length = n;
  }
  function bodies(sim) {
    if (!blood.level) return;
    for (const f of sim.fighters) {
      const k = tracks[f.index], t = f.parts.torso, still = Math.hypot(t.vx ?? f.vx, t.vy ?? f.vy) < 1.2, low = world.floor(t.x, t.y, 1.25), on = low >= 0;
      if (!f.alive) { k.dead = (k.dead ?? 0) + DT; if (on && still && world.gap < .7 && k.dead < 11 && !world.float) blood.feed(low, t.x + f.dir * .1, DT * .62); }
      else if (on && f.bleeding && !world.float) blood.feed(low, t.x, DT * .05 * f.bleeding * (still ? 2.4 : .5));
      if (f.alive && R() < DT * 2) for (const p in f.parts) if (f.parts[p].state === 'wounded' || f.parts[p].state === 'broken') if (R() < .35) { const q = f.parts[p]; blood.drop(q.x, q.y - .1, .2, (q.vx ?? 0) * .4, 0, .2, .014 + R() * .014); }
      if (on && f.mode === 'crawl' && (f.bleeding || k.feet > 0) && Math.abs(t.x - (k.smear ?? 1e9)) > .09) { blood.onTop(low, t.x, .05 + Math.sin(t.x * 4) * .12, .17, .2 + R() * .16, .62, (R() - .5) * .3); blood.onTop(low, t.x, .3 + R() * .3, .2, .05, .8); world.soak(low, t.x, .2); }
      if (!(Math.abs(t.x - (k.smear ?? 1e9)) <= .09)) k.smear = t.x;
    }
  }

  const ON = {
    shot(e, sim) { const f = sim.fighters[e.by], w = f.weapon; guns.shot(e, w && w.id === e.item ? onWeapon(f, muzzleOf(e.item), w.x, w.y, e.a) : [e.x + Math.cos(e.a) * .4, e.y + Math.sin(e.a) * .4], f.dir, lane(e.by)); },
    hit(e, sim) {
      const f = sim.fighters[e.fighter], z = lane(e.fighter) + (isArm(e.part) ? .28 : .1); tracks[e.fighter].cause = e.kind; if (e.by >= 0 && ['blade', 'blunt', 'saw'].includes(e.kind) && tracks[e.by]?.f?.weapon) { const k = tracks[e.by]; k.gore = Math.min(.85, (k.gore ?? 0) + (e.kind === 'saw' ? .05 : .22)); }
      if (!blood.level) { puffs(e.x, e.y, e.a, 3 + e.dmg * .12); if (e.kind === 'blunt') HIT.blunt(e, z); return; } HIT[e.kind]?.(e, z, f);
    },
    break(e) { bits.splinters(e.x, e.y - .1, UP, 9); if (blood.level) { blood.spray(e.x, e.y - .1, .25, UP, 4.5, 26, { spread: 1.1, size: .045, strands: 4 }); blood.mist(e.x, e.y, .2, UP, .4, .6); } guns.star(e.x, e.y - .1, .5, .42, 7, [1, .96, .85], 2.2, .07); fx.shake(.1); },
    sever(e, sim) {
      const f = sim.fighters[e.fighter], head = e.part === 'head', blast = tracks[e.fighter].cause === 'blast', [x, y, a, vx, vy, z] = stumpAt(f, e.part, false); if (!blood.level) { puffs(x, y, e.a, 12); fx.shake(.2); return; }
      blood.spray(x, y, z, e.a, blast ? 11 : 8.5, 95, { spread: .42, size: .075, back: .42, strands: 15 }); blood.spray(x, y, z, a, 6.5, 42, { spread: .6, size: .06, strands: 7, bvx: vx * .5, bvy: vy * .5 }); blood.mist(x, y, z, e.a, .8, 1.6); bits.meat(x, y, e.a, 6.5, head ? 9 : 6, 1, .9); fx.shake(head ? .3 : .22);
      wounds.push({ f: e.fighter, part: e.part, t: 0, life: head ? 6 : 12, loose: false, last: [-1, -1, -1, -1], gen: [0, 0, 0, 0], v: [0, 0, 0, 0] }, { f: e.fighter, part: e.part, t: 0, life: 2.6, loose: true, last: [-1], gen: [0], v: [0] });
    },
    death(e, sim) {
      const f = sim.fighters[e.fighter], x = e.x ?? f.x, y = e.y ?? f.y; tracks[e.fighter].dead = 0; if (!blood.level) { puffs(x, y + .3, UP, 14); return; }
      if (e.cause === 'blast') { blood.spray(x, y + .3, .1, UP, 10, 150, { spread: 2, size: .08, back: .35, strands: 20 }); bits.meat(x, y + .3, UP, 10, 20, 5, 2.2); blood.mist(x, y + .3, .2, UP, 1.2, 3); fx.shake(.25); }
      else if (e.cause === 'saw') { blood.spray(x, y, 0, UP, 12, 170, { spread: .55, size: .08, back: .4, strands: 22 }); bits.meat(x, y, UP, 11, 22, 6, .8); blood.mist(x, y, .2, UP, 1.1, 3); for (const h of world.def.hazards) if (Math.hypot(h.x - x, h.y - y) < h.r + 1.2) stain(h, x, y, 34); fx.shake(.4); }
      else if (e.cause === 'pit') { if (!world.float && y < 0) { blood.spray(x, y + .4, .3, UP, 15, 130, { spread: .28, size: .08, strands: 18 }); bits.meat(x, y + .4, UP, 14, 10, 4, .4); fx.shake(.3); } }
      else { blood.spray(x, y + .4, .2, UP, 5, 40, { spread: 1.4, size: .055, strands: 5 }); }
    },
    blast(e) { guns.blast(e.x, e.y, e.r, e.item); },
    spark(e) { guns.impact(e.x, e.y, e.a); },
    block(e) { const a = (e.a ?? 0) + Math.PI; guns.star(e.x, e.y, .6, .5, 7, [.8, .94, 1], 2.6, .07); guns.ring(e.x, e.y, .5, .1, .5, [.7, .9, 1], .7, .14, .09); fx.flash(e.x, e.y, 0xcfeaff, 7, .09); fx.shake(.08); for (let i = 0; i < 12; i++) { const b = a + (R() - .5) * 2, v = 4 + R() * 8; sparks.spark(e.x, e.y, .4, Math.cos(b) * v, Math.sin(b) * v, .15 + R() * .3, 2.6, 2.4, 1.9, .012, .8, 1.5); }
      if (e.broken) { for (let i = 0; i < 46; i++) { const b = R() * 6.28, v = 2 + R() * 7, s = .035 + R() * .08; bits.add('glass', e.x + (R() - .5) * .3, e.y + (R() - .5) * 1, .2 + (R() - .5) * .6, Math.cos(b) * v - Math.cos(a) * 3, Math.sin(b) * v + 2, (R() - .3) * 4, s, s * 1.4, s); } bits.rubble(e.x, e.y, a, 4, 6, 8, [.03, .03, .035], .07); guns.star(e.x, e.y, .6, 1.1, 11, [.85, .96, 1], 2.4, .1); fx.shake(.25); } },
    land(e) { items.landed(e.uid); },
    step(e, sim) {
      const f = sim.fighters[e.fighter]; if (!f) return; const k = tracks[e.fighter], x = e.x ?? f.x, i = world.floor(x, (e.y ?? f.y) + .1, 1.3); if (i < 0) return; const mat = world.mats[i];
      if (mat === 'snow') guns.dust(x, world.T[i], 2, 1.1, .2, i); else if (R() < .4) guns.dust(x, world.T[i], 1, .8, .14, i);
      if (!blood.level) return; if (world.wetness(i, x) > 1.1) { if (!k.feet) blood.spray(x, world.T[i] + .04, .2, UP, 2, 6, { spread: 1, size: .03, strands: 0, back: 0 }); k.feet = 9; } else if (k.feet > 0) { k.side = !k.side; blood.print(i, x, k.side ? .28 : -.02, f.dir, .55 + k.feet * .09); k.feet--; }
    },
    jump(e, sim) { const f = sim.fighters[e.fighter]; guns.dust(e.x ?? f.x, (e.y ?? f.y - .9) + .05, 4, 1.8, .2); },
    thud(e, sim) { const f = sim.fighters[e.fighter], v = e.v ?? 6, x = e.x ?? f.x, i = world.floor(x, (e.y ?? f.y) + .1, 1.6); if (i < 0) return; guns.dust(x, world.T[i], Math.min(14, 2 + v), Math.min(5, v * .3), .24, i); if (v > 12) fx.shake(.06); if (!f.alive && v > 4 && blood.level) { blood.spray(x, world.T[i] + .08, .1, UP, 3.5, 16, { spread: 1.3, size: .045, strands: 2 }); blood.feed(i, x, .08); } },
    kick(e, sim) { const f = sim.fighters[e.by], x = f.x + Math.cos(e.a) * .7, y = f.y + Math.sin(e.a) * .5; guns.show(.14, (t, q) => { const r = .35 + t * .35; q.put(K.ring, x, y, .3, r * .45, r, e.a, .9, .9, .85, (1 - t) * .5, .5); }); },
    heal(e, sim) { const f = sim.fighters[e.fighter], c = CLASS_RGB.utility; guns.glow(e.x, e.y + .3, .4, 1.3, c, .7, .35); guns.ring(e.x, e.y + .3, .4, .2, 1, c, 1.1, .35, .3); for (let i = 0; i < 9; i++) { const ox = (R() - .5) * .9, s = .06 + R() * .06, v = .8 + R() * 1.1, d = R() * .3; guns.show(.8, (t, q) => q.put(K.cross, f.x + ox, f.y - .4 + (t * v + ox * .2), .5, s, s, 0, c[0] * 1.6, c[1] * 1.6, c[2] * 1.6, Math.sin(t * 3.14), .5), d); } for (let i = wounds.length - 1; i >= 0; i--) if (wounds[i].f === e.fighter && !wounds[i].loose && (e.id === 'patch' || wounds[i].part === e.part)) wounds.splice(i, 1); },
    trap(e) { if (e.set) { guns.dust(e.x, e.y, 4, 1.4, .18); return; } guns.star(e.x, e.y + .2, .5, .6, 8, [1, .95, .8], 2.4, .06); for (let i = 0; i < 12; i++) { const a = R() * 3.14, v = 3 + R() * 6; sparks.spark(e.x + (R() - .5) * .4, e.y + .2, .3, Math.cos(a) * v, Math.sin(a) * v, .2 + R() * .25, 3, 2.2, 1.1, .012); } guns.dust(e.x, e.y, 8, 3, .24); fx.shake(.14); },
    empty(e) { for (let i = 0; i < 3; i++) sparks.puff(e.x, e.y + .1, .3, (R() - .5), .6, .05, .2, .4, .8, .8, .8, .35); },
    throw(e) { const c = Math.cos(e.a ?? 0), s = Math.sin(e.a ?? 0); for (let i = 0; i < 3; i++) sparks.puff(e.x, e.y, .1, c * (2 + i), s * (2 + i), .06, .22, .25, .9, .9, .9, .22, { drag: 6 }); },
  };

  /** Per-frame look of a held model: running chain, heat, blood on the blade, cracks in the shield, engine shake. */
  fx.dress = (g, f, k = tracks[f.index]) => {
    const u = g.userData, id = u.id; if (id === 'chainsaw') { k.chain = ((k.chain ?? 0) + (k.run ?? .1) * .9 * (k.spent ?? 0)) % 1; const j = (.004 + .013 * (k.run ?? 0)); g.position.x += (R() - .5) * j; g.position.y += (R() - .5) * j; }
    u.set({ gore: (k.gore ?? 0) * (blood.level ? 1 : 0), chain: (k.chain ?? 0) * PITCH, heat: id === 'railgun' ? .55 + (f.weapon?.charge ?? 0) * 2.6 : 1, crack: id === 'shield' && f.utility?.max ? 1 - f.utility.left / f.utility.max : 0 });
  };

  // ---- one picture
  fx.frame = (dt, alpha = 1, camera) => {
    const t0 = performance.now(), to = Math.max(0, steps + alpha - 1), spent = Math.min(3, Math.max(0, to - shown)); shown = to; now = to * DT; for (const k of tracks) k.spent = spent; advance(to);
    quads.begin(now); guns.drawScorch(); items.draw(alpha, now); if (fx.drawHeld) items.drawHeld(tracks, alpha); sparks.drawPuffs();
    for (const k of tracks) { const f = k.f; if (!f || !f.alive) continue;
      if (f.weapon?.charge > 0) { const a = turn(k.pwa, k.wa, alpha), m = onWeapon(f, muzzleOf('railgun'), lerp(k.pwx, k.wx, alpha), lerp(k.pwy, k.wy, alpha), a); guns.charging(f.weapon.charge, m[0], m[1], a, lane(f.index)); }
      if (f.jetting) for (const s of [-1, 1]) { const [x, y, a] = nozzle(f, s), L = .32 + R() * .1; quads.put(K.flame, x + Math.cos(a) * L, y + Math.sin(a) * L, lane(f.index) + .02 + s * .1, L, .13, a, 3, 1.75, .6, 1, .7, 1, s); quads.put(K.soft, x + Math.cos(a) * .2, y + Math.sin(a) * .2, lane(f.index) - .05, .5, .5, 0, 1.5, .8, .3, .35); } }
    guns.draw(); sparks.drawSparks(); quads.end(); guns.trails.draw(now); blood.draw();
    const s = fx.stats; s.ms = performance.now() - t0; s.drops = blood.live; s.quads = quads.n;
  };
  fx.free = () => { fx.group.removeFromParent(); fx.group.traverse(o => { o.geometry?.dispose(); o.material?.dispose?.(); }); };
  fx.load(world.id); return fx;
}
