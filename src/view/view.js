// Everything you see. main.js talks only to createView(); effects.js gets the stage. See BLUEPRINT.md for the calls, additions below.
//
// Additions for the interface:
//   view.load(arena, ids, sim?)   pass the new round's sim to place the fighters at once
//   view.focus(i)                 the fighter the camera favours (default: 'you', or nobody)
//   view.stats                    { ms, fps, draws, tris, programs, quality, size }
// The stage, for effects:
//   stage.scene                   add objects once and keep them. Never add, remove or hide a light.
//   stage.flash(x, y, color, strength, seconds, { z, range, id })   light from the fixed pool. The same id renews one light (jet flames).
//   stage.shake(amount)           0..1, adds up and fades. Pistol .06, rocket .7
//   stage.blood                   stamp / pool / smear / wall in world coordinates. Blood on rollers, saws and the crane sticks to them.
//   stage.arena, stage.movers     arena data, and the movers at the drawn moment
//   stage.fighters[i]             { x, y, dir, uniforms, parts, tip(): [x, y, a] end of the held weapon, splash(k) }
//   stage.q.particles             0..1, how many particles this quality wants. shared.uTime (gfx.js) is the scene clock.
// The view draws fighters, held weapons and worn utilities (jetpack on the back, shield in front when blocking). Effects draws all the rest.
import * as THREE from 'three';
import { Stage, shared } from '../gfx.js';
import { buildMap } from '../maps.js';
import { createFighter, ROSTER, PARTS } from '../fighter.js';
import * as items from '../items.js';
import { ARENAS, ARENA_IDS } from '../sim/arenas.js';
import { createCamera } from './camera.js';
import { createPlate } from './scene-plate.js';
import { createEffects } from './effects.js';
import { createAuto } from './auto-quality.js';

const breathe = () => new Promise(r => setTimeout(r)), wrap = v => v - Math.PI * 2 * Math.round(v / (Math.PI * 2));
const LANE = { you: .45, blue: .08, green: .8, pink: -.26 }; // each fighter keeps to its own depth, so bodies pass each other instead of merging
const blank = () => ({ parts: Object.fromEntries(PARTS.map(p => [p, {}])), weapon: null, _w: {} });
/** Copies what drawing needs, so the simulation can move on. */
function snap(to, f, mad) {
  Object.assign(to, { x: f.x, y: f.y, dir: f.dir, alive: f.alive, aim: f.aim, mode: f.mode, ground: f.onGround, blocking: f.blocking, jetting: f.jetting, utility: f.utility?.id, mad });
  to.weapon = f.weapon && f.weapon.id !== 'limb' ? Object.assign(to._w, { id: f.weapon.id, x: f.weapon.x, y: f.weapon.y, a: f.weapon.a }) : null;
  for (const p of PARTS) { const s = f.parts[p], d = to.parts[p]; d.x = s.x; d.y = s.y; d.a = s.a; d.hp = s.hp; d.max = s.max; d.state = s.state; d.root = s.root; }
  return to;
}

