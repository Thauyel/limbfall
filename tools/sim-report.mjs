// Plays matches without graphics and prints how the game is balanced.
// node tools/sim-report.mjs [matches=16] [easy|normal|hard] [first seed=1] [ai|human|idle]      Runs in parallel; each process stops after 50 s (SECONDS=600 for longer).
// Matches cut off by the clock lose their longest rounds, so trust the round length only when all are finished.
// The last word says who plays YOU: a fourth rival (default), a stand-in with human limits, or somebody who does nothing.
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createMatch } from '../src/sim/match.js';
import { DT, FIGHTERS, ITEMS, ROUND, makeRng } from '../src/sim/config.js';
import { getNav, clear, routes, firstEdge, segAt, segBelow, spot, steer, fly } from '../src/sim/nav.js';
import { canHold, limbOk } from '../src/sim/combat.js';

const LIMBS = ['armR', 'armL', 'legR', 'legL'], FIGHT = ['you', 'blue', 'green', 'pink'], ACT = new Set(['shot', 'swing', 'kick', 'throw', 'pickup', 'heal', 'trap']);

const LATE = .25, ERROR = 4 * Math.PI / 180; // seconds behind what happens, and how far off the mark the mouse is
/** Somebody at the keyboard: sees everything late, points a little off, runs, jumps and uses what is at hand. No dodging of shots, no tricks. */
function standIn(seed) {
  const rng = makeRng(seed), past = [], m = { goalAt: 0, off: 0, offTo: 0, offAt: 0, hopAt: 0, clickAt: 0, held: false, flight: null };
  return sim => {
    const me = sim.fighters[0], t = sim.time, out = { move: 0, aimX: me.x + me.dir * 5, aimY: me.y + .5 };
    past.push({ foes: sim.fighters.map(f => ({ i: f.index, x: f.x, y: f.y, vx: f.vx, alive: f.alive, low: f.mode === 'crawl' })), items: sim.items.map(i => ({ uid: i.uid, id: i.id, state: i.state, left: i.left, x: i.state === 'resting' ? i.x : i.landX, y: i.state === 'resting' ? i.y : i.landY + .2 })) });
    if (past.length > LATE / DT) past.shift();
    if (!me.alive) return out;
    const { foes, items } = past[0], nav = getNav(sim.arena, me.mode), shift = sim.movers.crane ? sim.movers.crane.x - nav.arena.movers[0].x : 0, feet = sim.bodies[0].feet.y, seg = me.onGround ? segAt(nav, me.x, feet, shift) : null;
    const w = me.weapon, def = w?.ammo > 0 ? ITEMS[w.id] : null, gun = def?.cls === 'ranged', far = f => Math.hypot(f.x - me.x, f.y - me.y), rivals = foes.filter(f => f.i && f.alive).sort((a, b) => far(a) - far(b)), foe = rivals[0], sees = f => clear(nav, me.x, me.y + .5, f.x, f.y + (f.low ? .1 : .5), shift);
    if (!foe) return out;
    if (m.nav !== nav) Object.assign(m, { nav, goal: null, goalAt: 0, flight: null });
    const mark = gun ? rivals.find(sees) ?? foe : foe, d = far(mark);
    if (seg && t > m.goalAt) { // a few times a second: where to go
      m.goalAt = t + .3; const R = m.R = routes(nav, seg, me.x), time = (s, x) => s ? R[s.i].time + Math.abs(x - R[s.i].x) / nav.v : Infinity;
      const wish = i => ITEMS[i.id].cls === 'utility' ? !me.utility : !def && i.id !== 'limb', best = items.filter(i => i.left > 0 && wish(i) && canHold(me, i.id)).map(i => ({ x: i.x, seg: segBelow(nav, i.x, i.y), item: i })).map(g => ({ ...g, time: time(g.seg, g.x) })).filter(g => g.time < (def ? 1.2 : 5)).sort((a, b) => a.time - b.time)[0];
      m.goal = best ?? { x: mark.x, seg: segBelow(nav, mark.x, mark.y), foe: true };
    }
    const go = x => { out.move = Math.abs(x - me.x) < .15 ? 0 : Math.sign(x - me.x); }, g = m.goal;
    if (m.flight && (!me.onGround || m.flight.n < 5)) { const f = m.flight; f.n++; out.move = steer(nav, me.x, f.lx + (f.to.mover ? shift : 0)); out.jump = f.kind === 'jump' && f.n <= f.hold; out.down = f.kind === 'drop' && f.n < 4; if (f.kind === 'climb' || (f.kind === 'fall' && me.onGround)) out.move = f.dir; }
    else if (!me.onGround) { const s = nav.segs.reduce((a, b) => (s => Math.max(s.x0 - me.x, me.x - s.x1, 0) + Math.max(0, s.y - feet) * 3)(b) < (s => Math.max(s.x0 - me.x, me.x - s.x1, 0) + Math.max(0, s.y - feet) * 3)(a) ? b : a); out.move = steer(nav, me.x, spot(s, me.x, shift)); if (me.utility?.id === 'jetpack' && me.vy < 0) out.utility = true; out.jump = t % .3 < .15; } // knocked off: back to the nearest ledge, hammering jump for a wall kick
    else if (seg && g?.seg) {
      m.flight = null;
      if (g.seg === seg) {
        const keep = !g.foe ? 0 : gun ? 5 : 1.1, side = Math.sign(me.x - g.x) || 1;
        if (!keep) go(g.x); else if (gun && d < 3) go(spot(seg, g.x + side * 6, shift)); else if (d > keep) go(spot(seg, g.x + side * keep * .8, shift)); else if (gun) go(spot(seg, me.x + Math.sin(t * 1.7) * 3, shift));
        if (g.foe && t > m.hopAt && nav.v0 && d < 9) { m.hopAt = t + 1 + rng() * 2.5; const lx = spot(seg, me.x + rng.range(-2, 2), shift); if (fly(nav, { x: me.x, y: feet, vx: me.vx, vy: nav.v0 }, lx, 99, -1, shift)) m.flight = { to: seg, kind: 'jump', hold: 99, n: 0, lx: lx - (seg.mover ? shift : 0) }; }
      } else if (m.R[g.seg.i].time < Infinity) {
        let e = firstEdge(m.R, g.seg); if (!e || e.from !== seg) { m.R = routes(nav, seg, me.x); e = firstEdge(m.R, g.seg); }
        if (e) { const o = e.from.mover ? shift : 0; if (me.x > e.x0 + o - .1 && me.x < e.x1 + o + .1 && (!e.run || me.vx * e.run > nav.v * .8)) m.flight = { to: e.to, kind: e.kind, dir: e.dir, hold: e.hold, n: 0, lx: spot(e.to, me.x, shift) - (e.to.mover ? shift : 0) }; else if (e.run && (me.x - (e.run > 0 ? e.x0 : e.x1)) * e.run > -.9 && me.vx * e.run <= 0) out.move = -e.run; else go((e.x0 + e.x1) / 2 + o); }
      }
    }
    // hands: the mouse wanders around the mark, fingers click when it looks right
    if (t > m.offAt) { m.offAt = t + .25; m.offTo = (rng() + rng() + rng() - 1.5) * 2 * ERROR; }
    m.off += (m.offTo - m.off) * .15;
    const lead = d / (def?.projectile ?? 1e9), want = Math.atan2(mark.y + (mark.low ? .1 : .4) - me.y - .5, mark.x + mark.vx * (LATE * .6 + lead) - me.x) + m.off, click = t > m.clickAt;
    m.look = (m.look ?? me.aim) + Math.atan2(Math.sin(want - (m.look ?? me.aim)), Math.cos(want - (m.look ?? me.aim))) * .13; const a = m.look; // a hand needs a third of a second to bring the mouse over
    out.aimX = me.x + Math.cos(a) * Math.max(2, d); out.aimY = me.y + .5 + Math.sin(a) * Math.max(2, d);
    if (me.canGrab && click && items.some(i => i.uid === me.canGrab && (ITEMS[i.id].cls === 'utility' ? !me.utility : !def && i.id !== 'limb'))) { out.pickup = true; m.clickAt = t + .2; }
    if (gun ? sees(mark) && d < (def.range ?? 16) && !(def.blast && d < 4) : def ? d < def.reach + .75 : w ? d < 8 : d < 1.4) { if (def?.auto || def?.charge) out.attack = true; else if (click) { out.attack = true; m.clickAt = t + .22; } }
    else if (def?.charge && w.charge) out.attack = true;
    const u = me.utility?.id, torn = Object.values(me.parts).some(p => p.state === 'gone');
    if (click && !out.attack && ((u === 'patch' && (me.bleeding || me.parts.torso.hp < 100)) || (u === 'spare' && torn) || (u === 'grenade' && me.onGround && d > 4 && d < 9 && sees(mark)) || (u === 'trap' && d < 5 && d > 2))) { out.utility = true; m.clickAt = t + .3; }
    if (u === 'shield' && !out.attack && d < 8 && sees(mark)) out.utility = true;
    return out;
  };
}

