// Frames the living fighters with the player favoured, never leaves the arena's view box, shakes on impact and closes in on the last kill.
import { MathUtils } from 'three';
const clamp = MathUtils.clamp, TILT = .16, NEAR = 8.6;

/** Critically damped follow: no overshoot, so nothing swings back at the viewer. */
function follow(o, to, time, dt) { const w = 2 / time, x = w * dt, e = 1 / (1 + x + .48 * x * x + .235 * x * x * x), d = o.v - to, t = (o.s + w * d) * dt; o.s = (o.s - w * t) * e; o.v = to + (d + t) * e; return o.v; }

export function createCamera(stage) {
  const x = { v: 0, s: 0 }, y = { v: 4, s: 0 }, h = { v: 12, s: 0 }; let box = null, end = null, time = 0, lead = 0, rise = 0, shake = 1, zoom = 0, seen = []; // seen: where each fighter was and how fast it moves, to be there before a jump is
  /** The largest view that fits the arena, and the closest legal centre for a view this tall. */
  const tallest = () => Math.min(box.y1 - box.y0, (box.x1 - box.x0) / stage.camera.aspect);
  const inside = (cx, cy, H) => { const W = H * stage.camera.aspect / 2, m = (a, b, r, c) => b - a <= 2 * r ? (a + b) / 2 : clamp(c, a + r, b - r); return [m(box.x0, box.x1, W, cx), m(box.y0, box.y1, H / 2, cy)]; };
  function goal(list, hero) {
    const alive = list.filter(f => f.alive), a = stage.camera.aspect, me = list[hero]?.alive ? list[hero] : null;
    if (end) { // the last victim and the winner, as close as both fit. If they do not, the winner counts.
      const w = alive[0] ?? end, H = clamp(Math.max((Math.abs(end.x - w.x) + 4.4) / a, Math.abs(end.y - w.y) + 4.6), 6.4, tallest()), W = H * a / 2;
      return [clamp((end.x + w.x) / 2, w.x - W + 2, w.x + W - 2), clamp((end.y + w.y) / 2 + .4, w.y - H / 2 + 2, w.y + H / 2 - 1.8), H];
    }
    let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9;
    for (const f of alive) for (const t of [0, .3]) {
      const mx = f === me ? 4.2 : 1.8, lo = f === me ? 2.8 : 1.9, up = f === me ? 3.4 : 2, s = seen[list.indexOf(f)], fx = clamp(f.x + (s?.vx ?? 0) * t, box.x0 + 1, box.x1 - 1), fy = clamp(f.y + (s?.vy ?? 0) * t, box.y0 + 1, box.y1 - 1);
      x0 = Math.min(x0, fx - mx); x1 = Math.max(x1, fx + mx); y0 = Math.min(y0, fy - lo); y1 = Math.max(y1, fy + up);
    }
    if (!alive.length) return [x.v, y.v, h.v];
    const H = clamp(Math.max(y1 - y0, (x1 - x0) / a), NEAR, tallest()); let cx = (x0 + x1) / 2, cy = (y0 + y1) / 2 - H * .04; // a little extra floor, where the display strip sits
    if (me) {
      const W = H * a / 2, hold = (c, lo, hi, r) => hi - lo > 2 * r ? c : clamp(c, hi - r, lo + r); // leaning towards you must not push a rival out of the picture: nobody shoots from out there
      cx = hold(cx + (me.x - cx) * .3 + lead, x0 + .7, x1 - .7, W); cy = hold(cy + (me.y + .6 - cy) * .18 + rise, y0 + .7, y1 - .9, H / 2);
      cx = clamp(cx, me.x - W + 2.4, me.x + W - 2.4); cy = clamp(cy, me.y - H / 2 + 2, me.y + H / 2 - H * .24);
    }
    return [cx, cy, H];
  }
  const cam = {
    x: 0, y: 4, height: 12,
    load(arena, list, hero) { box = arena.view; end = null; lead = rise = 0; seen = []; const g = goal(list, hero), H = Math.min(tallest(), g[2] * 1.12); [x.v, y.v] = inside(g[0], g[1], H); h.v = zoom = H; x.s = y.s = h.s = 0; },
    settings(s) { shake = s.shake ?? shake; },
    /** Slow push-in on the last kill. at = where the victim fell. */
    finish(at) { end ??= { x: at.x, y: Math.max(at.y, box.y0 + 1.5) }; },
    update(dt, list, hero) {
      time += dt; const me = list[hero];
      list.forEach((f, i) => { const s = seen[i] ??= { x: f.x, y: f.y, vx: 0, vy: 0 }, k = Math.min(1, dt * 12); if (dt > 0) { s.vx += (clamp((f.x - s.x) / dt, -12, 12) - s.vx) * k; s.vy += (clamp((f.y - s.y) / dt, -12, 12) - s.vy) * k; } s.x = f.x; s.y = f.y; });
      if (me?.alive) { const k = 1 - Math.exp(-dt * 2.2); lead += (Math.cos(me.aim) * 1.5 - lead) * k; rise += (Math.sin(me.aim) * .8 - rise) * k; }
      const [gx, gy, gh] = goal(list, hero), slow = end ? 1.5 : 1; if (gh > zoom || gh < zoom * .88 || end) zoom = gh; follow(h, zoom, (zoom > h.v ? .4 : 1.6) * slow, dt); h.v = Math.min(h.v, tallest()); // zooming moves the aim point under a still mouse: out at once, back in rarely
      const [ix, iy] = inside(gx, gy, h.v); follow(x, ix, .42 * slow, dt); follow(y, iy, .5 * slow, dt);
      const w = end && list.find(f => f.alive), W = h.v * stage.camera.aspect / 2; if (w) x.v = clamp(x.v, w.x - W + 1, w.x + W - 1); // however fast the winner moves
      const [cx, cy] = inside(x.v, y.v, h.v);
      const s = stage.trauma ** 2 * shake * .034 * h.v, dx = s * (Math.sin(time * 61) * .6 + Math.sin(time * 97 + 1) * .4), dy = s * (Math.sin(time * 73 + 2) * .6 + Math.sin(time * 109 + 4) * .4);
      stage.frame(cx + dx, cy + dy, h.v, TILT); stage.camera.rotateZ(s * .02 * Math.sin(time * 53)); stage.camera.updateMatrixWorld();
      cam.x = cx; cam.y = cy; cam.height = h.v;
    },
  };
  return cam;
}
