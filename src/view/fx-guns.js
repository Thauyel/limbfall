// Muzzle flashes, tracers, beams, blasts, blade trails and impacts. Everything here is timed by the simulation clock, so slow motion slows it too.
import * as THREE from 'three';
import { K, BEHIND } from './fx-quads.js';
import { SURF } from './fx-world.js';

const WARM = [1, .68, .3], PALE = [.55, .88, 1], RAIL = [.3, .78, 1], WHITE = [1, 1, 1];
// c colour, hex light colour, star size, spikes, jet length and width, smoke puffs, light strength, shake, tracer length and width, casing size and colour
const GUNS = {
  pistol: { c: WARM, hex: 0xffc26a, star: .34, n: 5, jet: [.42, .1], smoke: 2, light: 5, shake: .05, tracer: [1.8, .028], shell: [.034, .9, .62, .22] },
  smg: { c: [1, .8, .38], hex: 0xffd27a, star: .29, n: 4, jet: [.36, .08], smoke: 1, light: 4, shake: .035, tracer: [1.5, .022], shell: [.03, .9, .62, .22] },
  shotgun: { c: [1, .62, .24], hex: 0xffb050, star: .56, n: 9, jet: [1.05, .28], smoke: 7, light: 9, shake: .2, tracer: [1.5, .026], sparks: 14, shell: [.05, .95, .72, .08] },
  rifle: { c: PALE, hex: 0xa5e4ff, star: .38, n: 4, jet: [.62, .1], smoke: 2, light: 6, shake: .06, tracer: [2.6, .03], shell: [.044, .9, .62, .22] },
};
const SPEED = 190; // tracers

export class Guns {
  constructor(fx) { Object.assign(this, { fx, w: fx.world, q: fx.quads, s: fx.sparks, bits: fx.bits, blood: fx.blood }); this.timed = []; this.scorch = []; this.marks = []; this.rnd = this.w.rnd; this.trails = new Trails(); this.nextTrail = 0; }
  clear() { this.timed.length = this.scorch.length = this.marks.length = 0; this.trails.clear(); }
  /** Draws f(k, quads) for `life` seconds, k from 0 to 1. */
  show(life, f, delay = 0) { this.timed.push({ t: -delay, life, f }); }
  step(dt) { let n = 0; for (const e of this.timed) if ((e.t += dt) < e.life) this.timed[n++] = e; this.timed.length = n; }
  draw() { for (const e of this.timed) if (e.t >= 0) e.f(e.t / e.life, this.q, e.t); }

  star(x, y, z, size, n, c, k = 3, life = .055, rot = this.rnd() * 6, add = 1) { const s = this.rnd(), dim = .25 + .75 * this.fx.flashes; this.show(life, (t, q) => { const o = size * (t < .4 ? 1 : 1.12 - t * .5); q.put(K.star, x, y, z, o, o, rot, c[0] * k, c[1] * k, c[2] * k, (1 - t * t) * dim, n, add, s); }); }
  glow(x, y, z, size, c, k, life, add = 1) { k *= this.fx.flashes; this.show(life, (t, q) => q.put(K.soft, x, y, z, size, size, 0, c[0] * k, c[1] * k, c[2] * k, (1 - t) ** 1.5, 0, add)); }
  ring(x, y, z, r0, r1, c, k, life, thick = .3) { const s = this.rnd(); this.show(life, (t, q) => { const r = r0 + (r1 - r0) * (1 - (1 - t) ** 3); q.put(K.ring, x, y, z, r, r, s * 6, c[0] * k, c[1] * k, c[2] * k, (1 - t) ** 1.4, thick * (1 - t * .6), 1, s); }); }

