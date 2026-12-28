// Where a fighter can stand and how to get from one place to the next. Every edge was flown in a small copy of the movement rules,
// with the same steering the rivals use in play, so an edge in the graph is one they can really do.
import { DT, MOVE, gravityAt, jumpSpeed } from './config.js';
import { ARENAS } from './arenas.js';

export const BODY = { run: { hw: .3, h: 1.9 }, hop: { hw: .3, h: 1.9 }, crawl: { hw: .45, h: .6 } };
export const MODES = ['run', 'runSlow', 'hop', 'hopSlow', 'crawl']; // slow: a wounded leg
const SPEED = { run: MOVE.run, hop: MOVE.hopSpeed, crawl: MOVE.crawl }, JUMP = { run: MOVE.jump, hop: MOVE.hopJump, crawl: 0 };
const STEP = .25, HOLDS = [99, 9, 4], INSET = .45; // INSET: keep this far from an edge when landing or waiting
export const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const cache = new Map();

export function getNav(id, mode) {
  const key = id + mode;
  if (!cache.has(key)) cache.set(key, build(ARENAS[id], mode));
  return cache.get(key);
}

function build(arena, key) {
  const mode = key.replace('Slow', ''), { hw, h } = BODY[mode], v = SPEED[mode] * (key === 'runSlow' ? MOVE.woundedLeg : 1), v0 = JUMP[mode] && jumpSpeed(arena, JUMP[mode]);
  const plats = arena.plats.map(p => ({ l: p.x - p.w / 2, r: p.x + p.w / 2, t: p.top, b: p.top - p.h, oneWay: p.oneWay, mover: p.id }));
  const nav = { arena, mode, v, v0, hw, h, plats, segs: [], edges: [] };
  const crane = arena.movers.find(m => m.kind === 'swing');
  nav.swing = crane ? (crane.pivotY - crane.y) * Math.sin(crane.angle) : 0;
  plats.forEach((p, plat) => {
    let cur = null;
    for (let x = p.l + .05; x < p.r; x += .05) {
      if (inSolid(nav, x, p.t) || burns(nav, x, p.t) || p.t > arena.view.y1) { cur = null; continue; }
      if (!cur) nav.segs.push(cur = { i: nav.segs.length, plat, x0: x, x1: x, y: p.t, oneWay: p.oneWay, mover: p.mover });
      cur.x1 = x;
    }
  });
  const pit = x => !segBelow(nav, x, 20) || burns(nav, x, segBelow(nav, x, 20).y);
  for (const s of nav.segs) s.pit = [pit(s.x0 - .9) ? s.x0 : -99, pit(s.x1 + .9) ? s.x1 : 99]; // ends you should not be knocked off
  nav.segs.forEach(s => { s.edges = []; nav.segs.forEach(to => to !== s && link(nav, s, to)); });
  return nav;
}

const inSolid = (nav, x, y) => nav.plats.some(p => !p.oneWay && x + nav.hw > p.l && x - nav.hw < p.r && y + nav.h > p.b + .001 && y < p.t - .001);
export const burns = (nav, x, y) => nav.arena.hazards.some(c => {
  const dx = Math.max(Math.abs(x - c.x) - nav.hw, 0), dy = Math.max(y - c.y, c.y - y - nav.h, 0);
  return dx * dx + dy * dy < (c.r + .12) ** 2;
});
/** Closest comfortable spot on a segment. */
export const spot = (s, x, shift = 0, inset = INSET) => { const m = Math.min(inset, (s.x1 - s.x0) / 2), o = s.mover ? shift : 0; return clamp(x, s.x0 + m + o, s.x1 - m + o); };
/** How close to a deadly end this is: 0 = safe, 1 = on the brink. */
export const brink = (s, x, near = 2) => clamp(1 - Math.min(x - s.pit[0], s.pit[1] - x) / near, 0, 1);
/** The move input that brings a flying fighter over lx. */
export const steer = (nav, x, lx) => clamp((lx - x) * 6 / nav.v, -1, 1);

