// Effects test page: item sheet, staged moments from the real simulation laid out as frame sequences, and a cost benchmark.
import * as THREE from 'three';
import { Stage, V, makeEnv } from '../gfx.js';
import { makeItem, ITEMS } from '../items.js';
import * as items from '../items.js';
import { buildMap } from '../maps.js';
import { createFighter, ROSTER } from '../fighter.js';
import { createSim } from '../sim/sim.js';
import { ARENAS } from '../sim/arenas.js';
import { hurt, sever, kill, blast } from '../sim/combat.js';
import { createEffects } from './effects.js';

const canvas = document.querySelector('canvas'), DT = 1 / 60;
const copy = f => ({ x: f.x, y: f.y, parts: Object.fromEntries(Object.entries(f.parts).map(([k, p]) => [k, { x: p.x, y: p.y, a: p.a }])) });

const FAR = { locker: [[-10, 3.1], [10, 2.7], [6, 6.1]], roofs: [[-10, 3.5], [10, 5], [6, 5]], train: [[10.8, .15], [9.6, .15], [7.2, 3.6]], sawmill: [[10, 5.9], [10.5, 3], [-10, 1.95]], orbit: [[8.6, -.7], [7, 3.7], [7.4, -.7]] };
class Rig {
  static async make(arena, spots, { w = 640, h = 400, dpr = 1.5, seed = 3, drops = false, gore = 2 } = {}) {
    const r = new Rig(), keep = ARENAS[arena].spawns; if (spots) ARENAS[arena].spawns = [...spots, ...FAR[arena]].slice(0, 4);
    r.stage = window.rig?.stage ?? new Stage(canvas, w, h, dpr); r.stage.setQuality('still', w, h, dpr); window.rig?.close(); r.fx = window.rig?.fx ?? createEffects(r.stage, items); window.rig = r;
    r.sim = await createSim({ seed, arena }); ARENAS[arena].spawns = keep; if (!drops) r.sim.drops.update = () => {};
    r.map = buildMap(r.stage, arena); r.stage.scene.add(r.map.root); r.stage.look(r.map.look); r.stage.blood.plats = ARENAS[arena].plats.map(p => [p.x, p.top, p.w, p.h]); r.stage.blood.movers.length = 0; r.stage.blood.clear(); r.map.stains(); r.fx.load(arena); r.fx.settings({ gore });
    r.men = r.sim.fighters.map((f, i) => { const m = createFighter({ ...ROSTER[f.id], seed: i + 2 }); r.stage.scene.add(m.root); return m; }); r.prev = r.sim.fighters.map(copy); r.t = 0; r.in = [{}, {}, {}, {}];
    r.who = spots ? spots.map(([x]) => r.sim.fighters.reduce((a, b) => Math.abs(b.x - x) < Math.abs(a.x - x) ? b : a).index) : [0, 1, 2, 3]; for (let i = 0; i < 20; i++) r.step(); r.draw(); return r;
  }
  close() { this.map.root.removeFromParent(); for (const m of this.men) m.root.removeFromParent(); this.sim.free(); }
  step(n = 1) { for (; n--;) { this.prev = this.sim.fighters.map(copy); this.sim.step(this.in); this.force?.(); this.force = null; this.fx.step(this.sim); for (const e of this.sim.events) if (e.t === 'hit') this.men[e.fighter].struck(e.part, e.dmg); this.t += DT; } }
  draw(alpha = 1, dt = DT) { this.map.tick(this.sim.time, dt, this.sim.movers); this.sim.fighters.forEach((f, i) => this.men[i].sync(this.prev[i], f, alpha, dt, this.t)); this.fx.frame(dt, alpha, this.stage.camera); this.stage.update(dt); this.stage.render(); }
  aim(i, x, y, o = {}) { Object.assign(this.in[i], { aimX: x, aimY: y }, o); }
}

