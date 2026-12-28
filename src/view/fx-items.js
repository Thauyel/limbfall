// Items falling, lying and flying; traps; nails, rockets, grenades and hooks; and, when asked, the things fighters hold.
import * as THREE from 'three';
import { makeItem, ITEMS, PROPS, CLASS, PITCH } from '../items.js';
import { DROPS, ITEMS as RULES } from '../sim/config.js';
import { K } from './fx-quads.js';

const SHAPE = { ranged: K.circle, melee: K.diamond, utility: K.cross }, YAW = { shield: 1.1, trap: .5, grenade: .5, patch: .4 }, TILT = { ranged: .16, melee: .3, utility: 0 }, FALL = 1.4, REST = 1.2, SIDE = { jetpack: 1.5708 };
const lin = Object.fromEntries(Object.entries(CLASS).map(([k, h]) => { const c = new THREE.Color(h); return [k, [c.r, c.g, c.b]]; }));
const lerp = (a, b, t) => a + (b - a) * t, turn = (a, b, t) => { const d = b - a; return a + Math.atan2(Math.sin(d), Math.cos(d)) * t; }, clamp = (v, a = 0, b = 1) => v < a ? a : v > b ? b : v;
export { lin as CLASS_RGB };

export class Items {
  constructor(fx) {
    Object.assign(this, { fx, w: fx.world, q: fx.quads, s: fx.sparks, guns: fx.guns }); this.root = new THREE.Group(); this.pool = {}; this.live = new Map(); this.traps = new Map(); this.shots = new Map(); this.held = [0, 1, 2, 3].map(() => ({ weapon: null, utility: null })); this.blood = new Map(); this.size = {};
    for (const id of Object.keys(ITEMS)) this.pool[id] = [1, 2, 3].map(() => this.make(id)); for (const [id, n] of [['rocketShot', 5], ['hook', 4], ['nail', 1]]) this.pool[id] = Array.from({ length: n }, () => this.make(id));
    const nail = this.pool.nail[0].children[0]; this.nails = new THREE.InstancedMesh(nail.geometry, nail.material, 60); this.nails.instanceMatrix.setUsage(THREE.DynamicDrawUsage); this.nails.frustumCulled = false; this.nails.count = 0; this.root.add(this.nails); this.o = new THREE.Object3D();
  }
  make(id) {
    const g = makeItem(id, { line: true }); g.rotation.order = 'ZYX'; g.visible = false; this.root.add(g);
    this.size[id] ??= (() => { const b = new THREE.Box3().setFromObject(g); return { x: (b.min.x + b.max.x) / 2, low: -b.min.y, high: b.max.y, y: (b.min.y + b.max.y) / 2, long: b.max.x - b.min.x }; })(); return g;
  }
  take(id) { const g = this.pool[id].pop() ?? this.make(id); g.visible = true; g.scale.setScalar(1); g.userData.set({ gore: 0, heat: 1, chain: 0, crack: 0 }); return g; }
  give(g) { g.visible = false; this.pool[g.userData.id].push(g); }
  clear() {
    for (const m of [this.live, this.shots, this.traps]) { for (const e of m.values()) if (e.g) this.give(e.g); m.clear(); }
    for (const h of this.held) for (const k of ['weapon', 'utility']) if (h[k]) { this.give(h[k]); h[k] = null; } this.nails.count = 0; this.blood.clear();
  }
  sync(map, list, add, gone) { for (const e of map.values()) e.seen = false; for (const s of list) { let e = map.get(s.uid); if (!e) map.set(s.uid, e = add(s)); e.seen = true; e.px = e.x; e.py = e.y; e.pa = e.a; e.x = s.x; e.y = s.y; e.a = s.a ?? 0; e.s = s; e.t += 1 / 60; } for (const [uid, e] of map) if (!e.seen) { gone(e); if (e.g) this.give(e.g); map.delete(uid); } }

