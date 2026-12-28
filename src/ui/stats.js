// Match statistics, read from the simulation's events. Pure, so tools/play.mjs can test it without a page.
export function createStats(count) {
  const rows = Array.from({ length: count }, () => ({ kills: 0, taken: 0, lost: 0, shots: 0, landed: 0, damage: {} }));
  let last, was = [];
  return { rows,
    step(sim) {
      if (sim !== last) { last = sim; was = sim.fighters.map(() => true); }
      const landed = new Set();
      for (const e of sim.events) {
        const by = e.by >= 0 && e.by !== e.fighter ? rows[e.by] : null;
        if (e.t === 'shot' && e.item !== 'grapple') by.shots++;
        if (e.fighter === undefined || !was[e.fighter]) continue; // corpses do not count
        if (e.t === 'hit' && by) {
          by.damage[e.item] = (by.damage[e.item] ?? 0) + e.dmg;
          if (['bullet', 'nail'].includes(e.kind) || e.item === 'rocket' && e.kind === 'blast') landed.add(e.by); // a shotgun blast is one shot, however many pellets land
        }
        if (e.t === 'sever') { rows[e.fighter].lost++; if (by) by.taken++; }
        if (e.t === 'death' && by) by.kills++;
      }
      for (const i of landed) rows[i].landed++;
      was = sim.fighters.map(f => f.alive);
    } };
}
export const accuracy = r => r.shots ? `${Math.min(100, Math.round(r.landed / r.shots * 100))}%` : 'no shots';
export const favourite = r => Object.entries(r.damage).sort((a, b) => b[1] - a[1])[0]?.[0];
