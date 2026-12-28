// Every effect: how loud (LUFS of its loudest tenth of a second), how important (pri), how many different takes (n),
// the shortest gap between two of them, how many may sound at once (max), its length, and the layers that build it.
import { SR, make, sweep, glide, bump, wander, between, noise, tone, modes, grains, blastwave, filt, drive, add, pluck, loopify } from './audio-dsp.js';

// ---- building blocks ----
const vary = (R, x, k = .08) => x * (1 + (R() * 2 - 1) * k);
const knock = (o, R, at, f, gain, d = .005) => { // one hard metal or plastic part hitting another
  noise(o, R, { at, a: .0002, d: d * .8, f, q: .7, gain }); // many short, uneven rings: a few long ones would sound like a bell
  modes(o, { at, gain: gain * .3, list: Array.from({ length: 11 }, (_, j) => { const k = .55 * 1.24 ** j * vary(R, 1, .1); return [f * k, d * vary(R, 2, .5) / Math.sqrt(k), 1 / (1 + Math.abs(Math.log2(k)))]; }) });
};
const thump = (o, at, hz, gain, d, drop = .02, a = .002) => tone(o, { at, a, d, gain, f: sweep(hz * 2.4, hz, drop) });
const squelch = (o, R, { at = 0, dur = .2, n = 16, gain = .5, f = [260, 1300], q = 3 }) => {
  const w = wander(R, 26); grains(o, R, { at, dur, n: Math.round(n * 1.6), f, d: [.003, .015], gain: gain * .75, rise: .1, bias: 1.7 }); // real bubbles barely rise; more than this is a cartoon
  noise(o, R, { at, a: .004, h: dur * .2, d: dur * .3, type: 'bp', q, f: s => 750 * 2.4 ** w(s), gain, am: s => .55 + .45 * w(s + 1.7) });
};
const slapWet = (o, R, at, gain) => { noise(o, R, { at, a: .0006, d: .009, type: 'lp', f: 3400, gain }); noise(o, R, { at, a: .002, d: .03, type: 'lp', f: 620, q: 1, gain: gain * .8 }); };
const snap = (o, R, { at = 0, n = 6, dur = .08, gain = 1, f = [1000, 3600] }) => { // dry stick or celery: one big crack, then splinters
  noise(o, R, { at, a: .0002, d: .0035, f: vary(R, 1900), q: .8, gain }); modes(o, { at, gain: gain * .7, list: [[vary(R, 780), .012, 1], [vary(R, 1420), .009, .8], [vary(R, 2650), .006, .6]] });
  grains(o, R, { at: at + .006, dur, n, f, d: [.0012, .004], gain: gain * .9, noisy: true, bias: 1.4, fade: .6 });
};
const air = (o, R, { at = 0, t, w, lo, hi, gain = 1, q = 1.6 }) => // something moving fast past you: pitch and level peak together
  noise(o, R, { at, a: .004, h: t * 2.4, d: .02, q, f: bump(lo, hi, t, w * 1.1), gain, am: s => Math.exp(-(((s - t) / w) ** 2)) });
const spurt = (o, R, { at, dur, gain, beats = 3 }) => { // pressurised liquid in pulses
  const w = wander(R, 60); noise(o, R, { at, a: .02, h: dur * .7, d: dur * .12, f: s => 2300 - 1100 * s / dur + 500 * w(s), q: 1.1, gain, am: s => Math.max(0, Math.cos((s / dur * beats % 1) * 2.6)) ** 1.5 * (1 - .6 * s / dur) * (.7 + .3 * w(s * 2)) });
  grains(o, R, { at, dur, n: 26, f: [500, 2100], d: [.003, .01], gain: gain * .5, rise: .12, fade: .5 });
};
const gun = (o, R, p) => {
  blastwave(o, { gain: p.crack, t: p.wave });
  noise(o, R, { a: .0002, d: p.snap, type: 'hp', f: p.snapHz, gain: p.crack * .7 });
  noise(o, R, { a: .0006, d: p.body, type: 'lp', q: .8, f: sweep(vary(R, p.open), p.close, p.body), gain: 2 });
  noise(o, R, { a: .0008, d: p.body * 1.3, f: sweep(vary(R, p.bark * 1.5), p.bark, p.body), q: .9, gain: 1.5 }); // the bark: what small speakers can play
  thump(o, .001, vary(R, p.hz, .05), p.low, p.lowT, .012, .002); drive(o, p.drive);
  noise(o, R, { at: .008, a: .01, d: p.tail, type: 'lp', f: sweep(p.tailHz, p.tailHz * .18, p.tail * .8), gain: p.tailGain });
};
const engine = (R, { dur, hz, jitter, lump, body, gain = 1 }) => { // two-stroke: one damped exhaust pulse per turn
  const o = make(dur), n = Math.round(dur * hz);
  for (let j = 0; j < n; j++) {
    const at = (j + (R() - .5) * jitter) / hz, g = gain * (1 - lump * R()), s = make(.06), k = vary(R, 1, .05);
    modes(s, { gain: g, a: .001, list: [[body * k, .011, 1], [body * 2.7 * k, .006, .7], [body * 6.1 * k, .003, .4]] }); noise(s, R, { a: .0006, d: .004, f: 1700, q: .6, gain: g * .45 });
    const p = Math.round(at * SR); for (let i = 0; i < s.length; i++) o[(((p + i) % o.length) + o.length) % o.length] += s[i];
  }
  return o;
};
const voice = (o, R, { dur, f0, form, breath, gain = 1, a = .02 }) => { // throat, two mouth resonances, then the mask in front of it
  const s = make(o.length / SR), w = wander(R, 34), t = make(o.length / SR);
  tone(s, { a, h: dur * .45, d: dur * .16, wave: 'saw', f: x => f0(x) * (1 + .035 * w(x)), gain: .8 }); noise(s, R, { a: a * .6, h: dur * .5, d: dur * .2, type: 'bp', f: 1300, q: .5, gain: breath });
  for (const [f, q, g] of form) add(t, filt(s.slice(), 'bp', x => f * (1.12 - .3 * Math.min(1, x / dur)), q), g); // the mouth closes
  filt(t, 'lp', 1500, .9); add(t, filt(t.slice(), 'bp', 410, 3), .7); drive(t, 1.6); add(o, t, gain);
};
const chord = (o, R, { at = 0, hz, notes, h, d, cut, gain, a = .01 }) => { // brassy, distorted stinger chord
  const s = make(Math.min(o.length / SR - at, h + d * 7)); for (const n of notes) for (const c of [-.006, .005]) tone(s, { a, h, d, wave: 'saw', f: hz * 2 ** (n / 12) * (1 + c), gain: .3, phase: R() });
  filt(s, 'lp', x => cut[0] + (cut[1] - cut[0]) * Math.exp(-x / cut[2]), 1.1); add(o, drive(s, 1.8), gain, at);
};
const drum = (o, R, at, hz, gain, d = .22) => { thump(o, at, hz, gain, d, .03); noise(o, R, { at, a: .0005, d: .022, type: 'lp', f: 2600, gain: gain * 1.3 }); modes(o, { at, gain: gain * .5, list: [[hz * 2.9, .05, 1], [hz * 5.2, .03, .8], [hz * 9.7, .015, .6]] }); }; // the skin, so it carries on small speakers