  step(sim) {
    const fresh = s => ({ x: s.x, y: s.y, a: s.a ?? 0, t: 0, rest: 0, land: 9, vy: 0, g: null });
    this.sync(this.live, sim.items, s => ({ ...fresh(s), cls: ITEMS[s.id]?.[0] ?? RULES[s.id]?.cls ?? 'melee', g: s.id === 'limb' ? null : this.take(s.id), warn: DROPS.warn, seed: this.w.rnd() * 6 }), e => { if (e.s.ttl <= .1 && !e.taken) this.s.puff(e.x, e.y + .2, .2, 0, .4, .2, .6, .5, 1, 1, 1, .4); });
    for (const e of this.live.values()) { const s = e.s; if (s.state === 'warned') continue; e.land += 1 / 60; e.warn = -1; const slow = s.state === 'resting' && !s.grip && Math.hypot(e.x - e.px, e.y - e.py) < .012; e.rest = clamp(e.rest + (slow ? 1 : -4) / 24); }
    this.sync(this.shots, sim.shots, s => ({ ...fresh(s), g: s.kind === 'nail' ? null : this.take({ rocket: 'rocketShot', hook: 'hook', grenade: 'grenade' }[s.kind]) }), () => {});
    this.sync(this.traps, sim.traps, s => ({ ...fresh(s), g: this.take('trap'), shut: 0 }), e => this.s.puff(e.x, e.y + .15, .2, 0, .3, .2, .5, .45, 1, 1, 1, .35));
    for (const e of this.traps.values()) if (!e.s.open) e.shut += 1 / 60;
    if (this.fx.drawHeld) for (const f of sim.fighters) { const h = this.held[f.index]; for (const k of ['weapon', 'utility']) { const want = f.alive && f[k] && f[k].id !== 'limb' ? f[k].id : null, has = h[k]?.userData.id ?? null; if (want !== has) { if (h[k]) this.give(h[k]); h[k] = want ? this.take(want) : null; } } }
  }
  landed(uid) { const e = this.live.get(uid); if (!e) return; e.land = 0; const c = lin[e.cls], y = e.s.landY; this.guns.dust(e.x, y, 12, 4.2, .34); this.guns.show(.4, (t, q) => { const r = .3 + 1.5 * (1 - (1 - t) ** 3); q.flat(K.ring, e.x, y + .03, 0, r, r * .8, c[0] * 1.5, c[1] * 1.5, c[2] * 1.5, (1 - t) * .8, .4); }); this.guns.show(.28, (t, q) => this.shaft(e.x, y, c, (1 - t) ** 2, 1 - t * .7)); this.fx.shake(.05); this.fx.flash(e.x, y + .5, CLASS[e.cls], 6, .16); }
  taken(uid) {
    const e = this.live.get(uid); if (!e) return; e.taken = true; const c = lin[e.cls], x = e.x, y = e.y + .45, R = this.w.rnd; this.guns.show(.24, (t, q) => { const r = .3 + .45 * (1 - (1 - t) ** 2); q.put(SHAPE[e.cls], x, y, 1.2, r, r, 0, c[0] * 1.7, c[1] * 1.7, c[2] * 1.7, 1 - t, .07 * (1 - t) + .01); }); this.guns.glow(x, y, .3, .9, c, .8, .14);
    for (let i = 0; i < 9; i++) { const a = i / 9 * 6.28, v = 3 + R() * 2.5; this.s.spark(x + Math.cos(a) * .3, y + Math.sin(a) * .3, .4, Math.cos(a) * v, Math.sin(a) * v + 1, .22 + R() * .12, c[0] * 2, c[1] * 2, c[2] * 2, .014, 0, 5, .05); }
  }
  shaft(x, y, c, k, w = 1) { const h = (14 - y) / 2; this.q.raw(x, y + h, -1, .75 * w, 0, 0, 0, h, 0, c[0], c[1], c[2], .24 * k, K.shaft, 0, 1, .3); this.q.raw(x, y + h, -.95, .15 * w, 0, 0, 0, h, 0, c[0] * 1.2, c[1] * 1.2, c[2] * 1.2, .34 * k, K.shaft, 0, 1, .7); }

