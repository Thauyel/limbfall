// What each place sounds like when nobody is fighting, and the echo it gives to everything that happens in it.
import { SR, TAU, make, rng, noise, tone, modes, grains, bump, wander, filt, add, verb, loopify, finish } from './audio-dsp.js';
import { SONGS } from './audio-music.js';

const hold = { a: .001, h: 60, d: 1 }; // a layer that lasts the whole loop
const wide = (R, len, f) => [0, 1].map(side => { const o = make(len + 1); f(o, R, side); return o; }); // one second extra for the seamless blend
const BUILD = {
  locker: [10, -37, (o, R, side) => { // fan blades passing, mains hum, two tired tubes, water
    const w = wander(R, 1.1), blade = s => .62 + .38 * Math.sin(TAU * 7 * s + side * .7);
    noise(o, R, { ...hold, type: 'lp', f: 420, gain: .5, am: blade }); noise(o, R, { ...hold, f: 1100, q: .5, gain: .12, am: blade }); for (const [f, g] of [[50, .22], [100, .2], [150, .08]]) tone(o, { ...hold, f, gain: g });
    const buzz = make(11); tone(buzz, { ...hold, wave: 'pulse', width: .12, f: 100, gain: .2 }); filt(buzz, 'bp', side ? 2900 : 2300, 1.4); for (let i = 0; i < buzz.length; i++) { const s = i / SR; buzz[i] *= (side ? w(s * 6) > .55 : w(s * 5) > .7) ? .25 : 1; } add(o, buzz, .5);
    for (let j = 0; j < 4; j++) { const at = .5 + 9 * R(), f = 900 + 700 * R(); tone(o, { at, a: .001, d: .02, f: s => f * (1 + 9 * s), gain: .3 }); } modes(o, { at: 2 + 5 * R(), gain: .05, a: .003, list: [[530, .3, 1], [1240, .2, .7], [2130, .1, .5]] }); }],
  roofs: [9, -35, (o, R, side) => { // rain in three sizes over a far-off city
    noise(o, R, { ...hold, type: 'hp', f: 4200, gain: .16 }); noise(o, R, { ...hold, f: 1700, q: .4, gain: .2 }); grains(o, R, { dur: 9.9, n: 700, f: [1400, 6500], d: [.001, .004], gain: .5, noisy: true }); grains(o, R, { dur: 9.9, n: 90, f: [600, 1900], d: [.004, .012], gain: .3, rise: .4 }); // drops, then puddles
    const w = wander(R, .5); noise(o, R, { ...hold, type: 'lp', f: 170, gain: .5, am: s => .8 + .3 * w(s) }); noise(o, R, { at: 2 + side * .3, a: 1.4, h: .4, d: .6, f: bump(260, 520, 1.6, 1), q: .8, gain: .28 }); // one car, streets below
    if (side) { const n = make(10); tone(n, { ...hold, wave: 'pulse', width: .1, f: 120, gain: .2 }); add(o, filt(n, 'bp', 1900, 1.2), .35); } }], // the sign hums on the right
  train: [8 * 240 / SONGS.train.bpm, -31, (o, R, side) => { // same length and beat as its music, so the wheels never argue with the drums
    const w = wander(R, .9), v = wander(R, 9); noise(o, R, { ...hold, type: 'lp', f: 150, gain: .8, am: s => .8 + .25 * v(s) }); noise(o, R, { ...hold, f: s => 520 + 190 * w(s), q: .7, gain: .3, am: s => .7 + .35 * w(s + .4) }); noise(o, R, { ...hold, type: 'hp', f: 3500, gain: .05, am: s => .6 + .5 * w(s) });
    const bar = 240 / SONGS.train.bpm; for (let b = 0; b < 17; b++) for (const [d, g] of [[0, 1], [.052, .75]]) { const at = b * bar / 2 + d + side * .004; if (at > o.length / SR) break; noise(o, R, { at, a: .001, d: .02, type: 'lp', f: 900, gain: .7 * g }); modes(o, { at, gain: .3 * g, list: [[410, .03, 1], [1130, .02, .6]] }); }
    modes(o, { at: 3.1 + side, gain: .03, a: .1, list: [[1720, .35, 1], [2590, .3, .7]] }); }], // a flange squeals
  sawmill: [11, -34, (o, R, side) => { // wind finding gaps in the planks, snow against wood
    const w = wander(R, .55), v = wander(R, .8); noise(o, R, { ...hold, f: s => 430 + 230 * w(s), q: 1.1, gain: .5, am: s => .6 + .45 * w(s) }); noise(o, R, { ...hold, f: s => 1250 + 330 * v(s), q: 11, gain: .13, am: s => Math.max(0, v(s)) }); noise(o, R, { ...hold, type: 'lp', f: 130, gain: .45 }); noise(o, R, { ...hold, type: 'hp', f: 5200, gain: .05, am: s => .5 + .5 * w(s) });
    grains(o, R, { dur: 11.5, n: 160, f: [2500, 7000], d: [.0008, .002], gain: .12, noisy: true }); for (const at of [3.2, 7.9]) if (side === (at > 5 ? 1 : 0)) for (let j = 0; j < 22; j++) modes(o, { at: at + j * .021 + .012 * R(), gain: .09, list: [[340 + j * 3, .02, 1], [790, .012, .6]] }); }], // a beam shifts
  orbit: [12, -36, (o, R, side) => { // life support, heard through a hull
    const w = wander(R, .4); for (const [f, g] of [[55, .4], [55.4, .35], [82.6, .2], [110.3, .14], [165, .07]]) tone(o, { ...hold, f: f + side * .23, gain: g }); noise(o, R, { ...hold, type: 'lp', f: 300, gain: .28, am: s => .8 + .25 * w(s) }); noise(o, R, { ...hold, f: 880, q: 1.2, gain: .07 });
    modes(o, { at: 1.8 + side * .02, gain: .16, a: .02, list: [[61, 1, 1], [97, .8, .8], [152, .6, .5]] }); modes(o, { at: 7.4 - side * .02, gain: .1, a: .015, list: [[73, .9, 1], [131, .7, .7], [214, .4, .4]] }); // the hull works
    for (const at of [4.6, 4.82, 10.1]) tone(o, { at, a: .004, h: .05, d: .03, f: 990, gain: side ? .05 : .025 }); }],
};
export function renderAmbience(id) { const [len, lufs, f] = BUILD[id], x = wide(rng(len * 71 + id.length), len, f).map(o => loopify(o, len)); return finish(x, lufs, { loop: true, win: len }); }