const S = (lvl, pri, n, gap, max, len, build) => ({ lvl, pri, n, gap, max, len, build });
const L = (lvl, len, build) => ({ lvl, len, build, loop: true, n: 1 });

export const SOUNDS = {
  // ---- guns ----
  pistol: S(-14, 6, 3, .05, 4, .5, (o, R) => { gun(o, R, { crack: 2, wave: .0004, snap: .006, snapHz: 3200, body: .018, bark: 950, open: 7000, close: 900, hz: 118, low: .8, lowT: .026, drive: 1.5, tail: .09, tailHz: 2800, tailGain: .3 }); knock(o, R, vary(R, .055), 2900, .3); knock(o, R, vary(R, .09), 2100, .26); }),
  smg: S(-16.5, 5, 5, .05, 4, .24, (o, R) => { gun(o, R, { crack: 1.2, wave: .00025, snap: .004, snapHz: 4400, body: .01, bark: 1500, open: 6000, close: 1500, hz: 190, low: .4, lowT: .014, drive: 1.3, tail: .035, tailHz: 3600, tailGain: .2 }); knock(o, R, vary(R, .024), vary(R, 1650), .9, .005); knock(o, R, vary(R, .047), vary(R, 2500), .6, .004); }),
  shotgun: S(-9, 7, 3, .06, 3, 1.5, (o, R) => { gun(o, R, { crack: 2.2, wave: .0014, snap: .012, snapHz: 1700, body: .055, bark: 330, open: 4600, close: 300, hz: 56, low: 1.2, lowT: .085, drive: 2, tail: .28, tailHz: 1900, tailGain: .5 }); }),
  pump: S(-21, 4, 2, .2, 2, .42, (o, R) => { // back, then forward and lock
    noise(o, R, { a: .012, h: .035, d: .012, f: glide(1500, 2500, .05), q: 1.4, gain: .22 }); knock(o, R, .055, vary(R, 1250), .8, .009); thump(o, .055, 170, .35, .02);
    noise(o, R, { at: .17, a: .012, h: .03, d: .01, f: glide(2600, 1700, .05), q: 1.4, gain: .22 }); knock(o, R, .222, vary(R, 1800), 1, .008); thump(o, .222, 210, .4, .022); knock(o, R, .236, 3300, .4, .004); }),
  rifle: S(-12, 6, 4, .05, 4, .85, (o, R) => { gun(o, R, { crack: 2.6, wave: .0006, snap: .01, snapHz: 2600, body: .028, bark: 620, open: 9000, close: 600, hz: 82, low: .8, lowT: .036, drive: 2, tail: .16, tailHz: 3800, tailGain: .4 }); noise(o, R, { at: vary(R, .075), a: .003, d: .035, f: 1500, q: .7, gain: .3 }); knock(o, R, vary(R, .06), 2400, .25); }),
  nailgun: S(-18, 5, 4, .05, 3, .34, (o, R) => { // piston, nail, air let out
    knock(o, R, 0, vary(R, 1100), .5, .006); thump(o, .001, 128, .9, .018, .006); noise(o, R, { a: .0006, d: .014, f: 760, q: 1.2, gain: 1.6 }); drive(o, 1.4);
    noise(o, R, { at: .022, a: .006, h: .03, d: .04, type: 'hp', f: 3600, gain: .26 }); noise(o, R, { at: .024, a: .006, d: .05, f: 2300, q: 2.4, gain: .22 }); }),
  charge: S(-16.5, 7, 1, .2, 4, .86, (o, R) => { // coils winding up, .7 s to the shot
    const f = s => 190 * 11 ** Math.min(1, s / .72), up = s => .15 + .85 * Math.min(1, s / .7) ** 1.6;
    tone(o, { a: .03, h: .74, d: .012, f, wave: 'saw', gain: .32, am: up }); tone(o, { a: .03, h: .74, d: .012, f: s => f(s) * 1.507, wave: 'saw', gain: .2, am: up }); tone(o, { a: .03, h: .74, d: .012, f: 58, wave: 'saw', gain: .5, am: up });
    filt(o, 'lp', s => 700 + 5200 * Math.min(1, s / .72) ** 2, 1.4); drive(o, 1.5); grains(o, R, { at: .15, dur: .6, n: 34, f: [2600, 7500], d: [.001, .004], gain: .5, noisy: true, bias: .55 }); }),
  railgun: S(-7, 8, 2, .1, 2, 2, (o, R) => {
    blastwave(o, { gain: 2.4, t: .0009 }); noise(o, R, { a: .0002, d: .022, type: 'hp', f: 2200, gain: 1.8 }); noise(o, R, { d: .06, type: 'lp', f: sweep(11000, 700, .06), gain: 2.2 }); thump(o, .001, 44, 1, .13, .03, .002);
    tone(o, { d: .06, wave: 'saw', f: sweep(1900, 130, .024), gain: .9 }); drive(o, 2);
    modes(o, { at: .004, gain: .3, a: .002, list: [[183, .3, .8], [418, .42, .9], [979, .3, .8], [1633, .22, .6], [2741, .14, .4]] }); // the rails ring
    const w = wander(R, 90); noise(o, R, { at: .04, a: .02, h: .12, d: .24, type: 'hp', f: 3000, gain: .45, am: s => Math.max(0, w(s)) ** 2 * 2 }); grains(o, R, { at: .08, dur: 1, n: 46, f: [2200, 8000], d: [.001, .005], gain: .7, noisy: true, bias: 1.8, fade: .8 }); }),
  rocket: S(-12, 7, 2, .1, 2, 1.1, (o, R) => { // hollow tube, then the motor catches
    thump(o, 0, 72, 1, .06, .02); modes(o, { gain: .8, a: .002, list: [[142, .06, 1], [288, .05, .9], [431, .035, .7], [577, .025, .5]] }); noise(o, R, { a: .001, d: .05, type: 'lp', f: sweep(3600, 500, .04), gain: 1.5 }); drive(o, 1.6);
    noise(o, R, { at: .05, a: .06, h: .18, d: .17, f: s => 900 + 1700 * Math.exp(-(((s - .1) / .16) ** 2)), q: .6, gain: 1.1 }); noise(o, R, { at: .05, a: .06, h: .1, d: .16, type: 'lp', f: 420, gain: .5 }); }),
  casing: S(-34, 1, 4, .03, 4, .4, (o, R) => { let t = 0; for (let j = 0, g = 1; j < 3; j++, g *= .5) { modes(o, { at: t, gain: g, list: [[vary(R, 4100), .03, 1], [vary(R, 6700), .02, .7], [vary(R, 9100), .012, .4]] }); t += vary(R, .12 - j * .04, .2); } }),
  shell: S(-33, 1, 2, .05, 3, .4, (o, R) => { let t = 0; for (let j = 0, g = 1; j < 3; j++, g *= .5) { modes(o, { at: t, gain: g, list: [[vary(R, 760), .014, 1], [vary(R, 1650), .01, .7], [vary(R, 3400), .008, .5]] }); t += vary(R, .13 - j * .045, .2); } }),
  empty: S(-25, 4, 2, .1, 2, .12, (o, R) => { knock(o, R, 0, vary(R, 2700), .9, .0025); knock(o, R, .021, 1700, .4, .003); }),

  // ---- blast ----
  blast: S(-4.5, 9, 3, .06, 3, 3, (o, R) => {
    blastwave(o, { gain: 3, t: .0022 }); noise(o, R, { a: .0003, d: .03, type: 'hp', f: 1500, gain: 1.6 }); noise(o, R, { a: .0008, d: .11, type: 'lp', q: .8, f: sweep(6500, 330, .1), gain: 2.6 }); noise(o, R, { a: .002, d: .16, f: sweep(900, 260, .12), q: .8, gain: 1.6 });
    tone(o, { at: .002, a: .006, d: .2, f: sweep(125, 33, .07), gain: 1.2 }); drive(o, 2);
    const w = wander(R, 13); noise(o, R, { at: .03, a: .05, h: .12, d: .42, type: 'lp', f: sweep(1500, 170, .45), gain: .75, am: s => .7 + .45 * w(s) }); // rolling
    grains(o, R, { at: .2, dur: 2, n: 60, f: [260, 3200], d: [.003, .016], gain: .55, noisy: true, bias: 1.5, fade: .85 }); // debris coming down
    blastwave(o, { gain: 1, t: .0016 }); }), // the crack stands above the boom
  pinclank: S(-24, 3, 3, .08, 3, .45, (o, R) => { modes(o, { gain: 1, list: [[vary(R, 620), .05, 1], [vary(R, 1480), .07, .8], [vary(R, 2590), .05, .5], [vary(R, 4300), .03, .3]] }); thump(o, 0, 130, .7, .02); noise(o, R, { d: .004, f: 2200, gain: .7 }); }),
  ricochet: S(-24, 2, 5, .035, 3, .4, (o, R) => { noise(o, R, { a: .0002, d: .004, type: 'hp', f: 2500, gain: 1 }); modes(o, { gain: .5, list: [[vary(R, 1900, .2), .02, 1], [vary(R, 3300, .2), .015, .7]] }); if (R() < .6) { const f = between(R, 2600, 4200); tone(o, { at: .004, a: .004, d: .07, f: s => f * (1 - .9 * s) + 60 * Math.sin(s * 260), gain: .3 }); } grains(o, R, { at: .01, dur: .15, n: 7, f: [1500, 6000], d: [.002, .005], gain: .3, noisy: true, fade: .7 }); }),

  // ---- swings ----
  swingKatana: S(-23, 4, 3, .08, 3, .34, (o, R) => { air(o, R, { t: .075, w: .035, lo: 700, hi: vary(R, 3900), gain: 1, q: 2.2 }); air(o, R, { t: .08, w: .05, lo: 400, hi: 1500, gain: .4 }); modes(o, { at: .05, gain: .035, a: .03, list: [[3170, .09, 1], [5230, .07, .8], [7480, .05, .6]] }); }),
  swingAxe: S(-22, 4, 3, .1, 3, .5, (o, R) => { air(o, R, { t: .14, w: .062, lo: 220, hi: vary(R, 1250), gain: 1 }); air(o, R, { t: .15, w: .04, lo: 900, hi: 2600, gain: .28 }); }),
  swingSledge: S(-21, 4, 2, .1, 3, .62, (o, R) => { air(o, R, { t: .2, w: .088, lo: 110, hi: vary(R, 560), gain: 1, q: 1.3 }); air(o, R, { t: .2, w: .06, lo: 300, hi: 1000, gain: .3 }); }),
  swingBat: S(-23, 4, 3, .08, 3, .38, (o, R) => { air(o, R, { t: .095, w: .042, lo: 300, hi: vary(R, 1800), gain: 1, q: 1.8 }); air(o, R, { t: .11, w: .02, lo: 2000, hi: 5200, gain: .16, q: 4 }); }), // the nails whistle
  swingLimb: S(-24, 3, 3, .08, 3, .38, (o, R) => { air(o, R, { t: .1, w: .05, lo: 240, hi: 900, gain: 1, q: 1.1 }); grains(o, R, { at: .05, dur: .16, n: 9, f: [350, 900], d: [.004, .012], gain: .35, rise: .1 }); }),

  // ---- hits ----
  flesh: S(-17, 5, 5, .03, 5, .32, (o, R) => { slapWet(o, R, 0, 1); thump(o, 0, vary(R, 120), .8, .022, .008); squelch(o, R, { at: .008, dur: .11, n: 12, gain: .42 }); }),
  nailflesh: S(-19, 5, 3, .04, 3, .26, (o, R) => { knock(o, R, 0, 1900, .35, .003); slapWet(o, R, .001, .8); squelch(o, R, { at: .01, dur: .07, n: 7, gain: .35, f: [500, 1900] }); }),
  slice: S(-14.5, 6, 4, .04, 4, .55, (o, R) => { // edge through cloth, then what is under it
    noise(o, R, { a: .008, d: .035, f: glide(6800, 2600, .07), q: 1.1, gain: .9 }); grains(o, R, { dur: .07, n: 14, f: [2600, 7000], d: [.001, .003], gain: .5, noisy: true }); slapWet(o, R, .03, .75); squelch(o, R, { at: .035, dur: .2, n: 18, gain: .6, f: [320, 1500] }); modes(o, { gain: .05, a: .004, list: [[3170, .12, 1], [5230, .1, .8], [7480, .07, .6]] }); }),
  chop: S(-12, 6, 3, .05, 3, .6, (o, R) => { thump(o, 0, 92, .9, .032, .01); noise(o, R, { a: .0004, d: .016, type: 'lp', f: 2600, gain: 1.8 }); modes(o, { gain: .8, list: [[vary(R, 310), .02, 1], [vary(R, 690), .014, .8]] }); drive(o, 1.5); snap(o, R, { at: .012, n: 7, gain: 1 }); squelch(o, R, { at: .03, dur: .24, n: 20, gain: .75, f: [220, 1000] }); }),
  sledge: S(-10, 7, 3, .05, 3, .75, (o, R) => { thump(o, 0, 52, 1.3, .075, .02); noise(o, R, { a: .0006, d: .04, type: 'lp', f: sweep(2400, 380, .03), gain: 2 }); modes(o, { gain: .5, list: [[vary(R, 236), .05, 1], [vary(R, 540), .045, .9], [1270, .03, .5]] }); drive(o, 1.8); snap(o, R, { at: .018, n: 16, dur: .16, gain: 1.3, f: [700, 2800] }); squelch(o, R, { at: .04, dur: .24, n: 16, gain: .5, f: [180, 700] }); }),
  bat: S(-13, 6, 4, .05, 3, .45, (o, R) => { const k = vary(R, 1, .05); modes(o, { gain: 1, list: [[395 * k, .028, 1], [905 * k, .02, .9], [1610 * k, .012, .6], [2480 * k, .008, .4]] }); thump(o, 0, 100, 1, .035, .01); noise(o, R, { a: .0003, d: .006, f: 2300, gain: .8 }); drive(o, 1.4); squelch(o, R, { at: .015, dur: .1, n: 9, gain: .35, f: [500, 1700] }); }),
  slap: S(-16, 5, 3, .05, 3, .4, (o, R) => { slapWet(o, R, 0, 1.3); thump(o, 0, 92, .9, .035, .01); squelch(o, R, { at: .006, dur: .18, n: 18, gain: .6, f: [240, 950], q: 2 }); }),
  boot: S(-17, 5, 3, .06, 3, .3, (o, R) => { thump(o, 0, 128, .9, .022, .01); noise(o, R, { a: .0006, d: .012, f: vary(R, 820), q: .8, gain: 1.7 }); noise(o, R, { at: .003, a: .003, d: .03, f: 2600, q: .6, gain: .4 }); noise(o, R, { at: .02, a: .01, d: .025, type: 'lp', f: 420, gain: .5 }); }), // boot into padding
  bone: S(-15, 6, 5, .05, 3, .32, (o, R) => { snap(o, R, { n: 8, dur: .09, gain: 1 }); snap(o, R, { at: vary(R, .03, .3), n: 4, dur: .06, gain: .55, f: [1500, 4600] }); thump(o, 0, 150, .6, .018, .006); }),
  sever: S(-11, 8, 4, .05, 3, 1.25, (o, R) => { // tearing speeds up, the joint pops, the stump sprays
    const w = wander(R, 70); noise(o, R, { a: .02, h: .1, d: .04, f: glide(900, 2600, .14), q: .8, gain: .8, am: s => .35 + .65 * Math.max(0, w(s * (1 + 4 * s))) }); grains(o, R, { dur: .16, n: 30, f: [900, 4200], d: [.001, .005], gain: .7, noisy: true, bias: .6 });
    snap(o, R, { at: .135, n: 7, gain: 1.1 }); thump(o, .135, 88, 1.3, .045, .012); slapWet(o, R, .137, .9); squelch(o, R, { at: .14, dur: .24, n: 24, gain: .6, f: [220, 1000] }); spurt(o, R, { at: .2, dur: .85, gain: .4 }); }),
  headpop: S(-10, 9, 2, .08, 2, 1.3, (o, R) => { // hollow pop, skull, shower
    tone(o, { a: .001, d: .04, f: sweep(540, 95, .016), gain: 1.6 }); noise(o, R, { a: .0004, d: .02, type: 'lp', f: 4200, gain: 1 }); drive(o, 1.7); snap(o, R, { at: .004, n: 12, dur: .1, gain: .8, f: [1200, 4200] });
    squelch(o, R, { at: .02, dur: .34, n: 34, gain: .7, f: [300, 1700] }); spurt(o, R, { at: .1, dur: .9, gain: .34, beats: 4 }); grains(o, R, { at: .25, dur: .8, n: 16, f: [350, 1500], d: [.004, .012], gain: .3, rise: .12, fade: .6 }); }),
  splat: S(-19, 3, 5, .05, 4, .42, (o, R) => { slapWet(o, R, 0, 1.1); thump(o, 0, 74, .7, .03, .01); squelch(o, R, { at: .01, dur: .2, n: 20, gain: .55, f: [280, 1500] }); }),
  drip: S(-35, 1, 5, .03, 4, .16, (o, R) => { const f = between(R, 480, 950); noise(o, R, { d: .002, f: 2600, gain: .25 }); tone(o, { at: .004, a: .001, d: .014, f: s => f * (1 + 9 * s), gain: 1 }); }),
  thud: S(-16, 5, 4, .08, 4, .55, (o, R) => { thump(o, 0, 63, 1.1, .045, .014); noise(o, R, { a: .001, d: .035, type: 'lp', f: 800, gain: 1.6 }); noise(o, R, { at: .015, a: .015, d: .06, f: 2100, q: .5, gain: .4 }); for (const at of [vary(R, .085, .2), vary(R, .15, .2)]) { thump(o, at, 84, .6, .024); noise(o, R, { at, a: .001, d: .018, type: 'lp', f: 1000, gain: .6 }); } knock(o, R, .05, 1500, .25); }), // torso first, then the limbs
  // ---- moving ----
  stepTile: S(-31, 2, 5, .04, 6, .2, (o, R) => { modes(o, { gain: .6, list: [[vary(R, 1350), .006, 1], [vary(R, 2700), .004, .7]] }); noise(o, R, { a: .0005, d: .007, f: 2100, q: .7, gain: .8 }); thump(o, 0, 120, .8, .018); noise(o, R, { at: .045, a: .006, d: .012, f: 3000, q: .8, gain: .22 }); }),
  stepWet: S(-30, 2, 5, .04, 6, .3, (o, R) => { thump(o, 0, 105, .7, .018); noise(o, R, { a: .001, d: .012, type: 'lp', f: 1500, gain: .6 }); noise(o, R, { at: .006, a: .012, d: .04, type: 'hp', f: 3200, gain: .5 }); grains(o, R, { at: .02, dur: .15, n: 14, f: [900, 3800], d: [.002, .007], gain: .5, rise: .15, fade: .6 }); }),
  stepMetal: S(-29, 2, 5, .04, 6, .4, (o, R) => { const k = vary(R, 1, .07); modes(o, { gain: .7, list: [[212 * k, .055, 1], [437 * k, .045, .8], [871 * k, .03, .6], [1420 * k, .02, .4], [2330 * k, .012, .25]] }); thump(o, 0, 96, .8, .02); noise(o, R, { a: .0005, d: .006, f: 1800, gain: .5 }); }),
  stepSnow: S(-30, 2, 5, .04, 6, .32, (o, R) => { // hundreds of crystals giving way, heel then toe
    noise(o, R, { a: .015, d: .03, type: 'lp', f: 700, gain: .5 }); for (const [at, g] of [[0, 1], [.075, .7]]) { grains(o, R, { at, dur: .075, n: 55, f: [900, 4800], d: [.0008, .003], gain: .5 * g, noisy: true }); noise(o, R, { at, a: .012, h: .02, d: .018, f: 1900, q: .8, gain: .3 * g }); } }),
  stepWood: S(-30, 2, 4, .04, 6, .28, (o, R) => { const k = vary(R, 1, .08); modes(o, { gain: .9, list: [[168 * k, .03, 1], [331 * k, .022, .8], [640 * k, .012, .5]] }); noise(o, R, { a: .0006, d: .008, f: 1300, gain: .6 }); thump(o, 0, 88, .6, .022); }),
  drag: S(-29, 2, 4, .15, 4, .62, (o, R) => { const w = wander(R, 30); noise(o, R, { a: .09, h: .16, d: .06, f: bump(500, 1250, .2, .14), q: .7, gain: .8, am: s => .6 + .4 * w(s) }); squelch(o, R, { at: .1, dur: .3, n: 12, gain: .35, f: [260, 800] }); thump(o, .02, 80, .3, .03); }),
  jump: S(-27, 3, 3, .06, 4, .28, (o, R) => { noise(o, R, { a: .006, d: .025, type: 'lp', f: 900, gain: .8 }); thump(o, 0, 110, .6, .02); air(o, R, { at: .01, t: .07, w: .04, lo: 500, hi: 1300, gain: .5, q: .9 }); }), // cloth and push
  land: S(-22, 4, 4, .06, 4, .34, (o, R) => { for (const [at, g] of [[0, 1], [vary(R, .032, .3), .75]]) { thump(o, at, vary(R, 82), .9 * g, .026, .012); noise(o, R, { at, a: .0008, d: .014, type: 'lp', f: 1300, gain: 1.3 * g }); } noise(o, R, { at: .03, a: .012, d: .045, f: 2300, q: .6, gain: .35 }); }), // both feet, then the scuff
  kick: S(-24, 4, 3, .08, 3, .3, (o, R) => { air(o, R, { t: .06, w: .032, lo: 260, hi: 1100, gain: 1, q: 1.1 }); noise(o, R, { at: .04, a: .004, d: .015, f: 2800, q: .7, gain: .25 }); }),
  wallkick: S(-22, 4, 2, .08, 3, .3, (o, R) => { modes(o, { gain: .8, list: [[142, .028, 1], [290, .02, .6]] }); noise(o, R, { a: .0006, d: .014, type: 'lp', f: 2300, gain: 1.5 }); noise(o, R, { at: .02, a: .02, d: .045, f: 1600, q: .7, gain: .6 }); }),
  // ---- items ----
  warn: S(-18.5, 7, 1, .1, 4, 1.4, (o, R) => { // two radio pings, then the fall
    for (const [at, f] of [[0, 1174.7], [.13, 1568]]) { tone(o, { at, a: .003, h: .045, d: .05, f, gain: .7 }); tone(o, { at, a: .003, h: .03, d: .03, f: f * 2.004, gain: .22 }); }
    tone(o, { at: .3, a: .3, h: .45, d: .05, f: s => 1900 - 900 * s + 12 * Math.sin(s * 46), gain: .16 }); noise(o, R, { at: .3, a: .5, h: .3, d: .05, f: s => 1500 - 700 * s, q: 1.4, gain: .22 }); }),
  landHeavy: S(-19, 5, 3, .06, 3, .55, (o, R) => { thump(o, 0, 78, .9, .034, .012); noise(o, R, { a: .001, d: .02, type: 'lp', f: 1500, gain: 1 }); knock(o, R, 0, vary(R, 900), 1.5, .014); knock(o, R, vary(R, .07), 1500, .8, .009); knock(o, R, vary(R, .15), 1900, .4, .007); }),
  landSoft: S(-21, 5, 2, .06, 3, .4, (o, R) => { modes(o, { gain: .9, list: [[176, .03, 1], [322, .022, .7]] }); noise(o, R, { a: .001, d: .03, type: 'lp', f: 1100, gain: 1.1 }); for (const at of [.03, .1]) noise(o, R, { at, a: .008, d: .03, f: 2700, q: .6, gain: at < .05 ? .5 : .3 }); }), // a packed bag
  pickup: S(-21, 6, 2, .06, 3, .34, (o, R) => { noise(o, R, { a: .01, d: .02, f: 2700, q: .7, gain: .4 }); knock(o, R, .035, vary(R, 1500), .8, .006); knock(o, R, .095, vary(R, 2350), 1, .005); modes(o, { at: .095, gain: .12, list: [[1960, .06, 1], [2940, .05, .6]] }); }),
  throw: S(-24, 4, 3, .06, 3, .34, (o, R) => { air(o, R, { t: .08, w: .045, lo: 350, hi: vary(R, 1500), gain: 1, q: 1.2 }); noise(o, R, { a: .006, d: .02, f: 2300, q: .6, gain: .25 }); }),
  pin: S(-23, 5, 1, .1, 2, .3, (o, R) => { knock(o, R, 0, 3100, .7, .003); modes(o, { at: .03, gain: .6, list: [[3520, .06, 1], [5180, .05, .8], [7900, .03, .5]] }); noise(o, R, { at: .01, a: .01, d: .012, type: 'hp', f: 4000, gain: .3 }); }),
  block: S(-14, 7, 4, .04, 3, .5, (o, R) => { const k = vary(R, 1, .05); modes(o, { gain: 1, list: [[186 * k, .07, 1], [402 * k, .06, .9], [655 * k, .045, .7], [1130 * k, .03, .5], [1920 * k, .02, .35]] }); noise(o, R, { a: .0003, d: .006, f: 2600, q: .6, gain: .9 }); thump(o, 0, 88, .9, .035); drive(o, 1.4); }),
  shieldcrack: S(-11, 8, 2, .1, 2, .95, (o, R) => { noise(o, R, { a: .0002, d: .01, type: 'hp', f: 1700, gain: 1.2 }); thump(o, 0, 90, 1.2, .05); modes(o, { gain: .6, list: [[402, .05, 1], [1130, .04, .7]] }); drive(o, 1.5); grains(o, R, { at: .005, dur: .22, n: 40, f: [1400, 6500], d: [.001, .006], gain: .9, noisy: true, bias: 1.6 }); for (let j = 0; j < 9; j++) knock(o, R, .15 + .55 * R(), between(R, 1300, 3600), .22 * R(), .006); }),
  hook: S(-18, 6, 2, .1, 2, .55, (o, R) => { noise(o, R, { a: .001, d: .02, type: 'lp', f: 2600, gain: .9 }); thump(o, 0, 118, .9, .025, .01); drive(o, 1.4); noise(o, R, { at: .02, a: .03, h: .12, d: .06, f: glide(2400, 5200, .3), q: 3.2, gain: .4, am: s => .7 + .3 * Math.sin(s * 480) }); }), // gas shot and cable running out
  hooklatch: S(-17, 6, 2, .1, 2, .6, (o, R) => { knock(o, R, 0, 1350, 1, .012); modes(o, { gain: .5, list: [[523, .12, 1], [1187, .1, .8], [2310, .07, .5], [3890, .04, .3]] }); thump(o, 0, 105, .7, .03); tone(o, { at: .04, a: .01, d: .07, f: s => 160 + 30 * Math.sin(s * 90), wave: 'saw', gain: .12 }); }), // the cable twangs tight
  trapset: S(-23, 5, 1, .1, 2, .55, (o, R) => { knock(o, R, 0, 900, .8, .012); for (let j = 0; j < 4; j++) knock(o, R, .1 + j * .055, 1700 + j * 160, .45, .004); knock(o, R, .34, 1300, .9, .01); }),
  trap: S(-9.5, 8, 2, .1, 2, .9, (o, R) => { // spring, jaws, bite
    tone(o, { a: .001, d: .02, wave: 'saw', f: sweep(700, 210, .012), gain: .4 }); knock(o, R, .012, 1500, 1.6, .012); modes(o, { at: .012, gain: .8, list: [[468, .12, 1], [1043, .1, .9], [1790, .08, .7], [2870, .06, .5], [4410, .04, .3]] }); thump(o, .012, 92, 1.3, .04); drive(o, 1.7); snap(o, R, { at: .022, n: 7, gain: .8 }); squelch(o, R, { at: .03, dur: .16, n: 14, gain: .4 }); }),
  patch: S(-20, 6, 1, .2, 2, 1.25, (o, R) => { // tape pulled off a roll, a spray, a held breath of relief in two notes
    const w = wander(R, 90); noise(o, R, { a: .02, h: .2, d: .02, f: glide(1700, 3300, .24), q: .9, gain: .6, am: s => .4 + .6 * Math.max(0, w(s * 2)) }); knock(o, R, .25, 1900, .4); noise(o, R, { at: .33, a: .02, h: .2, d: .05, type: 'hp', f: 4200, gain: .22 });
    for (const [at, f] of [[.36, 440], [.5, 659.3]]) { tone(o, { at, a: .02, h: .06, d: .12, f, gain: .42 }); tone(o, { at, a: .02, h: .03, d: .07, f: f * 2, gain: .1 }); } }),
  spare: S(-17, 6, 1, .2, 2, 1.35, (o, R) => { squelch(o, R, { dur: .26, n: 26, gain: .8, f: [200, 900] }); snap(o, R, { at: .27, n: 5, gain: .9 }); thump(o, .27, 90, 1.2, .04); slapWet(o, R, .275, .6); for (let j = 0; j < 6; j++) knock(o, R, .4 + j * .035, 2500 + j * 90, .3, .003); for (const [at, f] of [[.45, 440], [.59, 659.3]]) tone(o, { at, a: .02, h: .06, d: .12, f, gain: .35 }); }),

  // ---- people ----
  grunt: S(-20, 5, 5, .1, 3, .36, (o, R, v) => voice(o, R, { dur: .19 + .05 * R(), a: .012, breath: .35, f0: sweep([172, 150, 186, 140, 160][v], [112, 100, 120, 96, 92][v], .06), form: [[[560, 5, 1], [640, 5, 1], [500, 5, 1]][v % 3], [1020 + 60 * v, 7, .55], [2350, 8, .2]] })),
  scream: S(-17, 7, 4, .3, 2, .85, (o, R, v) => voice(o, R, { dur: .5 + .12 * R(), a: .025, breath: .5, f0: (p => s => p * (1 + .5 * Math.exp(-(((s - .13) / .1) ** 2))) * (1 - .35 * s))([165, 150, 178, 158][v]), form: [[720, 5, 1], [1180, 6, .7], [2500, 8, .25]] })),
  dying: S(-20, 7, 3, .3, 2, 1.2, (o, R, v) => { voice(o, R, { dur: .75, a: .05, breath: .9, f0: sweep(112 - 8 * v, 62, .35), form: [[480, 5, 1], [900, 6, .5], [2200, 7, .2]] }); grains(o, R, { at: .3, dur: .7, n: 20, f: [260, 720], d: [.008, .02], gain: .1, rise: .12 }); }),

  // ---- places ----
  whistle: S(-15, 8, 1, 3, 1, 1.95, (o, R) => { // train horn: five reeds, two blasts, a little out of tune
    for (const [at, h] of [[0, .4], [.56, .8]]) for (const [f, g] of [[311, 1], [370, .9], [415, .9], [494, .8], [622, .6]]) { tone(o, { at, a: .05, h, d: .07, wave: 'pulse', width: .3, f: s => f * (1 - .035 * Math.exp(-s / .05)), gain: .2 * g, phase: R() }); }
    filt(o, 'lp', 2600, .8); for (const at of [0, .56]) noise(o, R, { at, a: .03, h: .3, d: .1, f: 2100, q: .7, gain: .08 }); drive(o, 1.5); }),
  sweepby: S(-14, 7, 1, 3, 1, 1.5, (o, R) => { air(o, R, { t: .62, w: .24, lo: 180, hi: 900, gain: 1, q: .9 }); air(o, R, { t: .62, w: .12, lo: 700, hi: 2400, gain: .4 }); tone(o, { a: .2, h: .8, d: .1, f: s => 88 - 26 * Math.tanh((s - .62) * 7), wave: 'saw', gain: .22, am: s => Math.exp(-(((s - .62) / .22) ** 2)) }); }),
  creak: S(-33, 1, 3, 1, 1, .9, (o, R) => { const w = wander(R, 9), n = make(.9); let t = 0; while (t < .6) { noise(n, R, { at: t, a: .0004, d: .0025, f: 900, q: 1, gain: .5 + .5 * R() }); t += .006 + .012 * (1 + w(t)) * .5; } for (const [f, q, g] of [[430, 14, 1], [745, 16, .8], [1290, 18, .5]]) add(o, filt(n.slice(), 'bp', s => f * (1 + .12 * w(s * .7)), q), g); for (let i = 0; i < o.length; i++) o[i] *= Math.sin(Math.PI * Math.min(1, i / SR / .66)) ** .5; }),

  // ---- display ----
  hover: S(-34, 3, 1, .04, 2, .06, (o, R) => { noise(o, R, { a: .0005, d: .003, f: 2600, q: 1.5, gain: .5 }); tone(o, { a: .001, d: .009, f: 880, gain: .5 }); }),
  click: S(-24, 5, 1, .05, 2, .22, (o, R) => { knock(o, R, 0, 1500, .7, .005); thump(o, 0, 95, 1.1, .035, .008); }),
  count: S(-15, 8, 1, .2, 2, .9, (o, R) => { drum(o, R, 0, 62, 1.5, .12); modes(o, { gain: .3, list: [[293.7, .12, 1], [587.3, .09, .6], [1318, .05, .4]] }); drive(o, 1.5); }),
  go: S(-10, 9, 1, .3, 1, 1.8, (o, R) => { drum(o, R, 0, 46, 1.8, .2); noise(o, R, { d: .07, type: 'lp', f: sweep(7000, 700, .08), gain: .9 }); drive(o, 2); chord(o, R, { hz: 73.4, notes: [0, 7, 12, 19, 24], h: .22, d: .22, cut: [500, 5200, .25], gain: .8 }); noise(o, R, { d: .3, type: 'hp', f: 5200, gain: .1 }); }),
  roundwin: S(-13, 9, 1, .5, 1, 3.4, (o, R) => { drum(o, R, 0, 55, 1.2); chord(o, R, { hz: 73.4, notes: [0, 7, 12, 15], h: .1, d: .1, cut: [500, 3800, .15], gain: .7 }); drum(o, R, .26, 55, 1.1); chord(o, R, { at: .26, hz: 73.4, notes: [3, 10, 15, 19], h: .1, d: .1, cut: [500, 3800, .15], gain: .7 }); drum(o, R, .52, 49, 1.6, .3); chord(o, R, { at: .52, hz: 73.4, notes: [5, 12, 17, 21, 24], h: .55, d: .4, cut: [600, 5200, .5], gain: .9 }); noise(o, R, { at: .52, d: .5, type: 'hp', f: 4800, gain: .1 }); }),
  roundlose: S(-14, 9, 1, .5, 1, 3.6, (o, R) => { drum(o, R, 0, 50, 1.3, .3); chord(o, R, { hz: 73.4, notes: [0, 7, 13, 15], h: .3, d: .25, cut: [300, 1900, .4], gain: .8 }); drum(o, R, .6, 41, 1.7, .4); chord(o, R, { at: .6, hz: 73.4, notes: [-5, 1, 8, 13], h: .6, d: .45, cut: [180, 1300, .5], gain: .9 }); }),
  matchwin: S(-11, 9, 1, 1, 1, 5.6, (o, R) => { [[0, [0, 7, 12, 15]], [.3, [0, 7, 12, 15]], [.45, [3, 10, 15, 19]], [.9, [5, 12, 17, 20]], [1.2, [7, 14, 19, 22]], [1.5, [0, 7, 12, 16, 19, 24]]].forEach(([at, notes], j) => { const last = j === 5; drum(o, R, at, last ? 41 : 55, last ? 1.9 : 1.1, last ? .4 : .15); chord(o, R, { at, hz: 73.4, notes, h: last ? 1.3 : .1, d: last ? .5 : .07, cut: [600, last ? 6200 : 4000, last ? 1 : .15], gain: last ? 1 : .75 }); }); noise(o, R, { at: 1.5, d: .9, type: 'hp', f: 4500, gain: .12 }); }),
  matchlose: S(-12, 9, 1, 1, 1, 6, (o, R) => { modes(o, { gain: 1.1, a: .003, list: [[146.8, 1.1, .8], [349, .8, 1], [440, .7, .7], [622, .5, .5], [1175, .25, .4]] }); [[0, [0, 7, 15]], [.55, [-2, 5, 13]], [1.1, [-4, 3, 12]], [1.75, [-12, -5, 1, 7]]].forEach(([at, notes], j) => { drum(o, R, at, 52 - j * 5, 1.3 + j * .2, .3); chord(o, R, { at, hz: 73.4, notes, h: j === 3 ? 1.1 : .32, d: j === 3 ? .6 : .14, cut: [170, 2100 - j * 330, .5], gain: .9 }); }); }),

  // ---- loops, held as long as the state lasts ----
  sawidle: L(-23, 1, (o, R) => { const e = drive(engine(R, { dur: 1, hz: 40, jitter: .16, lump: .55, body: 128 }), 1.6); o.set(e.subarray(0, o.length)); }),
  sawrev: L(-14, 1, (o, R) => { const e = drive(engine(R, { dur: 1, hz: 126, jitter: .05, lump: .22, body: 215 }), 2.2), c = make(1.08), w = wander(R, 40); noise(c, R, { a: .001, h: 1.2, d: .1, f: 4300, q: 1.1, gain: .34, am: s => .6 + .4 * Math.sin(TAU126 * s) + .2 * w(s) }); o.set(e.subarray(0, o.length)); add(o, loopify(c, 1)); }), // engine and running chain
  sawcut: L(-12, 1.2, (o, R) => { const c = make(1.35), w = wander(R, 44), v = wander(R, 17); noise(c, R, { a: .001, h: 1.4, d: .1, f: s => 1500 * 1.9 ** w(s), q: 1.3, gain: .7, am: s => .45 + .55 * Math.max(0, w(s + .6)) }); grains(c, R, { dur: 1.33, n: 120, f: [900, 4200], d: [.001, .005], gain: .8, noisy: true }); grains(c, R, { dur: 1.33, n: 70, f: [220, 950], d: [.005, .016], gain: .6, rise: .1 }); noise(c, R, { a: .001, h: 1.4, d: .1, type: 'lp', f: 420, gain: .5, am: s => .6 + .4 * v(s) }); o.set(loopify(drive(c, 1.5), 1.2).subarray(0, o.length)); }),
  jet: L(-15, 1.6, (o, R) => { const c = make(1.8), w = wander(R, 28); noise(c, R, { a: .001, h: 2, d: .1, type: 'lp', f: 520, gain: .8, am: s => .75 + .25 * w(s) }); noise(c, R, { a: .001, h: 2, d: .1, f: s => 1100 + 260 * w(s + .3), q: .6, gain: .35, am: s => .8 + .2 * w(s * 1.7) }); noise(c, R, { a: .001, h: 2, d: .1, type: 'hp', f: 5200, gain: .3 }); o.set(loopify(drive(c, 1.4), 1.6).subarray(0, o.length)); }),
  fly: L(-15, 1.2, (o, R) => { const c = make(1.35), w = wander(R, 50); noise(c, R, { a: .001, h: 1.4, d: .1, f: s => 1050 + 200 * w(s), q: .8, gain: .8, am: s => .6 + .4 * w(s * 1.3) }); noise(c, R, { a: .001, h: 1.4, d: .1, type: 'lp', f: 240, gain: .7 }); tone(c, { a: .001, h: 1.4, d: .1, f: 340, wave: 'saw', gain: .06 }); o.set(loopify(drive(c, 1.5), 1.2).subarray(0, o.length)); }),
  reel: L(-22, .5, (o, R) => { const c = make(.5); for (let j = 0; j < 15; j++) { const s = make(.03); knock(s, R, 0, vary(R, 2500, .04), .8, .0028); const p = Math.round(j / 30 * SR); for (let i = 0; i < s.length; i++) c[(p + i) % c.length] += s[i]; } o.set(c.subarray(0, o.length)); for (let i = 0; i < o.length; i++) o[i] += .03 * Math.sin(2 * Math.PI * 310 * i / SR) + .015 * Math.sin(2 * Math.PI * 622 * i / SR); }), // ratchet over a small motor
  rollers: L(-24, 2, (o, R) => { const c = make(2.2), w = wander(R, 14); tone(c, { a: .001, h: 2.3, d: .1, f: 47, wave: 'saw', gain: .3 }); filt(c, 'lp', 340, 1); noise(c, R, { a: .001, h: 2.3, d: .1, type: 'lp', f: 190, gain: .4, am: s => .7 + .3 * w(s) }); grains(c, R, { dur: 2.15, n: 46, f: [300, 1500], d: [.006, .03], gain: .3, noisy: true }); modes(c, { at: .7, gain: .05, a: .02, list: [[338, .3, 1], [811, .2, .6]] }); o.set(loopify(drive(c, 1.3), 2).subarray(0, o.length)); }),
  blade: L(-28, 1.5, (o, R) => { const c = make(1.7), w = wander(R, 11); const spin = s => .72 + .28 * Math.sin(2 * Math.PI * 12 * s); tone(c, { a: .001, h: 1.8, d: .1, f: 554.4, wave: 'saw', gain: .1, am: spin }); tone(c, { a: .001, h: 1.8, d: .1, f: 1108.7, gain: .06, am: spin }); tone(c, { a: .001, h: 1.8, d: .1, f: 2217.5, gain: .03, am: spin }); noise(c, R, { a: .001, h: 1.8, d: .1, f: 2700, q: 1.2, gain: .2, am: s => spin(s) * (1 + .2 * w(s)) }); noise(c, R, { a: .001, h: 1.8, d: .1, type: 'lp', f: 150, gain: .3 }); o.set(loopify(c, 1.5).subarray(0, o.length)); }), // big circular saw running free, humming in the key of its map's music
  grind: L(-13, 1.2, (o, R) => { const c = make(1.35), w = wander(R, 38); noise(c, R, { a: .001, h: 1.4, d: .1, f: s => 780 * 2 ** w(s), q: 1.2, gain: .8, am: s => .4 + .6 * Math.max(0, w(s + .9)) }); grains(c, R, { dur: 1.33, n: 90, f: [700, 3000], d: [.0015, .006], gain: .9, noisy: true }); grains(c, R, { dur: 1.33, n: 60, f: [180, 760], d: [.006, .02], gain: .7, rise: .1 }); tone(c, { a: .001, h: 1.4, d: .1, f: 51, wave: 'saw', gain: .3 }); o.set(loopify(drive(c, 1.6), 1.2).subarray(0, o.length)); }),
};
const TAU126 = 2 * Math.PI * 126;
/** One take of a sound, ready to play. */
export const buildSound = (name, R, v) => { const s = SOUNDS[name], o = make(s.len); s.build(o, R, v); return o; };
