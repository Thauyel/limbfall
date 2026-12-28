// The loop, the flow between screens and matches, and nothing else.
import { DT, ROUND } from './sim/config.js';
import { createHud } from './hud.js';
import { createInput } from './ui/input.js';
import { createScreens } from './ui/screens.js';
import { createStats } from './ui/stats.js';

const $ = s => document.querySelector(s), canvas = $('canvas'), STORE = 'limbfall', calm = matchMedia('(prefers-reduced-motion:reduce)').matches;
const defaults = { rivals: ['blue', 'green', 'pink'], difficulty: 'normal', gore: 2, master: .8, music: .6, effects: .9, shake: calm ? .2 : 1, flashes: calm ? .2 : 1, quality: 'auto', muted: false, gpuNoticeSeen: false }, settings = structuredClone(defaults);
try { const old = JSON.parse(localStorage.getItem(STORE)) ?? {}; for (const k in settings) if (typeof old[k] === typeof settings[k] && (k !== 'rivals' || old[k].length)) settings[k] = old[k]; } catch { /* unreadable settings: keep the defaults */ }
const save = () => { try { localStorage.setItem(STORE, JSON.stringify(settings)); } catch { /* private window: settings last for this visit */ } };

let view, audio, createMatch, match, sim, stats, mode = 'boot', token = 0, last = 0, acc = 0;
let freeze = 0, thawed = 0, slow = 0, skip = 0, skipping = false, armed = false, music = '', count = 0, phase = '', pace = 1, faults = 0;
const input = createInput(canvas), hud = createHud($('#hud'));
const screens = createScreens($('#ui'), settings, { sound: n => audio?.ui(n), change(key) { if (key === 'master') settings.muted = false; save(); apply(key); }, act: a => ({ start: play, again: play, restart: play, resume, quit: title, full: fullScreen, reset })[a]?.() });

function apply(key) {
  if (!key || key === 'quality') view.setQuality(settings.quality);
  view.settings({ gore: settings.gore, shake: settings.shake, flashes: settings.flashes });
  audio.settings({ master: settings.muted ? 0 : settings.master, music: settings.music, effects: settings.effects });
}
function reset() { Object.assign(settings, structuredClone(defaults), { gpuNoticeSeen: settings.gpuNoticeSeen }); save(); apply(); screens.refresh(); }
function mute() { settings.muted = !settings.muted; save(); apply('muted'); screens.refresh(); screens.toast(settings.muted ? 'Sound off. <kbd>M</kbd> turns it on' : 'Sound on'); }
/** With the Esc key locked to the page it still pauses the fight; holding it leaves full screen. */
async function fullScreen() { try { if (document.fullscreenElement) await document.exitFullscreen(); else { await document.documentElement.requestFullscreen({ navigationUI: 'hide' }); await navigator.keyboard?.lock?.(['Escape']); } } catch { screens.toast('Press <kbd>F11</kbd> for full screen'); } }
const track = t => { if (t !== music) audio.music(music = t); };
const me = () => match.human >= 0 ? sim?.fighters[match.human] : null;

async function newMatch(options) {
  const q = new URLSearchParams(location.search); // for testing: ?arena=train&seed=5
  const mine = ++token, next = await createMatch({ seed: +(q.get('seed') ?? Math.floor(Math.random() * 2 ** 31)), arenas: q.get('arena')?.split(','), ...options });
  if (mine !== token) { next.free(); return false; }
  match?.free(); match = next; sim = null; acc = freeze = slow = skip = 0; skipping = false; phase = ''; stats = createStats(match.fighters.length);
  return true;
}
function menu() { mode = 'title'; input.enable(false); hud.quiet(true); document.body.classList.remove('aiming'); screens.show('title'); track('menu'); }
async function title() { menu(); await attract(); }
const attract = () => newMatch({ fighters: ['you', 'blue', 'green', 'pink'], difficulty: 'normal', human: -1 });
async function play() {
  if (!await newMatch({ fighters: ['you', ...settings.rivals], difficulty: settings.difficulty, human: 0 })) return;
  resume(); if (document.hidden) pause(); // you may have left while it was loading
}
function resume() { mode = 'play'; hud.quiet(false); hud.paused(false); screens.hide(); input.enable(true); document.body.classList.add('aiming'); }
function pause() { if (mode !== 'play') return; mode = 'pause'; hud.paused(true); input.enable(false); document.body.classList.remove('aiming'); screens.show('pause'); }
function finish() {
  mode = 'result'; input.enable(false); document.body.classList.remove('aiming'); hud.quiet(true); screens.result(match, stats.rows);
  track('win'); audio.ui(match.wins[match.human] >= ROUND.wins ? 'matchwin' : 'matchlose');
}