/** Plays one match, or its first rounds, and returns the raw counts. */
export async function play(seed, difficulty = 'normal', { deadline = Infinity, player = 'ai', rounds = Infinity } = {}) {
  const match = await createMatch({ seed, fighters: FIGHT, difficulty, human: player === 'ai' ? -1 : 0 }), minds = new Map(), mind = sim => minds.get(sim) ?? minds.set(sim, standIn(seed * 77 + minds.size)).get(sim), me = player === 'human' ? sim => mind(sim)(sim) : () => ({});
  const out = { rounds: [], deaths: [], picks: {}, use: {}, shots: 0, clearShots: 0, traced: 0, landed: 0, dealt: {}, byItem: {}, blind: [], idle: [], aimedAt: FIGHT.map(() => 0), mine: [], severs: 0, steps: 0, done: false };
  let last = FIGHT.map(() => null), lastDeath = null, round = null;
  while (match.phase !== 'matchover' && out.rounds.length < rounds && Date.now() < deadline) {
    const was = match.phase;
    await match.step(me(match.sim));
    const { sim } = match;
    out.steps++;
    if (match.phase === 'fight' && was !== 'fight') { last = sim.fighters.map(f => ({ x: f.x, y: f.y, t: sim.time })); round = { arena: match.arena, start: sim.time, by: new Set() }; }
    if (was !== 'fight') continue;
    const nav = getNav(match.arena, 'run'), shift = sim.movers.crane ? sim.movers.crane.x - nav.arena.movers[0].x : 0;
    const use = (k, n = 1) => { out.use[k] = (out.use[k] ?? 0) + n; };
    for (const f of sim.fighters) { if (f.jetting) use('jetpack seconds', DT); if (f.blocking) use('shield seconds', DT); }
    for (const s of sim.shots) if (s.kind === 'hook' && s.stuck && !s.counted) { s.counted = true; use(s.on === undefined ? 'hooks on scenery' : 'hooks on people'); }
    for (const e of sim.events) {
      const by = e.by ?? -1;
      if (e.t === 'throw' && e.id === 'grenade') use('grenades thrown');
      if (e.t === 'hit' && e.item === 'grenade' && by !== e.fighter) use('grenade damage', e.dmg);
      if (e.t === 'block') use('shield blocks');
      if (e.t === 'trap') use(e.set ? 'traps set' : 'traps sprung');
      if (e.t === 'heal') use('repairs');
      if (ACT.has(e.t) && last[by]) last[by] = { x: sim.fighters[by].x, y: sim.fighters[by].y, t: sim.time };
      if (e.t === 'pickup') out.picks[e.id] = (out.picks[e.id] ?? 0) + 1;
      if (e.t === 'sever') out.severs++;
      if (e.t === 'hit' && by >= 0 && by !== e.fighter) { out.aimedAt[e.fighter]++; if (!e.fighter) { round.hitAt ??= sim.time - round.start; if (sim.time - round.start < 8) round.by.add(by); } out.dealt[e.kind] = (out.dealt[e.kind] ?? 0) + e.dmg; if (e.item) out.byItem[e.item] = (out.byItem[e.item] ?? 0) + e.dmg; }
      if (e.t === 'death') { const killer = by >= 0 ? by : sim.fighters[e.fighter].lastHitBy; lastDeath = { who: FIGHT[e.fighter], by: killer === e.fighter ? 'self' : FIGHT[killer] ?? 'none', cause: e.cause, item: e.item ?? null, arena: match.arena, at: sim.time - round.start, lost: LIMBS.filter(l => !limbOk(sim.fighters[e.fighter], l)).length, cut: LIMBS.filter(l => ['1', '2'].some(n => sim.fighters[e.fighter].parts[l + n].state === 'gone')).length }; out.deaths.push(lastDeath); if (!e.fighter) out.mine.push({ hitAt: round.hitAt ?? 99, dead: sim.time - round.start, by: round.by.size, cause: `${e.cause}${e.item ? '/' + e.item : ''}` }); }
      if (e.t === 'shot' && e.item !== 'grapple' && by !== match.human) {
        out.shots++;
        if (e.ends?.length) { out.traced++; if (e.ends.some(q => q.hit === 'part' || q.hit === 'block')) out.landed++; }
        // the foe they mean to hit must not be behind scenery (a miss is still a clear shot)
        const foe = sim.fighters[match.minds[by].foe];
        const ok = foe && [.75, .45, 0, -.45].some(h => clear(nav, e.x, e.y, foe.x, foe.y + h, shift));
        if (ok) out.clearShots++; else if (out.blind.length < 20) out.blind.push([e.item, match.arena, +sim.time.toFixed(1), FIGHT[by]]);
      }
    }
    // idle: no attack and less than 1 unit travelled, summed over half-second steps
    sim.fighters.forEach((f, i) => {
      const l = last[i];
      if (sim.time - (l.at ?? l.t) >= .5) { l.way = (l.way ?? 0) + Math.hypot(f.x - l.x, f.y - l.y); l.x = f.x; l.y = f.y; l.at = sim.time; }
      if (f.alive && (l.way ?? 0) < 1) return;
      const span = sim.time - l.t;
      if (span > 3 && (i || player === 'ai')) out.idle.push({ who: FIGHT[i], arena: match.arena, span: +span.toFixed(1), mode: f.mode, x: +f.x.toFixed(1), y: +f.y.toFixed(1), t: +sim.time.toFixed(1) });
      last[i] = { x: f.x, y: f.y, t: sim.time };
    });
    if (match.phase === 'over') { if (sim.fighters[0].alive) out.mine.push({ hitAt: round.hitAt ?? 99, dead: 999, by: round.by.size }); out.rounds.push({ ...round, by: undefined, length: sim.time - round.start, winner: FIGHT[match.winner] ?? 'draw', by: lastDeath?.by, cause: lastDeath?.cause }); last = FIGHT.map(() => ({ x: 1e9, y: 0, t: sim.time })); }
  }
  out.done = match.phase === 'matchover';
  match.free();
  return out;
}