  tracer(x, y, ex, ey, c, [len, w], z = 0, k = 3) {
    const d = Math.hypot(ex - x, ey - y), ux = (ex - x) / (d || 1), uy = (ey - y) / (d || 1), life = d / SPEED + .035;
    this.show(life, (t, q, s) => { const head = Math.min(d, s * SPEED + len * .8), tail = Math.max(0, s * SPEED - len * .2); if (tail >= d) return; q.line(K.streak, x + ux * tail, y + uy * tail, x + ux * head, y + uy * head, z + .12, w * 1.6, c[0] * k, c[1] * k, c[2] * k, 1); });
    this.show(.16, (t, q) => q.line(K.bar, x, y, ex, ey, z + .1, w * .55, c[0], c[1], c[2], .13 * (1 - t))); // the air it went through
  }
  shell(x, y, z, dir, [size, r, g, b]) { const R = this.rnd; this.bits.add('shell', x, y, z + .25, -dir * (1.2 + R() * 1.6), 3.2 + R() * 1.6, .6 + R() * 1.4, size, size * 1.1, size, r, g, b); }

  shot(e, m, dir, Z = 0) {
    const R = this.rnd, { q, s } = this, id = e.item, G = GUNS[id], [x, y] = m, a = e.a, cx = Math.cos(a), cy = Math.sin(a), fx = this.fx;
    if (id === 'railgun') return this.rail(e, x, y, a, cx, cy, Z);
    if (id === 'rocket') { // most of the violence is behind the shooter
      const bx = x - cx * 1.35, by = y - cy * 1.35; this.star(bx, by, Z + .25, .45, 7, WARM, 2.2, .05, R() * 6, BEHIND); this.jet(bx, by, Z, a + Math.PI, 1.5, .34, WARM, .08); fx.flash(bx, by, 0xffb050, 9, .14); fx.shake(.16);
      for (let i = 0; i < 12; i++) { const b = a + Math.PI + (R() - .5) * .7, v = 3 + R() * 8; s.puff(bx, by, Z + (R() - .5) * .6, Math.cos(b) * v, Math.sin(b) * v, .16, .55 + R() * .5, .7 + R() * .6, .95, .92, .88, .55, { heat: i < 5 ? .8 : 0, burn: .12, drag: 4.5, rise: .5 }); }
      return;
    }
    if (id === 'nailgun') { for (let i = 0; i < 3; i++) s.puff(x, y, Z + .2, cx * (2 + i * 1.5), cy * (2 + i * 1.5), .05, .2 + R() * .08, .16 + R() * .1, 1, 1, 1, .5, { drag: 8 }); this.glow(x, y, Z + .2, .2, WHITE, .7, .034, BEHIND); fx.shake(.025); return; }
    if (!G) { for (let i = 0; i < 3; i++) s.puff(x, y, Z + .2, cx * 3, cy * 3, .05, .22, .2, 1, 1, 1, .4, { drag: 8 }); return; }
    const j = .85 + R() * .3, fxs = x + cx * .08, fys = y + cy * .08;
    this.star(fxs, fys, Z + .3, G.star * j, G.n, G.c, 2.3, .034, id === 'rifle' ? a + .785 * (R() < .5 ? 1 : .8) : R() * 6, BEHIND); this.jet(fxs, fys, Z, a, G.jet[0] * j, G.jet[1], G.c, .045); this.glow(x + cx * .2, y + cy * .2, Z, G.star * 2.6, G.c, .34, .06, BEHIND); fx.flash(x + cx * .4, y + .1, G.hex, G.light, .07); fx.shake(G.shake);
    for (let i = 0; i < G.smoke; i++) { const v = 1 + R() * (id === 'shotgun' ? 5 : 2.4), b = a + (R() - .5) * .5; s.puff(x + cx * .1, y + cy * .1, Z + .1, Math.cos(b) * v, Math.sin(b) * v, .08, .25 + R() * .22 + (id === 'shotgun' ? .16 : 0), .45 + R() * .5, .95, .94, .9, .26, { drag: 4, rise: .9 }); }
    for (let i = 0; i < (G.sparks ?? 2); i++) { const b = a + (R() - .5) * .9, v = 5 + R() * 9; s.spark(x, y, Z + .2, Math.cos(b) * v, Math.sin(b) * v, .1 + R() * .22, G.c[0] * 3, G.c[1] * 3, G.c[2] * 3, .011, .5, 3); }
    for (const p of e.ends ?? []) this.tracer(x, y, p.x, p.y, G.c, G.tracer, Z);
    this.shell(x - cx * .7, y - cy * .7 + .08, Z, dir, G.shell);
  }
  jet(x, y, z, a, len, w, c, life) { const s = this.rnd(); this.show(life, (t, q) => { const L = len * (1 - t * .35); q.put(K.flame, x + Math.cos(a) * L * .5, y + Math.sin(a) * L * .5, z + .28, L * .5, w * 1.7, a, c[0] * 2.6, c[1] * 2.6, c[2] * 2.6, 1 - t * .6, .5, BEHIND, s); }); }
  rail(e, x, y, a, cx, cy, Z) {
    const R = this.rnd, { s, fx } = this, end = e.ends?.[0] ?? { x: x + cx * 30, y: y + cy * 30 }, d = Math.min(40, Math.hypot(end.x - x, end.y - y)), ex = x + cx * d, ey = y + cy * d, seed = 3 + R() * 2;
    this.show(.42, (t, q) => { const k = (1 - t) ** 2; q.line(K.bar, x, y, ex, ey, Z + .15, .03 + .04 * k, 1.9 * k + .3, 2.5 * k + .5, 2.9 * k + .8, Math.min(1, k * 2)); q.line(K.bar, x, y, ex, ey, Z + .1, .17 * (1 - t * .5), .08, .36, .72, .4 * k); q.line(K.bolt, x, y, ex, ey, Z + .2, .34 + t * .3, .5, 1.6, 2.4, k * .9, .35 + t, 1, seed); });
    this.show(1.5, (t, q) => q.line(K.bolt, x, y + t * .12, ex, ey + t * .12, Z + .1, .16 + t * .5, .12, .42, .62, .5 * (1 - t) ** 2, .5 + t * .8, 1, seed + 1)); // the air stays charged for a while
    for (let i = 0; i * 1.7 < d; i++) { const u = i * 1.7 + .5, X = x + cx * u, Y = y + cy * u; this.show(.3, (t, q) => { const r = .1 + t * .42; q.put(K.ring, X, Y, Z + .15, r * .35, r, a, .5, 1.5, 2.1, (1 - t) * .8, .35, 1, i * .3); }, i * .006); }
    for (let i = 0; i < d * 2.2; i++) { const u = R() * d; s.puff(x + cx * u, y + cy * u, Z, (R() - .5) * .5, (R() - .5) * .5, .08, .2 + R() * .2, .7 + R() * .9, .25, .55, .75, .3, { drag: 1.5, rise: .25, add: .8 }); }
    this.star(x, y, Z + .3, .55, 6, RAIL, 2.4, .05, R() * 6, BEHIND); this.glow(x, y, Z, 1.7, RAIL, .45, .14, BEHIND); this.ring(x, y, Z + .3, .1, .9, RAIL, .9, .2, .12); fx.flash(x + cx * .5, y, 0x7fe0ff, 13, .2); fx.shake(.32);
    for (let i = 0; i < 14; i++) { const b = a + (R() - .5) * 2.4, v = 3 + R() * 9; s.spark(x, y, Z + .2, Math.cos(b) * v, Math.sin(b) * v, .15 + R() * .3, .8, 2, 3, .012, .4, 2); }
    if (d < 40) { this.star(ex, ey, Z + .3, .6, 7, RAIL, 3, .08); fx.flash(ex, ey, 0x7fe0ff, 12, .16); }
  }
  /** While the railgun winds up: light gathers at the muzzle and arcs crawl along the rails. */
  charging(k, x, y, a, Z = 0) {
    const { q, s, rnd: R } = this, r = .1 + k * .26, c = Math.cos(a), n = Math.sin(a); q.put(K.soft, x, y, Z + .3, r * 2.2, r * 2.2, 0, .5, 1.5, 2.2, .3 + k * .4, 0, BEHIND); q.put(K.star, x, y, Z + .32, r, r, this.w.time * 9, .8, 2, 2.8, k, 5, BEHIND, .3);
    q.line(K.bolt, x - c * .85, y - n * .85, x, y, Z + .3, .2, .5, 1.7, 2.5, .3 + k * .6, .5, 1, 1.4);
    if (R() < .35 + k * .5) { const b = R() * 6.28, d = .7 + R() * .6; s.spark(x + Math.cos(b) * d, y + Math.sin(b) * d, Z + .2, -Math.cos(b) * d * 5, -Math.sin(b) * d * 5, .17, .6, 1.8, 2.6, .011, 0, 0); }
  }