function step() {
  const playing = mode === 'play', was = playing && me()?.alive, controls = playing ? input.read(view.screenToWorld) : undefined;
  match.step(controls);
  if (!match.sim) { sim = null; return; } // the next round is being built
  view.step(sim); hud.step(sim, match, controls); if (match.phase === 'fight' || !match.phaseTime) stats.step(sim); // what happens to the winner afterwards is nobody's kill
  if (!skipping) audio.step(sim, me()?.alive ? me().x : 0);
  if (was && !me().alive) { skip = 0; armed = false; }
  if (playing) impact();
}
/** Heavy hits hold the picture for a few hundredths of a second, harder when you are part of it. The last kill plays slowly. */
function impact() {
  let hold = 0;
  for (const e of sim.events) {
    if (!e.fighter && e.fighter !== 0) continue;
    const k = e.fighter === match.human || e.by === match.human ? 1 : .5;
    if (e.t === 'death') { hold = Math.max(hold, .1 * k); if (sim.fighters.filter(f => f.alive).length <= 1 && phase === 'fight') slow = 1.5; }
    else if (e.t === 'sever') hold = Math.max(hold, .07 * k); else if (e.t === 'hit' && e.dmg >= 30) hold = Math.max(hold, .05 * k);
  }
  const t = performance.now();
  if (hold && !skipping && t - thawed > 200) { freeze = hold; thawed = t; }
}

function phases() {
  const f = me();
  if (match.phase === 'countdown') { const n = Math.ceil(ROUND.countdown - match.phaseTime); if (n !== count && n > 0) audio.ui('count'); count = n; }
  if (match.phase !== phase) {
    phase = match.phase; if (phase === 'fight') audio.ui('go');
    if (phase === 'over') { skipping = false; skip = 0; audio.ui(match.winner === match.human ? 'roundwin' : 'roundlose'); }
    if (phase === 'matchover') return finish();
  }
  track(phase === 'fight' && (sim.time > ROUND.bleedFrom || f?.alive && sim.fighters.length > 2 && sim.fighters.filter(o => o.alive).length === 2) ? 'last' : 'fight');
}