const pct = (a, b) => (100 * a / (b || 1)).toFixed(1) + '%', count = l => l.reduce((o, k) => (o[k] = (o[k] ?? 0) + 1, o), {});
const show = o => Object.entries(o).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v}`).join(', ');

function report(all, player) {
  const flat = k => all.flatMap(a => a[k]), sum = k => all.reduce((n, a) => n + a[k], 0), rounds = flat('rounds'), deaths = flat('deaths'), idle = flat('idle'), n = rounds.length;
  const len = rounds.map(r => r.length).sort((a, b) => a - b), q = p => len[Math.floor(p * (n - 1))]?.toFixed(0);
  const wins = count(rounds.map(r => r.winner)), rivals = ['blue', 'green', 'pink'], rw = rivals.reduce((s, k) => s + (wins[k] ?? 0), 0);
  const kill = r => r.by !== 'none' && r.by !== 'self', own = deaths.filter(d => !kill(d));
  console.log(`${all.length} matches (${all.filter(a => a.done).length} finished), ${n} rounds, ${deaths.length} deaths`);
  console.log(`rounds that end by a kill   ${pct(rounds.filter(kill).length, n)}  (target 95% or more)   after the 90 s bleed: ${pct(rounds.filter(r => r.length > ROUND.bleedFrom).length, n)}`);
  console.log(`self-inflicted deaths       ${pct(own.length, deaths.length)}  (target under 10%)     ${show(count(own.map(d => `${d.arena}/${d.cause}${d.item ? '/' + d.item : ''}`)))}`);
  console.log(`shots with a clear line     ${pct(sum('clearShots'), sum('shots'))}  (target 90% or more)   ${sum('shots')} shots`);
  console.log(`bullets that hit someone    ${pct(sum('landed'), sum('traced'))}`);
  console.log(`idle for more than 5 s      ${idle.filter(i => i.span > 5).length}  (target 0)   longest ${Math.max(0, ...idle.map(i => i.span))} s`);
  console.log(`round length                median ${q(.5)} s, 10% under ${q(.1)}, 90% under ${q(.9)}  (target 30 to 50)`);
  console.log(`wins between rivals         ${rivals.map(k => `${FIGHTERS[k].name} ${pct(wins[k] ?? 0, rw)}`).join(', ')}  (target none above 42%)   stand-in ${pct(wins.you ?? 0, n)}, draws ${wins.draw ?? 0}`);
  const hits = FIGHT.map((_, i) => all.reduce((s, a) => s + a.aimedAt[i], 0)), ht = hits.reduce((a, b) => a + b, 0);
  console.log(`hits taken                  ${FIGHT.map((f, i) => `${f} ${pct(hits[i], ht)}`).join(', ')}   limbs cut a round ${(sum('severs') / n).toFixed(1)}`);
  console.log(`limbs lost before dying     ${pct(deaths.filter(d => d.lost).length, deaths.length)} have lost the use of at least one (target 85% or more), ${pct(deaths.filter(d => d.cut).length, deaths.length)} have had one cut off; on average ${(deaths.reduce((s, d) => s + d.lost, 0) / deaths.length).toFixed(2)} of 4 useless, ${(deaths.reduce((s, d) => s + d.cut, 0) / deaths.length).toFixed(2)} cut off`);
  console.log(`median length by map        ${Object.entries(Object.groupBy(rounds, r => r.arena)).map(([k, l]) => `${k} ${l.map(r => r.length).sort((a, b) => a - b)[l.length >> 1].toFixed(0)}`).join(', ')}`);
  console.log(`causes                      ${show(count(deaths.map(d => d.cause)))}`);
  const dealt = {}; for (const a of all) for (const k in a.dealt) dealt[k] = (dealt[k] ?? 0) + a.dealt[k];
  console.log(`damage dealt a round        ${show(Object.fromEntries(Object.entries(dealt).map(([k, v]) => [k, Math.round(v / n)])))}`);
  const picks = {}; for (const a of all) for (const k in a.picks) picks[k] = (picks[k] ?? 0) + a.picks[k];
  const kills = count(deaths.filter(d => kill(d) && d.item).map(d => d.item));
  const harm = {}; for (const a of all) for (const k in a.byItem) harm[k] = (harm[k] ?? 0) + a.byItem[k];
  console.log('\nitem        picked  kills  kills per pickup  damage per pickup (or a round)');
  for (const id of [...Object.keys(ITEMS), ...Object.keys(kills).filter(k => !ITEMS[k])]) if (picks[id] || kills[id]) console.log(`${id.padEnd(11)} ${String(picks[id] ?? 0).padStart(6)} ${String(kills[id] ?? 0).padStart(6)}  ${picks[id] ? ((kills[id] ?? 0) / picks[id]).toFixed(2) : '-   '}  ${((harm[id] ?? 0) / (picks[id] || n)).toFixed(0).padStart(14)}`);
  const mine = flat('mine'), mid = (k, p) => mine.map(r => r[k]).sort((a, b) => a - b)[Math.floor(p * mine.length)]?.toFixed(1), fell = mine.filter(r => r.dead < 999);
  if (player !== 'ai') console.log(`\nYOU (${player})   wins ${pct(wins.you ?? 0, n)} of rounds   first hit after ${mid('hitAt', .5)} s (10% before ${mid('hitAt', .1)})   dead after ${mid('dead', .5)} s (10% before ${mid('dead', .1)})   attackers in the first 8 s ${(mine.reduce((s, r) => s + r.by, 0) / mine.length).toFixed(2)}, all three in ${pct(mine.filter(r => r.by === 3).length, mine.length)}   died by ${show(count(fell.map(r => r.cause)))}`);
  const use = {}; for (const a of all) for (const k in a.use) use[k] = (use[k] ?? 0) + a.use[k];
  console.log(`utilities at work           ${show(Object.fromEntries(Object.entries(use).map(([k, v]) => [k, Math.round(v)])))}`);
  const rest = show(count(deaths.filter(d => kill(d) && !d.item).map(d => d.cause)));
  if (rest) console.log(`other kills                 ${rest}`);
  if (process.env.DETAIL) { console.log('\nidle', JSON.stringify(idle.filter(i => i.span > 4).slice(0, 12))); console.log('blind', JSON.stringify(flat('blind').slice(0, 30))); }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [matches = 16, difficulty = 'normal', first = 1, player = 'ai'] = process.argv.slice(2);
  if (process.env.WORKER) {
    const res = [], end = Date.now() + (process.env.SECONDS ?? 50) * 1000;
    for (const s of process.env.WORKER.split(',')) if (Date.now() < end) res.push(await play(+s, difficulty, { deadline: end, player }));
    process.stdout.write(JSON.stringify(res));
  } else {
    const seeds = Array.from({ length: +matches }, (_, i) => +first + i), n = Math.min(+matches, 6), t0 = Date.now();
    const all = await Promise.all(Array.from({ length: n }, (_, k) => new Promise((ok, no) => {
      const p = spawn(process.execPath, [fileURLToPath(import.meta.url), matches, difficulty, first, player], { env: { ...process.env, WORKER: seeds.filter((_, i) => i % n === k).join() }, stdio: ['ignore', 'pipe', 'inherit'] });
      let s = ''; p.stdout.on('data', d => s += d); p.on('close', code => code ? no(new Error(`worker ${k} failed`)) : ok(JSON.parse(s)));
    })));
    const flat = all.flat();
    report(flat, player);
    console.log(`\n${((Date.now() - t0) / 1000).toFixed(0)} s, ${(flat.reduce((n, a) => n + a.steps, 0) * DT / ((Date.now() - t0) / 1000)).toFixed(0)} times real speed`);
  }
}