/** Flies on from st { x, y (feet), vx, vy }, steering for lx. Returns where it lands, or null if it dies. */
export function fly(nav, st, lx, hold = 0, skip = -1, shift = 0, maxT = 5) {
  const { arena: A, plats, hw, h, v } = nav;
  let { x, y, vx, vy } = st;
  for (let n = 0; n < maxT / DT; n++) {
    const want = steer(nav, x, lx) * v;
    vx += clamp(want - vx, -MOVE.accelAir * DT, MOVE.accelAir * DT);
    if (n === hold && vy > 0) vy *= MOVE.jumpCut;
    const was = vy; vy = Math.max(vy + gravityAt(A, vy) * DT, -MOVE.maxFall);
    let nx = x + vx * DT, ny = y + (was + vy) / 2 * DT;
    for (let i = 0; i < plats.length; i++) {
      const p = plats[i], o = p.mover ? shift : 0, l = p.l + o, r = p.r + o;
      if (y >= p.t - .001 && ny <= p.t && nx > l - hw * .6 && nx < r + hw * .6 && i !== skip) {
        const s = nav.segs.find(q => q.plat === i && nx > q.x0 + o - .3 && nx < q.x1 + o + .3);
        return s ? { seg: s, x: nx, t: n * DT } : null;
      }
      if (p.oneWay || nx + hw <= l || nx - hw >= r || y >= p.t - .001) continue;
      if (ny + h > p.b && y + h <= p.b + .001) { ny = y; vy = 0; }          // head on the ceiling
      else if (ny + h > p.b) {                                               // into a wall, or eased off a corner
        const a = l - hw, b = r + hw;
        nx = x > a + .001 && x < b - .001 ? (x - a < b - x ? a : b) : x; vx = 0;
      }
    }
    x = nx; y = ny;
    if (y < A.kill.y0 + .9 || Math.abs(x) > A.kill.x1 - .5 || burns(nav, x, y)) return null;
  }
  return null;
}

function link(nav, s, to) {
  const { v, v0 } = nav, shifts = s.mover || to.mover ? [-nav.swing, 0, nav.swing] : [0];
  const lands = (x, y, vx, vy, hold, skip) => { // worst case over the crane's swing and the speed at take-off, or 0
    let worst = 0;
    for (const o of shifts) for (const u of vx) {
      const sx = x + (s.mover ? o : 0), hit = fly(nav, { x: sx, y, vx: u, vy }, spot(to, sx, o), hold, skip, o);
      if (hit?.seg !== to) return 0;
      const oo = to.mover ? o : 0;
      if (hit.x < to.x0 + oo - .05 || hit.x > to.x1 + oo + .05) return 0;
      worst = Math.max(worst, hit.t);
    }
    return worst;
  };
  const scan = (kind, y, vx, vy, holds, skip, run = 0) => {
    if (kind === 'jump' && to.y > s.y + v0 * v0 / -2 / nav.arena.gravity) return;
    let cur = null;
    const n = Math.max(1, Math.round((s.x1 - s.x0) / STEP));
    for (let i = 0; i <= n; i++) {
      const x = s.x0 + (s.x1 - s.x0) * i / n;
      let best = null;
      for (const hold of holds) {
        const t = lands(x, y, vx, vy, hold, skip) && (!run || lands(x - run * .25, y, vx, vy, hold, skip)); // a run-up may end a step early
        if (t && (!best || t < best.t - .05)) best = { t, hold };
      }
      if (!best) { cur = null; continue; }
      if (cur?.hold === best.hold) { cur.x1 = x; cur.time = Math.max(cur.time, best.t); }
      else s.edges.push(cur = { from: s, to, kind, run, x0: x, x1: x, hold: best.hold, time: best.t });
    }
  };
  if (v0) {
    const n = s.edges.length;
    scan('jump', s.y, [0, v, -v], v0, HOLDS, -1);
    if (s.edges.length === n) for (const run of [-1, 1]) scan('jump', s.y, [run * v, run * v * .85], v0, [99], -1, run); // only with a run-up
  }
  if (!v0 && !to.oneWay && to.y - s.y > .3 && to.y - s.y <= MOVE.ledge) for (const dir of [-1, 1]) { // without legs: pull up by the arms
    const x = dir > 0 ? s.x1 : s.x0, p = nav.plats[to.plat], edge = dir > 0 ? p.l : p.r;
    if (Math.abs(x + dir * nav.hw - edge) < .12 && Math.abs((dir > 0 ? to.x0 : to.x1) - edge) < .3) s.edges.push({ from: s, to, kind: 'climb', dir, x0: x, x1: x, hold: 0, time: (to.y - s.y) / MOVE.haul + .3 });
  }
  if (s.oneWay) scan('drop', s.y - .05, [0, v, -v], 0, [0], s.plat);
  if (to.y < s.y) for (const dir of [-1, 1]) {
    const x = dir < 0 ? s.x0 - .02 : s.x1 + .02, p = nav.plats[s.plat];
    if (Math.abs(x - (dir < 0 ? p.l : p.r)) > .1 || inSolid(nav, x + dir * .3, s.y)) continue; // blocked, or it ends at a hazard
    const t = lands(x + dir * nav.hw * .6, s.y - .01, [dir * v, dir * v * .5], 0, 0, -1);
    if (t) s.edges.push({ from: s, to, kind: 'fall', dir, x0: x, x1: x, hold: 0, time: t });
  }
}