/** Impulse response: a few hard early echoes, then a wash whose top fades before its bottom. */
const ROOMS = { locker: { t: 1.1, dark: .55, early: [9, 17, 23, 31, 44] }, roofs: { t: .9, dark: .3, early: [62, 118, 171] }, train: { t: .5, dark: .3, early: [24, 41] }, sawmill: { t: .8, dark: .2, early: [38, 96] }, orbit: { t: 1.7, dark: .28, early: [6, 11, 19, 28, 37, 53] } };
export function renderRoom(id) {
  const { t, dark, early } = ROOMS[id], R = rng(id.length + 5), len = t * 1.1;
  const x = [0, 1].map(() => { const o = make(len); noise(o, R, { at: .012, a: .006, d: t / 6.9, f: 620, q: .5, gain: .5 }); noise(o, R, { at: .008, a: .004, d: t / 6.9 * dark, f: 2600, q: .5, gain: .5 }); for (const ms of early) noise(o, R, { at: ms / 1000 * (.94 + .12 * R()), a: .0002, d: .0012, f: 1900, q: .5, gain: 2.2 * (1 - ms / 260) }); return filt(filt(o, 'hp', 190), 'hp', 190); }); // no bass in the echo, it would only boom
  // .35: the energy sits in an eighth of the spectrum, so this is unity there
  const k = .35 / Math.sqrt(x[0].reduce((s, v) => s + v * v, 0)); return x.map(o => o.map((v, i) => v * k * Math.min(1, (o.length - i) / 2000)));
}
