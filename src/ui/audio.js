// All sound. The simulation's events and state go in, a mix comes out. The recipes are in audio-sounds, audio-music and audio-ambience.
import { ITEMS } from '../sim/config.js';
import { ARENAS } from '../sim/arenas.js';
import { SR } from './audio-dsp.js';
import { SOUNDS } from './audio-sounds.js';
import { SONGS } from './audio-music.js';

const VOICES = 40, clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v)), near = (v, k) => v * (1 + (Math.random() * 2 - 1) * k);
const PLACE = { // floor sounds: solid ground, then thin platforms. wet = how much room, top = highest frequency that gets through
  locker: { floor: ['stepTile', 'stepMetal'], wet: .34, top: 20000 }, roofs: { floor: ['stepWet', 'stepWet'], wet: .2, top: 20000 }, train: { floor: ['stepMetal', 'stepWood'], wet: .13, top: 20000 },
  sawmill: { floor: ['stepSnow', 'stepWood'], wet: .16, top: 20000 }, orbit: { floor: ['stepMetal', 'stepMetal'], wet: .42, top: 4300 } };
const HIT = { katana: 'slice', axe: 'chop', sledge: 'sledge', bat: 'bat', limb: 'slap', kick: 'boot', headbutt: 'boot', signal: 'sledge', trap: '' }, KIND = { bullet: 'flesh', nail: 'nailflesh', blade: 'slice', blunt: 'boot', blast: 'flesh', fall: 'thud' };
const SWING = { katana: ['swingKatana', .07], axe: ['swingAxe', .09], sledge: ['swingSledge', .03], bat: ['swingBat', .08], limb: ['swingLimb', .06] }; // the delay puts the rush of air on the moment of the strike
const VOICE = [1, 1.12, .82, 1.28]; // one throat each
const MIX = { // which layers play on each pass through the eight bars
  fight: [[1, 1, .4, 0], [1, 1, 1, 0], [.6, 1, 1, .2], [1, 1, .7, .4]], last: [[1, 1, .8, 1], [1, 1, 1, 1]], menu: [[.8, .8, 1.4, 0]], win: [[1, 1, 1, 0]] };

