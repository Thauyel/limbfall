// Measures the sound, since nobody building it can hear it. Writes tables to the console, and pictures and WAV files to shots/audio (OUT=folder).
// node tools/listen.mjs sounds [name ...]   every effect: peak, loudness, length, attack, spectrum, look-alikes, spectrogram sheets
// node tools/listen.mjs music [arena ...]   30 s of each track (15 s fight, 15 s last two) and its ambience, through the real mix in headless Chrome
// node tools/listen.mjs fight [arena]       20 s scripted fight through the real mix in headless Chrome, with masking of the cues
// node tools/listen.mjs match [arena]       20 s of the real simulation, same path
// SECS=length, SEED=match, FULL=1 all volumes at maximum, WAV=1 also writes the single effects
import { deflateSync } from 'node:zlib';
import { mkdirSync, writeFileSync } from 'node:fs';
import { chromium } from 'playwright-core';
import { SR, rng, finish, loudest, kweight } from '../src/ui/audio-dsp.js';
import { SOUNDS, buildSound } from '../src/ui/audio-sounds.js';
const [mode = 'sounds', ...names] = process.argv.slice(2), out = process.env.OUT ?? 'shots/audio'; mkdirSync(out, { recursive: true });
const dB = x => 20 * Math.log10(Math.max(1e-6, x)), f1 = x => x.toFixed(1).padStart(6), pct = x => String(Math.round(x * 100)).padStart(3);

// ---- measuring ----
const N = 1024, HOP = 240, WIN = Float32Array.from({ length: N }, (_, i) => .5 - .5 * Math.cos(2 * Math.PI * i / N));
function fftPower(x, at, size = N, win = WIN) {
  const re = new Float64Array(size), im = new Float64Array(size); for (let i = 0; i < size; i++) re[i] = (x[at + i] ?? 0) * win[i];
  for (let i = 1, j = 0; i < size; i++) { let b = size >> 1; for (; j & b; b >>= 1) j ^= b; j ^= b; if (i < j) [re[i], re[j]] = [re[j], re[i]]; }
  for (let len = 2; len <= size; len <<= 1) { const a = -2 * Math.PI / len, wr = Math.cos(a), wi = Math.sin(a); for (let i = 0; i < size; i += len) { let cr = 1, ci = 0; for (let j = 0; j < len / 2; j++) { const p = i + j, q = p + len / 2, tr = re[q] * cr - im[q] * ci, ti = re[q] * ci + im[q] * cr; re[q] = re[p] - tr; im[q] = im[p] - ti; re[p] += tr; im[p] += ti; const t = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = t; } } }
  return Float64Array.from({ length: size / 2 }, (_, k) => re[k] ** 2 + im[k] ** 2);
}
const frames = x => { const l = []; for (let i = -N / 2; i < x.length; i += HOP) l.push(fftPower(x, i)); return l; };
const HZ = SR / N, EDGES = [0, 150, 600, 2500, 8000, 24000];
function measure(x) {
  const peak = x.reduce((m, v) => Math.max(m, Math.abs(v)), 0), sp = frames(x), e = sp.map(p => p.reduce((a, b) => a + b, 0)), total = e.reduce((a, b) => a + b, 0) || 1, top = Math.max(...e);
  const bands = EDGES.slice(1).map((hi, j) => sp.reduce((s, p) => { for (let k = Math.ceil(EDGES[j] / HZ); k < Math.min(N / 2, hi / HZ); k++) s += p[k]; return s; }, 0) / total);
  let num = 0, den = 0; for (const p of sp) for (let k = 1; k < N / 2; k++) { const w = Math.sqrt(p[k]); num += w * k * HZ; den += w; }
  let first = x.findIndex(v => Math.abs(v) > peak * .1), max = x.findIndex(v => Math.abs(v) === peak), last = e.findLastIndex(v => v > top * 1e-4);
  return { peak: dB(peak), lufs: loudest([x]), secs: last * HOP / SR, attack: (max - first) / SR * 1000, centre: num / den, bands, ends: Math.max(Math.abs(x[0]), Math.abs(x.at(-1))) };
}
/** 24 bands by 10 growing time slices in dB: two sounds with a small difference here are hard to tell apart. */
function fingerprint(x) {
  const sp = frames(x), cut = [0, 1, 2, 4, 7, 12, 20, 34, 58, 100, 170], v = [];
  for (let t = 0; t < 10; t++) for (let b = 0; b < 24; b++) { const lo = 60 * 2 ** (b / 3), hi = lo * 2 ** (1 / 3); let s = 1e-3; for (let i = cut[t]; i < Math.min(sp.length, cut[t + 1]); i++) for (let k = Math.floor(lo / HZ); k <= Math.min(N / 2 - 1, hi / HZ); k++) s += sp[i][k]; v.push(10 * Math.log10(s / (cut[t + 1] - cut[t]))); }
  const m = Math.max(...v); return v.map(a => Math.max(-45, a - m));
}
const apart = (a, b) => Math.sqrt(a.reduce((s, v, i) => s + (v - b[i]) ** 2, 0) / a.length);