export async function createView(canvas, { quality = 'auto' } = {}) {
  const size = () => [canvas.clientWidth || innerWidth, canvas.clientHeight || innerHeight, devicePixelRatio || 1];
  const stage = new Stage(canvas, ...size(), 'high'), gl = stage.renderer.getContext(), camera = createCamera(stage), plate = createPlate(stage);
  const gpuName = gl.getParameter(gl.getExtension('WEBGL_debug_renderer_info')?.UNMASKED_RENDERER_WEBGL ?? gl.RENDERER).replace(/^ANGLE \([^,]*, |\s*(Direct3D|\(0x|OpenGL).*$/g, '');
  const effects = createEffects(stage, items, { drawHeld: false }), maps = {}, crew = {};
  let map = null, list = [], hero = 0, fresh = true, clock = 0, slow = 1, dark = 0, drama = 0, auto = null, settings = { gore: 2, shake: 1, flashes: 1 }, movers = [{}, {}];
  const stats = { ms: 0, fps: 0, draws: 0, tris: 0, programs: 0, quality: '', size: [] };

  function hire(id) {
    const f = createFighter({ ...ROSTER[id], seed: 1 + Object.keys(ROSTER).indexOf(id) * 3 }); f.id = id; f.a = blank(); f.b = blank(); f.mad = 0; f.held = {}; f.worn = {}; f.root.visible = false; f.root.position.z = LANE[id]; stage.scene.add(f.root);
    for (const [k, def] of Object.entries(items.ITEMS)) { const g = items.makeItem(k), cls = def[0]; g.rotation.order = 'ZYX'; if (cls === 'utility') { f.worn[k] = g; wear(f, k, g); } else f.held[k] = g; }
    f.tip = () => { const w = f.b.weapon, g = w && f.held[w.id], m = g?.userData.muzzle ?? [0, 0]; if (!g) return [f.x, f.y + .4, f.b.aim]; const s = f.b.dir, c = Math.cos(g.rotation.z), n = Math.sin(g.rotation.z); return [g.position.x + c * m[0] * s - n * m[1], g.position.y + n * m[0] * s + c * m[1], g.rotation.z + (s < 0 ? Math.PI : 0)]; };
    return f;
  }
  /** Utilities ride on the torso: the jetpack on the back, small things at the belt. */
  function wear(f, k, g) { if (k === 'jetpack') { g.position.set(-.33, .36, 0); g.rotation.y = Math.PI / 2; } else { g.scale.setScalar(k === 'grenade' || k === 'patch' ? .8 : .55); g.position.set(-.06, .02, .27); g.rotation.set(0, 0, k === 'trap' ? 1.4 : -.4); } }

  /** Hangs the held weapon and the worn utility on the fighter, between two steps. */
  function dressUp(f, k) {
    const w = f.b.weapon, v = f.a.weapon?.id === w?.id && f.a.dir === f.b.dir ? f.a.weapon : w, g = w && f.held[w.id], u = f.worn[f.b.utility], back = f.b.dir < 0;
    if (g !== f.gun) { f.gun?.removeFromParent(); if (g) f.root.add(g); f.gun = g; }
    if (u !== f.gear) { f.gear?.removeFromParent(); if (u) f.parts.torso.add(u); f.gear = u; }
    if (g) { g.position.set(v.x + (w.x - v.x) * k, v.y + (w.y - v.y) * k, .06); g.rotation.set(0, back ? Math.PI : 0, v.a + wrap(w.a - v.a) * k - (back ? Math.PI : 0)); effects.dress(g, f.sim); }
    if (u && f.b.utility === 'shield') { const on = f.b.blocking, a = back ? Math.PI - f.b.aim : f.b.aim, r = on ? a - f.parts.torso.rotation.z * f.b.dir : 0; u.scale.setScalar(on ? 1 : .8); u.rotation.set(0, on ? 0 : Math.PI, r); u.position.set(on ? .34 * Math.cos(r) : 0, on ? .42 + .34 * Math.sin(r) : .2, on ? .1 : 0); }
    if (u) effects.dress(u, f.sim);
  }
  /** Dark spots under the feet, or under the body of whoever lies down. They shrink away as the fighter leaves the floor. */
  function ground() {
    const W = effects.world, feet = shared.uFeet.value; let n = 0;
    const spot = (x, y, z, k, reach) => { const i = W.floor(x, y, reach), v = feet[n++]; if (i < 0 || W.gap > reach) return void (v.w = 0); const [X, Y] = stage.blood.rest(x, W.T[i]); v.set(X, i === W.moving ? Y : W.T[i], z, k * (1 - Math.max(0, W.gap) / reach)); };
    for (const f of list) { const P = f.parts, up = f.b.alive && f.b.mode !== 'crawl', Z = f.root.position.z; for (const s of 'RL') { const l = up && P['leg' + s + '2'], g = f.gone.has('leg' + s + '2') || f.b.parts['leg' + s + '2'].state === 'gone'; if (l && !g) spot(l.position.x + Math.sin(l.rotation.z) * .42, l.position.y - Math.cos(l.rotation.z) * .48 + .05, Z + l.position.z, .8, 1.5); else { const t = s === 'R' ? P.torso : P.head; spot(t.position.x, t.position.y, Z, up ? 0 : .75, .9); } } }
    while (n < 8) feet[n++].w = 0;
  }
  function react(e) {
    const f = list[e.fighter], by = list[e.by];
    if (e.t === 'hit' && f) { f.struck(e.part, e.dmg); if (by && by !== f && /blade|blunt|saw/.test(e.kind) && Math.hypot(by.b.x - e.x, by.b.y - e.y) < 2.6) by.splash(.02 + e.dmg * .0012); }
    if (e.t === 'sever') { for (const o of list) if (o !== f && Math.hypot(o.b.x - e.x, o.b.y - e.y) < 2.2) o.splash(.09); if (by && by !== f) by.cheer(1.1); }
    if (e.t === 'death') { if (by && by !== f) by.cheer(2); if (list.filter(o => o.b.alive).length <= 1) camera.finish({ x: f.b.x, y: f.b.y }); }
    if (e.t === 'shot' || e.t === 'swing' || e.t === 'kick') { const o = by ?? f; if (o) o.mad = .5; }
  }
  function choose(name) { stage.setQuality(name, ...size()); for (const m of Object.values(maps)) for (const [o, n] of m.drifts) o.geometry.instanceCount = Math.ceil(n * stage.q.particles); if (map) plate.use(stage.q.predraw ? map : null); effects.quality?.(name); }
  const guess = () => /nvidia|geforce|rtx|gtx|radeon rx|radeon pro|apple m|arc\(tm\) a/i.test(gpuName) ? 'high' : /intel|uhd|iris|basic|swiftshader|llvmpipe/i.test(gpuName) ? 'low' : 'medium';
  /** 'auto' starts with what suits the card and follows how fast it really runs. */
  function set(name) { const top = guess(); auto = name === 'auto' ? createAuto(top) : null; auto?.rest(); choose(auto ? top : name); }

  const view = {
    stage, gpuName, stats, camera,
    async preload(onProgress = () => {}) {
      let n = 0; const all = 5 + ARENA_IDS.length * 2 + 1, tell = async () => { onProgress(Math.min(1, ++n / all)); await breathe(); }; await document.fonts?.ready;
      for (const id in ROSTER) { crew[id] ??= hire(id); await tell(); }
      const shelf = new THREE.Group(); for (const id in items.ITEMS) shelf.add(items.makeItem(id, { line: true })); shelf.position.set(0, 3, 0); await effects.preload?.(); await tell();
      for (const id of ARENA_IDS) { if (!maps[id]) { maps[id] = buildMap(stage, id); } await tell(); }
      // Draw every map once with everything on show: compiles, uploads and shadow programs all happen here.
      stage.scene.add(shelf); for (const f of Object.values(crew)) { f.reset(); f.root.visible = true; for (const id in f.held) f.root.add(f.held[id]); for (const id in f.worn) f.parts.torso.add(f.worn[id]); }
      for (const id of ARENA_IDS) { const m = maps[id]; stage.look(m.look); stage.scene.add(m.root); await stage.compile(); m.tick(0, 0, {}); stage.frame(0, 4, 14); stage.blood.put(0, -99, .1); stage.blood.dry(1); stage.render(); m.root.removeFromParent(); await tell(); }
      stage.scene.remove(shelf); for (const f of Object.values(crew)) { f.root.visible = false; for (const g of [...Object.values(f.held), ...Object.values(f.worn)]) g.removeFromParent(); }
      set(quality); onProgress(1);
    },
    load(id, ids = Object.keys(ROSTER), sim) {
      map?.root.removeFromParent(); map = maps[id]; stage.scene.add(map.root); for (const v of shared.uFeet.value) v.w = 0; stage.arena = { id, ...ARENAS[id] }; stage.look(map.look); stage.trauma = 0;
      stage.blood.clear(); stage.blood.movers = []; stage.blood.plats = ARENAS[id].plats.map(p => [p.x, p.top, p.w, p.h]); if (settings.gore) map.stains(); movers = [{}, {}];
      for (const f of Object.values(crew)) f.root.visible = false; list = stage.fighters = ids.map(i => crew[i] ??= hire(i));
      list.forEach((f, i) => { const [x, y] = ARENAS[id].spawns[i] ?? [0, 0]; f.reset(x > 0 ? -1 : 1); f.mad = 0; f.root.visible = false; f.x = f.b.x = x; f.y = f.b.y = y + .9; f.b.alive = true; f.b.aim = 0; });
      hero = ids.indexOf('you'); fresh = true; slow = 1; dark = 1; drama = 0; map.tick(clock, 0, {}); plate.use(stage.q.predraw ? map : null); effects.load?.(id, ids); if (sim) view.step(sim); camera.load(ARENAS[id], list.map(f => f.b), hero); auto?.rest();
    },
    step(sim) {
      sim.fighters.forEach((s, i) => { const f = list[i]; if (!f) return; f.sim = s; [f.a, f.b] = [f.b, f.a]; f.mad = Math.max(0, f.mad - 1 / 60); snap(f.b, s, f.mad > 0); if (fresh) { snap(f.a, s, false); f.root.visible = true; } });
      movers.reverse(); for (const [k, m] of Object.entries(sim.movers ?? {})) { movers[1][k] = Object.assign(movers[1][k] ?? {}, m); if (fresh) movers[0][k] = { ...m }; }
      fresh = false; for (const e of sim.events) react(e); effects.step?.(sim);
    },
    frame(dt, alpha = 1) {
      const t0 = performance.now(), d = Math.min(dt, .1), s = d * slow; clock += s; const better = auto?.judge(dt); if (better) choose(better); stage.update(s);
      // a new arena opens out of black; the last kill in slow motion closes in at the edges
      if (map) { const u = stage.grade.uniforms, g = map.look.grade; dark = Math.max(0, dark - d * 2.6); u.dim.value = dark * dark; if (slow > 0) drama += ((slow < 1 ? 1 : 0) - drama) * Math.min(1, d * 6); u.vig.value = (g.vig ?? .85) + drama * .7; u.ca.value = .0007 + drama * .0016; }
      const now = stage.movers = {}; for (const k in movers[1]) { const a = movers[0][k] ?? movers[1][k], b = movers[1][k]; now[k] = { ...b }; if (a.active === b.active && Math.abs(a.x - b.x) < 3) for (const q of ['x', 'y', 'a']) if (b[q] !== undefined) now[k][q] = a[q] + (b[q] - a[q]) * alpha; }
      map?.tick(clock, s, now); if (!fresh) for (const f of list) { f.sync(f.a, f.b, alpha, s, clock, stage.q.line); dressUp(f, alpha); } if (!fresh) ground();
      if (map) camera.update(d, list.map(f => f.b), hero); effects.frame?.(s, alpha, stage.camera); plate.update(list); stage.render();
      const i = stage.renderer.info; stats.ms += (performance.now() - t0 - stats.ms) * .1; stats.fps += (1 / Math.max(dt, .001) - stats.fps) * .05; stats.draws = i.render.calls; stats.tris = i.render.triangles; stats.programs = i.programs.length; stats.quality = stage.quality; stats.size = stage.size;
    },
    focus(i) { hero = i; }, slowmo(k) { slow = k; },
    screenToWorld(px, py) { const c = stage.camera, r = canvas.getBoundingClientRect(), v = new THREE.Vector3((px - r.left) / r.width * 2 - 1, 1 - (py - r.top) / r.height * 2, .5).unproject(c).sub(c.position); const k = -c.position.z / v.z; return { x: c.position.x + v.x * k, y: c.position.y + v.y * k }; },
    worldToScreen(x, y) { const r = canvas.getBoundingClientRect(), v = new THREE.Vector3(x, y, 0).project(stage.camera); return { x: r.left + (v.x + 1) / 2 * r.width, y: r.top + (1 - v.y) / 2 * r.height }; },
    setQuality: set,
    settings(s) { Object.assign(settings, s); shared.uClean.value = settings.gore ? 0 : 1; stage.flashK = settings.flashes; camera.settings(settings); effects.settings?.(settings); },
    resize() { stage.setQuality(stage.quality, ...size()); if (map) plate.use(stage.q.predraw ? map : null); },
    free() { effects.free?.(); plate.free(); stage.free(); },
  };
  view.settings({}); return view;
}
