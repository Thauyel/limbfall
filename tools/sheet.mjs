// Contact sheets of consecutive frames from a running AI fight, to judge things while they move.
// Usage: node tools/sheet.mjs out.jpg map=train from=240 n=6 gap=4 [h=3.2 who=0] [until=sever|shot item=pistol] [cols=3 cell=960 seed=5 q=high code='js'] -- out2.jpg map=...
// h = close-up this many units tall, following fighter `who`, or the place of the last `until` event, or with loose=1 the part that event cut off. Without h: the game camera. code runs once before the frames (view, match, vt in scope).
// item = only an event with that item, and with another fighter within 3.5 units.
// Env: SIZE=2560x1600, INTEL=1 for the built-in chip.
import { createServer } from 'vite';
import { chromium } from 'playwright-core';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
const sets = [[]]; for (const a of process.argv.slice(2)) a === '--' ? sets.push([]) : sets.at(-1).push(a);
const [W, H] = (process.env.SIZE ?? '2560x1600').split('x').map(Number), intel = !!process.env.INTEL; let bad = 0;
const server = await createServer({ cacheDir: 'node_modules/.vite-view', server: { port: 0, hmr: false, watch: null }, logLevel: 'error' }); await server.listen();
const browser = await chromium.launch({ channel: intel ? 'msedge' : 'chrome', args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', intel ? '--force_low_power_gpu' : '--force_high_performance_gpu'] });
try {
  const page = await browser.newPage({ viewport: { width: W, height: H } }); page.on('pageerror', e => { bad++; console.log('PAGE', e.message, e.stack?.split('\n').slice(1, 4).join(' ')); }); page.on('console', m => { if (/THREE|shader|error|warn/i.test(m.type() + m.text()) && !/404/.test(m.text())) { bad++; console.log(m.text().slice(0, 1200)); } });
  await page.goto(server.resolvedUrls.local[0] + 'viewtest.html'); await page.waitForFunction(() => window.ready, null, { timeout: 20000 }); let q = null;
  for (const [out, ...kv] of sets) {
    const o = { map: 'locker', from: 240, n: 6, gap: 4, cols: 3, cell: 960, seed: 5, who: 0, h: 0, q: 'high', until: '', item: '', code: '', ...Object.fromEntries(kv.map(s => [s.slice(0, s.indexOf('=')), s.slice(s.indexOf('=') + 1)])) }; for (const k of ['from', 'n', 'gap', 'cols', 'cell', 'seed', 'who', 'h']) o[k] = +o[k];
    if (q === null) await page.evaluate(q => window.vt.init(q), q = o.q); else if (q !== o.q) await page.evaluate(q => window.vt.view.setQuality(q), q = o.q);
    const [url, info] = await page.evaluate(async o => {
      const { vt } = window, { view } = vt, { stage } = view, src = document.querySelector('canvas'), ch = Math.round(o.cell * src.height / src.width), c = Object.assign(document.createElement('canvas'), { width: o.cell * o.cols, height: ch * Math.ceil(o.n / o.cols) }), g = c.getContext('2d'); g.imageSmoothingQuality = 'high'; let at = null, step = o.from;
      await vt.start(o.map, o.seed); await vt.run(o.from, { draw: 2 }); if (o.code) await new Function('view', 'match', 'vt', `return (async()=>{${o.code}})()`)(view, vt.match, vt);
      if (o.until) { const near = e => vt.match.sim.fighters.some(f => f.index !== (e.by ?? e.fighter) && f.alive && Math.hypot(f.x - e.x, f.y - e.y) < 3.5); let e; for (let k = 0; k < 90 && !(e && (!o.item || e.item === o.item && near(e))); k++) { step += await vt.run(3600, { draw: 1, until: o.until }) + 1; e = vt.match.sim.events.find(e => e.t === o.until); } at = { ...e }; }
      for (let i = 0; i < o.n; i++) {
        if (i) { await vt.run(o.gap, { draw: 1 }); step += o.gap; }
        if (o.h) { const f = view.stage.fighters[at ? at.fighter ?? at.by ?? o.who : o.who], p = o.loose && f.parts[at?.part ?? o.loose].position; stage.frame(p ? p.x : at?.x ?? f.x, (p ? p.y : at?.y ?? f.y) + (p ? 0 : .15), o.h); stage.camera.updateMatrixWorld(); }
        stage.render(); g.drawImage(src, i % o.cols * o.cell, Math.floor(i / o.cols) * ch, o.cell, ch); g.fillStyle = '#fff'; g.font = '16px monospace'; g.fillText(step, i % o.cols * o.cell + 6, Math.floor(i / o.cols) * ch + 18);
      }
      return [c.toDataURL('image/jpeg', .9), JSON.stringify({ at: at && [at.t, at.fighter, at.part, at.kind], ...view.stats, states: vt.match.sim.fighters.map(f => (f.alive ? '' : 'X') + (f.weapon?.id ?? '-') + ':' + Object.entries(f.parts).filter(([, p]) => p.state !== 'ok').map(([k, p]) => k + p.state[0]).join(',')) })];
    }, o);
    mkdirSync(dirname(out), { recursive: true }); writeFileSync(out, Buffer.from(url.split(',')[1], 'base64')); console.log(out, info);
  }
} catch (e) { bad++; console.log('FAILED', e.message.slice(0, 900)); }
await Promise.race([browser.close(), new Promise(r => setTimeout(r, 8000))]); process.exit(bad ? 1 : 0); // leaving also ends a browser that is slow to close
