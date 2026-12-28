// The five arenas as plain data: art, physics and rivals all read this. Units: a fighter is about 2 tall.
// plats: x = centre, top = surface you stand on, w, h, oneWay = jump up through it and press S to drop down. solid blocks have no oneWay.
// hazards: circles that hurt. dps = health a second from the touching part, sever = cuts the touching part off.
// movers: things that move on a clock. The simulation reports their x, y, a every step under the same id.
// kill: outside this box you die. view: the camera never leaves it.
const p = (x, top, w, h, oneWay = false, id) => ({ x, top, w, h, oneWay, id });
export const ARENAS = {
  locker: { name: 'Cold Storage', gravity: -22, friction: 1,
    plats: [p(-7.9, 0, 9.2, 4), p(7.9, 0, 9.2, 4), p(-8.1, 3.1, 4.8, .32, true), p(8, 2.7, 4.6, .32, true), p(.1, 3.7, 4, .3, true), p(6.1, 6.1, 3.4, .32, true), p(-4.6, 6.3, 2.8, .32, true),
      p(-12.8, 24, .6, 28), p(12.8, 24, .6, 28)], // side walls of the room, too high to stand on
    hazards: [{ id: 'rollerL', x: -1.42, y: -1.75, r: 1.36, dps: 60, spin: -3 }, { id: 'rollerR', x: 1.42, y: -1.75, r: 1.36, dps: 60, spin: 3 }],
    movers: [], kill: { x0: -14, x1: 14, y0: -3.6, y1: 40 }, view: { x0: -12.5, x1: 12.5, y0: -3.2, y1: 11 },
    spawns: [[-10, 0], [-5, 0], [5, 0], [10, 0]] },
  roofs: { name: 'Neon Rooftops', gravity: -22, friction: .35,
    plats: [p(-7.6, 0, 8.6, 12), p(8.1, .9, 7.4, 12), p(.55, 2.7, 4.6, .42, true, 'crane'), p(-8.6, 3.5, 3.7, .26, true), p(-4.7, 1.05, 1.7, 1.05), p(8, 5, 5.4, .24, true)],
    hazards: [], movers: [{ id: 'crane', kind: 'swing', x: .55, y: 2.7, pivotY: 16, angle: .055, period: 5 }], // the beam swings under its cable; standing fighters ride along
    kill: { x0: -17, x1: 17, y0: -7, y1: 40 }, view: { x0: -13, x1: 13, y0: -4.5, y1: 11.5 }, spawns: [[-10.5, 0], [-6.8, 0], [6, .9], [10.5, .9]] },
  train: { name: 'Dusk Freight', gravity: -22, friction: 1,
    plats: [p(-7.8, 0, 8.6, 2.7), p(-9.4, 2.7, 4.6, 2.6), p(1, -1.5, 7.2, .4), p(2.9, -.3, 1.4, 1.2), p(8.7, .15, 5.8, .16), p(8.7, -.02, 6.6, 2.9), p(1.1, 2.5, 4.2, .26, true), p(7.8, 3.6, 3.6, .26, true)],
    hazards: [], movers: [{ id: 'signal', kind: 'sweep', every: 12, warn: 1.5, speed: 26, fromX: 18, toX: -18, y: 4.3, w: .3, h: 1.1, dmg: 40, push: 14, blunt: true }], // hits heads on the upper container and the high decks
    kill: { x0: -17, x1: 17, y0: -4.3, y1: 40 }, view: { x0: -13, x1: 13, y0: -5, y1: 10.5 }, spawns: [[-10.5, 2.7], [-5, 0], [1, -1.5], [9.5, .15]] },
  sawmill: { name: 'Whiteout Sawmill', gravity: -22, friction: .8,
    plats: [p(-7.7, 0, 8.8, 4), p(8, 0, 8.2, 4), p(-9.1, .95, 4.3, 1), p(-9.1, 1.95, 3.2, 1), p(-3.1, 4.95, 4.4, .9, true), p(7.7, 3, 6.2, .3, true), p(9.2, 5.9, 3.9, .3, true), p(1.9, 3.4, 2.4, .24, true)],
    hazards: [{ id: 'blade', x: .35, y: -.35, r: 1.65, sever: true, spin: 9 }], movers: [],
    kill: { x0: -17, x1: 17, y0: -3.4, y1: 40 }, view: { x0: -13, x1: 13, y0: -3.4, y1: 11 }, spawns: [[-9.1, 1.95], [-5, 0], [5.5, 0], [10.5, 0]] },
  orbit: { name: 'Orbital Breach', gravity: -4.5, takeoff: 6.7, friction: 1, pull: { x: 13, y: 4.4, a: .55 }, // a gentle pull towards the torn hull
    plats: [p(-6.4, 0, 11.4, 1.1), p(6.6, -.7, 5.6, 1), p(-8.6, 3.3, 3.8, .4, true), p(-.6, 3, 3.6, .4, true), p(5.9, 3.7, 3.4, .4, true), p(-4.4, 6.3, 3.6, .4, true), p(3, 6.5, 2.6, .4, true)],
    hazards: [], movers: [], kill: { x0: -17, x1: 17, y0: -6, y1: 18 }, view: { x0: -13, x1: 13.5, y0: -3, y1: 13.5 }, spawns: [[-10.5, 0], [-6.5, 0], [-2, 0], [6.6, -.7]] },
};
export const ARENA_IDS = Object.keys(ARENAS);