/** name: [arena, spots, camera [x, y, height], frames to show, setup(r, a, b), each(r, i, a, b)] */
const SCENES = {
  shotgun: ['locker', [[-9.4, 0], [-7, 0]], [-7, 1.7, 5.4], [0, 1, 2, 3, 5, 8, 12, 18, 26, 40, 70, 130], (r, a, b) => { r.sim.give(a, 'shotgun'); r.sim.fighters[b].parts.armL1.hp = r.sim.fighters[b].parts.armR1.hp = 5; }, (r, i, a, b) => { const t = r.sim.fighters[b]; r.aim(a, t.x, t.y + .4, { attack: i < 1 }); }],
  neck: ['roofs', [[-9.8, 0], [-6.4, 0]], [-6.2, 1.9, 5.2], [0, 2, 5, 9, 14, 20, 28, 40, 60, 90, 140, 230], (r, a, b) => { r.sim.give(a, 'katana'); }, (r, i, a, b) => { const t = r.sim.fighters[b]; r.aim(a, t.x, t.y + .5); if (i === 1) r.force = () => { sever(r.sim, t, 'head', { by: a, a: .3, push: 6 }); kill(r.sim, t, { by: a, cause: 'blade' }); }; }],
  katana: ['roofs', [[-8, 0], [-6.5, 0]], [-6.8, 1.4, 3.9], [2, 5, 7, 8, 9, 10, 11, 12, 14, 18, 26, 45], (r, a, b) => { r.sim.give(a, 'katana'); }, (r, i, a, b) => { const t = r.sim.fighters[b]; r.aim(a, t.x, t.y + .3, { attack: i < 2 }); }],
  rocket: ['train', [[-5, 0], [3, -1.5]], [.6, .8, 6.6], [2, 6, 10, 14, 16, 18, 20, 23, 28, 38, 60, 110], (r, a, b) => { r.sim.give(a, 'rocket'); }, (r, i, a, b) => { r.aim(a, 1.2, -1.3, { attack: i < 1 }); }],
  guns: ['roofs', [[-10, 0], [6, .9]], [-7.4, 1.4, 4], [8, 9, 11, 15, 38, 39, 41, 45, 68, 69, 71, 75, 98, 99, 101, 105], (r, a) => {}, (r, i, a, b) => { const id = ['pistol', 'smg', 'shotgun', 'rifle'][i / 30 | 0]; if (i % 30 === 0 && id) { r.sim.give(a, id); r.fx.guns.clear(); } r.aim(a, 2, 1.3, { attack: i % 30 > 0 && i % 30 < 12 }); }],
  items: ['train', [[-9.4, 0], [-3.9, 0]], [-6, .9, 4], [2, 20, 60, 100, 102, 105, 109, 760, 770, 780, 850, 890], (r, a, b) => { for (const [id, x] of [['bat', -7.2], ['grapple', -6.2], ['patch', -5.3], ['shield', -4.5]]) r.sim.spawn(id, x, .4); }, (r, i, a, b) => { r.aim(b, -10, 1, { pickup: i === 100, move: i > 70 && i < 78 ? -1 : 0 }); }],
  feet: ['sawmill', [[5, 0], [10.6, 0]], [7.6, 1, 5.6], [30, 70, 100, 140], () => {}, (r, i, a, b) => { if (i < 50) r.fx.blood.feed(1, 6.2, .03); r.aim(a, 5, 1, { move: i > 40 ? .7 : 0 }); }],
  chainsaw: ['sawmill', [[5.3, 0], [6.5, 0]], [6.2, 1.5, 4.8], [4, 8, 12, 18, 26, 36, 50, 70], (r, a, b) => { r.sim.give(a, 'chainsaw'); }, (r, i, a, b) => { const t = r.sim.fighters[b]; r.aim(a, t.x, t.y + .4, { attack: i < 60, move: i < 60 && t.x - r.sim.fighters[a].x > 1.3 ? .5 : 0 }); }],
  sledge: ['train', [[-6, 0], [-4.7, 0]], [-4.8, 1.4, 4.8], [8, 10, 12, 14, 17, 22, 30, 45], (r, a, b) => { r.sim.give(a, 'sledge'); }, (r, i, a, b) => { const t = r.sim.fighters[b]; r.aim(a, t.x, t.y + .5, { attack: i < 2 }); }],
  blade: ['sawmill', [[-4, 0], [-2.6, 0]], [.2, .8, 6.4], [14, 18, 20, 22, 24, 27, 30, 36, 44, 60, 90, 150], () => {}, (r, i, a, b) => { r.aim(b, 5, 1, { move: 1 }); }],
  rollers: ['locker', [[-6, 0], [-3.6, 0]], [0, .4, 6.6], [20, 28, 36, 44, 52, 62, 75, 90, 110, 140, 180, 240], () => {}, (r, i, a, b) => { r.aim(b, 5, 1, { move: i < 16 ? 1 : 0 }); }],
  orbit: ['orbit', [[-4, 0], [-1.6, 0]], [-.6, 2.4, 7.4], [2, 6, 12, 24, 45, 80, 130, 200], (r, a, b) => { r.sim.give(a, 'shotgun'); for (const p of ['armL1', 'legR1']) r.sim.fighters[b].parts[p].hp = 3; }, (r, i, a, b) => { const t = r.sim.fighters[b]; r.aim(a, t.x, t.y + .4, { attack: i < 1 }); if (i === 4) r.force = () => { if (t.parts.armL1.state !== 'gone') sever(r.sim, t, 'armL1', { by: a, a: .4, push: 5 }); if (t.parts.legR1.state !== 'gone') sever(r.sim, t, 'legR1', { by: a, a: -.4, push: 5 }); }; }],
  rail: ['orbit', [[-9, 0], [-3, 0]], [-5, 1.6, 6.4], [10, 25, 38, 41, 42, 43, 45, 48, 54, 64, 80, 110], (r, a, b) => { r.sim.give(a, 'railgun'); }, (r, i, a, b) => { const t = r.sim.fighters[b]; r.aim(a, t.x, t.y + .4, { attack: i < 44 }); }],
  drops: ['roofs', [[-8, 0], [6, .9]], [-6.6, 3.4, 9], [6, 40, 84, 112, 128, 131, 135, 145, 170, 220], (r, a, b) => { r.sim.drops.drop('axe', { x: -9, y: 3.5 }); r.sim.drops.drop('shotgun', { x: -6.6, y: 0 }); r.sim.drops.drop('jetpack', { x: -4.7, y: 1.05 }); r.sim.drops.drop('katana', { x: -2.9 - 1.3, y: 1.05 }); }, () => {}],
  jetpack: ['roofs', [[-6.8, 0], [-10, 0]], [-6.4, 2.6, 6.4], [2, 6, 12, 20, 30, 40, 56, 80], (r, a, b) => { r.sim.give(a, 'jetpack'); }, (r, i, a, b) => { r.aim(a, 5, 3, { utility: i < 34, move: i > 10 && i < 30 ? .4 : 0 }); }],
  grenade: ['locker', [[-9.4, 0], [-5.4, 0]], [-6.6, 1.8, 6.4], [4, 30, 80, 130, 146, 150, 153, 156, 160, 168, 185, 230], (r, a, b) => { r.sim.give(a, 'grenade'); }, (r, i, a, b) => { r.aim(a, -7.4, 1, { utility: i < 2 }); }],
  crawl: ['sawmill', [[5, 0], [10.6, 0]], [7.6, 1.2, 6.2], [3, 20, 60, 120, 200, 300, 420, 560], () => {}, (r, i, a, b) => { const t = r.sim.fighters[a]; if (i === 1) r.force = () => { sever(r.sim, t, 'legL1', { by: b, a: 2.6, push: 5 }); sever(r.sim, t, 'legR1', { by: b, a: .5, push: 5 }); }; r.aim(a, 12, .5, { move: i > 30 ? 1 : 0 }); r.aim(b, 0, 1, { move: i > 150 ? -1 : 0 }); }],
  grapple: ['locker', [[-9.6, 0], [-5, 0]], [-6.6, 2.4, 6.6], [1, 3, 5, 8, 12, 20, 30, 45], (r, a, b) => { r.sim.give(a, 'grapple'); }, (r, i, a, b) => { r.aim(a, -4.6, 6.1, { utility: i < 1 }); }],
  shield: ['train', [[-6.4, 0], [-4, 0]], [-5, 1.4, 4.8], [2, 8, 16, 30, 50, 70, 90, 100, 104, 108, 116, 140], (r, a, b) => { r.sim.give(b, 'shield'); r.sim.give(a, 'rifle'); }, (r, i, a, b) => { const t = r.sim.fighters[b]; r.aim(a, t.x, t.y + .4, { attack: true }); r.aim(b, r.sim.fighters[a].x, 1.2, { utility: true }); }],
  nails: ['sawmill', [[5.4, 0], [8, 0]], [8.2, 1.4, 5.4], [1, 3, 8, 16, 30, 50, 70, 100], (r, a, b) => { r.sim.give(a, 'nailgun'); }, (r, i, a, b) => { const t = r.sim.fighters[b]; r.aim(a, i < 40 ? t.x : 9.4, i < 40 ? t.y + .4 : 2.9, { attack: i < 80 }); }],
  trap: ['roofs', [[-8.4, 0], [-10.4, 0]], [-8.6, 1.2, 4.4], [2, 40, 60, 70, 76, 80, 84, 88, 92, 100, 120, 160], (r, a, b) => { r.sim.give(a, 'trap'); }, (r, i, a, b) => { r.aim(a, 5, 1, { utility: i === 1, move: i > 6 && i < 30 ? 1 : 0 }); r.aim(b, 5, 1, { move: i > 60 ? 1 : 0 }); }],
};

