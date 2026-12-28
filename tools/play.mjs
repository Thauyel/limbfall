// Clicks through every screen, plays 30 seconds with scripted input, saves pictures to shots/ui and fails on any console error.
// Usage: node tools/play.mjs [seconds]   Env: SIZE=1280x720, SCALE=1.5 (Windows scaling), OUT=folder, INTEL=1 pretends to have only the built-in chip (notice and low quality; Chrome always picks the fast card on this PC), UNCAPPED=1 for as many frames as it can draw, OFFLINE=1 without the web font, BUILT=1 the packed game in dist instead of the source, ADDRESS=http://... a game that is already being served, HEADED=1
import { createServer, preview } from 'vite';
import { chromium } from 'playwright-core';
import { mkdirSync } from 'node:fs';
import assert from 'node:assert/strict';
import { createStats, accuracy, favourite } from '../src/ui/stats.js';

{ // the counting rules, without a page
  const st = createStats(2), f = [{ alive: true }, { alive: true }], sim = { fighters: f, events: [] }, hit = { t: 'hit', by: 0, fighter: 1, part: 'armR1', dmg: 11, kind: 'bullet', item: 'shotgun' };
  sim.events = [{ t: 'shot', by: 0, item: 'shotgun' }, hit, hit, { t: 'sever', by: 0, fighter: 1, part: 'armR1' }]; st.step(sim);
  sim.events = [{ t: 'shot', by: 0, item: 'shotgun' }, { t: 'death', by: 0, fighter: 1 }]; f[1].alive = false; st.step(sim);
  sim.events = [hit, { t: 'sever', by: 0, fighter: 1, part: 'head' }, { t: 'sever', by: -1, fighter: 0, part: 'legL1' }]; st.step(sim);
  const [a, b] = st.rows; assert.deepEqual([a.kills, a.taken, a.lost, accuracy(a), favourite(a), b.lost, accuracy(b)], [1, 1, 1, '50%', 'shotgun', 1, 'no shots']);
}

