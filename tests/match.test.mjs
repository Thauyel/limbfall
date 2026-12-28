// node tests/match.test.mjs      Navigation, match rules and the rivals' manners, on the real simulation.
import assert from 'node:assert/strict';
import { ARENAS, ARENA_IDS } from '../src/sim/arenas.js';
import { AI, ROUND, makeRng } from '../src/sim/config.js';
import { think } from '../src/sim/ai.js';
import { hurt } from '../src/sim/combat.js';
import { createSim } from '../src/sim/sim.js';
import { getNav, routes } from '../src/sim/nav.js';
import { createMatch } from '../src/sim/match.js';
import { createCamera } from '../src/view/camera.js';
import { play } from '../tools/sim-report.mjs';

for (const id of ARENA_IDS) for (const mode of ['run', 'hop']) {
  const nav = getNav(id, mode);
  for (const s of nav.segs) assert(routes(nav, s, s.x0).every(r => isFinite(r.time)), `${id}: ${mode} from ${s.x0.toFixed(1)}, ${s.y} cannot reach everything`);
}
console.log('ok  every platform can be reached running and hopping');

for (const [arena, from, to] of [['sawmill', [-9, 1.95], [-5, 0]], ['sawmill', [-5, 0], [-9, 1.95]], ['sawmill', [-7, .95], [-5, 0]], ['sawmill', [-3, 4.95], [-9, 1.95]], ['train', [-9, 2.7], [1, -1.5]], ['train', [4.4, -1.5], [1, -1.5]], ['roofs', [-9, 0], [-4.7, 1.05]]]) { // up and down ledges after somebody, without legs
  const s = await createSim({ seed: 3, arena, fighters: ['blue', 'green'], spawns: [from, to] }), [f, foe] = s.fighters, m = { rng: makeRng(4) }; m.all = [m, {}]; s.drops.update = () => {};
  s.step([]); for (const l of ['legR1', 'legL1']) hurt(s, f, l, 999, { kind: 'blade' }); f.parts.torso.hp = foe.parts.torso.hp = 1e9;
  let there = false; for (let k = 0; k < 60 * 14 && !there; k++) { s.step([think(s, 0, m, 'normal'), {}]); there = Math.hypot(f.x - foe.x, f.y - foe.y) < 1.4; }
  assert(there, `${arena}: a legless rival never gets from ${from} to ${to}, it is at ${f.x.toFixed(1)}, ${f.y.toFixed(1)}`); s.free();
}
console.log('ok  a legless rival climbs up and down after its target');

const run = async seed => {
  const m = await createMatch({ seed, human: -1 }), log = [];
  let phase = '', steps = 0, sim = null, cam;
  while (m.phase !== 'matchover') {
    await m.step();
    if (m.sim !== sim) { sim = m.sim; cam = createCamera({ trauma: 0, camera: { aspect: 16 / 9, rotateZ() {}, updateMatrixWorld() {} }, frame() {} }); cam.load(ARENAS[m.arena], sim.fighters, -1); }
    const last = sim.fighters.filter(f => f.alive); for (const e of sim.events) if (e.t === 'death' && last.length < 2) cam.finish(sim.fighters[e.fighter]);
    cam.update(1 / 60, sim.fighters, -1);
    const { x0, x1 } = ARENAS[m.arena].view;
    if (m.phase === 'over' && last.length && last[0].x > x0 && last[0].x < x1) assert(Math.abs(last[0].x - cam.x) < cam.height * 8 / 9, `${m.arena}: the winner is out of the picture`);
    if (m.phase !== phase) { phase = m.phase; log.push([phase, m.round, m.arena, m.winner, m.wins.join()].join(' ')); }
    if (++steps % 60 === 0) log.push(m.sim.fighters.map(f => f.x.toFixed(3)).join());
    assert(m.sim.time < 200, 'a round never ended');
  }
  assert.equal(Math.max(...m.wins), ROUND.wins);
  m.free();
  return log;
};
const log = await run(11), starts = log.filter(l => l.startsWith('countdown')).map(l => l.split(' '));
const maps = starts.filter((s, i) => i === 0 || s[1] !== starts[i - 1][1]).map(s => s[2]);
for (let i = 0; i < maps.length; i += 5) assert.equal(new Set(maps.slice(i, i + 5)).size, Math.min(5, maps.length - i), `a map repeats: ${maps}`);
maps.forEach((id, i) => assert.notEqual(id, maps[i - 1], 'the same map twice in a row'));
for (const [i, s] of starts.entries()) if (i && log.filter(l => l.startsWith('over'))[i - 1].split(' ')[3] === '-1') assert.equal(s[2], starts[i - 1][2], 'a draw replays its map');
console.log(`ok  a match runs to ${ROUND.wins} wins over ${maps.length} rounds, every winner in the picture: ${maps.join(', ')}`);
assert.deepEqual(await run(11), log);
console.log('ok  the same seed plays the same match');

for (const level of Object.keys(AI).filter(k => AI[k].react)) {
  const r = await play(21, level, { rounds: 8 }), own = r.deaths.filter(d => d.by === 'none' || d.by === 'self').length;
  assert(r.idle.every(i => i.span <= 5), `idle: ${JSON.stringify(r.idle)}`);
  assert(r.clearShots >= r.shots * .85, `only ${r.clearShots} of ${r.shots} shots had a clear line`);
  const hit = r.landed / r.traced, [lo, hi] = { easy: [.25, .47], normal: [.4, .62], hard: [.55, .8] }[level];
  assert(hit > lo && hit < hi, `${level}: ${(hit * 100).toFixed(0)}% of bullets hit`);
  assert(own <= r.deaths.length * .3, `${own} of ${r.deaths.length} deaths were their own doing`);
  console.log(`ok  ${level}: ${r.rounds.length} rounds, ${r.shots} shots, ${own} of ${r.deaths.length} deaths self-inflicted`);
}

const duel = await createMatch({ seed: 5, fighters: ['you', 'pink'], human: 0 }); // one rival against a player who does nothing
let steps = 0;
while (duel.round < 3 && ++steps < 60 * 400) await duel.step({ move: 0 });
assert(duel.wins[1] >= 1, 'one rival cannot beat a player who stands still');
assert.equal(duel.round, 3);
duel.free();
console.log('ok  a duel with a passive player moves on from round to round');
