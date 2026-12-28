// What the effects know about an arena: where things can land, what the surfaces are made of, how light the air is, and where moving scenery rests.
import { ARENAS, ARENA_IDS } from '../sim/arenas.js';
import { makeRng } from '../sim/config.js';
import { FRONT } from '../gfx.js';

export const DEPTH = .8; // the blood map stores a platform's top above its front edge: one unit of depth is this much height (see dress() in gfx.js)
export const topY = (top, z) => top + (FRONT - z) * DEPTH;

// amb: colour of smoke and dust in this light. mats: one per platform, in the order of arenas.js. walls: [x0, x1, y0, y1, z] pieces of back wall that take blood.
const LOOK = {
  locker: { amb: [.36, .47, .43], mats: 'tile tile grate grate grate grate grate tile tile', walls: [[-13, 13, -1, 12, -4.2]] },
  roofs: { amb: [.3, .3, .52], mats: 'stone stone metal metal metal metal', walls: [] },
  train: { amb: [.86, .6, .46], mats: 'metal metal wood wood metal metal wood wood', walls: [] },
  sawmill: { amb: [.8, .87, .95], mats: 'snow snow wood wood wood wood wood wood', walls: [] },
  orbit: { amb: [.36, .43, .52], mats: 'metal metal metal metal metal metal metal', walls: [[-14.6, -10.2, -3, 11, -2.95], [-4.1, -3.1, -3, 11, -2.95], [3.95, 4.85, -3, 11, -2.95], [-12.6, 5.4, -1.5, .3, -2.9], [-12.6, 5.4, 8.7, 10.9, -2.9]] },
};
// colour of dust and chips, how much of a bullet's strike is sparks (1) or dust (0)
export const SURF = {
  tile: { dust: [.85, .9, .86], chip: [.55, .64, .58], spark: .35 }, grate: { dust: [.5, .55, .55], chip: [.3, .34, .36], spark: 1 }, stone: { dust: [.55, .55, .75], chip: [.16, .17, .26], spark: .4 }, metal: { dust: [.6, .6, .62], chip: [.3, .32, .36], spark: 1 },
  wood: { dust: [.72, .55, .38], chip: [.36, .19, .08], spark: .15 }, snow: { dust: [1, 1, 1.05], chip: [.85, .9, .96], spark: .1 } };

export class World {
  constructor() { this.rnd = makeRng(5); this.L = this.R = this.T = this.B = new Float32Array(0); this.mover = [0, 0, 0]; this.time = 0; this.load(ARENA_IDS[0]); }
  load(id) {
    const a = this.def = ARENAS[id], look = LOOK[id], n = a.plats.length, f = g => Float32Array.from(a.plats, g);
    this.id = id; this.n = n; this.L = f(p => p.x - p.w / 2); this.R = f(p => p.x + p.w / 2); this.T = f(p => p.top); this.B = f(p => p.top - p.h);
    this.mats = look.mats.split(' '); this.amb = look.amb; this.walls = look.walls; this.gravity = a.gravity; this.float = a.gravity > -10; this.pull = a.pull; this.wind = id === 'train' ? -1.1 : id === 'sawmill' ? .35 : id === 'roofs' ? .25 : 0;
    this.killY = a.kill.y0; this.moving = a.plats.findIndex(p => p.id && a.movers.some(m => m.id === p.id && m.kind === 'swing')); this.rest = this.moving >= 0 ? [a.plats[this.moving].x, a.plats[this.moving].top] : null;
    this.wet = Array.from({ length: n }, (_, i) => new Float32Array(Math.ceil((this.R[i] - this.L[i]) / .15) + 1)); this.mover = [0, 0, 0]; this.time = 0;
  }
  step(sim) {
    this.time = sim.time; const m = this.moving >= 0 && sim.movers?.[this.def.plats[this.moving].id]; if (!m) return;
    const [x, y] = this.rest; this.mover[0] = m.x - x; this.mover[1] = m.y - y; this.mover[2] = m.a ?? 0; const p = this.def.plats[this.moving], i = this.moving; // small swing: the box follows, the tilt only matters for stains
    this.L[i] = m.x - p.w / 2; this.R[i] = m.x + p.w / 2; this.T[i] = m.y; this.B[i] = m.y - p.h;
  }
  /** Platform whose inside holds the point, or -1. */
  inside(x, y) { const { L, R, T, B, n } = this; for (let i = 0; i < n; i++) if (y < T[i] && y > B[i] && x > L[i] && x < R[i]) return i; return -1; }
  /** Platform crossed from above when falling from y0 to y, or -1. */
  under(x, y, y0) { const { L, R, T, n } = this; for (let i = 0; i < n; i++) if (y < T[i] && y0 >= T[i] - .02 && x > L[i] && x < R[i]) return i; return -1; }
  /** First platform below a point: [index, distance]. */
  floor(x, y, reach = 99) { let best = -1, d = reach; for (let i = 0; i < this.n; i++) if (x > this.L[i] && x < this.R[i] && y >= this.T[i] - .15 && y - this.T[i] < d) { d = y - this.T[i]; best = i; } this.gap = d; return best; }
  wall(x, y) { for (const w of this.walls) if (x > w[0] && x < w[1] && y > w[2] && y < w[3]) return w[4]; return null; }
  /** The crane keeps its stains in the place where it rests. Writes this.sx, this.sy, this.sr. */
  toRest(x, y, plat) {
    this.sx = x; this.sy = y; this.sr = 0; if (plat < 0 || plat !== this.moving) return;
    const [rx, ry] = this.rest, a = this.sr = -this.mover[2], c = Math.cos(a), s = Math.sin(a), dx = x - rx - this.mover[0], dy = y - ry - this.mover[1]; this.sx = rx + c * dx - s * dy; this.sy = ry + s * dx + c * dy;
  }
  /** Remembers where the floor is wet, for footprints. */
  soak(i, x, k) { const c = Math.floor((x - this.L[i]) / .15), w = this.wet[i]; if (c >= 0 && c < w.length) w[c] = Math.min(4, w[c] + k); }
  wetness(i, x) { const c = Math.floor((x - this.L[i]) / .15), w = this.wet[i]; return c >= 0 && c < w.length ? w[c] : 0; }
}