const seconds = +(process.argv[2] ?? 30), [width, height] = (process.env.SIZE ?? '1920x1080').split('x').map(Number), scale = +(process.env.SCALE ?? 1), out = process.env.OUT ?? 'shots/ui'; mkdirSync(out, { recursive: true });
const E = process.env, server = E.ADDRESS ? null : E.BUILT ? await preview({ preview: { port: 5400 }, logLevel: 'error' }) : await createServer({ server: { port: 0, hmr: false, watch: null }, logLevel: 'error', cacheDir: 'node_modules/.vite-play' }); if (server?.listen) await server.listen();
const browser = await chromium.launch({ channel: 'chrome', headless: !process.env.HEADED, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--autoplay-policy=user-gesture-required', ...(process.env.UNCAPPED ? ['--disable-frame-rate-limit', '--disable-gpu-vsync'] : []), '--force_high_performance_gpu'] });
const errors = [], tag = process.env.SIZE ? `-${process.env.SIZE}` : '';
let code = 0;
try {
  const page = await browser.newPage({ viewport: { width: Math.round(width / scale), height: Math.round(height / scale) }, deviceScaleFactor: scale });
  if (process.env.OFFLINE) await page.route(u => !/^(localhost|127\.0\.0\.1|\[::1\])$/.test(u.hostname), r => r.fulfill({ status: 200, contentType: 'text/css', body: '' })); // no web font
  page.on('console', m => { if (m.type() === 'error' || /THREE|shader/i.test(m.text()) && m.type() === 'warning') errors.push(m.text().slice(0, 600)); }); page.on('pageerror', e => errors.push(`${e.message} ${e.stack?.split('\n')[1] ?? ''}`));
  if (process.env.INTEL) await page.addInitScript(() => { const get = WebGL2RenderingContext.prototype.getParameter; WebGL2RenderingContext.prototype.getParameter = function (p) { return p === 0x9246 ? 'ANGLE (Intel, Intel(R) Graphics Direct3D11 vs_5_0 ps_5_0, D3D11)' : get.call(this, p); }; });
  const shot = async n => { await page.waitForTimeout(250); await page.screenshot({ path: `${out}/${n}${tag}.jpg`, type: 'jpeg', quality: 88 }); };
  const state = () => page.evaluate(() => { const { match: m, mode, view } = window.limbfall, s = m?.sim, f = s?.fighters[0]; return { mode, phase: m?.phase, round: m?.round, time: s?.time, arena: m?.arena, alive: f?.alive, x: f?.x, weapon: f?.weapon?.id, stats: view?.stats, gpu: view?.gpuName }; });
  const on = n => page.waitForFunction(n => window.limbfall.screens.now === n, n, { timeout: 8000 });
  const mode = m => page.waitForFunction(m => window.limbfall.mode === m, m, { timeout: 8000 });

  await page.goto(E.ADDRESS ?? server.resolvedUrls.local[0]); await page.waitForTimeout(700); await shot('01-loading');
  await page.waitForFunction(() => window.limbfall?.screens.now === 'title', null, { timeout: 150000 });
  assert.match(await page.evaluate(() => getComputedStyle(document.body).fontFamily), /Barlow/, 'the page has its own font'); await page.waitForTimeout(3500); await shot('02-title');
  // the fight behind the menu must run at real speed whatever the frame rate
  const pace = await page.evaluate(async () => { // a stall over 0.1 s is meant to be dropped, so it is not counted here either
    const w = window.limbfall, raf = () => new Promise(requestAnimationFrame); while (w.match.phase !== 'fight') await raf();
    const s = w.match.sim; let t = await raf(), n = 0, real = 0, worst = 0; const a = s.time; while (real < 2.5 && w.match.sim === s) { const now = await raf(), d = (now - t) / 1000; t = now; n++; real += Math.min(d, .1); worst = Math.max(worst, d); }
    return { rate: (s.time - a) / real, fps: n / real, worst }; });
  console.log('simulated seconds per second', pace.rate.toFixed(3), 'at', pace.fps.toFixed(0), 'frames a second, longest frame', (pace.worst * 1000).toFixed(0), 'ms'); assert(Math.abs(pace.rate - 1) < .05, 'the fight runs at the wrong speed');
  if (/intel|software|swiftshader|basic render/i.test((await state()).gpu)) { // the slow graphics notice appears once and stays away
    await page.click('.gpu button'); assert(await page.evaluate(() => JSON.parse(localStorage.limbfall).gpuNoticeSeen && document.querySelector('.gpu').hidden), 'the graphics notice is dismissed and remembered');
  } else assert(await page.evaluate(() => document.querySelector('.gpu').hidden), 'no graphics notice on a fast card');
  // keyboard only: down to How to play, back, down to Settings, change something, back
  await page.keyboard.press('ArrowDown'); await page.keyboard.press('Enter'); await on('howto'); await shot('03-howto'); await page.keyboard.press('Escape'); await on('title');
  await page.keyboard.press('ArrowDown'); await page.keyboard.press('ArrowDown'); await page.keyboard.press('Enter'); await on('settings');
  await page.keyboard.press('ArrowUp'); await page.keyboard.press('ArrowUp'); await page.keyboard.press('ArrowLeft'); await shot('04-settings');
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.limbfall).flashes), .95, 'the flashes slider is saved'); await page.keyboard.press('Escape'); await on('title');
  // mouse: leave one rival out, start
  await page.click('[data-screen=title] [data-act=setup]'); await on('setup'); await shot('05-setup');
  await page.click('[data-screen=setup] label.pink'); assert.deepEqual(await page.evaluate(() => window.limbfall.settings.rivals), ['blue', 'green']); await page.click('[data-screen=setup] label.pink');
  await page.click('[data-act=start]'); await mode('play'); await shot('06-intro');
  await page.waitForFunction(() => window.limbfall.match.phase === 'fight');
  // a crude player: chases the nearest living rival, jumps, grabs whatever it passes, attacks
  const began = Date.now(), seen = new Set(); let held = null, n = 7, was = {};
  while (Date.now() - began < seconds * 1000) {
    const t = await page.evaluate(() => { const { match: m, view: v, mode } = window.limbfall, s = m.sim, f = s?.fighters[0]; if (!f || mode !== 'play') return { mode }; const foe = s.fighters.filter(o => o.index && o.alive).sort((a, b) => Math.abs(a.x - f.x) - Math.abs(b.x - f.x))[0], it = !f.weapon && s.items.filter(i => i.state === 'resting').sort((a, b) => Math.abs(a.x - f.x) - Math.abs(b.x - f.x))[0], to = it || foe; return { mode, dx: to ? to.x - f.x : 0, aim: foe && v.worldToScreen(foe.x, foe.y + .4), alive: f.alive, phase: m.phase, arena: m.arena, item: !!it, grab: !!f.canGrab }; });
    if (t.mode !== 'play') break;
    const key = t.dx > .4 ? 'd' : t.dx < -.4 ? 'a' : null; if (key !== held) { if (held) await page.keyboard.up(held); if (key) await page.keyboard.down(key); held = key; }
    if (t.aim) await page.mouse.move(Math.max(5, Math.min(t.aim.x, width / scale - 5)), Math.max(5, Math.min(t.aim.y, height / scale - 5)));
    if (t.grab) await page.keyboard.press('e'); if (Math.random() < .3 && t.alive) await page.keyboard.press(' ', { delay: 120 });
    if (!t.item && t.phase === 'fight') { await page.mouse.down(); await page.waitForTimeout(120); await page.mouse.up(); } else await page.waitForTimeout(100);
    if (Date.now() - began > (n - 6) * 4500) await shot(`${String(n++).padStart(2, '0')}-play-${t.arena}`);
    if (was.alive && !t.alive && !seen.has('dead')) { seen.add('dead'); await shot('20-dead'); } if (t.phase === 'over' && !seen.has('over')) { seen.add('over'); await page.waitForTimeout(2600); await shot('21-round'); }
    was = t;
  }
  if (held) await page.keyboard.up(held);
  console.log(JSON.stringify(await state()));
  if ((await state()).mode === 'play') {
    // keys must not stay stuck when the window loses focus, and losing focus pauses
    await page.keyboard.down('d'); await page.evaluate(() => window.dispatchEvent(new Event('blur'))); await mode('pause'); await shot('22-pause');
    const t0 = (await state()).time; await page.waitForTimeout(300); assert.equal((await state()).time, t0, 'time stands still while paused');
    await page.keyboard.press('Escape'); await mode('play'); assert(!await page.evaluate(() => window.limbfall.input.held('right')), 'D is stuck after losing focus'); await page.keyboard.up('d'); await page.keyboard.press('Escape'); await mode('pause'); await page.keyboard.press('Enter'); await mode('play');
    // straight to the end of the match
    await page.evaluate(() => { const w = window.limbfall; w.wins = w.match.wins.map(() => 4); }); await page.evaluate(() => { const s = window.limbfall.match.sim; if (s) s.time = Math.max(s.time, 88); });
    await page.waitForTimeout(2800); await shot('23-bleed');
    const gone = await page.evaluate(() => !window.limbfall.match.sim?.fighters[0].alive); if (!gone) await page.evaluate(() => { window.limbfall.match.sim.fighters[0].parts.torso.hp = 1; });
    await page.waitForTimeout(1500); if ((await state()).phase === 'fight') await shot('24-skip'); await page.keyboard.down(' '); await page.waitForFunction(() => window.limbfall.match.phase !== 'fight', null, { timeout: 40000 }); await page.keyboard.up(' ');
    await page.waitForTimeout(2500); await shot('25-match-point');
  }
  await on('result').catch(() => {}); await page.waitForFunction(() => window.limbfall.screens.now === 'result', null, { timeout: 60000 }); await shot('26-result');
  await page.click('[data-screen=result] [data-act=quit]'); await on('title'); await page.waitForTimeout(500);
} catch (e) { code = 1; console.log('FAILED', e.stack?.split('\n').slice(0, 4).join('\n')); }
await browser.close(); await server?.close();
for (const e of new Set(errors)) console.log('CONSOLE', e);
console.log(errors.length || code ? 'play.mjs failed' : 'play.mjs passed'); process.exit(errors.length || code ? 1 : 0);
