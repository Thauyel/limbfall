// Pictures. Usage: node tools/shoot.mjs locker roofs:nohud locker@5,1.5,5 item:katana body:arm   posed stills from lookdev.html into plan/img
//        node tools/shoot.mjs view:train@240 view:locker@100,200,300:low                       the running game from viewtest.html into shots/view, at these simulation steps
// Env: OUT=folder, DPR=1 for quick drafts (default 2 for stills), SIZE=1920x1080, SEED=5, SOLIDS=1 draws the collision shapes, CH=msedge.
import { createServer } from 'vite';
import { chromium } from 'playwright-core';
import { mkdirSync } from 'node:fs';
const args = process.argv.slice(2), dpr = +(process.env.DPR ?? 2), [W, H] = (process.env.SIZE ?? '1920x1080').split('x').map(Number);
const server = await createServer({ cacheDir: 'node_modules/.vite-view', server: { port: 0, hmr: false, watch: null }, logLevel: 'error' }); await server.listen(); const url = server.resolvedUrls.local[0];
const browser = await chromium.launch({ channel: process.env.CH ?? 'chrome', args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--force_high_performance_gpu'] });
let failed = 0;
async function open(name, w, h, page) {
  const p = await browser.newPage({ viewport: { width: w, height: h } });
  p.on('console', m => { if (/THREE|shader|error|warn/i.test(m.type() + m.text()) && !/404/.test(m.text())) console.log(`[${name}]`, m.text().slice(0, 1500)); }); p.on('pageerror', e => { failed++; console.log(`[${name}] PAGE`, e.message, e.stack?.split('\n').slice(1, 4).join(' ')); });
  await p.goto(url + page); return p;
}
async function still(a) {
  const nohud = a.endsWith(':nohud'), name = a.replace(':nohud', ''), kind = name.split(':')[0], t = Date.now(), [w, h] = kind === 'item' ? [600, 380] : kind === 'body' ? [800, 800] : [1920, 1080], page = await open(name, w, h, 'lookdev.html');
  await page.waitForFunction(() => window.renderShot, null, { timeout: 15000 }); const out = process.env.OUT ?? 'plan/img'; mkdirSync(out, { recursive: true });
  const i = await page.evaluate(([n, w, h, d, u]) => window.renderShot(n, w, h, d, u), [name, w, h, dpr, !nohud]);
  const f = `${out}/${name.replace(/[:@]/g, '-')}${nohud ? '-clean' : ''}.jpg`; await page.screenshot({ path: f, type: 'jpeg', quality: 88 }); console.log(f, `${((Date.now() - t) / 1000).toFixed(1)}s`, i.calls, 'draws', i.tris, 'tris'); await page.close();
}
async function live(list) { // one page for all, since loading every map takes a few seconds
  const quality = list[0].split(':')[2] ?? 'high', page = await open('view', W, H, 'viewtest.html'); await page.waitForFunction(() => window.ready, null, { timeout: 15000 }); const out = process.env.OUT ?? 'shots/view'; mkdirSync(out, { recursive: true });
  console.log(JSON.stringify(await page.evaluate(q => window.vt.init(q), quality)));
  for (const a of list) {
    const [id, at] = a.split(':')[1].split('@'); let done = 0; console.log(id, 'load', (await page.evaluate(([i, s]) => window.vt.start(i, s), [id, +(process.env.SEED ?? 5)])).toFixed(0), 'ms'); if (process.env.SOLIDS) await page.evaluate(() => window.vt.solids());
    for (const n of (at ?? '200').split(',').map(Number)) { await page.evaluate(k => window.vt.run(k), n - done); done = n; const f = `${out}/${id}-${n}${quality === 'high' ? '' : '-' + quality}.jpg`; const b = await page.evaluate(() => { window.vt.view.stage.render(); return document.querySelector('canvas').toDataURL('image/jpeg', .9); }); const { writeFileSync } = await import('node:fs'); writeFileSync(f, Buffer.from(b.split(',')[1], 'base64')); console.log(f, JSON.stringify(await page.evaluate(() => window.vt.view.stats))); }
  }
  await page.close();
}
const views = args.filter(a => a.startsWith('view:')), stills = args.filter(a => !a.startsWith('view:'));
try { if (views.length) await live(views); await Promise.all([0, 1, 2].map(async () => { while (stills.length) await still(stills.shift()); })); } catch (e) { failed++; console.log('FAILED', e.message.slice(0, 900)); }
await browser.close(); await server.close(); process.exit(failed ? 1 : 0);