/** `ctx` is only for tools/listen.mjs, which records through an OfflineAudioContext. */
export function createAudio({ ctx = null } = {}) {
  const bank = {}, heard = {}, voices = new Set(), loops = new Map(), given = !!ctx, vol = { master: .8, music: .6, effects: .9 }, stats = { voices: 0, dropped: 0, ready: 0, slice: 0, track: null, limiter: 0, played: {} };
  let bus, want = 'off', arena = null, song = null, place = null, slow = 1, clock = 0, stepAt = -9, tick = 0, seen = {}, sim = null, ear = 0, mood = '';

  // ---- preparing: two workers for effects and places, one for music, started before the first click ----
  let crew = []; try { crew = [0, 1, 2].map(() => new Worker(new URL('./audio-worker.js', import.meta.url), { type: 'module' })); } catch (e) { console.warn('No sound, the browser blocks workers:', e.message); }
  const asked = new Set(), waiting = new Map(), t0 = performance.now();
  const half = {}; // pieces of something that is still arriving
  for (const w of crew) w.onmessage = ({ data: { name, part, chans } }) => {
    const t = performance.now();
    if (chans) { const b = new AudioBuffer({ length: chans[0].length, numberOfChannels: chans.length, sampleRate: SR }); chans.forEach((c, i) => b.copyToChannel(c, i)); (half[name] ??= {})[part] = b; }
    else { bank[name] = half[name]; delete half[name]; waiting.get(name)?.(); waiting.delete(name); if (bus && !name.startsWith('sound')) refresh(); }
    stats.slice = Math.max(stats.slice, performance.now() - t);
  };
  const ask = name => { if (asked.has(name)) return; asked.add(name); crew[name.startsWith('song') ? 2 : asked.size % 2]?.postMessage(name); return new Promise(done => waiting.set(name, done)); };
  const ready = Promise.all([...Object.keys(SOUNDS).map(n => ask('sound:' + n)), ...Object.keys(ARENAS).flatMap(a => [ask('room:' + a), ask('place:' + a)])]).then(() => { stats.ready = performance.now() - t0; });
  ask('song:menu'); crew[2]?.postMessage('warm:' + [...Object.keys(ARENAS), 'win'].join());

  // ---- mixing desk ----
  const node = (type, set = {}, ...to) => { const n = ctx['create' + type](); for (const [k, v] of Object.entries(set)) n[k] instanceof AudioParam ? n[k].value = v : n[k] = v; for (const t of to) n.connect(t); return n; };
  const ease = (param, v, time = .05, at = ctx.currentTime) => param.setTargetAtTime(v, at, time);
  function build() {
    const master = node('Gain', {}, ctx.destination), N = 4097, curve = Float32Array.from({ length: N }, (_, i) => { const v = (i / (N - 1) * 2 - 1) * 4, m = Math.abs(v); return Math.sign(v) * (m < .75 ? m : .75 + .21 * Math.tanh((m - .75) / .21)); });
    const clip = node('Gain', { gain: .25 }, node('WaveShaper', { curve }, master)); // rounds off what the limiter lets through, so nothing ever passes .96
    const limit = node('DynamicsCompressor', { threshold: -5, knee: 0, ratio: 12, attack: .002, release: .12 }, node('Gain', { gain: 10 ** (-5 * (1 - 1 / 12) * .6 / 20) }, clip)); // the browser adds make-up gain, this takes it back
    const effects = node('Gain', {}, limit), music = node('Gain', {}, limit), tone = node('BiquadFilter', { type: 'lowpass', frequency: 20000, Q: .4 }, effects), wet = node('Gain', { gain: 0 }, tone), room = node('Convolver', { normalize: false }, wet);
    const songTone = node('BiquadFilter', { type: 'lowpass', frequency: 20000, Q: .4 }, music), duck = node('Gain', {}, songTone), bend = node('ConstantSource', { offset: 0 }); bend.start(); // one knob for the pitch of everything
    bus = { master, limit, effects, music, tone, wet, room, songTone, duck, bend, fx: node('Gain', {}, tone, room), places: node('Gain', {}, tone), ui: node('Gain', {}, effects) };
    settings({}); refresh();
  }
  function settings(s) { Object.assign(vol, s); if (!bus) return; ease(bus.master.gain, vol.master ** 2, .03); ease(bus.music.gain, 2 * vol.music ** 2, .03); ease(bus.effects.gain, 1.3 * vol.effects ** 2, .03); }
  const duck = (depth, hold, back = .35) => { const t = ctx.currentTime, g = bus.duck.gain; if (g.value < depth && t < duck.until) return; duck.until = t + hold; g.cancelScheduledValues(t); ease(g, depth, .012); ease(g, 1, back, t + hold); };

  // ---- voices ----
  const where = x => { const d = x - ear; return [clamp(d / 13, -1, 1) * .75, 1 / (1 + (d / 14) ** 2)]; };
  function source(buffer, { pan, gain, rate, to, loop = false, at = 0 }) {
    const p = node('StereoPanner', { pan }, to), g = node('Gain', { gain }, p), src = node('BufferSource', { buffer, loop, playbackRate: rate }, g);
    if (to !== bus.ui) bus.bend.connect(src.detune);
    src.start(at); return { src, g, p };
  }
  const hush = (v, time = .012) => { ease(v.g.gain, 0, time); v.src.stop(ctx.currentTime + time * 7); voices.delete(v); };
  function play(name, { x = ear, gain = 1, rate = 1, delay = 0, to = bus.fx, loose = .045 } = {}) {
    const s = SOUNDS[name], takes = bank['sound:' + name], now = ctx.currentTime; if (!takes || gain < .02) return null;
    const h = heard[name] ??= { at: -9, take: 0 }; if (now - h.at < s.gap) return null; h.at = now;
    const same = [...voices].filter(v => v.name === name); if (same.length >= s.max) hush(same[0]);
    if (voices.size >= VOICES) { const least = [...voices].reduce((a, b) => b.pri < a.pri ? b : a); stats.dropped++; if (least.pri > s.pri) return null; hush(least); }
    h.take = (h.take + 1 + Math.floor(Math.random() * (s.n - 1))) % s.n; // never the same take twice running
    const [pan, far] = to === bus.ui ? [0, 1] : where(x), v = Object.assign(source(takes[h.take], { pan, gain: near(gain * far, to === bus.ui ? 0 : .12), rate: near(rate, loose), to, at: now + delay }), { name, pri: s.pri });
    stats.played[name] = (stats.played[name] ?? 0) + 1; voices.add(v); v.src.onended = () => { voices.delete(v); v.p.disconnect(); }; return v;
  }
  /** Keeps a loop alive for as long as it is asked for every step. */
  function loop(key, name, x, gain = 1, rate = 1) {
    const [pan, far] = where(x), g = gain * far; let l = loops.get(key);
    if (!l) { const b = bank['sound:' + name]?.[0]; if (!b) return; l = source(b, { pan, gain: 0, rate, to: bus.fx, loop: true }); l.src.loopStart = 0; l.level = 0; l.at = pan; l.rate = rate; loops.set(key, l); stats.played[name] = (stats.played[name] ?? 0) + 1; }
    l.tick = tick; if (Math.abs(g - l.level) > .02) ease(l.g.gain, l.level = g, .03); if (Math.abs(pan - l.at) > .02) ease(l.p.pan, l.at = pan, .05); if (Math.abs(rate - l.rate) > .01) ease(l.src.playbackRate, l.rate = rate, .06);
  }
  const drop = (k, l, time = .05) => { loops.delete(k); hush(l, time); l.src.onended = () => l.p.disconnect(); };

  // ---- places and music ----
  const crossfade = (old, time) => { for (const v of old ?? []) hush(v, time); };
  function refresh() {
    if (arena && place?.id !== arena && bank['place:' + arena] && bank['room:' + arena]) {
      crossfade(place?.v, .25); const v = source(bank['place:' + arena][0], { pan: 0, gain: 0, rate: 1, to: bus.places, loop: true }); ease(v.g.gain, 1, .4); place = { id: arena, v: [v], at: clock };
      const t = ctx.currentTime; bus.wet.gain.cancelScheduledValues(t); bus.wet.gain.value = 0; bus.room.buffer = bank['room:' + arena][0]; ease(bus.wet.gain, PLACE[arena].wet, .1, t + .02);
    }
    const id = want === 'off' ? null : want === 'menu' || want === 'win' ? want : arena;
    if (id !== (song?.id ?? null)) {
      if (song) { crossfade(song.v, want === 'win' ? .15 : .35); song = null; }
      if (id && !bank['song:' + id]) ask('song:' + id);
      else if (id) {
        const beat = 120 / SONGS[id].bpm, wait = id === 'train' && place?.id === id ? beat - (clock - place.at) % beat : 0, at = ctx.currentTime + .03 + wait; // on the train the drums fall in with the wheels
        song = { id, at: clock + wait, pass: -1, v: ['drums', 'bass', 'top', 'rage'].map(n => bank['song:' + id][n]).filter(Boolean).map(b => source(b, { pan: 0, gain: 0, rate: 1, to: bus.duck, loop: true, at })) };
        for (const k in SONGS) if (k !== id && ARENAS[k] && bank['song:' + k]) { delete bank['song:' + k]; asked.delete('song:' + k); } // a track is 20 MB, so only one map's is kept here; the worker has compact copies
      }
    }
    if (song) arrange(true); stats.track = song?.id ?? null;
    ease(bus.fx.gain, want === 'menu' ? .3 : 1, .3); // the fight behind the title screen stays in the background
  }
  function arrange(now) {
    const len = 1920 / SONGS[song.id].bpm, pass = Math.max(0, Math.floor((clock - song.at) / len)); if (pass === song.pass && !now) return;
    const plan = MIX[want] ?? MIX.menu, fresh = song.pass < 0; song.pass = pass; song.v.forEach((v, i) => ease(v.g.gain, plan[pass % plan.length][i], fresh ? .01 : i === 3 ? .5 : .08));
  }

  // ---- events ----
  let hurt, cut, now;
  const xOf = e => e.x ?? sim.fighters[e.fighter ?? e.by]?.x ?? ear, memo = i => seen[i] ??= { say: -9, drag: 0, drip: 0, air: 0, bite: -9, vy: {} };
  function say(i, name, chance = 1, rest = 1.4) { const m = memo(i); if (now - m.say < rest || Math.random() > chance) return; if (play(name, { x: sim.fighters[i].x, rate: VOICE[i % 4], loose: .06 })) m.say = now; }
  function ground(f) { const feet = f.y - .9, thin = ARENAS[sim.arena].plats.some(p => p.oneWay && Math.abs(f.x - p.x) < p.w / 2 + .3 && Math.abs(feet - p.top) < .45); return PLACE[sim.arena].floor[thin ? 1 : 0]; }
  const ON = {
    shot(e) {
      if (e.item === 'grapple') return play('hook', { x: e.x });
      play(e.item, { x: e.x }); if (e.item === 'shotgun') { play('pump', { x: e.x, delay: .4 }); play('shell', { x: e.x, delay: .75 }); } else if (/pistol|smg|rifle/.test(e.item) && Math.random() < .6) play('casing', { x: e.x, delay: near(.4, .2) });
      if (e.item === 'railgun') { quiet(e.by); duck(.4, .25); } if (e.item === 'shotgun') duck(.7, .06, .2);
    },
    charge(e) { quiet(e.by); memo(e.by).charge = play('charge', { x: xOf(e), loose: 0 }); },
    swing(e) { const s = SWING[e.item]; if (s) play(s[0], { x: xOf(e), delay: s[1] }); },
    hit(e) {
      if (e.kind === 'saw') { cut[e.item === 'chainsaw' ? 'saw' + e.by : e.item ?? 'saw'] = { x: e.x, at: now }; return say(e.fighter, 'scream', .1, 1.2); }
      const name = HIT[e.item] ?? KIND[e.kind] ?? 'flesh', h = hurt[e.fighter] ??= { dmg: 0, name, x: xOf(e) }; h.dmg += e.dmg ?? 10; // eight pellets make one sound, not eight
    },
    break(e) { play('bone', { x: xOf(e) }); say(e.fighter, 'scream', .5); },
    sever(e) { const head = e.part === 'head'; play(head ? 'headpop' : 'sever', { x: xOf(e) }); delete hurt[e.fighter]; memo(e.fighter).cutHead = head; duck(head ? .4 : .6, .15); if (!head && sim.fighters[e.fighter].alive) say(e.fighter, 'scream', .8, .8); },
    death(e) { duck(.35, .35, .6); if (!memo(e.fighter).cutHead) say(e.fighter, e.cause === 'pit' ? 'scream' : 'dying', 1, .3); },
    blast(e) { play('blast', { x: e.x, rate: e.item === 'jetpack' ? 1.12 : 1 }); duck(.18, .3, .5); },
    spark: e => play('ricochet', { x: e.x }), block(e) { play('block', { x: xOf(e) }); if (e.broken) play('shieldcrack', { x: xOf(e) }); },
    warn: e => play('warn', { x: e.x, rate: { ranged: 1, melee: .84, utility: 1.19 }[ITEMS[e.id]?.cls] ?? 1, loose: 0 }), // each class has its own pitch
    land: e => play(e.id === 'limb' ? 'splat' : /patch|spare|jetpack/.test(e.id) ? 'landSoft' : 'landHeavy', { x: xOf(e), rate: /rocket|sledge|railgun|chainsaw/.test(e.id) ? .82 : /pistol|grenade|nailgun/.test(e.id) ? 1.18 : 1 }),
    pickup: e => play(/limb|spare/.test(e.id) ? 'slap' : 'pickup', { x: xOf(e), gain: e.id === 'limb' ? .5 : 1, rate: ITEMS[e.id]?.hands === 2 ? .86 : 1.05 }),
    throw(e) { if (e.id === 'grenade') play('pin', { x: xOf(e) }); play('throw', { x: xOf(e) }); },
    empty: e => ITEMS[e.id]?.cls === 'melee' && e.id !== 'chainsaw' ? play('shieldcrack', { x: xOf(e), gain: .35, rate: 1.3 }) : play('empty', { x: xOf(e), rate: e.id === 'jetpack' || e.id === 'chainsaw' ? .6 : 1 }),
    jump(e) { const f = sim.fighters[e.fighter]; play(memo(e.fighter).air > .12 && Math.abs(f.vx) > 5 ? 'wallkick' : 'jump', { x: xOf(e) }); },
    step(e) { const f = sim.fighters[e.fighter], hop = f.mode === 'hop'; play(ground(f), { x: f.x, gain: hop ? 1.7 : 1, rate: hop ? .84 : 1 }); if (hop) play('drag', { x: f.x, gain: .45, rate: 1.35, delay: .06 }); },
    thud(e) { const f = sim.fighters[e.fighter], v = e.v ?? 6; play(v > 13 || !f.alive ? 'thud' : 'land', { x: f.x, gain: clamp(v / 10, .35, 1.2) }); play(ground(f), { x: f.x, gain: clamp(v / 6, .5, 2) }); },
    kick: e => play('kick', { x: xOf(e), rate: e.headbutt ? .85 : 1 }), heal: e => play(e.id === 'spare' ? 'spare' : 'patch', { x: xOf(e), loose: 0 }),
    signal: e => play('whistle', { x: clamp(e.x ?? 8, ear - 9, ear + 9), loose: 0 }), trap: e => play(e.set ? 'trapset' : 'trap', { x: xOf(e) }),
  };
  const quiet = i => { const m = memo(i); if (m.charge && voices.has(m.charge)) hush(m.charge, .015); m.charge = null; };

  /** Things that have a state but no event of their own. */
  function watch() {
    for (const f of sim.fighters) {
      const i = f.index, m = memo(i), w = f.weapon; m.air = f.onGround ? 0 : m.air + 1 / 60;
      if (m.charge && !w?.charge) quiet(i);
      if (f.alive && w?.id === 'chainsaw' && w.ammo > 0) { const bite = now - (cut['saw' + i]?.at ?? -9) < .14; loop((f.cutting ? 'rev' : 'idle') + i, f.cutting ? 'sawrev' : 'sawidle', f.x, 1, f.cutting ? (bite ? .84 : 1.04) + .03 * Math.sin(now * 11 + i) * Math.sin(now * 4.3) : 1); if (bite) loop('cut' + i, 'sawcut', f.x); } // the engine bogs down in meat
      if (f.jetting) loop('jet' + i, 'jet', f.x);
      if (f.alive && f.mode === 'crawl' && Math.abs(f.vx) > .4 && now > m.drag) { m.drag = now + near(.6, .15); play('drag', { x: f.x }); }
      if (f.bleeding && now > m.drip) { m.drip = now + near(.34, .6) / f.bleeding; play('drip', { x: f.x, rate: near(1, .15) }); }
      for (const k in f.parts) { const p = f.parts[k], loose = p.state === 'gone' || k === 'torso' && !f.alive; if (loose && m.vy[k] < -3.5 && p.vy > -1.2) play(k === 'torso' ? 'thud' : 'splat', { x: p.x, gain: clamp(-m.vy[k] / 9, .3, 1), rate: k === 'head' ? .9 : 1.05 }); m.vy[k] = p.vy; }
    }
    for (const s of sim.shots) {
      const m = seen['s' + s.uid] ??= { vx: s.vx, vy: s.vy };
      if (s.kind === 'rocket') loop('fly' + s.uid, 'fly', s.x);
      if (s.kind === 'hook') { if (s.stuck && !m.stuck) play('hooklatch', { x: s.x }); if (s.stuck) loop('reel' + s.uid, 'reel', sim.fighters[s.by].x, 1, near(1.05, .02)); }
      if (s.kind === 'grenade') { const jolt = Math.hypot(s.vx - m.vx, s.vy - m.vy); if (jolt > 2.5) play('pinclank', { x: s.x, gain: clamp(jolt / 12, .2, 1) }); }
      m.vx = s.vx; m.vy = s.vy; m.stuck = s.stuck;
    }
    for (const h of ARENAS[sim.arena].hazards) if (h.id !== 'rollerL') { const c = [cut[h.id], cut.rollerL].find(c => c && now - c.at < .2); loop(h.id, h.id === 'blade' ? 'blade' : 'rollers', h.id === 'blade' ? h.x : 0); if (c) loop('grind', h.id === 'blade' ? 'sawcut' : 'grind', c.x); } // the two rollers share one loop
    const { signal, crane } = sim.movers ?? {};
    if (signal?.active && !seen.sweep) { const from = 18, v = play('sweepby', { x: ear, delay: Math.max(0, (from - ear) / 26 - .62), loose: 0 }); if (v) { v.p.pan.setValueAtTime(.75, ctx.currentTime); v.p.pan.linearRampToValueAtTime(-.75, ctx.currentTime + 1.4); } } seen.sweep = signal?.active;
    if (crane) { const d = Math.sign(crane.x - (seen.crane ?? crane.x)); if (d && seen.way && d !== seen.way) play('creak', { x: crane.x, gain: near(.9, .3) }); if (d) seen.way = d; seen.crane = crane.x; }
  }

  return {
    stats,
    /** On the first click. Sound starts at once; the promise is done when every effect is ready. */
    async unlock() {
      if (!ctx) { ctx = new AudioContext({ sampleRate: SR, latencyHint: 'interactive' }); document.addEventListener('visibilitychange', () => document.hidden ? ctx.suspend() : ctx.resume()); }
      if (!bus) build(); if (!given && ctx.state !== 'running') await ctx.resume(); await ready;
    },
    step(s, listenerX = 0) {
      if (!bus) return; if (s !== sim) { sim = s; seen = {}; cut = {}; }
      ear = listenerX; now = stepAt = ctx.currentTime; hurt = {}; tick++;
      for (const e of s.events) ON[e.t]?.(e);
      for (const i in hurt) { const h = hurt[i]; if (h.name) play(h.name, { x: h.x, gain: clamp(.55 + h.dmg / 70, .6, 1.25) }); if (h.dmg >= 12 && s.fighters[i].alive) say(+i, h.dmg > 40 ? 'scream' : 'grunt', .45); }
      watch(); for (const [k, l] of loops) if (l.tick !== tick) drop(k, l);
      stats.voices = voices.size + loops.size; stats.limiter = bus.limit.reduction;
    },
    /** `slow` is the speed of the game: 1 is normal, .2 is the slow last kill. */
    frame(dt, { slow: k = 1 } = {}) {
      if (!bus) return; k = clamp(k, .1, 1); const paused = ctx.currentTime - stepAt > .3, next = `${k.toFixed(2)} ${paused} ${arena} ${want}`;
      slow += (k - slow) * Math.min(1, dt / .09); clock += dt * slow ** .55; // the pitch falls less than the picture slows, or it would only be rumble
      if (next !== mood) {
        mood = next; const deep = (1 - k) / .8, top = arena ? PLACE[arena].top : 20000, fight = want === 'fight' || want === 'last'; // at .2 speed: effects end at 900 Hz, music at 600
        ease(bus.bend.offset, 1200 * Math.log2(k) * .55, .09); ease(bus.tone.frequency, want === 'menu' ? 1600 : Math.min(top, 20000 * .045 ** deep), .09);
        ease(bus.songTone.frequency, paused && fight ? 650 : 20000 * .03 ** deep, .12); ease(bus.places.gain, k < 1 ? .4 : 1, .1);
      }
      if (paused) for (const [key, l] of loops) drop(key, l, .1);
      if (song) arrange();
    },
    load(id) { arena = id; if (bus) refresh(); },
    music(name) { want = name; if (bus) refresh(); },
    ui(name) {
      if (!bus) return; const fanfare = /win|lose|go/.test(name), k = song ? 12 * Math.log2(SONGS[song.id].root / SONGS.menu.root) : 0; // fanfares are tuned to the track that is playing
      play(name, { to: bus.ui, loose: 0, rate: fanfare ? 2 ** ((((k + 6) % 12 + 12) % 12 - 6) / 12) : 1 }); if (fanfare) duck(name === 'go' ? .5 : .22, name === 'go' ? .3 : name.startsWith('match') ? 3.2 : 1.6, .7);
    },
    settings,
  };
}