  /** A bullet, nail or hook on scenery. */
  impact(x, y, a, power = 1) {
    const R = this.rnd, { s, w } = this, i = this.near(x, y), m = SURF[w.mats[i] ?? 'metal'], back = this.bounce(i, x, y, a), n = 4 + power * 6, sp = m.spark;
    this.star(x, y, .4, .16 + .16 * sp * power, 5, WARM, 2.4, .045); if (sp > .5) this.fx.flash(x, y, 0xffc070, 3, .06);
    for (let k = 0; k < n * sp * 1.4; k++) { const b = back + (R() - .5) * 1.7, v = 3 + R() * 9; s.spark(x, y, .3 + R() * .5, Math.cos(b) * v, Math.sin(b) * v, .12 + R() * .35, 3, 1.9, .7, .01 + R() * .006, .8, 1.5); }
    for (let k = 0; k < 2 + 4 * (1 - sp) * power; k++) { const b = back + (R() - .5) * 1.1, v = 1 + R() * 3; s.puff(x, y, .3 + R() * .4, Math.cos(b) * v, Math.sin(b) * v, .06, .2 + R() * .2 * (2 - sp), .35 + R() * .4, ...m.dust, .5, { drag: 5, rise: .3 }); }
    if (R() < .8) this.bits.rubble(x, y, back, 1.4, 4.5, 1 + (1 - sp) * 4 * power | 0, m.chip, .035);
    this.mark(i, x, y, .05 + R() ** 2 * .085);
  }
  /** Damage that stays: on the face that was hit, and as a chip on the front edge where the camera sees it. len > 0 makes a cut running along `rot`. */
  mark(i, x, y, size, len = 0, rot = 0) {
    if (i < 0) return; const w = this.w, R = this.rnd, ride = i === w.moving, top = Math.abs(w.T[i] - y) < .16, X = x - (ride ? w.mover[0] : 0), Y = y - (ride ? w.mover[1] : 0), drop = R() * (top ? .24 : .1);
    const old = !len && this.marks.find(e => e.i === i && !e.len && Math.hypot(e.x - X, e.y - e.drop - Y + drop) < (e.size + size) * .8); if (old) { old.size = Math.min(.15, old.size + size * .12); return; } // a second hit only widens the hole
    this.marks.push({ i, x: X, y: Y, z: (R() - .5) * 1.5, top, size, len, rot: len ? rot : R() * 6.28, wide: .75 + R() * .5, chip: !top || len > 0 || R() < .6, drop, p: { tile: 0, stone: 0, wood: 2, snow: 3 }[w.mats[i]] ?? 1, s: R() * 9 }); if (this.marks.length > 110) this.marks.shift();
  }
  /** A blade or a club that goes through scenery. */
  strike(i, x, y, a, blade, power) {
    const w = this.w, R = this.rnd, m = SURF[w.mats[i]], back = this.bounce(i, x, y, a); if (blade) this.mark(i, x, y, .022, .1 + R() * .1, a); else this.mark(i, x, y, .2 * power);
    for (let k = 0; k < 16 * m.spark; k++) { const b = back + (R() - .5) * 1.5, v = 3 + R() * 8; this.s.spark(x, y, .3 + R() * .5, Math.cos(b) * v, Math.sin(b) * v, .12 + R() * .3, 3, 1.9, .7, .011, .8, 1.5); } this.dust(x, y, blade ? 3 : 8, 2.4 * power, .24, i); this.bits.rubble(x, y, back, 1.6, 4, blade ? 2 : 5, m.chip, .045); this.fx.shake(blade ? .04 : .12);
  }
  near(x, y) { const w = this.w; let b = -1, d = .5; for (let i = 0; i < w.n; i++) { const dx = Math.max(w.L[i] - x, 0, x - w.R[i]), dy = Math.max(w.B[i] - y, 0, y - w.T[i]), q = Math.hypot(dx, dy); if (q < d) { d = q; b = i; } } return b; }
  /** Direction things fly off a surface that was hit along a. */
  bounce(i, x, y, a) { if (i < 0) return a + Math.PI; const w = this.w, u = [w.T[i] - y, y - w.B[i], w.R[i] - x, x - w.L[i]].map(Math.abs), k = u.indexOf(Math.min(...u)), n = [1.57, -1.57, 0, 3.14][k], vx = Math.cos(a), vy = Math.sin(a), nx = Math.cos(n), ny = Math.sin(n), dot = vx * nx + vy * ny; return Math.atan2(vy - 2 * dot * ny + ny * .6, vx - 2 * dot * nx + nx * .6); }
  dust(x, y, n, speed, size = .3, i = this.w.floor(x, y, 1)) { const R = this.rnd, c = SURF[this.w.mats[i] ?? 'metal'].dust; for (let k = 0; k < n; k++) { const d = k % 2 ? 1 : -1, v = speed * (.3 + R() * .8); this.s.puff(x + d * R() * .15, y + .05, (R() - .3) * 1.1, d * v, R() * speed * .25, size * .3, size * (.7 + R() * .7), .35 + R() * .45, ...c, .42, { drag: 4.5, rise: .25 }); } }