window.fx = {
  Rig, SCENES, hurt, sever, kill, blast,
  async scene(name, cols = 4, cw = 640, ch = 400, only, gore = 2) {
    const [arena, spots, cam, frames, setup, each] = SCENES[name], r = await Rig.make(arena, spots, { w: cw, h: ch, gore }), [a, b] = r.who; setup(r, a, b); r.step(12); r.draw();
    return this.sheet(r, cam, only ?? frames, i => each(r, i, a, b), cols, cw, ch);
  },
  sheet(r, cam, frames, each, cols, cw, ch) {
    const out = document.createElement('canvas'), rows = Math.ceil(frames.length / cols), g = out.getContext('2d'); out.width = cols * cw; out.height = rows * ch; g.font = '18px sans-serif'; g.fillStyle = '#fff'; let n = 0;
    for (let i = 0; n < frames.length; i++) { each(i); r.step(); r.stage.frame(...cam); r.draw(); if (i === frames[n]) { g.drawImage(canvas, n % cols * cw, (n / cols | 0) * ch, cw, ch); g.fillText(`${i} (${(i / 60).toFixed(2)} s)`, n % cols * cw + 8, (n / cols | 0) * ch + 22); n++; } }
    return out.toDataURL('image/jpeg', .9);
  },
  /** The real thing: bots fight, seen through createView. Pictures start at the nth event of a kind. */
  async live(arena, { until = 'sever', nth = 1, seed = 5, at = [0, 3, 6, 10, 16, 24, 40, 70, 120], cols = 3, w = 960, h = 540, quality = 'high', gore = 2, human = -1 } = {}) {
    const { createView } = await import('./view.js'), { createMatch } = await import('../sim/match.js'), ids = ['you', 'blue', 'green', 'pink'], v = window.live ??= await (async () => { const q = await createView(canvas, { quality }); await q.preload(); return q; })();
    v.settings({ gore, shake: 1, flashes: 1 }); const m = await createMatch({ seed, fighters: ids, difficulty: 'hard', human, arenas: [arena] }), go = () => { m.step({}); v.step(m.sim); v.frame(DT, 1); }; v.load(arena, ids, m.sim);
    let seen = 0, n = 0; while (seen < nth && n++ < 5400) { go(); if (m.sim.events.some(typeof until === 'function' ? until : e => e.t === until)) seen++; }
    const out = document.createElement('canvas'), g = out.getContext('2d'), last = at.at(-1); out.width = cols * w; out.height = Math.ceil(at.length / cols) * h; g.font = '20px sans-serif'; g.fillStyle = '#fff'; let k = 0;
    for (let i = 0; i <= last; i++) { if (i === at[k]) { g.drawImage(canvas, k % cols * w, (k / cols | 0) * h, w, h); g.fillText(`${i}`, k % cols * w + 8, (k / cols | 0) * h + 22); k++; } go(); }
    m.free(); return out.toDataURL('image/jpeg', .88);
  },
  /** Plays bot rounds on every arena after the warm-up. Nothing may be compiled, uploaded as new geometry or added as a light, and no frame may hang. */
  async calm(frames = 900) {
    await this.live('locker', { nth: 1, at: [0] }); const v = window.live, r = v.stage.renderer, ids = ['you', 'blue', 'green', 'pink'], out = {}, { createMatch } = await import('../sim/match.js'), count = () => { let l = 0; v.stage.scene.traverseVisible(o => { l += o.isLight ? 1 : 0; }); return l; };
    for (const arena of Object.keys(ARENAS)) { const m = await createMatch({ seed: 9, fighters: ids, difficulty: 'hard', human: -1, arenas: [arena] }); v.load(arena, ids, m.sim); v.frame(DT, 1); const p0 = r.info.programs.length, g0 = r.info.memory.geometries, l0 = count(); let worst = 0, nan = 0;
      for (let i = 0; i < frames && m.phase !== 'matchover'; i++) { m.step({}); v.step(m.sim); const t = performance.now(); v.frame(DT, 1); worst = Math.max(worst, performance.now() - t); }
      for (const o of v.stage.scene.children) o.traverse(q => { if (q.isInstancedMesh && q.instanceMatrix.array.some(Number.isNaN)) nan++; }); out[arena] = { newPrograms: r.info.programs.length - p0, newGeometries: r.info.memory.geometries - g0, lights: [l0, count()], worstFrame: +worst.toFixed(1), nan }; m.free(); }
    return out;
  },
  /** JavaScript cost of the effects in milliseconds a frame. load 0: a real match between the bots. load 1: far more than a fight can produce. */
  async bench(arena = 'locker', load = 1, frames = 900) {
    const r = await Rig.make(arena, null, { w: 1280, h: 720, dpr: 1, drops: true }), ms = [], step = [], draws = []; let peak = 0, quads = 0; const { createMatch } = await import('../sim/match.js');
    if (!load) { const m = await createMatch({ seed: 5, fighters: ['you', 'blue', 'green', 'pink'], difficulty: 'hard', human: -1, arenas: [arena] }); r.sim.free(); r.match = m; }
    for (let i = 0; i < frames; i++) {
      if (load && i % 12 === 0) r.force = () => { const f = r.sim.fighters[i / 12 % 4]; blast(r.sim, f.x + 1, f.y, { dmg: 6, blast: 3, push: 2 }, -1, 'rocket'); r.sim.emit('death', { fighter: f.index, cause: 'blast', x: f.x, y: f.y }); for (const g of r.sim.fighters) r.sim.emit('hit', { fighter: g.index, part: 'torso', x: g.x, y: g.y + .4, a: i, dmg: 34, by: -1, kind: 'blade' }); };
      if (r.match) { const m = r.match; m.step({}); if (m.sim !== r.sim) { r.sim = m.sim; r.fx.load(arena); } } else r.sim.step(r.in); r.force?.(); r.force = null;
      const a = performance.now(); r.fx.step(r.sim); const b = performance.now(); r.fx.frame(DT, 1, r.stage.camera); const c = performance.now(); if (i > 60) { ms.push(c - a); step.push(b - a); } peak = Math.max(peak, r.fx.stats.drops); quads = Math.max(quads, r.fx.stats.quads);
      if (i % 3 === 0) { r.stage.update(DT); r.stage.render(); draws.push(r.stage.renderer.info.render.calls); }
    }
    if (r.match) { r.match.free(); r.sim = await createSim({ seed: 1, arena }); } const q = (l, k) => +l.sort((a, b) => a - b)[Math.floor((l.length - 1) * k)].toFixed(3);
    return { median: q(ms, .5), p95: q(ms, .95), p99: q(ms, .99), max: q(ms, 1), stepP99: q(step, .99), peakDrops: peak, peakQuads: quads };
  },
  /** One full picture: scene name at a frame, or a bare arena when frame < 0. */
  async still(name, frame, cam, w = 1920, h = 1080, hide) {
    const S = SCENES[name], r = await Rig.make(S?.[0] ?? name, S?.[1], { w, h, dpr: 1 }), [a, b] = r.who; if (S) { S[4](r, a, b); r.step(12); r.draw(); } if (hide) r.fx.group.visible = false;
    r.stage.frame(...(cam ?? S?.[2] ?? [0, 3.55, 11.3])); for (let i = 0; i <= frame; i++) { S?.[5](r, i, a, b); r.step(); r.draw(); } r.draw(); r.fx.group.visible = true; return canvas.toDataURL('image/jpeg', .9);
  },
  /** Every item on one sheet. */
  async items(ids = Object.keys(ITEMS), cols = 5, cw = 480, ch = 320) {
    const rows = Math.ceil(ids.length / cols), out = document.createElement('canvas'); out.width = cols * cw; out.height = rows * ch; const g = out.getContext('2d');
    const st = new Stage(canvas, cw, ch, 2), s = st.scene, l = st.lights; s.background = new THREE.Color(0x30363e).multiplyScalar(2.2); l.hemi.color.set(0xffffff); l.hemi.groundColor.set(0x333844); l.hemi.intensity = .8;
    s.environment = makeEnv(st.renderer, { top: 0x7d8894, bottom: 0x15171b, panels: [[-5, 5, 6, 5, 4, 0xffffff, 7], [7, 3, -4, 3, 7, 0xbfe0ff, 9], [0, 9, 0, 9, 2, 0xffffff, 6]] }); s.environmentIntensity = .8;
    l.sun.color.set(0xfff4e4); l.sun.intensity = 2.8; l.sun.position.set(-4, 7, 8); l.rims[0].color.set(0xbfe2ff); l.rims[0].intensity = 4; l.rims[0].position.set(4, 4, -6); st.camera.fov = 18; st.camera.updateProjectionMatrix();
    ids.forEach((id, i) => {
      const m = makeItem(id, { line: true }), b = new THREE.Box3().setFromObject(m), c = b.getCenter(V(0, 0)), z = b.getSize(V(0, 0)), p = new THREE.Group(), long = z.x > z.y * 1.6;
      m.position.sub(c); p.add(m); p.rotation.set(.14, long ? -.42 : -.5, long ? .2 : .08); s.add(p); st.frame(0, 0, Math.max(z.y * 1.45, z.x / (cw / ch) * 1.2, .3), .05); st.render(); g.drawImage(canvas, i % cols * cw, (i / cols | 0) * ch, cw, ch); s.remove(p);
      g.fillStyle = '#fff'; g.font = '16px sans-serif'; g.fillText(id, i % cols * cw + 8, (i / cols | 0) * ch + 20);
    });
    return out.toDataURL('image/jpeg', .9);
  },
};
