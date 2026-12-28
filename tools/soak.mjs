// Plays the real game with an automatic player for a long time and watches memory, graphics objects, sound voices, frame times and the console.
// Usage: node tools/soak.mjs [seconds] [speed]   Env: SIZE=1280x720 QUALITY=low|medium|high ARENA=train,orbit CHAOS=1 (pause, restart, leave, resize and change quality while playing) TRACE=1 (memory every 6 s) SEED=5 AI=hard QUICK=12 (ends each round after so many seconds, for many matches) HEADED=1
import { createServer } from 'vite';
import { chromium } from 'playwright-core';
import { execFileSync } from 'node:child_process';
import { cpus } from 'node:os';
const E = process.env, seconds = +(process.argv[2] ?? 45), pace = +(process.argv[3] ?? 5), [width, height] = (E.SIZE ?? '1280x720').split('x').map(Number), errors = [];
const server = await createServer({ server: { port: 0, hmr: false, watch: null }, logLevel: 'error', cacheDir: 'node_modules/.vite-soak' }); await server.listen();
const browser = await chromium.launch({ channel: 'chrome', headless: !E.HEADED, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--force_high_performance_gpu', '--enable-precise-memory-info', '--autoplay-policy=no-user-gesture-required'] });
const stop = setTimeout(() => { console.log('gave up'); process.exit(1); }, (seconds + 75) * 1000); stop.unref();
let code = 0;
try {
  const page = await browser.newPage({ viewport: { width, height } }), cdp = await page.context().newCDPSession(page), top = await browser.newBrowserCDPSession();
  page.on('console', m => { if (!/^(debug|log|info)$/.test(m.type())) errors.push(`${m.type()} ${m.text().slice(0, 400)}`); }); page.on('pageerror', e => errors.push(e.stack?.slice(0, 500) ?? e.message)); page.on('crash', () => { errors.push('THE PAGE CRASHED'); });
  await page.addInitScript(q => { const old = JSON.parse(localStorage.limbfall ?? '{}'); localStorage.limbfall = JSON.stringify({ ...old, quality: q }); }, E.QUALITY ?? 'auto');
  await page.goto(`${server.resolvedUrls.local[0]}?${E.ARENA ? `arena=${E.ARENA}&` : ''}${E.SEED ? `seed=${E.SEED}` : ''}`); const t0 = Date.now(); await page.waitForFunction(() => window.limbfall?.mode === 'title', null, { timeout: 60000 }); const loaded = Date.now() - t0;
  await page.mouse.click(5, 5);
  const memory = async () => {
    await cdp.send('HeapProfiler.enable'); for (let i = 0; i < 3; i++) { await cdp.send('HeapProfiler.collectGarbage'); await page.waitForTimeout(150); } const { processInfo } = await top.send('SystemInfo.getProcessInfo'), pids = t => processInfo.filter(p => p.type === t).map(p => p.id);
    const [gpu, ram] = execFileSync('powershell', ['-NoProfile', '-Command', `$g=(Get-Counter '\\GPU Process Memory(pid_${pids('GPU')[0]}_*)\\Dedicated Usage' -ErrorAction SilentlyContinue).CounterSamples | Measure-Object CookedValue -Sum; [int]($g.Sum/1MB); [int]((Get-Process -Id ${pids('renderer')} | Measure-Object PrivateMemorySize64 -Maximum).Maximum/1MB)`]).toString().trim().split(/\s+/).map(Number);
    const { nodes, jsEventListeners } = await cdp.send('Memory.getDOMCounters'), { usedSize, backingStorageSize = 0 } = await cdp.send('Runtime.getHeapUsage'), MB = b => Math.round(b / 1e5) / 10; // buffers = sound and geometry data next to the JavaScript heap
    return { heap: MB(usedSize), buffers: MB(backingStorageSize), gpu, ram, nodes, listeners: jsEventListeners, ...await page.evaluate(() => { const { memory: m, programs } = window.limbfall.view.stage.renderer.info; return { geometries: m.geometries, textures: m.textures, programs: programs.length }; }) };
  };
  await page.evaluate(async ({ pace, ai, quick }) => {
    const w = window.limbfall, { think } = await import('/src/sim/ai.js'), S = window.soak = { rounds: 0, matches: 0, maps: {}, frames: [], long: [], voices: 0, dropped: 0, note: '' };
    w.pace = pace; w.input.read = () => w.match.phase === 'countdown' ? {} : think(w.match.sim, 0, w.match.minds[0], ai);
    // Which call a slow frame was spent in.
    let spent = {}; const time = (o, k, n) => { const f = o[k]; o[k] = function (...a) { const t = performance.now(); try { return f.apply(this, a); } finally { spent[n] = (spent[n] ?? 0) + performance.now() - t; } }; };
    for (const k of ['load', 'step', 'frame']) time(w.view, k, 'view.' + k); for (const k of ['load', 'step', 'frame', 'music']) time(w.audio, k, 'audio.' + k); let patched;
    let last = performance.now(), seen, sim; const tick = now => {
      requestAnimationFrame(tick); const m = w.match, d = now - last; last = now; if (m && m !== patched) { patched = m; time(m, 'step', 'match.step'); }
      if (w.mode === 'play' || w.mode === 'title') { S.frames.push(d); if (d > 50) S.long.push({ ms: Math.round(d), arena: m.arena, phase: m.phase, t: +(m.sim?.time ?? 0).toFixed(1), new: sim !== m.sim, spent: Object.entries(spent).filter(e => e[1] > 4).map(([k, v]) => `${k} ${v.toFixed(0)}`).join(', '), note: S.note }); } spent = {}; S.note = '';
      if (m?.sim && m.sim !== sim) { sim = m.sim; if (w.mode === 'play') { S.rounds++; S.maps[m.arena] = (S.maps[m.arena] ?? 0) + 1; } } S.voices = Math.max(S.voices, w.audio.stats.voices); S.dropped = w.audio.stats.dropped;
      if (quick && m?.sim && w.mode === 'play' && m.phase === 'fight' && m.sim.time > quick && m.sim.time < 90) { m.sim.time = 90; const who = S.rounds % 4; m.sim.fighters.forEach((f, i) => { if (i !== who) f.parts.torso.hp = Math.min(f.parts.torso.hp, .5 + i); }); }
      if (w.mode === 'result' && seen !== m) { seen = m; S.matches++; setTimeout(() => document.querySelector('[data-screen=result] [data-act=again]').click(), 300); }
    }; requestAnimationFrame(tick);
    document.querySelector('[data-screen=title] [data-act=setup]').click(); document.querySelector('[data-act=start]').click();
  }, { pace, ai: E.AI ?? 'normal', quick: +(E.QUICK ?? 0) });
  await page.waitForFunction(() => window.limbfall.mode === 'play'); await page.waitForTimeout(1500); const load = () => cpus().reduce((a, c) => [a[0] + c.times.idle, a[1] + Object.values(c.times).reduce((x, y) => x + y)], [0, 0]), cpu = load(), before = await memory(), end = Date.now() + seconds * 1000; let n = 0;
  const act = (s, a) => page.evaluate(([s, a]) => { window.soak.note = a; document.querySelector(`[data-screen=${s}] [data-act=${a}]`)?.click(); }, [s, a]), mode = m => page.waitForFunction(m => window.limbfall.mode === m, m, { timeout: 9000 });
  const chaos = [
    async () => { await page.keyboard.press('Escape'); await page.waitForTimeout(150); await page.keyboard.press('Escape'); },
    async () => { await page.keyboard.press('Escape'); await act('pause', 'restart'); await mode('play'); },
    async () => { await page.setViewportSize({ width: 900 + n * 37 % 900, height: 600 + n * 53 % 500 }); },
    async () => { await page.keyboard.press('Escape'); await act('pause', 'quit'); await mode('title'); await page.waitForTimeout(400); await act('title', 'setup'); await act('setup', 'start'); await mode('play'); },
    async () => { await page.evaluate(q => { const w = window.limbfall; window.soak.note = q; w.settings.quality = q; w.view.setQuality(q); }, ['low', 'medium', 'high', 'auto'][n % 4]); },
    async () => { await page.evaluate(() => window.dispatchEvent(new Event('blur'))); await page.waitForTimeout(200); await act('pause', 'resume'); },
  ];
  let traced = Date.now(); while (Date.now() < end) { if (E.TRACE && Date.now() - traced > 6000) { traced = Date.now(); console.log('  ', await page.evaluate(() => `${window.soak.rounds} rounds, ${window.limbfall.match.arena} ${window.limbfall.match.phase}, ${window.limbfall.audio.stats.voices} voices`), JSON.stringify(await memory())); } await page.waitForTimeout(E.CHAOS ? 350 : 1000); if (E.CHAOS && await page.evaluate(() => window.limbfall.mode === 'play')) await chaos[n++ % chaos.length](); }
  const cpu1 = load(), after = await memory(), r = await page.evaluate(() => { const S = window.soak, f = S.frames.sort((a, b) => a - b), q = p => f[Math.min(f.length - 1, Math.floor(f.length * p))].toFixed(1); return { ...S, frames: f.length, median: q(.5), p99: q(.99), worst: q(1), long: S.long.sort((a, b) => b.ms - a.ms), mode: window.limbfall.mode, quality: window.limbfall.view.stats.quality, audio: window.limbfall.audio.stats }; });
  console.log(`loaded in ${loaded} ms, ${r.quality}, ${pace}x: ${r.rounds} rounds, ${r.matches} matches, maps ${JSON.stringify(r.maps)}${E.CHAOS ? `, ${n} disturbances` : ''}`);
  console.log(`frames ${r.frames}: median ${r.median}, 99% ${r.p99}, worst ${r.worst} ms, ${r.long.length} over 50 ms; voices ${r.voices} at most, ${r.dropped} dropped, sound copy ${r.audio.slice.toFixed(0)} ms; whole PC ${Math.round(100 - (cpu1[0] - cpu[0]) / (cpu1[1] - cpu[1]) * 100)}% busy`);
  for (const l of r.long.slice(0, 8)) console.log('  ', l.ms, 'ms', l.arena, l.phase, l.t, l.new ? 'new round' : '', l.note, '|', l.spent);
  for (const k in before) console.log('  ', k.padEnd(11), before[k], '->', after[k]);
} catch (e) { code = 1; console.log('FAILED', e.stack?.split('\n').slice(0, 5).join('\n')); }
await browser.close(); await server.close();
for (const e of new Set(errors)) console.log('CONSOLE', errors.filter(x => x === e).length + 'x', e);
process.exit(errors.length || code ? 1 : 0);