function frame(now) {
  requestAnimationFrame(frame);
  try { turn(now); faults = Math.max(0, faults - .2); }
  catch (e) { // one bad moment is skipped; a fight that cannot go on says so instead of standing still
    console.error(e); if (++faults > 30) { mode = 'boot'; match = null; input.enable(false); hud.quiet(true); document.body.classList.remove('aiming'); track('off'); screens.fail('The game ran into a problem', `Load the game again to carry on. Details: ${e.message}`); }
  }
}
function turn(now) {
  const dt = Math.min((now - last) / 1000, .1); last = now; // a tab that slept does not catch up
  if (!match) return;
  if (match.sim && match.sim !== sim) { sim = match.sim; view.load(match.arena, match.fighters, sim); view.focus(match.human); audio.load(match.arena); acc = 0; }
  const live = mode !== 'pause' && mode !== 'boot' && sim, dead = mode === 'play' && sim && !me().alive && match.phase === 'fight';
  let speed = 0;
  if (live) {
    if (freeze > 0) freeze -= dt; else if (slow > 0) { slow -= dt; speed = slow > .4 ? .2 : 1 - 2 * Math.max(0, slow); } else speed = dead ? ROUND.deadSpeed : 1;
    if (dead) { const held = input.held('jump'); armed ||= !held; skip = armed && held ? skip + dt / .6 : 0; skipping ||= skip >= 1; } // a jump you died with does not skip
    if (skipping) { const t = performance.now(); while (skipping && sim && match.phase === 'fight' && performance.now() - t < 12) step(); if (sim) phases(); acc = 0; }
    else {
      acc += dt * speed * pace;
      while (acc >= DT && sim) { acc -= DT; step(); if (sim && mode === 'play') phases(); if (freeze > 0) { acc = DT * .999; break; } }
    }
    if (mode === 'title' && match.phase === 'matchover' && phase !== 'matchover') { phase = 'matchover'; attract(); }
  }
  const alpha = Math.min(1, acc / DT); // a freeze holds it just short of the next step, so nothing jumps back afterwards
  view.slowmo(skipping ? ROUND.deadSpeed : speed);
  view.frame(live ? dt : 0, alpha); audio.frame(dt, { slow: speed && speed < 1 ? speed : 1 });
  hud.low(view.stats.quality === 'low');
  if (mode === 'play' || mode === 'pause') { hud.aim(input.mouse.x, input.mouse.y); hud.update(match, view, mode === 'play' ? dt : 0, alpha, skipping ? 1 : skip); }
}

async function boot() {
  screens.progress(0, 'Loading');
  const [m, v, a] = await Promise.all([import('./sim/match.js'), import('./view/view.js'), import('./ui/audio.js')]); // the heavy part, so the loading screen shows first
  createMatch = m.createMatch; screens.progress(.1, 'Loading');
  audio = await a.createAudio(); view = await v.createView(canvas, { quality: settings.quality });
  await view.preload(k => screens.progress(.1 + .9 * Math.min(1, k), 'Preparing the arenas'));
  apply();
  for (const t of ['pointerdown', 'keydown']) addEventListener(t, () => audio.unlock().catch(() => {})); // every time: the first key may be one that browsers do not accept for starting sound
  addEventListener('resize', () => view.resize());
  document.addEventListener('fullscreenchange', () => { if (!document.fullscreenElement) pause(); }); // where Esc cannot be locked, it leaves full screen instead of pausing
  addEventListener('blur', pause); document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); });
  addEventListener('keydown', e => { if (e.code === 'Escape') pause(); if (e.code === 'KeyM' && !e.repeat && !e.ctrlKey && !e.metaKey) mute(); });
  if (/intel|swiftshader|llvmpipe|basic render|software/i.test(view.gpuName ?? '') && !settings.gpuNoticeSeen) screens.gpuNotice(view.gpuName, () => { settings.gpuNoticeSeen = true; save(); });
  await attract(); requestAnimationFrame(t => { last = t; frame(t); }); await hud.warm(match); menu();
}
canvas.addEventListener('webglcontextlost', () => { mode = 'boot'; input.enable(false); hud.quiet(true); document.body.classList.remove('aiming'); if (audio) track('off'); screens.fail('The graphics card stopped responding', 'This can happen when the PC wakes from sleep. Load the game again to carry on. If it keeps happening, choose a lower graphics setting.'); });
boot().catch(e => { console.error(e); screens.fail('The game could not start', `It needs an up-to-date Chrome, Edge or Firefox with hardware acceleration turned on. Details: ${e.message}`); });
// For tools/play.mjs, tools/soak.mjs and the console. pace runs the whole game faster than real time.
window.limbfall = { settings, input, get audio() { return audio; }, get pace() { return pace; }, set pace(k) { pace = k; }, get match() { return match; }, get view() { return view; }, get mode() { return mode; }, get stats() { return stats; }, screens, pause, set wins(w) { match.wins.splice(0, match.wins.length, ...w); } };
