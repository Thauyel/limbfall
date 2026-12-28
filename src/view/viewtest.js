// View test page. window.vt drives it from tools/shoot.mjs and tools/perf.mjs; opened by hand it plays AI fights: viewtest.html?map=train&q=low
import * as THREE from 'three';
import { createView } from './view.js';
import { createMatch } from '../sim/match.js';
import { ARENAS } from '../sim/arenas.js';
import * as combat from '../sim/combat.js';

const q = new URLSearchParams(location.search), canvas = document.querySelector('canvas'), IDS = ['you', 'blue', 'green', 'pink'];
let view, match, debug;
const vt = window.vt = { combat,
  async init(quality = 'high') { view = vt.view = await createView(canvas, { quality }); const t = performance.now(); await view.preload(); vt.loadMs = performance.now() - t; return { gpu: view.gpuName, loadMs: Math.round(vt.loadMs), ...view.stats }; },
  async start(arena, seed = 5) { match?.free(); match = vt.match = await createMatch({ seed, fighters: IDS, human: -1, arenas: [arena] }); const t = performance.now(); view.load(arena, IDS, match.sim); return performance.now() - t; },
  /** Steps and draws without waiting for the screen. */
  async run(n, { draw = 1, until } = {}) { for (let i = 0; i < n; i++) { const w = match.step(); if (w) { await w; view.load(match.arena, IDS, match.sim); } view.step(match.sim); if (i % draw === 0) view.frame(draw / 60, 1); if (until && match.sim.events.some(e => e.t === until)) return i; } return n; },
  /** Collision shapes over the picture. */
  solids(on = true) {
    debug?.removeFromParent(); if (!on) return; const A = ARENAS[match.arena], s = debug = new THREE.Group(), add = pts => { const l = new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(pts.map(p => new THREE.Vector3(p[0], p[1], 1.12))), new THREE.LineBasicMaterial({ color: 0xff00ff, depthTest: false, fog: false })); l.renderOrder = 99; s.add(l); };
    for (const { x, top, w, h } of A.plats) add([[x - w / 2, top], [x + w / 2, top], [x + w / 2, top - h], [x - w / 2, top - h]]); for (const h of A.hazards) add(Array.from({ length: 40 }, (_, i) => [h.x + Math.cos(i / 40 * 6.283) * h.r, h.y + Math.sin(i / 40 * 6.283) * h.r])); view.stage.scene.add(s);
  },
};
if (q.has('map')) {
  await vt.init(q.get('q') ?? 'auto'); await vt.start(q.get('map')); let last = performance.now(), acc = 0; const T = document.querySelector('#t');
  const loop = now => { requestAnimationFrame(loop); const dt = Math.min(.1, (now - last) / 1000); last = now; acc += dt; while (acc >= 1 / 60) { acc -= 1 / 60; const w = match.step(); if (w) { w.then(() => view.load(match.arena, IDS, match.sim)); break; } view.step(match.sim); } view.frame(dt, acc * 60); const s = view.stats; T.textContent = `${view.gpuName} ${s.quality} ${s.size.join('x')} ${s.fps.toFixed(0)} fps js ${s.ms.toFixed(1)} ms ${s.draws} draws ${(s.tris / 1e6).toFixed(2)}M programs ${s.programs}`; };
  requestAnimationFrame(loop);
}
window.ready = true;