  /** Under the smoke: beams, floor marks and class shapes. Also places every model. */
  draw(u, now) {
    const { q } = this;
    for (const e of this.live.values()) {
      const s = e.s, c = lin[e.cls], x = lerp(e.px ?? e.x, e.x, u), y = lerp(e.py ?? e.y, e.y, u), S = SHAPE[e.cls];
      if (s.state === 'warned' || s.state === 'falling') { // the shape on the floor closes in as the drop comes down
        const left = s.state === 'warned' ? e.t : 9, near = s.state === 'falling' ? clamp((y - s.landY) / (DROPS.top - s.landY)) : 1, k = clamp(left * 4), pulse = .8 + .2 * Math.sin(now * 9); this.shaft(s.landX, s.landY, c, k * pulse, .6 + .4 * k);
        q.flat(S, s.landX, s.landY + .03, .05, .62, .5, c[0] * 1.15, c[1] * 1.15, c[2] * 1.15, k, .05); const r = .62 + near * .75 * (1 - .15 * pulse); q.flat(S, s.landX, s.landY + .03, .05, r, r * .8, c[0], c[1], c[2], .4 * k, .025); q.flat(K.soft, s.landX, s.landY + .02, .05, .9, .7, c[0], c[1], c[2], .22 * k);
      }
      const g = e.g, z = this.size[s.id]; if (s.state === 'warned') { if (g) g.visible = false; continue; }
      const gone = DROPS.blink - s.ttl, blink = gone > 0 && s.state === 'resting' && Math.sin(gone * (9 + gone * 7)) < -.35 ? 0 : 1; // from 1.5 to 8 blinks a second
      if (s.state === 'falling') { const p = 1 + .03 * Math.sin(now * 8); q.put(S, x, y + .25, -.7, 1.04 * p, 1.04 * p, 0, c[0] * 1.05, c[1] * 1.05, c[2] * 1.05, .95, .045); q.put(K.soft, x, y + .25, -1, 1.5, 1.5, 0, c[0], c[1], c[2], .3); }
      else if (s.state === 'resting' && !s.grip) { const k = e.rest * blink, r = .4 + .03 * Math.sin(now * 3 + e.seed), fl = y - .14; q.flat(S, x, fl + .035, .1, r, r * .8, c[0], c[1], c[2], .75 * k, .06); q.put(K.soft, x, y + .22, -.5, .85, .85, 0, c[0], c[1], c[2], .1 * k); }
      if (!g) continue; g.visible = blink > 0;
      if (s.state === 'falling') { const k = FALL; g.scale.setScalar(k); this.pose(g, x, y + .25, -.5 * (TILT[e.cls] ? 1 : .4) + Math.sin(now * 3 + e.seed) * .12 + (e.cls === 'melee' ? .9 : .75) * (TILT[e.cls] ? 1 : 0), (YAW[s.id] ?? .35) + Math.sin(now * 2.2 + e.seed) * .3, k, z, 1); }
      else { // tumbling free, then settling into a floating pose that shows its best side
        const h = e.rest * e.rest * (3 - 2 * e.rest), sq = e.land < .4 ? Math.sin(e.land * 24) * Math.exp(-e.land * 11) * .38 : 0, k = lerp(s.state === 'thrown' ? 1.05 : 1, REST, h), bob = (.05 + .035 * Math.sin(now * 2.6 + e.seed)) * h, a = turn(e.pa ?? e.a, e.a, u), wide = Math.min(1.12, REST * z.long * .5) / (z.long * .5) / REST;
        g.scale.set(k * wide * (1 + sq), k * wide * (1 - sq), k * wide); const rz = turn(a, TILT[e.cls], h), fl = this.w.floor(x, y, 1.2), low = fl >= 0 ? this.w.T[fl] + (z.low * Math.abs(Math.cos(rz)) + z.long * .5 * Math.abs(Math.sin(rz)) * (1 - h)) * k + .02 : -99; // never sunk into the floor
        this.pose(g, x, Math.max(y, low) + bob, rz, (YAW[s.id] ?? .3) * h + Math.sin(now * 1.3 + e.seed) * .3 * h, k, z, h); if (e.land < .4) g.position.y -= sq * .12; }
    }
    this.fly(u, now);
    for (const e of this.traps.values()) { const g = e.g, k = 1.05, t = e.shut, m = g.userData.sub, open = 1.12, a = e.s.open ? open : t < .05 ? open * (1 - t / .05) : .07 + Math.abs(Math.sin((t - .05) * 30)) * .22 * Math.exp(-(t - .05) * 14); g.scale.setScalar(k); g.position.set(e.x, e.y + .118 * k + (e.s.open ? 0 : Math.max(0, Math.sin(Math.min(1, t * 6) * 3.14)) * .09), .1); g.rotation.set(0, .22, 0); m.jawA.rotation.x = a; m.jawB.rotation.x = -a; g.visible = e.s.open || (e.s.gone ?? 1e9) - this.w.time > .6 || Math.sin(now * 40) > 0; g.userData.set({ heat: .5 + .35 * Math.sin(now * 5) }); }
  }
  /** mid = 1 centres the model on x, y; 0 keeps its grip there. */
  pose(g, x, y, a, yaw, k, z, mid) { const c = Math.cos(a), s = Math.sin(a), cx = z.x * k * mid * Math.cos(yaw); g.position.set(x - cx * c, y - cx * s, .1); g.rotation.set(0, -yaw, a); }

