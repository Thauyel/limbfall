// node tests/bodies.test.mjs
import assert from 'node:assert/strict';
import { ARENAS } from '../src/sim/arenas.js';
import { DT, ITEMS, MOVE, PARTS, makeRng } from '../src/sim/config.js';
import { createBody } from '../src/sim/body.js';
import { createPhysics } from '../src/sim/physics.js';

const plat = (x, top, w, h, oneWay = false) => ({ x, top, w, h, oneWay });
const field = (...plats) => ({ gravity: -22, friction: 1, plats: [plat(0, 0, 400, 2), ...plats], hazards: [], movers: [], kill: { x0: -300, x1: 300, y0: -9, y1: 90 }, view: { x0: -9, x1: 300, y0: 0, y1: 60 } });
/** One physics world with fighters. go(steps, input) runs it; input is a value or a function of (step, body). */
function stage(arena, spots) {
  const phys = createPhysics(arena), sim = { events: [], fighters: spots.map(() => ({})) }, bodies = spots.map(([x, y], i) => createBody(phys, i, x, y)), log = [];
  const go = (n, input = {}) => { for (let k = 0; k < n; k++) { sim.events.length = 0; bodies.forEach(b => b.drive(typeof input === 'function' ? input(k, b) : input, sim)); phys.step(); bodies.forEach((b, i) => b.read(sim.fighters[i])); log.push(...sim.events.map(e => e.t)); } };
  return { phys, sim, bodies, b: bodies[0], f: sim.fighters[0], go, log };
}
const turnOf = a => Math.abs(Math.atan2(Math.sin(a), Math.cos(a)));
const REACH = { head: ['torso', .6], armR1: ['torso', .5], armL1: ['torso', .5], legR1: ['torso', 0], legL1: ['torso', 0], armR2: ['armR1', -.31], armL2: ['armL1', -.31], legR2: ['legR1', -.38], legL2: ['legL1', -.38] };
/** Worst gap between attached parts and worst angle off the pose. */
function shape(b, f) {
  let gap = 0, off = 0;
  for (const p of PARTS) if (!b.gone.has(p)) { if (!b.dead) off = Math.max(off, turnOf(f.parts[p].a - b.targets[p] * b.dir)); const [q, l] = REACH[p] ?? []; if (q) { const o = f.parts[q]; gap = Math.max(gap, Math.hypot(o.x - Math.sin(o.a) * l - f.parts[p].x, o.y + Math.cos(o.a) * l - f.parts[p].y)); } }
  return { gap, off };
}
const sane = (f, where, limit = 70) => { for (const p of PARTS) { const q = f.parts[p]; for (const k of ['x', 'y', 'a', 'vx', 'vy']) assert.ok(Number.isFinite(q[k]), `${where}: ${p}.${k} is ${q[k]}`); assert.ok(Math.hypot(q.vx, q.vy) < limit, `${where}: ${p} flies off at ${Math.hypot(q.vx, q.vy).toFixed(0)}`); } };