/** The segment under these feet, or null in the air. */
export function segAt(nav, x, feet, shift = 0) {
  let best = null;
  for (const s of nav.segs) {
    const o = s.mover ? shift : 0, d = feet - s.y;
    if (d > -.5 && d < .45 && x > s.x0 + o - .5 && x < s.x1 + o + .5 && (!best || Math.abs(d) < Math.abs(feet - best.y))) best = s;
  }
  return best;
}
/** The segment something at this height would fall on. */
export function segBelow(nav, x, y) {
  let best = null;
  for (const s of nav.segs) if (s.y <= y + .4 && x > s.x0 - .35 && x < s.x1 + .35 && (!best || s.y > best.y)) best = s;
  return best;
}

/** Fastest way from one spot to every segment: { time, x (where you arrive), edge }[] by segment index. cost(edge) adds seconds. */
export function routes(nav, from, x, cost) {
  const out = nav.segs.map(() => ({ time: Infinity, x: 0, edge: null })), done = new Set();
  out[from.i] = { time: 0, x, edge: null };
  for (;;) {
    let s = null;
    for (const q of nav.segs) if (!done.has(q) && out[q.i].time < Infinity && (!s || out[q.i].time < out[s.i].time)) s = q;
    if (!s) return out;
    done.add(s);
    for (const e of s.edges) {
      const at = out[s.i], tx = clamp(at.x, e.x0, e.x1), time = at.time + Math.abs(tx - at.x) / nav.v + e.time + .12 + (cost ? cost(e) : 0);
      if (time < out[e.to.i].time) out[e.to.i] = { time, x: spot(e.to, tx), edge: e };
    }
  }
}
/** First edge of the way to a segment, or null when already on it. */
export function firstEdge(out, to) { let e = null; for (let s = to; out[s.i].edge; s = e.from) e = out[s.i].edge; return e; }

/** Is the straight line free of scenery? Thin platforms stop bullets too. */
export function clear(nav, x0, y0, x1, y1, shift = 0) {
  for (const p of nav.plats) {
    const o = p.mover ? shift : 0;
    let a = 0, b = 1;
    for (const [s, d, lo, hi] of [[x0, x1 - x0, p.l + o, p.r + o], [y0, y1 - y0, p.b, p.t]]) {
      if (Math.abs(d) < 1e-9) { if (s < lo || s > hi) { b = -1; break; } continue; }
      const u = (lo - s) / d, w = (hi - s) / d;
      a = Math.max(a, Math.min(u, w)); b = Math.min(b, Math.max(u, w));
    }
    if (a < b) return false;
  }
  return true;
}