  fly(u, now) {
    const { q, guns, o } = this; let n = 0, m = this.nails;
    for (const e of this.shots.values()) {
      const s = e.s, x = lerp(e.px ?? e.x, e.x, u), y = lerp(e.py ?? e.y, e.y, u), a = turn(e.pa ?? e.a, e.a, u), g = e.g;
      if (s.kind === 'nail') { if (n >= 60) continue; const c = Math.cos(a), v = Math.sin(a), wob = s.stuck && (e.stuckT = (e.stuckT ?? 0) + 1) < 24 ? Math.sin(e.stuckT * 1.9) * .22 * (1 - e.stuckT / 24) : 0; o.position.set(x - c * .05, y - v * .05, .16 + (s.uid % 5) * .05); o.rotation.set(0, 0, a + wob); o.scale.setScalar(1.25); o.updateMatrix(); m.setMatrixAt(n++, o.matrix); if (!s.stuck) q.line(K.streak, x - c * 1.5, y - v * 1.5, x, y, .14, .03, 1.1, 1.2, 1.3, .8); continue; }
      g.position.set(x, y, .12); g.rotation.set(0, 0, a);
      if (s.kind === 'rocket') { g.rotation.x = now * 9; g.scale.setScalar(1.15); guns.exhaust(x, y, a, 0, e.done !== this.w.time); e.done = this.w.time; this.fx.flash(x - Math.cos(a) * .4, y, 0xffb050, 13, .12, { id: 'rocket' + s.uid }); }
      else if (s.kind === 'grenade') { // ticks faster and faster, then shows how far it will reach
        const f = s.fuse ?? 2.5, T = .07 + f * .2, on = f % T < T * .45; g.scale.setScalar(1.15); q.put(K.soft, x, y, .4, on ? .5 : .2, on ? .5 : .2, 0, 2.6, 1.5, .4, on ? .9 : .25); if (on) q.put(K.star, x, y, .42, .2, .2, now * 3, 3, 1.9, .7, .9, 4); if (f < .8) { const k = 1 - f / .8, r = (RULES.grenade.blast) * (1.15 - .15 * k); q.put(K.circle, x, y, .5, r, r, 0, 1.3, .8, .3, .16 + .4 * k * (on ? 1 : .5), .012); }
      } else if (s.kind === 'hook') { g.scale.setScalar(1.05); this.rope(s.fromX, s.fromY, x - Math.cos(a) * .12, y - Math.sin(a) * .12, s.stuck, e.t, now); }
    }
    m.count = n; m.visible = n > 0; if (n) m.instanceMatrix.needsUpdate = true;
  }
  rope(x0, y0, x1, y1, tight, t, now) {
    const d = Math.hypot(x1 - x0, y1 - y0) || .01, nx = -(y1 - y0) / d, ny = (x1 - x0) / d, [r, g, b] = this.w.amb, N = 16, sag = tight ? .06 * Math.exp(-t * 3) : .16; let X = x0, Y = y0;
    for (let i = 1; i <= N; i++) { const u = i / N, w = Math.sin(u * 3.14) * sag * Math.sin(u * 11 - now * (tight ? 46 : 30)) * Math.min(1, d * .3), px = x0 + (x1 - x0) * u + nx * w, py = y0 + (y1 - y0) * u + ny * w - (tight ? 0 : Math.sin(u * 3.14) * d * .03); this.q.line(K.bar, X, Y, px, py, .2, .034, .09 * r, .06 * g, .035 * b, 1, 0, 0); this.q.line(K.bar, X, Y + .006, px, py + .006, .21, .018, 1.15 * r, .85 * g, .5 * b, 1, 0, 0); X = px; Y = py; }
  }

  /** Only when the display does not draw what fighters hold (effects.drawHeld). */
  drawHeld(tracks, u) {
    for (const k of tracks) { if (!k.f) continue; const f = k.f, h = this.held[f.index];
      if (h.weapon && f.weapon) { const x = lerp(k.pwx, k.wx, u), y = lerp(k.pwy, k.wy, u), a = turn(k.pwa, k.wa, u), g = h.weapon; g.visible = true; g.position.set(x, y, .31); g.rotation.set(0, f.dir < 0 ? Math.PI : 0, f.dir < 0 ? a - Math.PI : a); for (const l of g.userData.hull) l.visible = false; this.fx.dress(g, f, k); }
      if (h.utility && f.utility) { const g = h.utility, t = f.parts.torso, up = [-Math.sin(t.a), Math.cos(t.a)], id = f.utility.id; for (const l of g.userData.hull) l.visible = false; g.scale.setScalar(id === 'shield' || id === 'jetpack' ? 1 : .7);
        if (id === 'jetpack') { g.position.set(t.x + up[0] * .34 - f.dir * .3, t.y + up[1] * .34, 0); g.rotation.set(0, SIDE.jetpack * f.dir, t.a); } else if (id === 'shield') { const a = f.blocking ? f.aim : -Math.PI / 2 + f.dir * .9; g.position.set(t.x + up[0] * .4 + Math.cos(a) * .3, t.y + up[1] * .4 + Math.sin(a) * .3, f.blocking ? .1 : -.35); g.rotation.set(0, f.dir < 0 ? Math.PI : 0, f.blocking ? (f.dir < 0 ? a - Math.PI : a) : 0); } else { g.position.set(t.x - f.dir * .2, t.y + .05, .24); g.rotation.set(0, .6, .3); }
        this.fx.dress(g, f, k); } }
  }
}
export { PITCH, lerp, turn, clamp };