// ---- pictures and files ----
function png(w, h, rgb) {
  const crc = b => { let c = ~0; for (const v of b) { c ^= v; for (let k = 0; k < 8; k++) c = c & 1 ? c >>> 1 ^ 0xEDB88320 : c >>> 1; } return ~c >>> 0; };
  const chunk = (t, d) => { const b = Buffer.concat([Buffer.from(t), d]), o = Buffer.alloc(b.length + 8); o.writeUInt32BE(d.length); b.copy(o, 4); o.writeUInt32BE(crc(b), b.length + 4); return o; };
  const head = Buffer.alloc(13); head.writeUInt32BE(w); head.writeUInt32BE(h, 4); head.set([8, 2, 0, 0, 0], 8); const raw = Buffer.alloc(h * (w * 3 + 1)); for (let y = 0; y < h; y++) rgb.copy(raw, y * (w * 3 + 1) + 1, y * w * 3, (y + 1) * w * 3);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
const heat = v => v < 0 ? [6, 8, 14] : [Math.min(255, 40 + 640 * Math.max(0, v - .35)), Math.min(255, 460 * Math.max(0, v - .5) + 26 * v), Math.min(255, 14 + 330 * Math.min(v, .45) + 560 * Math.max(0, v - .82))];
/** Waveform on top, spectrogram (40 Hz to 20 kHz, log) below. */
function picture(x, w, h) {
  const rgb = Buffer.alloc(w * h * 3, 10), wh = Math.round(h * .24), step = x.length / w, ref = Math.max(...frames(x.length > SR * 4 ? x.subarray(0, SR * 4) : x).map(p => Math.max(...p))), put = (i, y, c) => rgb.set(c, (y * w + i) * 3);
  for (let i = 0; i < w; i++) {
    let m = 0; for (let j = Math.floor(i * step); j < (i + 1) * step; j++) m = Math.max(m, Math.abs(x[j] ?? 0)); const half = Math.min(wh / 2 - 1, m * wh / 2);
    for (let y = Math.round(wh / 2 - half); y <= wh / 2 + half; y++) put(i, y, m > .999 ? [255, 80, 60] : [120, 200, 230]);
    const p = fftPower(x, Math.round(i * step) - N / 2); for (let y = wh + 2; y < h; y++) { const f = 40 * 500 ** ((h - y) / (h - wh - 2)), k = f / HZ, a = Math.floor(k); put(i, y, heat(1 + 10 * Math.log10((p[a] + ((p[a + 1] ?? 0) - p[a]) * (k - a)) / ref + 1e-12) / 75)); }
  }
  return `data:image/png;base64,${png(w, h, rgb).toString('base64')}`;
}
async function sheet(browser, file, cards, w, cols) {
  const page = await browser.newPage({ viewport: { width: (w + 12) * cols + 12, height: 400 } });
  await page.setContent(`<style>body{margin:6px;background:#1a1d24;color:#e8ecf2;font:13px Consolas;display:grid;grid-template-columns:repeat(${cols},${w}px);gap:12px}img{display:block;width:100%}b{color:#fff}</style>${cards.map(c => `<div><b>${c.name}</b> ${c.text}<img src="${c.img}"></div>`).join('')}`);
  await page.screenshot({ path: `${out}/${file}.png`, fullPage: true }); await page.close(); console.log('picture', `${out}/${file}.png`);
}
function wav(file, chans) {
  const n = chans[0].length, c = chans.length, b = Buffer.alloc(44 + n * c * 2); b.write('RIFF'); b.writeUInt32LE(36 + n * c * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(c, 22); b.writeUInt32LE(SR, 24); b.writeUInt32LE(SR * c * 2, 28); b.writeUInt16LE(c * 2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * c * 2, 40);
  for (let i = 0; i < n; i++) for (let j = 0; j < c; j++) b.writeInt16LE(Math.round(Math.max(-1, Math.min(1, chans[j][i])) * 32767), 44 + (i * c + j) * 2); writeFileSync(`${out}/${file}.wav`, b);
}
const launch = () => chromium.launch({ channel: 'chrome' });
setTimeout(() => { console.log('gave up after 100 s'); process.exit(1); }, 1e5).unref(); // closes Chrome with it
let bad = 0; const flag = (name, why) => { bad++; console.log(`  ! ${name}: ${why}`); };

if (mode === 'sounds') {
  const cards = [], prints = [], list = names.length ? names : Object.keys(SOUNDS);
  console.log('sound          peak  LUFS  secs attack centre |  <150 -600 -2.5k -8k  >8k');
  for (const name of list) {
    const s = SOUNDS[name], x = finish([buildSound(name, rng(1), 0)], s.lvl, s)[0], m = measure(x);
    console.log(name.padEnd(12), f1(m.peak), f1(m.lufs), m.secs.toFixed(2).padStart(5), m.attack.toFixed(0).padStart(5), m.centre.toFixed(0).padStart(6), ' | ', m.bands.map(pct).join('  '));
    if (m.peak > -.01) flag(name, 'clips'); if (m.peak < -45 || x.some(v => !isFinite(v))) flag(name, 'silent or broken'); if (!s.loop && m.ends > .003) flag(name, `ends at ${m.ends.toFixed(3)}, clicks`); if (s.loop && Math.abs(x[0] - x.at(-1)) > .25) flag(name, `seam jumps ${Math.abs(x[0] - x.at(-1)).toFixed(2)}`); if (!s.loop && m.secs > s.len * .97) flag(name, `cut off at ${s.len} s`);
    prints.push([name, fingerprint(x)]); cards.push({ name, text: `${m.centre.toFixed(0)} Hz ${s.len}s`, img: picture(x, 300, 190) }); if (process.env.WAV) wav(name, [x]);
  }
  const pairs = []; prints.forEach(([a, p], i) => prints.slice(i + 1).forEach(([b, q]) => pairs.push([apart(p, q), a, b]))); console.log('most alike:', pairs.sort((a, b) => a[0] - b[0]).slice(0, 14).map(([d, a, b]) => `${a}/${b} ${d.toFixed(1)}`).join(', '));
  const browser = await launch(); for (let i = 0; i < cards.length; i += 24) await sheet(browser, `sounds-${i / 24 + 1}`, cards.slice(i, i + 24), 300, 6); await browser.close();
}

// ---- the real mix, recorded in Chrome ----
/** Runs in the page: drives audio.js on the audio clock, one simulation step every 1/60 s, and returns the recording. */
async function record({ kind, arena, seconds, seed, full }) {
  const { createAudio } = await import('/src/ui/audio.js'), ctx = new OfflineAudioContext(2, seconds * 48000, 48000), audio = createAudio({ ctx }), log = { cues: [], events: {}, voices: 0, limiter: [], cost: [] };
  const until = async f => { for (let i = 0; i < 400 && !f(); i++) await new Promise(r => setTimeout(r, 25)); if (!f()) throw new Error('sound never became ready'); };
  await audio.unlock(); audio.load(arena === 'menu' || arena === 'win' ? 'locker' : arena); audio.music(kind === 'music' ? arena === 'menu' || arena === 'win' ? arena : 'fight' : 'fight'); await until(() => audio.stats.track); if (full) audio.settings({ master: 1, music: 1, effects: 1 });
  let sim, match, dead = 0;
  if (kind === 'match') { const { createMatch } = await import('/src/sim/match.js'); match = await createMatch({ seed, human: -1, arenas: [arena] }); }
  else { // four stand-in fighters who follow the blueprint
    const parts = () => Object.fromEntries(['head', 'torso', 'armR1', 'armR2', 'armL1', 'armL2', 'legR1', 'legR2', 'legL1', 'legL2'].map(p => [p, { x: 0, y: 1, a: 0, vx: 0, vy: 0, hp: 30, max: 30, state: 'ok' }]));
    sim = { time: 0, arena: arena in { menu: 1, win: 1 } ? 'locker' : arena, events: [], items: [], shots: [], traps: [], movers: {}, fighters: ['you', 'blue', 'green', 'pink'].map((id, index) => ({ id, index, alive: true, x: [-8, -3, 4, 9][index], y: 1, vx: 0, vy: 0, dir: 1, onGround: true, mode: 'run', parts: parts(), bleeding: 0, weapon: null, utility: null })) };
  }
  const at = (t, d, e) => [t, { ...e, x: d }], script = [];
  if (kind === 'fight') { // 20 s: footwork, each weapon in turn, then everything at once
    for (let t = .2; t < 19; t += .22) script.push(at(t, -8 + t * .4, { t: 'step', fighter: 0 }), at(t + .09, 6 - t * .2, { t: 'step', fighter: 2 }));
    for (const t of [1, 5, 9, 13.5]) script.push(at(t, 3, { t: 'warn', uid: t, id: ['rifle', 'axe', 'shield', 'rocket'][[1, 5, 9, 13.5].indexOf(t)] }), at(t + 1.2, 3, { t: 'land', uid: t, id: 'rifle' }), at(t + 1.7, 3, { t: 'pickup', by: 2, id: 'rifle' }));
    const shots = (t0, n, gap, item, x) => { for (let i = 0; i < n; i++) { script.push(at(t0 + i * gap, x, { t: 'shot', by: 0, item, ends: [] })); script.push(i % 3 ? at(t0 + i * gap + .01, x + 6, { t: 'hit', fighter: 1, part: 'torso', dmg: 12, by: 0, kind: 'bullet', item }) : at(t0 + i * gap + .01, x + 7, { t: 'spark' })); } };
    shots(1.6, 5, .25, 'pistol', -7); shots(3, 14, 1 / 12, 'smg', -6); shots(4.6, 3, .91, 'shotgun', -5); shots(7.6, 12, 1 / 7, 'rifle', 5); shots(9.6, 6, .2, 'nailgun', 0); script.push(at(11, 6, { t: 'charge', by: 2 }), at(11.7, 6, { t: 'shot', by: 2, item: 'railgun', ends: [] }));
    for (const [t, item, dmg] of [[6.4, 'katana', 34], [8.9, 'axe', 50], [10.4, 'sledge', 50], [12.4, 'bat', 26]]) script.push(at(t, 1, { t: 'swing', by: 1, item }), at(t + .19, 2, { t: 'hit', fighter: 3, part: 'armR2', dmg, by: 1, kind: 'blade', item })); script.push(at(6.6, 2, { t: 'sever', fighter: 3, part: 'armR2' }), at(9.1, 2, { t: 'break', fighter: 3, part: 'legL1' }));
    script.push(at(13, -4, { t: 'shot', by: 0, item: 'rocket', ends: [] }), at(13.6, 4, { t: 'blast', r: 3 }), at(13.62, 4, { t: 'sever', fighter: 1, part: 'head' }), at(13.62, 4, { t: 'death', fighter: 1, cause: 'blast' })); shots(15, 22, 1 / 12, 'smg', -4); shots(15.1, 13, 1 / 7, 'rifle', 7); shots(15.3, 3, .91, 'shotgun', 1); script.push(at(16.5, 0, { t: 'blast', r: 3 }), at(17, 2, { t: 'warn', uid: 99, id: 'katana' }), at(18.3, 5, { t: 'shot', by: 2, item: 'railgun', ends: [] }), at(18.32, -3, { t: 'death', fighter: 3, cause: 'bullet' }));
  }
  const tick = async n => {
    const t = n / 60, t1 = performance.now();
    if (kind === 'match') { const wait = match.step(); if (wait) await wait; sim = match.sim; if (match.phase === 'over' && !dead) dead = t; } else sim.events = script.filter(([at]) => at >= t && at < t + 1 / 60).map(([, e]) => e);
    if (kind === 'fight') { sim.fighters[2].weapon = t > 14 && t < 18 ? { id: 'chainsaw', ammo: 5 } : { id: 'railgun', charge: t > 11 && t < 11.7 ? .5 : 0 }; sim.fighters[2].cutting = t > 15 && t < 17; sim.fighters[1].jetting = t > 2 && t < 4; sim.shots = t > 13 && t < 13.6 ? [{ uid: 7, kind: 'rocket', x: -4 + (t - 13) * 14, vx: 17, vy: 0, by: 0 }] : []; }
    if (kind === 'music' && n === Math.round(seconds * 30) && arena !== 'menu' && arena !== 'win') audio.music('last');
    if (kind === 'match' && sim.fighters.filter(f => f.alive).length === 2) audio.music('last');
    for (const e of sim.events) { log.events[e.t] = (log.events[e.t] ?? 0) + 1; if (/warn|charge|signal/.test(e.t)) log.cues.push([e.t, t]); }
    const t2 = performance.now(); audio.step(sim, sim.fighters[0].x); audio.frame(1 / 60, { slow: dead && t > dead && t < dead + 1.2 ? .2 : 1 }); log.cost.push(performance.now() - t2); log.voices = Math.max(log.voices, audio.stats.voices); if (n > 30) log.limiter.push(audio.stats.limiter); // Chrome's limiter reports nonsense while it starts
  };
  for (let n = 0; n < seconds * 60 - 1; n++) ctx.suspend(Math.max(n / 60, 1e-4)).then(() => tick(n)).catch(e => { log.error ??= String(e.stack ?? e); }).then(() => ctx.resume());
  const buf = await ctx.startRendering(), pack = f => { const b = new Uint8Array(f.buffer, f.byteOffset, f.byteLength); let s = ''; for (let i = 0; i < b.length; i += 32768) s += String.fromCharCode(...b.subarray(i, i + 32768)); return btoa(s); };
  log.cost.sort((a, b) => a - b); return { chans: [0, 1].map(c => pack(buf.getChannelData(c))), log: { ...log, dead, ready: audio.stats.ready, dropped: audio.stats.dropped, cost: [log.cost[log.cost.length >> 1], log.cost[Math.floor(log.cost.length * .99)], log.cost.at(-1)], limiter: Math.min(...log.limiter), squeeze: Array.from({ length: seconds }, (_, k) => Math.round(Math.min(...log.limiter.slice(k * 60, k * 60 + 60)))), busy: log.limiter.filter(v => v < -3).length / log.limiter.length } };
}
/** Loudness over a whole recording with the quiet parts left out (BS.1770 gating). */
function integrated(chans) {
  const ys = chans.map(kweight), w = .4 * SR, p = []; for (let i = 0; i + w <= ys[0].length; i += w / 4) { let s = 0; for (const y of ys) for (let j = i; j < i + w; j++) s += y[j] * y[j]; p.push(s / w); }
  const lufs = l => -.691 + 10 * Math.log10(l.reduce((a, b) => a + b, 0) / l.length + 1e-12), a = p.filter(v => lufs([v]) > -70), rel = lufs(a) - 10; return lufs(a.filter(v => lufs([v]) > rel));
}
/** How far a cue lifts its best band above the moment before it. Under 6 dB it is easy to miss. */
function rise(x, t) { const band = at => { const o = new Float64Array(30); for (let i = 0; i < 10; i++) fftPower(x, Math.round((at + i * .012) * SR)).forEach((v, k) => { const b = Math.floor(3 * Math.log2(Math.max(1, k * HZ / 60))); if (b < 30) o[b] += v; }); return o; }; const a = band(t - .14); return Math.max(...[.02, .15, .35, .55].flatMap(d => [...band(t + d).map((v, i) => 10 * Math.log10((v + 1e-6) / (a[i] + 1e-6)))])); }

if (mode !== 'sounds') {
  const { createServer } = await import('vite'), server = await createServer({ server: { port: 0 }, logLevel: 'error' }); await server.listen(); const url = server.resolvedUrls.local[0], browser = await launch(), cards = [];
  try {
    for (const arena of names.length ? names : mode === 'music' ? ['locker', 'roofs', 'train', 'sawmill', 'orbit', 'menu', 'win'] : ['locker']) {
      const page = await browser.newPage(); page.on('console', m => { if (/error|warning/.test(m.type()) && !/404/.test(m.text())) flag(arena, m.text()); }); page.on('pageerror', e => flag(arena, e.stack));
      await page.route('**/listen-blank', r => r.fulfill({ contentType: 'text/html', body: '<!doctype html>' })); await page.goto(url + 'listen-blank');
      const seconds = +(process.env.SECS ?? (mode === 'music' ? 30 : 20)), r = await page.evaluate(record, { kind: mode, arena, seconds, seed: +(process.env.SEED ?? 1), full: !!process.env.FULL }); await page.close();
      const chans = r.chans.map(b => { const u = Buffer.from(b, 'base64'); return new Float32Array(u.buffer.slice(u.byteOffset, u.byteOffset + u.byteLength)); }), mono = chans[0].map((v, i) => (v + chans[1][i]) / 2), m = measure(mono), peak = dB(Math.max(...chans.map(c => c.reduce((a, v) => Math.max(a, Math.abs(v)), 0)))), l = r.log;
      const thirds = [0, 1, 2, 3].map(k => integrated(chans.map(c => c.subarray(k * c.length / 4, (k + 1) * c.length / 4)))).map(v => v.toFixed(1)).join(' ');
      console.log(`${mode} ${arena}: peak ${peak.toFixed(1)} dBFS, ${integrated(chans).toFixed(1)} LUFS (quarters ${thirds}), loudest .4 s ${loudest(chans, .4).toFixed(1)}, centre ${m.centre.toFixed(0)} Hz, bands ${m.bands.map(pct).join('')} %`);
      if (mode !== 'music') console.log(`  limiter ${l.limiter.toFixed(1)} dB at most and over 3 dB for ${(l.busy * 100).toFixed(0)}% of the time (by second: ${l.squeeze.join(' ')}), ${l.voices} voices at most, ${l.dropped} dropped, step+frame ${l.cost.map(c => c.toFixed(1)).join(' / ')} ms (median / 99% / worst), ready in ${l.ready.toFixed(0)} ms${l.dead ? `, round over at ${l.dead.toFixed(1)} s` : ''}\n  events ${JSON.stringify(l.events)}\n  cues ${l.cues.map(([c, t]) => `${c}@${t.toFixed(1)} +${rise(mono, t).toFixed(0)}dB`).join(', ')}`);
      if (l.error) flag(arena, l.error); if (peak > -.1) flag(arena, 'clips'); wav(`${mode}-${arena}`, chans); cards.push({ name: `${mode} ${arena}`, text: `${peak.toFixed(1)} dBFS`, img: picture(mono, 1500, 330) });
    }
    await sheet(browser, mode, cards, 1500, 1);
  } finally { await browser.close(); await server.close(); }
}
process.exit(bad ? 1 : 0);
