// A match: rounds, map rotation and score. The rivals get the same kind of input as the player.
import { AI, DT, ROUND, makeRng } from './config.js';
import { ARENA_IDS } from './arenas.js';
import { createSim } from './sim.js';
import { think, idle } from './ai.js';
import { MODES, getNav } from './nav.js';

export async function createMatch({ seed = 1, fighters = ['you', 'blue', 'green', 'pink'], difficulty = 'normal', human = 0, arenas = ARENA_IDS }) {
  if (!AI[difficulty]?.react) throw new Error(`unknown difficulty ${difficulty}`);
  const rng = makeRng(seed), newSeed = () => Math.floor(rng() * 2 ** 32);
  let bag = [], minds, inputs, loading = null, freed = false;

  const nextArena = () => {
    if (!bag.length) {
      bag = [...arenas];
      for (let i = bag.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [bag[i], bag[j]] = [bag[j], bag[i]]; }
      if (bag.length > 1 && bag.at(-1) === match.arena) bag.unshift(bag.pop()); // never the same map twice in a row
    }
    return bag.pop();
  };
  const enter = phase => { match.phase = phase; match.phaseTime = 0; };
  /** The old round stays readable until the new one is ready, then everything changes at once. */
  const startRound = async (arena, replay) => {
    const [simSeed, ...seeds] = [0, ...fighters].map(newSeed);
    const sim = await createSim({ seed: simSeed, arena, fighters });
    loading = null;
    if (freed) return sim.free();
    match.sim?.free();
    match.sim = sim;
    match.arena = arena;
    if (!replay) match.round++;
    match.winner = -1;
    minds = seeds.map(s => ({ rng: makeRng(s) }));
    minds.human = human;
    minds.forEach(m => { m.all = minds; });
    match.minds = minds; // what each rival is thinking, for tests and tools
    inputs = sim.fighters.map(idle);
    enter('countdown');
  };
  const match = {
    fighters, difficulty, human, wins: fighters.map(() => 0), round: 0, phase: 'countdown', phaseTime: 0, winner: -1, arena: null, sim: null,
    /** One step. Between rounds it returns a promise while the next round loads; steps until then do nothing. */
    step(humanInput) {
      const { sim, phase } = match;
      if (loading || freed) return loading;
      match.phaseTime += DT;
      fighters.forEach((_, i) => {
        inputs[i] = i === human ? { ...idle(), ...humanInput } : phase === 'countdown' ? idle(sim.fighters[i]) : think(sim, i, minds[i], difficulty);
        if (phase === 'countdown') Object.assign(inputs[i], { move: 0, jump: false, down: false, attack: false, throw: false, pickup: false, utility: false, kick: false });
      });
      sim.step(inputs);
      if (phase === 'countdown') { if (match.phaseTime >= ROUND.countdown) enter('fight'); }
      else if (phase === 'fight') {
        const alive = sim.fighters.filter(f => f.alive);
        if (alive.length > 1) return;
        match.winner = alive[0]?.index ?? -1;
        if (alive.length) match.wins[match.winner]++;
        enter('over');
      } else if (phase === 'over' && match.phaseTime >= ROUND.after) {
        if (match.wins.some(w => w >= ROUND.wins)) enter('matchover');
        else loading = match.winner < 0 ? startRound(match.arena, true) : startRound(nextArena());
        return loading;
      }
    },
    free() { freed = true; match.sim?.free(); match.sim = null; },
  };
  for (const id of arenas) for (const mode of MODES) getNav(id, mode); // on the loading screen, not in the middle of a fight
  await startRound(nextArena());
  return match;
}