  blast(x, y, r, item) {
    const R = this.rnd, { s, w, fx, bits } = this, k = r / 3, i = w.floor(x, y, r * .7), gap = i >= 0 ? w.gap : 9, m = SURF[w.mats[i] ?? 'metal'], air = w.float;
    // One hot frame, then the fire has colour and shape.
    this.star(x, y, 1.0, 1.7 * k, 11, WARM, 1.7, .055); this.glow(x, y, .9, 1.1 * k, [1, .66, .28], .7, .08); this.glow(x, y, -.9, 4.2 * k, [1, .5, .16], .4, .4);
    this.ring(x, y, .7, .5 * k, r * 1.12, [1, .78, .52], .6, .26, .1); fx.flash(x, y + .3, 0xffa04a, 46 * k, .42, { z: 1.7, range: 11, id: 'blast' }); fx.shake(item === 'grenade' ? .5 : .66);
    for (let n = 0; n < 30; n++) { const a = n / 30 * 6.28 + R() * .4, v = (1.5 + R() * 8.5) * k, up = gap < .8 && Math.sin(a) < 0 ? -.35 : 1, z = (R() - .35) * 1.5; s.puff(x + Math.cos(a) * .25, y + Math.sin(a) * .2 + .1, z, Math.cos(a) * v, Math.sin(a) * v * up, .4 * k, (.8 + R() * .65) * k, 1.1 + R() * 1.1, .2, .17, .17, .86, { heat: .8 + R() * .2, burn: .3 + R() * .42, drag: 5.5, rise: air ? 0 : 1.5 }); }
    for (let n = 0; n < 9; n++) { const a = R() * 6.28, v = R() * 2.2; s.puff(x + Math.cos(a) * .4, y + .2 + R() * .5, -.6 + R(), Math.cos(a) * v, 1 + R() * 2, .5 * k, (1.1 + R() * .8) * k, 1.6 + R() * 1.4, .15, .135, .14, .55, { drag: 2, rise: air ? 0 : 1.1 }); }
    for (let n = 0; n < 46; n++) { const a = R() * 6.28, v = 6 + R() * 15; s.spark(x, y, (R() - .3), Math.cos(a) * v, Math.sin(a) * v + 2, .25 + R() * .55, 3.4, 1.7, .5, .011 + R() * .01, .7, 2.2, .04); }
    for (let n = 0; n < 22; n++) { const a = R() * 6.28, v = 1.5 + R() * 5; s.spark(x, y + .3, (R() - .3) * 1.6, Math.cos(a) * v, Math.sin(a) * v + 2.5, 1 + R() * 1.5, 2.6, 1.05, .22, .014, .09, 1.5, .012); } // embers
    bits.rubble(x, y, 1.57, gap < 1 ? 2.8 : 6.28, 11, 22 * k, m.chip, .085); bits.rubble(x, y, 1.57, 6.28, 9, 8, [.05, .05, .055], .06);
    for (let n = 0; n < 5; n++) { const a = .5 + R() * 2.2, v = 7 + R() * 6; let X = x, Y = y, vx = Math.cos(a) * v, vy = Math.sin(a) * v, last = 0; this.show(.6, (t, q, now) => { const dt = now - last; if (dt < .02) return; last = now; vy += w.gravity * dt; X += vx * dt; Y += vy * dt; s.puff(X, Y, .5, 0, 0, .13, .2, .5, .2, .18, .18, .5, { heat: .9 * (1 - t), burn: .14, drag: 3, rise: .3 }); }); } // burning scraps drawing arcs
    if (gap < 1.1) {
      const f = 1 - gap / 1.1, top = w.T[i], pl = i === w.moving ? i : -1; for (let n = 0; n < 16; n++) { const d = n % 2 ? 1 : -1, v = (4 + R() * 9) * f; if (x + d * .4 > w.L[i] && x + d * .4 < w.R[i]) s.puff(x + d * .3, top + .1, (R() - .3) * 1.4, d * v, R() * .8, .16, .5 + R() * .5, .6 + R() * .7, ...m.dust, .5, { drag: 4.2, rise: .5 }); }
      this.scorch.push({ i, x: x - (pl >= 0 ? w.mover[0] : 0), r: r * .62 * (.5 + f * .5), a: .5 + .45 * f, s: R() * 9 }); if (this.scorch.length > 14) this.scorch.shift();
    }
  }
  drawScorch() {
    const w = this.w, q = this.q, lit = .35 + .5 * (w.amb[0] + w.amb[1] + w.amb[2]) / 3;
    for (const e of this.marks) { const i = e.i, ride = i === w.moving, x = e.x + (ride ? w.mover[0] : 0), y = Math.min(w.T[i], e.y + (ride ? w.mover[1] : 0)), l = e.len || e.size, kind = e.len ? K.cut : K.mark, snow = e.p === 3;
      if (e.top) q.flat(kind, x, w.T[i] + (snow ? .045 : .014), e.z, l * e.wide, e.len ? e.size * 2 : e.size * 1.3, w.L[i], w.R[i], lit, 1, e.p, 0, e.s);
      if (e.chip) q.put(kind, Math.min(w.R[i] - .04, Math.max(w.L[i] + .04, x)), Math.max(w.B[i] + .04, y - e.drop), snow ? 1.2 : 1.148, l * (e.len ? 1 : e.wide), e.size, e.rot, w.L[i], w.R[i], lit, 1, e.p, 0, e.s + 3); } for (const e of this.scorch) { const i = e.i, x = e.x + (i === w.moving ? w.mover[0] : 0), h = Math.min(w.T[i] - w.B[i], e.r * .8);
      q.flat(K.scorch, x, w.T[i] + .012, .1, e.r, 1, w.L[i], w.R[i], 0, e.a, 0, 0, e.s); q.put(K.scorch, x, w.T[i] - h * .2, 1.145, e.r * .8, h * .8, 0, w.L[i], w.R[i], 0, e.a * .7, 0, 0, e.s); }
  }
  exhaust(x, y, a, dt, fresh) {
    const { q, s, rnd: R } = this, c = Math.cos(a), n = Math.sin(a), X = x - c * .22, Y = y - n * .22; q.put(K.flame, X - c * .38, Y - n * .38, .12, .42 + R() * .08, .2, a + Math.PI, 3.2, 1.9, .7, 1, .7, 1, .4); q.put(K.soft, X, Y, .1, .75, .75, 0, 1.6, .8, .3, .5);
    if (!fresh) return; for (let i = 0; i < 3; i++) { const u = i / 3 * .28; s.puff(X - c * u, Y - n * u, .05, -c * 2 + (R() - .5) * .7, -n * 2 + (R() - .5) * .7, .1, .3 + R() * .22, .7 + R() * .7, .95, .92, .88, .42, { heat: i ? 0 : .75, burn: .07, drag: 3, rise: .25 }); }
    if (R() < .5) s.spark(X, Y, .1, -c * 5 + (R() - .5) * 3, -n * 5 + (R() - .5) * 3, .3, 3, 1.6, .5, .01, .6, 1);
  }
}

