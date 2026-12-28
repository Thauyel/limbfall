// Moving blood. Drops and strands fly, land and stamp the blood map; stumps pump, pools spread, edges drip, crawlers smear, feet leave prints.
import * as THREE from 'three';
import { bloodMat, FRONT } from '../gfx.js';
import { topY, DEPTH } from './fx-world.js';

const N = 4000, LINK = .27; // a strand snaps when two of its knots are further apart than this
const CELL = .22, GW = 160, GH = 95;
const f32 = () => new Float32Array(N);

export class Blood {
  constructor(world, stage, sparks) {
    this.w = world; this.stage = stage; this.fx = sparks; this.level = 2; this.head = 0; this.fog = 0; this.density = 1; this.live = 0;
    this.x = f32(); this.y = f32(); this.z = f32(); this.vx = f32(); this.vy = f32(); this.vz = f32(); this.r = f32(); this.t = f32(); this.next = new Int32Array(N).fill(-1); this.gen = new Uint16Array(N); this.ngen = new Uint16Array(N); this.flag = new Uint8Array(N);
    this.mesh = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 1), bloodMat, N); this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage); this.mesh.frustumCulled = false; this.mesh.count = 0; // 80 triangles, no shadow
    { const g = this.mesh.geometry; g.setAttribute('normal', g.attributes.position.clone()); } // round shading on few triangles
    this.grid = new Int32Array(GW * GH); this.pools = []; this.drips = []; this.stumps = []; this.feet = new Map(); this.smears = [];
  }
  clear() { this.t.fill(0); this.pools.length = this.drips.length = this.stumps.length = 0; this.feet.clear(); this.smears.length = 0; this.mesh.count = 0; }

  drop(x, y, z, vx, vy, vz, r, flag = 0) {
    const i = this.head; this.head = (i + 1) % N; this.gen[i]++; this.x[i] = x; this.y[i] = y; this.z[i] = z; this.vx[i] = vx; this.vy[i] = vy; this.vz[i] = vz; this.r[i] = r; this.t[i] = this.w.float ? 14 : 5; this.next[i] = -1; this.flag[i] = flag; return i;
  }
  tie(i, j) { this.next[i] = j; this.ngen[i] = this.gen[j]; }
  /** A rope of liquid thrown along a: its front is faster than its tail, so it stretches, thins and breaks into beads. */
  strand(x, y, z, a, speed, size, len = .5, vz = 0, bvx = 0, bvy = 0) {
    const R = this.w.rnd, m = 8 + (R() * 7 | 0), w = R() * 6, bend = (R() - .5) * .16; let last = -1;
    for (let i = 0; i < m; i++) {
      const u = i / (m - 1), s = speed * (1 - len + len * u), b = a + bend * u + Math.sin(u * 4 + w) * .018, lump = Math.sin(u * 8 + w) ** 4, k = this.drop(x + Math.cos(b) * u * .16, y + Math.sin(b) * u * .16, z, Math.cos(b) * s + bvx, Math.sin(b) * s + bvy, vz * (.8 + .2 * u), size * (.1 + .34 * u + .4 * lump + (u > .9 ? .5 : 0)));
      if (last >= 0) this.tie(k, last); last = k;
    }
  }
  /** Spray along a. n scales with the gore level. back = share that flies towards the back wall. */
  spray(x, y, z, a, speed, n, { spread = .35, size = .05, strands = n / 9, back = .3, bvx = 0, bvy = 0 } = {}) {
    if (!this.level) return; const R = this.w.rnd, g = () => R() + R() - 1, k = (this.level === 1 ? .4 : 1) * (.4 + .6 * this.density); n = n * k; if (this.w.float) { n *= .4; size *= 1.5; strands *= 1.3; }
    for (let i = 0; i < n; i++) {
      const b = a + g() * spread * 1.3, u = R(), s = speed * (.25 + u * .95), far = R() < back; // small drops are quick, big ones slow
      this.drop(x + g() * .05, y + g() * .05, z, Math.cos(b) * s + bvx, Math.sin(b) * s + bvy, far ? -speed * (.7 + R() * 1.3) : g() * speed * spread * .5, size * (.16 + .62 * (1 - u) * R() ** 1.5 + .06));
    }
    for (let i = 0; i < strands * k; i++) this.strand(x, y, z, a + g() * spread, speed * (.5 + R() * .7), size * (.35 + R() ** 2 * .75), .35 + R() * .4, g() * speed * spread * .4, bvx, bvy);
  }
  /** Fine cloud that sells the hit in the first frames. Eight pellets at once still make one cloud. */
  mist(x, y, z, a, size, k = 1) {
    if (!this.level || (this.fog += k) > 2.4) return; const R = this.w.rnd;
    for (let i = 0; i < 3 + 2 * k; i++) { const b = a + (R() + R() - 1) * .8, v = 1.5 + R() * 6.5, o = R() * size * .4; this.fx.puff(x + Math.cos(b) * o, y + Math.sin(b) * o, z + .15 - R() * .3, Math.cos(b) * v, Math.sin(b) * v, size * .16, size * (.45 + R() * .55), .16 + R() * .2, .5, .005, .012, .34, { drag: 6.5 }); }
  }

  /** Stain on whatever is here. ground = platform index, or a hazard. */
  splat(x, y, rx, ry, rot, k, plat = -1, hazard = null, wall = false) {
    if (!this.level) return; const w = this.w, map = this.stage.blood;
    if (hazard) { const [X, Y] = map.rest(x, y), [u, v] = map.rest(x + Math.cos(rot) * .02, y + Math.sin(rot) * .02); return map.put(X, Y, rx, ry, Math.atan2(v - Y, u - X), false, k); } // the view knows how far rollers and blade have turned
    w.toRest(x, y, plat); map.put(w.sx, w.sy, rx, ry, rot + w.sr, wall, k);
  }
  onTop(i, x, z, rx, rz, k, rot = 0) { this.splat(x, topY(this.w.T[i], z), rx, rz * DEPTH, rot, k, i); }

  step(dt) {
    const { x, y, z, vx, vy, vz, r, t, next, gen, ngen, w } = this, { L, R, T, B, n: np, hz = w.def.hazards } = w, float = w.float, g = float ? 0 : w.gravity * .8, air = Math.exp(-(float ? 1.5 : .35) * dt), rnd = w.rnd, walls = w.walls.length, killY = w.killY - 1;
    let live = 0;
    for (let i = 0; i < N; i++) {
      if (t[i] <= 0) continue; t[i] -= dt; live++;
      vx[i] *= air; vy[i] = vy[i] * air + g * dt; vz[i] *= air;
      if (float) { if (t[i] < 12.6) next[i] = -1; if (r[i] < .05 && next[i] < 0) t[i] -= dt * 11; const j = next[i]; if (j >= 0 && t[j] > 0 && gen[j] === ngen[i]) { const k = 5 * dt, a = (vx[j] - vx[i]) * k, b = (vy[j] - vy[i]) * k, c = (vz[j] - vz[i]) * k; vx[i] += a; vy[i] += b; vz[i] += c; vx[j] -= a; vy[j] -= b; vz[j] -= c; } } // without weight a rope holds together as a slow ribbon, then draws itself into blobs. Loose specks are gone in a second
      if (float) { const dx = w.pull.x - x[i], dy = w.pull.y - y[i], d = Math.hypot(dx, dy) + .1, k = .9 * dt / d; vx[i] += dx * k; vy[i] += dy * k; if (d < 1) t[i] = 0; }
      if (z[i] > FRONT - .12 && vz[i] > 0 && i & 7) vz[i] *= -.35; // most of it stays over the platform, some runs past the front
      const X = x[i] + vx[i] * dt, Y = y[i] + vy[i] * dt, Z = z[i] + vz[i] * dt;
      if (Y < killY) { t[i] = 0; continue; }
      if (Z < FRONT && Z > -FRONT) for (let p = 0; p < np; p++) if (Y < T[p] && X > L[p] && X < R[p] && (Y > B[p] || y[i] >= T[p])) { this.land(i, p, X, Y, Z, y[i]); break; }
      if (t[i] <= 0) continue;
      for (let h = 0; h < hz.length; h++) { const q = hz[h], dx = X - q.x, dy = Y - q.y; if (Z < 1 && dx * dx + dy * dy < q.r * q.r * .8 && dx * vx[i] + dy * vy[i] < 0) { if (rnd() < .5) { const a = rnd() * 6.28, m = r[i]; this.splat(X, Y, m * 4, m * 2, a, 1.3, -1, q); } t[i] = 0; break; } } // what falls on spinning metal stains it, what is thrown off gets away
      if (t[i] <= 0) continue;
      if (walls && Z < -2.8) { const wz = w.wall(X, Y); if (wz !== null && Z < wz) { this.hitWall(i, X, Y); continue; } if (Z < -9) { t[i] = 0; continue; } }
      x[i] = X; y[i] = Y; z[i] = Z;
    }
    this.live = live; if (float) this.merge();
    this.flow(dt);
  }
  land(i, p, X, Y, Z, y0) {
    const { w } = this, r = this.r[i], rnd = w.rnd, vx = this.vx[i], vy = this.vy[i], top = y0 >= w.T[p] - .03; this.t[i] = 0;
    if (!top) { if (r > .02 && Z > .5) this.splat(X, Y, r * 2.4, r * 2.4, 0, 1.2, p); return; } // side or underside
    const fast = Math.min(2.4, Math.abs(vx) * .16), s = r * (2.1 + rnd() * .9);
    this.onTop(p, X, Z, s * (1 + fast), s, 1.35); w.soak(p, X, r * 9);
    if (r > .03) { // a heavy drop breaks up: crown of specks on the floor, a few thrown up again
      for (let k = 0; k < 3; k++) { const a = rnd() * 6.28, d = s * (1.3 + rnd() * 1.6); this.onTop(p, X + Math.cos(a) * d * (1 + fast * .5), Z + Math.sin(a) * d, r * (.7 + rnd()), r * .8, 1.4); }
      if (vy < -4 && !(this.flag[i] & 1)) for (let k = 0; k < 2; k++) this.drop(X, w.T[p] + .02, Z, vx * .25 + (rnd() - .5) * 2.4, 1 + rnd() * 1.6, (rnd() - .5) * 1.6, r * .32, 1);
    }
  }
  hitWall(i, X, Y) {
    const r = this.r[i], rnd = this.w.rnd, vx = this.vx[i], vy = this.vy[i], v = Math.hypot(vx, vy), k = 1 + Math.min(2.6, v * .2), s = r * (1.5 + rnd() * 1.3), a = Math.atan2(vy, vx); this.t[i] = 0;
    this.splat(X, Y, s * k, s, a, 1.4, -1, null, true);
    for (let q = r > .016 ? 3 : 1; q--;) { const b = a + (rnd() - .5) * 1.3, d = s * (k + rnd() * 5); this.splat(X + Math.cos(b) * d, Y + Math.sin(b) * d, Math.max(.022, r * (.4 + rnd())), Math.max(.018, r * .55), b, 1.4, -1, null, true); } // specks thrown on ahead
    if (r > .022 && rnd() < .28 && this.drips.length < 70) this.drip(X, Y, r * (.8 + rnd() * .5), .2 + rnd() * 1.1, true);
  }
  /** Floating beads swallow each other when they touch. One bead a cell is enough to look right. */
  merge() {
    const { x, y, z, vx, vy, vz, r, t, grid } = this; grid.fill(-1);
    for (let i = 0; i < N; i++) if (t[i] > 0 && t[i] < 13.3 && this.next[i] < 0) { // fresh spray flies apart first
      const c = ((x[i] + 17.6) / CELL | 0) + ((y[i] + 7) / CELL | 0) * GW; if (c < 0 || c >= grid.length) continue; const j = grid[c];
      if (j < 0) { grid[c] = i; continue; }
      const d = Math.hypot(x[i] - x[j], y[i] - y[j], (z[i] - z[j]) * .5); if (d > (r[i] + r[j]) * 1.6 + .09 || r[i] > .15 || r[j] > .15) continue;
      const a = r[i] ** 3, b = r[j] ** 3, m = a + b, u = a / m; x[j] += (x[i] - x[j]) * u; y[j] += (y[i] - y[j]) * u; z[j] += (z[i] - z[j]) * u; vx[j] += (vx[i] - vx[j]) * u; vy[j] += (vy[i] - vy[j]) * u; vz[j] += (vz[i] - vz[j]) * u; r[j] = Math.cbrt(m); t[i] = 0;
    }
  }

  // ---- slow blood
  /** Blood running down. wall = on the back wall, otherwise on the front of platform p. */
  drip(x, y, wd, len, wall, p = -1) { this.drips.push({ x, y, w: wd, left: len, wall, p, v: .5 + this.w.rnd() * .9, acc: 0, wait: 0, tail: 0 }); }
  feed(p, x, amount) { // a pool takes up volume and spreads
    if (!this.level) return; let q = this.pools.find(o => o.p === p && Math.abs(o.x - x) < o.r + .25);
    if (!q) { if (this.pools.length > 24) this.pools.shift(); q = { p, x, z: (this.w.rnd() - .5) * .5 + .15, vol: 0, r: 0, drawn: 0, lean: this.w.rnd() * 6.28, next: .3 + this.w.rnd() * .5 }; this.pools.push(q); }
    q.vol += amount * (this.level === 1 ? .5 : 1); q.r = Math.min(1.5, Math.sqrt(q.vol) * .62); if (q.r < .9) q.x += (x - q.x) * .004;
  }
  flow(dt) {
    const w = this.w, rnd = w.rnd;
    for (const q of this.pools) {
      if (q.r - q.drawn > .022) { q.drawn = q.r; // small lobes creeping outwards keep the outline uneven
        for (let k = 0; k < 4; k++) { const a = q.lean + (rnd() + rnd() + rnd() - 1.5) * 4, o = q.r * (.25 + rnd() * .5), X = q.x + Math.cos(a) * o; if (X > w.L[q.p] - .1 && X < w.R[q.p] + .1) this.onTop(q.p, X, Math.max(-.8, q.z + Math.sin(a) * o * .55), q.r * (.26 + rnd() * .3) + .05, Math.min(.6, q.r * (.2 + rnd() * .22)) + .05, .5, (rnd() - .5) * .5); }
        w.soak(q.p, q.x, .6); w.soak(q.p, q.x + q.r * .6, .4); w.soak(q.p, q.x - q.r * .6, .4);
      }
      if (q.r > .34 && (q.next -= dt * (q.r - q.last > .001 ? 1.6 : 0)) < 0 && this.drips.length < 90) { // over the front edge
        q.next = .35 + rnd() * .8; const X = q.x + (rnd() - .5) * q.r * 1.5, h = w.T[q.p] - w.B[q.p];
        if (X > w.L[q.p] + .05 && X < w.R[q.p] - .05) { for (let k = 0; k < 3; k++) this.onTop(q.p, X + (rnd() - .5) * .08, .55 + k * .22, .09 + rnd() * .05, .2, 1); this.drip(X, w.T[q.p], .035 + rnd() * .035, Math.min(h, .3 + rnd() * 1.3), false, q.p); }
      }
      q.last = q.r;
    }
    for (let i = this.drips.length - 1; i >= 0; i--) {
      const d = this.drips[i]; if (d.wait > 0) { d.wait -= dt; continue; }
      if (d.left > 0) { // runs, hesitates, runs on
        const s = Math.min(d.left, d.v * dt); d.y -= s; d.left -= s; d.acc += s; d.v = Math.max(.08, d.v - dt * .25); if (rnd() < dt * 1.2) d.wait = .1 + rnd() * .4;
        while (d.acc > d.w * .55) { d.acc -= d.w * .55; this.splat(d.x, d.y + d.acc, d.w * (.95 + rnd() * .2), d.w * 1.25, 0, .85, d.p, null, d.wall); }
        if (d.left <= 0) { this.splat(d.x, d.y, d.w * 1.5, d.w * 1.8, 0, 1.1, d.p, null, d.wall); d.tail = d.wall || w.float || d.y > w.B[d.p] + .08 ? 0 : 3 + rnd() * 6 | 0; d.wait = .2; }
      } else if (d.tail-- > 0) { this.drop(d.x + (d.p === w.moving ? w.mover[0] : 0), w.B[d.p] - .03, FRONT - .12, 0, 0, 0, d.w * .62); d.wait = .25 + rnd() * .9; }
      else { this.drips[i] = this.drips[this.drips.length - 1]; this.drips.pop(); }
    }
  }
  print(p, x, z, dir, k) { this.onTop(p, x + dir * .05, z, .15, .085, k); this.onTop(p, x - dir * .13, z, .075, .07, k); }

  // ---- drawing
  draw() {
    const { x, y, z, vx, vy, vz, r, t, next, gen, ngen, mesh } = this, m = mesh.instanceMatrix.array, float = this.w.float, now = this.w.time; let o = 0;
    for (let i = 0; i < N; i++) {
      if (t[i] <= 0) continue; const j = next[i]; let dx, dy, dz, X = x[i], Y = y[i], Z = z[i], R = r[i], len;
      if (j >= 0 && t[j] > 0 && gen[j] === ngen[i]) {
        dx = x[j] - X; dy = y[j] - Y; dz = z[j] - Z; const d = Math.sqrt(dx * dx + dy * dy + dz * dz);
        if (d > LINK) next[i] = -1; else { X += dx * .5; Y += dy * .5; Z += dz * .5; len = d * .72 + R; R *= Math.max(float ? 1 : .38, 1 - d * 2.1); const k = d > 1e-5 ? 1 / d : 0; dx *= k; dy *= k; dz *= k; if (!k) dy = 1; }
      }
      if (len === undefined) {
        const v = Math.sqrt(vx[i] * vx[i] + vy[i] * vy[i] + vz[i] * vz[i]), k = float ? 1.25 + Math.sin(now * 2.2 + i) * .3 + Math.min(1.4, v * .2) : 1 + Math.min(1.9, v * .13);
        if (v > .01) { dx = vx[i] / v; dy = vy[i] / v; dz = vz[i] / v; } else { dx = dz = 0; dy = 1; } len = R * k; R /= Math.sqrt(k);
      }
      // columns: across the path, along it, and the third at right angles
      let h = Math.sqrt(dx * dx + dy * dy), ax, ay; if (h < 1e-4) { ax = 1; ay = 0; } else { ax = dy / h; ay = -dx / h; }
      m[o] = ax * R; m[o + 1] = ay * R; m[o + 2] = 0; m[o + 4] = dx * len; m[o + 5] = dy * len; m[o + 6] = dz * len;
      m[o + 8] = ay * dz * R; m[o + 9] = -ax * dz * R; m[o + 10] = (ax * dy - ay * dx) * R; m[o + 12] = X; m[o + 13] = Y; m[o + 14] = Z; m[o + 15] = 1; o += 16;
    }
    mesh.count = o / 16; mesh.visible = o > 0; const a = mesh.instanceMatrix; a.clearUpdateRanges(); a.addUpdateRange(0, o); a.needsUpdate = true;
  }
}