const tests = {
  'control: speed, jump height, short hop, coyote time, buffer, wall kick'() {
    let s = stage(field(), [[0, 0]]); s.go(30); let n = 0; while (s.b.vx < MOVE.run - .01) { s.go(1, { move: 1 }); n++; } assert.ok(n * DT <= .11, `full speed took ${n * DT}`);
    const start = n * DT; n = 0; while (s.b.vx > .01) { s.go(1); n++; } assert.ok(n * DT <= .11, `stopping took ${n * DT}`);
    const height = (arena, hold, setup) => { const t = stage(arena, [[0, 0]]); setup?.(t.b); t.go(30); let top = 0; t.go(200, (k, b) => { top = Math.max(top, b.fy); return { jump: k < hold }; }); return top; };
    const full = height(field(), 60), tap = height(field(), 3), hop = height(field(), 60, b => b.sever('legL1')), orbit = height({ ...field(), gravity: ARENAS.orbit.gravity, takeoff: ARENAS.orbit.takeoff }, 200);
    assert.ok(Math.abs(full - MOVE.jump) < .03 && Math.abs(hop - MOVE.hopJump) < .03 && Math.abs(orbit - 5) < .06 && tap < 1.6, `jumps ${full} ${hop} ${orbit} ${tap}`);
    const ledge = { ...field(), plats: [plat(0, 0, 10, 1)] };
    for (const [late, works] of [[5, true], [8, false]]) { s = stage(ledge, [[4, 0]]); s.go(10); while (s.b.onGround) s.go(1, { move: 1 }); s.go(late - 1, { move: 1 }); s.go(1, { move: 1, jump: true }); assert.equal(s.b.vy > 5, works, `coyote after ${late} steps`); }
    s = stage(field(), [[0, 3]]); while (s.b.fy > .5) s.go(1); s.go(1, { jump: true }); s.go(8, { jump: true }); assert.ok(s.b.vy > 5, 'a jump pressed just before landing counts');
    s = stage(field(plat(3, 9, 1, 9)), [[2, 0]]); s.go(20, { move: 1 }); s.go(20, { move: 1, jump: true }); s.go(1, { move: 1 }); s.go(1, { move: 1, jump: true }); assert.ok(s.b.vx < -6 && s.b.vy > 5, 'wall kick');
    return `full speed in ${start.toFixed(2)} s, jump ${full.toFixed(2)}, hop ${hop.toFixed(2)}, tap ${tap.toFixed(2)}, orbit ${orbit.toFixed(2)}`;
  },

  'the 24 shoves'() {
    const hits = []; for (const [p, list] of [['torso', [35, 70, 140, 210, 300, 426]], ['head', [30, 60]], ['armR2', [40]], ['legR2', [90, 150]], ['legL1', [90]]]) for (const h of list) hits.push([p, h], [p, -h]);
    assert.equal(hits.length, 24); let ok = 0, slowest = 0, gap = 0, high = 0;
    for (const [p, h] of hits) {
      const s = stage(field(), [[0, 0]]); s.go(120); s.b.parts[p].applyImpulse({ x: h, y: 0 }, true); s.b.push(h / 40, 0, p); s.b.stagger(.3); let back = null;
      for (let k = 0; k < 300; k++) { s.go(1); const w = shape(s.b, s.f), up = w.off < .3 && s.f.y > .78 && Math.abs(s.f.vx) < .1; if (!up) back = null; else back ??= k * DT; gap = Math.max(gap, w.gap); high = Math.max(high, s.f.y); }
      if (back !== null) { ok++; slowest = Math.max(slowest, back); } sane(s.f, `${p} ${h}`);
    }
    assert.equal(ok, 24); assert.ok(gap < .3 && high < 1.5, `gap ${gap} height ${high}`); return `${ok} of 24, slowest recovery ${slowest.toFixed(2)} s, worst joint gap ${gap.toFixed(3)}, highest hip ${high.toFixed(2)}`;
  },

  'every platform can be reached, whole and on one leg'() {
    const out = [];
    for (const id in ARENAS) for (const lame of [false, true]) {
      const A = ARENAS[id], open = A.plats.map((p, i) => i).filter(i => { const p = A.plats[i]; return p.top < A.view.y1 && !A.plats.some(q => q !== p && !q.oneWay && q.top > p.top && q.top - p.top < .3 && Math.abs(q.x - p.x) < p.w / 2); });
      const burnt = b => A.hazards.some(h => Math.hypot(Math.max(Math.abs(b.fx - h.x) - .3, 0), Math.max(b.fy - h.y, h.y - b.fy - 1.9, 0)) < h.r);
      const attempt = (from, to) => {
        const p = A.plats[from], q = A.plats[to], dir = q.x > p.x ? 1 : -1, half = p.w / 2 - .3, starts = [half, half * .4, 0, -half * .5, -half].map(o => p.x + o * dir).concat(q.x - dir * (q.w / 2 + .6), q.x).filter(x => Math.abs(x - p.x) < p.w / 2);
        for (const x of starts) for (const [run, hold, down] of [[0, 99], [6, 99], [0, 12], [99, 99], [0, 0, true]]) {
          const s = stage(A, [[x, p.top]]); if (lame) s.b.sever('legR1'); s.go(3); if (s.b.on !== from) { s.phys.free(); continue; } let air = 0, done = null;
          for (let k = 0; k < 330 && done === null; k++) {
            const goal = q.id ? s.phys.plats[to].x : Math.max(q.x - q.w / 2 + .5, Math.min(q.x + q.w / 2 - .5, s.b.fx)), jump = !down && (k >= run || Math.abs(s.b.fx + dir * .4 - p.x) > p.w / 2) && air < hold; if (!s.b.onGround || air) air++;
            s.go(1, { move: air || k < run ? Math.max(-1, Math.min(1, (goal - s.b.fx) * 2)) || (k < run ? dir : 0) : 0, jump, down: !!down && k < 9 });
            if (s.b.on === to) done = true; else if (burnt(s.b) || s.b.fy < A.kill.y0 || (air > 5 && s.b.onGround && s.b.on !== from)) done = false;
          }
          s.phys.free(); if (done) return true;
        }
        return false;
      };
      const seen = new Set([open[0]]); for (const from of seen) for (const to of open) if (!seen.has(to) && attempt(from, to)) seen.add(to);
      const lost = open.filter(i => !seen.has(i)).map(i => `${i} at ${A.plats[i].x}, ${A.plats[i].top}`); assert.deepEqual(lost, [], `${id}${lame ? ' on one leg' : ''}`); out.push(`${id}${lame ? ' lame' : ''} ${seen.size}`);
    }
    return out.join(', ');
  },

  'low steps, both ways, whole, hopping and crawling'() {
    const found = [];
    for (const id in ARENAS) ARENAS[id].plats.forEach((hi, h) => ARENAS[id].plats.forEach((lo, l) => { for (const out of [1, -1]) {
      const edge = hi.x + out * hi.w / 2, rise = hi.top - lo.top; if (rise <= 0 || rise > .3 || Math.abs(edge + out * .1 - lo.x) > lo.w / 2) continue; found.push(id);
      for (const cut of [[], ['legR1'], ['legR1', 'legL2']]) for (const up of [true, false]) {
        const s = stage(id, [[up ? edge + out * .38 : edge - out * .8, up ? lo.top : hi.top]]), where = `${id} ${edge.toFixed(1)} ${s.b.mode} ${up ? 'up' : 'down'}`; for (const p of cut) s.b.sever(p); s.go(3); assert.equal(s.b.on, up ? l : h, where);
        let n = 0, last = s.b.fx, still = 0, air = 0; while (s.b.on !== (up ? h : l) || (up && (edge - s.b.fx) * out < 1)) { s.go(1, { move: up ? -out : out }); assert.ok(++n < 90, `stuck at ${s.b.fx.toFixed(2)}: ${where}`); if (n > 5 && Math.abs(s.b.fx - last) < .01) still++; last = s.b.fx; if (!s.b.onGround) air++; }
        assert.ok(!still && !air, `halts or hops: ${where}`); assert.ok(Math.abs(s.b.fy - (up ? hi : lo).top) < 1e-6); s.phys.free();
      }
    } }));
    assert.ok(found.length); return `${found.length} edges, all in ${[...new Set(found)]}`;
  },

  'thin platforms: up through, stand, drop, and nothing falls through by itself'() {
    const A = field(plat(0, 3, 4, .24, true));
    let s = stage(A, [[0, 0]]); s.go(20); s.go(70, { jump: true }); assert.equal(s.b.on, 1); s.go(60); assert.equal(s.b.on, 1, 'stays');
    s.go(4, { down: true }); assert.equal(s.b.on, -1); s.go(60); assert.equal(s.b.on, 0, 'dropped to the floor');
    for (const v of [5, 15, 24]) { s = stage(A, [[0, 12]]); s.b.vy = -v; s.go(100); assert.equal(s.b.on, 1, `landed at ${v}`); }
    for (const v of [4, 15, 30, 45]) for (const w of [.16, .6]) { const p = createPhysics(field(plat(0, 3, 60, .24, true))), o = p.box({ x: .3, y: 6, w, h: .16, a: v, vy: -v, spin: 5 }); for (let k = 0; k < 200; k++) p.step(); assert.ok(o.y > 3 && o.y < 3.5, `box ${w} falling at ${v} rests at ${o.y}`); assert.ok(o.touching()); p.free(); }
    { const p = createPhysics(A), o = p.box({ x: 0, y: 1, vy: 13 }); let top = 0; for (let k = 0; k < 200; k++) { p.step(); top = Math.max(top, o.y); } assert.ok(top > 4 && o.y > 3 && o.y < 3.5, `a box thrown up from below lands on top: ${top} ${o.y}`); p.free(); }
    s = stage(A, [[0, 3]]); s.go(20); s.b.die(); s.go(200); assert.ok(PARTS.filter(p => Math.abs(s.f.parts[p].x) < 2).every(p => s.f.parts[p].y > 2.9), 'a corpse stays on its platform');
    s = stage(A, [[0, 0]]); s.go(10); s.go(18, { jump: true }); s.b.die(); s.go(200); const ys = PARTS.map(p => s.f.parts[p].y); assert.ok(Math.max(...ys) < 2.7 || Math.min(...ys) > 2.9, `a corpse never hangs half through: ${ys.map(y => y.toFixed(1))}`);
  },

  'severing, breaking and mending in random orders'() {
    let ops = 0, fastest = 0;
    for (let seed = 1; seed <= 60; seed++) {
      const rng = makeRng(seed), arena = rng.pick(Object.keys(ARENAS)), s = stage(arena, ARENAS[arena].spawns), what = [];
      for (let k = 0; k < 40; k++) {
        const b = rng.pick(s.bodies), p = rng.pick(PARTS), op = rng.pick(['sever', 'sever', 'sever', 'limp', 'mend', 'attach', 'pin', 'push', 'place', 'fling', 'die', 'act', 'hold']); if (op === 'die' && rng() < .7) continue; what.push(op + ' ' + p); ops++;
        ({ sever: () => b.sever(p, rng() < .5 ? rng.range(-3, 3) : undefined), limp: () => b.limp(p), mend: () => b.limp(p, false), attach: () => b.attach(p), pin: () => b.pin(p, 1), push: () => b.push(rng.range(-16, 16), rng.range(-4, 12), p), place: () => b.place(p, b.fx, b.fy + 1, 1), fling: () => b.fling(p, 9, 5, 9), die: () => b.die(), act: () => b.act(rng.pick(['swing', 'kick', 'headbutt', 'throw', 'recoil']), .4), hold: () => b.hold(rng.pick([null, ...Object.values(ITEMS)])) })[op]();
        const aim = rng.range(-12, 12), move = rng.range(-1, 1), jump = rng() < .4; s.go(12, { move, jump, down: rng() < .2, aimX: aim, aimY: 3 });
        s.sim.fighters.forEach((f, i) => { const { kill } = s.phys.arena, out = f.x < kill.x0 || f.x > kill.x1 || f.y < kill.y0; sane(f, `seed ${seed} after ${what.slice(-4)}`, out ? 999 : 70); if (!out) assert.ok(shape(s.bodies[i], f).gap < .75, `seed ${seed} torn at a joint (${shape(s.bodies[i], f).gap.toFixed(2)}) after ${what.slice(-4)}`); if (!out) for (const q of PARTS) fastest = Math.max(fastest, Math.hypot(f.parts[q].vx, f.parts[q].vy)); });
      }
      s.phys.free();
    }
    let s = stage(field(), [[0, 0]]); s.go(30); s.b.sever('legR2'); s.go(60); const shin = { ...s.f.parts.legR2 }; s.b.sever('legR1'); s.go(120); assert.ok(Math.hypot(s.f.parts.legR2.x - shin.x, s.f.parts.legR2.y - shin.y) < 1, 'the shin stays where it fell'); assert.ok(s.f.parts.legR1.y < .4 && s.f.mode === 'hop');
    s.b.attach('legR2'); s.go(60); assert.equal(s.f.mode, 'run'); assert.ok(shape(s.b, s.f).off < .2 && shape(s.b, s.f).gap < .05, 'both halves are back');
    s.b.limp('legL2'); s.b.sever('legR1'); s.go(2); assert.equal(s.f.mode, 'crawl'); s.go(90, { move: 1 }); assert.ok(s.f.y < .35 && s.b.vx > 1.7);
    return `${ops} operations, fastest part ${fastest.toFixed(0)} units a second`;
  },

  'death keeps the momentum and the body comes to rest'() {
    const s = stage(field(), [[0, 0]]); s.go(40, { move: 1 }); const x = s.f.x; s.b.die(); s.b.die(); s.go(20); assert.ok(s.f.x > x + 1); s.go(400); sane(s.f, 'corpse', 1); assert.ok(PARTS.every(p => s.f.parts[p].y > -.1 && s.f.parts[p].y < 1) && shape(s.b, s.f).gap < .05);
    const w = stage(field(plat(3, 9, .6, 9)), [[2.4, 0]]); w.b.hold(ITEMS.pistol); w.go(60, { aimX: 20, aimY: 1.4 }); for (const id of ['pistol', 'rifle', 'railgun', 'axe', null]) for (const aimY of [9, 1.4, -9]) { w.b.hold(id && ITEMS[id]); w.f.weapon = id && {}; w.go(40, { move: 1, aimX: 20, aimY }); for (const p of ['armR2', 'armL2']) assert.ok(w.f.parts[p].x + Math.sin(w.f.parts[p].a) * .34 < 2.72, `${id ?? 'empty'}: a hand is in the wall`); if (id) assert.ok(w.f.weapon.x + Math.cos(w.f.weapon.a) * { pistol: .36, rifle: .96, railgun: 1.17, axe: 1.2 }[id] < 2.76, `the ${id} is in the wall`); }
    w.b.die(); w.go(200); assert.ok(PARTS.every(p => w.f.parts[p].x < 2.8), 'a corpse ends on its own side of a wall');
  },

  'turning, holding and pinning'() {
    let s = stage(field(), [[0, 0]]); s.b.hold(ITEMS.rifle); const right = { aimX: 50, aimY: 1.4 }, left = { aimX: -50, aimY: 1.4 }; s.go(60, right); let v = 0, off = 0;
    for (let k = 0; k < 40; k++) { s.go(1, k % 8 < 4 ? left : right); for (const p of PARTS) v = Math.max(v, Math.hypot(s.f.parts[p].vx, s.f.parts[p].vy)); off = Math.max(off, shape(s.b, s.f).off); } assert.ok(v < 3 && off < .3, `turning flings limbs: ${v} ${off}`);
    for (const id in ITEMS) for (const aim of [-1.2, -.4, .3, 1.2]) for (const d of [1, -1]) if (ITEMS[id].cls === 'ranged') { s = stage(field(), [[0, 0]]); s.b.hold(ITEMS[id]); const t = { aimX: d * Math.cos(aim) * 9, aimY: 1.35 + Math.sin(aim) * 9 }; s.go(40, t); const m = s.b.muzzle(), miss = Math.abs(Math.cos(m.a) * (t.aimY - m.y) - Math.sin(m.a) * (t.aimX - m.x)); assert.ok(miss < 1e-6 && Math.hypot(m.x, m.y - 1.35) < .75, `${id} misses the crosshair by ${miss}`); s.phys.free(); }
    s = stage(field(), [[0, 0]]); s.b.hold(ITEMS.pistol); s.b.limp('armR1'); s.go(40, right); assert.ok(s.f.parts.armL2.a > 1 && Math.abs(s.f.parts.armR1.a) < .6, 'the left hand takes over');
    s.b.pin('armL2', .5); const x = s.b.fx; s.go(25, { move: 1, jump: true }); assert.ok(s.f.pinned && s.b.fx === x); s.go(20, { move: 1 }); assert.ok(!s.f.pinned && s.b.fx > x + .5);
    s.b.sever('armR1'); s.go(60); s.b.pin('armR1', 9); s.b.attach('armR1'); s.go(60, { move: 1 }); assert.ok(!s.f.pinned && shape(s.b, s.f).gap < .05, 'a nailed limb comes free when it is put back on');
  },

  'without legs: up a ledge with one arm, not without, and gently down again'() {
    const A = field(plat(5, 1, 6, 1), plat(5.5, 2, 4, 1)), crawler = (...cut) => { const s = stage(A, [[0, 0]]); for (const p of ['legR1', 'legL1', ...cut]) s.b.sever(p); return s; };
    let s = crawler('armR1'), n = 0; while (s.b.on !== 2) { s.go(1, { move: 1 }); assert.ok(++n < 400, `stuck at ${s.b.fx}, ${s.b.fy}`); sane(s.f, 'climbing', 40); } assert.equal(s.b.fy, 2);
    let fastest = 0; for (n = 0; s.b.on !== 0; n++) { s.go(1, { move: -1 }); fastest = Math.max(fastest, -s.b.vy); assert.ok(n < 600); } assert.ok(fastest < 3, `dropped at ${fastest}`);
    s = crawler(); s.b.fx = 4; s.b.fy = 2; s.go(5); while (s.b.on !== 1) { s.go(1, { move: -1 }); assert.ok(++n < 900); } s.b.push(0, 12); s.go(6); n = 0; while (!s.b.onGround) { s.go(1); assert.ok(++n < 80, 'floats after a blast'); }
    s = crawler('armR1', 'armL1'); s.go(300, { move: 1 }); assert.equal(s.b.on, 0, 'no arms, no climbing');
    s = stage(field(plat(5, 1.4, 6, 1.4)), [[0, 0]]); s.b.sever('legR1'); s.b.sever('legL1'); s.go(300, { move: 1 }); assert.equal(s.b.on, 0, 'too high');
  },

  'moving scenery'() {
    let s = stage('roofs', [[.5, 2.7]]); s.go(5); const o = s.b.fx - s.phys.movers.crane.x; let low = 9, high = -9; for (let k = 0; k < 600; k++) { s.go(1); low = Math.min(low, s.b.fx); high = Math.max(high, s.b.fx); assert.equal(s.b.on, 2); } assert.ok(high - low > 1.3 && Math.abs(s.b.fx - s.phys.movers.crane.x - o) < .05, 'the crane carries its rider');
    const box = s.phys.box({ x: 1, y: 3.2 }); s.go(300); assert.ok(Math.abs(box.y - s.phys.topAt(s.phys.plats[2], box.x) - .08) < .05, 'and items');
    s = stage('train', ARENAS.train.spawns); const on = [], warn = []; for (let k = 0; k < 23 / DT; k++) { s.go(1); const m = s.phys.movers.signal; if (m.active) on.push(m.x); if (m.warn) warn.push(s.phys.time); }
    assert.ok(Math.abs(warn[0] - 10.5) < .05 && on[0] > 17 && Math.min(...on) < -17, `signal ${warn[0]} ${on[0]} ${Math.min(...on)}`); assert.ok(Math.abs(on.length * DT - 36 / 26) < .05, 'one sweep');
    const p = createPhysics('orbit'), b = p.box({ x: 0, y: 9, gravity: 0 }); for (let k = 0; k < 240; k++) p.step(); assert.ok(b.x > 3, 'the hull pulls'); p.free();
  },

  'rays and nearby parts'() {
    const s = stage(field(plat(8, 4, 1, 4)), [[0, 0], [4, 0]]); s.go(30); let r = s.phys.ray(0, 1.1, 0, 30, 0); assert.ok(r[0].fighter === 1 && r.at(-1).solid && r.every((h, i) => !i || h.dist >= r[i - 1].dist)); assert.equal(new Set(r.map(h => h.part ?? 'wall')).size, r.length);
    assert.equal(s.phys.near(4, 1.6, .2)[0].part, 'head'); s.bodies[1].die(); s.go(60); assert.ok(s.phys.ray(0, .15, 0, 30, 0).every(h => h.solid)); assert.ok(s.phys.ray(0, .15, 0, 30, 0, true).some(h => h.loose)); const x = s.sim.fighters[1].x; s.phys.burst(x - 1, .2, 3, 14); s.go(30); assert.ok(s.sim.fighters[1].x > x + .5);
  },

  'same input, same state after 3,000 steps'() {
    const play = () => {
      const rng = makeRng(5), s = stage('roofs', ARENAS.roofs.spawns), keys = s.bodies.map(() => ({}));
      for (let k = 0; k < 3000; k++) {
        if (k % 20 === 0) for (const i in keys) keys[i] = { move: rng.range(-1, 1), jump: rng() < .4, down: rng() < .1, aimX: rng.range(-9, 9), aimY: 3 };
        if (k % 90 === 0) { const b = rng.pick(s.bodies); b.push(rng.range(-6, 6), 3, rng.pick(PARTS)); if (k > 900) b.sever(rng.pick(PARTS)); b.act('swing'); } if (k === 2400) s.bodies[1].die(); s.go(1, (_, b) => keys[b.index]);
      }
      const out = JSON.stringify(s.sim.fighters); s.phys.free(); return out;
    };
    assert.equal(play(), play());
  },

  'four fighters and 24 loose parts stay sane; how long a step takes is only reported'() {
    const s = stage('sawmill', [...ARENAS.sawmill.spawns, [-6, 0], [5, 0], [8, 3]]); for (const b of s.bodies.slice(4)) { for (const p of ['armR2', 'armR1', 'armL2', 'armL1', 'legR2', 'legR1', 'legL2', 'legL1']) b.sever(p); b.die(); }
    const time = [];
    for (let k = 0; k < 1500; k++) { if (k % 60 === 0) s.phys.burst(-6 + k % 7 * 2, 0, 9, 7); const t = performance.now(); s.go(1, (_, b) => ({ move: Math.sin(k / 40 + b.index), jump: k % 50 < 20, aimX: Math.sin(k / 90) * 9, aimY: 2 })); if (k > 200) time.push(performance.now() - t); }
    s.sim.fighters.forEach((f, i) => sane(f, `fighter ${i}`)); time.sort((a, b) => a - b); const at = q => time[time.length * q | 0]; return `median ${at(.5).toFixed(2)} ms, 95% ${at(.95).toFixed(2)} ms, worst ${time.at(-1).toFixed(2)} ms`;
  },
};

let failed = 0; const only = process.argv[2];
for (const [name, run] of Object.entries(tests)) if (!only || name.includes(only)) { const t = performance.now(); try { const r = run(); console.log(`ok    ${name}${r ? `: ${r}` : ''} (${((performance.now() - t) / 1000).toFixed(1)} s)`); } catch (e) { failed++; console.log(`FAIL  ${name}\n      ${e.stack.split('\n').slice(0, 5).join('\n      ')}`); } }
process.exit(failed ? 1 : 0);