/** Ribbons drawn from where the blade really was. Four fighters, one mesh. */
const SEG = 54, SUB = 6;
export class Trails {
  constructor() {
    const g = new THREE.BufferGeometry(), n = 4 * SEG * 2; this.pos = new THREE.BufferAttribute(new Float32Array(n * 3), 3).setUsage(THREE.DynamicDrawUsage); this.col = new THREE.BufferAttribute(new Float32Array(n * 4), 4).setUsage(THREE.DynamicDrawUsage); this.uv = new THREE.BufferAttribute(new Float32Array(n), 1);
    const ix = []; for (let f = 0; f < 4; f++) for (let i = 0; i < SEG; i++) { const o = (f * SEG + i) * 2; this.uv.array[o + 1] = 1; if (i < SEG - 1) ix.push(o, o + 1, o + 2, o + 1, o + 3, o + 2); }
    g.setIndex(ix); g.setAttribute('position', this.pos); g.setAttribute('aC', this.col); g.setAttribute('aV', this.uv);
    this.mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
      vertexShader: 'attribute vec4 aC;attribute float aV;varying vec4 c;varying float v;void main(){c=aC;v=aV;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
      fragmentShader: 'varying vec4 c;varying float v;void main(){float x=clamp(v,0.,1.),l=.55+.45*sin(x*61.)*sin(x*23.+1.),a=c.a*(x*x*x*x*.3*l+smoothstep(.94,.985,x)*smoothstep(1.,.985,x)*1.2);gl_FragColor=vec4(c.rgb*a,a*.1);}' }));
    this.mesh.frustumCulled = false; this.mesh.renderOrder = 7; this.f = Array.from({ length: 4 }, () => ({ pts: [], last: null, z: 0 })); this.mesh.visible = false;
  }
  clear() { for (const t of this.f) { t.pts.length = 0; t.last = null; } }
  /** Grip position, world angle and side of the blade this step. The arc between two steps is filled in by turning, not by a straight line. */
  add(i, x, y, a, side, edge, c, on, now, z = 0) {
    this.f[i].z = z + .12;
    const t = this.f[i], l = t.last, now3 = { x, y, a, dx: 0, dy: 0, da: 0 };
    if (l) { const d = now3.da = Math.atan2(Math.sin(a - l.a), Math.cos(a - l.a)), X = now3.dx = x - l.x, Y = now3.dy = y - l.y, bow = (u, p, q) => q * u + ((p + q) / 2 - q) * u * (1 - u) * (1 - u); // leaves in the direction it arrived
      if (on && Math.abs(d) + Math.hypot(X, Y) > .05) for (let k = 1; k <= SUB; k++) { const u = k / SUB; t.pts.push(this.point(l.x + bow(u, l.dx, X), l.y + bow(u, l.dy, Y), l.a + bow(u, l.da, d), side, edge, c, 1, now - (1 - u) / 60)); } }
    while (t.pts.length > SEG) t.pts.shift(); t.last = now3;
  }
  point(x, y, a, side, [[ax, ay], [bx, by]], c, k, t) { const co = Math.cos(a), si = Math.sin(a); ay *= side; by *= side; return [x + co * ax - si * ay, y + si * ax + co * ay, x + co * bx - si * by, y + si * bx + co * by, k, t, c]; }
  draw(now, life = .17) {
    const p = this.pos.array, q = this.col.array; let any = false;
    for (let f = 0; f < 4; f++) { const pts = this.f[f].pts; while (pts.length && now - pts[0][5] > life) pts.shift();
      for (let i = 0; i < SEG; i++) { const e = pts[Math.min(i, pts.length - 1)], o = (f * SEG + i) * 2; if (!e) { p.fill(0, o * 3, o * 3 + 6); q[o * 4 + 3] = q[o * 4 + 7] = 0; continue; } any = true;
        p[o * 3] = e[0]; p[o * 3 + 1] = e[1]; p[o * 3 + 2] = this.f[f].z; p[o * 3 + 3] = e[2]; p[o * 3 + 4] = e[3]; p[o * 3 + 5] = this.f[f].z; const k = e[4] * Math.max(0, 1 - (now - e[5]) / life) ** 1.6; for (const v of [o * 4, o * 4 + 4]) { q[v] = e[6][0]; q[v + 1] = e[6][1]; q[v + 2] = e[6][2]; q[v + 3] = k; } } }
    this.mesh.visible = any; if (any) this.pos.needsUpdate = this.col.needsUpdate = true;
  }
}
